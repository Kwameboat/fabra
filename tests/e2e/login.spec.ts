import { expect, test } from "@playwright/test";

/**
 * Full phone OTP login against local Supabase (needs `pnpm db:start` with the Send SMS hook
 * pointing at this app). The mock OtpSender puts the code in the dev WhatsApp inbox.
 * Enabled in CI and locally with E2E_SUPABASE=1.
 */
test.skip(!process.env.E2E_SUPABASE, "needs local Supabase (set E2E_SUPABASE=1)");

test("sign in with a phone OTP delivered to the mock WhatsApp inbox", async ({ page }) => {
  const local = `024${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  await page.goto("/login?next=/profile");
  await page.getByRole("textbox", { name: "Phone number" }).fill(local);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Send my code" }).click();
  await expect(page).toHaveURL(/\/login\/verify/);

  const inbox = await page.context().newPage();
  await inbox.goto("/dev/inbox");
  const body = await inbox.getByTestId("inbox-body").first().textContent();
  const code = body?.match(/\d{6}/)?.[0];
  expect(code, "OTP code in dev inbox").toBeTruthy();
  await inbox.close();

  await page.getByLabel("6-digit code").fill(code!);
  await page.getByRole("button", { name: "Verify and continue" }).click();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByText("Signed in as")).toBeVisible();
});
