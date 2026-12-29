import { expect, test, type Page } from "@playwright/test";
import { copies, dipole, direct, menu } from "./editor.ts";

const recent = (page: Page) => page.getByText("Recent files and drafts…", { exact: true });
const keep = (page: Page) => page.getByLabel("Keep drafts and recent files in this browser");
const name = (page: Page) => page.getByLabel("Project name");
const draftNames = (page: Page) => page.evaluate(async () => {
  const key = "antenna-builder:" + new URL(".", location.href).pathname;
  return new Promise<string[]>((resolve, reject) => {
    const open = indexedDB.open(key);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result, request = db.transaction("entries").objectStore("entries").getAll();
      request.onsuccess = () => resolve(request.result.filter(row => "text" in row).map(row => row.name).sort());
      db.close();
    };
  });
});

test("drafts are opt-in, independent in two tabs, and can be recovered and cleared", async ({ page, context }) => {
  await page.goto("./");
  await recent(page).click();
  await expect(keep(page)).not.toBeChecked();
  await keep(page).check();
  await page.getByText("Done", { exact: true }).click();
  await dipole(page);
  await name(page).fill("West field");
  const other = await context.newPage();
  await other.goto("./");
  await dipole(other);
  await name(other).fill("East field");
  await expect.poll(() => draftNames(page)).toEqual(["East field", "West field"]);
  await page.close();
  await menu(other, "File", "Recent files and drafts…");
  await other.getByText("West field", { exact: true }).click();
  await other.getByRole("dialog").getByText("Cancel").click();
  await expect(name(other)).toHaveValue("East field");
  await menu(other, "File", "Recent files and drafts…");
  await other.getByText("West field", { exact: true }).click();
  await other.getByText("Don't save", { exact: true }).click();
  await expect(name(other)).toHaveValue("West field");
  await expect(other.locator(".unsaved")).toBeVisible();
  await menu(other, "File", "Recent files and drafts…");
  await other.getByText("Clear all…").click();
  await other.getByText("Clear and turn off").click();
  await expect(keep(other)).not.toBeChecked();
  await expect.poll(() => draftNames(other)).toEqual([]);
  await expect(other.locator(".unsaved")).toBeVisible();
});

test("recent handles persist across reloads and saved projects lose their draft", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Direct pickers require Chromium.");
  await direct(page);
  await page.goto("./");
  await recent(page).click();
  await keep(page).check();
  await page.getByText("Done", { exact: true }).click();
  await dipole(page);
  await name(page).fill("Garden");
  await expect.poll(() => draftNames(page)).toEqual(["Garden"]);
  await page.keyboard.press("Control+s");
  await expect(page.locator(".unsaved")).toHaveCount(0);
  await expect.poll(() => draftNames(page)).toEqual([]);
  await page.reload();
  await recent(page).click();
  await page.getByRole("button", { name: "test.yaml" }).click();
  await expect(name(page)).toHaveValue("Garden");
  await expect(page.locator(".unsaved")).toHaveCount(0);
});

test("theme and units follow local preferences when available", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("./");
  await menu(page, "View", "Dark");
  await menu(page, "Config", "Feet and inches");
  await page.reload();
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await expect(page.locator(".new").getByLabel("Feet and inches")).toBeChecked();
  await menu(page, "View", "System");
  await expect(page.locator("html")).toHaveCSS("color-scheme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
});

test("blocking site storage still allows editing and saving a copy", async ({ page }) => {
  await copies(page);
  await page.addInitScript(() => {
    for (const key of ["localStorage", "indexedDB"]) Object.defineProperty(window, key, { get() { throw new DOMException("Blocked", "SecurityError"); } });
  });
  await page.goto("./");
  await recent(page).click();
  await expect(page.getByRole("alert")).toContainText("store data");
  await page.getByText("Done", { exact: true }).click();
  await dipole(page);
  await name(page).fill("Session");
  const download = page.waitForEvent("download");
  await page.keyboard.press("Control+s");
  expect((await download).suggestedFilename()).toBe("Session.yaml");
});
