import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { inboxMessage, signIn } from "./helpers";

/**
 * Paid order -> an admin refunds part of it to MoMo -> the customer sees the refund on the order
 * and gets the refund_issued WhatsApp message. Needs local Supabase (E2E_SUPABASE=1, DATABASE_URL).
 */
test.skip(!process.env.E2E_SUPABASE || !process.env.DATABASE_URL, "needs local Supabase (set E2E_SUPABASE=1)");

test("an admin refunds part of an order and the customer sees it", async ({ page, browser }) => {
  test.setTimeout(90_000);
  await page.goto("/search?url=https%3A%2F%2Fdetail.1688.com%2Foffer%2F624596478123.html");
  await page.getByRole("button", { name: "Black" }).click();
  await page.getByRole("button", { name: "M", exact: true }).click();
  await page.getByRole("spinbutton").fill("10");
  await page.getByRole("button", { name: "Get my price in GHS" }).click();
  await page.getByRole("link", { name: "Pay with MoMo or card" }).click();
  await expect(page).toHaveURL(/\/login\?next=/);
  const customerLocal = await signIn(page, new URL(page.url()).searchParams.get("next")!);
  await expect(page).toHaveURL(/\/checkout\/[0-9a-f-]{36}$/);
  await page.getByRole("button", { name: "Pay with MoMo or card" }).click();
  await page.getByRole("button", { name: /succeeds/ }).click();
  await expect(page.getByTestId("order-status")).toHaveText("Paid");
  const orderPath = new URL(page.url()).pathname;
  const orderId = orderPath.split("/").pop()!;

  const adminPage = await (await browser.newContext()).newPage();
  const adminLocal = `020${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  await signIn(adminPage, "/profile", adminLocal);
  await expect(adminPage).toHaveURL(/\/profile$/);
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  await sql`update public.users set role = 'admin' where phone = ${`+233${adminLocal.slice(1)}`}`;
  await sql.end();

  await adminPage.goto(`/admin/orders/${orderId}`);
  await adminPage.getByLabel("Refund amount").fill("20.00");
  await adminPage.getByLabel("Refund reason").fill("One colour out of stock");
  await adminPage.getByLabel("What happens to the order").selectOption("partial");
  await adminPage.getByLabel("Refund to").selectOption("original");
  await adminPage.getByRole("button", { name: "Issue refund" }).click();
  await expect(adminPage.getByRole("status").filter({ hasText: "Refund done" })).toBeVisible();
  await expect(adminPage.getByTestId("admin-refund")).toContainText("20.00");
  // The order carries on where it was.
  await expect(adminPage.getByTestId("order-status")).toHaveText("Paid");

  await page.goto(orderPath);
  await expect(page.getByTestId("refund-line")).toContainText("GH₵20.00 to your MoMo or card · done");
  expect(await inboxMessage(page, customerLocal, "refund_issued")).toContain("We've refunded GH₵20.00");
});

test.afterEach(async ({ page }, info) => {
  if (info.status !== info.expectedStatus) {
    console.log(`--- ${info.title} failed at ${page.url()} ---\n${await page.locator("body").innerText().catch(() => "(no body)")}`);
  }
});
