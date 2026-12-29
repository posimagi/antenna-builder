import { describe, expect, it } from "vitest";
import { type Block, chokeFor, chokeImpedance, type ChokeSpec, chokeSpec } from "../src/index.ts";

const size = (s: ChokeSpec, f: number) => { const z = chokeImpedance(s, f); return Math.hypot(z.re, z.im); };
const on = (ferrite: string, turns: number, cores = 1, core = "FT240"): ChokeSpec => ({ kind: "ferrite", core, ferrite, turns, cores });
const coil = (turns: number, form: number, coax: number) => chokeSpec({ id: "c", type: "choke", setBy: "air" } as Block, (key) => ({ turns, coilDiameter: form + coax, coilLength: turns * coax })[key]!)!;

describe("chokes by their turns", () => {
  // Where published measurements with RG-58 cross a round impedance.
  it.each([
    ["31", 12, 1, 3.4, 4000], ["31", 12, 1, 19.5, 4000], ["31", 17, 1, 5.5, 8000], ["31", 9, 2, 16.3, 4000], ["43", 5, 1, 10.8, 1000], ["43", 9, 1, 3.5, 2000], ["43", 12, 1, 4.5, 4000], ["43", 17, 2, 17.7, 4000],
    ["52", 12, 1, 11.4, 4000], ["52", 9, 4, 22.6, 4000], ["61", 9, 1, 17.7, 2000], ["61", 12, 1, 11.4, 2000], ["61", 17, 1, 6.5, 2000],
  ])("type %s, %i turns, %i cores at %f MHz: %i ohms", (ferrite, turns, cores, f, ohms) => {
    const k = size(on(ferrite, turns, cores), f) / ohms;
    expect(k).toBeGreaterThan(0.75); expect(k).toBeLessThan(1.33);
  });

  it("is mostly resistance on type 31 and mostly reactance on type 61", () => {
    const lossy = chokeImpedance(on("31", 9), 14), pure = chokeImpedance(on("61", 9), 10);
    expect(lossy.re).toBeGreaterThan(Math.abs(lossy.im)); expect(pure.re).toBeLessThan(0.1 * pure.im);
  });

  it.each([[10, 0.108, 0.00495, 17.3], [15, 0.108, 0.00495, 13.5], [7, 0.178, 0.0103, 13.5]])("a coil of %i turns on %f m resonates where it was measured", (turns, form, coax, peak) => {
    const s = coil(turns, form, coax), at = Array.from({ length: 300 }, (_, i) => 5 + i / 10).reduce((a, f) => (size(s, f) > size(s, a) ? f : a));
    expect(at / peak).toBeGreaterThan(0.8); expect(at / peak).toBeLessThan(1.2);
  });

  it("suggests one with a high resistance on every band", () => {
    for (const bands of [[14.2], [3.6, 7.1], [1.9], [28.5], [3.6, 7.1, 14.2, 21.2, 28.5], [146]]) {
      const s = { kind: "ferrite" as const, ...chokeFor(bands) };
      for (const f of bands) expect(chokeImpedance(s, f).re, `${bands} at ${f}: ${JSON.stringify(s)}`).toBeGreaterThan(bands.length > 2 || f > 50 ? 1000 : 3000);
    }
  });
});
