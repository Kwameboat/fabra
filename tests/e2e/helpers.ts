import { expect, type Page } from "@playwright/test";

/** Signs in with a fresh random Ghana number; the OTP is read from the dev WhatsApp inbox. */
export async function signIn(page: Page, next: string, local = `024${Math.floor(1_000_000 + Math.random() * 8_999_999)}`) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByRole("textbox", { name: "WhatsApp number" }).fill(local);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Send my code" }).click();
  await expect(page).toHaveURL(/\/login\/verify/);

  const inbox = await page.context().newPage();
  await inbox.goto("/dev/inbox");
  // Tests run in parallel: read the newest message sent to this number only.
  const body = await inbox.locator(`li[data-phone="+233${local.slice(1)}"][data-template="otp_code"]`).getByTestId("inbox-body").first().textContent();
  const code = body?.match(/\d{6}/)?.[0];
  expect(code, "OTP code in dev inbox").toBeTruthy();
  await inbox.close();

  await page.getByLabel("6-digit code").fill(code!);
  await page.getByRole("button", { name: "Verify and continue" }).click();
  return local;
}

/** Waits for a WhatsApp update with `template` to reach `local` in the dev inbox, and returns its text. */
export async function inboxMessage(page: Page, local: string, template: string): Promise<string> {
  const inbox = await page.context().newPage();
  const row = inbox.locator(`li[data-phone="+233${local.slice(1)}"][data-template="${template}"]`).getByTestId("inbox-body").first();
  await expect(async () => {
    await inbox.goto("/dev/inbox");
    await expect(row).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  const text = (await row.textContent()) ?? "";
  await inbox.close();
  return text;
}
