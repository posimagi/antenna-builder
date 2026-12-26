import { describe, expect, it } from "vitest";
import type { CircuitPart, Port } from "@app/core";
import { cableLoss, judge, solveFeed, swrOf } from "../src/index.ts";
import { cableOf } from "@app/parts";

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
  it("puts a load in series with a conductor", () => {
    // Two ports of a made-up symmetric antenna. The second is bridged by a resistor.
    const y = Float64Array.of(0.02, 0, 0.005, 0, 0.005, 0, 0.02, 0), R = 100;
    const s = solveFeed([{ ...source, hot: "a", ret: "b" }, { kind: "load", block: "r", p: "c", q: "d", load: { kind: "resistor", r: R, l: 0, c: 0, q: 1 } }],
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
});
