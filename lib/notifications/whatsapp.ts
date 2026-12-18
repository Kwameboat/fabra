import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { WhatsAppCloudClient } from "@/lib/whatsapp/client";
import { EvolutionClient, humanDelay, withLink } from "@/lib/whatsapp/evolution";
import { checkEvolutionLimits } from "@/lib/whatsapp/evolution-guard";
import {
  renderTemplate,
  templateComponents,
  TEMPLATES,
  type TemplateName,
  type TemplateParams,
} from "@/lib/whatsapp/templates";

export interface QueueInput<N extends TemplateName> {
  userId: string;
  orderId?: string | null;
  template: N;
  params: TemplateParams<N>;
  /** Dynamic part of the template's URL button, e.g. "orders/<id>". */
  buttonUrlSuffix?: string;
  /** Extra keys stored with the params (for de-duplication queries), never sent. */
  meta?: Record<string, string>;
}

/**
 * Creates the notifications row for a utility template, or returns null when the customer has
 * turned WhatsApp updates off or deleted their account. Delivery is a separate, idempotent step.
 */
export async function queueWhatsApp(input: AnyWhatsAppMessage): Promise<string | null> {
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, input.userId));
  if (!user || user.deletedAt || !user.whatsappOptIn) {
    logger.info({ userId: input.userId, template: input.template }, "WhatsApp update skipped (opted out)");
    return null;
  }
  const [row] = await db
    .insert(schema.notifications)
    .values({
      userId: user.id,
      orderId: input.orderId ?? null,
      channel: "whatsapp",
      toPhone: user.phone,
      template: input.template,
      params: {
        ...input.params,
        ...(input.meta ?? {}),
        ...(input.buttonUrlSuffix ? { _button: input.buttonUrlSuffix } : {}),
      },
      body: renderTemplate(input.template, input.params as TemplateParams<typeof input.template>),
      status: "queued",
      costCategory: TEMPLATES[input.template].category === "authentication" ? "authentication" : "utility",
    })
    .returning({ id: schema.notifications.id });
  return row!.id;
}

/**
 * For people without an account (shipping leads): sends to the WhatsApp number they gave when they
 * asked us to contact them. If the number belongs to a customer who turned updates off, nothing is sent.
 */
export async function queueWhatsAppToContact<N extends TemplateName>(
  input: Omit<QueueInput<N>, "userId"> & { toPhone: string; userId?: string | null },
): Promise<string | null> {
  const [user] = await db.select().from(schema.users).where(eq(schema.users.phone, input.toPhone));
  if (user && (user.deletedAt || !user.whatsappOptIn)) return null;
  const [row] = await db
    .insert(schema.notifications)
    .values({
      userId: input.userId ?? user?.id ?? null,
      channel: "whatsapp",
      toPhone: input.toPhone,
      template: input.template,
      params: {
        ...input.params,
        ...(input.meta ?? {}),
        ...(input.buttonUrlSuffix ? { _button: input.buttonUrlSuffix } : {}),
      },
      body: renderTemplate(input.template, input.params),
      status: "queued",
      costCategory: "utility",
    })
    .returning({ id: schema.notifications.id });
  return row!.id;
}

/** Template name stored on free-form text replies (assistant and staff answers inside the 24-hour window). */
export const FREE_TEXT = "text";

/** Queues a free-form text reply. Only valid within 24 hours of the customer's last message (checked by callers). */
export async function queueWhatsAppText(input: {
  toPhone: string;
  body: string;
  userId?: string | null;
}): Promise<string> {
  const [row] = await db
    .insert(schema.notifications)
    .values({
      userId: input.userId ?? null,
      channel: "whatsapp",
      toPhone: input.toPhone,
      template: FREE_TEXT,
      params: {},
      body: input.body,
      status: "queued",
      costCategory: "service",
    })
    .returning({ id: schema.notifications.id });
  return row!.id;
}

let client: WhatsAppCloudClient | undefined;
export function cloud() {
  const e = env();
  client ??= new WhatsAppCloudClient({
    apiVersion: e.WHATSAPP_API_VERSION,
    phoneNumberId: e.WHATSAPP_PHONE_NUMBER_ID,
    accessToken: e.WHATSAPP_ACCESS_TOKEN,
  });
  return client;
}

let evo: EvolutionClient | undefined;
function evolution() {
  const e = env();
  evo ??= new EvolutionClient({
    baseUrl: e.EVOLUTION_API_URL,
    apiKey: e.EVOLUTION_API_KEY,
    instance: e.EVOLUTION_INSTANCE,
  });
  return evo;
}

/** Sends one queued row with the configured provider: Meta template, or Evolution plain text + link. */
async function send(n: typeof schema.notifications.$inferSelect): Promise<{ messageId: string }> {
  const e = env();
  if (e.WHATSAPP_PROVIDER === "evolution") {
    const button = n.template === FREE_TEXT ? undefined : (n.params as Record<string, string>)._button;
    await checkEvolutionLimits(n.toPhone, e); // over a limit: throws, and the job retries later
    return evolution().sendText(n.toPhone, withLink(n.body ?? "", e.APP_URL, button), {
      delayMs: humanDelay("update"),
    });
  }
  if (n.template === FREE_TEXT) return cloud().sendText(n.toPhone, n.body ?? "");
  const template = n.template as TemplateName;
  const { _button, ...rest } = n.params as Record<string, string>;
  return cloud().sendTemplate({
    toE164: n.toPhone,
    template,
    components: templateComponents(template, rest as TemplateParams<typeof template>, _button),
  });
}

/** Sends a queued notification. Safe to retry: anything already sent is left alone. */
export async function deliverWhatsApp(notificationId: string): Promise<"sent" | "mock" | "skipped"> {
  const [n] = await db.select().from(schema.notifications).where(eq(schema.notifications.id, notificationId));
  if (!n || n.status !== "queued") return "skipped";
  if (env().WHATSAPP_MODE === "mock") {
    await db
      .update(schema.notifications)
      .set({ status: "mock", updatedAt: new Date() })
      .where(eq(schema.notifications.id, n.id));
    logger.info({ template: n.template, to: n.toPhone }, "Mock WhatsApp recorded in dev inbox");
    return "mock";
  }
  try {
    const { messageId } = await send(n);
    await db
      .update(schema.notifications)
      .set({ status: "sent", providerMessageId: messageId, updatedAt: new Date() })
      .where(eq(schema.notifications.id, n.id));
    return "sent";
  } catch (err) {
    await db
      .update(schema.notifications)
      .set({ error: (err as Error).message.slice(0, 500), updatedAt: new Date() })
      .where(eq(schema.notifications.id, n.id));
    throw err; // the job retries; after the last attempt it is marked failed
  }
}

export async function markNotificationFailed(notificationId: string, error: string) {
  await db
    .update(schema.notifications)
    .set({ status: "failed", error: error.slice(0, 500), updatedAt: new Date() })
    .where(eq(schema.notifications.id, notificationId));
}

/** A message for any template, with params checked against that template. */
export type AnyWhatsAppMessage = { [N in TemplateName]: QueueInput<N> }[TemplateName];
