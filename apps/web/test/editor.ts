import { expect, type Page, test } from "@playwright/test";

export async function menu(page: Page, top: string, item: string) {
  await page.getByRole("menuitem", { name: top, exact: true }).click();
  await page.getByRole("menu").getByText(item, { exact: true }).click();
}

export async function dipole(page: Page) {
  await page.locator(".new").getByRole("checkbox", { name: "20 m · 14 MHz", exact: true }).check();
  await page.locator(".new").getByText("Dipole", { exact: true }).click();
  await page.getByText("From design", { exact: true }).click();
}

export async function swr(page: Page) {
  const tile = page.locator(".tile").filter({ hasText: "SWR" }).first().locator("b");
  await expect(tile).toBeVisible();
  await expect(page.locator(".results")).toHaveAttribute("aria-busy", "false");
  return parseFloat(await tile.innerText());
}

export async function copies(page: Page) {
  await page.addInitScript(() => Object.assign(window, { showOpenFilePicker: undefined, showSaveFilePicker: undefined }));
}

// Pick real, writable files in the browser's temporary profile. Only the system dialogs are substituted.
export async function direct(page: Page) {
  await page.addInitScript(() => {
    const pick = async () => (await navigator.storage.getDirectory()).getFileHandle("test.yaml", { create: true });
    Object.assign(window, { showOpenFilePicker: async () => [await pick()], showSaveFilePicker: pick });
  });
  await page.goto("./");
  // Some WebKit builds expose getDirectory but reject it in a private browsing context.
  // They still run the ordinary download and upload tests.
  if (page.context().browser()?.browserType().name() === "webkit") {
    const supported = await page.evaluate(async () => {
      try { await navigator.storage.getDirectory(); return true; }
      catch { return false; }
    });
    test.skip(!supported, "WebKit's private context has no file system for picker fixtures.");
  }
}
