import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { inboxMessage, signIn } from "./helpers";

/**
 * Visual tour of the app for reviews (not a regression test). Runs only with SCREENSHOTS=1 and
 * local Supabase; images land in screenshots/. Workflow: .github/workflows/screenshots.yml.
 */
test.skip(!process.env.SCREENSHOTS || !process.env.E2E_SUPABASE || !process.env.DATABASE_URL, "set SCREENSHOTS=1 with local Supabase");

const shot = (page: Page, name: string) => page.screenshot({ path: `screenshots/${name}.png`, fullPage: true, animations: "disabled" });

test("tour", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await page.goto("/");
  await shot(page, "01-home");

  await page.goto("/search?url=https%3A%2F%2Fdetail.1688.com%2Foffer%2F624596478123.html");
  await expect(page).toHaveURL(/\/p\/1688\//);
  await page.getByRole("button", { name: "Black" }).click();
  await page.getByRole("button", { name: "M", exact: true }).click();
  await page.getByRole("spinbutton").fill("10");
  await shot(page, "02-product");
  await page.getByRole("button", { name: "Get my price in GHS" }).click();
  await expect(page).toHaveURL(/\/quotes\//);
  await shot(page, "03-quote");

  await page.getByRole("link", { name: "Pay with MoMo or card" }).click();
  await expect(page).toHaveURL(/\/login\?next=/);
  await shot(page, "04-login");
  const local = await signIn(page, new URL(page.url()).searchParams.get("next")!);
  await expect(page).toHaveURL(/\/checkout\//);
  await shot(page, "05-checkout");
  await page.getByRole("button", { name: "Pay with MoMo or card" }).click();
  await expect(page).toHaveURL(/\/dev\/checkout/);
  await shot(page, "06-mock-paystack");
  await page.getByRole("button", { name: /succeeds/ }).click();
  await expect(page.getByTestId("order-status")).toHaveText("Paid");
  const orderPath = new URL(page.url()).pathname;
  const orderId = orderPath.split("/").pop()!;

  // Staff move it along so the timeline has some steps.
  const admin = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const adminLocal = `020${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  await signIn(admin, "/profile", adminLocal);
  await expect(admin).toHaveURL(/\/profile$/);
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  await sql`update public.users set role = 'admin', name = 'Ama (admin)' where phone = ${`+233${adminLocal.slice(1)}`}`;
  await sql.end();
  await admin.goto(`/admin/orders/${orderId}`);
  for (const to of ["PURCHASING", "PURCHASED", "AT_CHINA_WAREHOUSE"]) {
    await admin.getByLabel("New status").selectOption(to);
    await admin.getByRole("button", { name: "Change status" }).click();
    await expect(admin.getByRole("status").filter({ hasText: "Status updated" })).toBeVisible();
  }
  await admin.reload();
  await shot(admin, "20-admin-order");
  await admin.goto("/admin");
  await shot(admin, "21-admin-dashboard");
  await admin.goto("/admin/orders");
  await shot(admin, "22-admin-order-queue");
  await admin.goto("/admin/shipping");
  await shot(admin, "23-admin-shipping-rates");
  await admin.goto("/admin/reports");
  await shot(admin, "24-admin-reports");

  await page.goto(orderPath);
  await expect(page.getByTestId("order-status")).toHaveText("At our China warehouse");
  await shot(page, "07-order-timeline");
  await inboxMessage(page, local, "order_received");
  await page.goto("/dev/inbox");
  await shot(page, "08-whatsapp-mock-inbox");
  await page.goto("/orders");
  await shot(page, "09-orders");
  await page.goto("/profile");
  await shot(page, "10-profile");

  await page.goto("/ask");
  await page.getByRole("button", { name: "What is volumetric weight?" }).click();
  await expect(page.locator('[data-role="assistant"]').last()).toContainText(/volumetric/i, { timeout: 20_000 });
  await shot(page, "11-assistant-ask");
  await page.goto("/");
  await page.getByRole("button", { name: "Chat with FaBraH Assistant" }).click();
  const dialog = page.getByRole("dialog", { name: "FaBraH Assistant" });
  await dialog.getByLabel("Message FaBraH Assistant").fill("How much to send 2 fridges from Dubai to Kumasi?");
  await dialog.getByRole("button", { name: "Send message" }).click();
  await expect(dialog.locator('[data-role="assistant"]').last()).toContainText(/GH₵/, { timeout: 20_000 });
  await page.screenshot({ path: "screenshots/12-assistant-chat.png", animations: "disabled" });
  await dialog.getByRole("button", { name: "Close chat" }).click();

  await page.goto("/ship/uk-to-ghana");
  await page.getByLabel("City or port (optional)").fill("London");
  await page.getByLabel("Item 1 length (cm)").fill("50");
  await page.getByLabel("Item 1 width (cm)").fill("40");
  await page.getByLabel("Item 1 height (cm)").fill("30");
  await page.getByLabel("Item 1 weight (kg)").fill("12");
  await page.getByRole("button", { name: /Fridge/ }).click();
  await shot(page, "13-ship-calculator");
  await page.getByRole("button", { name: "Get my estimate" }).click();
  await expect(page.getByTestId("method-card").first()).toBeVisible();
  await page.getByTestId("method-card").first().getByText("See the breakdown").click();
  await shot(page, "14-ship-results");
});
