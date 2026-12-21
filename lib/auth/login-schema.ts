import { z } from "zod";
import { toE164 } from "@/lib/phone";

export const sendCodeSchema = z.object({
  phone: z
    .string()
    .trim()
    .min(1, "Enter your WhatsApp number")
    .transform((v, ctx) => {
      const e164 = toE164(v);
      if (!e164) {
        ctx.addIssue({ code: "custom", message: "Enter a valid WhatsApp number, e.g. 024 123 4567" });
        return z.NEVER;
      }
      return e164;
    }),
  consent: z.literal("on", { error: "Please agree to the Terms and Privacy Policy to continue" }),
  next: z.string().optional(),
});

export const verifyCodeSchema = z.object({
  phone: z.string().regex(/^\+\d{8,15}$/, "Invalid phone number"),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit code"),
  next: z.string().optional(),
});

/** Only allow same-site relative redirects after login (prevents open redirects). */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  return next;
}
