import { describe, expect, it } from "vitest";
import { type Aperture, compile, type DishShape, dist, type HornShape, LIGHT, parseProject, type Project, sub, toward, updateBlock } from "@app/core";
import { Nec2Engine, type Engine } from "@app/engines";
import { addPart, design, duplicatePart, DESIGNS, designMHz, groundOf, hornIssues, removePart } from "@app/parts";
import { dishBeam, fitHorn, hornBeam, Simulator, skyOf, type Update } from "../src/index.ts";

const db = (x: number) => 10 * Math.log10(x), DEG = Math.PI / 180, never = new AbortController().signal;
const dish = (more: Partial<DishShape> = {}): DishShape => ({ diameter: 20, focal: 0.4, offset: false, error: 0, ...more }), can: HornShape = { kind: "round", diameter: 0.76, flare: 0 };
/** All sizes in wavelengths. */
const facing = (tilt: number, more: Partial<Aperture> = {}): Aperture => ({ horn: "h", feed: can, reflector: dish(), at: [0, 0, 100], axis: toward(0, tilt), polarization: "horizontal", swr: 1, ...more });
/** Power through the whole sky, in the units of the pattern: 1 is all of it. */
function total({ grid, power }: ReturnType<typeof skyOf>): number {
  let sum = 0; const turn = (grid.phis - 1) * grid.dPhi === 360 ? grid.phis - 1 : grid.phis;
  for (let p = 0; p < turn; p++) for (let t = 0; t < grid.thetas; t++) {
    const a = t * grid.dTheta * DEG, h = (grid.dTheta * DEG) / 2, low = Math.max(0, a - h), high = Math.min((grid.thetas - 1) * grid.dTheta * DEG, a + h);
    sum += (power[p * grid.thetas + t] * (Math.cos(low) - Math.cos(high)) * grid.dPhi * DEG) / (4 * Math.PI);
  }
  return sum;
}

describe("a dish and its feed", () => {
  it("is as efficient as the formula says for a feed with a known pattern", () => {
    const beam = 2 * Math.acos(Math.sqrt(0.1)); // cos² of the angle is 10 dB down there
    for (const edge of [40, 53, 64, 75, 90]) {
      const a = edge * DEG, s = Math.sin(a / 2), exact = (24 * (s * s + Math.log(Math.cos(a / 2))) ** 2) / Math.tan(a / 2) ** 2;
      const d = dishBeam(dish({ diameter: 200, focal: 1 / (4 * Math.tan(a / 2)), offset: true }), { kind: "known", beam }, 1);
      expect(d.efficiency / exact, `${edge}°`).toBeCloseTo(1, 2); expect(d.spill, `${edge}°`).toBeCloseTo(Math.cos(a) ** 3, 2);
      expect(d.gain / (d.efficiency * (Math.PI * 200) ** 2)).toBeCloseTo(1, 2);
    }
  });
  it("loses gain by a rough surface as Ruze found", () => {
    const flat = dishBeam(dish(), can, 1).gain;
    for (const error of [0.01, 0.03, 0.06]) expect(db(dishBeam(dish({ error }), can, 1).gain / flat), `${error}`).toBeCloseTo(db(Math.exp(-((4 * Math.PI * error) ** 2))), 1);
  });
  it("comes close to what horns and open pipes were measured with", () => {
    expect(db(hornBeam({ kind: "rect", width: 0.78, height: 0.36, flare: 0 }, 1).gain)).toBeCloseTo(6.5, 0);
    const wave = 0.299792 / 10; expect(db(hornBeam({ kind: "rect", width: 0.194, height: 0.144, flare: 0.2925 }, wave).gain)).toBeGreaterThan(21.5); expect(db(hornBeam({ kind: "rect", width: 0.194, height: 0.144, flare: 0.2925 }, wave).gain)).toBeLessThan(23);
  });
  it("finds the size of a feed that no other size beats", () => {
    for (const focal of [0.3, 0.4, 0.6, 0.8]) for (const start of [can, { kind: "rect", width: 1, height: 1, flare: 0 }, { kind: "known", beam: 2 }] as HornShape[]) {
      const best = fitHorn(dish({ focal }), start, 1), got = dishBeam(dish({ focal }), best, 1).efficiency;
      expect(got, `${start.kind}, ${focal}`).toBeGreaterThan(0.6); expect(got).toBeLessThan(0.85);
      for (const k of [0.93, 1.07]) {
        const other: HornShape = best.kind === "known" ? { ...best, beam: Math.min(2.9, best.beam * k) } : best.kind === "round" ? { ...best, diameter: best.diameter * k } : { ...best, width: best.width * k, height: best.height * k };
        expect(dishBeam(dish({ focal }), other, 1).efficiency, `${start.kind}, ${focal}, times ${k}`).toBeLessThan(got + 0.006);
      }
      expect(fitHorn(dish({ focal }), best, 1)).toMatchObject({ kind: start.kind });
    }
  });
});

describe("a rectangular horn", () => {
  it("is an open waveguide at first, and says when it is wide enough for other modes in either direction", () => {
    for (const band of ["23cm", "3cm", "1.2cm", "1mm"]) {
      const p = updateBlock(design(DESIGNS.find((d) => d.id === "dish")!, [band]), "horn", { kind: "rect" }), said = (rest: Record<string, string>) => { const q = updateBlock(p, "horn", rest); return hornIssues(compile(q, { ground: groundOf(q), designMHz: designMHz(q) }), band).map((i) => `${i.code} ${i.prop}`); };
      expect(said({}), band).toEqual([]);
      expect(said({ width: "1.2 * wavelength", height: "0.9 * wavelength" })).toEqual(["horn-modes height"]); expect(said({ width: "1.6 * wavelength" })).toEqual(["horn-modes width"]);
      expect(said({ width: "0.8 * wavelength", height: "0.55 * wavelength" })).toEqual(["horn-modes height"]);
      expect(said({ width: "4 * wavelength", height: "3 * wavelength", flare: "0.01 * wavelength" })).toEqual(["horn-steep flare"]); expect(said({ width: "4 * wavelength", height: "3 * wavelength", flare: "3 * wavelength" })).toEqual([]);
      expect(said({ width: "1.2 * wavelength", height: "0.9 * wavelength", flare: "0.6 * wavelength" })).toEqual([]);
    }
  });
});

describe("a horn that was fitted to its dish", () => {
  it("is never wide enough for other modes", () => {
    for (const kind of ["round", "rect"]) for (const focal of ["0.15", "0.25", "0.3", "0.35", "0.4", "0.5", "0.7", "1"]) for (const band of ["13cm", "3cm"]) {
      const p = [["horn", { kind }], ["dish", { focal }]].reduce((q, [id, set]) => updateBlock(q, id as string, set as Record<string, string>), design(DESIGNS.find((d) => d.id === "dish")!, [band])), see = (q: Project) => compile(q, { ground: groundOf(q), designMHz: designMHz(q) });
      const a = see(p).aperture!, best = fitHorn(a.reflector!, a.feed, 299.792458 / designMHz(p)); if (best.kind === "known") throw new Error("another kind");
      const q = updateBlock(p, "horn", { flare: `${best.flare} m`, ...(best.kind === "round" ? { diameter: `${best.diameter} m` } : { width: `${best.width} m`, height: `${best.height} m` }) });
      expect(hornIssues(see(q), band).map((i) => i.message), `${kind}, f/D ${focal}, ${band}`).toEqual([]);
    }
  });
});

describe("large dishes", () => {
  it("are computed at every size, and quickly enough", () => {
    const wave = 0.03, can: HornShape = { kind: "round", diameter: 0.75 * wave, flare: 0 }; // some sizes failed because of rounding
    for (const n of [23, 41, 95, 163, 186, 300, 330, 358, 375, 392, 605]) { const b = dishBeam({ diameter: n * wave, focal: 0.4, offset: false, error: 0 } as DishShape, can, wave); expect(b.efficiency, `${n} wavelengths`).toBeGreaterThan(0.58); expect(b.efficiency).toBeLessThan(0.66); expect(b.width * n).toBeCloseTo(1.19, 1); }
  });
  it("say so when they are too large", () => {
    const p = design(DESIGNS.find((d) => d.id === "dish")!, ["3cm"]), said = (q: Project) => hornIssues(compile(q, { ground: groundOf(q), designMHz: designMHz(q) }), "3cm").filter((i) => i.level === "error").map((i) => i.message);
    expect(said(p)).toEqual([]); expect(said(updateBlock(p, "dish", { diameter: "28 m" }))).toEqual([]);
    expect(said(updateBlock(p, "dish", { diameter: "300 m" }))).toEqual(["Dish is 10,507 wavelengths wide on 3 cm. The app can only handle up to 1,000."]);
    expect(said(updateBlock(p, "horn", { diameter: "4 m", flare: "20 m" }))).toEqual(["Feedhorn is 140 wavelengths wide on 3 cm. The app can only handle up to 100.", "Feedhorn is 700 wavelengths long on 3 cm. The app can only handle up to 500."]);
  });
});

describe("the sky around a dish or a horn", () => {
  const feeds: [string, Partial<Aperture>][] = [["dish", {}], ["offset dish", { reflector: dish({ offset: true, focal: 0.65 }) }], ["open pipe", { reflector: undefined }], ["horn", { reflector: undefined, feed: { kind: "rect", width: 3, height: 2.2, flare: 4 } }]];
  it("gets all of the power, in any direction and polarization", () => {
    for (const [name, more] of feeds) for (const polarization of ["horizontal", "vertical", "circular"] as const) for (const tilt of [0, 30 * DEG, 90 * DEG])
      expect(total(skyOf(facing(tilt, { ...more, polarization }), { kind: "free" }, LIGHT)), `${name}, ${polarization}, ${tilt / DEG}° up`).toBeCloseTo(1, 1);
  });
  it("has all of it above a perfect ground, and less above soil", () => {
    for (const [name, more] of feeds) for (const tilt of [0, 5 * DEG, 45 * DEG]) {
      expect(total(skyOf(facing(tilt, more), { kind: "perfect" }, LIGHT)), `${name}, ${tilt / DEG}° up`).toBeCloseTo(1, 1);
      const soil = total(skyOf(facing(tilt, more), { kind: "real", er: 13, sigma: 0.005 }, LIGHT)); expect(soil, name).toBeLessThan(1.01); expect(soil, name).toBeGreaterThan(0.6);
    }
  });
  it("is strongest where the dish points, wherever that is", () => {
    for (const [bearing, up] of [[0, 20], [90, 30], [215, 45], [300, 10]]) {
      const { peak } = skyOf(facing(0, { axis: toward(bearing * DEG, up * DEG) }), { kind: "free" }, LIGHT);
      expect(peak!.elevation).toBeCloseTo(up, 0); expect(((peak!.bearing - bearing + 540) % 360) - 180).toBeCloseTo(0, 0);
      expect(db(peak!.gain / dishBeam(dish(), can, 1).gain)).toBeCloseTo(0, 1);
    }
  });
  it("gets up to 6 dB from the ground when it points at the horizon", () => {
    const alone = dishBeam(dish(), can, 1).gain, more = (kind: "horizontal" | "vertical") => db(skyOf(facing(0, { polarization: kind }), { kind: "real", er: 13, sigma: 0.005 }, LIGHT).peak!.gain / alone);
    expect(more("horizontal")).toBeGreaterThan(2.5); expect(more("horizontal")).toBeLessThan(6.1);
    expect(db(skyOf(facing(20 * DEG), { kind: "real", er: 13, sigma: 0.005 }, LIGHT).peak!.gain / alone)).toBeCloseTo(0, 1); // none if it points up
  });
});

describe("a dish in a project", () => {
  const start = (band: string) => design(DESIGNS.find((d) => d.id === "dish")!, [band]), look = (q: Project) => compile(q, { ground: groundOf(q), designMHz: designMHz(q) });
  /** An engine that must not be asked for anything. */
  const idle = Object.assign(Object.create(Nec2Engine.prototype) as Engine, { run: () => { throw new Error("an engine was asked"); } });
  const solve = async (p: Project, band = p.bands[0], sim = new Simulator(idle)) => { let last: Update | undefined; await sim.solve({ project: p, band, quality: "fine" }, (u) => { last = u; }, never); return last!; };
  it("has the gain of a dish of its size, and the SWR of its horn at the end of the coax", async () => {
    for (const [band, gain] of [["23cm", 30], ["3cm", 34]] as const) {
      const p = start(band), { answer, issues } = await solve(p), f = answer!.focus!;
      expect(issues.filter((i) => i.level !== "info")).toEqual([]);
      expect(f.figures.gain - (f.losses.find((l) => l.kind === "part") ? db(f.figures.radiated) : 0), band).toBeCloseTo(gain, 0);
      expect(answer!.points).toHaveLength(21); expect(f.swr).toBeLessThan(1.21); expect(f.swr).toBeGreaterThan(1.05);
      expect(f.losses.reduce((n, l) => n + l.watts, 0) / f.power).toBeCloseTo(1, 2); expect(f.losses.find((l) => l.kind === "error")).toBeUndefined();
    }
  });
  it("says what keeps it from working", () => {
    const p = start("3cm"), codes = (q: Project, band = "3cm") => [...look(q).issues, ...hornIssues(look(q), band)].filter((i) => i.level !== "info").map((i) => i.code);
    expect(codes(p)).toEqual([]);
    const thin = updateBlock(p, "horn", { diameter: "14 mm" }), [cut] = hornIssues(look(thin), "3cm"); expect(cut.code).toBe("horn-cutoff"); expect(codes(cut.fixes[0].apply(thin))).toEqual([]);
    expect(codes(p, "70cm")).toEqual(["horn-cutoff", "small-dish"]); // both only work on the band they were made for
    expect(codes(p, "1.2cm")).toEqual(["horn-modes"]); expect(codes(updateBlock(p, "horn", { flare: "20 mm" }), "1.2cm")).toEqual([]); // a pipe that is too wide
    const bare = removePart(p, "horn"), missing = look(bare).issues.find((i) => i.code === "no-feedhorn")!; expect(look(missing.fixes[0].apply(bare)).issues.some((i) => i.code === "no-feedhorn")).toBe(false);
    const two = parseProject(`format: 2\nbands: [3cm]\nground: free space\nparts:\n  mast: {type: mast, on: ground, height: 5 m}\n  horn: {type: feedhorn, on: mast at top}\n  wire: {type: element, on: mast at 4 m, orientation: across, length: 14 mm, diameter: 1 mm, fed: center}\n  radio: {type: radio}\nconnections:\n  - radio.antenna to horn.feedpoint\n`);
    expect(look(two).issues.map((i) => i.code)).toContain("left-aside"); expect(look(two).aperture?.dish).toBeUndefined();
  });
  it("gets its feed at the focus, connected, however the two are added", () => {
    const base = parseProject("format: 2\nbands: [3cm]\nparts:\n  mast: {type: mast, on: ground, height: 5 m}\n  coax: {type: feedline, length: 1 m, cable: LMR-400}\n  radio: {type: radio}\nconnections:\n  - coax.radio to radio.antenna\n");
    const one = addPart(base, "dish"), two = addPart(one.project, "horn"), horn = two.project.blocks.find((b) => b.id === two.id)!;
    expect(horn.mount).toEqual({ on: one.id, at: "focus" });
    const c = compile(two.project, { ground: groundOf(two.project), designMHz: designMHz(two.project) }); expect(c.aperture).toMatchObject({ horn: two.id, dish: one.id }); expect(c.issues.filter((i) => i.level === "error")).toEqual([]);
    const [middle, focus] = c.rails[one.id].points, [back, mouth] = c.rails[two.id].points; expect(dist(mouth, focus)).toBeLessThan(1e-9); expect(dist(back, middle)).toBeGreaterThan(dist(mouth, middle)); expect(sub(mouth, middle)[0]).toBeGreaterThan(0);
    expect(c.outlines.map((o) => o.block)).toEqual([one.id, two.id]); expect(c.outlines.flatMap((o) => o.lines.flat(2)).every(Number.isFinite)).toBe(true);
    // Every point of the surface is as far from the focus as the wave front needs: that is what makes it a mirror.
    for (const kind of ["prime", "offset"]) {
      const q = updateBlock(two.project, one.id, { kind, tilt: "20 deg", heading: "70 deg" }), r = compile(q, { ground: groundOf(q), designMHz: designMHz(q) }), at = r.rails[one.id], rim = r.outlines[0].lines.slice(0, 64).flat();
      const way = rim.map((s) => dist(s, at.points[1]) - sub(s, at.points[0]).reduce((n, v, i) => n + v * at.axis[i], 0)); expect(Math.max(...way) - Math.min(...way), kind).toBeLessThan(1e-9);
    }
  });
  it("can be copied, and a horn never ends up beside the focus", () => {
    const p = start("3cm"), horn = duplicatePart(p, "horn"); expect(horn.project.blocks.find((b) => b.id === horn.id)!.mount).toBeUndefined();
    const dish = duplicatePart(p, "dish"), both = duplicatePart(dish.project, "horn"), c = look(both.project); expect(both.project.blocks.find((b) => b.id === both.id)!.mount).toEqual({ on: dish.id, at: "focus" });
    expect(dist(c.places[both.id], c.rails[dish.id].points[1])).toBe(0); expect(c.aperture!.horn).toBe("horn"); expect(c.ok).toBe(true); expect(c.issues.map((i) => i.message)).toEqual(["Feedhorn 2 isn't connected, so it does nothing."]);
    const off = look(updateBlock(p, "horn", { mount: { on: "dish", at: "5 cm" } })); expect(off.places.horn).toEqual(look(p).places.horn);
  });
  it("takes a loose horn, whichever of the two comes first", () => {
    const o = { ground: { kind: "free" } as const, designMHz: 10250 }, bare = { ...start("3cm"), blocks: [] };
    const horn = addPart(bare, "horn"), both = addPart(horn.project, "dish"); expect(both.project.blocks.find((b) => b.id === horn.id)!.mount).toEqual({ on: both.id, at: "focus" });
    const apart = updateBlock(both.project, horn.id, { mount: undefined }), said = compile(apart, o).issues.find((i) => i.block === horn.id && i.code === "unmounted")!;
    expect(said.fixes.map((f) => f.label)).toEqual(["Mount it on Dish"]); expect(said.fixes[0].apply(apart)).toEqual(both.project);
  });
  it("connects a new horn to the coax that is left over", () => {
    const p = start("3cm"), { fixes } = look(removePart(p, "horn")).issues.find((i) => i.code === "no-feedhorn")!, c = look(fixes[0].apply(removePart(p, "horn"))); expect(c.issues).toEqual([]); expect(c.aperture!.dish).toBe("dish");
  });
  it("over soil, has its best angle a little above the horizon", () => {
    const c = look(start("3cm")), { peak } = skyOf(c.aperture!, { kind: "real", er: 13, sigma: 0.005 }, 10250); expect(peak!.elevation).toBeGreaterThan(0.05); expect(peak!.elevation).toBeLessThan(0.5);
  });
  it("has no input to show, and none of the checks for wires", async () => {
    const p = start("3cm"), sim = new Simulator(idle); expect(() => sim.deck(p, "3cm")).toThrow(/no input/);
    expect(await sim.stability(p, "3cm", undefined, never)).toBeNull();
  });
});
