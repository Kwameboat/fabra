import path from "node:path";
import { expect, test } from "@playwright/test";

/** FaBraH Assistant (offline mock model) and photo search. Needs a seeded database. */
test.skip(!process.env.E2E_DB, "needs a seeded database (set E2E_DB=1)");

const PHOTO = path.join(__dirname, "fixtures-photo.png");

test("ask a suggested question on /ask and get an answer with a source chip, then rate it", async ({ page }) => {
  await page.goto("/ask");
  await expect(page.getByRole("heading", { name: /Ask FaBraH Assistant/ })).toBeVisible();
  await page.getByRole("button", { name: "What is volumetric weight?" }).click();
  const answer = page.locator('[data-role="assistant"]').last();
  await expect(answer).toContainText(/volumetric/i, { timeout: 20_000 });
  const chip = answer.getByRole("list", { name: "Sources" }).getByRole("link").first();
  await expect(chip).toContainText(/not yet reviewed|reviewed/);
  await answer.getByRole("button", { name: "Not helpful" }).click();
  await answer.getByPlaceholder("What was wrong? (optional)").fill("needs an example");
  await answer.getByRole("button", { name: "Send" }).click();
  await expect(answer.getByText("Thanks for the feedback.")).toBeVisible();

  // The chip opens the public guide.
  await chip.click();
  await expect(page).toHaveURL(/\/ask\/kb\//);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("the floating chat finds a product from a pasted link", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Chat with FaBraH Assistant" }).click();
  const dialog = page.getByRole("dialog", { name: "FaBraH Assistant" });
  await dialog.getByLabel("Message FaBraH Assistant").fill("How much is https://detail.1688.com/offer/624596478123.html");
  await dialog.getByRole("button", { name: "Send message" }).click();
  await expect(dialog.locator('[data-role="assistant"]').last()).toContainText(/Options:/, { timeout: 20_000 });
  // The conversation survives closing and reopening.
  await dialog.getByRole("button", { name: "Close chat" }).click();
  await page.getByRole("button", { name: "Chat with FaBraH Assistant" }).click();
  await expect(page.getByRole("dialog").locator('[data-role="user"]')).toHaveCount(1);
});

test("photo search -> product -> quote", async ({ page }) => {
  await page.goto("/search?mode=photo");
  await page.locator("#photo-search").setInputFiles(PHOTO);
  await expect(page).toHaveURL(/photo=chat%2F|photo=chat\//, { timeout: 20_000 });
  await expect(page.getByText(/results? for your photo/)).toBeVisible();
  await page.getByRole("link", { name: /T-shirt/i }).first().click();
  await expect(page).toHaveURL(/\/p\/1688\/624596478123$/);
  await page.getByRole("button", { name: "Black" }).click();
  await page.getByRole("button", { name: "M", exact: true }).click();
  await page.getByRole("spinbutton").fill("10");
  await page.getByRole("button", { name: "Get my price in GHS" }).click();
  await expect(page).toHaveURL(/\/quotes\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("quote-total")).toContainText("GH₵");
});

test.afterEach(async ({ page }, info) => {
  if (info.status !== info.expectedStatus) {
    console.log(`--- ${info.title} failed at ${page.url()} ---\n${await page.locator("body").innerText().catch(() => "(no body)")}`);
  }
});
