import { describe, expect, it } from "vitest";
import { logRadius, mhz, summarize, swrAt, swrTop } from "./scale.ts";

describe("chart arithmetic", () => {
  it("finds the lowest SWR and the edges of the usable band", () => {
    const s = summarize([[14, 3], [14.1, 1.5], [14.2, 1.2], [14.3, 1.6], [14.4, 2.4]].map(([f, swr]) => ({ f, swr })))!;
    expect(s.best.f).toBe(14.2);
    expect(s.usable![0]).toBeCloseTo(14.0667, 3);
    expect(s.usable![1]).toBeCloseTo(14.35, 3);
  });
  it("says so when nothing is usable, and stays finite next to an open circuit", () => {
    expect(summarize([{ f: 1, swr: 4 }, { f: 2, swr: 9 }])!.usable).toBeNull();
    const s = summarize([{ f: 1, swr: Infinity }, { f: 2, swr: 1.1 }])!;
    expect(Number.isFinite(s.usable![0])).toBe(true);
    expect(summarize([])).toBeNull();
  });
  it("chooses an axis that fits", () => {
    expect(swrTop([1.1, 1.4])).toBe(3); expect(swrTop([1.1, 4])).toBe(5); expect(swrTop([1.1, 40, Infinity])).toBe(10);
  });
  it("draws the strongest direction at the rim and nulls near the middle", () => {
    expect(logRadius(6, 6)).toBe(1); expect(logRadius(-14, 6)).toBeCloseTo(0.31, 1); expect(logRadius(-999, 6)).toBeGreaterThan(0);
  });
});

describe("frequencies", () => {
  it("shows as many decimals as are needed", () => { expect([14.25, 5.3685, 144, 14.0751].map(mhz)).toEqual(["14.250", "5.3685", "144.000", "14.0751"]); });
  it("reads the SWR between points, and never beyond them", () => {
    const p = [{ f: 14, swr: 1 }, { f: 14.1, swr: 2 }, { f: 14.2, swr: 4 }];
    expect(swrAt(p, 14)).toBe(1); expect(swrAt(p, 14.1)).toBe(2); expect(swrAt(p, 14.15)).toBeCloseTo(3); expect(swrAt(p, 13.9)).toBeNaN(); expect(swrAt(p, 14.3)).toBeNaN(); expect(swrAt([], 14)).toBeNaN();
  });
});
