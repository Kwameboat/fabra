import { z } from "zod";
import { GH_REGIONS } from "@/lib/pricing/delivery";
import { toE164 } from "@/lib/phone";

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullish();

/** Delivery address form (profile and checkout). */
export const addressSchema = z.object({
  label: optional(40),
  region: z.enum(GH_REGIONS, { message: "Choose a region" }),
  city: z.string().trim().min(2, "Enter a town or city").max(80),
  area: optional(80),
  landmark: optional(160),
  /** Ghana Post GPS digital address, e.g. GA-123-4567. */
  gpsCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^([A-Z]{2}-?\d{3,4}-?\d{3,4})?$/, "Use the GhanaPostGPS format, e.g. GA-123-4567")
    .transform((v) => v || null)
    .nullish(),
  phone: z.string().transform((v, ctx) => {
    const e164 = toE164(v);
    if (!e164) {
      ctx.addIssue({ code: "custom", message: "Enter a valid Ghana phone number" });
      return z.NEVER;
    }
    return e164;
  }),
});
export type AddressInput = z.infer<typeof addressSchema>;
