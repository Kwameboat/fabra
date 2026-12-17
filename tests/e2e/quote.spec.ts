import { expect, test } from "@playwright/test";

/** Paste link -> product page -> quote. Needs a seeded database (CI provides one). */
test.skip(!process.env.E2E_DB, "needs a seeded database (set E2E_DB=1)");

test("paste a 1688 link, pick options and get an itemised GHS quote", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Paste a product link").fill("【1688】https://detail.1688.com/offer/624596478123.html?spm=x 点击链接直接打开");
  await page.getByRole("button", { name: "Get my price in GHS" }).click();

  await expect(page).toHaveURL(/\/p\/1688\/624596478123$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("T-shirt");
  await expect(page.getByText("Minimum order: 2 pieces")).toBeVisible();

  await page.getByRole("button", { name: "Black" }).click();
  await page.getByRole("button", { name: "XL", exact: true }).click();
  await page.getByRole("spinbutton").fill("10");
  await page.getByRole("button", { name: "Get my price in GHS" }).click();

  await expect(page).toHaveURL(/\/quotes\/[0-9a-f-]{36}$/);
  for (const label of ["Item price", "Delivery to our China warehouse", "FaBraH service fee", "Air freight to Ghana", "Customs duty and taxes (estimate)"]) {
    await expect(page.getByText(label, { exact: true })).toBeVisible();
  }
  await expect(page.getByTestId("quote-total")).toContainText("GH₵");
  await expect(page.getByText(/Valid for 2\dh|Valid for 23h/)).toBeVisible();
});

test("text search shows results that open the product page", async ({ page }) => {
  await page.goto("/search?q=running+shoes");
  await page.getByRole("link", { name: /running shoes/i }).first().click();
  await expect(page).toHaveURL(/\/p\/taobao\/681234567890$/);
});

test("unreadable links get a friendly message", async ({ page }) => {
  await page.goto("/search?url=https%3A%2F%2Fwww.amazon.com%2Fdp%2FB0");
  await expect(page.getByText("We couldn't read that link")).toBeVisible();
});

test("below-MOQ and blocked quantities explain the problem", async ({ page }) => {
  await page.goto("/p/1688/655544332211"); // phone case, MOQ 10, cheap -> below minimum order value
  await page.getByRole("button", { name: "Purple" }).click();
  await page.getByRole("button", { name: "Get my price in GHS" }).click();
  await expect(page.getByText(/minimum order is/i)).toBeVisible();
});
