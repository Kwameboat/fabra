/**
 * Runs tests/assistant-evals.json against the configured assistant (AI_MODE=openrouter for the
 * real model; mock mode checks the plumbing) and prints a pass/fail report. Needs a seeded
 * database with the knowledge base published (DATABASE_URL). Costs money with a real model, so
 * it runs on demand (pnpm eval:assistant, or the "Assistant evals" workflow), not on every push.
 *   pnpm eval:assistant [--only id1,id2] [--json report.json]
 */
import { readFile, writeFile } from "node:fs/promises";

interface EvalCase {
  id: string;
  question: string;
  mustMention?: string[][];
  mustNotMatch?: string[];
  expectTools?: string[];
  notes?: string;
}

function check(c: EvalCase, answer: string, tools: string[]): string[] {
  const problems: string[] = [];
  const lower = answer.toLowerCase();
  for (const group of c.mustMention ?? []) if (!group.some((p) => lower.includes(p.toLowerCase()))) problems.push(`missing one of: ${group.join(" | ")}`);
  for (const re of c.mustNotMatch ?? []) if (new RegExp(re, "i").test(answer)) problems.push(`must not match /${re}/`);
  for (const t of c.expectTools ?? []) if (!tools.includes(t)) problems.push(`expected tool ${t} (called: ${tools.join(", ") || "none"})`);
  return problems;
}

async function main() {
  const args = process.argv.slice(2);
  const only = args.includes("--only") ? args[args.indexOf("--only") + 1]!.split(",") : null;
  const jsonOut = args.includes("--json") ? args[args.indexOf("--json") + 1] : null;
  const file = JSON.parse(await readFile("tests/assistant-evals.json", "utf8")) as { passThreshold: number; cases: EvalCase[] };
  const cases = file.cases.filter((c) => !only || only.includes(c.id));

  const { chat } = await import("../lib/ai/agent");
  const { db, schema } = await import("../lib/db");
  const { eq, and } = await import("drizzle-orm");
  const { randomUUID } = await import("node:crypto");

  const results: Array<{ id: string; pass: boolean; problems: string[]; answer: string; tools: string[] }> = [];
  for (const c of cases) {
    let answer = "";
    let tools: string[] = [];
    try {
      // Each case is a fresh guest conversation with its own visitor id (no rate-limit carry-over).
      const out = await chat({ userId: null, anonId: randomUUID(), text: c.question, channel: "web" });
      answer = out.content;
      const calls = await db.select({ toolName: schema.messages.toolName }).from(schema.messages).where(and(eq(schema.messages.conversationId, out.conversationId), eq(schema.messages.role, "tool")));
      tools = calls.map((r) => r.toolName!).filter(Boolean);
    } catch (err) {
      answer = `ERROR: ${(err as Error).message}`;
    }
    const problems = answer.startsWith("ERROR") ? [answer] : check(c, answer, tools);
    results.push({ id: c.id, pass: problems.length === 0, problems, answer, tools });
    console.log(`${problems.length ? "FAIL" : "pass"}  ${c.id}${problems.length ? `\n      ${problems.join("\n      ")}` : ""}`);
  }
  const passed = results.filter((r) => r.pass).length;
  const rate = cases.length ? passed / cases.length : 1;
  console.log(`\n${passed}/${cases.length} passed (${Math.round(rate * 100)}%), threshold ${Math.round(file.passThreshold * 100)}%. Mode: ${process.env.AI_MODE ?? "mock"}.`);
  if (jsonOut) await writeFile(jsonOut, JSON.stringify(results, null, 2));
  process.exit(rate >= file.passThreshold ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
