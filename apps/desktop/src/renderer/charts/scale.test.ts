import { describe, expect, it } from "vitest";
import { BANDS, mhz, sweepOf } from "@app/parts";
import { skyward } from "./PolarChart.tsx";
import { bandTicks, logRadius, powerTable, rangeOf, someWatts, summarize, swrAt, swrTicks, swrTop, watts } from "./scale.ts";

describe("watts in the drawing", () => {
  it("have the decimals of the table, so that a small loss of a small radio isn't 0 W", () => {
    expect([1500, 100, 5, 0.2].map((p) => watts(p * 0.0083, p))).toEqual(["12 W", "0.8 W", "0.04 W", "0.002 W"]); expect(watts(19, 100)).toBe("19.0 W");
    expect(someWatts(0.04, 5)).toBe("0.04 W"); expect(someWatts(0.05, 100)).toBeNull(); expect(someWatts(0.003, 1)).toBeNull(); expect(someWatts(0, 100)).toBeNull();
  });
});
describe("angles", () => {
  it("are short for every step that a pattern can have, up to 1/34 of a degree", () => {
    for (const parts of [1, 2, 4, 18, 20, 22, 24, 26, 28, 30, 32, 34]) for (let k = 0; k <= 180 * parts; k++) expect(skyward(90 - k / parts)).toMatch(/^\d{1,2}(\.\d|\.0\d)?° (up|below)$/);
    expect([90 - 22 / 20, 180 - 12.8, 0.05, 1 / 34, 0, -9, 171].map(skyward)).toEqual(["88.9° up", "12.8° up, behind", "0.05° up", "0.03° up", "0° up", "9° below", "9° up, behind"]);
  });
});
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
    expect(powerTable(0.001, lost([0.0005], 0.0005)).map((r) => r.watts)).toEqual(["0.00100 W", "−0.00050 W", "0.00050 W"]);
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
  it("are round numbers along every band, and they fit beside each other", () => {
    const texts = (id: string) => { const b = BANDS.find((x) => x.id === id)!; return bandTicks(b.from, b.to).map((t) => t.text).join(" "); };
    expect(texts("20m")).toBe("14.0 14.1 14.2 14.3"); expect(texts("40m")).toBe("7.00 7.05 7.10 7.15 7.20 7.25 7.30"); expect(texts("30m")).toBe("10.10 10.11 10.12 10.13 10.14 10.15");
    expect(texts("2200m")).toBe("0.1360 0.1365 0.1370 0.1375"); expect(texts("2m")).toBe("144 145 146 147 148"); expect(texts("23cm")).toBe("1240 1250 1260 1270 1280 1290 1300");
    for (const b of BANDS) {
      const all = bandTicks(b.from, b.to); expect(all.length, b.id).toBeGreaterThanOrEqual(4); expect(all.length, b.id).toBeLessThanOrEqual(7);
      for (const t of all) { expect(t.f).toBeGreaterThanOrEqual(b.from - 1e-9); expect(t.f).toBeLessThanOrEqual(b.to + 1e-9); expect(Number(t.text), b.id).toBeCloseTo(t.f, 9); }
    }
  });
  it("doesn't pretend to know the edges of a range too exactly", () => {
    const text = (from: number, to: number) => rangeOf([], (from + to) / 2, [from, to]);
    expect(text(14.17283, 14.2)).toBe("14.173 to 14.200"); expect(text(0.136789, 0.137)).toBe("0.13679 to 0.1370"); expect(text(146.31149, 147)).toBe("146.311 to 147.000"); expect(text(10457.283, 10460)).toBe("10457 to 10460");
  });
  it("knows the edges of a band, and keeps the lowest SWR inside the range", () => {
    for (const b of BANDS) {
      const points = sweepOf(b).map((f) => ({ f, swr: 1.2 })), s = summarize(points)!;
      expect(rangeOf(points, s.best.f, s.usable!)).toBe(`${mhz(b.from)} to ${mhz(b.to)}`); expect(Math.abs(+mhz(b.from) - b.from) + Math.abs(+mhz(b.to) - b.to), b.id).toBeLessThan(1e-9);
    }
    expect(rangeOf([{ f: 5.3305 }, { f: 5.3343 }, { f: 5.3381 }], 5.3343, [5.3305, 5.33612])).toBe("5.3305 to 5.336"); // the edge of 60 m
    expect(rangeOf([], 5.3343, [5.33412, 5.33434])).toBe("5.334 to 5.3343"); expect(rangeOf([], 5.3388, [5.33862, 5.3391])).toBe("5.3386 to 5.339");
  });
  it("shows as many decimals as are needed", () => { expect([14.25, 5.3685, 144, 14.0751].map(mhz)).toEqual(["14.250", "5.3685", "144.000", "14.0751"]); });
  it("reads the SWR between points, and never beyond them", () => {
    const p = [{ f: 14, swr: 1 }, { f: 14.1, swr: 2 }, { f: 14.2, swr: 4 }];
    expect(swrAt(p, 14)).toBe(1); expect(swrAt(p, 14.1)).toBe(2); expect(swrAt(p, 14.15)).toBeCloseTo(3); expect(swrAt(p, 13.9)).toBeNaN(); expect(swrAt(p, 14.3)).toBeNaN(); expect(swrAt([], 14)).toBeNaN();
  });
});
