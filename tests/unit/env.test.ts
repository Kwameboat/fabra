import { afterEach, describe, expect, it } from "vitest";
import { devToolsEnabled, env, resetEnvCache } from "@/lib/env";

const original = { ...process.env };
afterEach(() => {
  process.env = { ...original };
  resetEnvCache();
});

describe("env", () => {
  it("defaults every integration to mock", () => {
    const e = env();
    expect(e.WHATSAPP_MODE).toBe("mock");
    expect(e.OTP_CHANNEL).toBe("whatsapp");
  });

  it("requires WhatsApp secrets in live mode", () => {
    process.env.WHATSAPP_MODE = "live";
    expect(() => env()).toThrow(/WHATSAPP_PHONE_NUMBER_ID/);
  });

  it("reports invalid values", () => {
    process.env.WHATSAPP_MODE = "maybe";
    expect(() => env()).toThrow(/Invalid environment/);
  });

  it("dev tools are on outside production", () => {
    expect(devToolsEnabled()).toBe(true);
  });
});
