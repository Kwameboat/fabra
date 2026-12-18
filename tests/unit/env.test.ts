import { readFileSync } from "node:fs";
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

  it("asks for the Evolution settings when Evolution sends WhatsApp", () => {
    process.env.WHATSAPP_MODE = "live";
    process.env.WHATSAPP_PROVIDER = "Evolution";
    expect(() => env()).toThrow(/EVOLUTION_API_URL/);
    Object.assign(process.env, {
      EVOLUTION_API_URL: "https://evo.example.com",
      EVOLUTION_API_KEY: "k",
      EVOLUTION_INSTANCE: "fabrah",
    });
    resetEnvCache();
    expect(env().WHATSAPP_PROVIDER).toBe("evolution");
  });

  it("reports invalid values", () => {
    process.env.WHATSAPP_MODE = "maybe";
    expect(() => env()).toThrow(/Invalid environment/);
  });

  it("dev tools are on outside production", () => {
    expect(devToolsEnabled()).toBe(true);
  });

  it(".env.example documents every variable and is valid as-is", () => {
    const example = readFileSync(".env.example", "utf8");
    const vars = Object.fromEntries(
      example
        .split("\n")
        .filter((l) => /^[A-Z][A-Z0-9_]*=/.test(l))
        .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
    );
    const declared = [...readFileSync("lib/env.ts", "utf8").matchAll(/^ {2}([A-Z][A-Z0-9_]+):/gm)].map((m) => m[1]!);
    expect(declared.filter((k) => !(k in vars) && k !== "NODE_ENV")).toEqual([]);
    process.env = { ...original, ...vars, NODE_ENV: "test" };
    expect(() => env()).not.toThrow();
  });
});

describe("cleanEnv", () => {
  it("forgives spaces, quotes and capitals in mode settings, and only trims other values", async () => {
    const { cleanEnv } = await import("@/lib/env");
    expect(
      cleanEnv({
        CATALOG_PROVIDER: " Apify ",
        AI_MODE: '"openrouter"',
        APIFY_TOKEN: " apify_api_AbC ",
        FX_API_URL: "'https://x.test/USD'",
      }),
    ).toEqual({
      CATALOG_PROVIDER: "apify",
      AI_MODE: "openrouter",
      APIFY_TOKEN: "apify_api_AbC",
      FX_API_URL: "https://x.test/USD",
    });
  });
});
