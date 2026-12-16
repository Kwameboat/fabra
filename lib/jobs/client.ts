import "server-only";
import { Inngest } from "inngest";
import { env } from "@/lib/env";

let client: Inngest | undefined;

/** The Inngest client (only used when JOBS_MODE=inngest; keys come from the environment). */
export function inngest(): Inngest {
  const e = env();
  client ??= new Inngest({ id: "fabra", eventKey: e.INNGEST_EVENT_KEY || undefined });
  return client;
}
