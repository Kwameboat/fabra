import { z } from "zod";

/**
 * One line of a duty assessment. `base` says what it is a percentage of:
 * - "cif": customs value (cost + insurance + freight)
 * - "cif_plus_duty": customs value plus import duty (how Ghana charges VAT, NHIL and GETFund on imports)
 * Exactly one component per row may be the import duty itself (`kind: "duty"`).
 */
export const dutyComponentSchema = z.object({
  name: z.string().min(1).max(80),
  rateBps: z.number().int().min(0).max(100_000),
  base: z.enum(["cif", "cif_plus_duty"]).default("cif"),
  kind: z.enum(["duty", "levy", "tax"]).optional(),
});
export type DutyComponent = z.infer<typeof dutyComponentSchema>;

export const isDuty = (c: Pick<DutyComponent, "name" | "kind">) => c.kind === "duty" || /^import duty\b/i.test(c.name);

/** Parses stored components; anything malformed is dropped rather than guessed. */
export function parseComponents(raw: unknown): DutyComponent[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((c) => dutyComponentSchema.safeParse(c)).filter((r) => r.success).map((r) => r.data);
}

/**
 * Total duties and taxes as basis points of CIF:
 * Σ(cif components) + Σ(cif_plus_duty components) × (1 + import duty rate).
 * Rounded up to the next basis point so estimates never come out low.
 */
export function effectiveBps(components: DutyComponent[]): number {
  const dutyBps = components.filter(isDuty).reduce((s, c) => s + c.rateBps, 0);
  const onCif = components.filter((c) => c.base === "cif").reduce((s, c) => s + c.rateBps, 0);
  const onCifDuty = components.filter((c) => c.base === "cif_plus_duty").reduce((s, c) => s + c.rateBps, 0);
  return onCif + Math.ceil((onCifDuty * (10_000 + dutyBps)) / 10_000);
}

/** "Import duty: 20; VAT: 15 on CIF+duty" ⇄ components (admin form). */
export function formatComponents(components: DutyComponent[]): string {
  return components.map((c) => `${c.name}: ${c.rateBps / 100}${c.base === "cif_plus_duty" ? " on CIF+duty" : ""}`).join("; ");
}

export function parseComponentText(s: string): DutyComponent[] | null {
  const parts = s
    .split(/[;\n]/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const m = /^(.+?)\s*[:=]\s*(\d+(?:\.\d{1,2})?)\s*%?\s*(on\s+cif\s*\+\s*duty)?$/i.exec(p);
      if (!m) return null;
      const name = m[1]!.trim();
      return { name, rateBps: Math.round(Number(m[2]) * 100), base: m[3] ? ("cif_plus_duty" as const) : ("cif" as const), ...(/^import duty\b/i.test(name) ? { kind: "duty" as const } : {}) };
    });
  return parts.length && parts.every((p) => p) ? (parts as DutyComponent[]) : null;
}
