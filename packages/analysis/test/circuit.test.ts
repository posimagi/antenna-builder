import { describe, expect, it } from "vitest";
import type { CircuitPart, Port } from "@app/core";
import { cx, judge, matchingL, solveFeed, swrOf, throughL, tune } from "../src/index.ts";
import { cableLoss, cableOf } from "@app/parts";

const port: Port[] = [{ strand: 0, end: 0, node: "a", ref: "b" }];
const antenna = (re: number, im: number) => { const d = re * re + im * im; return Float64Array.of(re / d, -im / d); };
const source: CircuitPart = { kind: "source", block: "tx", hot: "h", ret: "r", power: 100, z0: 50 };
const line = (length: number, cable = "Lossless 50 ohm", near: [string, string] = ["a", "b"]): CircuitPart => ({ kind: "line", block: "coax", near, far: ["h", "r"], cable, length });

describe("feed circuit", () => {
  it("passes a load straight through a very short line", () => {
    const s = solveFeed([source, line(0)], port, antenna(70, 20), 14)!;
    expect(s.z.re).toBeCloseTo(70, 1);
    expect(s.z.im).toBeCloseTo(20, 1);
    expect(s.powerAntenna).toBeCloseTo(100, 6);
  });
  it("inverts through a quarter wave", () => {
    const f = 14, s = solveFeed([source, line(299.792458 / f / 4)], port, antenna(100, 0), f)!;
    expect(s.z.re).toBeCloseTo(25, 6);
  });
  it("survives a lossless line of exactly half a wave", () => {
    const f = 14, s = solveFeed([source, line(299.792458 / f / 2)], port, antenna(73, 42), f)!;
    expect(s.z.re).toBeCloseTo(73, 3);
    expect(s.z.im).toBeCloseTo(42, 3);
  });
  it("has cables that lose what their data sheets say", () => {
    // Belden, SSB-Electronic, Andrew, and Fairview Microwave. MHz, and dB per 100 ft or per 100 m
    const feet: Record<string, [number, number][]> = { "RG-174": [[10, 3.3], [100, 8.4], [1000, 34]], "RG-316": [[10, 2.7], [100, 8.3], [3000, 53.6]], "RG-58": [[10, 1.1], [100, 3.8], [1000, 14.5]], "RG-213": [[10, 0.55], [100, 1.9], [1000, 8], [4000, 21.5]], "RG-6": [[5, 0.58], [211, 3.05], [1000, 6.55]], "LMR-400": [[30, 0.7], [450, 2.7], [5800, 10.8]], "0.141 semi-rigid": [[1000, 12], [10000, 45], [20000, 70]], "0.086 semi-rigid": [[1000, 19.5], [18000, 94]] };
    const metres: Record<string, [number, number][]> = { "RG-8X": [[10, 2.95], [100, 10.2], [1000, 36.7]], "Ecoflex 10": [[10, 1.2], [144, 4.9], [1296, 16.5], [5000, 37]], "LDF4-50A": [[10, 0.669], [1000, 7.28], [8800, 25.1]], "LDF5-50A": [[10, 0.366], [1000, 4.115], [5000, 10.589]] };
    for (const [list, length] of [[feet, 30.48], [metres, 100]] as const) for (const [id, points] of Object.entries(list)) { expect(cableOf(id).id).toBe(id); for (const [f, db] of points) expect(Math.abs(cableLoss(cableOf(id), length, f) / db - 1), `${id} at ${f} MHz`).toBeLessThan(0.07); }
  });
  it("loses the data-sheet amount into a matched load", () => {
    const s = solveFeed([source, line(30.48, "RG-58")], port, antenna(50, 0), 14)!;
    expect(10 * Math.log10(100 / s.powerAntenna)).toBeCloseTo(cableLoss(cableOf("RG-58"), 30.48, 14), 6);
    expect(s.parts.coax.lost).toBeCloseTo(100 - s.powerAntenna, 6);
    expect(s.parts.coax.swr).toBeCloseTo(1, 9);
  });
  it("steps impedance with a transformer, and loses what it says", () => {
    const xf = (lossDb: number): CircuitPart => ({ kind: "transformer", block: "xf", a: "a", b: "b", hot: "h", ret: "r", ratio: 49, lossDb });
    expect(solveFeed([source, xf(0)], port, antenna(2450, 0), 7)!.z.re).toBeCloseTo(50, 9);
    expect(solveFeed([source, xf(0.5)], port, antenna(2450, 0), 7)!.powerAntenna).toBeCloseTo(100 * 10 ** -0.05, 6);
    expect(solveFeed([source, xf(0)], port, antenna(2450, -980), 7)!.z.im).toBeCloseTo(-20, 9);
  });
  it("accounts for every watt", () => {
    const parts: CircuitPart[] = [source, line(20, "RG-213", ["p", "q"]), { kind: "transformer", block: "xf", a: "a", b: "b", hot: "p", ret: "q", ratio: 4, lossDb: 0.3 }];
    const s = solveFeed(parts, port, antenna(120, 300), 14)!;
    expect(s.powerAntenna + s.parts.coax.lost + s.parts.xf.lost).toBeCloseTo(100, 6);
  });
  it("tells the SWR on both sides of a part, for the line that is there", () => {
    const xf: CircuitPart = { kind: "transformer", block: "xf", a: "a", b: "b", hot: "p", ret: "q", ratio: 4, lossDb: 0 };
    const s = solveFeed([source, line(20, "RG-213", ["p", "q"]), xf], port, antenna(120, 300), 14)!, { xf: x, coax } = s.parts;
    expect(x.sides!.antenna).toMatchObject({ z0: 200, swr: expect.closeTo(swrOf({ re: 120, im: 300 }, 200), 6) }); // four times 50 ohms, without a line
    expect(x.sides!.radio.z0).toBe(50); expect(x.sides!.radio.z.re).toBeCloseTo(30, 6); expect(x.sides!.radio.z.im).toBeCloseTo(75, 6);
    expect(coax.sides!.antenna.swr).toBeCloseTo(x.sides!.radio.swr, 6); // both ends of one connection agree
    expect(coax.sides!.radio.swr).toBeCloseTo(s.swr, 6); expect(coax.sides!.radio.swr).toBeLessThan(coax.sides!.antenna.swr); // the loss hides some of it
    // Window line straight into a tuner: that side counts for the line.
    const w = solveFeed([source, line(15, "Wireman 551", ["a", "b"]), { kind: "tuner", block: "t", a: "h", hot: "k", ret: "r", l: 20e-6, c: 2e-9, q: 150 }].map((p) => (p.kind === "source" ? { ...p, hot: "k" } : p)) as CircuitPart[], port, antenna(80, -200), 7)!;
    expect(w.parts.t.sides!.antenna.z0).toBe(cableOf("Wireman 551").z0); expect(w.parts.t.sides!.antenna.swr).toBeCloseTo(w.parts.coax.sides!.radio.swr, 6);
    expect(w.parts.t.sides!.radio).toMatchObject({ z0: 50, swr: expect.closeTo(1, 6) });
  });
  it("puts a load in series with a conductor", () => {
    // Two ports of a made-up symmetric antenna. The second is bridged by a resistor.
    const y = Float64Array.of(0.02, 0, 0.005, 0, 0.005, 0, 0.02, 0), R = 100;
    const s = solveFeed([{ ...source, hot: "a", ret: "b" }, { kind: "load", block: "r", p: "c", q: "d", load: { kind: "resistor", r: R } }],
      [...port, { strand: 1, end: 0, node: "c", ref: "d" }], y, 14)!;
    // V2 = -R I2, I2 = Y21 V1 + Y22 V2
    const v2 = (-R * 0.005) / (1 + R * 0.02);
    expect(1 / s.z.re).toBeCloseTo(0.02 + 0.005 * v2, 12);
  });
  it("computes SWR", () => { expect(swrOf({ re: 100, im: 0 }, 50)).toBeCloseTo(2); expect(swrOf({ re: 0, im: 5 }, 50)).toBe(Infinity); });
});

describe("stability", () => {
  const outcome = (swr: number, gamma: number, gain: number, surplus = 0.7) => ({ swr, gamma: { re: gamma, im: 0 }, figures: { gain } as never, surplus });
  it("is there when half the detail says the same", () => {
    expect(judge(outcome(1.5, 0.2, 7), outcome(1.5, 0.2, 7))).toEqual({ stable: true, reason: "Calculating with half the detail gives the same answer." });
    expect(judge(outcome(12, 0.85, 7), outcome(13, 0.86, 7.1)).reason).toBe("Calculating with half the detail gives the same SWR, and 0.1 dB more gain.");
  });
  it("doesn't call answers the same because both are off the scale", () => {
    const r = judge(outcome(Infinity, 1, 7), outcome(Infinity, -1, 7));
    expect(r.stable).toBe(false); expect(r.reason).not.toContain("the same answer");
  });
  it("is gone when the answers drift apart", () => {
    expect(judge(outcome(1.5, 0.2, 7), outcome(1.7, 0.27, 7)).stable).toBe(true);
    expect(judge(outcome(1.5, 0.2, 7), outcome(1.9, 0.31, 7)).stable).toBe(false);
    expect(judge(outcome(1.5, 0.2, 7), outcome(1.5, 0.2, 8)).stable).toBe(false);
  });
  it("doesn't believe in free power", () => {
    expect(judge(outcome(1.5, 0.2, 7, 1.2), outcome(1.5, 0.2, 7, 1.2))).toMatchObject({ stable: false, reason: expect.stringContaining("20% more power") });
  });
  it("says so when power comes out of the antenna", () => {
    const back = outcome(12, 0.85, 19, Infinity);
    expect(judge(back, back)).toMatchObject({ stable: false, reason: expect.stringContaining("which is impossible") });
  });
  it("says how far off the gain is if the power doesn't add up without soil", () => {
    const same = outcome(1.5, 0.2, 7), said = (sum: number) => judge(same, same, false, sum);
    expect(said(1.15)).toEqual({ stable: false, reason: "The calculation shows 15% more power leaving the antenna than reaching it, so the gain is about 0.6 dB too high." });
    expect(said(0.8)).toEqual({ stable: false, reason: "The calculation loses 20% of the power that reaches the antenna, so the gain is about 1.0 dB too low." });
    expect(said(1.05).stable).toBe(true); expect(said(0.95).stable).toBe(true);
  });
});

describe("matching networks", () => {
  const loads = [cx(6, -30), cx(12, 5), cx(35, -200), cx(50, 80), cx(120, 0), cx(400, 300), cx(3000, -900), cx(20, 0.001)];
  it("match every impedance exactly, with the loss of the coil included", () => {
    for (const z of loads) for (const q of [50, 200, 1e6]) {
      const all = matchingL(z, 50, q, 7);
      expect(all.length, `${z.re} ${z.im}`).toBeGreaterThan(0);
      for (const n of all) { const v = throughL(n, z, q, 7); expect(v.re).toBeCloseTo(50, 4); expect(v.im).toBeCloseTo(0, 4); }
    }
  });
  it("stay within the coil and capacitor of a tuner", () => {
    const limits = { l: 2e-6, c: 300e-12, q: 150 };
    for (const z of loads) {
      const n = tune(z, 50, limits, 7), v = throughL({ ...n, l: Math.max(n.l, 1e-15), c: Math.max(n.c, 1e-18) }, z, 150, 7);
      expect(n.l).toBeLessThanOrEqual(limits.l); expect(n.c).toBeLessThanOrEqual(limits.c);
      expect(swrOf(v, 50)).toBeLessThanOrEqual(swrOf(z, 50) + 1e-6);
    }
  });
  const tuner = (a: string, hot: string, ret = "b"): CircuitPart => ({ kind: "tuner", block: "tuner", a, hot, ret, l: 20e-6, c: 2e-9, q: 150 });
  it("are found by a tuner at the radio, which leaves the SWR on the coax alone", () => {
    const coax = (far: string): CircuitPart => ({ kind: "line", block: "coax", near: ["a", "b"], far: [far, "r"], cable: "RG-213", length: 20 });
    const without = solveFeed([source, coax("h")], port, antenna(200, -150), 7)!, s = solveFeed([source, coax("m"), tuner("m", "h", "r")], port, antenna(200, -150), 7)!;
    expect(s.swr).toBeCloseTo(1, 6);
    expect(s.parts.coax.swr).toBeCloseTo(without.parts.coax.swr!, 6);
    expect(s.untuned).toBeCloseTo(without.swr, 6); expect(s.parts.tuner.swr).toBeCloseTo(without.swr, 6);
    expect(s.parts.coax.lost + s.parts.tuner.lost + s.powerAntenna).toBeCloseTo(s.powerIn, 6);
  });
  it("are found by a remote tuner, which lowers the SWR on the coax", () => {
    const s = solveFeed([source, line(20, "RG-213", ["m", "b"]), tuner("a", "m")], port, antenna(200, -150), 7)!;
    expect(s.swr).toBeCloseTo(1, 6); expect(s.parts.coax.swr).toBeCloseTo(1, 6);
  });
  it("work with a tuner at both ends", () => {
    const s = solveFeed([source, { kind: "line", block: "coax", near: ["m", "b"], far: ["k", "r"], cable: "RG-213", length: 20 }, tuner("a", "m"), { ...tuner("k", "h", "r"), block: "second" } as CircuitPart], port, antenna(200, -150), 7)!;
    expect(s.swr).toBeCloseTo(1, 6); expect(s.untuned).toBeCloseTo(1, 6); // the outer one has nothing left to do
  });
});
