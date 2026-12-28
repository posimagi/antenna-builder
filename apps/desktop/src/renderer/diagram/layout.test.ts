import { describe, expect, it } from "vitest";
import { areasOf, canConnect, compile, connect, emptyProject, facing, followFeed, format, parseProject, type Project, removeBlock, removeLine, terminalsOf, updateBlock } from "@app/core";
import { addPart, design, DESIGNS, designMHz, duplicatePart, groundOf, PARTS, removePart, STARTERS } from "@app/parts";
import { along, curve, layout, PAIR, project as nearest, type Scene, sideways, trace } from "./layout.ts";

const scene = (p: Project, room = { w: 660, h: 660 }, readings?: Record<string, string[]>): Scene => layout(p, compile(p, { ground: groundOf(p), designMHz: designMHz(p) }), { show: (v) => format(v, "length"), room, ...(readings ? { readings } : {}) });
const typeOf = (p: Project, id: string) => p.blocks.find((b) => b.id === id)?.type;
const everything = () => PARTS.reduce((p, part) => addPart(p, part.id).project, emptyProject());

function sound(p: Project, s: Scene) {
  const drawn = new Set([...s.bars, ...s.boxes, ...s.fans].map((x) => x.block));
  for (const b of p.blocks) expect(drawn, `${b.id} is drawn`).toContain(b.id);
  const spots = [...s.bars.flatMap((b) => [...b.pts, ...(b.drawn ?? []), ...(b.limbs ?? []).flat(), b.label]), ...s.pins, ...s.boxes.flatMap((b) => [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y + b.h }])];
  for (const q of spots) {
    expect(Number.isFinite(q.x) && Number.isFinite(q.y)).toBe(true);
    expect(q.x).toBeGreaterThanOrEqual(-1); expect(q.x).toBeLessThanOrEqual(s.width + 1);
    expect(q.y).toBeGreaterThanOrEqual(-1); expect(q.y).toBeLessThanOrEqual(s.height + 1);
  }
  expect(s.way.y).toBeLessThan(s.ground); expect(s.way.x).toBeLessThanOrEqual(s.width - 13); expect(s.way.x).toBeGreaterThan(60);
  for (const { tag } of s.pins) if (tag) { const w = 5.6 * tag.text.length, l = tag.anchor === "end" ? tag.x - w : tag.x; expect(l, tag.text).toBeGreaterThan(0); expect(l + w, tag.text).toBeLessThan(s.width); }
  for (const b of s.bars) if (typeOf(p, b.block) === "boom" && b.anchor !== "middle") { const w = 5.5 * Math.max(b.title.length, b.sub.length), l = b.anchor === "end" ? b.label.x - w : b.label.x; expect(l, b.sub).toBeGreaterThan(0); expect(l + w, b.sub).toBeLessThan(s.width); }
  for (const f of s.fans) { // the names of radials are inside, and neither the soil line nor the ground loss is on them
    expect(f.label.y + 18 <= s.ground || f.label.y - 10 >= s.ground, `the soil line through ${f.title}`).toBe(true);
    const w = 5.5 * Math.max(f.title.length, f.sub.length), l = f.anchor === "end" ? f.label.x - w : f.label.x, t = f.label.y - 10, over = (x: number, y: number, wide: number) => l < x && l + w > x - wide && t < y + 2 && t + 27 > y - 9;
    expect(l, f.sub).toBeGreaterThan(0); expect(l + w, f.sub).toBeLessThan(s.width); expect(over(s.soil.x, s.soil.y, 104), `the ground loss on ${f.title}`).toBe(false);
  }
  expect(s.lines.reduce((n, l) => n + (l.look === "wire" ? 1 : 2), 0)).toBe(p.wires.length); // a cable stands for two lines
  expect(new Set(s.pins.map((q) => q.ref)).size).toBe(s.pins.length);
  const net = (r: string) => [r, ...p.wires.flatMap(([m, n]) => (m === r ? [n] : n === r ? [m] : []))];
  s.pins.forEach((a, i) => { for (const b of s.pins.slice(i + 1)) if (!net(a.ref).some((r) => net(b.ref).includes(r))) expect(Math.hypot(a.x - b.x, a.y - b.y), `${a.ref} on ${b.ref}`).toBeGreaterThan(6); }); // each can be seen and reached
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

/** Several antennas on one mast, each with its own coax, and all of them on one main cable. */
function stack(n: number, how: "boom" | "yagi" | "mast", orientation: "across" | "upright", apart = 1.5): Project {
  const parts = [`mast: {type: mast, on: ground, height: ${6 + apart * n} m}`], lines: string[] = [];
  for (let i = 1; i <= n; i++) {
    const at = 6 + apart * (i - 1), arm = how !== "mast";
    if (arm) parts.push(`boom${i}: {type: boom, on: mast at ${at} m, length: 1 m, held at: ${how === "boom" ? "start" : "center"}}`);
    if (how === "yagi") parts.push(`refl${i}: {type: element, on: boom${i} at 0 m, orientation: ${orientation}, length: 1.03 m}`, `dir${i}: {type: element, on: boom${i} at 1 m, orientation: ${orientation}, length: 0.89 m}`);
    parts.push(`bay${i}: {type: element, on: ${arm ? `boom${i} at ${how === "boom" ? 1 : 0.45} m` : `mast at ${at} m`}, orientation: ${orientation}, length: 0.965 m, fed: center}`, `line${i}: {type: feedline, length: 2 m}`);
    lines.push(`line${i}.antenna.pin to bay${i}.arm1`, `line${i}.antenna.shield to bay${i}.arm2`, `line${i}.radio to coax.antenna`);
  }
  return parseProject(`format: 2\nname: Stack\nbands: [2m]\nparts:\n${[...parts, "coax: {type: feedline, length: 10 m}", "radio: {type: radio}"].map((x) => `  ${x}`).join("\n")}\nconnections:\n${[...lines, "coax.radio to radio.antenna"].map((x) => `  - ${x}`).join("\n")}\n`);
}
/** The points of a path made of straight lines and curves. */
describe("left and right", () => {
  const made = (id: string, bands = ["20m"]) => design(DESIGNS.find((d) => d.id === id)!, bands), of = (s: Scene, id: string) => s.bars.find((b) => b.block === id)!.pts[0].x;
  const put = (p: Project, id: string, north: number, west = 0) => updateBlock(p, id, { mount: { on: "ground", offset: [`${north} m`, `${west} m`, "0 m"] } });
  const heads = (p: Project, heading: number) => updateBlock(p, p.blocks.find((b) => b.type === "boom")!.id, { heading: `${heading} deg` });
  it("shows a dipole or a wire in its full length, and says which way that is", () => {
    const way = (id: string) => scene(made(id)).way.text;
    for (const id of ["dipole", "inverted-v", "folded", "off-center", "doublet", "fan"]) expect(way(id), id).toBe("East →"); // broadside to the north
    for (const id of ["yagi", "gamma-yagi", "hairpin-yagi", "moxon", "efhw", "delta", "vertical", "ground-plane"]) expect(way(id), id).toBe("North →");
    const p = made("dipole"), el = p.blocks.find((b) => b.type === "element")!, turned = (deg: number) => updateBlock(p, el.id, { mount: { ...el.mount!, turn: `${deg} deg` } });
    expect([90, 180, 270, 45, 35].map((d) => scene(turned(d)).way.text)).toEqual(["South →", "West →", "North →", "Southeast →", "Toward 125° →"]);
    for (const d of DESIGNS) { // what is drawn on the right is on that side
      const q = made(d.id), c = compile(q, { ground: groundOf(q), designMHz: designMHz(q) }), s = scene(q), [n, w] = facing(q, c, s.fronts);
      for (const b of s.bars) { const of = q.blocks.find((x) => x.id === b.block)!, r = c.rails[b.block]?.points ?? [[0, 0, 0]], to = (r.at(-1)![0] - r[0][0]) * n + (r.at(-1)![1] - r[0][1]) * w, px = b.pts.at(-1)!.x - b.pts[0].x;
        if ((of.type === "wire" || (of.type === "element" && !b.near)) && Math.abs(to) > 0.1 && Math.abs(px) > 1) expect(Math.sign(px), `${d.id}: ${b.block}`).toBe(Math.sign(to)); }
    }
  });
  it("shows the side on which a support stands, whatever the distance", () => {
    for (const d of DESIGNS) for (const part of ["mast", "tree", "building", "anchor"] as const) {
      const { project, id } = addPart(made(d.id), part), own = project.blocks.filter((b) => b.id !== id && b.mount?.on === "ground" && b.type !== "radials").map((b) => b.id);
      for (const far of [-60, -9, -0.2, 0.2, 9, 60]) for (const [north, west] of [[far, 0], [0, far]]) {
        const p = put(project, id, north, west), s = scene(p), c = compile(p, { ground: groundOf(p), designMHz: designMHz(p) }), [n, w] = facing(p, c, s.fronts);
        for (const o of own) {
          const by = [north - c.places[o][0], west - c.places[o][1]], ahead = by[0] * n + by[1] * w, away = by[1] * n - by[0] * w;
          expect(Math.sign(of(s, id) - of(s, o)), `${d.id}: ${part} at ${north}, ${west} m and ${o}`).toBe(Math.sign(Math.abs(ahead) > 1e-6 ? ahead : away));
        }
      }
    }
  });
  it("says how far in front of the drawing or behind it a support is", () => {
    const { project, id } = addPart(made("dipole"), "building"), sub = (north: number, west: number) => scene(put(project, id, north, west)).bars.find((b) => b.block === id)!.sub.replace(/^[^,]*,? ?/, "");
    expect([sub(5, 0), sub(-5, 0), sub(0, 8), sub(0, -8), sub(-0.5, 8)]).toEqual(["5.00 m to the north", "5.00 m to the south", "", "", "50.0 cm to the south"].map((t) => t.replace("50.0 cm", format(0.5, "length"))));
    const beam = addPart(made("yagi"), "anchor"); expect(scene(put(beam.project, beam.id, 12, 0)).bars.find((b) => b.block === beam.id)!.sub).not.toContain("to the"); expect(scene(put(beam.project, beam.id, 12, 4)).bars.find((b) => b.block === beam.id)!.sub).toMatch(/, 4\.00 m to the west$/);
  });
  it("shows the front of a beam on the right, and says where that is", () => {
    const { project, id } = addPart(made("yagi"), "building"), side = (p: Project) => { const s = scene(p); sound(p, s); return [s.way.text, Math.sign(of(s, id) - of(s, "mast")), Math.sign(s.bars.find((b) => b.block === "boom")!.pts.at(-1)!.x - s.bars.find((b) => b.block === "boom")!.pts[0].x)]; };
    const north = put(project, id, 12), east = put(project, id, 0.5, -12);
    expect(side(north)).toEqual(["North →", 1, 1]); expect(side(heads(north, 180))).toEqual(["South →", -1, 1]); expect(side(heads(east, 90))).toEqual(["East →", 1, 1]);
    expect(side(heads(east, 270))).toEqual(["West →", -1, 1]); expect(side(heads(east, 45))[0]).toBe("Northeast →"); expect(side(heads(north, 30))).toEqual(["Toward 30° →", 1, 1]); expect(side(heads(north, 359.9))[0]).toBe("North →");
  });
  it("shows wires on the side to which they run", () => {
    const base = parseProject("format: 2\nbands: [20m]\nparts:\n  mast: {type: mast, on: ground, height: 12 m}\n"), wire = (heading: number, slope = 45) => `{type: wire, from: mast at top, length: 9 m, slope: ${slope} deg, heading: ${heading} deg}`;
    const ends = (...all: number[]) => { const p = parseProject(`format: 2\nbands: [20m]\nparts:\n  mast: {type: mast, on: ground, height: 12 m}\n${all.map((h, i) => `  w${i}: ${wire(h)}`).join("\n")}\n`), s = scene(p); sound(p, s); return { way: s.way.text, at: all.map((_, i) => Math.round(s.bars.find((b) => b.block === `w${i}`)!.pts.at(-1)!.x - of(s, "mast"))) }; };
    expect(base.blocks).toHaveLength(1);
    expect(ends(0).at[0]).toBeGreaterThan(200); expect(ends(180).at[0]).toBeLessThan(-200); expect(ends(0, 180).at.map(Math.sign)).toEqual([1, -1]); expect(ends(180, 0).at.map(Math.sign)).toEqual([-1, 1]);
    expect(ends(90)).toMatchObject({ way: "East →" }); expect(ends(90).at[0]).toBeGreaterThan(200); expect(ends(270).at[0]).toBeLessThan(-200);
    for (const all of [[0, 90, 180, 270], [45, 315, 0], [0, 0.5, 1]]) { const { way, at } = ends(...all), x = [...at].sort((a, b) => a - b); expect(way).toBe(all[0] === 45 ? "Northeast →" : "North →"); x.slice(1).forEach((q, i) => expect(q - x[i], `${all}`).toBeGreaterThan(30)); }
  });
  it("puts a counterpoise where it runs, and on the left if that is neither", () => {
    for (const [heading, side] of [[180, -1], [0, 1], [90, -1], [270, -1]]) {
      const p = made("efhw"), cp = p.blocks.find((b) => b.type === "counterpoise")!, q = updateBlock(p, cp.id, { heading: `${heading} deg` }), s = scene(q), bar = s.bars.find((b) => b.block === cp.id)!;
      sound(q, s); expect(Math.sign(bar.pts.at(-1)!.x - bar.pts[0].x), `${heading}°`).toBe(side);
    }
  });
  it("says so if a second dipole or beam points elsewhere", () => {
    const sub = (p: Project, id: string) => scene(p).bars.find((b) => b.block === id)!.sub, dipole = made("dipole"), first = dipole.blocks.find((b) => b.type === "element")!;
    const pair = addPart(dipole, "driven", { target: { on: "mast", at: "6 m" } }), turn = (deg: number) => updateBlock(pair.project, pair.id, { mount: { ...pair.project.blocks.find((b) => b.id === pair.id)!.mount!, turn: `${deg} deg` } });
    for (const id of [first.id, pair.id]) expect(sub(turn(0), id)).not.toContain("toward");
    expect(sub(turn(35), first.id)).not.toContain("toward"); expect(sub(turn(35), pair.id)).toMatch(/, broadside toward 35°$/); expect(sub(turn(270), pair.id)).toMatch(/, broadside toward 270°$/);
    const two = addPart(made("yagi"), "boom", { target: { on: "mast", at: "8 m" } }), other = two.project.blocks.find((b) => b.id === two.id)!; expect(sub(two.project, two.id)).not.toContain("toward");
    expect(sub(updateBlock(two.project, other.id, { heading: "120 deg" }), two.id)).toMatch(/, toward 120°$/);
  });
  it("says how far up its support a dipole or a boom is, from the foot of the support", () => {
    const sub = (p: Project, type: string) => scene(p).bars.find((b) => b.block === p.blocks.find((x) => x.type === type)!.id)!.sub, m = (v: number) => format(v, "length");
    const p = made("dipole"), mast = p.blocks.find((b) => b.type === "mast")!, el = p.blocks.find((b) => b.type === "element")!, half = updateBlock(p, el.id, { mount: { ...el.mount!, at: "50%" } });
    expect(sub(p, "element")).toMatch(/, at 10\.00 m$/); expect(sub(half, "element")).toMatch(/^\S+ m, at 5\.00 m$/);
    expect(sub(updateBlock(half, mast.id, { mount: { on: "ground", offset: ["0 m", "0 m", "3 m"] } }), "element")).toMatch(/, at 5\.00 m$/); // not from the ground
    expect(sub(made("yagi"), "boom")).toBe(`${m(5.4)}, at ${m(12)}`); expect(sub(updateBlock(made("yagi"), "boom", { metal: true }), "boom")).toBe(`${m(5.4)}, at ${m(12)}, metal`);
  });
  it("puts a support where it is dropped", () => {
    const p = made("delta"), c0 = compile(p, { ground: groundOf(p), designMHz: designMHz(p) }), order = scene(p).posts.map((q) => q.block), north = (q: Project, id: string) => compile(q, { ground: groundOf(q), designMHz: designMHz(q) }).places[id][0];
    expect(order).toEqual(["south", "apex", "north"]);
    const at = (between: { left?: string; right?: string }) => { const r = addPart(p, "mast", { between }); return north(r.project, r.id); };
    expect(at({ right: "south" })).toBeLessThan(c0.places.south[0]); expect(at({ left: "north" })).toBeGreaterThan(c0.places.north[0]);
    expect(at({ left: "south", right: "apex" })).toBeCloseTo(c0.places.south[0] / 2, 1);
    const beam = heads(made("yagi"), 180), left = addPart(beam, "mast", { between: { right: "mast" } }), right = addPart(beam, "mast"); // its front is to the south
    expect(north(left.project, left.id)).toBeGreaterThan(5); expect(north(right.project, right.id)).toBeLessThan(-5);
  });
});
describe("the shape of wires", () => {
  const made = (id: string, band: string) => design(DESIGNS.find((d) => d.id === id)!, [band]), wire = (s: Scene, id: string) => s.bars.find((b) => b.block === id)!;
  const tall = (pts: { y: number }[]) => Math.max(...pts.map((q) => q.y)) - Math.min(...pts.map((q) => q.y));
  it("shows a small loop high up as a loop, not as a line", () => {
    for (const band of ["40m", "2m", "70cm", "3cm", "1mm"]) { const p = made("delta", band), s = scene(p); sound(p, s); expect(tall(wire(s, "loop").pts), band).toBeGreaterThan(60); }
  });
  it("keeps both terminals of a gamma match apart, also at the end of its element and past it", () => {
    for (const [id, band] of [["gamma-yagi", "20m"], ["shunt-tower", "160m"], ["dipole", "20m"]]) for (const kind of ["gamma", "tee"]) for (const at of ["0 m", "-1 m", "50%", "100%", "300 m"]) {
      const start = made(id, band), p = id === "dipole" ? addPart(start, "gamma").project : start, rod = p.blocks.find((b) => b.type === "gamma")!, there = updateBlock(p, rod.id, { mount: { on: rod.mount!.on, at }, ...(kind === "tee" ? { kind } : {}) }), s = scene(there);
      sound(there, s);
      for (const q of s.pins.filter((z) => z.block === rod.id)) expect(q.hit ?? 1, `${id}, ${kind} at ${at}`).toBeGreaterThan(5);
    }
  });
  it("keeps the names of a gamma match inside at the left end of an element, and off its own name", () => {
    for (const kind of ["gamma", "tee"]) for (const at of ["0 m", "10%"]) for (const more of [0, 1, 2]) for (const room of [{ w: 300, h: 460 }, { w: 480, h: 640 }, { w: 846, h: 690 }, { w: 1100, h: 800 }]) {
      let p = addPart(made("dipole", "10m"), "gamma").project; for (let i = 0; i < more; i++) p = addPart(p, "mast").project; // what stands beside it moves it to the edge
      const g = p.blocks.find((b) => b.type === "gamma")!, there = updateBlock(p, g.id, { mount: { on: g.mount!.on, at }, ...(kind === "tee" ? { kind } : {}) }), s = scene(there, room), bar = s.bars.find((b) => b.block === g.id)!;
      sound(there, s);
      for (const { tag } of s.pins) if (tag && tag.text.includes("rod")) { const l = tag.anchor === "end" ? tag.x - 5.6 * tag.text.length : tag.x; expect(l + 5.6 * tag.text.length < bar.label.x || l > bar.label.x + 60 || Math.abs(tag.y - bar.label.y) > 11, `${kind} at ${at}, ${more} more, ${room.w} wide: ${tag.text}`).toBe(true); }
    }
  });
  it("puts a corner that lost its support where it was, on its side of the mast", () => {
    for (const gone of ["south", "north"]) {
      const p = made("delta", "40m"), before = scene(p), after = scene(removePart(p, gone)), x = (s: Scene, i: number) => wire(s, "loop").pts[i].x - s.bars.find((b) => b.block === "apex")!.pts[0].x;
      sound(removePart(p, gone), after);
      for (const i of [1, 2]) expect(Math.sign(x(after, i)), `${gone}, corner ${i}`).toBe(Math.sign(x(before, i)));
      expect(new Set(after.pins.filter((q) => q.block === "loop").map((q) => Math.round(q.x))).size, "both ends can be seen").toBe(2);
    }
  });
  it("says how far apart the ends of a wire are, unless that is its length", () => {
    expect(wire(scene(made("inverted-l", "40m")), "top").sub).not.toContain("apart"); expect(wire(scene(made("efhw", "40m")), "wire").sub).toMatch(/^[\d.]+ m, [\d.]+ m apart$/);
  });
  it("draws a wire that nothing holds in its own shape", () => {
    const loop = parseProject(`format: 2\nbands: [20m]\nparts:\n  w: {type: wire, from: ground, north: -3 m, up: 5 m, via: [{on: ground, north: -3 m, up: 10 m}, {on: ground, north: 3 m, up: 10 m}, {on: ground, north: 3 m, up: 5 m}], to: w at near}\n`), s = scene(loop), pts = wire(s, "w").pts;
    sound(loop, s);
    expect(pts[1].x).toBeLessThan(pts[2].x - 200); expect(Math.abs(pts[2].x - pts[3].x)).toBeLessThan(2); expect(tall(pts)).toBeGreaterThan(60);
    expect(new Set(s.pins.map((q) => Math.round(q.x))).size).toBe(2);
  });
  it("keeps points in the air in proportion to those that are held", () => {
    const at = (...n: number[][]) => n.map(([x, y]): [number, number, number] => [x, y, 5]);
    expect(sideways(at([0, 0], [5, 0], [10, 0]), [100, null, 500])).toEqual([100, 300, 500]);
    expect(sideways(at([0, 0], [-5, 3], [10, 0]), [100, null, 500])).toEqual([100, -100, 500]); // no farther than 200 pixels
    expect(sideways(at([0, 0], [-6, 0], [6, 0]), [100, null, null]).map(Math.round)).toEqual([100, -50, 250]);
    expect(sideways(at([0, 0], [0, 8]), [100, null])).toEqual([100, 250]); // west is away from the viewer, like the far ends on a boom
    expect(sideways(at([0, 0], [0, 0]), [100, null])).toEqual([100, 140]); // a wire that hangs down is beside its mast
    expect(sideways(at([4, 0], [0, 0], [8, 0]), [null, null, null], 300).map(Math.round)).toEqual([300, 150, 450]);
  });
  it("keeps the name of raised radials off the wire above them", () => {
    for (const band of ["80m", "2m", "70cm"]) {
      const p = made("remote-tuner", band), s = scene(p, { w: 860, h: 800 }), f = s.fans[0], w = Math.max(6.8 * f.title.length, 5.8 * f.sub.length), left = f.anchor === "end" ? f.label.x - w : f.label.x;
      for (const b of s.bars) for (let k = 0; k <= 60; k++) { const q = along(b.pts, k / 60); expect(q.x > left && q.x < left + w && q.y > f.label.y - 9 && q.y < f.label.y + 18, `${band}: ${b.block}`).toBe(false); }
    }
  });
});

describe("antennas above each other", () => {
  for (const [n, how, way] of [[2, "boom", "upright"], [4, "boom", "upright"], [2, "yagi", "across"], [4, "yagi", "across"], [3, "yagi", "upright"], [3, "mast", "upright"], [3, "mast", "across"]] as const) for (const room of [{ w: 420, h: 700 }, { w: 760, h: 700 }]) {
    it(`shows ${n} feedpoints of ${way} elements on a ${how}, ${room.w} pixels wide`, () => {
      const p = stack(n, how, way), s = scene(p, room), spots = s.plugs.filter((q) => q.block.startsWith("bay"));
      sound(p, s);
      expect(spots).toHaveLength(n);
      const clear = (a: { left: number; top: number; w: number; h: number }, b: typeof a, by: number) => a.left + a.w + by <= b.left || b.left + b.w + by <= a.left || a.top + a.h + by <= b.top || b.top + b.h + by <= a.top;
      for (const a of spots) for (const b of spots) if (a !== b) expect(clear(a, b, 8), `${a.ref} and ${b.ref}`).toBe(true);
      // Names don't cover each other either.
      const texts = s.bars.filter((b) => b.title).map((b) => ({ x: b.label.x, y: b.label.y, anchor: b.anchor, title: b.title, n: Math.max(b.title.length * 6.6, b.sub.length * 5.6) })).map((t) => ({ title: t.title, left: t.anchor === "start" ? t.x : t.anchor === "end" ? t.x - t.n : t.x - t.n / 2, top: t.y - 10, w: t.n, h: 27 }));
      for (const a of texts) for (const b of texts) if (a !== b) expect(clear(a, b, 0), `${a.title} and ${b.title}`).toBe(true);
      // No cable runs through the feedpoint of another antenna, and no two cables cross on their way down.
      for (const l of s.lines) if (l.look === "wire") {
        const refs = p.wires[l.index], path = trace(curve(l.a, l.b));
        for (const q of spots) if (!refs.some((r) => r.startsWith(`${q.block}.`))) for (const z of path) expect(z.x > q.left && z.x < q.left + q.w && z.y > q.top && z.y < q.top + q.h, `${refs.join(" to ")} runs through ${q.ref}`).toBe(false);
        for (const t of texts) for (const z of path) expect(z.x > t.left + 2 && z.x < t.left + t.w - 2 && z.y > t.top + 2 && z.y < t.top + t.h - 2, `${refs.join(" to ")} covers ${t.title}`).toBe(false);
      }
    });
  }
  it("keeps heights in order, and to scale where there is room", () => {
    const tall = scene(stack(2, "boom", "upright", 4)), y = (s: Scene, id: string) => s.bars.find((b) => b.block === id)!.pts[0].y;
    for (const s of [tall, scene(stack(4, "boom", "upright")), scene(stack(4, "boom", "upright", 0.2))]) for (const [i, h] of s.heights.entries()) if (i) { expect(h[0]).toBeGreaterThan(s.heights[i - 1][0]); expect(h[1]).toBeGreaterThanOrEqual(s.heights[i - 1][1]); }
    const close = scene(stack(4, "boom", "upright"));
    for (const i of [1, 2, 3]) expect(y(close, `boom${i}`) - y(close, `boom${i + 1}`)).toBeGreaterThan(90);
  });
  it("finds the height under the pointer where heights aren't to scale, and keeps them during a drag", () => {
    const p = stack(3, "boom", "upright"), s = scene(p), mast = s.bars.find((b) => b.block === "mast")!, c = compile(p, { ground: groundOf(p), designMHz: designMHz(p) });
    for (const id of ["boom1", "boom2", "boom3"]) expect(nearest(mast, s.bars.find((b) => b.block === id)!.at!).metres).toBeCloseTo(c.along[id], 4);
    const moved = updateBlock(p, "boom1", { mount: { on: "mast", at: "7.2 m" } }), still = layout(moved, compile(moved, { ground: groundOf(moved), designMHz: designMHz(moved) }), { show: (v) => format(v, "length"), room: { w: 660, h: 660 }, fronts: s.fronts, heights: s.heights });
    expect(still.ground).toBeCloseTo(s.ground, 3); expect(nearest(still.bars.find((b) => b.block === "mast")!, still.bars.find((b) => b.block === "boom1")!.at!).metres).toBeCloseTo(7.2, 4);
    expect(still.bars.find((b) => b.block === "boom3")!.at!.y).toBeCloseTo(s.bars.find((b) => b.block === "boom3")!.at!.y, 3);
  });
});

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
  it("keeps names off the lines of every design, as they are drawn", () => {
    for (const d of DESIGNS) for (const bands of [["20m"], ["40m", "20m"], ["40m", "20m", "15m"], ["80m", "40m", "20m", "10m"]]) for (const [w, h] of [[420, 640], [660, 660], [690, 740], [900, 560]]) {
      const s = scene(design(d, bands), { w, h }), paths = s.lines.map((l) => trace(curve(l.a, l.b)));
      for (const b of s.bars) if (b.title) {
        const long = Math.max(b.title.length * 6.4, b.sub.length * 5.5), left = b.anchor === "start" ? b.label.x : b.anchor === "end" ? b.label.x - long : b.label.x - long / 2;
        for (const path of paths) for (const z of path) expect(z.x > left - 5 && z.x < left + long + 5 && z.y > b.label.y - 11 && z.y < b.label.y + 19, `${d.id} for ${bands.join(", ")}, ${w} by ${h}: a line runs over “${b.title}”`).toBe(false);
      }
    }
  });
  it("keeps all of a fan dipole above the soil, however many bands it has", () => {
    const bands = ["160m", "80m", "40m", "20m", "15m", "10m", "6m"];
    for (let n = 1; n <= bands.length; n++) for (const [w, h] of [[420, 480], [660, 660], [900, 820]]) {
      const p = design(DESIGNS.find((d) => d.id === "fan")!, bands.slice(0, n)), s = scene(p, { w, h }), fed = s.plugs.filter((q) => p.blocks.find((b) => b.id === q.block)!.type === "element");
      sound(p, s); expect(fed).toHaveLength(n);
      for (const q of fed) expect(q.top + q.h, `${q.block} of ${n}, ${w} by ${h}`).toBeLessThan(s.ground);
      for (const b of s.bars) for (const z of b.pts) expect(z.y, b.block).toBeLessThanOrEqual(s.ground + 1);
    }
  });
  it("keeps the terminal of radials inside the drawing, whatever they are on", () => {
    for (const d of DESIGNS) { const p = design(d, ["20m"]); for (const b of p.blocks.filter((x) => ["element", "wire", "mast", "boom"].includes(x.type))) for (const w of [420, 660, 850]) { const on = (q: Project) => addPart(q, "radials", { target: { on: b.id, at: "0 m" } }).project, q = on(on(p)); sound(q, scene(q, { w, h: 660 })); } }
  });
  it("keeps the names of the terminals of a beam off the next element", () => {
    for (const w of [360, 420, 660, 1200]) {
      const s = scene(STARTERS.find((x) => x.id === "yagi")!.project, { w, h: 560 }), tag = s.pins.find((q) => q.tag?.text === "arm 1, arm 2")!.tag!, next = s.bars.find((b) => b.block === "director")!;
      const [a, z] = [next.pts[0], next.pts.at(-1)!], inside = Array.from({ length: 101 }, (_, k) => k / 100).filter((t) => { const x = a.x + (z.x - a.x) * t, y = a.y + (z.y - a.y) * t; return x > tag.x && x < tag.x + 62 && y > tag.y - 8 && y < tag.y + 2; });
      expect(inside, `${w} wide`).toEqual([]);
    }
  });
  it("runs both sides straight down when they lead to two different parts", () => {
    for (const id of ["vertical", "efhw", "remote-tuner", "ground-plane", "inverted-l", "tee-top"]) {
      const s = scene(STARTERS.find((x) => x.id === id)!.project, { w: 900, h: 660 }), split = s.lines.filter((l) => l.look === "wire");
      expect(split.length, id).toBe(2);
      for (const l of split) expect(Math.abs(l.a.x - l.b.x), id).toBeLessThan(1);
    }
  });
  it("keeps the names of terminals off masts, off the soil, and off each other", () => {
    for (const st of STARTERS) for (const w of [560, 660, 850]) {
      const q = scene(st.project, { w, h: 760 }), soil = q.ground;
      const names = q.pins.filter((x) => x.tag && x.y < soil + 60).map((x) => { const long = x.tag!.text.length * 5.6, left = x.tag!.anchor === "end" ? x.tag!.x - long : x.tag!.x; return { ref: x.ref, left, right: left + long, top: x.tag!.y - 9, bottom: x.tag!.y + 2 }; });
      for (const n of names) {
        for (const b of q.bars) if (st.project.blocks.find((x) => x.id === b.block)!.type === "mast") { const x = b.pts[0].x, [top, foot] = [Math.min(...b.pts.map((r) => r.y)), Math.max(...b.pts.map((r) => r.y))]; expect(n.right < x - 3 || n.left > x + 3 || n.bottom < top || n.top > foot, `${st.id}, ${w}: ${n.ref} on ${b.block}`).toBe(true); }
        expect(n.bottom <= soil || n.top >= soil, `${st.id}, ${w}: ${n.ref} on the soil`).toBe(true);
        for (const m of names) if (m !== n) expect(n.right < m.left || n.left > m.right || n.bottom < m.top || n.top > m.bottom, `${st.id}, ${w}: ${n.ref} on ${m.ref}`).toBe(true);
      }
    }
  });
  it("keeps both connectors of a box apart, wherever they lead", () => {
    const line = (p: Project, ...ends: [string, string][]) => ends.reduce((q, [a, b]) => connect(q, a, b), p), yagi = design(DESIGNS.find((d) => d.id === "yagi")!, ["20m"]);
    const one = removeBlock(line(yagi, ["reflector.end1", "balun.radio.pin"]), "coax"), plugs = (s: Scene, id: string) => s.plugs.filter((q) => q.block === id);
    const plain = design(DESIGNS.find((d) => d.id === "ground-plane")!, ["2m"]), two = line(removeBlock(plain, "radio"), ["coax.radio.pin", "radials.hub"]);
    for (const [p, id] of [[one, yagi.blocks.some((b) => b.id === "balun") ? "balun" : "coax"], [two, "coax"]] as const) for (const w of [430, 660, 1000]) {
      const s = scene(p, { w, h: 660 }), [a, b] = plugs(s, id);
      sound(p, s); expect(Math.hypot(a.x - b.x, a.y - b.y), `${id}, ${w}`).toBeGreaterThan(40);
    }
  });
  it("shows a second counterpoise beside the first one", () => {
    let p = design(DESIGNS.find((d) => d.id === "efhw")!, ["40m"]);
    for (const h of [90, 135]) p = { ...p, blocks: [...p.blocks, { ...p.blocks.find((b) => b.id === "counterpoise")!, id: `c${h}`, name: `Counterpoise ${h}`, heading: `${h} deg` }] };
    for (const w of [430, 660, 1000]) {
      const s = scene(p, { w, h: 660 }), all = s.bars.filter((b) => typeOf(p, b.block) === "counterpoise");
      sound(p, s); expect(all).toHaveLength(3);
      all.forEach((a, i) => { for (const b of all.slice(i + 1)) { expect(Math.abs(a.pts[0].x - b.pts[0].x)).toBeGreaterThan(20); expect(Math.abs(a.label.y - b.label.y)).toBeGreaterThan(28); } expect(a.label.x - (a.anchor === "end" ? 6 * a.title.length : 0)).toBeGreaterThan(0); });
    }
  });
  it("moves the name of a counterpoise away from a wire that runs over it", () => {
    let p = design(DESIGNS.find((d) => d.id === "efhw")!, ["40m"]);
    for (let i = 0; i < 2; i++) p = followFeed(p, duplicatePart(p, "wire", "metric").project);
    const s = scene(p), b = s.bars.find((q) => typeOf(p, q.block) === "counterpoise")!, long = 6 * b.title.length, left = b.anchor === "end" ? b.label.x - long : b.label.x;
    sound(p, s);
    for (const w of s.bars.filter((q) => typeOf(p, q.block) === "wire")) for (let f = 0; f <= 1; f += 0.01) { const q = along(w.pts, f); expect(q.x > left + 3 && q.x < left + long - 3 && q.y > b.label.y - 7 && q.y < b.label.y + 14, `${w.title} at ${f}`).toBe(false); }
  });
  it("keeps names apart where elements are close together, and off loops, dishes, and the soil line", () => {
    const wide = (b: Scene["bars"][number]) => 5.6 * Math.max(b.title.length, 0.9 * b.sub.length), of = (b: Scene["bars"][number]) => { const w = wide(b), l = b.anchor === "end" ? b.label.x - w : b.anchor === "middle" ? b.label.x - w / 2 : b.label.x; return { l: l + 3, r: l + w - 3, t: b.label.y - 7, b: b.label.y + 15 }; };
    const made2 = (id: string, band: string) => design(DESIGNS.find((d) => d.id === id)!, [band]);
    const cases: [string, Project][] = [
      ["a long boom", updateBlock(made2("hairpin-yagi", "70cm"), "boom", { length: "1.7 m" })],
      ["a loop with a high corner", updateBlock(made2("delta", "2m"), "south", { height: "20 m" })],
      ["a high far support", updateBlock(made2("efhw", "40m"), "far", { height: "40 m" })],
      ["a gamma match on a beam that points the other way", updateBlock(made2("gamma-yagi", "10m"), "reflector", { length: "0.5 m" })],
      ["a dish in a loop", addPart(made2("delta", "20m"), "dish", { units: "metric" }).project],
    ];
    for (const [what, p] of cases) {
      const s = scene(p), all = s.bars.filter((b) => b.title && !["mast", "tree", "building", "anchor"].includes(typeOf(p, b.block)!));
      all.forEach((a, i) => {
        const x = of(a);
        expect(x.b <= s.ground + 1 || x.t >= s.ground - 1, `${what}: ${a.title} on the soil line`).toBe(true);
        for (const b of all.slice(i + 1)) { const y = of(b); expect(x.l < y.r && y.l < x.r && x.t < y.b && y.t < x.b, `${what}: ${a.title} on ${b.title}`).toBe(false); }
        for (const { tag } of s.pins) if (tag) { const w = 5 * tag.text.length, l = tag.anchor === "end" ? tag.x - w : tag.x; expect(x.l < l + w && l < x.r && x.t < tag.y && tag.y - 7 < x.b, `${what}: ${a.title} on ${tag.text}`).toBe(false); }
      });
    }
  });
  it("has room for the size of a feedhorn without a dish", () => {
    for (const heading of [0, 90, 180, 215]) for (const kind of ["round", "rect", "known"]) for (const w of [430, 660]) {
      const two = design(DESIGNS.find((d) => d.id === "dipole")!, ["40m"]), p = addPart(duplicatePart(two, "mast", "metric").project, "horn", { units: "metric" }), q = updateBlock(p.project, p.id, { heading: `${heading} deg`, tilt: "12 deg", kind }), s = scene(q, { w, h: 660 }), b = s.bars.find((x) => x.block === p.id)!, long = 5.4 * Math.max(b.sub.length, b.title.length), l = b.anchor === "end" ? b.label.x - long : b.label.x;
      expect(l, `${heading}° ${b.sub}`).toBeGreaterThan(0); expect(l + long, `${heading}° ${b.sub}`).toBeLessThan(s.width);
    }
  });
  it("keeps names of booms and terminals clear of lines and of the soil", () => {
    const text = (t: { x: number; y: number }, w: number, anchor: string) => ({ l: anchor === "end" ? t.x - w : anchor === "middle" ? t.x - w / 2 : t.x, r: anchor === "end" ? t.x : anchor === "middle" ? t.x + w / 2 : t.x + w });
    const moxon = design(DESIGNS.find((d) => d.id === "moxon")!, ["2m"]), p = followFeed(moxon, duplicatePart(moxon, "boom", "metric").project), s = scene(p), free = s.bars.find((b) => typeOf(p, b.block) === "boom" && b.block !== "boom")!, at = text(free.label, 5.5 * free.sub.length, free.anchor);
    sound(p, s);
    for (const l of s.lines) for (const q of trace(curve(l.a, l.b))) expect(q.x > at.l && q.x < at.r && q.y > free.label.y - 8 && q.y < free.label.y + 16, `line ${l.index} through ${free.title}`).toBe(false);
    const v = design(DESIGNS.find((d) => d.id === "inverted-v")!, ["20m"]), low = scene(updateBlock(v, "driven", { mount: { on: "mast", at: "1 m" } }));
    for (const { tag } of low.pins) if (tag) expect(tag.y - 8 >= low.ground - 1 || tag.y + 2 <= low.ground + 1, tag.text).toBe(true);
    const plain = removeLine(design(DESIGNS.find((d) => d.id === "ground-plane")!, ["2m"]), "coax.antenna.pin", "vertical.base"), shunt = addPart(plain, "gamma", { units: "metric" }).project;
    sound(shunt, scene(shunt));
  });
  it("has room for a counterpoise or radials at the end of a dipole", () => {
    for (const id of ["dipole", "inverted-v"]) for (const at of ["0%", "20%", "100%"]) for (const type of ["counterpoise", "radials"] as const) for (const w of [420, 660, 1000]) {
      const p = design(DESIGNS.find((d) => d.id === id)!, ["20m"]), host = p.blocks.find((b) => b.type === "element")!.id;
      const q: Project = { ...p, blocks: [...p.blocks, { id: "extra", type, name: "Something with a name", length: "5 m", ...(type === "radials" ? { count: "4", placement: "raised" } : {}), mount: { on: host, at } }] }, s = scene(q, { w, h: 660 });
      sound(q, s);
      for (const b of [...s.bars, ...s.fans]) if (b.block === "extra") { const long = 5.6 * Math.max(b.title.length, b.sub.length), l = b.anchor === "end" ? b.label.x - long : b.anchor === "middle" ? b.label.x - long / 2 : b.label.x; expect(l, `${id}, ${type} at ${at}, ${w}`).toBeGreaterThan(-1); expect(l + long, `${id}, ${type} at ${at}, ${w}`).toBeLessThan(s.width + 1); }
    }
  });
  it("writes the inductance of an L network like the rest of the app", () => {
    const says = (band: string) => { const p = design(DESIGNS.find((d) => d.id === "tee-top")!, [band]); return scene(p).boxes.find((b) => b.kind === "elec" && /pF/.test(b.sub))!.sub; };
    expect(says("80m")).toMatch(/^[\d.]+ µH, \d+ pF$/); expect(says("1.2cm")).toBe("1.3 nH, 0.0642 pF");
  });
  it("keeps the names of booms inside the drawing if there are several on a mast", () => {
    for (const id of ["yagi", "moxon", "gamma-yagi"]) for (const band of ["20m", "33cm", "3cm"]) for (const w of [420, 660, 850]) { const p = duplicatePart(design(DESIGNS.find((d) => d.id === id)!, [band]), "boom").project; sound(p, scene(p, { w, h: 660 })); }
  });
  it("keeps the names of terminals inside the drawing wherever an element is fed", () => {
    for (const st of STARTERS) for (const b of st.project.blocks) if (b.type === "element" && b.fed && b.orientation !== "upright") {
      for (const feed of ["0%", "2%", "10%", "30%", "70%", "90%", "98%", "100%"]) for (const w of [380, 560, 850]) { const p = followFeed(st.project, updateBlock(st.project, b.id, { feed })); sound(p, scene(p, { w, h: 700 })); }
    }
  });
  it("shows an element past the end of its boom, names a feedpoint beside a mast, and keeps the name of a tiny element off the boom", () => {
    const beam = STARTERS.find((s) => s.id === "yagi")!.project, but = (id: string, patch: Record<string, unknown>, at?: string) => ({ ...beam, blocks: beam.blocks.map((b) => (b.id === id ? { ...b, ...patch, ...(at ? { mount: { ...b.mount!, at } } : {}) } : b)) });
    for (const at of ["7 m", "900 m", "-4 m"]) for (const w of [500, 660, 1100]) {
      const p = but("director", {}, at), s = scene(p, { w, h: 660 }), b = s.bars.find((x) => x.block === "director")!, wide = Math.max(b.title.length * 6.8, b.sub.length * 5.8) / 2;
      sound(p, s); expect(b.label.x - wide, at).toBeGreaterThan(0); expect(b.label.x + wide, at).toBeLessThan(s.width);
    }
    for (const at of ["0.5 m", "1.2 m", "1.8 m", "2.1 m", "2.4 m", "2.6 m", "3 m", "3.6 m"]) for (const direction of ["horizontal", "vertical"]) {
      const near = scene(but("driven", { direction }, at)), post = near.bars.find((b) => b.block === "mast")!.pts[0].x, plug = near.plugs.find((q) => q.block === "driven")!, tags = near.pins.flatMap((q) => (q.block === "driven" ? q.tag ?? [] : []));
      expect(tags.map((t) => t.text).join(", ")).toBe("arm 1, arm 2");
      for (const { x, text, anchor } of tags) { const w = text.length * 5.4, l = anchor === "end" ? x - w : x; expect(l > post + 4 || l + w < post - 4, `${at} ${direction}`).toBe(true); expect(l > plug.left + plug.w - 9 || l + w < plug.left + 9 || direction === "horizontal").toBe(true); }
    }
    const flat = scene({ ...STARTERS.find((s) => s.id === "dipole")!.project, blocks: STARTERS.find((s) => s.id === "dipole")!.project.blocks.map((b) => (b.id === "mast" ? { ...b, height: "0 m" } : b)) }).bars.find((b) => b.kind === "metal")!;
    expect(new Set(flat.pts.map((q) => Math.round(q.y))).size).toBe(1); // straight, also on the ground
    const tiny = scene(but("driven", { length: "10 mm" })), d = tiny.bars.find((b) => b.block === "driven")!; expect(d.label.y + 13).toBeLessThan(d.at!.y - 12);
  });
  it("keeps names, boxes, and connectors apart, whatever is added in whichever order", () => {
    let seed = 11; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, bad: string[] = [];
    const some = ["mast", "mast", "driven", "vertical", "wire", "boom", "parasitic", "radials", "feedline", "radio", "transformer", "tree", "building", "anchor", "coil", "choke", "remote-tuner", "network", "stub", "tuner", "gamma", "counterpoise"] as const, once = ["radio", "coil", "gamma", "stub", "boom"];
    for (let n = 0; n < 400; n++) {
      let p: Project = { ...emptyProject(), bands: [["20m", "2m", "40m"][n % 3]] }; const parts: string[] = [];
      for (let k = 0; k < 2 + n % 7; k++) { const id = some[Math.floor(rnd() * some.length)]; if (once.includes(id) && parts.includes(id)) continue; p = addPart(p, id).project; parts.push(id); }
      const s = scene(p, [{ w: 660, h: 660 }, { w: 420, h: 640 }, { w: 900, h: 560 }][n % 3]);
      type Rect = { id: string; l: number; r: number; t: number; b: number };
      const text = (id: string, x: number, y: number, w: number, anchor: string, up: number, down: number): Rect => { const l = anchor === "start" ? x : anchor === "end" ? x - w : x - w / 2; return { id, l, r: l + w, t: y - up, b: y + down }; };
      const names = [...s.bars.filter((b) => b.title).map((b) => text(b.block, b.label.x, b.label.y, Math.max(b.title.length * 6.4, b.sub.length * 5.4), b.anchor, 10, 16)), ...s.fans.map((f) => text(f.block, f.label.x, f.label.y, Math.max(f.title.length * 6.4, f.sub.length * 5.4), f.anchor, 10, 16))];
      const all = [...names, ...s.boxes.filter((b) => p.blocks.find((q) => q.id === b.block)!.type !== "choke" || b.loose).map((b) => ({ id: b.block, l: b.x, r: b.x + b.w, t: b.y, b: b.y + b.h })), ...s.plugs.map((q) => ({ id: q.block, l: q.left, r: q.left + q.w, t: q.top, b: q.top + q.h }))];
      all.forEach((a, i) => { for (const b of all.slice(i + 1)) if (a.id !== b.id && Math.min(Math.min(a.r, b.r) - Math.max(a.l, b.l), Math.min(a.b, b.b) - Math.max(a.t, b.t)) > 3) bad.push(`${parts}: ${a.id} on ${b.id}`); });
    }
    expect(bad).toEqual([]);
  });
  it("has room for the names of connectors at its edges, also of boxes that were moved there", () => {
    const row = (["feedline", "transformer", "tuner", "feedline", "network"] as const).reduce((p, id) => addPart(p, id).project, emptyProject()), ids = row.blocks.map((b) => b.id);
    const ring = { ...row, wires: ids.map((id, i): [string, string] => [`${id}.radio.pin`, `${ids[(i + 1) % ids.length]}.antenna.pin`]) }; // every connector is on a side
    for (const w of [420, 660, 1100]) for (const x of [undefined, -300, 0, 5000]) sound(ring, scene(x === undefined ? ring : { ...ring, canvas: { [ids[1]]: [x, 40] } }, { w, h: 600 }));
  });
  it("keeps chokes off the SWR at the side of their coax", () => {
    const s = scene(["mast", "driven", "transformer", "feedline", "radio", "choke", "choke"].reduce((p, id) => addPart(p, id as "mast").project, emptyProject()));
    const coax = s.boxes.find((b) => b.sides?.radio && s.boxes.some((q) => q.chip && q.x > b.x && q.x < b.x + b.w && q.y > b.y && q.y < b.y + b.h))!, chokes = s.boxes.filter((b) => b.chip);
    const marks = Object.values(coax.sides!).filter((m) => m.turned);
    expect(marks.length).toBeGreaterThan(0); expect(chokes).toHaveLength(2);
    for (const m of marks) for (const q of chokes) expect(m.x + 3 < q.x || m.x - 12 > q.x + q.w).toBe(true);
    for (const q of chokes) expect(q.x + q.w).toBeLessThanOrEqual(coax.x + coax.w - 8);
  });
  it("draws a loose choke and the hairpin of a loose dipole once, among the parts that aren't mounted", () => {
    const s = scene(parseProject(`format: 2\nbands: [20m]\nparts:\n  d: {type: element, length: 10 m, orientation: across, fed: center}\n  h: {type: hairpin, length: 0.4 m}\n  alone: {type: hairpin, length: 0.4 m}\n  k: {type: choke}\n  t: {type: transformer, ratio: "1:1"}\nconnections:\n  - h to d\n  - t.antenna to d\n`));
    for (const id of ["d", "h", "alone", "k"]) expect(s.boxes.filter((b) => b.block === id).map((b) => b.loose), id).toEqual([true]);
    for (const a of s.boxes) for (const b of s.boxes) if (a !== b) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.block} on ${b.block}`).toBe(true);
    expect(s.pins.filter((q) => q.block === "alone")).toHaveLength(2);
  });
  it("keeps names off a coil on a vertical, off a level loop, and off the bay above", () => {
    const of = (parts: string) => scene(parseProject(`format: 2\nbands: [40m]\nparts:\n${parts.trim().split("\n").map((l) => `  ${l.trim()}`).join("\n")}\n`)), text = (b: Scene["bars"][number]) => { const w = Math.max(b.title.length * 6.8, b.sub.length * 5.8), left = b.anchor === "start" ? b.label.x : b.anchor === "end" ? b.label.x - w : b.label.x - w / 2; return { left, right: left + w, top: b.label.y - 11, bottom: b.label.y + 16 }; };
    const coil = of("v: {type: element, on: ground, orientation: upright, length: 8 m, fed: base}\nc: {type: coil, on: v at 50%}"), v = text(coil.bars.find((b) => b.block === "v")!), box = coil.boxes.find((b) => b.block === "c")!;
    expect(v.bottom < box.y || v.top > box.y + box.h || v.left > box.x + box.w).toBe(true);
    const loop = of("a: {type: mast, on: ground, north: 6 m, height: 11 m}\nb: {type: mast, on: ground, north: -6 m, height: 11 m}\nc: {type: mast, on: ground, west: 9 m, height: 11 m}\nw: {type: wire, from: a at top, via: [b at top, c at top], to: w at near, fed: end}").bars.find((b) => b.block === "w")!;
    expect(text(loop).bottom).toBeLessThan(Math.min(...loop.pts.map((q) => q.y)));
    const bays = of("m: {type: mast, on: ground, height: 10 m}\nl: {type: boom, on: m at 6 m, length: 0.6 m}\nh: {type: boom, on: m at 7.6 m, length: 0.6 m}\ne1: {type: element, on: l at end, length: 0.96 m, orientation: upright, fed: center}\ne2: {type: element, on: h at end, length: 0.96 m, orientation: upright, fed: center}").bars.filter((b) => b.block.startsWith("e"));
    for (const a of bays) for (const b of bays) { const t = text(a), xs = b.pts.map((q) => q.x), ys = b.pts.map((q) => q.y); expect(t.left > Math.max(...xs) + 6 || t.right < Math.min(...xs) - 6 || t.bottom < Math.min(...ys) || t.top > Math.max(...ys)).toBe(true); }
  });
  it("keeps names clear of the line of results at the top, also where elements are close together", () => {
    const beam = STARTERS.find((s) => s.id === "yagi")!.project, tight = { ...beam, blocks: beam.blocks.map((b) => (b.id === "driven" ? { ...b, mount: { ...b.mount!, at: "4.9 m" } } : b)) };
    const names = scene(tight, { w: 660, h: 660 }).bars.filter((b) => b.title).map((b) => b.label.y);
    expect(new Set(names.map(Math.round)).size).toBeGreaterThan(2); // one of them has moved up
    for (const p of [tight, ...STARTERS.map((s) => s.project)]) for (const b of scene(p, { w: 660, h: 660 }).bars) if (b.title) expect(b.label.y, `${p.name}, ${b.title}`).toBeGreaterThanOrEqual(33);
    // The second line on the right is lower. Nothing at that end comes up to it.
    const posts = ["tree", "building"].map((type) => parseProject(`format: 2\nbands: [20m]\nparts:\n  a: {type: ${type}, on: ground, height: 12 m}\n  b: {type: ${type}, on: ground, north: 11 m, height: 12 m}\n  w: {type: wire, from: a at top, to: b at top, set by: supports}\n`));
    for (const p of [tight, ...STARTERS.map((s) => s.project), ...posts]) for (const w of [500, 660, 1100]) {
      const s = scene(p, { w, h: 660 }), left = s.width - 134;
      for (const b of s.bars) {
        const wide = Math.max(b.title.length * 6.8, b.sub.length * 5.8), to = b.label.x + (b.anchor === "start" ? wide : b.anchor === "middle" ? wide / 2 : 0);
        if (b.title && to > left) expect(b.label.y - 11, `${p.name}, ${b.title}, ${w}`).toBeGreaterThan(38);
        for (const q of [...(b.drawn ?? b.pts), ...(b.limbs ?? []).flat()]) if (q.x > left) expect(q.y - b.width / 2, `${p.name}, ${b.title}, ${w}`).toBeGreaterThan(38);
      }
    }
  });
  it("has a free place for the losses in the ground and in the feedline", () => {
    for (const { id, project: p } of STARTERS) {
      const s = scene(p, { w: 900, h: 660 });
      for (const { x, y } of [s.soil, s.feed]) for (const l of s.lines) if (Math.min(l.a.y, l.b.y) < y && Math.max(l.a.y, l.b.y) > y) expect(Math.max(l.a.x, l.b.x) < x - 142 || Math.min(l.a.x, l.b.x) > x, `${id}, lines`).toBe(true);
      expect(s.feed.y).toBeGreaterThan(s.zones[1].top); for (const b of s.boxes) expect(b.y > s.feed.y + 4 || b.y + b.h < s.zones[1].top || b.x > s.feed.x || b.x + b.w < s.feed.x - 142, `${id}, ${b.title}`).toBe(true);
      const right = s.soil.x, left = right - 160;
      for (const f of s.fans.filter((x) => x.at.y > s.ground - 12)) for (const q of f.spread) expect(q.x < left || q.x > right, `${id}, radials`).toBe(true);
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

describe("parallel connections", () => {
  /** Two dipoles, and whatever comes below them. */
  const station = (parts: string, lines: string[]) => parseProject(`
format: 2
name: Test
bands: [20m]
parts:
  mastA: {type: mast, on: ground, height: 10 m}
  mastB: {type: mast, on: ground, north: 25 m, height: 10 m}
  a: {type: element, on: mastA at top, length: 10 m, fed: center}
  b: {type: element, on: mastB at top, length: 10 m, fed: center}
  radio: {type: radio}
${parts.trim().split("\n").map((l) => `  ${l.trim()}`).join("\n")}
connections:
${lines.map((l) => `  - ${l}`).join("\n")}
`);
  it("draws the trunk of a tree and the roof of a building away from the antenna, with a branch for each thing that hangs there", () => {
    const of = (parts: string) => parseProject(`format: 2\nbands: [40m]\nparts:\n${parts}`), bar = (s: Scene, id: string) => s.bars.find((b) => b.block === id)!;
    const s = scene(of("  oak: {type: tree, on: ground, height: 12 m}\n  house: {type: building, on: ground, north: 20 m, height: 6 m}\n  w: {type: wire, from: oak at top, to: house at top, set by: supports}\n  v: {type: wire, from: oak at 7 m, to: house at top, set by: supports}\n"));
    const [oak, house, w] = ["oak", "house", "w"].map((id) => bar(s, id)), tip = oak.pts[1], corner = house.pts[1];
    expect(oak.drawn![0].x).toBeLessThan(oak.pts[0].x); expect(oak.limbs).toHaveLength(2);
    expect(oak.limbs!.at(-1)![1]).toEqual(tip); expect(oak.limbs!.at(-1)![0]).toMatchObject({ x: oak.drawn![0].x });
    expect(Math.hypot(w.pts[0].x - tip.x, w.pts[0].y - tip.y)).toBeLessThan(8); // nothing else hangs there
    expect(house.drawn![1]).toEqual(corner); const ridge = house.drawn![2]; expect(ridge.x - corner.x).toBeGreaterThan(20); expect(corner.y - ridge.y).toBeCloseTo(ridge.x - corner.x, 6); // 45 degrees
    // A part can be dropped on the trunk as well as at the end of a branch.
    for (const x of [oak.drawn![0].x, oak.pts[0].x]) { const hit = nearest(oak, { x, y: tip.y }); expect(hit.away).toBeLessThan(1); expect(hit.metres).toBeCloseTo(12, 3); }
    expect(nearest(oak, { x: oak.drawn![0].x - 50, y: tip.y }).away).toBeCloseTo(50, 3);
  });
  it("shows a folded dipole as two conductors", () => {
    const p = STARTERS.find((x) => x.id === "folded")!.project, bar = (q: Project) => scene(q).bars.find((b) => b.block === "driven")!;
    expect(bar(p)).toMatchObject({ hollow: true, title: "Folded dipole" }); expect(bar(p).sub).toMatch(/, folded$/);
    const single = bar(updateBlock(p, "driven", { folded: false })); expect(single.hollow).toBeUndefined(); expect(single.title).toBe("Dipole");
  });
  it("draws every design with any one of its lines missing", () => {
    for (const { project: q } of STARTERS) for (let i = 0; i < q.wires.length; i++) for (const only of [false, true]) {
      const p = { ...q, wires: only ? [q.wires[i]] : q.wires.filter((_, k) => k !== i) };
      expect(() => scene(p), `${q.name}, ${only ? "only" : "without"} ${q.wires[i].join(" to ")}`).not.toThrow();
    }
  });
  it("draws whatever comes of adding, connecting, and removing things at random", () => {
    let seed = 1;
    const any = <T>(list: T[]): T => { seed = (seed * 48271) % 2147483647; return list[seed % list.length]; };
    for (let run = 0; run < Number(process.env.RUNS ?? 60); run++) {
      let p: Project = any([true, false]) ? { ...emptyProject(), bands: ["20m"] } : any(STARTERS).project;
      const did = [p.name];
      for (let k = 0; k < 14; k++) {
        const what = any(["add", "add", "connect", "connect", "connect", "remove", "cut"]), all = p.blocks.flatMap((b) => terminalsOf(b, p).map((t) => t.ref)), one = all.length ? any(all) : "", other = all.length ? any(all) : "";
        did.push(what === "connect" ? `${one} to ${other}` : what);
        if (what === "add") { const rails = p.blocks.filter((b) => ["mast", "tree", "building", "boom", "element", "wire"].includes(b.type)); p = addPart(p, any(PARTS).id, rails.length && any([true, false]) ? { target: { on: any(rails).id, at: any(["0 m", "1 m", "3 m"]) } } : {}).project; }
        else if (what === "connect" && one && canConnect(p, one, other)) p = connect(p, one, other);
        else if (what === "remove" && p.blocks.length > 3) p = removeBlock(p, any(p.blocks).id);
        else if (what === "cut" && p.wires.length) { const w = any(p.wires); p = { ...p, wires: p.wires.filter((x) => x !== w) }; }
        expect(() => scene(p), did.join("; ")).not.toThrow();
      }
    }
  });
  it("keeps small boxes and the names of radials inside, also at the left edge", () => {
    const beam = updateBlock(design(DESIGNS.find((d) => d.id === "gamma-yagi")!, ["2m"]), "driven", { mount: { on: "boom", at: "0 m" } });
    for (const part of ["resistor", "coil", "trap"] as const) for (const at of ["end1", "10%"]) for (const w of [360, 660]) { const { project, id } = addPart(beam, part, { target: { on: "driven", at } }), s = scene(project, { w, h: 660 }); sound(project, s); expect(s.boxes.some((b) => b.block === id), part).toBe(true); }
    // Two stubs at the radials leave no free place for their name.
    let p = updateBlock(design(DESIGNS.find((d) => d.id === "vertical")!, ["2m"]), "radials", { count: "116" });
    for (const part of ["hairpin", "stub"] as const) p = addPart(p, part).project;
    p = addPart(connect(p, "radio.antenna.pin", "stub2.across.shield"), "stub").project;
    for (const w of [480, 680, 760]) sound(p, scene(p, { w, h: 500 }));
    // A stub hangs to the left of the first box.
    let q = addPart(design(DESIGNS.find((d) => d.id === "remote-tuner")!, ["20m"]), "transformer").project; for (const [a, b] of [["wire.near", "radio.antenna.shield"], ["coax.radio.pin", "wire.far"]]) q = connect(q, a, b);
    q = connect(addPart(q, "stub").project, "stub.across.pin", "tuner.antenna.pin"); for (const w of [480, 680]) sound(q, scene(q, { w, h: 500 }));
  });

  /** A few antennas with coils and traps: on each arm of a dipole, a bent dipole, a vertical, and the elements of a beam. */
  const loaded = (): [string, Project][] => {
    const put = (id: string, bands: string[], spots: [string, string][], part: "trap" | "coil" | "linear" = "trap") => spots.reduce((p, [on, at]) => addPart(p, part, { target: { on, at } }).project, design(DESIGNS.find((d) => d.id === id)!, bands));
    const arms = (id: string, at: number[]) => at.flatMap((f): [string, string][] => [[id, `${50 - f}%`], [id, `${50 + f}%`]]), beam = ["reflector", "driven", "director"];
    return [
      ["trap dipole", put("dipole", ["40m"], arms("dipole", [20, 34]))], ["trap inverted V", put("inverted-v", ["80m"], arms("dipole", [20]))], ["trap vertical", put("vertical", ["40m"], [["vertical", "35%"], ["vertical", "60%"]])],
      ["tribander", put("yagi", ["20m"], beam.flatMap((id) => arms(id, [22, 34])))], ["tribander with a gamma match", put("gamma-yagi", ["20m"], beam.flatMap((id) => arms(id, [30])))],
      ["short Yagi", put("hairpin-yagi", ["20m"], beam.flatMap((id) => arms(id, [25])), "coil")], ["Moxon", put("moxon", ["20m"], arms("driven", [20]), "linear")],
      ["loaded reflector", put("hairpin-yagi", ["20m"], [["reflector", "10%"]], "linear")], ["loaded reflector, far side", put("gamma-yagi", ["20m"], [["reflector", "90%"]], "linear")], ["loaded dipole", put("dipole", ["20m"], [["dipole", "10%"]], "linear")],
    ];
  };
  const wide = (text: string, each: number) => text.length * each;
  /** Everything that is written or drawn, with the part it belongs to. */
  const things = (s: Scene) => {
    const line = (x: number, y: number, w: number, anchor: string) => ({ l: anchor === "start" ? x : anchor === "end" ? x - w : x - w / 2, t: y - 9, w, h: 11 });
    return [
      ...s.bars.filter((b) => b.title).flatMap((b) => [{ who: b.block, what: b.title, ...line(b.label.x, b.label.y, wide(b.title, 6), b.anchor) }, { who: b.block, what: b.sub, ...line(b.label.x, b.label.y + 15, wide(b.sub, 5.2), b.anchor) }]),
      ...s.fans.flatMap((f) => [{ who: f.block, what: f.title, ...line(f.label.x, f.label.y, wide(f.title, 6), f.anchor) }, { who: f.block, what: f.sub, ...line(f.label.x, f.label.y + 15, wide(f.sub, 5.2), f.anchor) }]),
      ...s.pins.flatMap(({ block, tag }) => (tag ? [{ who: block, what: tag.text, ...line(tag.x, tag.y, wide(tag.text, 5), tag.anchor) }] : [])), ...s.plugs.map((q) => ({ who: q.block, what: "connector", l: q.left, t: q.top, w: q.w, h: q.h })),
      ...s.boxes.flatMap((b) => [{ who: b.block, what: "box", l: b.x, t: b.y, w: b.w, h: b.h }, ...(b.note ? [{ who: b.block, what: "text", ...line(b.note.x, b.note.y, wide(b.sub, 5.4) + 6 + wide(b.readings?.[0] ?? "", 5.2), b.note.anchor) }]
        : [])]),
    ];
  };
  it("keeps coils and traps, and what they read, clear of each other and of every name", () => {
    for (const [title, p] of loaded()) for (const room of [{ w: 660, h: 660 }, { w: 830, h: 780 }, { w: 1200, h: 900 }, { w: 420, h: 520 }]) {
      const ids = p.blocks.filter((b) => b.type === "load").map((b) => b.id), read = Object.fromEntries(ids.map((id) => [id, ["210 V, 0.2 W lost"]])), s = scene(p, room, read), before = scene(p, room);
      sound(p, s); expect(before.boxes.map((b) => [b.x, b.y])).toEqual(s.boxes.map((b) => [b.x, b.y])); // nothing moves when the results arrive
      const all = things(s), own = all.filter((q) => ids.includes(q.who));
      for (const a of own) for (const b of all) if (a !== b && a.who !== b.who) expect(a.l + a.w <= b.l || b.l + b.w <= a.l || a.t + a.h <= b.t || b.t + b.h <= a.t, `${title}, ${room.w} wide: ${a.who} (${a.what}) and ${b.who} (${b.what})`).toBe(true);
      for (const a of own) { expect(a.l, title).toBeGreaterThan(2); expect(a.l + a.w, title).toBeLessThan(s.width - 2); }
    }
  });
  const fed = (part: string, by: string) => [`${part}.antenna.pin to ${by}.arm1`, `${part}.antenna.shield to ${by}.arm2`];
  const at = (s: Scene, id: string) => s.boxes.find((b) => b.block === id)!;
  const apart = (s: Scene) => { const all = s.boxes.filter((b) => !b.chip); for (const x of all) for (const y of all) if (x !== y) expect(x.x + x.w <= y.x || y.x + y.w <= x.x || x.y + x.h <= y.y || y.y + y.h <= x.y, `${x.block} and ${y.block}`).toBe(true); };
  /** Points along a line as it is drawn. */
  const clear = (s: Scene, ids: string[]) => { for (const l of s.lines) for (const q of trace(curve(l.a, l.b))) for (const id of ids) { const b = at(s, id); expect(q.x < b.x + 2 || q.x > b.x + b.w - 2 || q.y < b.y + 2 || q.y > b.y + b.h - 2, `line ${l.index} doesn't cross ${id}`).toBe(true); } };

  it("stacks two lines that meet sideways, and runs the lower one's cable around the upper one", () => {
    const p = station("two: {type: feedline, length: 9 m}\none: {type: feedline, length: 5 m}\ntuner: {type: tuner, place: remote}\ncoax: {type: feedline}", [...fed("one", "a"), ...fed("two", "b"), "one.radio to tuner.antenna", "two.radio to tuner.antenna", "coax.antenna to tuner.radio", "coax.radio to radio.antenna"]);
    for (const w of [420, 660, 1500]) {
      const s = scene(p, { w, h: 700 }), [one, two, tuner, coax] = ["one", "two", "tuner", "coax"].map((id) => at(s, id));
      sound(p, s); apart(s); clear(s, ["one", "two", "tuner", "coax", "radio"]);
      expect(two.x).toBe(one.x); expect(two.y).toBeGreaterThan(one.y + one.h); // in the order of the antennas, not of the file
      expect(tuner.y).toBe(one.y); expect(tuner.x).toBeGreaterThan(one.x + one.w); expect(coax.x).toBeGreaterThan(tuner.x + tuner.w);
    }
  });
  it("puts cables side by side that only go down, with the radio between them", () => {
    const p = station("two: {type: feedline}\none: {type: feedline}", [...fed("one", "a"), ...fed("two", "b"), "one.radio to radio.antenna", "two.radio to radio.antenna"]), s = scene(p, { w: 900, h: 700 }), [one, two, radio] = ["one", "two", "radio"].map((id) => at(s, id));
    sound(p, s); apart(s); clear(s, ["one", "two", "radio"]);
    expect(two.y).toBe(one.y); expect(two.x).toBeGreaterThan(one.x + one.w);
    expect(radio.x + radio.w / 2).toBeCloseTo((one.x + one.w / 2 + two.x + two.w / 2) / 2, 3);
  });
  it("does the same for two cables from one feedpoint, and for lines that split and go down", () => {
    const twin = station("one: {type: feedline}\ntwo: {type: feedline}", [...fed("one", "a"), "two.antenna to one.antenna", "one.radio to radio.antenna", "two.radio to radio.antenna"]), s = scene(twin, { w: 900, h: 700 });
    sound(twin, s); apart(s); expect(at(s, "two").y).toBe(at(s, "one").y);
    const split = station("balun: {type: transformer}\none: {type: feedline}\ntwo: {type: feedline}", [...fed("balun", "a"), "one.antenna to balun.radio", "two.antenna to balun.radio", "one.radio to radio.antenna", "two.radio to radio.antenna"]), t = scene(split, { w: 900, h: 700 });
    sound(split, t); apart(t); clear(t, ["balun", "one", "two", "radio"]);
    expect(at(t, "two").x).toBe(at(t, "one").x); expect(at(t, "two").y).toBeGreaterThan(at(t, "one").y);
  });
  it("draws connections that make no sense, such as a ring", () => {
    const p = station("one: {type: feedline}\ntwo: {type: feedline}\nthree: {type: feedline}", ["one.radio to two.antenna", "two.radio to three.antenna", "three.radio to one.antenna"]), s = scene(p);
    sound(p, s); apart(s);
  });
  it("hangs a stub below the line it is on, without running its cable behind a box", () => {
    const p = station("one: {type: feedline}\nstub: {type: shorted stub}\ntwo: {type: feedline}", [...fed("one", "a"), "two.antenna to one.radio", "stub.across to one.radio", "two.radio to radio.antenna"]), s = scene(p, { w: 900, h: 700 });
    sound(p, s); apart(s); clear(s, ["one", "two", "stub", "radio"]);
    expect(at(s, "stub").y).toBeGreaterThan(at(s, "one").y + at(s, "one").h);
  });
  it("leaves the text of a box clear of the SWR on its sides", () => {
    for (const { project: p } of STARTERS) for (const b of scene(p).boxes) for (const m of Object.values(b.sides ?? {})) {
      const t = b.text!, baseline = t.y; // the first line; a turned mark is 9 wide and about 55 tall
      if (m.turned) expect(m.x < t.x || m.x - 9 > t.x + t.w - 6, b.block).toBe(true);
      else expect(m.y < baseline - 11 || m.y - 9 > baseline + 33, b.block).toBe(true);
    }
  });
});

describe("connections that are crossed or the wrong way around", () => {
  const wired = (parts: string[], lines: string[]) => parseProject(`format: 2\nbands: [20m]\nparts:\n  mast: {type: mast, on: ground, height: 10 m}\n  dipole: {type: element, on: mast at top, orientation: across, length: 9.9 m, fed: center}
${["coax: {type: feedline, length: 20 m}", ...parts, "radio: {type: radio}"].map((x) => `  ${x}`).join("\n")}\nconnections:\n${lines.map((x) => `  - ${x}`).join("\n")}\n`);
  const at = (s: Scene, ref: string) => s.pins.find((q) => q.ref === ref)!;

  it("shows a crossed pair as two lines that cross, with every terminal in its usual place", () => {
    for (const [mine, other] of [["coax.radio", "radio.antenna"], ["coax.antenna", "dipole"]]) {
      const [pin, shield] = other === "dipole" ? ["dipole.arm1", "dipole.arm2"] : [`${other}.pin`, `${other}.shield`], rest = other === "dipole" ? "coax.radio to radio.antenna" : "coax.antenna to dipole.feedpoint";
      const p = wired([], [rest, `${mine}.pin to ${shield}`, `${mine}.shield to ${pin}`]), s = scene(p);
      sound(p, s);
      expect(s.lines.filter((l) => l.look === "wire").length).toBeGreaterThanOrEqual(2);
      expect((at(s, `${mine}.pin`).x - at(s, `${mine}.shield`).x) * (at(s, shield).x - at(s, pin).x)).toBeLessThan(0);
    }
  });
  it("keeps both connectors of a part apart, whichever way around it is", () => {
    for (const type of ["{type: transformer, ratio: 4:1}", "{type: L network}", "{type: tuner}", "{type: feedline, length: 3 m}"]) for (const [near, far] of [["antenna", "radio"], ["radio", "antenna"]]) {
      const p = wired([`part: ${type}`], ["coax.antenna to dipole.feedpoint", `coax.radio to part.${near}`, `part.${far} to radio.antenna`]), s = scene(p), plugs = ["antenna", "radio"].map((x) => s.plugs.find((q) => q.ref === `part.${x}`)!);
      sound(p, s);
      expect(Math.hypot(plugs[0].x - plugs[1].x, plugs[0].y - plugs[1].y), `${type}, ${near} first`).toBeGreaterThan(50);
    }
  });
});
