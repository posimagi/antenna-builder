import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron, type ElectronApplication, type Page, test as base } from "@playwright/test";

const here = dirname(fileURLToPath(import.meta.url));

/** The real app with a settings folder of its own, off the screen. */
export const test = base.extend<{ app: ElectronApplication; page: Page; folder: string }>({
  // eslint-disable-next-line no-empty-pattern
  folder: async ({}, use) => { const d = await mkdtemp(join(tmpdir(), "antenna-builder-test-")); await use(d); await rm(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); },
  app: async ({ folder }, use) => {
    const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
    const app = await _electron.launch({ colorScheme: null, args: [join(here, "..")], env: { ...env, APP_TEST: "1", APP_DATA: join(folder, "data") } as Record<string, string> });
    await use(app);
    await app.close();
  },
  page: async ({ app }, use, info) => {
    const page = await app.firstWindow(), problems: string[] = [];
    page.on("pageerror", (e) => problems.push(String(e)));
    page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
    await page.locator("dialog").waitFor(); // the first start always opens with the welcome sheet
    await use(page);
    if (problems.length) { info.annotations.push({ type: "console", description: problems.join("\n") }); throw new Error(`The app reported errors:\n${problems.join("\n")}`); }
  },
});
export { expect } from "@playwright/test";
export const shot = (page: Page, name: string) => page.screenshot({ path: join(here, "../../../test-results/screens", `${name}.png`) });
