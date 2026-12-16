import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { trackServer } from "@/lib/analytics/server";
import { db, schema } from "@/lib/db";
import { afterCommit, runTx, type Tx } from "@/lib/db/tx";
import { env } from "@/lib/env";
import { sanitizeImage } from "@/lib/images/sanitize";
import { publish } from "@/lib/jobs";
import { formatMoney } from "@/lib/money";
import { toE164 } from "@/lib/phone";
import { linkSignature } from "@/lib/receipts/link";
import { getStorage } from "@/lib/storage";
import { getEstimate, routeLabel } from "./service";

export const LEAD_STATUSES = ["NEW", "CONTACTED", "QUOTED", "BOOKED", "CLOSED_WON", "CLOSED_LOST"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export class LeadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LeadError";
  }
}

export const leadInputSchema = z.object({
  shareId: z.string().regex(/^[A-Za-z0-9_-]{6,32}$/).optional(),
  contactName: z.string().trim().min(2, "Enter your name").max(80),
  whatsappPhone: z.string().trim().transform((v, ctx) => {
    const e164 = toE164(v);
    if (!e164) {
      ctx.addIssue({ code: "custom", message: "Enter a valid WhatsApp number" });
      return z.NEVER;
    }
    return e164;
  }),
  pickupAddress: z.string().trim().max(300).optional(),
  preferredDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  notes: z.string().trim().max(1000).optional(),
});
export type LeadInput = z.input<typeof leadInputSchema>;

export const MAX_LEAD_PHOTOS = 4;

/** "Get a firm quote": turns an estimate (optional) into a lead staff follow up on WhatsApp. */
export async function createLead(raw: unknown, userId: string | null, photos: Buffer[] = []): Promise<{ leadId: string }> {
  const parsed = leadInputSchema.safeParse(raw);
  if (!parsed.success) throw new LeadError(parsed.error.issues[0]?.message ?? "Check the details and try again.");
  if (photos.length > MAX_LEAD_PHOTOS) throw new LeadError(`Add up to ${MAX_LEAD_PHOTOS} photos.`);
  const input = parsed.data;
  const estimate = input.shareId ? await getEstimate(input.shareId) : null;
  if (input.shareId && !estimate) throw new LeadError("That estimate has expired. Please estimate again.");

  const leadId = randomUUID();
  const stored: string[] = [];
  for (const bytes of photos) {
    const img = await sanitizeImage(bytes, 1600);
    const p = `leads/${leadId}/${randomUUID()}.webp`;
    await getStorage().upload("lead-photos", p, img.bytes, img.contentType);
    stored.push(p);
  }
  await db.insert(schema.shippingLeads).values({
    id: leadId,
    estimateId: estimate?.id ?? null,
    userId,
    contactName: input.contactName,
    whatsappPhone: input.whatsappPhone,
    pickupAddress: input.pickupAddress || null,
    preferredDate: input.preferredDate ?? null,
    notes: input.notes || null,
    photos: stored,
  });
  trackServer("shipping_lead_created", userId, { fromEstimate: !!estimate, photos: stored.length });
  return { leadId };
}

export function leadLabel(id: string): string {
  return `L-${id.slice(0, 8).toUpperCase()}`;
}

export async function listLeads(status?: LeadStatus) {
  return db
    .select({ lead: schema.shippingLeads, estimate: schema.shippingEstimates })
    .from(schema.shippingLeads)
    .leftJoin(schema.shippingEstimates, eq(schema.shippingEstimates.id, schema.shippingLeads.estimateId))
    .where(status ? eq(schema.shippingLeads.status, status) : undefined)
    .orderBy(desc(schema.shippingLeads.createdAt))
    .limit(200);
}

export async function getLead(id: string) {
  const [row] = await db.select().from(schema.shippingLeads).where(eq(schema.shippingLeads.id, id));
  if (!row) return null;
  const [estimate] = row.estimateId ? await db.select().from(schema.shippingEstimates).where(eq(schema.shippingEstimates.id, row.estimateId)) : [];
  const payments = await db.select().from(schema.payments).where(eq(schema.payments.leadId, id)).orderBy(desc(schema.payments.createdAt));
  const photoUrls = await Promise.all(((row.photos as string[]) ?? []).map((p) => getStorage().signedUrl("lead-photos", p, 3600)));
  const staff = await db.select({ id: schema.users.id, name: schema.users.name, phone: schema.users.phone }).from(schema.users).where(inArray(schema.users.role, ["staff", "admin"]));
  return { lead: row, estimate: estimate ?? null, payments, photoUrls, staff };
}

/** Staff updates: status and who handles it. Closed leads can be reopened by moving them back. */
export async function updateLead(id: string, patch: { status?: LeadStatus; assignedTo?: string | null }) {
  const [row] = await db
    .update(schema.shippingLeads)
    .set({ ...(patch.status ? { status: patch.status } : {}), ...(patch.assignedTo !== undefined ? { assignedTo: patch.assignedTo } : {}), updatedAt: new Date() })
    .where(eq(schema.shippingLeads.id, id))
    .returning({ id: schema.shippingLeads.id });
  if (!row) throw new LeadError("Lead not found");
}

export function leadPaymentReference(bytes: Uint8Array = randomBytes(8)): string {
  const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return `FBS-${Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("")}`;
}

/** Path (no host) of the public pay page for a lead payment, signed so it can't be guessed. */
export function leadPayPath(reference: string): string {
  return `pay/${encodeURIComponent(reference)}?sig=${linkSignature("lead-pay", reference)}`;
}

export function leadPayUrl(reference: string): string {
  return new URL(`/${leadPayPath(reference)}`, env().APP_URL).toString();
}

/**
 * Firm quote: stores the quoted price, opens a Paystack payment for the deposit or full amount and
 * sends the pay link on WhatsApp. Earlier unpaid links for the lead are abandoned.
 */
export async function sendLeadQuote(id: string, input: { quoteMinor: number; payMinor: number }, staffId: string): Promise<{ reference: string; url: string }> {
  if (!Number.isSafeInteger(input.quoteMinor) || input.quoteMinor <= 0) throw new LeadError("Enter the quoted price.");
  if (!Number.isSafeInteger(input.payMinor) || input.payMinor <= 0 || input.payMinor > input.quoteMinor) throw new LeadError("The amount to pay now must be above zero and at most the quote.");
  const reference = leadPaymentReference();
  await runTx(async (tx: Tx) => {
    const [lead] = await tx.select().from(schema.shippingLeads).where(eq(schema.shippingLeads.id, id)).for("update");
    if (!lead) throw new LeadError("Lead not found");
    if (lead.status === "CLOSED_WON" || lead.status === "CLOSED_LOST" || lead.status === "BOOKED") throw new LeadError(`This lead is ${lead.status}: reopen it first.`);
    await tx
      .update(schema.payments)
      .set({ status: "abandoned", updatedAt: new Date() })
      .where(and(eq(schema.payments.leadId, id), eq(schema.payments.status, "pending")));
    await tx.insert(schema.payments).values({ leadId: id, kind: "lead", reference, amountMinor: input.payMinor, currency: "GHS" });
    await tx
      .update(schema.shippingLeads)
      .set({ status: "QUOTED", firmQuoteMinor: input.quoteMinor, currency: "GHS", assignedTo: lead.assignedTo ?? staffId, updatedAt: new Date() })
      .where(eq(schema.shippingLeads.id, id));
    afterCommit(tx, () => publish("lead/quote.sent", { leadId: id, reference }));
  });
  return { reference, url: leadPayUrl(reference) };
}

/** Called when a lead payment succeeds (inside confirmPayment's transaction). */
export async function markLeadPaid(tx: Tx, leadId: string) {
  afterCommit(tx, async () => trackServer("shipping_lead_booked", null, { leadId }));
  await tx
    .update(schema.shippingLeads)
    .set({ status: "BOOKED", updatedAt: new Date() })
    .where(and(eq(schema.shippingLeads.id, leadId), inArray(schema.shippingLeads.status, ["NEW", "CONTACTED", "QUOTED"])));
}

/** The WhatsApp message with the firm quote and pay link. */
export async function leadQuoteMessage(leadId: string, reference: string) {
  const [lead] = await db.select().from(schema.shippingLeads).where(eq(schema.shippingLeads.id, leadId));
  const [payment] = await db.select().from(schema.payments).where(eq(schema.payments.reference, reference));
  if (!lead || !payment || !lead.firmQuoteMinor) return null;
  const est = lead.estimateId ? await db.select().from(schema.shippingEstimates).where(eq(schema.shippingEstimates.id, lead.estimateId)) : [];
  const route = est[0] ? routeLabel(est[0].inputs as Parameters<typeof routeLabel>[0]) : "your shipment";
  return {
    toPhone: lead.whatsappPhone,
    userId: lead.userId,
    template: "shipping_quote" as const,
    params: { name: lead.contactName.split(" ")[0]!, route, quote: formatMoney(lead.firmQuoteMinor), amount: formatMoney(payment.amountMinor) },
    buttonUrlSuffix: leadPayPath(reference),
    meta: { leadId },
  };
}
