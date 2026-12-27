import { describe, expect, it } from "vitest";
import { canConnect, compile, connect, followFeed, parseProject, plugOf, type Project, removeLine, serializeProject, shortsAt, swapSides, terminalsOf, turnAround, updateBlock } from "../src/index.ts";

const wired = (parts: string, lines: string[] = []): Project => parseProject(`format: 2\nground: free space\nbands: [20m]\nparts:\n${parts}\nconnections:\n${lines.map((l) => `  - ${l}`).join("\n")}\n`);
const BASE = `
  mast: {type: mast, on: ground, height: 10 m}
  dipole: {type: element, on: mast at top, orientation: across, length: 10 m, fed: center}
  coax: {type: feedline, cable: RG-213, length: 20 m}
  radio: {type: radio}`;
const VERTICAL = `
  vertical: {type: element, on: ground, orientation: upright, length: 5 m, fed: base}
  radials: {type: radials, on: vertical at base, count: 4, length: 5 m}
  coax: {type: feedline, cable: RG-213, length: 20 m}
  radio: {type: radio}`;
const run = (p: Project) => compile(p, { ground: { kind: "free" }, designMHz: 14.175 });
/** The lines, each written the same way whichever end comes first. */
const lines = (p: Project) => p.wires.map((w) => [...w].sort().join(" ")).sort();
const pin = "coax.radio.pin", shield = "coax.radio.shield", tip = "radio.antenna.pin", ring = "radio.antenna.shield";
const straight = [`${pin} ${tip}`, `${shield} ${ring}`], crossed = [`${pin} ${ring}`, `${shield} ${tip}`];

describe("drawing lines", () => {
  const empty = wired(BASE), plugged = connect(empty, "coax.radio", "radio.antenna");

  it("joins two connectors in one go, from between their terminals or from pin to pin", () => {
    expect(lines(plugged)).toEqual(straight);
    expect(lines(connect(empty, tip, pin))).toEqual(straight);
  });
  it("connects one terminal only where something else is meant", () => {
    expect(lines(connect(empty, pin, ring))).toEqual([crossed[0]]);
    expect(lines(connect(empty, shield, ring))).toEqual([straight[1]]);
  });
  it("turns a connection over when a pin goes to a shield, and back again", () => {
    for (const [a, b] of [[tip, shield], [shield, tip], [ring, pin]]) {
      const over = connect(plugged, a, b);
      expect(lines(over), `${a} to ${b}`).toEqual(crossed);
      expect(lines(connect(over, tip, pin))).toEqual(straight);
      expect(lines(connect(over, "radio.antenna", "coax.radio"))).toEqual(straight);
    }
  });
  it("crosses the two sides of a feedpoint in the same way", () => {
    const p = connect(empty, "coax.antenna", "dipole.feedpoint");
    expect(lines(p)).toEqual(["coax.antenna.pin dipole.arm1", "coax.antenna.shield dipole.arm2"]);
    expect(lines(connect(p, "coax.antenna.pin", "dipole.arm2"))).toEqual(["coax.antenna.pin dipole.arm2", "coax.antenna.shield dipole.arm1"]);
  });
  it("has pin and shield change places at single points, such as the base of a vertical and its radials", () => {
    const p = connect(connect(wired(VERTICAL), "coax.antenna", "vertical.base"), "coax.antenna", "radials.hub");
    expect(lines(p)).toEqual(["coax.antenna.pin vertical.base", "coax.antenna.shield radials.hub"]);
    expect(lines(connect(p, "coax.antenna.shield", "vertical.base"))).toEqual(["coax.antenna.pin radials.hub", "coax.antenna.shield vertical.base"]);
    expect(connect(p, "coax.antenna", "vertical.base")).toBe(p); // it is there already
  });
  it("draws nothing that would short a connector through something else", () => {
    const two = connect(wired(`${BASE}\n  other: {type: feedline, cable: RG-213, length: 5 m}`, ["coax.radio to radio.antenna"]), "other.radio", "radio.antenna");
    expect(canConnect(two, "coax.radio.shield", "other.radio.pin")).toBe(false); // both cables are on the radio
    expect(canConnect(two, "coax.radio.pin", "other.radio.pin")).toBe(true);
    // The two sides of a tuner share their shield.
    const tuned = wired(`${BASE}\n  tuner: {type: tuner}`, ["coax.radio to tuner.antenna", "tuner.radio to radio.antenna"]);
    expect(canConnect(tuned, "radio.antenna.pin", "coax.radio.shield")).toBe(false);
  });
  it("builds a balanced line from two coaxes", () => {
    let p = wired(`${BASE}\n  other: {type: feedline, cable: RG-213, length: 20 m}`);
    for (const [a, b] of [["coax.antenna.pin", "dipole.arm1"], ["other.antenna.pin", "dipole.arm2"], ["coax.antenna.shield", "other.antenna.shield"], ["coax.radio.shield", "other.radio.shield"], ["coax.radio.pin", "radio.antenna.pin"], ["other.radio.pin", "radio.antenna.shield"]]) p = connect(p, a, b);
    expect(run(p).issues.filter((i) => i.level !== "info")).toEqual([]);
    expect(p.wires).toHaveLength(6);
  });
  it("says that it can't connect what is connected, the same part, or nothing", () => {
    for (const [a, b] of [["coax.radio", "radio.antenna"], [pin, tip], ["coax.radio", "coax.antenna"], [pin, "radio.nothing"]]) expect(canConnect(plugged, a, b), `${a} to ${b}`).toBe(false);
    for (const [a, b] of [[pin, ring], ["coax.antenna", "dipole.feedpoint"]]) expect(canConnect(plugged, a, b), `${a} to ${b}`).toBe(true);
  });
  it("turns a connector over, with everything on it", () => {
    const over = swapSides(plugged, "coax.radio");
    expect(lines(over)).toEqual(crossed); expect(lines(swapSides(over, "radio.antenna"))).toEqual(straight);
    const v = wired(VERTICAL, ["coax.antenna.pin to vertical.base", "coax.antenna.shield to radials.hub"]);
    expect(lines(swapSides(v, "coax.antenna"))).toEqual(["coax.antenna.pin radials.hub", "coax.antenna.shield vertical.base"]);
  });
  it("keeps crossed lines in files", () => {
    const over = connect(plugged, tip, shield), text = serializeProject(over);
    expect(text).toContain("radio.antenna.pin to coax.radio.shield"); expect(text).toContain("radio.antenna.shield to coax.radio.pin");
    expect(lines(parseProject(text))).toEqual(crossed);
  });

  it("never makes a short circuit, whatever is drawn and in whatever order", () => {
    const start = wired(`${BASE}
  vertical: {type: element, on: ground, north: 9 m, orientation: upright, length: 5 m, fed: base}
  radials: {type: radials, on: vertical at base, count: 4, length: 5 m}
  other: {type: feedline, cable: Window line, length: 9 m}
  balun: {type: transformer, ratio: 4:1}
  tuner: {type: tuner}
  net: {type: L network}
  stub: {type: shorted stub, length: 1 m}
  boom: {type: boom, on: mast at 5 m, length: 2 m, metal: true}
  yagi: {type: element, on: boom at center, orientation: across, length: 9 m, fed: center}
  gamma: {type: gamma match, on: yagi at center}`);
    const refs = start.blocks.flatMap((b) => { const all = terminalsOf(b, start); return [...all.map((t) => t.ref), ...new Set(all.flatMap((t) => (t.spec.plug && plugOf(b, start, t.spec.plug.id) ? [`${b.id}.${t.spec.plug.id}`] : [])))]; });
    let seed = 7; const next = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    let drawn = 0;
    for (let round = 0; round < 60; round++) {
      let p = start;
      for (let i = 0; i < 60; i++) {
        if (p.wires.length && next(5) === 0) { p = removeLine(p, ...p.wires[next(p.wires.length)]); continue; }
        const [a, b] = [refs[next(refs.length)], refs[next(refs.length)]], q = connect(p, a, b);
        expect(q !== p, `${a} to ${b}`).toBe(canConnect(p, a, b));
        if (q !== p) drawn++;
        p = q;
        expect([...shortsAt(p, p.wires.flat())], `${a} to ${b}`).toEqual([]);
        expect(new Set(lines(p)).size).toBe(p.wires.length); // and nothing twice
      }
      if (round < 12) expect(run(p).issues.filter((x) => x.code === "shorted")).toEqual([]);
    }
    expect(drawn).toBeGreaterThan(1000);
  });
});

describe("checks of the wiring", () => {
  const check = (parts: string, connections: string[]) => run(wired(`${BASE}${parts}`, connections)).issues.filter((i) => ["shorted", "bypassed", "turned", "apart", "shield-ignored", "not-driven"].includes(i.code));
  const DOWN = ["coax.antenna to dipole.feedpoint", "coax.radio to radio.antenna"];

  it("find a short circuit, and take away the line that makes it", () => {
    const p = wired(BASE, [...DOWN, "radio.antenna.pin to coax.radio.shield"]), [issue, ...more] = run(p).issues.filter((i) => i.level !== "info");
    expect(more).toEqual([]);
    expect(issue).toMatchObject({ level: "error", code: "shorted", message: "Pin and shield of Coax are connected to each other at its radio end, which is a short circuit." });
    expect(issue.fixes[0].label).toBe("Remove the line from the pin of Radio to the shield of Coax");
    expect(run(issue.fixes[0].apply(p)).issues.filter((i) => i.level !== "info")).toEqual([]);
  });
  it("find one through another part", () => {
    const all = check("\n  other: {type: feedline, length: 5 m}", [...DOWN, "other.radio to radio.antenna", "other.antenna.pin to coax.radio.pin", "other.antenna.shield to coax.radio.pin"]);
    expect(all.map((i) => i.code)).toEqual(["shorted"]);
  });
  it("leave a piece of coax alone whose end was shorted on purpose", () => {
    const p = wired(`${BASE}\n  piece: {type: feedline, length: 2 m}`, [...DOWN, "piece.antenna to dipole.feedpoint", "piece.radio.pin to piece.radio.shield"]);
    expect(run(p).ok).toBe(true);
  });
  it("say when a stub does nothing, or when a part is bypassed", () => {
    expect(check("\n  hairpin: {type: hairpin}", [...DOWN, "hairpin.across.side1 to dipole.arm1", "hairpin.across.side2 to dipole.arm1"])).toMatchObject([{ level: "warn", code: "shorted" }]);
    expect(check("\n  tuner: {type: tuner}", ["coax.antenna to dipole.feedpoint", "coax.radio to tuner.antenna", "tuner.radio to radio.antenna", "coax.radio to radio.antenna"])).toMatchObject([{ level: "error", code: "bypassed" }]);
  });
  it("find parts that are the wrong way around, and turn them", () => {
    for (const [type, level] of [["tuner", "error"], ["{type: transformer, ratio: 4:1}", "info"], ["L network", "info"]] as const) {
      const p = wired(`${BASE}\n  part: ${type.startsWith("{") ? type : `{type: ${type}}`}`, ["coax.antenna to dipole.feedpoint", "coax.radio to part.radio", "part.antenna to radio.antenna"]), found = run(p).issues.filter((i) => i.code === "turned");
      expect(found, type).toMatchObject([{ level }]);
      const fixed = found[0].fixes[0].apply(p);
      expect(run(fixed).issues.filter((i) => i.code === "turned"), type).toEqual([]);
      expect(lines(turnAround(fixed, "part"))).toEqual(lines(p));
    }
    // Coax and a 1:1 balun work the same both ways.
    expect(check("\n  part: {type: transformer}", ["coax.radio to dipole.feedpoint", "coax.antenna to part.radio", "part.antenna to radio.antenna"])).toEqual([]);
  });
  it("offer no button for a line that would be a short circuit", () => {
    const parts = (more: string[]) => wired(`\n  mast: {type: mast, on: ground, height: 8 m}\n  radials: {type: radials, on: mast at top, placement: raised, count: 4, length: 5 m}\n  a: {type: tuner, place: remote}\n  b: {type: tuner}\n  c: {type: tuner}\n  radio: {type: radio}`, more);
    const p = parts(["a.antenna.return to radials.hub", "radials.hub to b.radio.pin", "b.radio to radio.antenna"]), open = run(p).issues.find((i) => i.message === "Remote tuner: nothing is connected to the radio side.")!;
    expect(canConnect(p, "a.radio", "b.antenna")).toBe(false); expect(open.fixes.map((f) => f.label)).toEqual(["Connect to Tuner 2"]); expect(open.fixes[0].apply(p)).not.toBe(p);
  });
  it("don't take a balun that is the other way around for one that uses the shield", () => {
    expect(check("\n  balun: {type: transformer, ratio: 4:1}", ["balun.radio to dipole.feedpoint", "coax.antenna to balun.antenna", "coax.radio to radio.antenna"]).map((i) => i.code)).toEqual(["turned"]);
  });
  it("see both sides of a connector, whichever end of a coax it is on", () => {
    const parts = `\n  far: {type: element, on: ground, north: 8 m, up: 2 m, orientation: upright, length: 5 m, fed: base}`;
    for (const [near, far] of [["antenna", "radio"], ["radio", "antenna"]]) {
      expect(check(parts, [`coax.${near}.pin to far.base`, `coax.${near}.shield to dipole.arm1`, `coax.${far} to radio.antenna`]).map((i) => i.code), near).toContain("apart");
    }
  });
  it("let the outside of coax hang from the end that is at the antenna", () => {
    for (const [near, far] of [["antenna", "radio"], ["radio", "antenna"]]) {
      const c = run(wired(BASE.replace("length: 20 m}", "length: 20 m, outside: include}"), [`coax.${near} to dipole.feedpoint`, `coax.${far} to radio.antenna`]));
      expect(c.turned).toEqual(near === "radio" ? ["coax"] : []);
      expect(c.strands.filter((s) => s.block === "coax").map((s) => [s.pieces[0].a, s.ends[0]])).toEqual([[[0, 0, 10], `coax.${near}.shield`]]);
    }
  });
});

describe("lines that follow a feedpoint", () => {
  const set = (p: Project, id: string, patch: Record<string, unknown>) => followFeed(p, updateBlock(p, id, patch)), rest = straight;
  const dipole = wired(BASE, ["coax.antenna.pin to dipole.arm1", "coax.antenna.shield to dipole.arm2", "coax.radio to radio.antenna"]);
  const vertical = wired(VERTICAL, ["coax.antenna.pin to vertical.base", "coax.antenna.shield to radials.hub", "coax.radio to radio.antenna"]);

  it("takes the pin to an end, whichever arm it was on, and leaves the shield open", () => {
    expect(lines(set(dipole, "dipole", { feed: "end2" }))).toEqual(["coax.antenna.pin dipole.end2", ...rest]);
    expect(lines(set(swapSides(dipole, "dipole.feedpoint"), "dipole", { feed: "0" }))).toEqual(["coax.antenna.pin dipole.end1", ...rest]);
    expect(lines(set(dipole, "dipole", { feed: "2 m" }))).toEqual(lines(dipole));
  });
  it("goes from one end to the other, and to the base of an element that is put upright", () => {
    const end = set(dipole, "dipole", { feed: "end1" });
    expect(lines(set(end, "dipole", { feed: "end2" }))).toEqual(["coax.antenna.pin dipole.end2", ...rest]);
    expect(lines(set(end, "dipole", { orientation: "upright" }))).toEqual(["coax.antenna.pin dipole.base", ...rest]);
    expect(lines(set(dipole, "dipole", { orientation: "upright", feed: "center" }))).toEqual(lines(dipole));
  });
  it("stays where it is on an element that is turned, and so does what sits on it", () => {
    const find = (p: Project, id: string) => p.blocks.find((b) => b.id === id)!, more = (p: Project, ...b: Record<string, unknown>[]) => ({ ...p, blocks: [...p.blocks, ...b] }) as Project;
    const top = more(vertical, { id: "hat", type: "wire", from: { on: "vertical", at: "top" }, to: { on: "ground" }, via: [{ on: "vertical", at: "base" }] }, { id: "coil", type: "load", mount: { on: "vertical", at: "33%" } }, { id: "trap", type: "load", mount: { on: "vertical" } });
    const flat = set(top, "vertical", { orientation: "across" });
    expect(find(flat, "vertical")).toMatchObject({ feed: "end1" }); expect(lines(flat)).toContain("coax.antenna.pin vertical.end1");
    expect(find(flat, "hat")).toMatchObject({ from: { on: "vertical", at: "end2" }, to: { on: "ground" }, via: [{ at: "end1" }] });
    expect([find(flat, "coil").mount, find(flat, "trap").mount]).toEqual([{ on: "vertical", at: "33%" }, { on: "vertical", at: "end1" }]);
    const back = set(flat, "vertical", { orientation: "upright" }); expect(lines(back)).toEqual(lines(top)); expect(find(back, "hat")).toEqual(find(top, "hat")); expect(find(back, "vertical")).toMatchObject({ feed: "base" });
    // where nothing is said, it is the usual place, which isn't the same in both directions
    const usual = set(dipole, "dipole", { fed: true, feed: undefined }), up = set(usual, "dipole", { orientation: "upright" }); expect(find(usual, "dipole").feed).toBeUndefined();
    expect(find(up, "dipole").feed).toBe("center"); expect(lines(up)).toEqual(lines(dipole)); expect(find(set(up, "dipole", { orientation: "across", feed: "33%" }), "dipole").feed).toBe("33%");
  });
  it("takes both sides back to the middle, and keeps radials on the conductor", () => {
    expect(lines(set(vertical, "vertical", { feed: "center" }))).toEqual(["coax.antenna.pin vertical.arm1", "coax.antenna.shield vertical.arm2", ...rest, "radials.hub vertical.base"]);
    expect(lines(set(set(dipole, "dipole", { feed: "end1" }), "dipole", { feed: undefined }))).toEqual(lines(dipole));
  });
  it("goes with a feedpoint that is removed, except on a wire, which can be fed at an end", () => {
    expect(lines(set(dipole, "dipole", { fed: false }))).toEqual(rest); 
    const grounded = set(vertical, "vertical", { fed: false }); expect(lines(grounded)).toEqual([...rest, "radials.hub vertical.base"]); expect(lines(set(grounded, "vertical", { fed: true }))).toEqual(rest);
    const wire = wired(`${BASE}\n  wire: {type: wire, from: mast at top, length: 20 m, slope: 0 deg, heading: 0 deg, fed: center}`, ["coax.antenna.pin to wire.arm1", "coax.antenna.shield to wire.arm2", "coax.radio to radio.antenna"]);
    const end = set(wire, "wire", { fed: false }); expect(lines(end)).toEqual(["coax.antenna.pin wire.near", ...rest]);
    expect(lines(set(end, "wire", { fed: true }))).toEqual(lines(wire));
  });
  it("calls an element driven once a feedline goes to its end", () => {
    const p = set(dipole, "dipole", { fed: false }), next = followFeed(p, connect(p, "coax.antenna.pin", "dipole.end1"));
    expect(next.blocks.find((b) => b.id === "dipole")).toMatchObject({ fed: true, feed: "end1" });
    expect(followFeed(next, removeLine(next, "coax.antenna.pin", "dipole.end1")).blocks.find((b) => b.id === "dipole")).toMatchObject({ fed: true, feed: "end1" });
  });
});
