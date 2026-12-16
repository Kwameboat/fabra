"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/rate-limit";
import { createEstimate, EstimateError } from "@/lib/shipping/service";

export interface EstimateState {
  error?: string;
}

/** Public: no login needed. The form sends its state as JSON in `payload`. */
export async function estimateAction(_prev: EstimateState, formData: FormData): Promise<EstimateState> {
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (!(await rateLimit(`estimate:${ip}`, 60, 3600)).ok) return { error: "Too many estimates from your network. Please wait a little." };
  let payload: unknown;
  try {
    payload = JSON.parse(String(formData.get("payload") ?? ""));
  } catch {
    return { error: "Something went wrong. Please reload the page." };
  }
  let shareId: string;
  try {
    const user = await getCurrentUser();
    shareId = (await createEstimate(payload, user?.id ?? null)).shareId;
  } catch (err) {
    if (err instanceof EstimateError) return { error: err.message };
    logger.error({ err: (err as Error).message }, "estimate failed");
    return { error: "We couldn't estimate that right now. Please try again." };
  }
  redirect(`/ship/e/${shareId}`);
}
