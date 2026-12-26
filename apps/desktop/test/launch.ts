import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron, type ElectronApplication, type Page, test as base } from "@playwright/test";
import { findNec5 } from "../../../packages/engines/src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));

/** The real app, off the screen, with the settings in this folder. */
export function launch(folder: string) {
  const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
  return _electron.launch({ colorScheme: null, args: [join(here, "..")], env: { ...env, APP_TEST: "1", APP_DATA: join(folder, "data") } as Record<string, string> });
}

/** `engine` is the one in the list at the start. Without it the list is empty, as on the first launch. */
export const test = base.extend<{ app: ElectronApplication; page: Page; folder: string; engine: string | null }>({
  // eslint-disable-next-line no-empty-pattern
  folder: async ({}, use) => { const d = await mkdtemp(join(tmpdir(), "antenna-builder-test-")); await use(d); await rm(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); },
  // eslint-disable-next-line no-empty-pattern
  engine: async ({}, use) => { await use(await findNec5()); },
  app: async ({ folder, engine }, use) => {
    if (engine) {
      await mkdir(join(folder, "data"));
      await writeFile(join(folder, "data", "settings.local.json"), JSON.stringify({ engines: [{ path: engine, name: "NEC-5", version: "x13" }], engine }));
    }
    const app = await launch(folder);
    await use(app);
    await app.close();
  },
  page: async ({ app, engine }, use, info) => {
    const page = await app.firstWindow(), problems: string[] = [];
    page.on("pageerror", (e) => problems.push(String(e)));
    page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
    await page.locator(engine ? "dialog" : ".add-engine").waitFor(); // with an engine, the app always opens with the sheet of antennas
    await use(page);
    if (problems.length) { info.annotations.push({ type: "console", description: problems.join("\n") }); throw new Error(`The app reported errors:\n${problems.join("\n")}`); }
  },
});
export { expect } from "@playwright/test";
export const shot = (page: Page, name: string) => page.screenshot({ path: join(here, "../../../test-results/screens", `${name}.png`) });
