import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "./launch.ts";

// Measures the targets in docs/PLAN.md section 6.1 on this computer, and writes them to test-results/speed.json.
// The limits asserted here are loose, so that a busy computer doesn't fail the test. The numbers are what matters.

const calm = async (page: Page) => { await expect(page.locator(".results .tiles")).toBeVisible(); await expect(page.locator(".results")).toHaveAttribute("aria-busy", "false"); };
const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];

/** Milliseconds from a key press to the first fresh result, and to the finished sweep. */
const timed = (page: Page, key: string) => page.evaluate((k) => new Promise<{ first: number; all: number }>((resolve) => {
  const results = document.querySelector(".results")!, el = document.activeElement!, t0 = performance.now();
  let first = 0, stale = false;
  const look = () => {
    if (results.classList.contains("stale")) stale = true;
    else if (stale && !first) first = performance.now() - t0;
    if (first && results.getAttribute("aria-busy") === "false") { o.disconnect(); resolve({ first, all: performance.now() - t0 }); }
  };
  const o = new MutationObserver(look);
  o.observe(results, { attributes: true });
  el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
}), key);

test("speed", async ({ page }) => {
  test.setTimeout(90_000);
  const out: Record<string, unknown> = {};
  await page.getByRole("checkbox", { name: "20 m", exact: true }).check(); await page.getByText("Three-element Yagi", { exact: true }).click(); await page.getByRole("button", { name: "From design" }).click();
  await calm(page);

  const director = page.locator('.bar[aria-label^="Director"]');
  await director.focus();
  const moves: { first: number; all: number }[] = [];
  for (let i = 0; i < 8; i++) { moves.push(await timed(page, "ArrowLeft")); // a new place every time, or the answer would come from memory
    await calm(page); }
  out.geometryChange = { firstResultMs: Math.round(median(moves.map((m) => m.first))), wholeBandMs: Math.round(median(moves.map((m) => m.all))) };

  await page.locator('.box[aria-label^="Coax"]').click();
  await page.locator(".inspector").getByLabel("Length").focus();
  const feeds: { first: number; all: number }[] = [];
  for (let i = 0; i < 8; i++) { feeds.push(await timed(page, "ArrowUp")); await calm(page); }
  out.feedChange = { firstResultMs: +median(feeds.map((m) => m.first)).toFixed(1), wholeBandMs: +median(feeds.map((m) => m.all)).toFixed(1) };

  const b = (await director.locator(".grip").boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  // Moves come from inside the page, one per frame, so that Playwright's own delays aren't measured.
  out.drag = await page.evaluate(async ([x0, y0]) => {
    const svg = document.querySelector(".diagram")!, gaps: number[] = [], work: number[] = [];
    let last = 0, answers = 0;
    const places = new Set<string>(), bar = document.querySelector('.bar[aria-label^="Director"]')!;
    const tiles = document.querySelector(".tiles")!, o = new MutationObserver(() => answers++);
    o.observe(tiles, { subtree: true, characterData: true, childList: true });
    for (let i = 0; i < 720; i++) {
      const now = await new Promise<number>(requestAnimationFrame), t = performance.now();
      if (last) gaps.push(now - last);
      last = now;
      svg.dispatchEvent(new PointerEvent("pointermove", { clientX: x0 - 60 + 50 * Math.sin(i / 47), clientY: y0, bubbles: true, pointerId: 1 }));
      work.push(performance.now() - t);
      places.add(bar.getAttribute("aria-label")!);
    }
    o.disconnect();
    const s = gaps.sort((a, b) => a - b), w = work.sort((a, b) => a - b);
    return { medianFrameMs: +s[Math.floor(s.length / 2)].toFixed(1), slowFrameMs95: +s[Math.floor(s.length * 0.95)].toFixed(1), medianUpdateMs: +w[Math.floor(w.length / 2)].toFixed(1), places: places.size, resultUpdates: answers, seconds: +(gaps.reduce((a, b) => a + b, 0) / 1000).toFixed(1) };
  }, [x, y] as const);
  await page.mouse.up();
  await mkdir(join(import.meta.dirname, "../../../test-results"), { recursive: true });
  await writeFile(join(import.meta.dirname, "../../../test-results/speed.json"), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  expect((out.drag as { medianFrameMs: number }).medianFrameMs).toBeLessThan(40);
});
