import "server-only";
import { logger } from "@/lib/logger";
import { db } from "./index";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Callback = () => Promise<unknown>;

const pending = new WeakMap<object, Callback[]>();

/**
 * db.transaction that runs `afterCommit` callbacks once the transaction has committed (never on
 * rollback). Used to publish background jobs (WhatsApp messages) only for changes that stuck.
 */
export async function runTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const callbacks: Callback[] = [];
  const result = await db.transaction(async (tx) => {
    pending.set(tx, callbacks);
    return fn(tx);
  });
  for (const cb of callbacks) {
    try {
      await cb();
    } catch (err) {
      logger.error({ err: (err as Error).message }, "afterCommit callback failed");
    }
  }
  return result;
}

export function afterCommit(tx: Tx, cb: Callback): void {
  const list = pending.get(tx);
  if (!list) throw new Error("afterCommit needs a transaction started with runTx");
  list.push(cb);
}
