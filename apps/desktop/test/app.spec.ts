import { existsSync } from "node:fs";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ElectronApplication, Locator, Page } from "@playwright/test";
import { findNec5 } from "../../../packages/engines/src/index.ts";
import { bandLabel, bandOf, BANDS, DESIGNS, PARTS } from "../../../packages/parts/src/index.ts";
import { expect, launch, shot, test } from "./launch.ts";

/** Picks something from the menu bar. */
const pick = async (page: Page, menu: string, item: string) => { await page.locator(".menubar .top", { hasText: menu }).click(); await command(page, item).click(); };
const command = (page: Page, item: string) => page.locator(`.drop [data-label="${item}"]`);
const start = (page: Page) => page.getByRole("main", { name: "New antenna" });
/** Makes a design, for the bands it was written for unless others are given. */
const open = async (page: Page, name: string, bands?: string[]) => {
  if (!(await start(page).isVisible())) await pick(page, "File", "New…");
  const d = DESIGNS.find((x) => x.label.toLowerCase().includes(name.toLowerCase()))!;
  for (const b of bands ?? d.project.bands) await start(page).getByRole("checkbox", { name: bandLabel(bandOf(b)), exact: true }).check();
  await start(page).getByText(d.label, { exact: true }).click();
  await start(page).getByRole("button", { name: "From design" }).click();
};
const groundChip = (page: Page) => page.getByRole("button", { name: /^Ground: / });
const pickGround = async (page: Page, name: string) => { await groundChip(page).click(); await page.locator("#ground-list").getByText(name, { exact: true }).click(); };
const settled = async (page: Page) => {
  await expect(page.locator(".results .tiles")).toBeVisible();
  await expect(page.locator(".results")).toHaveAttribute("aria-busy", "false");
  await expect(page.locator(".results")).not.toHaveClass(/stale/);
};
const tileOf = (page: Page, label: string) => page.locator(".tile", { has: page.locator("span").getByText(label, { exact: true }) });
const tile = (page: Page, label: string) => tileOf(page, label).locator("b");
const number = async (page: Page, label: string) => parseFloat((await tile(page, label).innerText()).replace("−", "-"));
const block = (page: Page, id: string) => page.locator(`[data-block="${id}"]`);
const middle = async (l: ReturnType<Page["locator"]>) => { const b = (await l.boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
const spot = (page: Page, ref: string) => page.locator(`[data-pin="${ref}"] circle`).last();
const drag = async (page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 12) => {
  await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(to.x, to.y, { steps }); await page.mouse.up();
};

test("every starter opens and gives results", async ({ page }) => {
  test.setTimeout(180_000);
  await expect(page.locator(".engine.ok")).toHaveText(/^NEC-5 x\d+/); // the one used last, without asking
  await shot(page, "welcome");
  for (const [name, file, band] of [["Dipole", "dipole"], ["Inverted V", "inverted-v"], ["Vertical with radials", "vertical"], ["End-fed half-wave", "efhw"], ["Fan dipole", "fan"], ["Off-center-fed dipole", "off-center"], ["ZS6BKW doublet", "doublet"],
    ["Delta loop", "delta"], ["Ground plane", "ground-plane"], ["Inverted L", "inverted-l"], ["Folded dipole", "folded"], ["Moxon beam", "moxon"], ["Gamma-matched Yagi", "gamma-yagi"], ["Hairpin-matched Yagi", "hairpin-yagi"],
    ["Wire with a remote tuner", "remote-tuner"], ["T vertical", "tee-top"], ["Shunt-fed tower", "shunt-tower"], ["Dish with feedhorn", "dish"], ["Three-element Yagi", "yagi-2m", "2m"], ["Three-element Yagi", "yagi"]]) {
    await open(page, name, band ? [band] : undefined);
    await settled(page);
    expect(await number(page, "SWR"), name).toBeLessThan(name === "Off-center-fed dipole" ? 4 : 2); // shown on its lowest band, where it is never close to 50 ohms
    await expect(page.locator(".check.error, .check.warn")).toHaveCount(0);
    if (file === "remote-tuner") await expect(page.locator(".chart .series.untuned")).toBeVisible();
    await page.waitForTimeout(300);
    await shot(page, file);
  }
  await page.getByRole("tab", { name: "Pattern" }).click();
  await page.waitForTimeout(300);
  await shot(page, "yagi-pattern");
  await page.getByRole("tab", { name: "Power" }).click();
  await shot(page, "yagi-power");
});

test("a dish shows its beamwidth, fits its feedhorn, and says when it is too small", async ({ page }) => {
  const field = (name: string) => page.getByRole("region", { name: "Selected Part" }).getByLabel(name, { exact: true });
  await page.getByRole("checkbox", { name: "20 m · 14 MHz", exact: true }).check(); await expect(page.getByRole("radio", { name: "Dish with feedhorn" })).toBeDisabled(); // not for shortwave
  await page.getByRole("checkbox", { name: "20 m · 14 MHz", exact: true }).uncheck();
  await open(page, "Dish with feedhorn", ["3cm"]); await settled(page);
  expect(await number(page, "Gain")).toBeGreaterThan(33); expect(await number(page, "Beamwidth")).toBeCloseTo(3.3, 0); expect(await number(page, "Radiated")).toBeGreaterThan(90);
  await block(page, "horn").first().focus(); await page.keyboard.press("Enter");
  const before = await field("Diameter").inputValue();
  await page.getByRole("button", { name: /^Fit to the dish at/ }).click(); await expect(page.getByText(/^Efficiency 6\d% at .*, was 6\d%\.$/)).toBeVisible();
  expect(await field("Diameter").inputValue()).not.toBe(before); await settled(page);
  await field("Mounted on").selectOption({ label: "Mast" }); await expect(tile(page, "Front-to-back")).toHaveText("–"); await expect(page.locator(".check.warn")).toContainText("has no feedhorn");
  await page.keyboard.press("Control+z"); await settled(page);
  await block(page, "dish").first().focus(); await page.keyboard.press("Enter"); await expect(field("Efficiency")).toHaveText(/^6\d%$/);
  await field("Diameter").fill("4 cm"); await expect(page.locator(".check.error")).toContainText("It needs at least 2."); await expect(page.locator(".results .empty")).toContainText("It needs at least 2.");
  await field("Diameter").fill("90 cm"); await settled(page); expect(await number(page, "Gain")).toBeGreaterThan(36);
  // Another feedhorn, dragged onto the dish from the parts list. The mast is right behind that place.
  await block(page, "horn").first().focus(); await page.keyboard.press("Delete"); await expect(page.locator(".check.warn")).toContainText("has no feedhorn");
  await drag(page, await middle(page.locator(".palette").getByRole("button", { name: "Feedhorn", exact: true })), await middle(block(page, "dish").locator("rect.grip")));
  await expect(field("Mounted on")).toHaveValue("dish"); await settled(page); expect(await number(page, "Gain")).toBeGreaterThan(36);
});

test("the 3D view starts with the antenna and its pattern, and the dimensions are in a tab beside it", async ({ app, page }) => {
  await open(page, "Three-element Yagi");
  await settled(page);
  const view = page.locator("section.view"), button = (name: string) => view.getByRole("button", { name, exact: true });
  /** Without the line at the bottom, whose buttons look different while one is used. */
  const picture = async () => { await page.waitForTimeout(300); const b = (await view.locator("canvas").boundingBox())!; return (await page.screenshot({ clip: { ...b, height: b.height - 36 } })).toString("base64"); };
  /** The largest difference of any color, of 255. The graphics card doesn't always round in the same way, so 0 is too strict. */
  const apart = (a: string, b: string) => app.evaluate(({ nativeImage }, two) => {
    const [x, y] = two.map((t) => nativeImage.createFromBuffer(Buffer.from(t, "base64")).toBitmap());
    return x.length && x.length === y.length ? x.reduce((most, v, i) => Math.max(most, Math.abs(v - y[i])), 0) : NaN;
  }, [a, b]);
  await expect(view.locator(".overlay")).toHaveText(/^Grid \S+ \S+Current Low\s+HighHide patternHide antenna$/);
  for (const word of ["Grid", "Current"]) await expect(view.locator(".overlay b", { hasText: word })).toHaveCSS("font-weight", "700");
  const both = await picture();
  await button("Hide pattern").click();
  const wires = await picture(); expect(await apart(wires, both)).toBeGreaterThan(40); await shot(page, "view-antenna");
  await button("Show pattern").click(); await button("Hide antenna").click();
  const pattern = await picture(); expect(await apart(pattern, both)).toBeGreaterThan(40); expect(await apart(pattern, wires)).toBeGreaterThan(40); await shot(page, "view-pattern");
  await expect(view.locator(".amps")).toHaveCount(0); // no wires, so no scale for their colors
  await button("Show antenna").click(); expect(await apart(await picture(), both)).toBeLessThan(10);

  // Zooming out ends while the antenna can still be seen, with the wheel and with the button.
  const zoom = view.getByRole("group", { name: "Zoom of the 3D view" }), c = await middle(view.locator("canvas")); await page.mouse.move(c.x, c.y);
  for (let i = 0; i < 80; i++) await page.mouse.wheel(0, 240);
  const small = await picture(); expect(await apart(small, both)).toBeGreaterThan(40);
  await page.mouse.move(5, 5); await button("Hide antenna").click(); expect(await apart(await picture(), small)).toBeGreaterThan(40); await button("Show antenna").click();
  for (let i = 0; i < 5; i++) await zoom.getByRole("button", { name: "Zoom out" }).click();
  expect(await apart(await picture(), small)).toBeLessThan(10);
  await zoom.getByRole("button", { name: "Fit" }).click(); await zoom.getByRole("button", { name: "Fit" }).blur(); expect(await apart(await picture(), both)).toBeLessThan(10);

  const tab = (name: string) => view.getByRole("tab", { name, exact: true });
  await expect(view.getByRole("tab")).toHaveText(["3D View", "Dimensions"]); await expect(tab("3D View")).toHaveAttribute("aria-selected", "true");
  await tab("Dimensions").click(); await expect(view.getByRole("tabpanel", { name: "Dimensions" })).toBeVisible(); await expect(view.getByRole("group", { name: "Zoom of the 3D view" })).toHaveCount(0);
  await expect(view.locator("canvas")).toBeHidden(); await expect(view.getByRole("table")).toBeVisible(); await expect(view.getByRole("cell", { name: "Reflector" }).first()).toBeVisible();
  await shot(page, "view-dimensions");
  await page.keyboard.press("ArrowLeft"); await expect(tab("3D View")).toBeFocused();
  await expect(view.getByRole("table")).toHaveCount(0); await tab("3D View").blur(); expect(await apart(await picture(), both)).toBeLessThan(10); // seen from the same side as before
});

test("the drawing says which way is to the right, and shows supports on their own side", async ({ page }) => {
  const way = page.locator(".diagram .way"), side = page.getByRole("region", { name: "Selected Part" }), x = async (name: string) => (await page.locator(`.bar[data-block="${name}"]`).boundingBox())!.x;
  await open(page, "Dipole"); await settled(page); await expect(way).toContainText("East →"); await expect(way.locator("title")).toHaveText("This direction is to the right in the drawing, and in the 3D view when it opens.");
  await page.locator(".palette").getByRole("button", { name: "Building", exact: true }).click(); await expect(page.locator('.bar[data-block="building"]')).toBeVisible(); expect(await x("building")).toBeGreaterThan(await x("mast"));
  await side.getByLabel("West", { exact: true }).fill("8 m"); await expect.poll(async () => (await x("building")) < (await x("mast"))).toBe(true);
  await side.getByLabel("North", { exact: true }).fill("-5 m"); await expect(page.locator(".diagram")).toContainText("6.00 m, 5.00 m to the south"); await shot(page, "drawing-directions");
});

test("the direction in the drawing follows the front of a beam", async ({ page }) => {
  const way = page.locator(".diagram .way"), side = page.getByRole("region", { name: "Selected Part" });
  await open(page, "Three-element Yagi"); await settled(page); await expect(way).toContainText("North →");
  await page.locator('.bar[data-block="boom"]').focus(); await page.keyboard.press("Enter"); await side.getByLabel("Points toward", { exact: true }).fill("30"); await expect(way).toContainText("Toward 30° →");
});

test("the power adds up, in the drawing as well, and explanations are only in tooltips", async ({ page }) => {
  await open(page, "Dipole");
  await settled(page);
  const watts = async (text: RegExp) => parseFloat(text.exec((await page.locator("svg.diagram .reading").allTextContents()).join(" | "))![1]);
  const parts = [await watts(/([\d.]+) W radiated/), await watts(/([\d.]+) W resistive loss/), await watts(/([\d.]+) W ground loss/), await watts(/([\d.]+) W lost(?: \||$)/)];
  expect(parts.reduce((t, w) => t + w, 0)).toBeCloseTo(100, 0); expect(await watts(/([\d.]+) W feedline loss/)).toBeCloseTo(parts[3], 1);
  expect(Math.round(parts[0])).toBe(await number(page, "Radiated"));
  expect(await number(page, "Best angle")).toBeLessThanOrEqual(60);
  const columns = () => page.locator(".tile").evaluateAll((all) => all.map((t) => t.getBoundingClientRect().left)), before = await columns();
  expect(await number(page, "DX gain")).toBeLessThan(await number(page, "Gain"));
  await expect(tileOf(page, "DX gain")).toHaveAttribute("title", /^Average gain at 2–10° above the horizon/);
  await expect(page.locator(".results")).not.toContainText("Average");
  await page.getByRole("tab", { name: "Power" }).click();
  await expect(page.locator(".losses tr", { hasText: "Ground" })).toHaveAttribute("title", /absorbed by the ground/);
  const rows = await page.locator(".losses tr").evaluateAll((all) => all.map((r) => [...r.querySelectorAll("th, td:not(.bar)")].map((c) => c.textContent!)));
  expect(rows.map((r) => r[0])).toEqual(["Output", "Coax loss", "Ground loss", "Resistive loss", "Radiated"]);
  const bars = await page.locator(".losses i").evaluateAll((all) => all.map((b) => { const r = b.getBoundingClientRect(); return [r.left, r.right]; }));
  bars.slice(1, -1).forEach((b, i) => expect(b[1]).toBeCloseTo(i ? bars[i][0] : bars[0][1], 0)); // each loss is taken off the right end of what is left
  expect(bars.at(-1)![0]).toBeCloseTo(bars[0][0], 0); expect(bars.at(-1)![1]).toBeCloseTo(bars.at(-2)![0], 0);
  expect(rows[0]).toEqual(["Output", "100.0 W", "50.00dBm", "100.0%"]);
  for (const r of rows.slice(1, -1)) expect(r.slice(1).join(" ")).toMatch(/^−[\d.]+ W −[\d.]+dB −[\d.]+%$/);
  for (const k of [1, 2, 3]) { const n = rows.map((r) => parseFloat(r[k].replace("−", "-"))); expect(n.slice(0, -1).reduce((a, b) => a + b, 0)).toBeCloseTo(n.at(-1)!, 0); }
  await shot(page, "power");
  await open(page, "Inverted V");
  await settled(page);
  expect(await number(page, "Best angle")).toBeGreaterThan(60);
  await expect(tileOf(page, "NVIS gain")).toBeVisible(); await expect(tileOf(page, "DX gain")).toHaveCount(0);
  await expect(tileOf(page, "NVIS gain")).toHaveAttribute("title", /main lobe is above 60°/);
  expect(await columns()).toEqual(before); // other numbers don't move them
  await shot(page, "nvis");
});

test("results are compared with a dipole, rated, and listed for all bands", async ({ page }) => {
  await open(page, "End-fed half-wave");
  await settled(page);
  await expect(page.locator(".unstable")).toHaveCount(0); // only problems are mentioned
  await page.getByRole("button", { name: "Compare with a dipole" }).click();
  await expect(page.locator(".legend")).toContainText("Dipole at 8.00 m");
  await expect(tileOf(page, "Gain")).toContainText(/dipole \d/);
  const tiles = await page.locator(".tiles").evaluate((e) => ({ over: e.scrollWidth - e.clientWidth, rows: new Set([...e.children].map((x) => (x as HTMLElement).offsetTop)).size }));
  expect(tiles).toEqual({ over: 0, rows: 1 }); // all in one row, so that the chart keeps its height
  await shot(page, "compare-dipole");
  await page.getByRole("tab", { name: "Pattern" }).click(); await page.locator(".polar").first().hover({ position: { x: 130, y: 60 } }); await expect(page.locator(".readout").first()).toContainText(/, dipole −?\d/);
  await page.locator(".menubar .top", { hasText: "Config" }).click(); await page.locator('.drop [data-label="Feet and inches"]').click(); await expect(page.locator(".legend")).toContainText("Dipole at 26' 3\"");
  await page.locator(".menubar .top", { hasText: "Config" }).click(); await page.locator('.drop [data-label="Metric"]').click(); await expect(page.locator(".legend")).toContainText("Dipole at 8.00 m");
  await page.getByRole("tab", { name: "All Bands" }).click();
  await expect(page.locator(".all-bands tbody tr")).toHaveCount(3);
  await expect(page.locator(".all-bands")).not.toContainText("Calculating");
  await shot(page, "all-bands");
  await page.locator(".all-bands").getByRole("button", { name: "20 m" }).click();
  await expect(page.locator(".band.on")).toContainText("20 m");
  await settled(page);
  const target = page.getByRole("slider", { name: "Target frequency" });
  const row = page.locator(".all-bands tr.on");
  await expect(target).toHaveAttribute("aria-valuetext", "Mid-Band");
  await expect(row).toContainText("14.175");
  await expect(row).toContainText("under 3:1");
  const widths = () => page.locator(".all-bands th").evaluateAll((cells) => cells.map((cell) => cell.getBoundingClientRect().width));
  const before = await widths();
  await page.getByRole("switch", { name: "10:1 SWR limit" }).click();
  await expect(row).toContainText("under 10:1");
  await target.press("ArrowLeft");
  await expect(target).toHaveAttribute("aria-valuetext", "CW/Digital");
  await expect(row).toContainText("14.075");
  await expect(row).not.toContainText("Calculating");
  expect(await widths()).toEqual(before);
  await target.press("ArrowRight");
  await page.getByRole("tab", { name: "SWR", exact: true }).click(); await page.getByRole("button", { name: "SWR table" }).click(); await page.getByRole("button", { name: "14.000", exact: true }).click(); await settled(page);
  await expect(page.locator(".legend")).toContainText("The dipole's gain and pattern are for 14.175 MHz."); await page.getByRole("button", { name: "SWR chart" }).click();
  await page.getByRole("tab", { name: "All Bands" }).click(); await expect(row).toContainText("14.175");
  await page.getByRole("button", { name: /^Unpin/ }).click();
  await expect(page.locator(".legend")).toHaveCount(0);
});

test("the detail of the calculation can be changed, for everything and for one part", async ({ page }) => {
  await open(page, "Dipole");
  await settled(page);
  await page.getByRole("button", { name: "Calculation detail", exact: true }).click();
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
  await page.getByRole("button", { name: "Calculation detail", exact: true }).click();
  await expect.poll(said).toBe(30);
  await expect(box).toContainText("Parts with their own number of segments: Dipole.");
});

test("the About window has the license, the disclaimer, and the update settings", async ({ app, page }) => {
  await open(page, "Dipole");
  expect(await app.evaluate(({ app: a, BrowserWindow }) => [a.getName(), BrowserWindow.getAllWindows()[0].getTitle()])).toEqual(["Antenna Builder", expect.stringMatching(/ – Antenna Builder$/)]);
  await pick(page, "Help", "About");
  const box = page.locator("dialog"), auto = box.getByLabel("Check for updates automatically");
  await expect(box).toContainText(/Version \d+\.\d+\.\d+/);
  expect(await box.locator("img").evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  await expect(box).toContainText("absolutely no warranty"); await expect(box).toContainText("GNU General Public License, version 3 or any later version");
  for (const x of ["THERE IS NO WARRANTY FOR THE PROGRAM", "TERMS AND CONDITIONS"]) await expect(box).not.toContainText(x); // only links to them
  await app.evaluate(({ shell }) => { (globalThis as unknown as { went: string[] }).went = []; shell.openExternal = async (url) => { (globalThis as unknown as { went: string[] }).went.push(url); }; });
  await box.getByRole("link", { name: /on GitHub/ }).click();
  await expect.poll(() => app.evaluate(() => (globalThis as unknown as { went: string[] }).went)).toEqual(["https://github.com/posimagi/antenna-builder"]);
  await expect(auto).not.toBeChecked(); await auto.check();
  await shot(page, "about");
  await box.getByRole("button", { name: "Read the full disclaimer" }).click();
  for (const x of ["THERE IS NO WARRANTY FOR THE PROGRAM", "IN NO EVENT", "Contact with power lines can kill"]) await expect(box.getByRole("region")).toContainText(x);
  await shot(page, "disclaimer");
  await box.getByRole("button", { name: "Back" }).click();
  await box.getByRole("button", { name: "Read the full license" }).click();
  await expect(box.getByRole("region")).toContainText("TERMS AND CONDITIONS"); await expect(box).toHaveCount(1);
  await page.keyboard.press("Escape"); await expect(box).toContainText("Version"); // back to About

  await box.getByRole("button", { name: "Read their licenses" }).click();
  const list = await page.evaluate(() => window.app.licenses()), names = list.map((x) => x.name), row = (name: string) => box.locator("details", { has: page.locator("summary b", { hasText: new RegExp(`^${name}$`) }) });
  for (const x of ["electron", "nec2c-wasm", "react", "three", "yaml", "zod"]) expect(names).toContain(x);
  for (const x of list) expect(x.text, x.name).toMatch(/permission|gnu general public license/i);
  await expect(box.locator("details")).toHaveCount(list.length);
  await row("three").locator("summary").click(); await expect(row("three")).toContainText("three.js authors"); await expect(row("three")).toContainText("Permission is hereby granted");
  await shot(page, "licenses");
  await app.evaluate(({ shell }) => { shell.openPath = async (file) => { (globalThis as unknown as { went: string[] }).went.push(file); return ""; }; });
  await row("electron").locator("summary").click(); await row("electron").getByRole("button", { name: "Open it in the browser" }).click();
  await expect.poll(async () => (await app.evaluate(() => (globalThis as unknown as { went: string[] }).went)).at(-1)).toMatch(/LICENSES\.chromium\.html$/);
  await page.keyboard.press("Escape"); await expect(box).toContainText("Version");
  await page.keyboard.press("Escape"); await expect(box).toHaveCount(0);
  await pick(page, "Help", "About"); await expect(auto).toBeChecked();
  expect((await page.evaluate(() => window.app.settings())).autoUpdate).toBe(true);
});

test("a newer release is offered, on request or at the start", async ({ app, page }) => {
  const answers = (tag: string | null) => app.evaluate(({ net }, t) => { net.fetch = async () => { if (!t) throw new Error("offline"); return new Response(JSON.stringify({ tag_name: t })); }; }, tag);
  const box = page.locator("dialog"), said = box.getByRole("status"), check = box.getByRole("button", { name: "Check for updates" });
  await open(page, "Dipole");
  await answers(null); await pick(page, "Help", "Check for updates");
  await expect(said).toHaveText("GitHub couldn't be reached.");
  await answers("v0.0.1"); await check.click(); await expect(said).toHaveText("There is no newer release.");
  await expect(box.getByRole("link", { name: "Download page" })).toHaveCount(0);
  await answers("v9.1.0"); await check.click(); await expect(said).toHaveText("Version 9.1.0 is available.");
  await expect(box.getByRole("link", { name: "Download page" })).toHaveAttribute("href", "https://github.com/posimagi/antenna-builder/releases/latest"); // built from source, so it can't replace itself
  await shot(page, "update");
  await page.keyboard.press("Escape");
  await page.locator("header").getByRole("button", { name: "Version 9.1.0 is available" }).click(); await expect(said).toHaveText("Version 9.1.0 is available.");

  // At the start, only when it is wanted, and without a word when there is nothing new.
  const header = page.locator("header").getByRole("button", { name: /^Version/ });
  await page.reload(); await expect(page.locator(".menubar")).toBeVisible(); await page.waitForTimeout(300); await expect(header).toHaveCount(0);
  await page.evaluate(() => window.app.saveSettings({ autoUpdate: true }));
  await page.reload(); await expect(header).toHaveText("Version 9.1.0 is available");
  await answers(null); await page.reload(); await expect(page.locator(".menubar")).toBeVisible(); await page.waitForTimeout(300); await expect(header).toHaveCount(0); await expect(page.locator(".checks")).not.toContainText("GitHub");
});

test("custom soil takes numbers and refuses nonsense", async ({ page }) => {
  await open(page, "Vertical with radials");
  await settled(page);
  const average = await number(page, "Radiated");
  await pickGround(page, "Custom soil");
  const sigma = page.getByLabel("Conductivity (S/m)");
  await expect(sigma).toHaveValue("0.005"); // starts from what it was
  await sigma.fill("-2"); await sigma.press("Enter");
  await expect(sigma).toHaveAttribute("aria-invalid", "true"); await expect(page.locator("header").getByRole("alert")).toHaveText("From 0.00001 to 10"); await shot(page, "custom-soil-wrong");
  await sigma.fill("5"); await expect(page.locator("header").getByRole("alert")).toHaveCount(0); await sigma.press("Enter");
  await page.getByLabel("Dielectric constant").fill("81"); await page.getByLabel("Dielectric constant").press("Enter");
  await settled(page);
  expect(await number(page, "Radiated")).toBeGreaterThan(average + 20); // as good as salt water
  await shot(page, "custom-soil");
});

test("a metal boom makes its elements act shorter, depending on how they cross it", async ({ page }) => {
  await open(page, "Gamma-matched Yagi", ["2m"]); await settled(page);
  const pane = page.locator(".inspector"), effect = pane.getByLabel("Boom effect"), much = async () => parseFloat(await effect.innerText()), go = async (id: string) => { await block(page, id).first().focus(); await page.keyboard.press("Enter"); };
  await go("reflector"); await expect(effect).toHaveText(/^\d\.\d mm shorter$/);
  const bonded = await much(), length = await pane.getByLabel("Length", { exact: true }).inputValue();
  await pane.getByLabel("Electrically").selectOption({ label: "Insulated from it" }); await expect.poll(much).toBeLessThan(bonded); const through = await much();
  await pane.getByLabel("Crosses it").selectOption({ label: "On top" }); await expect.poll(much).not.toBe(through); const touching = await much();
  await pane.getByLabel("Gap to it").fill("20 mm"); await pane.getByLabel("Gap to it").press("Enter"); await expect.poll(much).toBeLessThan(touching); await shot(page, "boom-effect");
  await expect(pane.getByLabel("Length", { exact: true })).toHaveValue(length); // the one to build
  await go("boom"); await pane.getByLabel("Made of").selectOption({ label: "Wood or fiberglass" }); await go("reflector"); await expect(pane.getByLabel("Length", { exact: true })).toBeVisible(); await expect(effect).toHaveCount(0); await expect(pane.getByLabel("Crosses it")).toHaveCount(0);
});

test("a cable that is too thick for a band says so, and offers one that works", async ({ page }) => {
  await open(page, "Dipole", ["3cm"]); await settled(page); const checks = page.locator(".checks"), type = page.locator(".inspector").getByLabel("Type"); await expect(checks).toContainText("No issues found.");
  await block(page, "coax").first().focus(); await page.keyboard.press("Enter"); await type.selectOption({ label: "LDF4-50A, Heliax" });
  await expect(checks).toContainText("Coax can't be used on 3 cm. LDF4-50A works up to 8.8 GHz."); await settled(page); await shot(page, "cable-too-thick");
  await checks.getByRole("button", { name: "Use LMR-400" }).click(); await expect(type).toHaveValue("LMR-400"); await expect(checks).toContainText("No issues found.");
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
  await page.keyboard.press("Alt+e"); await expect(command(page, "Undo")).toHaveAttribute("aria-disabled", "true"); await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
  await director.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(director).not.toHaveAttribute("aria-label", before!);
});

test("the parts list fits above the settings without scrolling, and neither covers the other", async ({ app, page }) => {
  await open(page, "Yagi"); await settled(page);
  await page.locator('[data-block="driven"] .grip').click();
  const look = () => page.evaluate(() => {
    const parts = document.querySelector(".groups")!, a = document.querySelector(".palette")!.getBoundingClientRect(), b = document.querySelector(".inspector")!.getBoundingClientRect(), c = document.querySelector(".blocks")!.getBoundingClientRect();
    const cut = [...parts.querySelectorAll<HTMLElement>(".part")].filter((x) => x.scrollWidth > x.clientWidth).map((x) => x.textContent);
    cut.push(...[...document.querySelectorAll("h2")].filter((h) => h.getClientRects().length && h.scrollWidth > h.clientWidth).map((h) => h.textContent));
    return { hidden: parts.scrollHeight - parts.clientHeight, cut, apart: b.top - a.bottom, left: Math.abs(a.left - b.left), beside: c.left - Math.max(a.right, b.right), settings: b.height / (a.height + b.height) };
  });
  const usual = await look();
  expect(usual).toMatchObject({ hidden: 0, cut: [], left: 0 }); expect(usual.apart).toBeGreaterThan(0); expect(usual.beside).toBeGreaterThan(0); expect(usual.settings).toBeGreaterThan(0.45);
  await shot(page, "layout");
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].setSize(1000, 640); });
  await expect.poll(async () => (await look()).hidden).toBeGreaterThan(0); // the smallest window: the list scrolls, and the settings keep their room
  const small = await look();
  expect(small.cut).toEqual([]); expect(small.settings).toBeGreaterThan(0.4); expect(small.beside).toBeGreaterThan(0);
  await shot(page, "layout-small");
});

test("the pattern fits its pane without scrolling, and the status bar is only below the drawing", async ({ app, page }) => {
  await open(page, "Yagi"); await settled(page); await page.getByRole("tab", { name: "Pattern" }).click();
  const look = () => page.evaluate(() => {
    const r = (q: string) => document.querySelector(q)!.getBoundingClientRect(), body = document.querySelector(".results .body")!;
    const [main, checks, results, side, above] = [r(".blocks"), r(".checks"), r(".results"), ...[...document.querySelectorAll(".polar svg")].map((e) => e.getBoundingClientRect())];
    return { hidden: body.scrollHeight - body.clientHeight, under: [checks.left - main.left, checks.right - main.right, results.bottom - checks.bottom].map(Math.round), chart: Math.round(above.width), same: Math.round(side.width - above.width), height: innerHeight };
  });
  expect(await look()).toMatchObject({ hidden: 0, under: [0, 0, 0], same: 0 }); expect((await look()).chart).toBeGreaterThan(200);
  await page.getByRole("button", { name: "Pin to compare" }).click(); await expect(page.locator(".angles tbody tr")).toHaveCount(2); // one more line in the table, and a legend
  expect((await look()).hidden).toBe(0);
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].setSize(1459, 775); });
  await expect.poll(async () => (await look()).height).toBeLessThan(800); await page.getByRole("button", { name: "Unpin this version" }).click();
  expect(await look()).toMatchObject({ hidden: 0, same: 0 }); expect((await look()).chart).toBeGreaterThan(130);
  await shot(page, "pattern-low");
});

test("panes can be resized, and their sizes and the window's are kept until they are reset", async ({ app, page, folder }) => {
  const of = (p: Page) => p.evaluate(() => { const r = (q: string) => document.querySelector(q)!.getBoundingClientRect(), app = r(".app"); return { window: [innerWidth, innerHeight], left: r(".left").width, right: r(".results").width, parts: r(".palette").height, view: r(".view").height, checks: r(".checks").height, over: document.querySelector(".app")!.scrollWidth - app.width }; });
  /** From outside, with its frame, which Windows leaves out after a change of size off the screen. */
  const outside = (a: ElectronApplication) => a.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getNormalBounds());
  const drag = async (name: string, x: number, y: number) => {
    const b = (await page.getByRole("separator", { name }).boundingBox())!, at = [b.x + b.width / 2, b.y + b.height / 2];
    await page.mouse.move(at[0], at[1]); await page.mouse.down(); await page.mouse.move(at[0] + x / 2, at[1] + y / 2); await page.mouse.move(at[0] + x, at[1] + y); await page.mouse.up();
  };
  const usual = await of(page); expect(usual.window[0]).toBeGreaterThan(1700);
  await drag("Width of the parts and settings", 60, 0); await drag("Width of the 3D view and results", -80, 0); await drag("Height of the 3D view", 0, 50); await drag("Height of the parts", 0, -70); await drag("Height of the issues", 0, -40);
  const mine = await of(page), changes = (a: typeof usual, b: typeof usual) => (["left", "right", "parts", "view", "checks"] as const).map((k) => Math.round(b[k] - a[k]));
  changes(usual, mine).forEach((x, i) => expect(Math.abs(x - [60, 80, -70, 50, 40][i])).toBeLessThanOrEqual(2));
  await shot(page, "panes");
  // With the keyboard, and never so far that something else has no room.
  const right = page.getByRole("separator", { name: "Width of the 3D view and results" });
  await right.focus(); await page.keyboard.press("ArrowLeft"); expect((await of(page)).right - mine.right).toBeCloseTo(16, 0); await page.keyboard.press("ArrowRight");
  await drag("Width of the parts and settings", 3000, 0); const wide = await of(page); expect(wide.over).toBeLessThanOrEqual(0); expect(await page.locator("main").evaluate((e) => e.getBoundingClientRect().width)).toBeGreaterThanOrEqual(359);
  await page.getByRole("separator", { name: "Width of the parts and settings" }).dblclick(); await expect.poll(async () => (await of(page)).left).toBe(usual.left); // only this one
  expect((await of(page)).right).toBeCloseTo(mine.right, 0);
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].setSize(1300, 800); });
  await expect.poll(async () => (await of(page)).window[0]).toBeLessThan(1301);
  const before = await of(page), size = await outside(app);
  await app.close();

  const again = await launch(folder), next = await again.firstWindow();
  await next.locator(".new").waitFor();
  const after = await of(next); expect(await outside(again)).toEqual(size);
  changes(before, after).forEach((x) => expect(Math.abs(x)).toBeLessThanOrEqual(20)); // the frame
  await pick(next, "View", "Reset interface…");
  const ask = next.getByRole("dialog", { name: "Reset all elements to default sizes?" });
  await ask.getByRole("button", { name: "Cancel" }).click(); expect(await of(next)).toEqual(after);
  await pick(next, "View", "Reset interface…"); await shot(next, "reset"); await ask.getByRole("button", { name: "Reset" }).click();
  await expect(ask).toHaveCount(0); await expect.poll(async () => (await outside(again)).width).toBe(1760);
  await expect.poll(async () => (await of(next)).left).toBe(usual.left); changes(usual, await of(next)).forEach((x) => expect(Math.abs(x)).toBeLessThanOrEqual(24));
  await again.close();
  const saved = JSON.parse(await readFile(join(folder, "data", "settings.local.json"), "utf8")); expect(saved.window).toBeUndefined(); expect(saved.panes).toBeUndefined(); // so that a later default applies
});

test("a new antenna starts in the drawing's place: a blank slate, a file, or a design for the bands picked", async ({ page }) => {
  const make = start(page).getByRole("button", { name: "From design" });
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(make).toBeDisabled(); await expect(make).toHaveAttribute("title", "Choose a band and a design first");
  await start(page).getByRole("checkbox", { name: "15 m · 21 MHz", exact: true }).check();
  await expect(make).toBeDisabled();
  await start(page).getByText("Three-element Yagi", { exact: true }).click();
  await expect(make).toBeEnabled();
  await shot(page, "start-chosen");
  await make.click();
  await settled(page);
  await expect(page.getByLabel("Project name")).toHaveValue("15m Yagi");
  expect(await number(page, "SWR")).toBeLessThan(1.3); expect(await number(page, "Gain")).toBeGreaterThan(10);

  await pick(page, "File", "New…"); // what is open stays until something else is chosen
  await expect(start(page).getByRole("button", { name: "Blank slate" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(block(page, "driven").first()).toBeVisible();
  await pick(page, "File", "New…"); await start(page).getByRole("button", { name: "Cancel" }).click();
  await expect(block(page, "driven").first()).toBeVisible();

  await page.getByRole("button", { name: "Enlarge the results" }).click(); // which hides the drawing
  await pick(page, "File", "New…"); await expect(start(page)).toBeVisible();
  await start(page).getByRole("checkbox", { name: "40 m · 7 MHz", exact: true }).check();
  await start(page).getByRole("button", { name: "Blank slate" }).click();
  await expect(page.locator(".hint")).toContainText("Click a part to add it, or drag it here."); await expect(page.locator(".band.on")).toContainText("40 m");
  await pick(page, "File", "New…"); await page.locator(".palette").getByText("Mast").click(); // a part is a start too
  await expect(block(page, "mast").first()).toBeVisible();
});

test("the interface can't have a program started that nobody chose", async ({ page }) => {
  const said = await page.evaluate(async () => {
    await window.app.saveSettings({ engines: [{ path: "C:\\Windows\\System32\\where.exe", name: "NEC-5", version: "x13" }], engine: "C:\\Windows\\System32\\where.exe" });
    const s = await window.app.settings(), port = await new Promise<MessagePort>((resolve) => { addEventListener("message", (e) => { if (e.data === "solver-port") resolve(e.ports[0]); }); window.app.connectSolver(); });
    const answer = new Promise<{ error?: string }>((resolve) => { port.onmessage = (e) => { if (e.data.id === 987) resolve(e.data); }; });
    port.postMessage({ t: "look", id: 987, path: "C:\\Windows\\System32\\where.exe" });
    return { engines: s.engines.map((e) => e.name), engine: s.engine, error: (await answer).error };
  });
  expect(said.error).toBe("This program wasn't chosen as an engine."); expect(said.engines).toEqual(["NEC-2", "Sommerwire", "Galerkin"]); expect(said.engine).not.toContain("where.exe");
});

test("the drawing can be made larger, moved, and worked in at any size", async ({ page }) => {
  await open(page, "Three-element Yagi"); await settled(page);
  const svg = page.locator("svg.diagram"), box = async () => (await svg.getAttribute("viewBox"))!.split(" ").map(Number), buttons = page.getByRole("group", { name: "Zoom of the drawing" });
  const all = await box(), director = page.locator('.bar[data-block="director"] .grip'), at0 = await middle(director);
  await expect(buttons.getByRole("button", { name: "Zoom out" })).toBeDisabled(); await expect(buttons.getByRole("button", { name: "Fit" })).toBeDisabled();
  await buttons.getByRole("button", { name: "Zoom in" }).click(); expect((await box())[2]).toBeCloseTo(all[2] / 1.3, 0);
  await page.keyboard.press("Control+="); expect((await box())[2]).toBeCloseTo(all[2] / 1.69, 0);
  await page.keyboard.press("Control+-"); await page.keyboard.press("Control+0"); expect(await box()).toEqual(all);
  // What is under the pointer stays there.
  await page.mouse.move(at0.x, at0.y); for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -120);
  await page.waitForTimeout(300); expect(await box()).toEqual(all); // the wheel alone does nothing
  await page.keyboard.down("Control"); await page.mouse.wheel(0, -120); await expect.poll(async () => (await box())[2]).toBeCloseTo(all[2] / 1.246, 0); // one notch is a small step
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -120);
  await page.keyboard.up("Control");
  await expect.poll(async () => (await box())[2]).toBeLessThan(all[2] / 2);
  const at1 = await middle(director); expect(Math.hypot(at1.x - at0.x, at1.y - at0.y)).toBeLessThan(3);
  await shot(page, "zoomed-in");
  // A part still goes where the pointer is, and the empty space moves the drawing.
  const slider = page.locator('.bar[data-block="director"]'), before = +(await slider.getAttribute("aria-valuenow"))!, metre = (await slider.getAttribute("aria-valuetext"))!;
  await drag(page, at1, { x: at1.x - 60, y: at1.y }); expect(+(await slider.getAttribute("aria-valuenow"))!, metre).toBeLessThan(before); expect(Math.abs((await middle(director)).x - (at1.x - 60))).toBeLessThan(12);
  const frame = (await svg.boundingBox())!, empty = { x: frame.x + frame.width * 0.5, y: frame.y + frame.height * 0.7 }, was = await box();
  await drag(page, empty, { x: empty.x + 80, y: empty.y + 50 }); const now = await box();
  expect(now[0]).toBeLessThan(was[0]); expect(now[2]).toBeCloseTo(was[2], 3);
  // A part that is chosen elsewhere comes into sight.
  const radio = page.locator('.box[data-block="radio"]'), inside = async () => { const q = await middle(radio); return q.y > frame.y && q.y < frame.y + frame.height && q.x > frame.x && q.x < frame.x + frame.width; };
  expect(await inside()).toBe(false);
  await radio.focus(); await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab"); await expect(radio).toBeFocused();
  await expect.poll(inside).toBe(true);
  await buttons.getByRole("button", { name: "Fit" }).click(); expect(await box()).toEqual(all);
  const view = page.getByRole("group", { name: "Zoom of the 3D view" }), picture = async () => (await page.locator(".view3d canvas").screenshot()).toString("base64"), small = await picture();
  await view.getByRole("button", { name: "Zoom in" }).click(); await expect.poll(picture).not.toBe(small);
});

test("a band that is too much for the engine says so, and offers a way out", async ({ app, page }) => {
  const file = join(await app.evaluate(({ app: a }) => a.getPath("temp")), `wide-${Date.now()}.yaml`);
  await writeFile(file, `format: 2
name: 20 m and 5 cm
bands: [20m, 5cm]
parts:
  mast: {type: mast, on: ground, height: 10 m}
  driven: {type: element, on: mast at top, length: 10 m, fed: center, diameter: 14 AWG}
  radio: {type: radio}
connections:
  - radio.antenna.pin to driven.arm1
  - radio.antenna.shield to driven.arm2
`);
  await app.evaluate(({ dialog }, x) => { dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [x] })) as never; }, file);
  await page.keyboard.press("Control+o"); const chips = page.locator(".bands .band > button:first-child"), checks = page.locator(".checks");
  await settled(page);
  // The band that works isn't bothered by the other one.
  await expect(chips.nth(0)).toContainText("lowest SWR"); await expect(chips.nth(1)).toHaveText("5 cmtoo large"); await expect(checks).toContainText("No issues found.");
  await page.getByRole("tab", { name: "All Bands" }).click(); await expect(page.locator(".all-bands")).toContainText("Too large"); await expect(page.locator(".all-bands")).not.toContainText("Calculating"); await page.getByRole("tab", { name: "SWR" }).click();
  await chips.nth(1).click();
  await expect(checks).toContainText("too large to calculate on 5 cm"); await expect(page.locator(".results")).toContainText("20 m still works"); await expect(chips.nth(0)).toContainText("lowest SWR");
  await shot(page, "too-large");
  await checks.getByRole("button", { name: "Show 20 m" }).click(); await expect(chips.nth(0)).toHaveAttribute("aria-pressed", "true"); await expect(checks).toContainText("No issues found.");
  await chips.nth(1).click(); await checks.getByRole("button", { name: "Remove 5 cm" }).click(); await expect(chips).toHaveCount(1); await settled(page);
  await rm(file);
});

test("the chip of a band says when its results take a while", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, "Shunt-fed tower", ["10 m", "2 m"].map((label) => BANDS.find((b) => b.label === label)!.id)); await settled(page);
  const chip = page.locator(".bands .band", { hasText: "2 m" }), others = page.locator(".bands .band", { hasText: "10 m" });
  await expect(others).toContainText("lowest SWR"); await expect(chip.locator("small")).toHaveText("calculating…");
  // With some of its frequencies, nothing can be said about the whole band yet.
  await chip.getByRole("button", { name: "2 m", exact: false }).first().click();
  // That lasts less than a second, so it is looked for in every frame, and everything is read at the same moment.
  const during = await page.waitForFunction(() => {
    const text = (at: Element | Document, what: string) => at.querySelector(what)?.textContent ?? "", band = [...document.querySelectorAll(".bands .band")].find((x) => x.textContent?.includes("2 m"));
    return /calculating ([2-9]|1\d|20) of 21/.test(text(document, ".results .busy")) && { caption: text(document, ".results figcaption"), chip: band ? text(band, "small") : "" };
  }, undefined, { timeout: 60_000 }).then((x) => x.jsonValue());
  expect(during).toMatchObject({ caption: expect.not.stringContaining("MHz"), chip: "calculating…" });
  // The number from before a change doesn't stay either.
  await expect(chip).toContainText("lowest SWR", { timeout: 60_000 }); await page.locator('.bar[data-block="tower"]').focus(); await page.keyboard.press("Enter");
  const height = page.getByRole("region", { name: "Selected Part" }).getByLabel("Height", { exact: true }); await height.fill("2.2 m"); await height.press("Enter"); await expect(chip.locator("small")).toHaveText("calculating…"); await expect(page.locator(".results")).toHaveClass(/stale/);
  await others.getByRole("button").first().click(); await expect(page.locator(".results figcaption")).toContainText("Lowest");
  await chip.getByRole("button", { name: "Remove 2 m" }).click(); await expect(chip).toHaveCount(0); await expect(others).toContainText("lowest SWR");
});

test("only the boom that would take a part lights up", async ({ app, page }) => {
  const file = join(await app.evaluate(({ app: a }) => a.getPath("temp")), `stack-${Date.now()}.yaml`);
  await writeFile(file, `format: 2
name: Two booms
bands: [2m]
parts:
  mast: {type: mast, on: ground, height: 9 m}
  boom1: {type: boom, on: mast at 6 m, length: 1 m}
  boom2: {type: boom, on: mast at 7.5 m, length: 1 m}
`);
  await app.evaluate(({ dialog }, x) => { dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [x] })) as never; }, file);
  await page.keyboard.press("Control+o"); await expect(page.locator('.bar[data-block="boom2"]')).toBeVisible(); await rm(file);
  const part = await middle(page.locator(".left .part", { hasText: "Parasitic element" })), near = async (id: string) => { const b = (await page.locator(`.bar[data-block="${id}"] .edge`).boundingBox())!; return { x: b.x + b.width * 0.3, y: b.y + b.height / 2 + 4 }; };
  await page.mouse.move(part.x, part.y); await page.mouse.down();
  for (const [id, other] of [["boom1", "boom2"], ["boom2", "boom1"]]) {
    const q = await near(id); await page.mouse.move(q.x, q.y, { steps: 6 });
    await expect(page.locator(`.bar[data-block="${id}"]`)).toHaveClass(/glow/); await expect(page.locator(`.bar[data-block="${other}"]`)).not.toHaveClass(/glow/); await expect(page.locator(".glow")).toHaveCount(1);
  }
  await page.mouse.up(); await expect(page.locator(".glow")).toHaveCount(0);
  await expect(page.locator(".bar.metal")).toHaveCount(1);
});

test("everything can be reached and read without a mouse", async ({ app, page }) => {
  await open(page, "Dipole");
  await settled(page);
  const zoomed = () => app.evaluate(({ BrowserWindow }) => +BrowserWindow.getAllWindows()[0].webContents.getZoomFactor().toFixed(2));
  await pick(page, "View", "125%"); await expect.poll(zoomed).toBe(1.25); await pick(page, "View", "100%"); await expect.poll(zoomed).toBe(1);
  await expect.poll(async () => (await page.evaluate(() => window.app.settings())).zoom).toBe(1);
  const widths = await page.locator(".results").evaluate((r) => ({ pane: r.clientWidth, tabs: [...r.querySelectorAll("[role=tab]")].map((t) => t.getBoundingClientRect().width) }));
  expect(widths.tabs.reduce((a, b) => a + b, 0)).toBeCloseTo(widths.pane, 0); expect(Math.max(...widths.tabs) - Math.min(...widths.tabs)).toBeLessThan(1.5); // side by side over the full width
  await page.getByRole("tab", { name: "SWR" }).focus(); await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Pattern" })).toBeFocused(); await expect(page.getByRole("tabpanel", { name: "Pattern" })).toBeVisible();
  await page.keyboard.press("End"); await expect(page.getByRole("tab", { name: "Power" })).toHaveAttribute("aria-selected", "true");

  await tileOf(page, "DX gain").focus(); // tooltips come up for the keyboard too
  await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab");
  await expect(page.locator(".tip-box")).toContainText(await tileOf(page, "DX gain").getAttribute("title") as string);
  await page.keyboard.press("Escape"); await expect(page.locator(".tip-box")).toBeHidden();

  const picture = page.locator(".view3d canvas"), before = await picture.screenshot(), view = page.getByRole("img", { name: /Antenna in three dimensions/ });
  await view.focus(); for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await picture.screenshot()).equals(before)).toBe(false);

  await page.keyboard.press("/"); await page.getByLabel("Part name").fill("co"); await page.keyboard.press("ArrowDown");
  const active = await page.getByLabel("Part name").getAttribute("aria-activedescendant");
  await expect(page.locator(`#${active}`)).toHaveAttribute("aria-selected", "true");

  // The keyboard goes on with the part that was added or copied, and back to where it was when a dialog closes.
  const here = () => page.evaluate(() => document.activeElement!.closest<HTMLElement>("[data-block]")?.dataset.block ?? document.activeElement!.tagName);
  await page.getByLabel("Part name").fill("coil"); await page.keyboard.press("Enter"); await expect.poll(here).toBe("load");
  await page.keyboard.press("Enter"); await expect(page.getByLabel("Kind")).toBeFocused(); await page.keyboard.press("Escape"); await expect.poll(here).toBe("load");
  await page.keyboard.press("Control+d"); await expect.poll(here).toBe("load2");
  await page.keyboard.press("?"); await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible(); await page.keyboard.press("Escape"); await expect.poll(here).toBe("load2");
  await page.keyboard.press("Control+n");
  await start(page).getByRole("checkbox", { name: "20 m · 14 MHz", exact: true }).focus(); await page.keyboard.press("Space"); await start(page).getByRole("radio", { name: "Dipole", exact: true }).focus(); await page.keyboard.press("Space");
  await start(page).getByRole("button", { name: "From design" }).focus(); await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog").getByRole("button", { name: "Save", exact: true })).toBeFocused(); await page.keyboard.press("Tab"); await page.keyboard.press("Enter"); await expect.poll(here).toBe("MAIN");
  for (let i = 0; i < 6 && ["MAIN", "BUTTON"].includes(await here()); i++) await page.keyboard.press("Tab");
  expect(await here()).toBe("mast"); // the tools of the pane, and then the drawing
  const wide = (part: string) => page.locator(`.bar[data-block="mast"] .${part}`).evaluate((e) => parseFloat(getComputedStyle(e).strokeWidth));
  expect(await wide("edge")).toBeGreaterThan(await wide("core")); // or else the outline that shows the focus is hidden
});

test("a dipole can be built from nothing", async ({ page }) => {
  await page.keyboard.press("Tab"); await expect(page.locator('.top[data-label="File"]')).toBeFocused(); await page.keyboard.press("Tab"); await expect(page.getByLabel("Project name")).toBeFocused();
  await page.getByRole("button", { name: "Blank slate" }).click();
  await page.locator(".palette").getByText("Mast").click();
  await expect(selector(page)).toHaveClass(/ok/); await page.waitForTimeout(1300); await expect(page.locator(".bands")).toHaveText("20 m"); // there is nothing to calculate yet
  await page.keyboard.press("/");
  await page.getByLabel("Part name").fill("driven");
  await page.keyboard.press("Enter");
  await shot(page, "building");
  for (const part of ["Coax or ladder line", "Radio"]) await page.locator(".palette").getByText(part, { exact: true }).click();
  await shot(page, "built");
  await settled(page);
  await expect(page.locator(".check.error")).toHaveCount(0);
  // There is one radio, and choosing it again selects it.
  await block(page, "mast").first().press("Enter"); await page.locator(".palette").getByText("Radio", { exact: true }).click();
  await expect(block(page, "radio2")).toHaveCount(0); await expect(page.locator(".inspector").getByLabel("Name")).toHaveAttribute("placeholder", "Radio");
  // Without anything that radiates, there is nothing to wait for. A metal mast doesn't count.
  await block(page, "mast").first().press("Enter"); await expect(page.locator(".inspector")).not.toContainText("Mounted on"); await page.locator(".inspector").getByLabel("Made of").selectOption("true");
  await block(page, "driven").first().press("Enter"); await page.locator(".inspector").getByRole("button", { name: "Delete" }).click();
  await expect(page.locator(".results")).toContainText("Add an antenna to see results.");
});

test("parts are dropped onto supports and wired by dragging", async ({ page }) => {
  await page.getByRole("button", { name: "Blank slate" }).click();
  await page.locator(".palette").getByText("Mast").click();
  const mast = (await block(page, "mast").boundingBox())!;
  await drag(page, await middle(page.locator(".palette").getByText("Parasitic element")), { x: mast.x + mast.width / 2 + 5, y: mast.y + mast.height * 0.4 });
  await expect(page.locator(".bar.metal")).toHaveCount(1);
  await expect(page.locator(".inspector")).toContainText("Mounted");
  await expect(page.locator(".box.loose")).toHaveCount(0);
  await shot(page, "dropped");
  await page.locator(".palette").getByText("Radio", { exact: true }).click();
  await page.locator(".palette").getByText("Coax or ladder line").click();
  await shot(page, "wiring");
  await expect(page.locator(".wire")).not.toHaveCount(0);
  await page.locator(".wire .hit").first().click({ force: true });
  await page.keyboard.press("Delete");
  await expect(page.locator(".pin.open").first()).toBeVisible();
  await expect(page.locator(".check.error").first()).toBeVisible();
  const lines = await page.locator(".wire").count(), open = await page.locator(".pin.open").evaluateAll((all) => all.map((x) => (x as HTMLElement).dataset.pin!)), one = open[0], other = open.find((x) => x.split(".")[0] !== one.split(".")[0])!;
  await drag(page, await middle(spot(page, one)), await middle(spot(page, other)));
  await expect(page.locator(".wire")).toHaveCount(lines + 1);
  // Radials would touch a level element, so they go to the ground.
  const flat = (await page.locator(".bar.metal .edge").first().boundingBox())!;
  await drag(page, await middle(page.locator(".palette").getByText("Radials")), { x: flat.x + flat.width * 0.15, y: flat.y + flat.height / 2 });
  await expect(block(page, "radials").first()).toHaveAttribute("aria-label", /buried/);
  await expect(page.locator(".check", { hasText: "touch" })).toHaveCount(0);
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
  const target = page.getByLabel("Trim for", { exact: true }), quick = page.getByRole("group", { name: "Frequencies to trim for" });
  await expect(quick.getByRole("button")).toHaveText([/CW\/Digital.*14\.075/, /Mid-Band.*14\.175/, /Voice.*14\.250/]);
  await quick.getByRole("button", { name: /CW/ }).click();
  await expect(target).toHaveValue("14.075 MHz");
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
  await expect(target).toHaveValue("14.060 MHz");
  await length.fill("33 ft 6 in");
  await length.press("Enter");
  await expect(page.locator(".trim [role=status]")).toBeEmpty();
  await expect(page.locator(".comes-to").first()).toContainText("10.2");
  await pick(page, "Config", "Feet and inches");
  await settled(page);
  await shot(page, "feet");
  // The usual formula for a dipole gives feet.
  await length.fill("468 / 14.2"); await length.press("Enter"); await expect(length).toHaveValue("(468 / 14.2) ft");
  await expect(page.locator(".comes-to").first()).toContainText("32' 11.5"); await settled(page); expect(await number(page, "SWR")).toBeLessThan(3); // 33 meters would be far off
});

test("every setting of every part is on one line, in one column, with its explanation in a tooltip", async ({ page }) => {
  await open(page, "Yagi"); await settled(page);
  const side = page.getByRole("region", { name: "Selected Part" });
  const look = () => side.evaluate((el) => {
    const out: string[] = [], pen = document.createElement("canvas").getContext("2d")!, column = new Set<string>();
    for (const f of el.querySelectorAll(".field")) {
      const l = f.querySelector("label")!, c = f.querySelector<HTMLElement>(":scope > :is(input,select,output), .combo > input")!, a = l.getBoundingClientRect(), b = c.getBoundingClientRect(), s = getComputedStyle(c);
      if (a.height > 22) out.push(`${l.textContent} takes two lines`);
      if (f.matches(".roomy")) { if (Math.abs(a.left - b.left) > 0.1) out.push(`${l.textContent} isn't above its value`); } // long texts have a line to themselves
      else {
        if (Math.abs(a.top + a.height / 2 - b.top - b.height / 2) > 2) out.push(`${l.textContent} isn't beside its value`);
        column.add(`${Math.round((b.left + parseFloat(s.paddingLeft) + parseFloat(s.borderLeftWidth)) * 10) / 10}`); // where the text starts
      }
      if (c.matches("input, select") && b.height !== 30) out.push(`${l.textContent} is ${b.height} high`);
      pen.font = `${s.fontSize} ${s.fontFamily}`;
      const text = c instanceof HTMLSelectElement ? c.selectedOptions[0].text : c instanceof HTMLInputElement ? c.value : "";
      if (pen.measureText(text).width + (c instanceof HTMLSelectElement ? 30 : 16) > b.width) out.push(`${l.textContent} is cut off: ${text}`);
      if (l.title !== (c.matches("select") ? c.getAttribute("aria-description") ?? "" : c.title)) out.push(`${l.textContent} has two explanations`);
      if (c.matches("select[title]")) out.push(`${l.textContent} shows its tooltip again after a choice`);
    }
    if (column.size > 1) out.push(`the values start at ${[...column].join(", ")}`);
    return [...out, ...[...el.querySelectorAll(".help")].filter((x) => x.textContent && !x.closest(".trim")).map((x) => `visible: ${x.textContent}`)];
  });
  for (const units of ["Metric", "Feet and inches"]) {
    await pick(page, "Config", units);
    for (const p of PARTS) {
      await page.locator(".palette").getByRole("button", { name: p.label, exact: true }).click();
      expect.soft(await look(), `${p.label}, ${units}`).toEqual([]);
      if (p.id !== "radio") await expect(side.getByRole("button", { name: "Duplicate" })).toBeEnabled();
      await page.keyboard.press("Control+z");
    }
  }
});

test("the keyboard goes from a part to its settings and back, and Esc takes back what was typed", async ({ app, page }) => {
  await open(page, "Yagi"); await settled(page);
  const driven = page.locator('.bar[data-block="driven"]'), side = page.getByRole("region", { name: "Selected Part" }), length = side.getByLabel("Length", { exact: true }), name = side.getByLabel("Name", { exact: true });
  await driven.focus(); await page.keyboard.press("Enter"); await expect(name).toBeVisible(); await expect(driven).toBeFocused();
  await page.keyboard.press("Enter"); await expect(length).toBeFocused();
  const was = await length.inputValue(), readable = page.locator(".tip-box:popover-open");
  await length.fill("9"); await expect(driven).toHaveAttribute("aria-label", /9\.00 m/);
  await page.keyboard.press("Escape"); await expect(length).toHaveValue(was); await expect(length).toBeFocused(); await expect(driven).not.toHaveAttribute("aria-label", /9\.00 m/);
  await page.keyboard.press("Escape"); await expect(driven).toBeFocused();
  await expect(name).toBeVisible(); // still selected

  // Explanations come up for the keyboard, and the mouse has its own.
  await side.getByLabel("Arms droop by").click(); await page.waitForTimeout(200); await expect(readable).toHaveCount(0);
  await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab"); await expect(readable).toHaveText("0° is straight. 45° makes an inverted V.");
  // They go as soon as something is done, and don't come back with the focus after a list or another window was open.
  const droop = side.getByLabel("Arms droop by"); await droop.press("Backspace"); await expect(readable).toHaveCount(0); await droop.press("Escape");
  const list1 = side.locator("select[aria-description]").first(), about = (await list1.getAttribute("aria-description"))!, chosen = await list1.inputValue(), other = (await list1.locator("option").evaluateAll((all) => all.map((o) => (o as HTMLOptionElement).value))).find((v) => v !== chosen)!;
  expect(await page.locator("select[title]").count(), "the mouse would get it back after a choice").toBe(0);
  await length.focus(); await page.keyboard.press("Tab"); await list1.focus(); await expect(readable).toHaveText(about);
  await list1.selectOption(other); await expect(readable).toHaveCount(0); await list1.selectOption(chosen); await expect(readable).toHaveCount(0);
  await list1.evaluate((e) => { dispatchEvent(new Event("blur")); e.dispatchEvent(new FocusEvent("focusin", { bubbles: true })); }); await page.waitForTimeout(100); await expect(readable).toHaveCount(0);
  await length.focus(); await page.keyboard.press("End"); await list1.dispatchEvent("pointerdown"); await list1.focus(); await page.waitForTimeout(100); await expect(readable).toHaveCount(0);
  await expect(side.getByLabel("Arms droop by")).toHaveValue("0°"); await side.getByLabel("Arms droop by").fill("2.5 °"); await page.keyboard.press("Enter"); await expect(side.getByLabel("Arms droop by")).toHaveValue("2.5°");

  // The usual name turns faint where it can be typed over, and comes back when a name of one's own is deleted.
  const shade = (of: typeof name) => of.evaluate((e) => getComputedStyle(e, "::placeholder").color), ink = await name.evaluate((e) => getComputedStyle(e).color);
  await expect(name).toHaveValue(""); await expect(name).toHaveAttribute("placeholder", "Driven element"); expect(await shade(name)).toBe(ink);
  await name.focus(); expect(await shade(name)).not.toBe(ink);
  await page.keyboard.type("Radiator"); await expect(name).toHaveValue("Radiator"); await expect(page.locator(".diagram")).toContainText("Radiator");
  await name.press("Control+a"); await name.press("Delete"); await expect(name).toHaveValue(""); expect(await shade(name)).not.toBe(ink); await expect(side.locator(".about")).toHaveCount(0);
  await expect(page.locator(".diagram")).not.toContainText("Radiator"); await expect(page.locator(".diagram")).toContainText("Driven element");
  await length.focus(); expect(await shade(name)).toBe(ink); await expect(name).toHaveAttribute("placeholder", "Driven element");
  await name.fill("Radiator"); await name.press("Enter"); await expect(side.locator(".about")).toHaveText("Driven element"); // what it is, when its name doesn't say so
  await name.fill("Rod"); await name.press("Escape"); await expect(name).toHaveValue("Radiator");
  for (const x of [name, page.getByLabel("Project name")]) { await page.mouse.move(700, 500); await expect(x).toHaveCSS("border-top-color", await length.evaluate((e) => getComputedStyle(e).borderTopColor)); } // a box shows that it can be changed
  const title = page.getByLabel("Project name"), before = await title.inputValue();
  await title.fill("Something else"); await title.press("Escape"); await expect(title).toHaveValue(before);
  await title.fill(""); await expect(title).toHaveAttribute("placeholder", "Untitled antenna"); await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle())).toContain("Untitled antenna"); await title.press("Escape"); await expect(title).toHaveValue(before);

  // The usual places are all there, whatever the field says now.
  const place = side.getByLabel("Position on it", { exact: true }), list = side.getByLabel("Usual places for position on it");
  await expect(list.locator("option:not([hidden])")).toHaveText(["Start", "Center", "End"]);
  const edges = async (l: typeof place) => { const b = (await l.boundingBox())!; return { left: b.x, right: b.x + b.width }; };
  const whole = await edges(length), wide = await edges(list), typed = await edges(place);
  expect(wide).toEqual(whole); expect(typed.left).toBe(whole.left); expect(whole.right - typed.right).toBeGreaterThanOrEqual(24); // it opens below the whole field, from an arrow that can be hit
  const at = await place.inputValue();
  await list.selectOption("End"); await expect(place).toHaveValue("End"); await page.keyboard.press("Control+z"); await expect(place).toHaveValue(at); // taken back from the list itself
  await length.fill("9"); await length.press("Enter"); await expect(length).toHaveValue("9 m"); await length.press("Control+z"); await expect(length).toHaveValue(was); // and from a field, once it is applied
  await length.fill("8"); await length.press("Delete"); await expect(driven).toBeVisible(); // these keys belong to the field
  // A shortcut in the middle of typing applies it, and typing goes on. After a part is deleted, the keyboard is in the drawing.
  await app.evaluate(({ dialog }) => { dialog.showSaveDialog = (async () => ({ canceled: true, filePath: "" })) as never; });
  await length.fill("9.5"); await page.keyboard.press("Control+s"); await expect(length).toHaveValue("9.5 m"); await expect(length).toBeFocused();
  await driven.focus(); await page.keyboard.press("Delete"); await expect(driven).toHaveCount(0); await expect(page.locator("main")).toBeFocused();
});

test("a selected line says what it connects, and an open connector says so once", async ({ page }) => {
  await open(page, "Yagi"); await settled(page);
  const lines = await page.locator(".wire").count();
  await page.locator(".wire.coax .hit").last().click({ force: true });
  const side = page.getByRole("region", { name: "Selected line" });
  await expect(side.locator("output")).toHaveText(["Coax, radio end", "Radio, antenna jack"]); await shot(page, "line");
  await side.getByRole("button", { name: "Delete" }).click(); await expect(page.locator(".wire")).toHaveCount(lines - 1);
  await block(page, "coax").click();
  await expect(page.locator(".connections em")).toHaveText(["open"]); await shot(page, "coax-open");
});

test("a good SWR and a high radiated share are green, and easy to read in both themes", async ({ page }) => {
  /** Color of a tile's number, and its contrast with the panel (WCAG). */
  const look = (label: string) => tile(page, label).evaluate((e) => {
    const rgb = (c: string) => c.match(/[\d.]+/g)!.slice(0, 3).map(Number), light = (c: number[]) => c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)).reduce((t, v, i) => t + v * [0.2126, 0.7152, 0.0722][i], 0);
    const [r, g, b] = rgb(getComputedStyle(e).color), back = light(rgb(getComputedStyle(e.closest(".results")!).backgroundColor)), text = light([r, g, b]);
    return { green: g > r + 20 && g > b + 20, contrast: (Math.max(back, text) + 0.05) / (Math.min(back, text) + 0.05) };
  });
  await open(page, "Dipole"); // SWR 1.43, and 62% radiated
  await settled(page);
  for (const theme of ["Light", "Dark"]) {
    await pick(page, "View", theme);
    for (const label of ["SWR", "Radiated"]) { const x = await look(label); expect(x.green, `${label}, ${theme}`).toBe(true); expect(x.contrast, `${label}, ${theme}`).toBeGreaterThan(5.5); }
    expect((await look("Gain")).green, theme).toBe(false);
    await shot(page, `green-${theme.toLowerCase()}`);
  }
  await pickGround(page, "Very poor soil");
  await settled(page);
  expect(await number(page, "Radiated")).toBeLessThanOrEqual(60); expect((await look("Radiated")).green).toBe(false);
  await open(page, "Folded dipole"); // SWR 1.8
  await page.getByRole("button", { name: "Don't save" }).click();
  await expect(page.getByLabel("Project name")).toHaveValue(/folded/i);
  await settled(page);
  expect(await number(page, "SWR")).toBeGreaterThanOrEqual(1.5); expect((await look("SWR")).green).toBe(false);
});

test("pinned results stay on the charts, in the dark as well", async ({ page }) => {
  await open(page, "Dipole");
  await settled(page);
  await page.getByRole("button", { name: "Pin to compare" }).click();
  await pickGround(page, "Salt water");
  await settled(page);
  await expect(page.locator(".series.pinned")).toHaveCount(1);
  await pick(page, "View", "Dark");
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
  // Esc goes back too. In the drawing, it takes back the selection first.
  await expect(page.locator(".blocks")).toBeVisible();
  const part = page.locator("svg.diagram"), whole = await part.getAttribute("viewBox");
  await page.getByRole("button", { name: "Enlarge" }).nth(1).click(); await page.keyboard.press("Control+="); await page.keyboard.press("Escape"); await expect(page.locator(".blocks")).toBeVisible();
  await expect(part).toHaveAttribute("viewBox", whole!); // nothing zooms out of sight
  await page.getByRole("button", { name: "Enlarge" }).nth(0).click(); await page.locator('.box[aria-label^="Coax"]').click(); await expect(page.locator(".results")).toBeHidden();
  await page.keyboard.press("Escape"); await expect(page.locator(".results")).toBeHidden(); await expect(page.locator(".inspector")).toContainText("Select a part");
  await page.keyboard.press("Escape"); await expect(page.locator(".results")).toBeVisible();
  await page.getByRole("button", { name: "Enlarge" }).nth(2).click();
  await page.getByRole("tab", { name: "Pattern" }).click();
  await page.waitForTimeout(200);
  await shot(page, "results-enlarged");
});

test("a project is saved and opened again, and a bad file is refused", async ({ app, page, folder }) => {
  await open(page, "End-fed half-wave");
  await settled(page);
  const file = join(folder, "mine.yaml");
  await app.evaluate(({ dialog }, f) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: f })) as never;
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [f] })) as never;
  }, file);
  await page.getByLabel("Project name").fill("My wire");
  await page.keyboard.press("Control+s");
  await expect(page.locator(".unsaved")).toHaveCount(0);
  const text = await readFile(file, "utf8");
  for (const x of ["name: My wire", "type: wire", "from: near at top", "- unun.antenna.hot to wire.near", "- coax.radio to radio.antenna"]) expect(text).toContain(x);
  await open(page, "Dipole");
  await expect(page.getByLabel("Project name")).toHaveValue("20m dipole");
  await page.keyboard.press("Control+o");
  await expect(page.getByLabel("Project name")).toHaveValue("My wire");
  // Someone edited the file in the meantime. That isn't replaced without a question.
  const theirs = text.replace("name: My wire", "name: Edited by hand"), clash = page.locator("dialog", { hasText: "Replace the file?" }), named = page.getByLabel("Project name");
  await writeFile(file, theirs); await named.fill("Mine"); await page.keyboard.press("Control+s");
  await expect(clash).toContainText("“mine.yaml” was changed by another program after it was opened or saved here."); await shot(page, "changed-file");
  await clash.getByRole("button", { name: "Cancel" }).click(); expect(await readFile(file, "utf8")).toBe(theirs); await expect(page.locator(".unsaved")).toHaveCount(1);
  await app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = (async () => ({ canceled: false, filePath: f })) as never; }, join(folder, "other.yaml"));
  await page.keyboard.press("Control+s"); await clash.getByRole("button", { name: "Save as…" }).click(); await expect(page.locator(".unsaved")).toHaveCount(0);
  expect(await readFile(file, "utf8")).toBe(theirs); expect(await readFile(join(folder, "other.yaml"), "utf8")).toContain("name: Mine");
  await writeFile(join(folder, "other.yaml"), theirs); await named.fill("My wire"); await page.keyboard.press("Control+s"); await clash.getByRole("button", { name: "Replace" }).click();
  await expect(page.locator(".unsaved")).toHaveCount(0); expect(await readFile(join(folder, "other.yaml"), "utf8")).toBe(text);
  await named.fill("Again"); await page.keyboard.press("Control+s"); await expect(page.locator(".unsaved")).toHaveCount(0); await expect(clash).toHaveCount(0); // its own changes don't count
  await named.fill("My wire"); await rm(join(folder, "other.yaml")); await page.keyboard.press("Control+s"); await expect(page.locator(".unsaved")).toHaveCount(0); expect(await readFile(join(folder, "other.yaml"), "utf8")).toBe(text); // gone, so there is nothing to lose
  // Where a file can't be written, nothing is lost: it stays unsaved, with a reason, and no part of it is left behind.
  await app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = (async () => ({ canceled: false, filePath: f })) as never; }, join(folder, "gone", "mine.yaml"));
  await page.keyboard.press("Control+Shift+s");
  await expect(page.locator(".check.error")).toHaveText(/The file couldn't be saved\. The file or its folder isn't there anymore\./);
  await mkdir(join(folder, "taken.yaml"));
  await app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = (async () => ({ canceled: false, filePath: f })) as never; }, join(folder, "taken.yaml"));
  await page.keyboard.press("Control+Shift+s");
  await expect(page.locator(".check.error")).toHaveText(/Another program is using it, or it is protected\./);
  expect((await readdir(folder)).filter((x) => x.endsWith(".saving"))).toEqual([]);
  await page.locator(".check.error").getByRole("button", { name: "Dismiss" }).click();
  await writeFile(file, "{ not a project");
  await page.keyboard.press("Control+o");
  await expect(page.locator(".check.error")).toBeVisible();
  await expect(page.getByLabel("Project name")).toHaveValue("My wire");
  await pick(page, "File", "Engine input…");
  await expect(page.locator(".deck")).toContainText("GW");
  await shot(page, "deck");
});

test("a settings file with nonsense in it doesn't stop the app", async ({ folder }) => {
  const own = join(folder, "own"), file = join(own, "data", "settings.local.json"); // the usual app has the other folder
  await mkdir(join(own, "data"), { recursive: true });
  await writeFile(file, JSON.stringify({ theme: "neon", zoom: "big", units: 7, engines: [null, 3, { path: 5 }], folder: 12 }));
  const app = await launch(own), page = await app.firstWindow();
  await page.locator(".new").waitFor();
  await pick(page, "View", "Dark"); await expect.poll(() => page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches)).toBe(true);
  // Without WebGL, only the 3D view is missing, and its buttons don't cover the message.
  await page.addInitScript(() => { const usual = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) { return kind.startsWith("webgl") ? null : (usual as (...a: unknown[]) => unknown).call(this, kind, ...rest); } as typeof usual; });
  await page.reload(); await open(page, "Dipole");
  await expect(page.getByText("The 3D view requires WebGL.")).toBeVisible(); await expect(page.locator(".view .zoom")).toBeHidden(); await expect(page.locator(".view .overlay")).toBeHidden();
  await expect(page.locator(".pin").first()).toBeVisible(); await shot(page, "no-webgl");
  await app.close();
});

test("files start in Documents, and then wherever the user went last", async ({ app, page, folder }) => {
  const asked = () => app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked);
  const answer = (path: string | null) => app.evaluate(({ dialog }, f) => { // null is a click on Cancel
    const g = globalThis as unknown as { asked: string[] }; g.asked ??= [];
    dialog.showSaveDialog = (async (_w: unknown, o: { defaultPath: string }) => { g.asked.push(o.defaultPath); return { canceled: !f, filePath: f ?? "" }; }) as never;
    dialog.showOpenDialog = (async (_w: unknown, o: { defaultPath: string }) => { g.asked.push(o.defaultPath); return { canceled: !f, filePaths: f ? [f] : [] }; }) as never;
  }, path);
  const usual = await app.evaluate(({ app: a }) => a.getPath(process.platform === "linux" ? "home" : "documents"));
  const one = join(folder, "one"), two = join(folder, "two"), name = "20m dipole.yaml";
  await mkdir(one); await mkdir(two);
  await open(page, "Dipole");
  const saveAs = { click: () => pick(page, "File", "Save as…") }, openFile = { click: () => pick(page, "File", "Open…") };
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

test("the SWR is also there as a table, in place of the chart", async ({ page }) => {
  await open(page, "Dipole");
  await settled(page);
  const table = page.getByRole("table", { name: "SWR across the band" }), chart = page.locator(".chart svg"), place = async (name: string) => { const b = (await page.getByRole("button", { name, exact: true }).boundingBox())!; return [b.x + b.width, b.y].map(Math.round); };
  const before = await place("SWR table");
  await page.getByRole("button", { name: "SWR table", exact: true }).click();
  await expect(chart).toHaveCount(0); await expect(table.locator("tbody tr")).toHaveCount(21);
  expect(await place("SWR chart")).toEqual(before); // the button stays under the pointer
  await table.locator("tbody tr").nth(3).click();
  await expect(table.locator("tr.on")).toContainText(await table.locator("tbody tr").nth(3).locator("td").first().innerText()); await settled(page);
  await expect(page.locator(".results h2")).toContainText(await table.locator("tr.on td").first().innerText());
  await shot(page, "swr-table");
  const other = table.locator("tbody tr").nth(6).getByRole("button"); await other.focus(); await page.keyboard.press("Enter"); // and without a mouse
  await expect(other).toHaveAttribute("aria-pressed", "true"); await settled(page); await expect(page.locator(".results h2")).toContainText(await other.innerText());
  await page.getByRole("tab", { name: "Power" }).click(); await page.getByRole("tab", { name: "SWR" }).click();
  await expect(table).toBeVisible(); // it stays that way
  await page.getByRole("button", { name: "SWR chart", exact: true }).click(); await expect(chart).toBeVisible(); await expect(table).toHaveCount(0);
});

test("a pin can go to a shield, which turns the connection over, and a short circuit can't be drawn", async ({ page }) => {
  await open(page, "Dipole");
  await settled(page);
  const line = (a: string, b: string) => page.evaluate(([x, y]) => [...document.querySelectorAll<SVGGElement>(".wire")].some((g) => { const d = g.querySelector<SVGPathElement>(".edge")!, m = d.getScreenCTM()!, n = d.getTotalLength(), ends = [0, n].map((t) => d.getPointAtLength(t).matrixTransform(m)); const near = (ref: string, q: DOMPoint) => { const r = document.querySelector(`[data-pin="${ref}"] circle:last-of-type`)!.getBoundingClientRect(); return Math.hypot(r.x + r.width / 2 - q.x, r.y + r.height / 2 - q.y) < 4; }; return (near(x, ends[0]) && near(y, ends[1])) || (near(y, ends[0]) && near(x, ends[1])); }), [a, b]);
  const swr = await number(page, "SWR"), lines = await page.locator(".wire").count(), targets = () => page.locator(".pin.target, .plug.target").evaluateAll((all) => all.map((g) => (g as SVGElement).dataset.pin ?? (g as SVGElement).dataset.plug));
  const [tip, ring] = [await middle(spot(page, "radio.antenna.pin")), await middle(spot(page, "coax.radio.shield"))];
  await page.mouse.move(tip.x, tip.y); await page.mouse.down(); await page.mouse.move(ring.x, ring.y, { steps: 10 });
  expect(await targets()).toEqual(["coax.radio.shield"]); // only that one, not its whole connector
  await shot(page, "drag-line");
  await page.mouse.up();
  await expect(page.locator(".wire")).toHaveCount(lines + 1); // the cable has become two lines
  expect(await line("radio.antenna.pin", "coax.radio.shield")).toBe(true); expect(await line("radio.antenna.shield", "coax.radio.pin")).toBe(true);
  await settled(page);
  await expect(page.locator(".check.error, .check.warn")).toHaveCount(0); expect(await number(page, "SWR")).toBeCloseTo(swr, 1); // it makes no difference to one antenna
  await shot(page, "crossed");
  await drag(page, await middle(spot(page, "coax.radio.pin")), await middle(spot(page, "radio.antenna.pin")));
  await expect(page.locator(".wire")).toHaveCount(lines);
  // The same with a button.
  await block(page, "coax").click();
  const swap = page.getByRole("button", { name: "Swap pin and shield of Radio end" });
  await swap.click(); await expect(page.locator(".wire")).toHaveCount(lines + 1);
  await expect(page.locator(".connections")).toContainText("Radio, shield, antenna jack");
  await swap.click(); await expect(page.locator(".wire")).toHaveCount(lines);
  // From the middle of a connector, whole connectors light up.
  const from = await middle(page.locator('[data-plug="coax.radio"]')), to = await middle(page.locator('[data-plug="balun.radio"]'));
  await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(to.x, to.y, { steps: 10 });
  expect(await targets()).toEqual(["balun.radio", "balun.radio.pin", "balun.radio.shield"]);
  await page.mouse.move(from.x, from.y - 200, { steps: 5 }); expect(await targets()).toEqual([]);
  await page.mouse.up();
  await expect(page.locator(".wire")).toHaveCount(lines);
});

test("a coax plugs into a radio as a whole, or splits to the two sides of an antenna", async ({ page }) => {
  await open(page, "Dipole");
  await settled(page);
  await block(page, "balun").click(); await page.keyboard.press("Delete");
  await expect(page.locator(".wire.coax")).toHaveCount(1); // from the coax to the radio
  await drag(page, await middle(spot(page, "coax.antenna.pin")), await middle(spot(page, "driven.arm1")));
  await expect(page.locator(".wire")).toHaveCount(2); // one side only
  const missing = page.locator(".check.error", { hasText: "The shield of Coax isn't connected to Dipole, only the pin." }); await expect(missing).toBeVisible();
  await shot(page, "one-side");
  await drag(page, await middle(spot(page, "coax.antenna.shield")), await middle(spot(page, "driven.arm2")));
  await expect(page.locator(".wire")).toHaveCount(3);
  await settled(page);
  await page.keyboard.press("Control+z"); await expect(page.locator(".wire")).toHaveCount(2);
  await missing.getByRole("button", { name: "Connect it" }).click(); // the button does the same
  await expect(page.locator(".wire")).toHaveCount(3);
  await settled(page);
  // The feedline goes along to an end, and comes back with its shield.
  await block(page, "driven").click();
  const at = page.getByLabel("Fed at", { exact: true });
  await at.fill("End 1"); await at.press("Enter"); await expect(page.locator(".check.error")).toContainText("The shield of Coax is open at the antenna.");
  await at.fill("40%"); await at.press("Enter"); await expect(page.locator(".wire")).toHaveCount(3); await settled(page);
  await at.fill("center"); await at.press("Enter"); await settled(page);
  // A dipole that is turned stays a dipole.
  await page.getByLabel("Direction", { exact: true }).selectOption({ label: "Vertical" }); await expect(at).toHaveValue("Center"); await expect(page.locator(".diagram")).toContainText("Vertical dipole"); await settled(page);
  await page.getByLabel("Direction", { exact: true }).selectOption({ label: "Horizontal" }); await expect(page.locator(".diagram")).not.toContainText("Vertical dipole"); await expect(page.locator(".wire")).toHaveCount(3); await settled(page);
  await page.locator(".wire.coax .hit").click({ force: true }); await page.keyboard.press("Delete");
  await expect(page.locator(".wire")).toHaveCount(2); // both sides of the cable are gone
  const plug = (ref: string) => page.locator(`[data-plug="${ref}"]`);
  // The middle of a connector takes hold of both terminals, also when it isn't hit exactly.
  const grabbed = await page.evaluate(() => [...document.querySelectorAll<SVGGElement>("[data-plug]")].flatMap((g) => {
    const r = g.querySelector("rect:not(.hit)")!.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, flat = r.width > r.height;
    return [[0, 0], [9, 0], [-9, 0], [0, 7], [9, -7]].map(([a, b]) => { const [dx, dy] = flat ? [a, b] : [b, a]; return `${g.dataset.plug} ${document.elementFromPoint(x + dx, y + dy)?.closest("[data-plug]") === g}`; });
  }));
  expect(grabbed.length).toBeGreaterThan(10); expect(grabbed.filter((x) => x.endsWith("false"))).toEqual([]);
  const near = async (ref: string, dx: number) => { const q = await middle(plug(ref)); return { x: q.x + dx, y: q.y }; };
  await drag(page, await near("coax.radio", 9), await near("radio.antenna", -28)); // let go at the end of the connector
  await expect(page.locator(".wire.coax")).toHaveCount(1);
  await settled(page);
  await block(page, "coax").click();
  const panel = page.locator(".connections");
  await expect(panel).toContainText("Pin and shield"); await expect(panel).toContainText("Dipole, arm 1"); await expect(panel).toContainText("Dipole, arm 2");
  await panel.getByRole("button", { name: "Disconnect Radio end" }).click();
  await expect(page.locator(".wire.coax")).toHaveCount(0);
  await panel.getByLabel("Connect Radio end to").selectOption({ label: "Radio, antenna jack" });
  await expect(page.locator(".wire.coax")).toHaveCount(1);
  await settled(page);
});

test("a gamma match is found by itself, and tuners do their work", async ({ page }) => {
  await open(page, "Gamma-matched Yagi");
  await settled(page);
  await page.locator('[data-block="gamma"] text').click();
  await page.locator(".inspector").getByLabel("Rod length").fill("70 cm"); await page.locator(".inspector").getByLabel("Rod length").press("Enter");
  await settled(page);
  const before = await number(page, "SWR");
  await page.getByRole("button", { name: /Match it at/ }).click();
  await expect(page.locator(".trim [role=status]")).toContainText("Set to rod length", { timeout: 30_000 });
  await settled(page);
  const after = await number(page, "SWR"); expect(after).toBeLessThan(1.1); expect(after).toBeLessThan(before);
  await shot(page, "matched");

  await open(page, "Inverted V"); // which asks about the changes first
  await page.getByRole("button", { name: "Don't save" }).click();
  await settled(page);
  await page.locator(".palette").getByText("Tuner", { exact: true }).click(); // goes between the coax and the radio
  await settled(page);
  expect(await number(page, "SWR")).toBeLessThan(1.05);
  await expect(page.locator(".series.untuned")).toHaveCount(1);
  await expect(block(page, "tuner").locator("[data-side=radio]")).toContainText("SWR 1.0"); await expect(block(page, "tuner").locator("[data-side=antenna]")).not.toContainText("SWR 1.0");
  await shot(page, "tuner");
});

test("coils and linear loading are found for a short dipole", async ({ page }) => {
  const side = page.locator(".inspector"), said = page.locator(".trim [role=status]");
  await open(page, "Dipole");
  await settled(page);
  await page.locator("svg.diagram").getByText("Dipole", { exact: true }).click();
  await side.getByLabel("Length", { exact: true }).fill("7 m"); await side.getByLabel("Length", { exact: true }).press("Enter");
  await page.locator(".palette").getByText("Coil", { exact: true }).click();
  await side.getByLabel("Inductance").fill("10 uH"); await side.getByLabel("Inductance").press("Enter"); // too much, so that there is something to find
  await side.getByRole("button", { name: "Duplicate" }).click(); // lands on the other side
  await settled(page);
  expect(await number(page, "SWR")).toBeGreaterThan(2);
  await side.getByRole("button", { name: /^Find inductance for/ }).click();
  await expect(said).toContainText(/Both set to [\d.]+ µH\. SWR 1\.\d+ at/, { timeout: 30_000 });
  const henry = await side.getByLabel("Inductance").inputValue();
  // The same coil by its size, and back.
  await side.getByLabel("Coil defined by").selectOption({ label: "Turns and size" });
  await expect(side.getByLabel("Coil diameter")).toHaveValue(/^[\d.]+ mm$/);
  const wound = await side.locator(".field", { hasText: /^Inductance/ }).textContent();
  expect(Math.abs(parseFloat(wound!.replace("Inductance", "")) / parseFloat(henry) - 1)).toBeLessThan(0.02);
  const turns = parseFloat(await side.getByLabel("Turns").inputValue());
  await side.getByLabel("Turns").fill(String(turns * 2)); await side.getByLabel("Turns").press("Enter");
  await settled(page);
  await side.getByRole("button", { name: /^Find turns for/ }).click();
  await expect(said).toContainText(/Set to [\d.]+ turns/, { timeout: 30_000 });
  expect(Math.abs(parseFloat(await side.getByLabel("Turns").inputValue()) / turns - 1)).toBeLessThan(0.05);
  await shot(page, "coils");
  await side.getByLabel("Coil defined by").selectOption({ label: "Inductance" });
  expect(Math.abs(parseFloat(await side.getByLabel("Inductance").inputValue()) / parseFloat(henry) - 1)).toBeLessThan(0.05);
  // Folded wire in place of the coil.
  await side.getByLabel("Kind").selectOption({ label: "Linear loading" });
  await expect(page.locator(".checks")).not.toContainText("Problem");
  await side.getByRole("button", { name: /^Find length for/ }).click();
  await expect(said).toContainText(/Set to [\d.]+ m/, { timeout: 30_000 });
  await expect(page.locator(".box.chip text").filter({ hasText: "Linear loading" })).toHaveCount(1); // in full
  await shot(page, "linear-loading");
});

test("wires bend, close into loops, and connect to what they meet", async ({ page }) => {
  const side = page.locator(".inspector"), checks = page.locator(".checks");
  await open(page, "Delta loop");
  await settled(page);
  const swr = await number(page, "SWR");
  await page.locator('[data-block="loop"]').first().press("Enter"); // its middle is empty
  await expect(side.getByLabel("Bend 2, at")).toHaveValue("north");
  await side.getByLabel("Bend 2, at").selectOption({ label: "Remove this bend" }); // out and back over the same path
  await expect(checks).toContainText("Loop runs back along itself. A loop needs at least two bends.");
  await pick(page, "Edit", "Undo");
  await expect(checks).not.toContainText("runs back");
  await settled(page);
  expect(await number(page, "SWR")).toBeCloseTo(swr, 2);

  await side.getByLabel("Feedpoint").selectOption({ label: "Along the wire" }); // the balun is still at its start
  await side.getByLabel("Far end", { exact: true }).selectOption({ label: "Nothing (free end)" });
  await side.getByLabel("Far end", { exact: true }).selectOption({ label: "Its start (loop)" });
  await expect(side.getByLabel("At the start")).toHaveValue("true");

  await open(page, "T vertical");
  await page.getByRole("button", { name: "Don't save" }).click();
  await settled(page);
  const loaded = await number(page, "SWR");
  await page.locator('[data-block="top"]').first().press("Enter");
  await side.getByLabel("Electrically").selectOption({ label: "Insulated from it" });
  await expect(checks).toContainText("aren't connected");
  await settled(page);
  expect(await number(page, "SWR")).toBeGreaterThan(loaded * 2); // without its top, the vertical is far too short
  await checks.getByRole("button", { name: "Connect them" }).click();
  await settled(page);
  expect(await number(page, "SWR")).toBeCloseTo(loaded, 1);
  await side.getByRole("button", { name: "Add a bend" }).click();
  await expect(side.getByLabel("Bend 2, at")).toHaveValue("ground"); // halfway to the far end, so nothing changes yet
  await settled(page);
  expect(await number(page, "SWR")).toBeCloseTo(loaded, 1);
  await shot(page, "bends");
});

test("the menus work with the mouse and the keyboard, and show their shortcuts", async ({ app, page }) => {
  await open(page, "Yagi");
  await settled(page);
  const top = (name: string) => page.locator(".menubar .top", { hasText: name }), drop = page.locator(".drop"), focused = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.label ?? (document.activeElement as HTMLElement | null)?.dataset.block ?? "");
  await expect(page.locator(".menubar .top")).toHaveText(["File", "Edit", "View", "Config", "Help"]);
  await top("File").click();
  await expect(command(page, "Save as…")).toContainText("Ctrl+Shift+S"); await expect(command(page, "Open…")).toContainText("Ctrl+O");
  await shot(page, "menu-file");
  await top("Config").hover(); // an open menu follows the pointer
  await expect(drop).toHaveCount(1); await expect(command(page, "Metric")).toHaveAttribute("aria-checked", "true"); await expect(command(page, "US")).toHaveAttribute("aria-checked", "true");
  await shot(page, "menu-config");
  await page.locator("main.blocks h2").click(); await expect(drop).toHaveCount(0);

  // From a selected part to a menu and back.
  await block(page, "director").focus(); await page.keyboard.press("Enter");
  await page.keyboard.press("Alt"); await expect.poll(focused).toBe("File");
  await page.keyboard.press("ArrowRight"); await page.keyboard.press("ArrowDown"); await expect.poll(focused).toBe("Undo");
  await page.keyboard.press("Delete"); await expect(block(page, "director")).toHaveCount(1); // keys in a menu don't reach the drawing
  await page.keyboard.press("d"); await expect.poll(focused).toBe("Duplicate"); await expect(command(page, "Duplicate")).toHaveAttribute("aria-disabled", "false");
  await page.keyboard.press("Escape"); await expect(drop).toHaveCount(0); await expect.poll(focused).toBe("Edit");
  await page.keyboard.press("Escape"); await expect.poll(focused).toBe("director");
  await page.keyboard.press("Alt+e"); await expect.poll(focused).toBe("Undo"); await page.keyboard.press("d"); await page.keyboard.press("d"); await expect.poll(focused).toBe("Delete");
  await page.keyboard.press("Enter"); await expect(block(page, "director")).toHaveCount(0);
  await page.keyboard.press("Control+Shift+Z"); await page.keyboard.press("Control+Z"); await expect(block(page, "director")).toHaveCount(1);
  await page.keyboard.press("Control+y"); await expect(block(page, "director")).toHaveCount(0);

  await page.keyboard.press("?"); await expect(page.locator(".keys")).toContainText("Ctrl+Shift+S"); await shot(page, "keys"); await page.keyboard.press("Escape");
  await app.evaluate(({ net }) => { net.fetch = async () => new Response("", { status: 404 }); });
  await pick(page, "Help", "Check for updates"); await expect(page.locator("dialog").getByRole("status")).toHaveText("There is no newer release."); await page.keyboard.press("Escape");
  await pick(page, "Config", "Engines…"); await expect(page.locator("#engines")).toBeVisible(); await page.keyboard.press("Escape");
  await app.evaluate(() => { process.env.APP_TEST_CLOSE = "1"; });
  await pick(page, "File", "Exit"); await expect(page.locator("dialog")).toContainText("Save your changes?"); await page.locator("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator("dialog")).toHaveCount(0);
  await app.evaluate(() => { process.emit("message", "close", undefined); }); await expect(page.locator("dialog")).toContainText("Save your changes?"); // Ctrl+C in tools/start.mjs
});

test("a box that is dragged stays in the drawing, and Esc takes back a drag", async ({ page }) => {
  await open(page, "Three-element Yagi"); await settled(page);
  const drawing = page.locator("svg.diagram"), wide = async () => +(await drawing.getAttribute("viewBox"))!.split(" ")[2], pane = (await drawing.boundingBox())!, before = await wide(), radio = block(page, "radio").locator("rect").first();
  const take = async (l: Locator) => { const b = (await l.boundingBox())!, q = { x: b.x + b.width - 30, y: b.y + b.height / 2 }; await page.mouse.move(q.x, q.y); await page.mouse.down(); return q; };
  const from = await take(radio);
  await page.mouse.move(pane.x + pane.width + 200, from.y, { steps: 10 }); for (let i = 0; i < 30; i++) await page.mouse.move(pane.x + pane.width + 200 + (i % 2), from.y);
  expect(await wide(), "the scale stays the same meanwhile").toBe(before); await page.mouse.up();
  expect(await wide()).toBeGreaterThan(before); expect(await wide()).toBeLessThan(before + 200);
  await page.keyboard.press("Control+z"); await expect.poll(wide).toBe(before);

  // Esc takes it back, also when the mouse goes on, and there is nothing to undo then. Other keys wait.
  const place = () => radio.evaluate((r) => ["x", "y"].map((k) => r.getAttribute(k)).join()), boom = page.locator('.bar[data-block="boom"]'), reflector = page.locator('.bar[data-block="reflector"]'), undo = page.locator('.drop [data-label="Undo"]'), was = await place(), high = await boom.getAttribute("aria-label");
  const a = await take(radio); await page.mouse.move(a.x - 90, a.y, { steps: 5 }); expect(await place()).not.toBe(was);
  await page.keyboard.press("Escape"); expect(await place()).toBe(was); await page.mouse.move(a.x - 200, a.y, { steps: 5 }); await page.mouse.up(); expect(await place()).toBe(was);
  const b = (await boom.locator(".edge").boundingBox())!, h = { x: b.x + b.width * 0.75, y: b.y + b.height / 2 };
  await page.mouse.move(h.x, h.y); await page.mouse.down(); await page.mouse.move(h.x, h.y + 60, { steps: 5 }); await expect(boom).not.toHaveAttribute("aria-label", high!);
  for (const k of ["Delete", "Control+z", "Control+d"]) await page.keyboard.press(k);
  await expect(boom).not.toHaveAttribute("aria-label", high!); await expect(page.locator(".bar")).toHaveCount(5); await page.keyboard.press("Escape"); await expect(boom).toHaveAttribute("aria-label", high!); await page.mouse.up();
  await page.locator(".menubar .top", { hasText: "Edit" }).click(); await expect(undo).toHaveAttribute("aria-disabled", "true"); await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
  const part = (await page.getByRole("button", { name: "Tree", exact: true }).boundingBox())!, r = (await reflector.boundingBox())!;
  await page.mouse.move(part.x + 20, part.y + 10); await page.mouse.down(); await page.mouse.move(r.x + 200, r.y + 100, { steps: 6 }); await expect(page.locator(".ghost")).toHaveCount(1);
  await page.keyboard.press("Escape"); await expect(page.locator(".ghost")).toHaveCount(0); await page.mouse.up(); await expect(page.locator(".bar")).toHaveCount(5);

  // The button was let go where the app couldn't notice. The next movement ends the drag, and the keys work again.
  await take(radio); await page.mouse.move(a.x - 60, a.y, { steps: 3 });
  await drawing.dispatchEvent("pointermove", { buttons: 0, clientX: a.x - 80, clientY: a.y, bubbles: true }); const now = await place(); expect(now).not.toBe(was);
  await page.mouse.move(a.x - 160, a.y, { steps: 3 }); expect(await place()).toBe(now); await page.mouse.up(); await page.keyboard.press("Control+z"); await expect.poll(place).toBe(was);

  // A dish reaches above its mast. Taken there, it moves with the mouse all the same.
  await open(page, "Dish with feedhorn"); const dish = page.locator('.bar[data-block="dish"]'), d = (await dish.locator(".edge").first().boundingBox())!, mast = (await page.locator('.bar[data-block="mast"] .edge').first().boundingBox())!, at = async () => +(await dish.getAttribute("aria-valuenow"))!, top = await at();
  const spot = await dish.locator(".hit").evaluate((path, y) => { const p = path as SVGPathElement, m = p.getScreenCTM()!; for (let i = 0; i <= 200; i++) { const q = p.getPointAtLength((p.getTotalLength() * i) / 200).matrixTransform(m); if (q.y < y) return { x: q.x, y: q.y }; } return null; }, mast.y - 20);
  expect(spot, `the dish starts at ${d.y}, and the mast at ${mast.y}`).not.toBeNull();
  await page.mouse.move(spot!.x, spot!.y); await page.mouse.down(); await page.mouse.move(spot!.x, spot!.y + mast.height / 4, { steps: 5 }); await page.mouse.up();
  expect(Math.abs(await at() - top * 0.75)).toBeLessThan(top * 0.08);
});

test("a choke is given by its turns, and changes the results of an end-fed antenna", async ({ page }) => {
  await open(page, "End-fed half-wave"); await settled(page);
  const tiles = async () => (await page.locator(".results .tiles").innerText()).replace(/\s+/g, " "), before = await tiles();
  await page.locator(".palette").getByText("Choke", { exact: true }).click(); await settled(page);
  const set = page.locator(".inspector"), ohms = set.getByLabel("Impedance", { exact: true }); await expect(set.getByLabel("Turns", { exact: true })).toBeVisible(); await expect(ohms).toHaveText(/kΩ at [\d.]+ MHz/);
  const many = await ohms.innerText(), choked = await tiles(); expect(choked).not.toBe(before);
  await set.getByLabel("Turns", { exact: true }).fill("3"); await page.keyboard.press("Enter"); await expect(ohms).not.toHaveText(many); await settled(page); expect(await tiles()).not.toBe(choked);
  await set.getByLabel("Defined by").selectOption("air"); await expect(set.getByLabel("Coil diameter")).toBeVisible(); await expect(set.getByLabel("Core", { exact: true })).toHaveCount(0); await expect(ohms).toHaveText(/Ω at/);
  await set.getByLabel("Defined by").selectOption("impedance"); await expect(ohms).toHaveValue(/5/);
});

test("a boom stays under the pointer down to the soil, also when notes appear meanwhile", async ({ page, app }) => {
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].setSize(1050, 760); });
  await open(page, "Three-element Yagi"); await settled(page);
  const boom = page.locator('.bar[data-block="boom"]'), top = async () => (await boom.locator(".tick").first().boundingBox())!.y, was = await top(), b = (await boom.boundingBox())!;
  const grab = await page.evaluate(([x, y, w]) => { for (let i = 1; i < 40; i++) if (document.elementFromPoint(x + (w * i) / 40, y + 5)?.closest('[data-block="boom"]')) return { x: x + (w * i) / 40, y: y + 5 }; return null; }, [b.x, b.y, b.width]);
  await page.mouse.move(grab!.x, grab!.y); await page.mouse.down();
  const height = async () => Number(/at ([\d.]+) (c?)m/.exec((await boom.getAttribute("aria-label"))!)!.slice(1, 3).reduce((n, c) => (c ? String(+n / 100) : n))); let low = 12;
  for (let down = 8; low > 0 && down < 400; down += 8) { await page.mouse.move(grab!.x, grab!.y + down); await page.waitForTimeout(60); low = await height(); await expect.poll(async () => Math.abs((await top()) - was - down), { message: `${down} px down, ${low} m` }).toBeLessThan(9); }
  expect(low).toBe(0); await expect(page.locator(".checks")).toContainText("reaches the ground");
  await page.keyboard.press("Escape"); await page.mouse.up(); await expect.poll(async () => Math.abs((await top()) - was)).toBeLessThan(1);
});

test("zoomed in, a box stays where it is dropped, and the scale stays when the drawing grows", async ({ page }) => {
  await open(page, "Dipole"); await settled(page);
  const drawing = page.locator("svg.diagram"), pane = (await drawing.boundingBox())!, seen = async () => (await drawing.getAttribute("viewBox"))!.split(" ").map(Number), radio = block(page, "radio").locator("rect").first(), coax = block(page, "coax").locator("rect").first();
  const c = await middle(radio); await page.mouse.move(c.x, c.y); await page.keyboard.down("Control"); for (let i = 0; i < 2; i++) await page.mouse.wheel(0, -100); await page.keyboard.up("Control"); await expect(drawing).toHaveClass(/zoomed/); // it stays under the pointer
  const before = await seen(), from = (await radio.boundingBox())!, grab = { x: from.x + 30, y: from.y + from.height / 2 }, by = { x: pane.x + pane.width - from.x - 40, y: 0 };
  await page.mouse.move(grab.x, grab.y); await page.mouse.down(); await page.mouse.move(grab.x + by.x, grab.y, { steps: 8 }); await page.mouse.up();
  const near = async (what: string, x: number) => { const b = (await radio.boundingBox())!; expect(Math.abs(b.x - x), what).toBeLessThan(12); expect(Math.abs(b.y - from.y), what).toBeLessThan(12); };
  await near("where it was dropped", from.x + by.x); const after = await seen(); expect(after[2] / before[2]).toBeCloseTo(1, 3);
  await page.keyboard.press("Control+z"); await near("back again", from.x); expect((await seen())[2] / before[2]).toBeCloseTo(1, 3);
  await page.locator(".palette").getByText("Mast", { exact: true }).click(); await expect(page.locator('.bar[data-block="mast2"]')).toBeInViewport(); expect((await seen())[2] / before[2], "after adding a mast").toBeCloseTo(1, 3);
  await page.keyboard.press("Control+0"); await expect.poll(async () => (await seen())[0]).toBe(0); await expect(coax).toBeInViewport();
});

test("zoomed in, taking a part whose middle is out of sight doesn't move the view, also right after a key", async ({ page }) => {
  await open(page, "Dipole"); await settled(page);
  const seen = async () => (await page.locator("svg.diagram").getAttribute("viewBox"))!.split(" ").map(Number);
  for (const [id, share] of [["mast", 0.85], ["driven", 0.04]] as const) {
    await page.keyboard.press("Control+0"); await page.keyboard.press("Escape");
    const on = () => page.locator(`.bar[data-block="${id}"] .hit`).evaluate((x, k) => { const p = x as SVGPathElement, q = p.getPointAtLength(p.getTotalLength() * k).matrixTransform(p.getScreenCTM()!); return { x: q.x, y: q.y }; }, share);
    let at = await on(); const pane = (await page.locator("svg.diagram").boundingBox())!;
    await page.mouse.move(at.x, at.y); await page.keyboard.down("Control"); for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -100); await page.keyboard.up("Control");
    if (id === "mast") { await drag(page, { x: pane.x + 40, y: pane.y + 60 }, { x: pane.x + 40, y: pane.y + pane.height - 60 }); } // its top is near the lower edge then
    at = await on(); await page.mouse.move(at.x, at.y);
    const view = await seen(), middleOf = await middle(page.locator(`.bar[data-block="${id}"] .hit`));
    expect(middleOf.x < pane.x || middleOf.y > pane.y + pane.height || middleOf.x > pane.x + pane.width, `the middle of ${id} is out of sight`).toBe(true);
    await page.keyboard.press("Shift"); await page.mouse.down(); await expect(page.locator(`.bar[data-block="${id}"]`)).toHaveClass(/sel/); expect(await seen(), id).toEqual(view);
    await page.mouse.move(at.x, at.y + 30, { steps: 3 }); await page.mouse.up(); if (id === "driven") expect((await seen()).slice(0, 3), id).toEqual(view.slice(0, 3)); // the pane can get lower, if there is a problem to show
  }
});

test("the drawing arranges itself again when a connection is made or broken, and the antenna stays as it is", async ({ page }) => {
  await open(page, "Three-element Yagi");
  await settled(page);
  const rects = () => page.locator(".box:not(.chip) > rect").evaluateAll((all) => all.map((r) => ["x", "y"].map((k) => Math.round(+r.getAttribute(k)!)).join())), bars = () => page.locator(".bar .edge").evaluateAll((all) => all.map((r) => r.getAttribute("d")).join());
  const before = await rects(), antenna = await bars(), cable = page.locator(".wire.coax .hit");
  for (const [id, x, y] of [["coax", 90, 60], ["radio", -120, 20]] as const) {
    const b = (await block(page, id).locator("rect").boundingBox())!;
    await page.mouse.move(b.x + b.width - 30, b.y + b.height / 2); await page.mouse.down(); await page.mouse.move(b.x + b.width - 30 + x, b.y + b.height / 2 + y, { steps: 6 }); await page.mouse.up();
  }
  const moved = await rects();
  expect(moved).not.toEqual(before);
  await page.getByRole("button", { name: "Bands", exact: true }).click(); await page.getByRole("checkbox", { name: "17 m" }).check(); await page.keyboard.press("Escape");
  expect(await rects()).toEqual(moved); // nothing else moves them
  await cable.last().click({ force: true }); await page.keyboard.press("Delete");
  await expect(cable).toHaveCount(1);
  const tops = (await rects()).map((r) => r.split(",")[1]);
  expect(tops[0]).toBe(tops[1]); // the balun and the coax are level again
  const plug = (ref: string) => middle(page.locator(`[data-plug="${ref}"] rect`).last());
  await drag(page, await plug("coax.radio"), await plug("radio.antenna"));
  await expect(cable).toHaveCount(2);
  await expect.poll(rects).toEqual(before); expect(await bars()).toBe(antenna);
  await page.keyboard.press("Control+z"); await page.keyboard.press("Control+z");
  await expect.poll(rects).toEqual(moved); // each step takes back the line and the positions together
});

test("parts between the antenna and the radio show the SWR on both sides", async ({ page }) => {
  await open(page, "Doublet");
  await settled(page);
  const side = (id: string, which: string) => block(page, id).locator(`[data-side=${which}]`), read = async (id: string, which: string) => +/SWR ([\d.]+)$/.exec((await side(id, which).textContent())!)![1];
  for (const id of ["ladder", "balun", "coax"]) await expect(block(page, id).locator("[data-side]")).toHaveCount(2);
  expect(await read("ladder", "radio")).toBeCloseTo(await read("balun", "antenna"), 1); // both ends of a connection say the same
  expect(await read("balun", "radio")).toBeCloseTo(await read("coax", "antenna"), 1);
  expect(await read("ladder", "antenna")).toBeGreaterThan(await read("coax", "antenna"));
  expect(await side("ladder", "antenna").locator("title").textContent()).toContain("for the 400 Ω of this line"); expect(await side("balun", "radio").locator("title").textContent()).toContain("50 Ω of the line that is connected there");
  await expect(block(page, "balun")).toHaveAttribute("aria-label", /SWR [\d.]+ toward the antenna, SWR [\d.]+ toward the radio/);
  // The text beside a connector is clear of everything else in the block.
  const clash = await page.locator(".box:not(.chip)").evaluateAll((all) => all.flatMap((g) => {
    const [main, ...marks] = [...g.querySelectorAll(":scope > text")].map((t) => t.getBoundingClientRect());
    return marks.filter((m) => m.left < main.right && m.right > main.left && m.top < main.bottom - 2 && m.bottom > main.top + 2).map(() => (g as SVGElement).dataset.block);
  }));
  expect(clash).toEqual([]);
  await shot(page, "swr-sides");
});

test("an issue is reported in the browser, with what the app knows about itself", async ({ app, page }) => {
  await open(page, "Dipole");
  await app.evaluate(({ shell }) => { shell.openExternal = (async (url: string) => { process.env.APP_TEST_URL = url; }) as never; });
  const opened = () => app.evaluate(() => process.env.APP_TEST_URL ?? ""), form = page.locator("dialog", { hasText: "Report an issue" }), send = form.getByRole("button", { name: "Submit" });
  await pick(page, "Help", "Report an issue…");
  expect((await form.locator("option:not([disabled])").allTextContents()).slice(-2)).toEqual(["Feature Request", "Other"]);
  await expect(send).toBeDisabled();
  await form.getByLabel("Category").selectOption("Block drawing");
  await form.getByLabel("Observed behavior").fill("The coax is on the wrong side.");
  await expect(send).toBeDisabled();
  await form.getByLabel("Expected behavior").fill("It should be on the left.");
  await page.keyboard.press("Escape"); await expect(form).toBeHidden();
  await pick(page, "Help", "Report an issue…"); await expect(form.getByLabel("Observed behavior")).toHaveValue(/wrong side/);
  await expect(form.getByLabel("Expected behavior")).toHaveValue(/on the left/);
  await shot(page, "report");
  await send.click();
  await expect(form).toBeHidden();
  await expect.poll(opened).toContain("/issues/new");
  const url = new URL(await opened());
  expect(url.origin + url.pathname).toBe("https://github.com/posimagi/antenna-builder/issues/new"); expect(url.searchParams.get("title")).toBe("Block drawing: The coax is on the wrong side.");
  expect(url.searchParams.get("body")).toMatch(/It should be on the left\.[^]*Category: Block drawing\nVersion [\d.]+, NEC-5.*, Windows$/);
});

test("bands are ticked in a list, which has those of other countries with the global band plan", async ({ page }) => {
  await open(page, "Dipole");
  const button = page.getByRole("button", { name: "Bands", exact: true }), list = page.locator("#band-list"), listed = async () => (await list.locator("label").allTextContents()).map(s => s.split(" · ")[0]), box = (name: string) => list.getByRole("checkbox", { name: name + " · " });
  await button.click();
  await expect(list.getByRole("checkbox", { name: "20 m · 14 MHz", exact: true })).toBeChecked();
  expect(await listed()).toEqual(expect.arrayContaining(["2200 m", "20 m", "1.25 m", "1 mm"])); expect(await listed()).not.toContain("4 m");
  expect(await list.locator("label").evaluateAll((all) => all.filter((o) => +getComputedStyle(o).fontWeight >= 600).map((o) => o.textContent?.split(" · ")[0]))).toEqual(["160 m", "80 m", "40 m", "20 m", "15 m", "10 m", "2 m", "70 cm"]);
  await expect(box("20 m")).toBeChecked(); await expect(box("40 m")).not.toBeChecked();
  const under = await middle(button), shown = (await list.boundingBox())!;
  expect(shown.y).toBeGreaterThan(under.y); expect(shown.y).toBeLessThan(under.y + 40); expect(shown.x).toBeLessThan(under.x); expect(shown.x + shown.width).toBeGreaterThan(under.x);
  await box("20 m").click({ force: true }); await expect(box("20 m")).toBeChecked(); // one has to stay
  await shot(page, "bands");
  await page.keyboard.press("Escape"); await expect(list).toBeHidden();
  await pick(page, "Config", "Global");
  await button.click();
  expect(await listed()).toContain("4 m"); expect((await listed()).join()).not.toMatch(/region|countries/i);
  await box("4 m").check(); await box("2 m").check(); await box("2 m").uncheck(); // it stays open for more
  await box("4 m").uncheck(); await box("4 m").check();
  await page.keyboard.press("Escape");
  await expect(page.locator(".band.on")).toContainText("4 m");
  await settled(page);
  await pick(page, "Config", "US");
  await expect(page.locator(".band.on")).toContainText("4 m"); // one that is in use stays
  await button.click(); await expect(box("4 m")).toBeChecked(); await page.keyboard.press("Escape");
  // A contrast theme of Windows replaces all colors, and the band that is shown still looks different from the other one.
  const fill = (name: string) => page.locator(".band", { hasText: name }).evaluate((e) => getComputedStyle(e).backgroundColor);
  await page.emulateMedia({ forcedColors: "active" }); expect(await fill("4 m")).not.toBe(await fill("20 m")); await page.emulateMedia({ forcedColors: null });
  await page.locator(".band", { hasText: "20 m" }).getByRole("button").first().click();
  await pick(page, "Config", "Global");
  await page.locator('.bar[aria-label^="Dipole"] .grip').click();
  await expect(page.getByRole("group", { name: "Frequencies to trim for" }).getByRole("button")).toHaveCount(1); // no sub-bands
  expect((await page.evaluate(() => window.app.settings())).region).toBe("global");
});

test("the ground is a chip with its loss, chosen from a list that explains itself in tooltips", async ({ page }) => {
  await open(page, "Dipole");
  await settled(page);
  const chip = groundChip(page), list = page.locator("#ground-list");
  await expect(chip).toHaveText(/^Average soil \d+% lost ▾$/); await expect(chip).toHaveAttribute("title", /It absorbs \d+% of the radio's power at 14\.\d+ MHz/);
  await expect(chip).toHaveAccessibleName(/^Ground: Average soil \d+% lost$/);
  const lines = await chip.evaluate((b) => { // the name and the loss stand on one line of text
    const bottom = (n: Node) => { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect(); }, small = b.querySelector("small")!, base = (el: Element) => { const m = document.createElement("span"); m.style.cssText = "display:inline-block;width:0;height:0"; el.append(m); const y = m.getBoundingClientRect().bottom; m.remove(); return y; };
    return { apart: Math.abs(base(b) - base(small)), wide: bottom(b).width };
  });
  expect(lines.apart).toBeLessThan(0.6);
  await expect(page.locator("header")).not.toContainText("Pasture");
  await chip.click();
  await expect(list.locator("label", { hasText: "Average soil" })).toHaveAttribute("title", /Pasture/); await expect(list.getByRole("radio", { name: "Average soil" })).toBeChecked();
  await shot(page, "ground");
  await list.getByText("Free space").click();
  await expect(list).toBeHidden(); // done with one click
  await settled(page);
  await expect(chip).toHaveText("Free space ▾");
  // The same from the keyboard: the arrow keys choose, and Enter closes the list.
  await chip.focus(); await page.keyboard.press("ArrowDown");
  await expect(list.getByRole("radio", { name: "Free space" })).toBeFocused();
  await page.keyboard.press("ArrowUp"); await page.keyboard.press("ArrowUp"); await expect(list).toBeVisible(); await page.keyboard.press("Enter");
  await expect(list).toBeHidden(); await expect(chip).toContainText("Very poor soil");
});

test("unsaved work is never lost without a question, asked in the colors of the app", async ({ app, page, folder }) => {
  const file = join(folder, "kept.yaml"), ask = page.locator("dialog", { hasText: "Save your changes?" }), name = page.getByLabel("Project name");
  await app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = (async () => ({ canceled: false, filePath: f })) as never; process.env.APP_TEST_CLOSE = "1"; }, file);
  await open(page, "Dipole");
  await pick(page, "View", "Dark");
  await name.fill("Mine");
  await open(page, "Inverted V");
  await expect(ask).toContainText("“Mine” has changes");
  expect(await ask.evaluate((d) => getComputedStyle(d).backgroundColor)).toBe("rgb(29, 27, 36)");
  await shot(page, "leave");
  await page.keyboard.press("Escape");
  await expect(ask).toHaveCount(0); await expect(name).toHaveValue("Mine"); // staying changes nothing
  await page.keyboard.press("Escape");
  const close = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await close(); await expect(ask).toBeVisible(); await close(); await expect(ask).toHaveCount(1);
  await ask.getByRole("button", { name: "Cancel" }).click(); await expect(ask).toHaveCount(0);
  await open(page, "Inverted V");
  await ask.getByRole("button", { name: "Save", exact: true }).click();
  await expect(name).toHaveValue("40m inverted V");
  expect(await readFile(file, "utf8")).toContain("name: Mine");
  await name.fill("Gone");
  const closed = page.waitForEvent("close");
  await close(); await expect(ask).toContainText("“Gone”");
  await ask.getByRole("button", { name: "Don't save" }).click({ noWaitAfter: true }).catch(() => {}); // the window may be gone before the click is over
  await closed;
});
test.afterEach(async ({ app }) => { await app.evaluate(() => { delete process.env.APP_TEST_CLOSE; }).catch(() => {}); }); // so that a failed test can still close the app

const selector = (page: Page) => page.locator("button.engine"), menu = (page: Page) => page.locator("#engines");

test.describe("on the first launch", () => {
  test.use({ engine: null });

  test("an arrow points to the engine selector, and an engine is remembered once it is added", async ({ app, page, folder }) => {
    const box = page.locator(".add-engine");
    await expect(box).toContainText("Add an engine"); await expect(box).toContainText(/NEC-2 is in use\. NEC-5 x\d+ is on this computer\./);
    await expect(page.locator("dialog")).toHaveCount(0); // nothing is in the way
    await expect(selector(page)).toHaveClass(/ok/); await expect(selector(page)).toContainText("NEC-2");
    const look = await page.evaluate(() => {
      const arrow = document.querySelector(".add-engine svg")!, a = arrow.getBoundingClientRect(), b = document.querySelector("button.engine")!.getBoundingClientRect();
      return { moving: arrow.getAnimations().some((x) => x.playState === "running"), off: Math.abs(a.x + a.width / 2 - b.x - b.width / 2), below: a.y - b.bottom };
    });
    expect(look.moving).toBe(true); expect(look.off).toBeLessThan(2); expect(look.below).toBeGreaterThan(0); expect(look.below).toBeLessThan(25);
    await shot(page, "first-launch");

    await selector(page).click();
    await expect(box).toHaveCount(0); // the list is open, so the arrow has done its work
    await expect(menu(page)).toContainText(/NEC-5 x\d+ is on this computer/);
    await expect(menu(page).locator("li")).toHaveCount(1); await expect(menu(page).locator("li")).toContainText("Included"); await expect(menu(page).getByRole("button", { name: /^Remove/ })).toHaveCount(0);
    await shot(page, "engine-found");
    await app.evaluate(({ dialog }) => { dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: ["C:\\Windows\\System32\\where.exe"] })) as never; });
    await menu(page).getByRole("button", { name: "Add another engine" }).click();
    await expect(menu(page)).toContainText("where.exe wasn't added.");
    expect((await page.evaluate(() => window.app.settings())).engines).toMatchObject([{ name: "NEC-2" }, { name: "Sommerwire" }, { name: "Galerkin" }]);
    await page.keyboard.press("Escape");
    await expect(box).toBeVisible();

    await selector(page).click();
    await menu(page).getByRole("button", { name: "Add it" }).click();
    await expect(selector(page)).toHaveClass(/ok/); await expect(selector(page)).toContainText(/NEC-5 x\d+/); await expect(box).toHaveCount(0);
    await open(page, "Dipole");
    await settled(page);
    await selector(page).click();
    await expect(menu(page).locator("li")).toHaveCount(2); await expect(menu(page).locator("li").last()).toContainText("in use");
    await shot(page, "engine-list");

    await app.close();
    const again = await launch(folder), next = await again.firstWindow();
    await expect(selector(next)).toHaveClass(/ok/); await expect(selector(next)).toContainText(/NEC-5 x\d+/);
    await expect(next.locator(".add-engine")).toHaveCount(0);
    await open(next, "Dipole");
    await settled(next);
    await again.close();
  });

  test("NEC-2 comes with the app, and nothing is fetched", async ({ app, page, folder }) => {
    await app.evaluate(({ session }) => {
      const seen: string[] = []; (globalThis as never as { seen: string[] }).seen = seen;
      session.defaultSession.webRequest.onSendHeaders({ urls: ["https://*/*", "http://*/*"] }, (d) => { seen.push(d.url); });
    });
    await page.getByRole("button", { name: "Keep NEC-2" }).click();
    await expect(page.locator(".add-engine")).toHaveCount(0);
    await open(page, "Yagi");
    await settled(page);
    await expect(page.locator(".results .tiles")).toContainText("11.3");
    await shot(page, "nec2-yagi");
    await selector(page).click(); await expect(menu(page)).toContainText("in use"); await shot(page, "nec2-engine"); await page.keyboard.press("Escape");

    await open(page, "Vertical");
    await expect(page.locator(".checks")).toContainText("can't be calculated by NEC-2, because it can't handle wires in the soil");
    await expect(page.locator(".results")).toContainText("Radials can't be calculated by NEC-2, because it can't handle wires in the soil."); await expect(page.locator(".band.on small")).toHaveText("no result");
    await shot(page, "nec2-buried");
    await page.locator(".checks").getByRole("button", { name: /^Raise them by/ }).click();
    await settled(page);
    await expect(page.locator(".results .tiles")).toBeVisible();
    expect(await app.evaluate(() => (globalThis as never as { seen: string[] }).seen)).toEqual([]);

    // Early versions of the app fetched NEC-2, the first ones a build with a mistake in it. The one that comes with the app takes its place.
    await app.close();
    const old = join(folder, "data", "engines", "nec2c-wasm-0.1.4", "nec2c.wasm"), file = join(folder, "data", "settings.local.json");
    await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, "utf8")), engines: [{ path: old, name: "NEC-2", version: "(nec2c 1.3.2)" }], engine: old }));
    const again = await launch(folder), next = await again.firstWindow();
    await expect(selector(next)).toHaveClass(/ok/); await expect(selector(next)).toContainText("NEC-2 (nec2c 1.3.1)");
    await expect(next.locator(".add-engine")).toHaveCount(0); // it was chosen before
    await selector(next).click(); await expect(menu(next).locator("li")).toHaveCount(1); await expect(menu(next).locator("li")).toContainText("in use");
    await again.close();
  });
});

test.describe("with an engine that comes and goes", () => {
  test.use({ engine: async ({ folder }, use) => { const copy = join(folder, "NEC5CL_copy.exe"); await cp((await findNec5())!, copy); await use(copy); } });

  test("the selector turns red when the engine is lost, and it can be connected again", async ({ page, engine }) => {
    await open(page, "Dipole");
    await settled(page);
    await rm(engine!, { maxRetries: 10, retryDelay: 100 });
    await pickGround(page, "Salt water");
    await expect(selector(page)).toHaveClass(/bad/); await expect(selector(page)).toContainText("isn't connected");
    await expect(page.locator(".results")).toContainText("There is no program at its location"); await expect(page.locator(".band small")).toHaveCount(0);
    await page.locator(".results").getByRole("button", { name: "Show engines" }).click();
    await expect(menu(page).locator("li").last()).toContainText("not connected");
    await shot(page, "engine-lost");
    await menu(page).locator(".pick").last().click(); // still gone
    await expect(menu(page)).toContainText("There is no program at its location"); await expect(menu(page)).toBeVisible();
    await cp((await findNec5())!, engine!);
    await menu(page).locator(".pick").last().click();
    await expect(menu(page)).toBeHidden(); await expect(selector(page)).toHaveClass(/ok/);
    await settled(page);
    await selector(page).click();
    await menu(page).getByRole("button", { name: /^Remove/ }).click();
    await expect(selector(page)).toHaveClass(/ok/); await expect(selector(page)).toContainText("NEC-2"); // it takes over
    await settled(page);
    await expect(page.locator(".add-engine")).toHaveCount(0);
    expect((await page.evaluate(() => window.app.settings())).engines).toMatchObject([{ name: "NEC-2" }, { name: "Sommerwire" }, { name: "Galerkin" }]);
  });
});

test.describe("with an engine that is gone at the start", () => {
  test.use({ engine: "C:\\No such folder\\NEC5CL_x13.exe" });

  test("the selector is red and says which one, without an arrow", async ({ page }) => {
    await expect(selector(page)).toHaveClass(/bad/); await expect(selector(page)).toContainText("NEC-5 x13 isn't connected");
    await expect(page.locator(".add-engine")).toHaveCount(0);
    await open(page, "Dipole");
    await expect(page.locator(".results")).toContainText("NEC-5 x13 isn't connected, so nothing can be calculated. There is no program at its location.");
    await shot(page, "no-engine");
    await page.locator(".results").getByRole("button", { name: "Show engines" }).click();
    await menu(page).getByRole("button", { name: /^NEC-2/ }).click();
    await settled(page);
  });
});
