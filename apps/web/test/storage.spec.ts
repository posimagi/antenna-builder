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

test("turning storage off removes this tab's draft without erasing other recovery copies", async ({ page, context }) => {
  await page.goto("./");
  await recent(page).click();
  await keep(page).check();
  await page.getByText("Done", { exact: true }).click();
  const previous = await context.newPage();
  await previous.goto("./");
  await dipole(previous);
  await name(previous).fill("Closed tab");
  await expect.poll(() => draftNames(page)).toEqual(["Closed tab"]);
  await previous.close();
  await dipole(page);
  await name(page).fill("Current tab");
  await expect.poll(() => draftNames(page)).toEqual(["Closed tab", "Current tab"]);
  await menu(page, "File", "Recent files and drafts…");
  await keep(page).uncheck();
  await expect.poll(() => draftNames(page)).toEqual(["Closed tab"]);
  await page.getByText("Done", { exact: true }).click();
  await expect(name(page)).toHaveValue("Current tab");
  await expect(page.locator(".unsaved")).toBeVisible();
});

test("storage recovers after a failed open and after the database is deleted", async ({ page }) => {
  // Install the one-shot failure in the page's own JavaScript context.
  await page.addInitScript(() => {
    const original = IDBFactory.prototype.open;
    IDBFactory.prototype.open = () => {
      IDBFactory.prototype.open = original;
      throw new DOMException("Temporarily blocked", "SecurityError");
    };
  });
  await page.goto("./");
  await recent(page).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByText("Done", { exact: true }).click();
  await recent(page).click();
  await expect(keep(page)).toBeEnabled();
  await page.getByText("Done", { exact: true }).click();
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase("antenna-builder:" + new URL(".", location.href).pathname);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  }));
  await recent(page).click();
  await expect(keep(page)).toBeEnabled();
});

test("recent handles persist across reloads and saved projects lose their draft", async ({ page }) => {
  await direct(page);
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

test("the website theme overrides the system and old app preferences", async ({ page, context }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("./");
  await page.evaluate(() => {
    const path = new URL(".", location.href).pathname;
    localStorage.setItem("antenna-builder:" + path + ".settings", JSON.stringify({ theme: "dark", units: "feet" }));
  });
  await page.reload();
  const html = page.locator("html");
  await expect(html).toHaveCSS("color-scheme", "light");
  await expect(page.locator(".new").getByLabel("Feet and inches")).toBeChecked();
  await page.getByRole("menuitem", { name: "View" }).click();
  await expect(page.getByRole("menu", { name: "View" })).not.toContainText("Theme");
  await page.keyboard.press("Escape");

  const site = await context.newPage();
  await site.goto("./");
  await site.evaluate(() => localStorage.setItem("k9eo-theme", "classic-dark"));
  await expect(html).toHaveCSS("color-scheme", "dark");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(21, 20, 26)");
  await page.reload();
  await expect(html).toHaveCSS("color-scheme", "dark");
  await site.evaluate(() => localStorage.setItem("k9eo-theme", "classic-light"));
  await expect(html).toHaveCSS("color-scheme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(246, 245, 242)");
  await site.evaluate(() => localStorage.removeItem("k9eo-theme"));
  await expect(html).toHaveCSS("color-scheme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(html).toHaveCSS("color-scheme", "light");
});

test("the theme picker shares the site's choices and can return to System", async ({ page, context }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("./");
  const toggle = page.getByRole("button", { name: "Theme", exact: true });
  const choices = page.getByRole("menu", { name: "Theme" }).getByRole("menuitemradio");
  await toggle.focus();
  await page.keyboard.press("ArrowDown");
  await expect(choices).toHaveText(["System", "Light", "Dark"]);
  await expect(choices.first()).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(await page.evaluate(() => localStorage.getItem("k9eo-theme"))).toBe("classic-dark");
  await page.reload();
  await toggle.click();
  await expect(choices.last()).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator(".new")).toBeVisible();
  await context.addCookies([{ name: "k9eo-theme", value: "dark", url: new URL("/", page.url()).href }]);
  await toggle.click();
  await choices.nth(1).click();
  await expect(page.locator("html")).toHaveCSS("color-scheme", "light");
  await page.reload();
  await toggle.click();
  await expect(choices.nth(1)).toHaveAttribute("aria-checked", "true");
  await choices.first().click();
  expect(await page.evaluate(() => localStorage.getItem("k9eo-theme"))).toBeNull();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
});

test("the site cookie takes precedence and app settings stay independent", async ({ page, context }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("./");
  await page.evaluate(() => localStorage.setItem("k9eo-theme", "classic-light"));
  await context.addCookies([{ name: "k9eo-theme", value: "dark", url: new URL("/", page.url()).href }]);
  await page.reload();
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await menu(page, "Config", "Feet and inches");
  await page.reload();
  await expect(page.locator(".new").getByLabel("Feet and inches")).toBeChecked();
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await context.clearCookies({ name: "k9eo-theme" });
  await page.reload();
  await expect(page.locator("html")).toHaveCSS("color-scheme", "light");
});

test("blocking site storage still allows editing and saving a copy", async ({ page }) => {
  await copies(page);
  await page.addInitScript(() => {
    Object.defineProperty(document, "cookie", { get() { throw new DOMException("Blocked", "SecurityError"); } });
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
