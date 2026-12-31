import { expect, test, type Page } from "@playwright/test";
import { dipole, swr } from "./editor.ts";

const engine = (page: Page) => page.locator("header .engine");
async function pick(page: Page, name: string) {
  await engine(page).click();
  await page.locator("#engines .pick").filter({ hasText: name }).click();
  await expect(engine(page)).toContainText(name);
}

test("the three built-in engines explain their uses without switching engines", async ({ page }) => {
  await page.goto("./");
  // The button shrinks when "Connecting to NEC-2…" changes to "NEC-2".
  await page.getByRole("button", { name: "NEC-2", exact: true }).click();
  const menu = page.getByRole("group", { name: "Engines" });
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(page.locator(".new")).toBeVisible();
  await engine(page).click();
  await expect(menu.getByRole("heading", { name: "Engines" })).toBeVisible();
  await expect(menu.locator(".pick b")).toHaveText(["NEC-2", "Sommerwire beta", "Galerkin beta", "NEC-5", "NEC-4.2"]);
  const tip = menu.getByRole("tooltip");
  const about = (name: string) => menu.getByRole("button", { name: "About " + name });
  await about("NEC-2").hover();
  await expect(tip).toContainText("Fastest");
  await menu.locator(".pick").first().hover();
  await expect(tip).toHaveCount(0);
  await menu.locator(".pick").nth(1).focus();
  await page.keyboard.press("Tab");
  await expect(tip).toContainText("no elements are near the ground");
  await page.keyboard.press("Escape");
  await expect(tip).toHaveCount(0);
  await about("Galerkin").click();
  await expect(tip).toContainText("near, on, or below ground");
  await expect(engine(page)).toContainText("NEC-2");
});

test("the download link precedes the engine picker, and engine choices persist", async ({ page }) => {
  await page.goto("./");
  await dipole(page);
  expect(await swr(page)).toBeCloseTo(1.42, 1);
  const download = await page.getByRole("link", { name: "Download desktop app" }).boundingBox();
  const picker = await engine(page).boundingBox();
  expect(download!.x + download!.width).toBeLessThan(picker!.x);
  expect(Math.abs(download!.y - picker!.y)).toBeLessThan(8);
  await pick(page, "Galerkin");
  expect(await swr(page)).toBeCloseTo(1.42, 1);
  await pick(page, "Sommerwire");
  expect(await swr(page)).toBeCloseTo(1.42, 1);
  await page.reload();
  await expect(engine(page)).toContainText("Sommerwire");
  await page.setViewportSize({ width: 320, height: 568 });
  const group = page.locator("header .engine-controls");
  await expect(group).toBeInViewport();
  await expect(group.getByRole("button", { name: "Theme" })).toBeInViewport();
  expect(await group.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await pick(page, "NEC-2");
});

test("a report is tied to one copy of the input and never changes the selected local engine on failure", async ({ page }) => {
  await page.addInitScript(() => {
    let copied = "";
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async (value: string) => { copied = value; },
      readText: async () => copied,
    } });
  });
  await page.goto("./");
  await dipole(page);
  await swr(page);
  const markers = new Set<string>();
  for (const kind of ["NEC-5", "NEC-4.2", "NEC-5"]) {
    await engine(page).click();
    const options = page.locator("#engines .pick");
    await expect(options).toHaveCount(5);
    await expect(options.locator(".path")).toHaveText(["Included", "Included", "Included", "External", "External"]);
    const row = options.filter({ hasText: kind });
    await expect(row.locator("b + svg")).toBeVisible();
    await expect(page.locator("#engines")).not.toContainText("Have NEC-5");
    await row.click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Copy input", { exact: true }).click();
    const deck = await page.evaluate(() => navigator.clipboard.readText());
    expect(deck).toMatch(/^CE AB-[0-9A-F]{32}/);
    expect(deck).toContain(kind === "NEC-5" ? "GN 0 " : "GN 3 ");
    expect(deck.trimEnd()).toMatch(/EN$/);
    markers.add(deck.split("\n")[0]);
    await dialog.getByText("Paste report", { exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText("Expected a complete");
    await page.keyboard.press("Escape");
  }
  expect(markers.size).toBe(3);
  await expect(engine(page)).toContainText("NEC-2");
  expect(await swr(page)).toBeCloseTo(1.42, 1);
});

// Synthetic tables with a matched load. The row counts come from the requested mesh and pattern.
function sampleReport(deck: string) {
  const rows = ["NUMERICAL ELECTROMAGNETICS CODE (NEC-4.2)", deck.split("\n")[0]];
  let segments = 0;
  for (const line of deck.trim().split("\n")) {
    const v = line.split(/\s+/);
    if (v[0] === "GW") segments += Number(v[2]);
    if (v[0] === "FR") rows.push("FREQUENCY = " + v[5] + " MHZ");
    if (v[0] === "RP" || v[0] === "XQ")
      rows.push("ANTENNA INPUT PARAMETERS", "1 1 1.00 0.00 0.02 0.00 50.00 0.00 0.02 0.00 0.01");
    if (v[0] !== "RP") continue;
    rows.push("CURRENTS AND LOCATION");
    for (let j = 0; j < segments; j++) rows.push("1.0 2.0 3.0 4.0 0.001 0.00 0.1 0.00");
    rows.push("RADIATION PATTERNS");
    for (let j = 0; j < Number(v[2]) * Number(v[3]); j++) rows.push("0.0 0.0 0.0 0.0 0.0 0.5 0.0 0.0 0.0");
  }
  return rows.join("\r\n");
}

async function pasteWhileConnecting(page: Page) {
  await engine(page).click();
  await page.getByRole("button", { name: "NEC-4.2 External, copy and paste" }).click();
  const dialog = page.getByRole("dialog");
  const text = sampleReport(await dialog.getByLabel("Engine input").inputValue());
  await page.evaluate(value => Object.defineProperty(navigator, "clipboard", { value: { readText: async () => value } }), text);
  await dialog.getByText("Paste report", { exact: true }).click();
  await expect(engine(page)).toContainText("NEC-4.2 pasted");
  expect(await swr(page)).toBeCloseTo(1, 2);
}

for (const state of ["stopped", "late", "failed"] as const) {
  test(`a pasted report survives a ${state} solver until the next edit`, async ({ page }) => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let requests = 0;
    const solver = "**/assets/solver-*.js";
    if (state === "failed") await page.addInitScript(() => {
      let failures = 0;
      window.Worker = class extends Worker {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);
          if (String(url).includes("/solver-")) this.addEventListener("error", () => {
            document.body.dataset.failures = String(++failures);
          });
        }
      };
    });
    await page.route(solver, async route => {
      requests++;
      if (state !== "stopped") await gate;
      if (state === "late") await route.continue();
      else await route.abort();
    });
    await page.goto("./");
    await dipole(page);
    await expect.poll(() => requests).toBeGreaterThan(0);
    if (state === "stopped") await expect(page.getByRole("button", { name: "Restart calculations" })).toBeVisible();
    await pasteWhileConnecting(page);
    if (state === "late") {
      await page.evaluate(() => {
        window.addEventListener("message", e => {
          if (e.data === "solver-port") document.body.dataset.connected = "yes";
        });
      });
    }
    release();
    if (state === "late") await expect(page.locator("body")).toHaveAttribute("data-connected", "yes");
    if (state === "failed") await expect(page.locator("body")).toHaveAttribute("data-failures", "2");
    await page.unrouteAll({ behavior: "wait" });
    await expect(engine(page)).toContainText("NEC-4.2 pasted");
    expect(await swr(page)).toBeCloseTo(1, 2);
    await page.getByLabel("Project name").fill("Reconnected");
    await expect(engine(page)).toContainText("NEC-2", { timeout: 4000 });
    expect(await swr(page)).toBeCloseTo(1.42, 1);
  });
}

test("a matching pasted result is shown until the next edit even without clipboard permission", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  await page.goto("./");
  await dipole(page);
  await swr(page);
  await engine(page).click();
  await page.getByRole("button", { name: "NEC-4.2 External, copy and paste" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Copy input", { exact: true }).click();
  const input = dialog.getByLabel("Engine input");
  await expect(input).toBeFocused();
  const text = sampleReport(await input.inputValue());
  await dialog.getByText("Paste report", { exact: true }).click();
  const report = dialog.getByLabel("Engine report");
  await expect(report).toBeFocused();
  // Use the browser's text input path for a large, multiline paste.
  await page.keyboard.insertText(text.replace(/AB-[A-F0-9]+/, "other"));
  await dialog.getByText("Show results").click();
  await expect(dialog.getByRole("alert")).toContainText("different run");
  await report.selectText();
  await page.keyboard.insertText(text);
  await dialog.getByText("Show results").click();
  await expect(engine(page)).toContainText("NEC-4.2 pasted");
  expect(await swr(page)).toBeCloseTo(1, 2);
  const name = page.getByLabel("Project name");
  await name.fill("New name");
  await name.press("Enter");
  await expect(engine(page)).toContainText("NEC-2");
  expect(await swr(page)).toBeCloseTo(1.42, 1);
});
