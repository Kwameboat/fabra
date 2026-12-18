import { gzipSync } from "node:zlib";
import { expect, test } from "@playwright/test";

test("home shows the brand, paste-link box and navigation", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Anything, anywhere. We bring it.");
  await expect(page.getByLabel("Paste a product link")).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Main" });
  for (const label of ["Home", "Ship", "Ask", "Orders", "Profile"]) {
    await expect(nav.getByRole("link", { name: label })).toBeVisible();
  }
});

test("web app manifest is installable", async ({ request }) => {
  const res = await request.get("/manifest.webmanifest");
  expect(res.ok()).toBe(true);
  const manifest = await res.json();
  expect(manifest).toMatchObject({ short_name: "FaBraH", display: "standalone", start_url: "/" });
  expect(manifest.icons.map((i: { purpose: string }) => i.purpose)).toContain("maskable");
});

test("service worker is served and registers after load", async ({ page, request }) => {
  const res = await request.get("/serwist/sw.js");
  expect(res.ok()).toBe(true);
  await page.goto("/");
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  expect(new URL(scope).pathname).toBe("/");
});

// §10 performance budget: home page first-load JS under 150 KB gzipped.
test("home page first-load JavaScript stays under 150 KB gzipped", async ({ page }) => {
  const sizes: number[] = [];
  page.on("response", async (r) => {
    if (r.request().resourceType() !== "script") return;
    sizes.push(gzipSync(await r.body(), { level: 9 }).length);
  });
  await page.goto("/", { waitUntil: "load" });
  await page.waitForLoadState("networkidle");
  const total = sizes.reduce((a, b) => a + b, 0);
  console.log(`home first-load JS: ${(total / 1024).toFixed(1)} KB gz in ${sizes.length} files`);
  expect(total).toBeLessThan(150 * 1024);
});

test("offline fallback page renders", async ({ page }) => {
  await page.goto("/~offline");
  await expect(page.getByRole("heading", { name: "You're offline" })).toBeVisible();
});

test("signed-out users are sent to login from protected pages", async ({ page }) => {
  await page.goto("/orders");
  await expect(page).toHaveURL(/\/login\?next=%2Forders/);
  await expect(page.getByRole("heading", { name: "Sign in or create an account" })).toBeVisible();
});

test("login rejects an invalid phone number", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("textbox", { name: "WhatsApp number" }).fill("12345");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Send my code" }).click();
  await expect(page.getByText("Enter a valid WhatsApp number")).toBeVisible();
});
