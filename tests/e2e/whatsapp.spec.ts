import { expect, test } from "@playwright/test";
import postgres from "postgres";

test.skip(!process.env.E2E_DB, "needs a seeded database (set E2E_DB=1)");

const PHONE = "+233241660001";

test.afterAll(async () => {
  const sql = postgres(process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres", { max: 1 });
  await sql`delete from public.whatsapp_inbound where from_phone = ${PHONE}`;
  await sql`delete from public.conversations where contact_phone = ${PHONE}`;
  await sql`delete from public.notifications where to_phone = ${PHONE}`;
  await sql.end();
});

test("a customer writes to FaBraH on WhatsApp and the assistant answers", async ({ page }) => {
  await page.goto("/dev/inbox");
  await page.getByLabel("From number").fill(PHONE);
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("How is sea freight charged per CBM?");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const reply = page.locator(`li[data-phone="${PHONE}"][data-template="text"]`).first();
  await expect(reply).toBeVisible();
  await expect(reply.getByTestId("inbox-body")).toContainText(/CBM|cubic/i);
});
