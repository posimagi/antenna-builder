import { test, expect, type Page } from "@playwright/test";
import { dipole, menu, swr } from "./editor.ts";

const pane = (page: Page, name: string) => page.getByRole("navigation", { name: "Workspace" }).getByRole("button", { name, exact: true });
const fits = async (page: Page) => {
  await expect.poll(() => page.evaluate(() => {
    const root = document.documentElement;
    return [root.scrollWidth - innerWidth, root.scrollHeight - innerHeight];
  })).toEqual([0, 0]);
};

test("a phone can edit, see results and switch views without losing the project", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("./");
  await expect(pane(page, "New")).toBeVisible();
  const bands = page.locator(".pick-bands");
  await expect(bands.locator("label").first()).toHaveText("2200 m · 136 kHz");
  await expect(bands.getByText("17 m · 18.1 MHz", { exact: true })).toHaveCount(1);
  await expect(bands.getByText("5 cm · 5.7 GHz", { exact: true })).toHaveCount(1);
  await expect(bands.getByText("2.5 mm · 122 GHz", { exact: true })).toHaveCount(1);
  await expect(bands.locator("label").last()).toHaveText("1 mm · 241 GHz");
  await expect(bands.locator("label").filter({ hasNotText: " · " })).toHaveCount(0);
  await fits(page);
  await dipole(page);
  await expect(pane(page, "Blocks")).toHaveAttribute("aria-pressed", "true");
  const part = page.locator('.bar[data-block="driven"]').first();
  await part.press("Enter");
  await page.getByText("Edit selection").click();
  const length = page.locator(".inspector").getByLabel("Length", { exact: true });
  await length.fill("9.4 m");
  await length.press("Enter");
  await fits(page);
  await pane(page, "Results").click();
  await expect.poll(() => swr(page)).toBeCloseTo(5, 1);
  await page.getByRole("tab", { name: "Power", exact: true }).click();
  await expect(page.locator(".losses")).toBeVisible();
  await expect.poll(() => page.locator(".body.power").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await fits(page);
  await pane(page, "3D View").click();
  await page.getByRole("tab", { name: "Dimensions" }).click();
  await expect(page.locator(".coords")).toBeVisible();
  await fits(page);
  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(length).toBeVisible();
  await expect(length).toHaveValue(/9\.4/);
  await fits(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator(".pane-nav")).toHaveCount(0);
  await expect(page.locator(".coords")).toBeVisible();
  await expect(page.locator(".losses")).toBeVisible();
  await expect(part).toBeVisible();
  await fits(page);
  await page.setViewportSize({ width: 844, height: 390 });
  await fits(page);
  await page.getByRole("menuitem", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Help", exact: true }).click();
  await expect(page.getByRole("menu", { name: "Help" })).toBeVisible();
  await page.getByRole("menuitem", { name: "Help", exact: true }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await menu(page, "Help", "Keyboard shortcuts");
  await expect(page.getByRole("dialog")).toBeInViewport();
  expect(errors).toEqual([]);
});

test("View offers only Reset interface and leaves browser zoom shortcuts available", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("menuitem", { name: "View", exact: true }).click();
  const view = page.getByRole("menu", { name: "View" });
  await expect(view.getByRole("menuitem")).toHaveText(["Reset interface…"]);
  await view.getByRole("menuitem").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await dipole(page);
  const drawing = page.locator("svg.diagram");
  await expect(drawing).toBeVisible();
  const prevented = await drawing.evaluate(el => [
    ...["+", "-", "0"].map(key => !el.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey: true, bubbles: true, cancelable: true }))),
    !el.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true })),
  ]);
  expect(prevented).toEqual([false, false, false, false]);
  await expect(drawing).not.toHaveClass(/zoomed/);
  const controls = page.getByRole("group", { name: "Zoom of the drawing" });
  await controls.getByRole("button", { name: "Zoom in" }).click();
  await expect(drawing).toHaveClass(/zoomed/);
  await controls.getByRole("button", { name: "Fit" }).click();
  await expect(drawing).not.toHaveClass(/zoomed/);
});

test("the issue form sends both fields to a GitHub draft", async ({ page }) => {
  await page.addInitScript(() => {
    window.open = url => {
      document.body.dataset.issue = String(url);
      return window;
    };
  });
  await page.goto("./");
  await menu(page, "Help", "Report an issue…");
  const dialog = page.getByRole("dialog", { name: "Report an issue" });
  await expect(dialog.locator("label")).toHaveText([/Category/, "Observed behavior", "Expected behavior"]);
  await expect(dialog.locator("form p")).toHaveCount(0);
  await expect(dialog.locator(".actions button")).toHaveText(["Submit", "Cancel"]);
  const submit = dialog.getByRole("button", { name: "Submit" });
  await dialog.getByLabel("Category").selectOption("Feature Request");
  await dialog.getByLabel("Observed behavior").fill("The chart is fixed.");
  await expect(submit).toBeDisabled();
  await dialog.getByLabel("Expected behavior").fill("Let me resize it.");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await menu(page, "Help", "Report an issue…");
  await submit.click();
  await expect(dialog).toBeHidden();
  const issue = new URL((await page.locator("body").getAttribute("data-issue"))!);
  expect(issue.pathname).toBe("/posimagi/antenna-builder/issues/new");
  expect(issue.searchParams.get("title")).toBe("Feature Request: The chart is fixed.");
  expect(issue.searchParams.get("body")).toContain("### Observed behavior\n\nThe chart is fixed.\n\n### Expected behavior\n\nLet me resize it.");
});

test.describe("touch", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test("tap for engine guidance, result explanations, and chart readings", async ({ page }) => {
    await page.goto("./");
    await page.getByRole("button", { name: "Theme", exact: true }).tap();
    await expect(page.getByRole("menu", { name: "Theme" })).toBeInViewport();
    await page.getByRole("menuitemradio", { name: "Dark" }).tap();
    await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
    await page.getByRole("button", { name: "NEC-2", exact: true }).tap();
    await page.getByRole("button", { name: "About Galerkin" }).tap();
    await expect(page.getByRole("tooltip")).toContainText("below ground");
    await expect(page.locator("header .engine")).toContainText("NEC-2");
    await page.locator(".title").tap();
    await page.locator(".new").getByText("20 m · 14 MHz", { exact: true }).tap();
    await page.locator(".new").getByText("Dipole", { exact: true }).tap();
    await page.getByText("From design", { exact: true }).tap();
    await pane(page, "Results").tap();
    await swr(page);
    await page.locator(".tile").first().tap();
    await expect(page.locator(".tip-box")).toContainText("At the radio");
    await expect(page.locator(".tip-box")).toBeInViewport();
    await page.locator(".chart svg").tap({ position: { x: 90, y: 75 } });
    await expect(page.locator(".tip-box")).toBeHidden();
    await expect(page.locator(".chart .tip")).toContainText("Ω");
    await page.getByRole("tab", { name: "Pattern" }).tap();
    await page.locator(".polar svg").first().tap({ position: { x: 75, y: 45 } });
    await expect(page.locator(".polar .readout").first()).toContainText("°");
    await fits(page);
  });

  test("parts, bands, ground and the File menu work with taps", async ({ page }) => {
    await page.goto("./");
    await page.getByRole("button", { name: "Blank slate" }).tap();
    await pane(page, "Parts").tap();
    await page.locator(".palette").getByRole("button", { name: "Mast" }).tap();
    await expect(pane(page, "Blocks")).toHaveAttribute("aria-pressed", "true");
    await pane(page, "Settings").tap();
    await expect(page.locator(".inspector .name")).toBeVisible();
    const field = page.locator(".inspector .field label[title]").first();
    await field.tap();
    await expect(page.locator(".tip-box")).toBeVisible();
    await page.locator(".inspector .field input").first().tap();
    await expect(page.locator(".tip-box")).toBeHidden();
    await expect(page.locator(".inspector .field input").first()).toBeFocused();
    await page.getByRole("button", { name: "Bands", exact: true }).tap();
    const bands = page.locator("#band-list");
    await expect(bands.getByText("2200 m · 136 kHz", { exact: true })).toHaveCount(1);
    await bands.getByText("40 m · 7 MHz", { exact: true }).tap();
    await expect(page.locator(".band.on button").first()).toHaveText("40 m");
    await page.locator(".title").tap();
    await page.getByRole("button", { name: /Ground:/ }).tap();
    await expect(page.locator("#ground-list")).toBeInViewport();
    await page.locator(".title").tap();
    await page.getByRole("menuitem", { name: "File", exact: true }).tap();
    await expect(page.getByRole("menu").getByText("Save", { exact: true })).toBeInViewport();
    await page.getByRole("menuitem", { name: "Help", exact: true }).tap();
    await expect(page.getByRole("menu").getByText("Keyboard shortcuts")).toBeInViewport();
    await fits(page);
  });
});
