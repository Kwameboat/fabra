import { expect, test } from "@playwright/test";
import postgres from "postgres";

test.skip(!process.env.E2E_DB, "needs a seeded database (set E2E_DB=1)");

test("estimate UK to Ghana for two boxes, then ask for a firm quote", async ({ page }) => {
  await page.goto("/ship/uk-to-ghana");
  await expect(page.getByRole("heading", { level: 1, name: "Shipping from the UK to Ghana" })).toBeVisible();
  await expect(page.getByLabel("From country")).toHaveValue("GB");
  await page.getByLabel("City or port (optional)").fill("London");
  await page.getByLabel("Region").selectOption("Ashanti");

  const fillBox = async (n: number, [l, w, h, kg]: number[]) => {
    await page.getByLabel(`Item ${n} length (cm)`).fill(String(l));
    await page.getByLabel(`Item ${n} width (cm)`).fill(String(w));
    await page.getByLabel(`Item ${n} height (cm)`).fill(String(h));
    await page.getByLabel(`Item ${n} weight (kg)`).fill(String(kg));
  };
  await fillBox(1, [50, 40, 30, 12]);
  await page.getByRole("button", { name: "Add a box" }).click();
  await fillBox(2, [60, 40, 40, 15]);
  await page.getByRole("button", { name: "Get my estimate" }).click();

  await expect(page).toHaveURL(/\/ship\/e\/[\w-]+$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("London, United Kingdom to Ashanti, Ghana");
  await expect(page.getByTestId("estimate-disclaimer")).toContainText("Estimate only");
  const cards = page.getByTestId("method-card");
  await expect(cards.first()).toBeVisible();
  expect(await cards.count()).toBeGreaterThanOrEqual(3);
  await expect(page.getByTestId("tag-cheapest")).toHaveCount(1);
  await expect(page.getByTestId("tag-fastest")).toHaveCount(1);
  await expect(cards.first().getByTestId("price-range")).toHaveText(/GH₵[\d,]+\.\d{2} – GH₵[\d,]+\.\d{2}/);
  expect(await page.getByRole("link", { name: "Share on WhatsApp" }).getAttribute("href")).toMatch(/^https:\/\/wa\.me\/\?text=Shipping%20London/);

  const shareId = new URL(page.url()).pathname.split("/").pop()!;
  const phone = `024${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  await page.getByLabel("Your name").fill("E2E Ama");
  await page.getByLabel("WhatsApp number").fill(phone);
  await page.getByLabel("Anything else we should know? (optional)").fill("Two boxes of clothes");
  await page.getByRole("button", { name: "Send my request" }).click();
  await expect(page.getByRole("status")).toContainText(/Your request L-[0-9A-F]{8} is in/);

  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  const [lead] = await sql`
    select l.status, l.whatsapp_phone from public.shipping_leads l join public.shipping_estimates e on e.id = l.estimate_id
    where e.share_id = ${shareId}`;
  await sql.end();
  expect(lead).toMatchObject({ status: "NEW", whatsapp_phone: `+233${phone.slice(1)}` });
});

test("routes without rates offer a quote request instead of a price", async ({ page }) => {
  await page.goto("/ship");
  await page.getByLabel("From country").selectOption("GB");
  await page.getByLabel("To country").selectOption("NG");
  await page.getByRole("button", { name: /Bag of clothes/ }).click();
  await page.getByRole("button", { name: "Get my estimate" }).click();
  await expect(page.getByRole("heading", { name: "We don't have an instant price for this route yet" })).toBeVisible();
  await expect(page.getByTestId("method-card")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Send my request" })).toBeVisible();
});
