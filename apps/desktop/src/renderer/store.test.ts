import { beforeEach, describe, expect, it } from "vitest";
import { updateBlock } from "@app/core";
import { STARTERS } from "@app/parts";
import { beginGesture, edit, endGesture, isUnsaved, load, redo, setBand, undo, useApp } from "./store.ts";

const s = () => useApp.getState();
const height = () => s().project.blocks.find((b) => b.id === "mast")!.height;
const raise = (h: number) => edit((p) => updateBlock(p, "mast", { height: `${h} m` }));

describe("editing", () => {
  beforeEach(() => load(structuredClone(STARTERS[0].project), null));

  it("undoes and redoes", () => {
    const before = height();
    raise(11); raise(12);
    undo(); expect(height()).toBe("11 m");
    undo(); expect(height()).toBe(before);
    undo(); expect(height()).toBe(before);
    redo(); redo(); expect(height()).toBe("12 m");
    redo(); expect(height()).toBe("12 m");
  });
  it("makes a drag one step, and forgets redo after a new change", () => {
    const before = height();
    beginGesture(true); for (let h = 11; h < 15; h++) raise(h); endGesture();
    expect(s().past).toHaveLength(1); expect(s().dragging).toBe(false);
    undo(); expect(height()).toBe(before);
    raise(9); expect(s().future).toHaveLength(0);
  });
  it("puts everything back when a gesture is abandoned", () => {
    const before = height();
    beginGesture(false); raise(20); endGesture(false);
    expect(height()).toBe(before); expect(s().past).toHaveLength(0);
  });
  it("undoes a gesture that is still going on", () => { const before = height(); beginGesture(false); raise(20); undo(); expect(height()).toBe(before); });
  it("knows when there is something to save", () => { expect(isUnsaved(s())).toBe(false); raise(11); expect(isUnsaved(s())).toBe(true); undo(); expect(isUnsaved(s())).toBe(false); });
  it("moves to a band that still exists", () => {
    load(structuredClone(STARTERS.find((x) => x.id === "efhw")!.project), null);
    setBand("10m"); edit((p) => ({ ...p, bands: ["40m", "20m"] }));
    expect(s().band).toBe("40m");
  });
});
