import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

/**
 * Full phone OTP login against local Supabase (needs `pnpm db:start` with the Send SMS hook
 * pointing at this app). The mock OtpSender puts the code in the dev WhatsApp inbox.
 * Enabled in CI and locally with E2E_SUPABASE=1.
 */
test.skip(!process.env.E2E_SUPABASE, "needs local Supabase (set E2E_SUPABASE=1)");

test("sign in with a phone OTP delivered to the mock WhatsApp inbox", async ({ page }) => {
  await signIn(page, "/profile");
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByText("Signed in as")).toBeVisible();
});
