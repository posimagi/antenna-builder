import { expect, it } from "vitest";
import { useApp } from "../../desktop/src/renderer/store.ts";
import { restore } from "./settings.ts";

it("only restores valid browser preferences from storage", () => {
  const initial = useApp.getState().settings;
  expect(restore(initial, "{")).toEqual(restore(initial, null));
  expect(restore(initial, JSON.stringify({
    panes: { left: -1, right: 120, view: 0.4, unseen: 0.7 }, units: "feet", region: "global", started: true,
    engine: "unknown", engines: [{}], theme: "blue", autoUpdate: true, zoom: 12, folder: "folder", keepLocal: true,
  }))).toEqual({ ...initial, units: "feet", region: "global", started: true, engine: "nec2", autoUpdate: false, keepLocal: false, panes: { view: 0.4 } });
});
