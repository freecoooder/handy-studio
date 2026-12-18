import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

test("baseline smoke: renders home, passes /api/health, 0 console errors & 0 5xx", async ({ page, request }) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const serverErrors: string[] = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });
  page.on("response", (res) => {
    if (res.status() >= 500) {
      serverErrors.push(`${res.status()} ${res.url()}`);
    }
  });

  const healthRes = await request.get("/api/health");
  expect(healthRes.status()).toBe(200);
  const healthBody = await healthRes.json();
  expect(healthBody.status).toBe("ok");

  const homeRes = await page.goto("/", { waitUntil: "networkidle" });
  expect(homeRes?.status()).toBe(200);
  await expect(page.locator("main")).toBeVisible();

  const screenshotDir = process.env.SCREENSHOT_DIR;
  if (screenshotDir) {
    fs.mkdirSync(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, "desktop-home.png"), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(screenshotDir, "mobile-home.png"), fullPage: true });
  }

  expect(consoleErrors, `Console errors: ${consoleErrors.join("; ")}`).toEqual([]);
  expect(pageErrors, `Uncaught page errors: ${pageErrors.join("; ")}`).toEqual([]);
  expect(serverErrors, `Server 5xx errors: ${serverErrors.join("; ")}`).toEqual([]);
});
