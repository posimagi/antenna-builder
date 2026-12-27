import { describe, expect, it } from "vitest";
import { edgeOf, logRadius, mhz, powerTable, summarize, swrAt, swrTicks, swrTop } from "./scale.ts";

describe("the power table", () => {
  const lost = (watts: number[], sky: number) => [...watts.map((w, i) => ({ kind: "part" as const, block: `p${i}`, label: `Part ${i}`, watts: w })), { kind: "radiated" as const, block: null, label: "Radiated", watts: sky }];
  it("reads as a calculation, in watts, in decibels, and in percent", () => {
    for (const [power, ...parts] of [[100, 11.8, 0.6, 21.7], [1500, 400, 3, 299], [5, 0.6, 1.2, 0.01], [0.2, 0.05, 0.05, 0.02]]) {
      const rows = powerTable(power, lost(parts, power - parts.reduce((a, b) => a + b, 0))), n = (t: string) => Number(t.replace("−", "-").replace(/[^-\d.]/g, ""));
      expect(rows.map((r) => r.unit)).toEqual(["dBm", "dB", "dB", "dB", "dBm"]);
      for (const r of rows.slice(1, -1)) for (const t of [r.watts, r.level, r.share]) expect(t).toMatch(/^−/);
      for (const key of ["watts", "level", "share"] as const) {
        const all = rows.map((r) => n(r[key])), step = 10 ** -(rows[0][key].match(/\.(\d+)/)?.[1].length ?? 0);
        expect(Math.abs(all.slice(0, -1).reduce((a, b) => a + b, 0) - all[4]), `${key} of ${power} W`).toBeLessThanOrEqual(2.6 * step); // each of five numbers is rounded by half a step at most
      }
    }
    expect(powerTable(100, lost([50], 50)).map((r) => `${r.label} ${r.watts} ${r.level} ${r.unit} ${r.share}`)).toEqual(["Output 100.0 W 50.00 dBm 100.0%", "Part 0 −50.0 W −3.01 dB −50.0%", "Radiated 50.0 W 46.99 dBm 50.0%"]);
  });
  it("takes each loss off the right end of the bar before it", () => {
    const bars = powerTable(200, lost([20, 60, 0.2], 119.8)).map((r) => r.bar.map((x) => +x.toFixed(4)));
    expect(bars).toEqual([[0, 1], [0.9, 1], [0.6, 0.9], [0.599, 0.6], [0, 0.599]]);
  });
  it("copes with nothing radiated, and with less than a milliwatt", () => {
    expect(powerTable(100, lost([100], 0)).map((r) => r.level)).toEqual(["50.00", "−∞", "–"]);
    expect(powerTable(0.001, lost([0.0005], 0.0005)).map((r) => r.level)).toEqual(["0.00", "−3.01", "−3.01"]);
  });
});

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
    for (const [low, top] of [[9, 20], [21, 50], [60, 100], [900, 100]]) { expect(swrTop([low, 5000])).toBe(top); expect(swrTicks(top).at(-1)).toBe(top); } // or the curve would lie flat at the top
    expect(swrTop([])).toBe(3);
  });
  it("draws the strongest direction at the rim and nulls near the middle", () => {
    expect(logRadius(6, 6)).toBe(1); expect(logRadius(-14, 6)).toBeCloseTo(0.31, 1); expect(logRadius(-999, 6)).toBeGreaterThan(0);
  });
});

describe("frequencies", () => {
  it("doesn't pretend to know the edges of a range too exactly", () => { expect([14.17283, 0.136789, 146.31149, 10457.283].map(edgeOf)).toEqual(["14.173", "0.13679", "146.311", "10457"]); });
  it("shows as many decimals as are needed", () => { expect([14.25, 5.3685, 144, 14.0751].map(mhz)).toEqual(["14.250", "5.3685", "144.000", "14.0751"]); });
  it("reads the SWR between points, and never beyond them", () => {
    const p = [{ f: 14, swr: 1 }, { f: 14.1, swr: 2 }, { f: 14.2, swr: 4 }];
    expect(swrAt(p, 14)).toBe(1); expect(swrAt(p, 14.1)).toBe(2); expect(swrAt(p, 14.15)).toBeCloseTo(3); expect(swrAt(p, 13.9)).toBeNaN(); expect(swrAt(p, 14.3)).toBeNaN(); expect(swrAt([], 14)).toBeNaN();
  });
});
