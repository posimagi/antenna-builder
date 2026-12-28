import { describe, expect, it } from "vitest";
import { figures, type Pattern, REACH, reach } from "../src/index.ts";
import { gridFor } from "@app/engines";

/** A pattern over ground with this gain for each elevation and compass bearing. */
const pattern = (gain: (up: number, bearing: number) => number, dTheta = 2, dPhi = 5): Pattern => {
  const grid = { thetas: 90 / dTheta + 1, phis: 360 / dPhi + 1, dTheta, dPhi }, out = new Float32Array(grid.thetas * grid.phis);
  for (let p = 0; p < grid.phis; p++) for (let t = 0; t < grid.thetas; t++) out[p * grid.thetas + t] = gain(90 - t * dTheta, (360 - p * dPhi) % 360);
  return { grid, gain: out };
};
/** Toward 90 degrees, 3 dB less behind, and a peak at `best` up. */
const beam = (best: number) => (up: number, bearing: number) => 10 - Math.abs(up - best) / 10 - (bearing === 90 ? 0 : 3);

describe("gain at the angles that matter", () => {
  it("is the plain average of the dBi, in the direction of the peak", () => {
    const f = figures(pattern(beam(20)));
    expect(f.bearing).toBe(90); expect(f.elevation).toBe(20);
    expect(f.dx).toBeCloseTo((8.2 + 8.4 + 8.6 + 8.8 + 9) / 5, 4); // 2, 4, 6, 8, and 10 degrees
    expect(f.nvis).toBeCloseTo([76, 78, 80, 82, 84, 86, 88].reduce((t, up) => t + 10 - (up - 20) / 10, 0) / 7, 4);
  });
  it("is for long distances up to a best angle of 60 degrees, and for the region above that", () => {
    const of = (best: number, step: number) => REACH[reach(figures(pattern(beam(best), step)))].label;
    expect(of(44, 2)).toBe("DX gain"); expect(of(60, 3)).toBe("DX gain"); expect(of(60, 2)).toBe("DX gain"); expect(of(62, 2)).toBe("NVIS gain"); expect(of(90, 2)).toBe("NVIS gain");
  });
  it("has its best angle at the lowest of many equal lobes, and in the middle of a beam that points up", () => {
    const lobes = (waves: number) => (up: number) => 20 * Math.log10(Math.abs(Math.sin(2 * Math.PI * waves * Math.sin((up * Math.PI) / 180))) + 1e-4) - up / 30; // the soil reflects less, the steeper the angle
    for (const [waves, step] of [[16, 0.25], [40, 0.25], [79, 0.1], [95, 0.1], [110, 0.1], [192, 0.05]]) {
      const first = (Math.asin(1 / (4 * waves)) * 180) / Math.PI, f = figures(pattern(lobes(waves), step)); expect(f.elevation, `${waves} wavelengths up`).toBeLessThan(3 * first + step); expect(f.elevation).toBeGreaterThan(0);
      expect(Math.abs(figures(pattern((up) => lobes(waves)(up) - 12 * ((up - 30) / 30) ** 2, step)).elevation - 30), `${waves} wavelengths up, tilted`).toBeLessThan(4);
    }
    expect(figures(pattern((up) => lobes(3)(up) - (up < 10 ? 1 : 0), 1)).elevation).toBe(14); // few lobes, each as strong as the pattern says
    for (let waves = 231; waves < 12_000; waves *= 1.11) { // more lobes than steps
      const h = waves * 0.002, { dTheta } = gridFor({ ground: { kind: "real", er: 13, sigma: 0.005 }, wires: [{ a: [0, 0, h], b: [0.001, 0, h] }] } as never, 299.792458 / 0.002);
      const f = figures(pattern(lobes(waves), dTheta)); expect(f.elevation, `${waves} wavelengths up`).toBeLessThan(0.6); expect(f.elevation).toBeGreaterThan(0);
      expect(Math.abs(figures(pattern((up) => lobes(waves)(up) - 12 * ((up - 30) / 30) ** 2, dTheta)).elevation - 30), `${waves} wavelengths up, tilted`).toBeLessThan(4);
    }
  });
  it("is nearly the same from the rough pattern while something is dragged", () => {
    const low = (up: number) => 20 * Math.log10(Math.sin((up * Math.PI) / 60) + 1e-5); // nothing at the horizon, and most at 30 degrees
    expect(figures(pattern(low, 3)).dx).toBeCloseTo(figures(pattern(low)).dx, 1);
  });
});
