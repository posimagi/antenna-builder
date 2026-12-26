import { existsSync } from "node:fs";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { findNec5 } from "../../../packages/engines/src/index.ts";
import { expect, launch, shot, test } from "./launch.ts";

const open = async (page: Page, name: string) => {
  if (!(await page.locator("dialog").isVisible())) await page.getByRole("button", { name: "New", exact: true }).click();
  await page.locator(".starters button", { hasText: name }).first().click();
};
const settled = async (page: Page) => {
  await expect(page.locator(".results .tiles")).toBeVisible();
  await expect(page.locator(".results")).toHaveAttribute("aria-busy", "false");
  await expect(page.locator(".results")).not.toHaveClass(/stale/);
};
const tile = (page: Page, label: string) => page.locator(".tile", { hasText: label }).locator("b");
const number = async (page: Page, label: string) => parseFloat((await tile(page, label).innerText()).replace("−", "-"));
const block = (page: Page, id: string) => page.locator(`[data-block="${id}"]`);
const middle = async (l: ReturnType<Page["locator"]>) => { const b = (await l.boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
const drag = async (page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 12) => {
  await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(to.x, to.y, { steps }); await page.mouse.up();
};

test("every starter opens and gives results", async ({ page }) => {
  await expect(page.locator(".engine.ok")).toHaveText(/^NEC-5 x\d+/); // the one used last, without asking
  await shot(page, "welcome");
  for (const [name, file] of [["Dipole", "dipole"], ["Inverted V", "inverted-v"], ["Vertical with radials", "vertical"], ["End-fed half-wave", "efhw"], ["Fan dipole", "fan"], ["Off-center-fed dipole", "off-center"], ["ZS6BKW doublet", "doublet"],
    ["Delta loop", "delta"], ["Ground plane", "ground-plane"], ["Inverted L", "inverted-l"], ["Three-element Yagi for 2 m", "yagi-2m"], ["Three-element Yagi", "yagi"]]) {
    await open(page, name);
    await settled(page);
    expect(await number(page, "SWR"), name).toBeLessThan(2);
    await expect(page.locator(".check.error, .check.warn")).toHaveCount(0);
    await page.waitForTimeout(300);
    await shot(page, file);
  }
  await page.getByRole("tab", { name: "Pattern" }).click();
  await page.getByRole("button", { name: "Pattern", exact: true }).click();
  await page.waitForTimeout(300);
  await shot(page, "yagi-pattern");
  await page.getByRole("tab", { name: "Power" }).click();
  await shot(page, "yagi-power");
});

test("results are compared with a dipole, rated, and listed for all bands", async ({ page }) => {
  await open(page, "End-fed half-wave");
  await settled(page);
  await expect(page.locator(".unstable")).toHaveCount(0); // only problems are mentioned
  await page.getByRole("button", { name: "Compare with a dipole" }).click();
  await expect(page.locator(".legend")).toContainText("Dipole at 8.00 m");
  await expect(page.locator(".tile", { hasText: "Gain" })).toContainText(/dipole \d/);
  await shot(page, "compare-dipole");
  await page.getByRole("tab", { name: "All bands" }).click();
  await expect(page.locator(".all-bands tbody tr")).toHaveCount(3);
  await expect(page.locator(".all-bands")).not.toContainText("Calculating");
  await shot(page, "all-bands");
  await page.locator(".all-bands").getByRole("button", { name: "20 m" }).click();
  await expect(page.locator(".band.on")).toContainText("20 m");
  await settled(page);
  await page.getByRole("button", { name: /^Unpin/ }).click();
  await expect(page.locator(".legend")).toHaveCount(0);
});

test("the detail of the calculation can be changed, for everything and for one part", async ({ page }) => {
  await open(page, "Dipole");
  await settled(page);
  await page.getByRole("button", { name: "Detail", exact: true }).click();
  const box = page.locator("dialog"), said = async () => parseInt(/has (\d+) segments/.exec(await box.innerText())?.[1] ?? "0", 10);
  await expect.poll(said).toBeGreaterThan(40);
  const usual = await said();
  await shot(page, "detail");
  await box.getByLabel("Segments at open ends").selectOption("same");
  await expect.poll(said).toBeLessThan(usual);
  const each = box.getByLabel("Segments per half wavelength");
  await each.fill("5"); await expect(each).toHaveAttribute("aria-invalid", "true");
  await each.fill("100"); await each.press("Enter");
  await expect.poll(said).toBeGreaterThan(90);
  await box.getByLabel("Segments beside feedpoints").selectOption("same");
  await box.getByRole("button", { name: "Use the usual settings" }).click();
  await expect.poll(said).toBe(usual);
  await box.getByRole("button", { name: "Done" }).click();
  await page.locator('.bar[aria-label^="Dipole"] .grip').click();
  const own = page.locator(".inspector").getByLabel("Segments");
  await expect(own).toHaveValue(""); await expect(own).toHaveAttribute("placeholder", "automatic");
  await own.fill("30"); await own.press("Enter");
  await settled(page);
  await expect(page.locator(".unstable")).toHaveCount(0);
  await own.fill("1"); await own.press("Enter");
  await expect(page.locator(".unstable")).toContainText("isn't stable"); await expect(page.locator(".unstable")).toContainText("may be too low");
  await shot(page, "unstable");
  await own.fill("30"); await own.press("Enter");
  await expect(page.locator(".unstable")).toHaveCount(0);
  await settled(page);
  await page.getByRole("button", { name: "Detail", exact: true }).click();
  await expect.poll(said).toBe(30);
  await expect(box).toContainText("With a number of their own: Dipole");
});

test("the About window has the license, the disclaimer, and the update settings", async ({ app, page }) => {
  await open(page, "Dipole");
  expect(await app.evaluate(({ app: a, BrowserWindow }) => [a.getName(), BrowserWindow.getAllWindows()[0].getTitle()])).toEqual(["K9EO Antenna Builder", expect.stringMatching(/ – K9EO Antenna Builder$/)]);
  await page.getByRole("button", { name: "About" }).click();
  const box = page.locator("dialog"), auto = box.getByLabel("Check for updates automatically");
  await expect(box).toContainText(/Version \d+\.\d+\.\d+/);
  for (const x of ["THERE IS NO WARRANTY FOR THE PROGRAM", "IN NO EVENT", "Contact with power lines can kill"]) await expect(box.getByRole("region", { name: "Disclaimer" })).toContainText(x);
  await box.getByRole("button", { name: "Check for updates" }).click();
  await expect(box.getByRole("status")).toContainText("can't check for updates yet");
  await expect(auto).not.toBeChecked(); await auto.check();
  await shot(page, "about");
  await box.getByText("GNU General Public License, version 3", { exact: true }).click();
  await expect(box.locator("pre")).toContainText("TERMS AND CONDITIONS");
  await page.keyboard.press("Escape"); await expect(box).toHaveCount(0);
  await page.getByRole("button", { name: "About" }).click(); await expect(auto).toBeChecked();
  expect((await page.evaluate(() => window.app.settings())).autoUpdate).toBe(true);
});

test("custom soil takes numbers and refuses nonsense", async ({ page }) => {
  await open(page, "Vertical with radials");
  await settled(page);
  const average = await number(page, "Radiated");
  await page.locator("header label", { hasText: "Ground" }).locator("select").selectOption("custom");
  const sigma = page.getByLabel("Conductivity (S/m)");
  await expect(sigma).toHaveValue("0.005"); // starts from what it was
  await sigma.fill("-2"); await sigma.press("Enter");
  await expect(sigma).toHaveAttribute("aria-invalid", "true");
  await sigma.fill("5"); await sigma.press("Enter");
  await page.getByLabel("Dielectric constant").fill("81"); await page.getByLabel("Dielectric constant").press("Enter");
  await settled(page);
  expect(await number(page, "Radiated")).toBeGreaterThan(average + 20); // as good as salt water
  await shot(page, "custom-soil");
});

test("sliding an element on its boom updates everything and undoes in one step", async ({ page }) => {
  await open(page, "Three-element Yagi");
  await settled(page);
  const director = page.locator('.bar[aria-label^="Director"]'), before = await director.getAttribute("aria-label");
  const grip = await middle(director.locator(".grip"));
  await page.mouse.move(grip.x, grip.y);
  await page.mouse.down();
  await page.mouse.move(grip.x - 60, grip.y, { steps: 10 });
  await page.waitForTimeout(500);
  await shot(page, "yagi-dragging");
  await page.mouse.up();
  await expect(director).not.toHaveAttribute("aria-label", before!);
  await settled(page);
  await shot(page, "yagi-dragged");
  await page.keyboard.press("Control+z");
  await expect(director).toHaveAttribute("aria-label", before!);
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  await director.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(director).not.toHaveAttribute("aria-label", before!);
});

test("a dipole can be built from nothing", async ({ page }) => {
  await page.locator("dialog").getByRole("button", { name: "Empty canvas" }).click();
  await page.locator(".palette").getByText("Mast").click();
  await page.keyboard.press("/");
  await page.getByLabel("Part name").fill("driven");
  await page.keyboard.press("Enter");
  await shot(page, "building");
  for (const part of ["Feedline", "Transmitter"]) await page.locator(".palette").getByText(part, { exact: true }).click();
  await shot(page, "built");
  await settled(page);
  await expect(page.locator(".check.error")).toHaveCount(0);
});

test("parts are dropped onto supports and wired by dragging", async ({ page }) => {
  await page.locator("dialog").getByRole("button", { name: "Empty canvas" }).click();
  await page.locator(".palette").getByText("Mast").click();
  const mast = (await block(page, "mast").boundingBox())!;
  await drag(page, await middle(page.locator(".palette").getByText("Parasitic element")), { x: mast.x + mast.width / 2 + 5, y: mast.y + mast.height * 0.4 });
  await expect(page.locator(".bar.metal")).toHaveCount(1);
  await expect(page.locator(".inspector")).toContainText("Mounted");
  await expect(page.locator(".box.loose")).toHaveCount(0);
  await shot(page, "dropped");
  await page.locator(".palette").getByText("Transmitter").click();
  await page.locator(".palette").getByText("Feedline").click();
  await shot(page, "wiring");
  await expect(page.locator(".wire")).not.toHaveCount(0);
  await page.locator(".wire .hit").first().click({ force: true });
  await page.keyboard.press("Delete");
  await expect(page.locator(".pin.open").first()).toBeVisible();
  await expect(page.locator(".check.error").first()).toBeVisible();
  const lines = await page.locator(".wire").count(), open = await page.locator(".pin.open").all();
  await drag(page, await middle(open[0].locator("circle").last()), await middle(open[1].locator("circle").last()));
  await expect(page.locator(".wire")).toHaveCount(lines + 1);
});

test("settings are checked as they are typed, take formulas, and change with the units", async ({ page }) => {
  await open(page, "Dipole");
  await settled(page);
  await page.locator('.bar[aria-label^="Dipole"] .grip').click();
  const length = page.locator(".inspector").getByLabel("Length");
  await length.fill("purple");
  await expect(page.locator(".inspector .wrong")).toBeVisible();
  await shot(page, "bad-value");
  await length.fill("11");
  await length.press("Enter");
  await expect(length).toHaveValue("11 m");
  await settled(page);
  const longer = await number(page, "SWR");
  await page.getByRole("button", { name: /Trim length/ }).click();
  await expect(page.locator(".trim [role=status]")).toContainText("Set to", { timeout: 30_000 });
  await settled(page);
  expect(await number(page, "SWR")).toBeLessThan(longer);
  const target = page.getByLabel("Trim for, in MHz"), quick = page.getByRole("group", { name: "Frequencies to trim for" });
  await expect(quick.getByRole("button")).toHaveText([/CW\/digital.*14\.075/, /Mid-band.*14\.175/, /Voice.*14\.250/]);
  await quick.getByRole("button", { name: /CW/ }).click();
  await expect(target).toHaveValue("14.075");
  await settled(page);
  await expect(page.locator(".results h2")).toContainText("14.075");
  await page.getByRole("button", { name: /Trim length.*14\.075/ }).click();
  await expect(page.locator(".trim [role=status]")).toContainText("at 14.075 MHz, was", { timeout: 30_000 });
  await settled(page);
  await shot(page, "trimmed-for-cw");
  await target.fill("7.1"); await target.press("Enter");
  await expect(page.locator(".trim .wrong")).toContainText("14.000 to 14.350");
  await expect(page.getByRole("button", { name: /Trim length/ })).toBeDisabled();
  await target.fill("14060"); await target.press("Enter");
  await expect(target).toHaveValue("14.060");
  await length.fill("33 ft 6 in");
  await length.press("Enter");
  await expect(page.locator(".trim [role=status]")).toHaveCount(0);
  await expect(page.locator(".comes-to").first()).toContainText("10.2");
  await page.getByLabel("Units").selectOption("feet");
  await settled(page);
  await shot(page, "feet");
});

test("pinned results stay on the charts, in the dark as well", async ({ page }) => {
  await open(page, "Dipole");
  await settled(page);
  await page.getByRole("button", { name: "Pin to compare" }).click();
  await page.getByLabel("Ground").selectOption({ index: 0 });
  await settled(page);
  await expect(page.locator(".series.pinned")).toHaveCount(1);
  await page.getByLabel("Theme").selectOption("dark");
  await page.getByRole("tab", { name: "Pattern" }).click();
  await page.locator('.box[aria-label^="Coax"]').click();
  await page.waitForTimeout(300);
  await shot(page, "dark");
  await page.getByRole("tab", { name: "SWR" }).click();
  await page.locator(".chart svg").hover({ position: { x: 90, y: 80 } });
  await shot(page, "dark-swr");
  await page.getByRole("button", { name: "Enlarge" }).nth(1).click();
  await page.waitForTimeout(300);
  await shot(page, "view-enlarged");
  await page.getByRole("button", { name: "Back to all panes" }).click();
  await page.getByRole("button", { name: "Enlarge" }).nth(2).click();
  await page.getByRole("tab", { name: "Pattern" }).click();
  await page.waitForTimeout(200);
  await shot(page, "results-enlarged");
});

test("a project is saved and opened again, and a bad file is refused", async ({ app, page, folder }) => {
  await open(page, "End-fed half-wave");
  await settled(page);
  const file = join(folder, "mine.antenna");
  await app.evaluate(({ dialog }, f) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: f })) as never;
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [f] })) as never;
  }, file);
  await page.getByLabel("Project name").fill("My wire");
  await page.keyboard.press("Control+s");
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  expect(JSON.parse(await readFile(file, "utf8")).name).toBe("My wire");
  await open(page, "Dipole");
  await expect(page.getByLabel("Project name")).toHaveValue("20 m dipole");
  await page.keyboard.press("Control+o");
  await expect(page.getByLabel("Project name")).toHaveValue("My wire");
  await writeFile(file, "{ not a project");
  await page.keyboard.press("Control+o");
  await expect(page.locator(".check.error")).toBeVisible();
  await expect(page.getByLabel("Project name")).toHaveValue("My wire");
  await page.getByRole("button", { name: "Engine input" }).click();
  await expect(page.locator(".deck")).toContainText("GW");
  await shot(page, "deck");
});

test("files start in Documents, and then wherever the user went last", async ({ app, page, folder }) => {
  const asked = () => app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked);
  const answer = (path: string | null) => app.evaluate(({ dialog }, f) => { // null is a click on Cancel
    const g = globalThis as unknown as { asked: string[] }; g.asked ??= [];
    dialog.showSaveDialog = (async (_w: unknown, o: { defaultPath: string }) => { g.asked.push(o.defaultPath); return { canceled: !f, filePath: f ?? "" }; }) as never;
    dialog.showOpenDialog = (async (_w: unknown, o: { defaultPath: string }) => { g.asked.push(o.defaultPath); return { canceled: !f, filePaths: f ? [f] : [] }; }) as never;
  }, path);
  const usual = await app.evaluate(({ app: a }) => a.getPath(process.platform === "linux" ? "home" : "documents"));
  const one = join(folder, "one"), two = join(folder, "two"), name = "20 m dipole.antenna";
  await mkdir(one); await mkdir(two);
  await open(page, "Dipole");
  const saveAs = page.getByRole("button", { name: "Save as" }), openFile = page.getByRole("button", { name: "Open", exact: true });
  await answer(null); await saveAs.click(); await saveAs.click();
  await expect.poll(asked).toEqual([join(usual, name), join(usual, name)]); // canceling changes nothing
  await answer(join(one, name)); await saveAs.click();
  await expect.poll(() => existsSync(join(one, name))).toBe(true);
  await cp(join(one, name), join(two, name));
  await answer(join(two, name)); await openFile.click(); await saveAs.click();
  await expect.poll(asked).toEqual([join(usual, name), join(usual, name), join(usual, name), one, join(two, name)]);
  await answer(null); await rm(two, { recursive: true }); await openFile.click();
  await expect.poll(async () => (await asked()).at(-1)).toBe(usual); // the folder is gone
});

const selector = (page: Page) => page.locator("button.engine"), menu = (page: Page) => page.locator("#engines");

test.describe("on the first launch", () => {
  test.use({ engine: null });

  test("an arrow points to the red engine selector, and an engine is remembered once it is added", async ({ app, page, folder }) => {
    await expect(page.locator(".add-engine")).toContainText("Add an engine");
    await expect(page.locator("dialog")).toHaveCount(0); // nothing is in the way
    await expect(selector(page)).toContainText("No engine");
    const look = await page.evaluate(() => {
      const arrow = document.querySelector(".add-engine svg")!, a = arrow.getBoundingClientRect(), b = document.querySelector("button.engine")!.getBoundingClientRect();
      return { color: getComputedStyle(document.querySelector("button.engine")!).backgroundColor, moving: arrow.getAnimations().some((x) => x.playState === "running"), off: Math.abs(a.x + a.width / 2 - b.x - b.width / 2), below: a.y - b.bottom };
    });
    expect(look).toMatchObject({ color: "rgb(217, 54, 54)", moving: true }); expect(look.off).toBeLessThan(2); expect(look.below).toBeGreaterThan(0); expect(look.below).toBeLessThan(25);
    await shot(page, "first-launch");

    await selector(page).click();
    await expect(page.locator(".add-engine")).toHaveCount(0); // the list is open, so the arrow has done its work
    await expect(menu(page)).toContainText(/NEC-5 x\d+ is on this computer/);
    await shot(page, "engine-found");
    await app.evaluate(({ dialog }) => { dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: ["C:\\Windows\\System32\\where.exe"] })) as never; });
    await menu(page).getByRole("button", { name: "Choose the program file" }).click();
    await expect(menu(page)).toContainText("where.exe wasn't added.");
    expect((await page.evaluate(() => window.app.settings())).engines).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(page.locator(".add-engine")).toBeVisible();

    await selector(page).click();
    await menu(page).getByRole("button", { name: "Add it" }).click();
    await expect(page.locator("dialog")).toContainText("Welcome"); // the next step follows by itself
    await expect(selector(page)).toHaveClass(/ok/); await expect(page.locator(".add-engine")).toHaveCount(0);
    await open(page, "Dipole");
    await settled(page);
    await selector(page).click();
    await expect(menu(page).locator("li")).toHaveCount(1); await expect(menu(page).locator("li")).toContainText("in use");
    await shot(page, "engine-list");

    await app.close();
    const again = await launch(folder), next = await again.firstWindow();
    await expect(selector(next)).toHaveClass(/ok/); await expect(selector(next)).toContainText(/NEC-5 x\d+/);
    await expect(next.locator(".add-engine")).toHaveCount(0);
    await open(next, "Dipole");
    await settled(next);
    await again.close();
  });

  test("the app can be looked at without an engine", async ({ page }) => {
    await page.getByRole("button", { name: "look around first" }).click();
    await open(page, "Dipole");
    await expect(page.locator(".add-engine")).toHaveCount(0);
    await expect(selector(page)).toHaveClass(/bad/);
    await expect(page.locator(".results")).toContainText("there is no engine yet");
    await shot(page, "no-engine");
    await page.locator(".results").getByRole("button", { name: "Add an engine" }).click();
    await menu(page).getByRole("button", { name: "Add it" }).click();
    await settled(page);
    await expect(page.locator("dialog")).toHaveCount(0); // someone who is building isn't interrupted
  });
});

test.describe("with an engine that comes and goes", () => {
  test.use({ engine: async ({ folder }, use) => { const copy = join(folder, "NEC5CL_copy.exe"); await cp((await findNec5())!, copy); await use(copy); } });

  test("the selector turns red when the engine is lost, and it can be connected again", async ({ page, engine }) => {
    await open(page, "Dipole");
    await settled(page);
    await rm(engine!, { maxRetries: 10, retryDelay: 100 });
    await page.getByLabel("Ground").selectOption({ index: 0 });
    await expect(selector(page)).toHaveClass(/bad/); await expect(selector(page)).toContainText("isn't connected");
    await expect(page.locator(".results")).toContainText("There is no program at this location"); await expect(page.locator(".band small")).toHaveCount(0);
    await expect(page.locator(".add-engine")).toHaveCount(0); // it is still in the list
    await page.locator(".results").getByRole("button", { name: "Show engines" }).click();
    await expect(menu(page).locator("li")).toContainText("not connected");
    await shot(page, "engine-lost");
    await menu(page).locator(".pick").click(); // still gone
    await expect(menu(page)).toContainText("There is no program at this location"); await expect(menu(page)).toBeVisible();
    await cp((await findNec5())!, engine!);
    await menu(page).locator(".pick").click();
    await expect(menu(page)).toBeHidden(); await expect(selector(page)).toHaveClass(/ok/);
    await settled(page);
    await selector(page).click();
    await menu(page).getByRole("button", { name: /^Remove/ }).click();
    await expect(page.locator(".results .tiles")).toBeVisible(); // what is there is still right
    await page.keyboard.press("Escape");
    await expect(page.locator(".add-engine")).toBeVisible(); await expect(selector(page)).toContainText("No engine");
    expect(await page.evaluate(() => window.app.settings())).toMatchObject({ engines: [] });
  });
});

test.describe("with an engine that is gone at the start", () => {
  test.use({ engine: "C:\\No such folder\\NEC5CL_x13.exe" });

  test("the selector is red and says which one, without an arrow", async ({ page }) => {
    await expect(selector(page)).toHaveClass(/bad/); await expect(selector(page)).toContainText("NEC-5 x13 isn't connected");
    await expect(page.locator(".add-engine")).toHaveCount(0);
    await open(page, "Dipole");
    await expect(page.locator(".results")).toContainText("no engine is connected");
  });
});
