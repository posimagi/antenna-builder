import { expect, test } from "@playwright/test";
import { copies, dipole, menu } from "./editor.ts";

const metadata = "**/version.json?*";
const newId = "0123456789abcdef";

test("returning to the tab clears an update notice after a rollback", async ({ page }) => {
  await page.route(metadata, route => route.fulfill({ json: { id: newId, version: "0.2.0" } }));
  await page.goto("./");
  const notice = page.getByRole("button", { name: "Update available" });
  await expect(notice).toBeVisible();
  await page.unroute(metadata);
  await page.evaluate(() => {
    const now = Date.now() + 6 * 60_000;
    Date.now = () => now;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(notice).toHaveCount(0);
});

test("the running build, source and license list work at a nested URL", async ({ page }) => {
  await page.goto("./");
  const response = await page.request.get("./version.json");
  expect(response.ok()).toBe(true);
  const { id, commit } = await response.json();
  await expect(page.locator('meta[name="antenna-builder"]')).toHaveAttribute("content", id);
  await menu(page, "Help", "Check for updates");
  await expect(page.getByRole("dialog")).toContainText("running the current build");
  expect(await page.getByText("Source code", { exact: true }).getAttribute("href")).toContain("/tree/" + commit);
  await page.getByText("Read their licenses").click();
  await expect(page.locator(".legal")).toContainText("nec2c-wasm");
  await expect(page.locator(".legal")).toContainText("react");
});

test("a new build only reloads after a confirmed save", async ({ page }) => {
  await copies(page);
  await page.goto("./");
  await dipole(page);
  await page.getByLabel("Project name").fill("Do not lose this");
  await page.route(metadata, route => route.fulfill({ json: { id: newId, version: "0.2.0" } }));
  await menu(page, "Help", "Check for updates");
  await expect(page.getByRole("dialog")).toContainText("A new build is available");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Update available" }).click();
  const save = page.getByRole("button", { name: "Save and reload" });
  await save.click();
  await page.getByText("Keep editing").click();
  await expect(page.getByLabel("Project name")).toHaveValue("Do not lose this");
  await expect(page.locator(".unsaved")).toBeVisible();
  await expect(page).not.toHaveURL(/build=/);
  const downloading = page.waitForEvent("download");
  await save.click();
  expect((await downloading).suggestedFilename()).toBe("Do not lose this.yaml");
  await page.getByText("Yes, it's saved").click();
  await expect(page).toHaveURL(new RegExp("/preview/\\?build=" + newId + "$"));
  await expect(page.locator(".new")).toBeVisible();
});

test("automatic checks can be turned off and a failed manual check leaves the project open", async ({ page }) => {
  await page.goto("./");
  await menu(page, "Help", "Check for updates automatically");
  let checks = 0;
  await page.route(metadata, route => { checks++; return route.fulfill({ status: 503 }); });
  await page.reload();
  await dipole(page);
  expect(checks).toBe(0);
  await menu(page, "Help", "Check for updates");
  await expect(page.getByRole("dialog").getByRole("status")).toContainText("couldn't be checked");
  expect(checks).toBe(1);
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Project name")).toHaveValue(/dipole/);
});
