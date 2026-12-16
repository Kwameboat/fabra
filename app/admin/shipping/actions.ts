"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AdminError } from "@/lib/admin/orders";
import { deletePreset, dutyInput, importRateCards, presetInput, saveDuty, savePreset, saveRateCard, syncForwarderSheet } from "@/lib/admin/shipping";
import { addDutySource, checkDutySources, decideDutyProposal, loadGhanaRates, setDutySourceActive } from "@/lib/duty/watch";
import { env } from "@/lib/env";
import { requireStaff } from "@/lib/auth/session";
import { logger } from "@/lib/logger";
import { parseMajor } from "@/lib/money";
import { LEAD_STATUSES, LeadError, sendLeadQuote, updateLead } from "@/lib/shipping/leads";
import { parseRateCsv, RATE_CSV_HEADERS, RateCardError, rateCardFromRecord } from "@/lib/shipping/rate-csv";

export interface ActionState {
  ok?: string;
  error?: string;
}

const uuid = z.string().uuid();
const f = (fd: FormData, k: string) => String(fd.get(k) ?? "");

async function run(fn: (userId: string) => Promise<string | void>): Promise<ActionState> {
  const user = await requireStaff();
  try {
    const ok = (await fn(user.id)) ?? "Saved";
    revalidatePath("/admin", "layout");
    return { ok };
  } catch (err) {
    if (err instanceof z.ZodError) return { error: err.issues[0]?.message ?? "Check the form" };
    if (err instanceof AdminError || err instanceof LeadError || err instanceof RateCardError) return { error: err.message };
    logger.error({ err: (err as Error).message }, "shipping admin action failed");
    return { error: "Something went wrong. Please try again." };
  }
}

export async function rateCardAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (userId) => {
    const rec = Object.fromEntries(RATE_CSV_HEADERS.map((h) => [h, f(fd, h)]));
    rec.active = fd.get("active") === "on" ? "true" : "false";
    await saveRateCard(rateCardFromRecord(rec), userId);
    return "Rate card saved";
  });
}

export async function importRatesAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (userId) => {
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) throw new AdminError("Choose a CSV file.");
    if (file.size > 1_000_000) throw new AdminError("The file is too big (max 1 MB).");
    const { cards, errors } = parseRateCsv(await file.text());
    if (errors.length) throw new AdminError(`Nothing imported. ${errors.slice(0, 5).join(" · ")}${errors.length > 5 ? ` (+${errors.length - 5} more)` : ""}`);
    const r = await importRateCards(cards, userId);
    return `Imported: ${r.added} added, ${r.updated} updated`;
  });
}

export async function presetAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (userId) => {
    const id = f(fd, "id");
    if (fd.get("delete") === "on" && id) {
      await deletePreset(uuid.parse(id), userId);
      return "Preset deleted";
    }
    await savePreset(id ? uuid.parse(id) : null, presetInput.parse(Object.fromEntries(fd)), userId);
  });
}

export async function dutyAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run((userId) =>
    saveDuty(dutyInput.parse({ country: f(fd, "country"), itemCategory: f(fd, "itemCategory"), components: f(fd, "components"), notes: f(fd, "notes"), verified: fd.get("verified") === "on" }), userId),
  );
}

export async function loadGhanaRatesAction(): Promise<ActionState> {
  return run(async (userId) => {
    const n = await loadGhanaRates(userId);
    return n ? `Loaded GRA rates into ${n} categories` : "Every Ghana row is already broker-confirmed, nothing changed";
  });
}

export async function checkDutySourcesAction(): Promise<ActionState> {
  return run(async () => {
    const r = await checkDutySources();
    return `Checked ${r.checked} pages: ${r.changed} changed, ${r.proposals} new changes to review${r.errors ? `, ${r.errors} couldn't be read` : ""}`;
  });
}

export async function dutyProposalAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run((userId) => decideDutyProposal(uuid.parse(fd.get("id")), fd.get("decision") === "approve", userId));
}

export async function dutySourceAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (userId) => {
    const id = f(fd, "id");
    if (id) {
      await setDutySourceActive(uuid.parse(id), fd.get("active") === "true", userId);
      return fd.get("active") === "true" ? "Source switched on" : "Source switched off";
    }
    await addDutySource(f(fd, "url"), f(fd, "label"), userId);
    return "Source added. It will be read at the next check.";
  });
}

export async function leadUpdateAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const assigned = f(fd, "assignedTo");
    await updateLead(uuid.parse(fd.get("leadId")), { status: z.enum(LEAD_STATUSES).parse(fd.get("status")), assignedTo: assigned ? uuid.parse(assigned) : null });
    return "Lead updated";
  });
}

export async function leadQuoteAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (userId) => {
    const cedis = (k: string) => {
      try {
        return parseMajor(f(fd, k));
      } catch {
        throw new AdminError("Enter amounts in cedis, e.g. 1250.00");
      }
    };
    const quoteMinor = cedis("quote");
    const payMinor = f(fd, "pay").trim() ? cedis("pay") : quoteMinor;
    await sendLeadQuote(uuid.parse(fd.get("leadId")), { quoteMinor, payMinor }, userId);
    return "Quote sent on WhatsApp with a payment link";
  });
}

/** Pull the partner forwarder's rate sheet now instead of waiting for the daily job. */
export async function syncForwarderAction(_p: ActionState, _fd: FormData): Promise<ActionState> {
  return run(async (userId) => {
    const e = env();
    if (!e.FORWARDER_SHEET_URL || !e.FORWARDER_SHEET_NAME) throw new AdminError("Set FORWARDER_SHEET_URL and FORWARDER_SHEET_NAME first.");
    const r = await syncForwarderSheet({ url: e.FORWARDER_SHEET_URL, forwarder: e.FORWARDER_SHEET_NAME }, userId);
    return `${e.FORWARDER_SHEET_NAME}: ${r.added} added, ${r.updated} updated, ${r.deactivated} switched off`;
  });
}
