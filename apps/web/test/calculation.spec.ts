import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { Simulator } from "@app/analysis";
import { serializeProject } from "@app/core";
import { Nec2Engine } from "@app/engines";
import { STARTERS } from "@app/parts";
import { copies, dipole, menu, swr } from "./editor.ts";

test("desktop files, gain, radiated power and SWR across the band agree with the desktop solver", async ({ page }) => {
  test.setTimeout(90_000);
  await copies(page);
  await page.goto("./");
  const engine = new Nec2Engine({ path: join(import.meta.dirname, "../../../node_modules/nec2c-wasm/prebuilts/nec2c.wasm"), parallel: 2 });
  try {
    const sim = new Simulator(engine);
    for (const id of ["dipole", "yagi", "fan", "dish"]) {
      const project = STARTERS.find(s => s.id === id)!.project;
      const input = page.waitForEvent("filechooser");
      await menu(page, "File", "Open…");
      await (await input).setFiles({ name: id + ".yaml", mimeType: "text/yaml", buffer: Buffer.from(serializeProject(project)) });
      await expect(page.getByLabel("Project name")).toHaveValue(project.name);
      const band = project.bands[0];
      const answer = await sim.answer({ project, band, quality: "fine" }, new AbortController().signal);
      expect(await swr(page), id).toBeCloseTo(answer!.focus!.swr, 1);
      const gain = page.locator(".tile").filter({ has: page.getByText("Gain", { exact: true }) }).locator("b");
      expect(parseFloat((await gain.innerText()).replace("−", "-")), id).toBeCloseTo(answer!.focus!.figures.gain, 1);
      const radiated = page.locator(".tile").filter({ hasText: "Radiated" }).locator("b");
      await expect(radiated).toHaveText(Math.round(100 * answer!.focus!.figures.radiated) + "%");
      await page.getByRole("button", { name: "SWR table" }).click();
      const rows = page.getByRole("table", { name: "SWR across the band" }).locator("tbody tr");
      await expect(rows).toHaveCount(answer!.points.length);
      const values = await rows.locator("td:nth-child(2)").allTextContents();
      expect(values, id).toEqual(answer!.points.map(p => p.swr >= 100 ? "over 100" : p.swr.toFixed(p.swr < 10 ? 2 : 0)));
      await page.getByRole("button", { name: "SWR chart" }).click();
    }
  } finally { await engine.dispose(); }
});

test("buried radials have a warning, and lifting them lets NEC-2 solve the model", async ({ page }) => {
  await page.goto("./");
  await page.locator(".new").getByRole("checkbox", { name: "40 m · 7 MHz", exact: true }).check();
  await page.locator(".new").getByText("Vertical with radials", { exact: true }).click();
  await page.getByText("From design", { exact: true }).click();
  await expect(page.locator(".results")).toContainText("can't handle wires in the soil");
  await page.locator(".checks").getByRole("button", { name: /^Raise them by/ }).click();
  expect(await swr(page)).toBeGreaterThanOrEqual(1);
});

test("failed worker loads stop retrying and the editor can restart calculations in place", async ({ page }) => {
  let attempts = 0;
  await page.route("**/assets/solver-*.js", route => { attempts++; return route.abort(); });
  await page.goto("./");
  await dipole(page);
  const restart = page.getByRole("button", { name: "Restart calculations" });
  await expect(restart).toBeVisible();
  await page.locator('.bar[data-block="driven"]').first().press("Enter");
  await expect(page.locator(".inspector")).toContainText("Calculations aren't running.");
  expect(attempts).toBe(2);
  await page.getByLabel("Project name").fill("Still here");
  await page.unroute("**/assets/solver-*.js");
  await restart.click();
  expect(await swr(page)).toBeCloseTo(1.42, 1);
  await expect(page.getByLabel("Project name")).toHaveValue("Still here");
  await expect(page.locator(".unsaved")).toBeVisible();
});
