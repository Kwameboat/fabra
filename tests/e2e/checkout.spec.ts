import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

/**
 * Paste link -> quote -> sign in -> checkout -> mock Paystack -> PAID, plus cart and delivery.
 * Needs local Supabase (auth) and a seeded database: E2E_SUPABASE=1 in CI.
 */
test.skip(!process.env.E2E_SUPABASE, "needs local Supabase (set E2E_SUPABASE=1)");

const LINK = "https://detail.1688.com/offer/624596478123.html";

test("quote, sign in, pay with mock MoMo and see the order as Paid", async ({ page }) => {
  await page.goto(`/search?url=${encodeURIComponent(LINK)}`);
  await expect(page).toHaveURL(/\/p\/1688\/624596478123$/);
  await page.getByRole("button", { name: "White" }).click();
  await page.getByRole("button", { name: "L", exact: true }).click();
  await page.getByRole("spinbutton").fill("10");
  await page.getByRole("button", { name: "Get my price in GHS" }).click();
  await expect(page).toHaveURL(/\/quotes\/[0-9a-f-]{36}$/);
  const quoteTotal = (await page.getByTestId("quote-total").textContent())!.trim();

  // Anonymous quote: paying asks the customer to sign in, then comes back to checkout.
  await page.getByRole("link", { name: "Pay with MoMo or card" }).click();
  await expect(page).toHaveURL(/\/login/);
  await signIn(page, new URL(page.url()).searchParams.get("next")!);
  await expect(page).toHaveURL(/\/checkout\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("checkout-total")).toHaveText(quoteTotal);

  await page.getByRole("button", { name: "Pay with MoMo or card" }).click();
  await expect(page).toHaveURL(/\/dev\/checkout\?reference=FB-\d+-/);
  await page.getByRole("button", { name: /succeeds/ }).click();

  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}\?paid=1$/);
  await expect(page.getByText("Payment received")).toBeVisible();
  await expect(page.getByTestId("order-status")).toHaveText("Paid");

  await page.goto("/orders");
  await expect(page.getByTestId("order-status").first()).toHaveText("Paid");
});

test("cart quote with door delivery; a failed payment can be retried", async ({ page }) => {
  await signIn(page, "/p/1688/624596478123");
  await expect(page).toHaveURL(/\/p\/1688\/624596478123$/);
  await page.getByRole("button", { name: "Navy" }).click();
  await page.getByRole("button", { name: "M", exact: true }).click();
  await page.getByRole("spinbutton").fill("12");
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page).toHaveURL(/\/cart$/);
  // Option order can differ (jsonb sorts keys), so check the values only.
  await expect(page.getByText(/1688 · (Navy · M|M · Navy)/)).toBeVisible();
  await page.getByRole("button", { name: "Get my price in GHS" }).click();
  await expect(page).toHaveURL(/\/quotes\//);
  await page.getByRole("link", { name: "Pay with MoMo or card" }).click();

  await page.getByLabel("Deliver to me").check();
  await page.getByLabel("Region", { exact: true }).selectOption("Greater Accra");
  await page.getByLabel("Town or city").fill("Accra");
  await expect(page.getByText("Delivery in Ghana")).toBeVisible();
  await page.getByRole("button", { name: "Pay with MoMo or card" }).click();
  await page.getByRole("button", { name: "Payment fails" }).click();
  await expect(page.getByRole("heading", { name: "Payment not completed" })).toBeVisible();

  await page.getByRole("link", { name: "Try again" }).click();
  await page.getByLabel("Deliver to me").check();
  await page.getByRole("button", { name: "Pay with MoMo or card" }).click();
  await page.getByRole("button", { name: /succeeds/ }).click();
  await expect(page.getByTestId("order-status")).toHaveText("Paid");
  await expect(page.getByText("Delivery", { exact: true }).first()).toBeVisible();

  await page.goto("/cart");
  await expect(page.getByText("Your cart is empty.")).toBeVisible();
});

// CI has no artifact access from every environment: print what the page showed when a test fails.
test.afterEach(async ({ page }, info) => {
  if (info.status !== info.expectedStatus) {
    console.log(`--- ${info.title} failed at ${page.url()} ---\n${await page.locator("body").innerText().catch(() => "(no body)")}`);
  }
});
