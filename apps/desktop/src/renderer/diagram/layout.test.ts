import { describe, expect, it } from "vitest";
import { areasOf, compile, emptyProject, format, type Project, removeBlock, terminalsOf, updateBlock } from "@app/core";
import { addPart, designMHz, groundOf, PARTS, STARTERS } from "@app/parts";
import { along, layout, PAIR, project as nearest, type Scene } from "./layout.ts";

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
  expect(s.lines.reduce((n, l) => n + (l.look === "wire" ? 1 : 2), 0)).toBe(p.wires.length); // a cable stands for two lines
  expect(new Set(s.pins.map((q) => q.ref)).size).toBe(s.pins.length);
  // Everything sits in its own area, so that only lines cross from one to another.
  const areas = areasOf(p), zone = (id: string) => s.zones.find((z) => z.id === areas.get(id))!;
  expect(s.zones.map((z) => z.id)).toEqual(["antenna", "feedline", "shack"]);
  s.zones.forEach((z, i) => { if (i) expect(z.top).toBe(s.zones[i - 1].bottom); expect(z.bottom).toBeGreaterThan(z.top); });
  const within = (id: string, y: number) => { expect(y, `${id} in its area`).toBeGreaterThanOrEqual(zone(id).top - 1); expect(y, `${id} in its area`).toBeLessThanOrEqual(zone(id).bottom + 1); };
  for (const b of s.boxes) { within(b.block, b.y); within(b.block, b.y + b.h); }
  for (const b of s.bars) for (const q of b.pts) within(b.block, q.y);
  for (const q of s.pins) within(q.block, q.y);
  for (const b of p.blocks) for (const t of terminalsOf(b, p)) if (t.spec.required && t.spec.plug && !s.boxes.some((x) => x.block === b.id && x.loose)) expect(s.pins.map((q) => q.ref), "every side of every connector is shown").toContain(t.ref);
}

describe("block diagram", () => {
  for (const st of STARTERS) for (const room of [{ w: 420, h: 700 }, { w: 660, h: 660 }, { w: 1500, h: 700 }]) {
    it(`draws the ${st.label} in ${room.w} pixels`, () => sound(st.project, scene(st.project, room)));
  }
  it("draws one of everything", () => { const p = everything(); sound(p, scene(p)); });
  it("draws an empty project", () => { const s = scene(emptyProject()); expect(s.width).toBeGreaterThan(0); expect(s.bars).toHaveLength(0); });

  it("keeps feed blocks from covering each other", () => {
    const p = everything(), boxes = scene(p).boxes.filter((b) => !b.chip);
    for (const a of boxes) for (const b of boxes) if (a !== b) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.block} and ${b.block}`).toBe(true);
  });
  it("puts each part where it belongs", () => {
    const at = (id: string) => areasOf(STARTERS.find((s) => s.id === id)!.project);
    expect(Object.fromEntries(at("doublet"))).toEqual({ mast: "antenna", driven: "antenna", ladder: "feedline", balun: "feedline", coax: "feedline", radio: "shack" });
    expect(at("hairpin-yagi").get("hairpin")).toBe("antenna"); expect(at("remote-tuner").get("tuner")).toBe("feedline"); expect(at("gamma-yagi").get("gamma")).toBe("antenna");
    // Ladder line into a balun beside the tuner: the balun and the short coax between them are in the shack.
    const p = ["transformer", "feedline", "tuner", "radio"].reduce<Project>((q, x) => ({ ...q, blocks: [...q.blocks, { id: `${x}1`, type: x as "radio" }] }), { ...emptyProject(), blocks: [{ id: "driven", type: "element", fed: true, feed: "center", orientation: "across" }, { id: "ladder", type: "feedline", cable: "Window line" }] });
    const w: [string, string][] = [["ladder.antenna.pin", "driven.arm1"], ["ladder.antenna.shield", "driven.arm2"]];
    const cable = (a: string, b: string): [string, string][] => [[`${a}.radio.pin`, `${b}.antenna.pin`], [`${a}.radio.shield`, `${b}.antenna.shield`]];
    const all = { ...p, wires: [...w, ...cable("ladder", "transformer1"), ...cable("transformer1", "feedline1"), ...cable("feedline1", "tuner1"), ...cable("tuner1", "radio1")] };
    expect(Object.fromEntries(areasOf(all))).toEqual({ driven: "antenna", ladder: "feedline", transformer1: "feedline", feedline1: "feedline", tuner1: "shack", radio1: "shack" });
    const near = { ...p, blocks: p.blocks.filter((b) => b.id !== "feedline1"), wires: [...w, ...cable("ladder", "transformer1"), ...cable("transformer1", "tuner1"), ...cable("tuner1", "radio1")] };
    expect(areasOf(near).get("transformer1")).toBe("shack");
    sound(all, scene(all)); sound(near, scene(near));
  });
  it("runs a cable straight down from the feedpoint, and from the coax to the radio", () => {
    const s = scene(STARTERS.find((x) => x.id === "dipole")!.project, { w: 1000, h: 660 }), cables = s.lines.filter((l) => l.look === "coax"), last = cables.find((l) => Math.max(l.a.y, l.b.y) > s.zones[2].top)!;
    expect(cables).toHaveLength(2); expect(last.a.x).toBeCloseTo(last.b.x, 0);
    const arms = s.plugs.find((q) => q.ref === "driven.feedpoint")!, balun = s.plugs.find((q) => q.ref === "balun.antenna")!;
    expect(arms.x).toBeCloseTo(balun.x, 0);
  });
  it("puts every connector in the middle of an edge, with room between its terminals to grab both", () => {
    for (const p of [...STARTERS.map((x) => x.project), everything()]) {
      const s = scene(p);
      for (const q of s.plugs) {
        const [a, z] = s.pins.filter((x) => x.ref.startsWith(`${q.ref}.`) || (q.ref.endsWith(".feedpoint") && x.block === q.block && /arm[12]$/.test(x.ref))), box = s.boxes.find((x) => x.block === q.block);
        const apart = Math.hypot(a.x - z.x, a.y - z.y);
        expect(apart - 2 * a.hit!, q.ref).toBeGreaterThanOrEqual(12); expect(apart, q.ref).toBeLessThanOrEqual(PAIR.widest + 1e-6);
        for (const b of s.bars) if (b.at && b.kind === "metal" && b.block !== "gamma") expect(q.left + q.w <= b.at.x - 12 || q.left >= b.at.x + 12 || q.top + q.h <= b.at.y - 10 || q.top >= b.at.y + 10, `${q.ref} leaves the handle of ${b.block} free`).toBe(true);
        if (!box) continue;
        expect(apart, q.ref).toBeGreaterThanOrEqual(PAIR.gap - 1e-6);
        if (q.dy) { expect(q.x, q.ref).toBeCloseTo(box.x + box.w / 2, 3); expect(q.y, q.ref).toBeCloseTo(q.dy < 0 ? box.y : box.y + box.h, 3); }
        else { expect(q.y, q.ref).toBeCloseTo(box.y + box.h / 2, 3); expect(q.x, q.ref).toBeCloseTo(q.dx < 0 ? box.x : box.x + box.w, 3); }
      }
      for (const l of s.lines) if (l.look !== "wire" && !l.a.dy && !l.b.dy) expect(l.a.y).toBeCloseTo(l.b.y, 3); // level between two boxes
    }
  });
  it("runs both sides straight down when they lead to two different parts", () => {
    for (const id of ["vertical", "efhw", "remote-tuner", "ground-plane", "inverted-l", "tee-top"]) {
      const s = scene(STARTERS.find((x) => x.id === id)!.project, { w: 900, h: 660 }), split = s.lines.filter((l) => l.look === "wire");
      expect(split.length, id).toBe(2);
      for (const l of split) expect(Math.abs(l.a.x - l.b.x), id).toBeLessThan(1);
    }
  });
  it("keeps names clear of the line of results at the top, also where elements are close together", () => {
    const beam = STARTERS.find((s) => s.id === "yagi")!.project, tight = { ...beam, blocks: beam.blocks.map((b) => (b.id === "driven" ? { ...b, mount: { ...b.mount!, at: "4.9 m" } } : b)) };
    const names = scene(tight, { w: 660, h: 660 }).bars.filter((b) => b.title).map((b) => b.label.y);
    expect(new Set(names.map(Math.round)).size).toBeGreaterThan(2); // one of them has moved up
    for (const p of [tight, ...STARTERS.map((s) => s.project)]) for (const b of scene(p, { w: 660, h: 660 }).bars) if (b.title) expect(b.label.y, `${p.name}, ${b.title}`).toBeGreaterThanOrEqual(33);
  });
  it("has a free place for the loss in the ground", () => {
    for (const { id, project: p } of STARTERS) {
      const s = scene(p, { w: 900, h: 660 }), left = s.soil.anchor === "start" ? s.soil.x : s.soil.x - 160, right = left + 160, y = s.soil.y;
      for (const f of s.fans.filter((x) => x.at.y > s.ground - 12)) for (const q of f.spread) expect(q.x < left || q.x > right, `${id}, radials`).toBe(true);
      for (const l of s.lines) if (Math.min(l.a.y, l.b.y) < y && Math.max(l.a.y, l.b.y) > y) expect(Math.max(l.a.x, l.b.x) < left || Math.min(l.a.x, l.b.x) > right, `${id}, lines`).toBe(true);
    }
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
  it("points every beam to the right, with its elements turned toward the viewer", () => {
    const yagi = STARTERS.find((x) => x.id === "yagi")!.project, len = scene(yagi).bars.find((b) => b.block === "boom")!.length;
    const turned = { ...yagi, blocks: yagi.blocks.map((b) => (b.type === "element" ? { ...b, mount: { ...b.mount!, at: `${len - compile(yagi, { ground: groundOf(yagi), designMHz: 14 }).along[b.id]} m` } } : b)) };
    for (const p of [yagi, turned]) {
      const s = scene(p), at = (id: string) => s.bars.find((b) => b.block === id)!;
      expect(at("reflector").at!.x).toBeLessThan(at("driven").at!.x); expect(at("driven").at!.x).toBeLessThan(at("director").at!.x);
      for (const id of ["reflector", "driven", "director"]) {
        const [a, z] = at(id).near === "start" ? at(id).pts : [...at(id).pts].reverse();
        expect(z.x).toBeGreaterThan(a.x); expect(z.y).toBeLessThan(a.y); // away from the viewer is up and to the right
      }
      const names = compile(p, { ground: groundOf(p), designMHz: 14 }).names;
      expect([names.reflector, names.director]).toEqual(["Reflector", "Director"]);
      sound(p, s);
    }
    // While something is dragged, the boom doesn't turn around.
    const c = compile(turned, { ground: groundOf(turned), designMHz: 14 }), held = layout(turned, c, { show: String, fronts: { boom: 1 } });
    expect(held.bars.find((b) => b.block === "reflector")!.at!.x).toBeGreaterThan(held.bars.find((b) => b.block === "director")!.at!.x);
    const up = updateBlock(yagi, "director", { orientation: "upright" }), rod = scene(up).bars.find((b) => b.block === "director")!;
    expect(rod.near).toBeUndefined(); expect(rod.pts[0].x).toBe(rod.pts[1].x);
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
