import { describe, expect, it } from "vitest";
import { compile, emptyProject, format, type Project, removeBlock, terminalsOf, updateBlock } from "@app/core";
import { addPart, designMHz, groundOf, PARTS, STARTERS } from "@app/parts";
import { along, layout, project as nearest, type Scene } from "./layout.ts";

const scene = (p: Project, room = { w: 660, h: 660 }): Scene => layout(p, compile(p, { ground: groundOf(p), designMHz: designMHz(p) }), { show: (v) => format(v, "length"), room });
const everything = () => PARTS.reduce((p, part) => addPart(p, part.id).project, emptyProject());

function sound(p: Project, s: Scene) {
  const drawn = new Set([...s.bars, ...s.boxes, ...s.fans].map((x) => x.block));
  for (const b of p.blocks) expect(drawn, `${b.id} is drawn`).toContain(b.id);
  const spots = [...s.bars.flatMap((b) => [...b.pts, b.label]), ...s.pins, ...s.boxes.flatMap((b) => [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y + b.h }])];
  for (const q of spots) {
    expect(Number.isFinite(q.x) && Number.isFinite(q.y)).toBe(true);
    expect(q.x).toBeGreaterThanOrEqual(-1); expect(q.x).toBeLessThanOrEqual(s.width + 1);
    expect(q.y).toBeGreaterThanOrEqual(-1); expect(q.y).toBeLessThanOrEqual(s.height + 1);
  }
  expect(s.lines).toHaveLength(p.wires.length);
  expect(new Set(s.pins.map((q) => q.ref)).size).toBe(s.pins.length);
}

describe("block diagram", () => {
  for (const st of STARTERS) for (const room of [{ w: 420, h: 700 }, { w: 660, h: 660 }, { w: 1500, h: 700 }]) {
    it(`draws the ${st.label} in ${room.w} pixels`, () => sound(st.project, scene(st.project, room)));
  }
  it("draws one of everything", () => { const p = everything(); sound(p, scene(p)); });
  it("draws an empty project", () => { const s = scene(emptyProject()); expect(s.width).toBeGreaterThan(0); expect(s.bars).toHaveLength(0); });

  it("keeps feed blocks from covering each other", () => {
    const p = everything(), boxes = scene(p).boxes.filter((b) => b.h > 30);
    for (const a of boxes) for (const b of boxes) if (a !== b) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.block} and ${b.block}`).toBe(true);
  });
  it("shows what isn't mounted in the tray", () => {
    const yagi = STARTERS.find((s) => s.id === "yagi")!.project, p = removeBlock(yagi, "boom"), s = scene(p);
    expect(s.tray).not.toBeNull();
    expect(s.boxes.filter((b) => b.loose).length).toBeGreaterThanOrEqual(3);
    sound(p, s);
  });
  it("hangs a wire from where it is tied, not from the foot of its support", () => {
    const p = STARTERS.find((s) => s.id === "efhw")!.project, s = scene(p), wire = s.bars.find((b) => p.blocks.find((x) => x.id === b.block)!.type === "wire")!;
    expect(wire.pts[0].y).toBeLessThan(s.ground - 200);
  });
  it("puts the boom on its mast", () => {
    const s = scene(STARTERS.find((x) => x.id === "yagi")!.project), boom = s.bars.find((b) => b.block === "boom")!, mast = s.bars.find((b) => b.block === "mast")!;
    expect(mast.pts[0].x).toBeGreaterThan(boom.pts[0].x);
    expect(mast.pts[0].x).toBeLessThan(boom.pts[1].x);
    expect(mast.pts[1].y).toBeCloseTo(boom.pts[0].y, 0);
  });
  it("turns a place on screen into the same distance again", () => {
    const s = scene(STARTERS.find((x) => x.id === "yagi")!.project), boom = s.bars.find((b) => b.block === "boom")!;
    for (const t of [0, 0.2, 0.61, 1]) expect(nearest(boom, along(boom.pts, t)).metres).toBeCloseTo(t * boom.length, 6);
  });
  it("copes with values that make no sense", () => {
    const p = updateBlock(STARTERS[0].project, "mast", { height: "purple" });
    expect(() => scene(p)).not.toThrow();
    for (const b of p.blocks) expect(() => terminalsOf(b, p)).not.toThrow();
  });
});
