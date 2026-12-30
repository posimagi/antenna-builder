import { expect, it } from "vitest";
import { useApp } from "../../desktop/src/renderer/store.ts";
import { restore } from "./settings.ts";

it("restores built-in engines and ignores desktop programs, stale update settings, and pasted results", () => {
  const initial = useApp.getState().settings;
  for (const engine of ["sommerwire", "galerkin", "nec2", "manual", "NEC5CL.exe"]) {
    const saved = restore(initial, JSON.stringify({ engine, autoUpdate: true }));
    expect(saved.engine).toBe(["sommerwire", "galerkin"].includes(engine) ? engine : "nec2");
    expect(saved.autoUpdate).toBe(false);
    expect(saved.engines.map(e => e.path)).toEqual(["nec2", "sommerwire", "galerkin"]);
  }
});

it("only restores valid browser preferences from storage", () => {
  const initial = useApp.getState().settings;
  expect(restore(initial, "{")).toEqual(restore(initial, null));
  expect(restore(initial, JSON.stringify({
    panes: { left: -1, right: 120, view: 0.4, unseen: 0.7 }, units: "feet", region: "global", started: true,
    engine: "unknown", engines: [{}], theme: "blue", autoUpdate: true, zoom: 12, folder: "folder", keepLocal: true,
  }))).toEqual({ ...restore(initial, null), units: "feet", region: "global", started: true, engine: "nec2", autoUpdate: false, keepLocal: false, panes: { view: 0.4 } });
});
