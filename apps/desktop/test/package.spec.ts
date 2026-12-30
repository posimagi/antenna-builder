// Starts the packaged app from the folder release, and calculates an antenna with it. Skipped without one: npm run package --workspace apps/desktop
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron, expect, test } from "@playwright/test";

const release = join(dirname(fileURLToPath(import.meta.url)), "../release"), inMac = "Antenna Builder.app/Contents/MacOS/Antenna Builder";
const program = { win32: ["win-unpacked/Antenna Builder.exe"], linux: ["linux-unpacked/antenna-builder"], darwin: [`mac${process.arch === "arm64" ? "-arm64" : ""}/${inMac}`] }[process.platform as string]?.map((x) => join(release, x)).find((x) => existsSync(x));

test("the packaged app opens, calculates with NEC-2, and has its licenses", async () => {
  test.skip(!program || process.env.APP_PACKAGE !== "1", "There is no package to try.");
  const folder = mkdtempSync(join(tmpdir(), "Antenna Builder package ")), { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
  // Only the installed app has permission for Chromium's sandbox on Ubuntu, so this one goes without it.
  const app = await _electron.launch({ executablePath: program!, args: process.platform === "linux" ? ["--no-sandbox"] : [], env: { ...env, APP_TEST: "1", APP_DATA: join(folder, "data") } as Record<string, string> });
  try {
    const page = await app.firstWindow();
    expect(await app.evaluate(({ app: a }) => a.isPackaged)).toBe(true);
    const start = page.locator(".new"), results = page.locator(".results"), swr = results.locator(".tile", { hasText: "SWR" }).first().locator("b");
    await start.getByRole("checkbox", { name: "20 m · 14 MHz", exact: true }).check(); await start.getByText("Dipole", { exact: true }).click(); await start.getByRole("button", { name: "From design" }).click();
    await expect(results.locator(".tiles")).toBeVisible({ timeout: 60_000 }); await expect(results).toHaveAttribute("aria-busy", "false");
    const value = parseFloat(await swr.innerText()); expect(value).toBeGreaterThanOrEqual(1); expect(value).toBeLessThan(3);
    await expect(page.locator("header")).toContainText("NEC-2");
    expect((await page.evaluate(() => window.app.licenses())).map((x) => x.name)).toContain("electron");
    await app.evaluate(({ shell }) => { shell.openPath = async (file) => { (globalThis as unknown as { went: string }).went = file; return ""; }; });
    await page.evaluate(() => window.app.openChromiumLicenses()); expect(await app.evaluate(() => (globalThis as unknown as { went: string }).went)).toContain("LICENSES.chromium.html");
  } finally { await app.close(); rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
});
