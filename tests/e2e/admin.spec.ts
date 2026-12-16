import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { inboxMessage, signIn } from "./helpers";

/**
 * Paid order -> staff buys it in the admin panel -> customer sees the new status.
 * Needs local Supabase and a seeded database (E2E_SUPABASE=1, DATABASE_URL set).
 */
test.skip(!process.env.E2E_SUPABASE || !process.env.DATABASE_URL, "needs local Supabase (set E2E_SUPABASE=1)");

test("staff move a paid order to Bought and the customer sees it", async ({ page, browser }) => {
  test.setTimeout(90_000); // two sign-ins and a payment
  // Customer: quote and pay.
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

  // Staff: a second user promoted in the database (roles are never self-service).
  const staffPage = await (await browser.newContext()).newPage();
  const staffLocal = `020${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  await signIn(staffPage, "/profile", staffLocal);
  await expect(staffPage).toHaveURL(/\/profile$/);
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  await sql`update public.users set role = 'staff' where phone = ${`+233${staffLocal.slice(1)}`}`;
  await sql.end();

  await staffPage.goto(`/admin/orders/${orderId}`);
  await expect(staffPage.getByRole("heading", { name: /Order FB-\d+/ })).toBeVisible();
  await staffPage.getByLabel("New status").selectOption("PURCHASING");
  await staffPage.getByRole("button", { name: "Change status" }).click();
  await expect(staffPage.getByRole("status").filter({ hasText: "Status updated" })).toBeVisible();

  await staffPage.getByLabel("Paid to seller (¥)").fill("185.50");
  await staffPage.getByRole("button", { name: "Record purchase" }).click();
  await expect(staffPage.getByTestId("item-status")).toHaveText("purchased");

  await staffPage.getByLabel("New status").selectOption("PURCHASED");
  await staffPage.getByRole("button", { name: "Change status" }).click();
  await expect(staffPage.getByTestId("order-status")).toHaveText("Bought");

  // Customers can't open the admin panel.
  await page.goto("/admin");
  await expect(page).not.toHaveURL(/\/admin/);

  await page.goto(orderPath);
  await expect(page.getByTestId("order-status")).toHaveText("Bought");

  // WhatsApp (mock) got both updates, and the PDF receipt opens.
  expect(await inboxMessage(page, customerLocal, "payment_confirmed")).toMatch(/received your payment of .+\/receipts\//);
  expect(await inboxMessage(page, customerLocal, "order_purchased")).toContain("we've bought the items");
  const receiptHref = await page.getByRole("link", { name: "Receipt (PDF)" }).getAttribute("href");
  const receipt = await page.request.get(receiptHref!);
  expect(receipt.status()).toBe(200);
  expect(receipt.headers()["content-type"]).toBe("application/pdf");
});

test.afterEach(async ({ page }, info) => {
  if (info.status !== info.expectedStatus) {
    console.log(`--- ${info.title} failed at ${page.url()} ---\n${await page.locator("body").innerText().catch(() => "(no body)")}`);
  }
});
