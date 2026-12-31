import { expect, test } from "@playwright/test";
import { menu } from "./editor.ts";

test("the site links to desktop releases and never checks for updates", async ({ page }) => {
  const checks: string[] = [];
  page.on("request", request => { if (request.url().includes("version.json")) checks.push(request.url()); });
  await page.goto("./");
  const download = page.getByRole("link", { name: "Download desktop app" });
  await expect(download).toHaveAttribute("href", "https://github.com/posimagi/antenna-builder/releases");
  await expect(download).toHaveAttribute("target", "_blank");
  await page.evaluate(() => {
    window.dispatchEvent(new Event("online"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.getByRole("menuitem", { name: "Help", exact: true }).click();
  await expect(page.getByRole("menu").getByText(/check for updates/i)).toHaveCount(0);
  await page.getByRole("menu").getByText("About", { exact: true }).click();
  await expect(page.getByRole("dialog")).not.toContainText(/check for updates/i);
  expect(checks).toEqual([]);
});

test("the running build, source, and license list work at a nested URL", async ({ page }) => {
  await page.goto("./");
  const { id, commit } = await (await page.request.get("./version.json")).json();
  await expect(page.locator('meta[name="antenna-builder"]')).toHaveAttribute("content", id);
  await menu(page, "Help", "About");
  expect(await page.getByText("Source code", { exact: true }).getAttribute("href")).toContain("/tree/" + commit);
  await page.getByText("Read their licenses").click();
  await expect(page.locator(".legal")).toContainText("nec2c-wasm");
  for (const name of ["react", "galerkin", "sommerwire", "complex-bessel", "rayon"]) await expect(page.locator(".legal")).toContainText(name);
});
