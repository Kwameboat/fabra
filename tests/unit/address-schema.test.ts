import { describe, expect, it } from "vitest";
import { addressSchema } from "@/lib/addresses/schema";

describe("addressSchema", () => {
  it("normalises a valid address", () => {
    const r = addressSchema.parse({ region: "Greater Accra", city: " Accra ", area: "", gpsCode: "ga-123-4567", phone: "024 123 4567" });
    expect(r).toMatchObject({ region: "Greater Accra", city: "Accra", area: null, gpsCode: "GA-123-4567", phone: "+233241234567" });
  });

  it("rejects bad regions, phones and GPS codes", () => {
    expect(addressSchema.safeParse({ region: "Lagos", city: "Ikeja", phone: "0241234567" }).success).toBe(false);
    expect(addressSchema.safeParse({ region: "Volta", city: "Ho", phone: "12" }).success).toBe(false);
    expect(addressSchema.safeParse({ region: "Volta", city: "Ho", phone: "0241234567", gpsCode: "not a code" }).success).toBe(false);
  });
});
