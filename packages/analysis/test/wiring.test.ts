// Every part of the feed system, connected in every way that a person could. The antenna is made up, so no engine is needed.

import { describe, expect, it } from "vitest";
import { compile, parseProject, type Project, swapSides, turnAround } from "@app/core";
import { type FeedSolution, solveFeed, swrOf } from "../src/index.ts";

const F = 14.175, Z = { re: 58, im: -110 };
const project = (parts: string, lines: string[]) => parseProject(`format: 2\nground: free space\nbands: [20m]\nparts:\n  mast: {type: mast, on: ground, height: 10 m}
  dipole: {type: element, on: mast at top, orientation: across, length: 9.6 m, fed: center}\n${parts}\n  radio: {type: radio, power: 100 W}\nconnections:\n${lines.map((l) => `  - ${l}`).join("\n")}\n`);
/** Admittances of an antenna with this impedance at every port, and a little between them. */
const admittance = (n: number, z = Z) => { const y = new Float64Array(n * n * 2), d = z.re ** 2 + z.im ** 2; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { const k = r === c ? 1 : -0.3; y[(r * n + c) * 2] = (k * z.re) / d; y[(r * n + c) * 2 + 1] = (-k * z.im) / d; } return y; };
function solve(p: Project, z = Z): FeedSolution & { errors: string[] } {
  const c = compile(p, { ground: { kind: "free" }, designMHz: F }), s = c.ok ? solveFeed(c.parts, c.ports, admittance(c.ports.length, z), F) : null;
  const lost = s ? Object.values(s.parts).reduce((n, r) => n + r.lost, 0) : 0;
  if (s) expect(s.powerAntenna + lost).toBeCloseTo(100, 4); // nothing gets lost on the way
  return { ...(s ?? ({} as FeedSolution)), errors: c.issues.filter((i) => i.level === "error").map((i) => i.code) };
}
const COAX = "  coax: {type: feedline, cable: RG-213, length: 20 m}";
const PARTS: Record<string, string> = {
  transformer: "{type: transformer, ratio: 4:1, loss: 0.3 dB}", feedline: "{type: feedline, cable: RG-58, length: 7 m}", "ladder line": "{type: feedline, cable: Window line, length: 9 m}",
  "L network": "{type: L network, inductance: 0.4 uH, capacitance: 60 pF}", tuner: "{type: tuner}",
};
const chain = (part: string) => project(`  part: ${part}\n${COAX}`, ["part.antenna to dipole.feedpoint", "coax.antenna to part.radio", "coax.radio to radio.antenna"]);

describe("how parts are connected", () => {
  it.each(Object.entries(PARTS))("a crossed %s works like a straight one", (_, part) => {
    const p = chain(part), plain = solve(p);
    for (const at of [["part.antenna"], ["part.radio"], ["part.antenna", "part.radio"], ["coax.radio"], ["radio.antenna", "part.antenna"]]) {
      const s = solve(at.reduce(swapSides, p));
      expect(s.errors, at.join()).toEqual([]);
      expect(s.z.re, at.join()).toBeCloseTo(plain.z.re, 6); expect(s.z.im).toBeCloseTo(plain.z.im, 6); expect(s.powerAntenna).toBeCloseTo(plain.powerAntenna, 6);
      for (const id of ["part", "coax"]) for (const side of ["antenna", "radio"] as const) expect(s.parts[id].sides![side].swr).toBeCloseTo(plain.parts[id].sides![side].swr, 6);
    }
  });

  it.each(Object.entries(PARTS))("both ends of every connection of a %s show the same SWR, and an impedance that takes power", (_, part) => {
    for (const p of [chain(part), ...(part.includes("tuner") ? [] : [turnAround(chain(part), "part")]), turnAround(chain(part), "coax")]) {
      const s = solve(p), at = (ref: string) => { const [id, side] = ref.split("."); return id === "radio" ? { z: s.z, swr: s.swr, z0: 50, line: false } : s.parts[id].sides![side as "antenna" | "radio"]; };
      expect(s.errors).toEqual([]);
      for (const [a, b] of p.wires) if (a.endsWith(".pin") && b.endsWith(".pin")) {
        const [x, y] = [at(a.slice(0, -4)), at(b.slice(0, -4))];
        expect(x.z.re, `${a} to ${b}`).toBeCloseTo(y.z.re, 5); expect(x.z.im).toBeCloseTo(y.z.im, 5);
        expect(x.z.re).toBeGreaterThan(0); // seen toward the antenna, whichever way around the part is
        if (x.z0 === y.z0) expect(x.swr).toBeCloseTo(y.swr, 5);
      }
    }
  });

  it("coax is the same both ways around", () => {
    const p = chain(PARTS.transformer), s = solve(p), t = solve(turnAround(p, "coax"));
    expect(t.z.re).toBeCloseTo(s.z.re, 9); expect(t.z.im).toBeCloseTo(s.z.im, 9);
    expect(t.parts.coax.sides!.radio.swr).toBeCloseTo(s.parts.coax.sides!.antenna.swr, 9);
    expect(t.parts.coax.swr).toBeCloseTo(s.parts.coax.swr!, 9); // the one at the antenna, in both
  });
  it("a transformer that is the other way around makes the impedance higher, with the loss that it says", () => {
    const at = (ratio: string, z = Z, loss = "0 dB") => solve(turnAround(project(`  part: {type: transformer, ratio: ${ratio}, loss: ${loss}}`, ["part.antenna to dipole.feedpoint", "part.radio to radio.antenna"]), "part"), z);
    const s = at("4:1");
    expect(s.z.re).toBeCloseTo(4 * Z.re, 6); expect(s.z.im).toBeCloseTo(4 * Z.im, 6);
    expect(s.parts.part.sides!.radio.z0).toBe(12.5); expect(s.parts.part.sides!.antenna.z0).toBe(50); // the side called “radio” is at the antenna now
    expect(s.parts.part.sides!.radio.swr).toBeCloseTo(swrOf(Z, 12.5), 6); expect(s.swr).toBeCloseTo(swrOf(Z, 12.5), 6);
    expect(10 * Math.log10(100 / at("4:1", { re: 12.5, im: 0 }, "0.5 dB").powerAntenna)).toBeCloseTo(0.5, 6);
  });
  it("a tuner finds its match whichever side of it is crossed", () => {
    for (const at of [[], ["part.radio"], ["radio.antenna"], ["part.antenna"], ["part.antenna", "part.radio"]]) expect(solve(at.reduce(swapSides, chain(PARTS.tuner))).swr, at.join()).toBeCloseTo(solve(chain(PARTS.tuner)).swr, 6);
    const shack = project(`${COAX}\n  part: {type: tuner}`, ["coax.antenna to dipole.feedpoint", "coax.radio to part.antenna", "part.radio to radio.antenna"]);
    for (const at of [[], ["part.radio"], ["part.antenna"], ["radio.antenna", "coax.antenna"]]) expect(solve(at.reduce(swapSides, shack)).swr, at.join()).toBeCloseTo(1, 6);
  });
  it("a stub works across a line in both directions, in series with it, or not at all", () => {
    const with2 = (lines: string[]) => solve(project(`${COAX}\n  stub: {type: hairpin, length: 0.6 m, spacing: 50 mm, diameter: 6 mm}`, [...lines, "coax.radio to radio.antenna"]));
    const both = ["coax.antenna.pin to dipole.arm1", "coax.antenna.shield to dipole.arm2"], bare = solve(project(COAX, [...both, "coax.radio to radio.antenna"]));
    const across = with2([...both, "stub.across.side1 to dipole.arm1", "stub.across.side2 to dipole.arm2"]), over = with2([...both, "stub.across.side1 to dipole.arm2", "stub.across.side2 to dipole.arm1"]);
    const series = with2(["coax.antenna.pin to stub.across.side1", "stub.across.side2 to dipole.arm1", "coax.antenna.shield to dipole.arm2"]), nothing = with2([...both, "stub.across.side1 to dipole.arm1", "stub.across.side2 to dipole.arm1"]);
    expect(over.z.re).toBeCloseTo(across.z.re, 9); expect(nothing.z.re).toBeCloseTo(bare.z.re, 9);
    const x = across.parts.coax.z!, y = series.parts.coax.z!, w = { re: x.re / (x.re ** 2 + x.im ** 2), im: -x.im / (x.re ** 2 + x.im ** 2) }, d = Z.re ** 2 + Z.im ** 2;
    // The same reactance, once in parallel and once in series with the antenna.
    const b = { re: w.re - Z.re / d, im: w.im + Z.im / d }, zs = { re: b.re / (b.re ** 2 + b.im ** 2), im: -b.im / (b.re ** 2 + b.im ** 2) };
    expect(y.re - Z.re).toBeCloseTo(zs.re, 6); expect(y.im - Z.im).toBeCloseTo(zs.im, 6);
  });

  // Two antennas in phase, or half a turn apart.
  const pair = (more: string[] = []) => project(`  other: {type: element, on: ground, north: 5 m, up: 10 m, orientation: across, length: 9.6 m, fed: center}
  main: {type: feedline, cable: RG-213, length: 9 m}\n  one: {type: feedline, cable: RG-213, length: 6 m}\n  two: {type: feedline, cable: RG-213, length: 6 m}`,
  ["one.antenna to dipole.feedpoint", "two.antenna to other.feedpoint", "one.radio to main.antenna", "two.radio to main.antenna", "main.radio to radio.antenna", ...more]);
  it("a crossed cable feeds one of two antennas half a turn later", () => {
    const p = pair(), s = solve(p), [u, v] = s.ports;
    expect(s.ports).toHaveLength(2);
    expect(v.re).toBeCloseTo(u.re, 6); expect(v.im).toBeCloseTo(u.im, 6);
    for (const at of ["two.radio", "two.antenna"]) {
      const t = solve(swapSides(p, at)), [a, b] = t.ports;
      expect(b.re).toBeCloseTo(-a.re, 6); expect(b.im).toBeCloseTo(-a.im, 6);
      expect(Math.abs(t.z.re - s.z.re)).toBeGreaterThan(1); // each element meets the current of the other one the opposite way
    }
    const twice = solve(swapSides(swapSides(p, "two.radio"), "two.antenna"));
    expect(twice.z.re).toBeCloseTo(s.z.re, 9);
    const all = solve(swapSides(p, "main.antenna")); // both cables together: nothing changes
    expect(all.z.re).toBeCloseTo(s.z.re, 9); expect(all.z.im).toBeCloseTo(s.z.im, 9);
  });
  it("an element that gives power back still has an SWR on its cable", () => {
    expect(swrOf({ re: -25, im: 0 }, 50)).toBeCloseTo(2, 9); expect(swrOf({ re: 25, im: 0 }, 50)).toBeCloseTo(2, 9);
    expect(swrOf({ re: 0, im: 5 }, 50)).toBe(Infinity); expect(swrOf({ re: -50, im: 0 }, 50)).toBe(1);
  });
  it("a phasing line between two feedpoints counts from the one that is fed", () => {
    const line = (a: string, b: string) => solve(project(`  other: {type: element, on: ground, north: 2 m, up: 10 m, orientation: across, length: 9.6 m, fed: center}
  coax: {type: feedline, cable: RG-213, length: 9 m}\n  phase: {type: feedline, cable: Window line, length: 2 m}`, ["coax.antenna to dipole.feedpoint", "coax.radio to radio.antenna", `phase.${a} to dipole.feedpoint`, `phase.${b} to other.feedpoint`]));
    const s = line("radio", "antenna"), t = line("antenna", "radio");
    expect(t.z.re).toBeCloseTo(s.z.re, 9); expect(t.parts.phase.sides!.radio.z.re).toBeCloseTo(s.parts.phase.sides!.antenna.z.re, 9);
  });
});
