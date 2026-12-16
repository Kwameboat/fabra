import { describe, expect, it } from "vitest";
import { ORDER_STATUSES } from "@/lib/db/schema";
import {
  assertTransition,
  checkTransition,
  MAIN_PATH,
  nextStatuses,
  previousStatusAfter,
  STATUS_LABELS,
  TERMINAL,
  TransitionError,
  type OrderStatus,
} from "@/lib/orders/state-machine";

describe("order state machine", () => {
  it("walks the whole happy path to pickup and to delivery", () => {
    for (let i = 0; i < MAIN_PATH.length - 1; i++) expect(checkTransition(MAIN_PATH[i]!, MAIN_PATH[i + 1]!)).toBeNull();
    expect(checkTransition("CUSTOMS_CLEARED", "READY_FOR_PICKUP")).toBeNull();
    expect(checkTransition("CUSTOMS_CLEARED", "OUT_FOR_DELIVERY")).toBeNull();
    expect(checkTransition("READY_FOR_PICKUP", "DELIVERED")).toBeNull();
    expect(checkTransition("OUT_FOR_DELIVERY", "DELIVERED")).toBeNull();
  });

  it("rejects skipping steps and going backwards", () => {
    expect(checkTransition("AWAITING_PAYMENT", "PURCHASING")).toBe("NOT_ALLOWED");
    expect(checkTransition("PAID", "SHIPPED")).toBe("NOT_ALLOWED");
    expect(checkTransition("SHIPPED", "IN_BATCH")).toBe("NOT_ALLOWED");
    expect(checkTransition("QUOTED", "PAID")).toBe("NOT_ALLOWED");
  });

  it("allows removing an order from a batch and failed-delivery fallback", () => {
    expect(checkTransition("IN_BATCH", "QC_DONE")).toBeNull();
    expect(checkTransition("OUT_FOR_DELIVERY", "READY_FOR_PICKUP")).toBeNull();
    expect(checkTransition("READY_FOR_PICKUP", "OUT_FOR_DELIVERY")).toBeNull();
  });

  it("terminal statuses go nowhere", () => {
    for (const s of TERMINAL) {
      expect(nextStatuses(s)).toEqual([]);
      expect(checkTransition(s, "PAID")).toBe("TERMINAL");
    }
  });

  it("blocks hand-over while a balance is due", () => {
    expect(checkTransition("READY_FOR_PICKUP", "DELIVERED", { balanceDueMinor: 500 })).toBe("BALANCE_DUE");
    expect(checkTransition("CUSTOMS_CLEARED", "OUT_FOR_DELIVERY", { balanceDueMinor: 1 })).toBe("BALANCE_DUE");
    expect(checkTransition("CUSTOMS_CLEARED", "READY_FOR_PICKUP", { balanceDueMinor: 500 })).toBeNull();
    expect(checkTransition("SHIPPED", "ARRIVED_GHANA", { balanceDueMinor: 500 })).toBeNull();
  });

  it("ON_HOLD and PROBLEM can be entered from any active status and return to where they were", () => {
    for (const s of ["PAID", "SHIPPED", "READY_FOR_PICKUP"] as OrderStatus[]) {
      expect(checkTransition(s, "ON_HOLD")).toBeNull();
      expect(checkTransition(s, "PROBLEM")).toBeNull();
    }
    expect(checkTransition("AWAITING_PAYMENT", "ON_HOLD")).toBe("NOT_ALLOWED");
    expect(checkTransition("ON_HOLD", "SHIPPED", { previousStatus: "SHIPPED" })).toBeNull();
    expect(checkTransition("ON_HOLD", "ARRIVED_GHANA", { previousStatus: "SHIPPED" })).toBe("NOT_ALLOWED");
    expect(checkTransition("PROBLEM", "PAID", {})).toBe("NO_PREVIOUS_STATUS");
    expect(checkTransition("PROBLEM", "ON_HOLD", { previousStatus: "PAID" })).toBeNull();
    expect(checkTransition("ON_HOLD", "PROBLEM", {})).toBeNull();
    expect(checkTransition("PROBLEM", "REFUND_PENDING", {})).toBeNull();
  });

  it("remembers the previous status when entering ON_HOLD/PROBLEM", () => {
    expect(previousStatusAfter("SHIPPED", "ON_HOLD", null)).toBe("SHIPPED");
    expect(previousStatusAfter("ON_HOLD", "PROBLEM", "SHIPPED")).toBe("SHIPPED");
    expect(previousStatusAfter("ON_HOLD", "SHIPPED", "SHIPPED")).toBeNull();
    expect(previousStatusAfter("PURCHASED", "REFUND_PENDING", null)).toBe("PURCHASED");
    expect(previousStatusAfter("REFUND_PENDING", "PARTIALLY_REFUNDED", "PURCHASED")).toBe("PURCHASED");
  });

  it("refunds are possible until goods leave China", () => {
    for (const s of ["PAID", "PURCHASING", "PURCHASED", "AT_CHINA_WAREHOUSE", "QC_DONE", "PROBLEM", "ON_HOLD"] as OrderStatus[]) {
      expect(nextStatuses(s, { previousStatus: "PAID" })).toContain("REFUND_PENDING");
    }
    expect(checkTransition("SHIPPED", "REFUND_PENDING")).toBe("NOT_ALLOWED");
    expect(checkTransition("REFUND_PENDING", "REFUNDED")).toBeNull();
    expect(checkTransition("REFUND_PENDING", "PARTIALLY_REFUNDED")).toBeNull();
    expect(checkTransition("PARTIALLY_REFUNDED", "PURCHASED", { previousStatus: "PURCHASED" })).toBeNull();
    expect(checkTransition("PARTIALLY_REFUNDED", "PURCHASED")).toBe("NO_PREVIOUS_STATUS");
    expect(checkTransition("PARTIALLY_REFUNDED", "SHIPPED", { previousStatus: "PURCHASED" })).toBe("NOT_ALLOWED");
    expect(checkTransition("PARTIALLY_REFUNDED", "REFUND_PENDING")).toBeNull();
  });

  it("cancellation only before payment; after payment it goes through a refund", () => {
    expect(checkTransition("QUOTED", "CANCELLED")).toBeNull();
    expect(checkTransition("AWAITING_PAYMENT", "CANCELLED")).toBeNull();
    for (const s of ["PAID", "PURCHASING", "PURCHASED", "ON_HOLD", "PROBLEM"] as OrderStatus[]) {
      expect(checkTransition(s, "CANCELLED", { previousStatus: "PAID" })).toBe("NOT_ALLOWED");
    }
  });

  it("assertTransition throws a TransitionError with a readable message", () => {
    expect(() => assertTransition("PAID", "PURCHASING")).not.toThrow();
    expect(() => assertTransition("PAID", "DELIVERED")).toThrow(TransitionError);
    expect(() => assertTransition("READY_FOR_PICKUP", "DELIVERED", { balanceDueMinor: 1 })).toThrow(/balance is due/);
    expect(() => assertTransition("DELIVERED", "PAID")).toThrow(/TERMINAL/);
  });

  it("every status has a label and every target is a real status", () => {
    for (const s of ORDER_STATUSES) {
      expect(STATUS_LABELS[s]).toBeTruthy();
      for (const t of nextStatuses(s, { previousStatus: "PAID" })) expect(ORDER_STATUSES).toContain(t);
    }
  });

  it("matches the full transition table (snapshot)", () => {
    const table = Object.fromEntries(ORDER_STATUSES.map((s) => [s, nextStatuses(s, { previousStatus: "SHIPPED" }).sort()]));
    expect(table).toMatchSnapshot();
  });
});
