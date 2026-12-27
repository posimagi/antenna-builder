import { beforeEach, describe, expect, it } from "vitest";
import { updateBlock } from "@app/core";
import { STARTERS } from "@app/parts";
import { beginGesture, edit, endGesture, isUnsaved, load, mostZoom, redo, setBand, undo, useApp, zoomDrawing } from "./store.ts";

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
  it("lets lines follow a feedpoint, also while a place is being typed that starts like another one", () => {
    const lines = () => s().project.wires.map((w) => w.join(" ")).sort(), feed = (at: string) => edit((p) => updateBlock(p, "driven", { feed: at })), before = lines();
    beginGesture(false); feed("0"); expect(lines()).not.toEqual(before); expect(lines().join()).toContain("driven.end1"); feed("0.3 m"); expect(lines()).toEqual(before); endGesture();
    expect(s().past).toHaveLength(1);
    feed("end2"); expect(lines().join()).toContain("driven.end2"); expect(lines().join()).not.toContain("arm"); undo(); expect(lines()).toEqual(before);
    beginGesture(false); feed("0"); endGesture(false); expect(lines()).toEqual(before);
  });
  it("zooms a drawing with many parts side by side until its names are readable", () => {
    const furthest = (share: number) => { useApp.setState({ most: mostZoom(share) }); for (let i = 0; i < 40; i++) zoomDrawing(1.3); const z = s().view.zoom; zoomDrawing(0); return z; };
    expect(furthest(1)).toBe(5); expect(furthest(0.6)).toBe(5); expect(furthest(0.02)).toBe(100); expect(s().view.zoom).toBe(1);
    useApp.setState({ middle: 0.1 }); zoomDrawing(1.3); expect(s().view.y).toBe(0.1); // into what is drawn, not into the empty room below it
    useApp.setState({ view: { ...s().view, y: 0.3 } }); zoomDrawing(1.3); expect(s().view.y).toBe(0.3); zoomDrawing(0); useApp.setState({ middle: 0.5 });
  });
  it("moves to a band that still exists", () => {
    load(structuredClone(STARTERS.find((x) => x.id === "efhw")!.project), null);
    setBand("10m"); edit((p) => ({ ...p, bands: ["40m", "20m"] }));
    expect(s().band).toBe("40m");
  });
});
