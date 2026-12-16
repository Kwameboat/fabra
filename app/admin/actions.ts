"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { pickupInput, prohibitedInput, saveProhibited, savePickup, setFxOverride, setUserRole, updatePricingConfig } from "@/lib/admin/config";
import { addOrderNote, addQcPhoto, AdminError, bulkTransition, recordPurchase, setBalanceDue, setItemStatus, setOrderPartner } from "@/lib/admin/orders";
import { addOrderToBatch, createBatch, markBatchArrived, markBatchShipped, recordMeasurement, removeOrderFromBatch } from "@/lib/admin/shipments";
import { requireStaff } from "@/lib/auth/session";
import { adjustCredit, CreditError } from "@/lib/credits/service";
import { issueRefund, RefundError } from "@/lib/payments/refunds";
import { ORDER_STATUSES } from "@/lib/db/schema";
import { FX_PAIRS } from "@/lib/fx/types";
import { ImageError } from "@/lib/images/sanitize";
import { logger } from "@/lib/logger";
import { parseMajor } from "@/lib/money";
import { TransitionError } from "@/lib/orders/state-machine";
import { PARTNERS } from "@/lib/partners";

export interface ActionState {
  ok?: string;
  error?: string;
}

const uuid = z.string().uuid();
const ITEM_STATUSES = ["pending", "purchased", "out_of_stock", "substitute_offered", "substituted", "refunded"] as const;

/** Runs an admin mutation: staff only, friendly errors, revalidates the admin pages. */
async function run(fn: (userId: string, role: string) => Promise<string | void>, paths: string[] = ["/admin"]): Promise<ActionState> {
  const user = await requireStaff();
  try {
    const ok = (await fn(user.id, user.role)) ?? "Saved";
    for (const p of paths) revalidatePath(p, "layout");
    return { ok };
  } catch (err) {
    if (err instanceof AdminError || err instanceof TransitionError || err instanceof ImageError || err instanceof RefundError || err instanceof CreditError || err instanceof z.ZodError) {
      return { error: err instanceof z.ZodError ? (err.issues[0]?.message ?? "Check the form") : err.message };
    }
    logger.error({ err: (err as Error).message }, "admin action failed");
    return { error: "Something went wrong. Please try again." };
  }
}

const f = (fd: FormData, k: string) => String(fd.get(k) ?? "");

export async function bulkStatusAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (userId) => {
    const ids = z.array(uuid).min(1, "Tick at least one order").parse(fd.getAll("orderId"));
    const to = z.enum(ORDER_STATUSES).parse(fd.get("to"));
    const results = await bulkTransition(ids, to, userId, f(fd, "note"));
    const failed = results.filter((r) => !r.ok);
    if (failed.length) throw new AdminError(`${results.length - failed.length} updated, ${failed.length} not: ${failed[0]!.error}`);
    return `${results.length} order${results.length === 1 ? "" : "s"} updated`;
  });
}

export async function orderStatusAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (userId) => {
    const [r] = await bulkTransition([uuid.parse(fd.get("orderId"))], z.enum(ORDER_STATUSES).parse(fd.get("to")), userId, f(fd, "note"));
    if (!r!.ok) throw new AdminError(r!.error!);
    return "Status updated";
  });
}

export async function noteAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run((userId) => addOrderNote(uuid.parse(fd.get("orderId")), userId, f(fd, "note")).then(() => "Note added"));
}

export async function itemStatusAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run((userId) => setItemStatus(uuid.parse(fd.get("itemId")), z.enum(ITEM_STATUSES).parse(fd.get("status")), userId, f(fd, "note")).then(() => "Item updated"));
}

export async function purchaseAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (userId) => {
    let fen: number;
    try {
      fen = parseMajor(f(fd, "cost"), "CNY");
    } catch {
      throw new AdminError("Enter the amount in yuan, e.g. 185.50");
    }
    await recordPurchase(uuid.parse(fd.get("itemId")), fen, f(fd, "sellerOrderNo") || null, userId);
    return "Purchase recorded";
  });
}

export async function qcPhotoAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (userId) => {
    const orderId = uuid.parse(fd.get("orderId"));
    const itemId = f(fd, "itemId");
    const files = fd.getAll("photos").filter((x): x is File => x instanceof File && x.size > 0);
    if (!files.length) throw new AdminError("Choose at least one photo.");
    if (files.length > 10) throw new AdminError("Upload up to 10 photos at a time.");
    for (const file of files) await addQcPhoto(orderId, itemId ? uuid.parse(itemId) : null, Buffer.from(await file.arrayBuffer()), userId);
    return `${files.length} photo${files.length === 1 ? "" : "s"} uploaded`;
  });
}

export async function partnerAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run((userId) => setOrderPartner(uuid.parse(fd.get("orderId")), z.enum(PARTNERS).parse(fd.get("partner")), userId).then(() => "Partner updated"));
}

export async function balanceAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (userId) => {
    let minor: number;
    try {
      minor = parseMajor(f(fd, "amount") || "0");
    } catch {
      throw new AdminError("Enter the amount in cedis, e.g. 45.00");
    }
    await setBalanceDue(uuid.parse(fd.get("orderId")), minor, f(fd, "reason"), userId);
    return "Balance updated";
  });
}

export async function createBatchAction(fd: FormData) {
  await requireStaff();
  const batch = await createBatch(z.enum(["air", "sea"]).parse(fd.get("method")), f(fd, "carrier") || null);
  revalidatePath("/admin/batches");
  redirect(`/admin/batches/${batch.id}`);
}

export async function addToBatchAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (userId) => {
    const shipmentId = uuid.parse(fd.get("shipmentId"));
    const ids = z.array(uuid).min(1, "Tick at least one order").parse(fd.getAll("orderId"));
    for (const id of ids) await addOrderToBatch(shipmentId, id, userId);
    return `${ids.length} added`;
  });
}

export async function removeFromBatchAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run((userId) => removeOrderFromBatch(uuid.parse(fd.get("shipmentId")), uuid.parse(fd.get("orderId")), userId).then(() => "Removed"));
}

export async function measureAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (userId) => {
    const weight = Number(f(fd, "weightKg"));
    const vol = f(fd, "volumeCbm").trim();
    const r = await recordMeasurement(uuid.parse(fd.get("itemId")), weight, vol ? Number(vol) : null, userId);
    return r.balanceMinor > 0 ? `Saved. Balance due GH₵${(r.balanceMinor / 100).toFixed(2)}` : "Saved. Within the estimate";
  });
}

export async function shipBatchAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run((userId) => markBatchShipped(uuid.parse(fd.get("shipmentId")), f(fd, "carrier") || null, f(fd, "tracking") || null, userId).then(() => "Batch shipped"));
}

export async function arriveBatchAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run((userId) => markBatchArrived(uuid.parse(fd.get("shipmentId")), userId).then(() => "Batch arrived"));
}

export async function pricingConfigAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run((userId) => updatePricingConfig(f(fd, "key"), f(fd, "value"), userId).then(() => `${f(fd, "key")} saved`));
}

export async function fxAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run((userId) => setFxOverride(z.enum(FX_PAIRS).parse(fd.get("pair")), f(fd, "rate"), userId).then(() => "Rate saved; new quotes use it now"));
}

export async function prohibitedAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (userId) => {
    const id = f(fd, "id");
    const input = prohibitedInput.parse({ name: fd.get("name"), rule: fd.get("rule"), keywords: f(fd, "keywords"), message: fd.get("message"), active: fd.get("active") === "on" });
    await saveProhibited(id ? uuid.parse(id) : null, input, userId);
  });
}

export async function pickupAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (userId) => {
    const id = f(fd, "id");
    const input = pickupInput.parse({
      name: fd.get("name"),
      region: fd.get("region"),
      city: fd.get("city"),
      address: fd.get("address"),
      gpsCode: f(fd, "gpsCode"),
      phone: f(fd, "phone"),
      hours: f(fd, "hours"),
      active: fd.get("active") === "on",
    });
    await savePickup(id ? uuid.parse(id) : null, input, userId);
  });
}

export async function roleAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run((userId, role) => setUserRole(uuid.parse(fd.get("userId")), z.enum(["customer", "staff", "admin"]).parse(fd.get("role")), { id: userId, role }).then(() => "Role updated"));
}

function parseCedis(raw: string): number {
  try {
    return parseMajor(raw.replace(/^-/, ""));
  } catch {
    throw new AdminError("Enter the amount in cedis, e.g. 45.00");
  }
}

/** Refunds and credit changes move money: admins only. */
export async function refundAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (userId, role) => {
    if (role !== "admin") throw new AdminError("Only admins can issue refunds.");
    const res = await issueRefund(
      {
        orderId: uuid.parse(fd.get("orderId")),
        paymentId: uuid.parse(fd.get("paymentId")),
        amountMinor: parseCedis(f(fd, "amount")),
        reason: f(fd, "reason"),
        outcome: z.enum(["cancel", "partial", "none"]).parse(fd.get("outcome")),
        method: z.enum(["original", "credit"]).parse(fd.get("method")),
      },
      userId,
    );
    return res.status === "processed" ? "Refund done" : "Refund sent to Paystack (pending)";
  });
}

export async function creditAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (userId, role) => {
    if (role !== "admin") throw new AdminError("Only admins can change store credit.");
    const raw = f(fd, "amount").trim();
    const minor = parseCedis(raw) * (raw.startsWith("-") ? -1 : 1);
    await adjustCredit(uuid.parse(fd.get("userId")), minor, f(fd, "reason"), userId);
    return "Credit updated";
  });
}
