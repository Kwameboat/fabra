import { parseMajor } from "@/lib/money";

/** Converts a yuan amount ("12.5", 12.5, "12.50-15.00") to integer fen. Ranges use the lower bound. */
export function yuanToFen(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const s = String(typeof v === "number" ? v.toFixed(2) : v).split(/[-~]/)[0]!.trim();
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  return parseMajor(frac ? `${whole}.${frac.slice(0, 2)}` : whole!, "CNY");
}

export const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);
export const int = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
};
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Marketplace images often come protocol-relative ("//img.alicdn.com/..."). */
export function httpsUrl(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  const u = s.startsWith("//") ? `https:${s}` : s.replace(/^http:\/\//, "https://");
  return /^https:\/\//.test(u) ? u : null;
}

/** "Colour:Black;Size:XL" or [{name,value}] → { Colour: "Black", Size: "XL" } */
export function attributesFrom(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof v === "string") {
    for (const part of v.split(";")) {
      const bits = part.split(":");
      const value = bits.pop()?.trim();
      const name = bits.pop()?.trim();
      if (name && value) out[name] = value;
    }
  } else {
    for (const p of arr(v)) {
      const o = obj(p);
      const name = str(o.name ?? o.prop_name ?? o.attr_name ?? o.PropertyName);
      const value = str(o.value ?? o.value_name ?? o.attr_value ?? o.Value);
      if (name && value) out[name] = value;
    }
  }
  return out;
}

export class UnsupportedPlatformError extends Error {
  constructor(provider: string, platform: string) {
    super(`${provider} does not cover ${platform}`);
    this.name = "UnsupportedPlatformError";
  }
}
