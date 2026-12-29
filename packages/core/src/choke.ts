// The impedance of a choke from its turns: coax wound on ferrite cores or put through beads, or a coil of coax without a core.
// Compared with published measurements of 50 chokes on ferrite from 1 to 30 MHz, half of the points are within 9% and four of five within 26%.
// Coils without a core resonate within 5% of where 6 measured ones of thin coax did, and up to a third too high for short coils of thick coax.

import { coilInductance } from "./coil.ts";
import { propText } from "./specs.ts";
import type { Block } from "./project.ts";

export type ChokeSpec =
  | { kind: "ferrite"; core: string; ferrite: string; turns: number; cores: number }
  | { kind: "winding"; l: number; c: number; q: number };

/** Outer and inner diameter, and height, in meters. */
const CORES: Record<string, [outer: number, inner: number, height: number]> = { FT240: [0.061, 0.03555, 0.0127], FT140: [0.03555, 0.023, 0.0127], bead: [0.0259, 0.0128, 0.0286] };

/** Complex permeability at these frequencies in MHz, from the manufacturer's data. */
const AT = [0.1, 0.3, 0.5, 1, 1.5, 2, 3, 4, 5, 7, 10, 14, 20, 30, 45, 70, 100, 150, 220, 300, 500, 1000];
const FERRITES: Record<string, { stores: number[]; loses: number[] }> = {
  31: { stores: [1400, 1390, 1390, 1400, 1160, 981, 687, 532, 439, 336, 264, 212, 163, 114, 73.3, 42.2, 25.3, 10.2, 1.55, 0.533, 0, 0], loses: [41.6, 107, 183, 463, 622, 735, 703, 623, 553, 452, 366, 305, 256, 208, 165, 129, 103, 74.7, 51.4, 38.7, 23.7, 12.5] },
  43: { stores: [809, 809, 812, 851, 900, 905, 778, 635, 530, 399, 297, 227, 170, 117, 74.9, 40.5, 21.8, 9.3, 3.24, 0.548, 0, 0], loses: [7.77, 13.1, 18.9, 48, 111, 224, 386, 433, 431, 396, 343, 293, 247, 203, 162, 122, 92.7, 65.2, 45.9, 34.3, 21.1, 11.7] },
  52: { stores: [268, 267, 266, 265, 266, 267, 268, 283, 294, 299, 259, 190, 138, 104, 83.6, 63.4, 47.9, 30.1, 16.6, 7.84, 0, 0], loses: [3.14, 2.74, 2.74, 3.1, 4.03, 4.69, 5.62, 13.1, 18.9, 65.9, 134, 148, 131, 105, 88.5, 76.7, 69, 59.3, 48.7, 40, 25.6, 14.2] },
  61: { stores: [124, 124, 124, 124, 124, 124, 124, 124, 125, 126, 129, 134, 149, 152, 90.9, 56.5, 39.8, 25.7, 15.4, 8.81, 1.75, 0], loses: [0.497, 0.497, 0.497, 0.497, 0.515, 0.494, 0.566, 0.649, 0.73, 0.939, 1.45, 3.07, 12.7, 68.8, 86.9, 71.1, 60, 49.1, 39.8, 32.7, 22.2, 12.2] },
};

function between(y: number[], f: number): number {
  if (f <= AT[0]) return y[0];
  const i = AT.findIndex((x) => x >= f);
  if (i < 0) return y[y.length - 1];
  return y[i - 1] + ((y[i] - y[i - 1]) * Math.log(f / AT[i - 1])) / Math.log(AT[i] / AT[i - 1]);
}

/** Picofarads between the turns, fitted to the measurements. Type 31 conducts better than the others, which adds to it. */
const strayOn = (ferrite: string, turns: number, cores: number) => (ferrite === "31" ? 0.25 * turns * cores ** 0.4 : 0.09 * turns * cores ** 0.7);

/** In ohms, at a frequency in MHz. */
export function chokeImpedance(s: ChokeSpec, f: number): { re: number; im: number } {
  const w = 2 * Math.PI * f * 1e6;
  let re: number, im: number, c: number;
  if (s.kind === "winding") [re, im, c] = [(w * s.l) / s.q, w * s.l, s.c];
  else {
    const [outer, inner, height] = CORES[s.core] ?? CORES.FT240, u = FERRITES[s.ferrite] ?? FERRITES[31], k = w * 2e-7 * height * Math.log(outer / inner) * s.turns ** 2 * s.cores;
    [re, im, c] = [k * between(u.loses, f), k * between(u.stores, f), strayOn(s.ferrite, s.turns, s.cores) * 1e-12];
  }
  const size = re * re + im * im, g = re / size, b = w * c - im / size, all = g * g + b * b; // in parallel with the capacitance
  return { re: g / all, im: -b / all };
}

/** What a choke is given by, or null if that is its impedance. `val` reads its settings. */
export function chokeSpec(b: Block, val: (key: string) => number): ChokeSpec | null {
  switch (propText(b, "setBy")) {
    case "core": return { kind: "ferrite", core: propText(b, "core"), ferrite: propText(b, "ferrite"), turns: val("turns"), cores: val("cores") };
    case "air": {
      const turns = val("turns"), diameter = val("coilDiameter"), length = val("coilLength"), [d, l] = [diameter * 100, length * 100];
      const stray = 1.25 * (0.1126 * l + 0.08 * d + 0.27 * Math.sqrt(d ** 3 / l)); // Medhurst's formula, and what the jacket and the ends add in the measurements
      return { kind: "winding", l: Math.max(1e-12, coilInductance({ turns, diameter, length, wire: Math.min(0.007, (0.75 * length) / turns, diameter / 2) })), c: stray * 1e-12, q: 200 };
    }
    default: return null;
  }
}

/** A choke for these frequencies: the one whose resistance is the highest where it is the lowest, also if its resonance is somewhere else than computed. Resistance always helps, but a reactance can cancel that of the coax. */
export function chokeFor(mhz: number[]): { core: string; ferrite: string; turns: number; cores: number } {
  const high = Math.min(...mhz) > 50, sizes = high ? [{ core: "bead", turns: 1, cores: 5 }] : Array.from({ length: 10 }, (_, i) => ({ core: "FT240", turns: i + 5, cores: 1 }));
  const all = sizes.flatMap((s) => Object.keys(FERRITES).map((ferrite) => ({ ...s, ferrite }))), worst = (s: (typeof all)[number]) => Math.min(...mhz.flatMap((f) => [0.75, 1, 1.33].map((k) => chokeImpedance({ kind: "ferrite", ...s }, f * k).re)));
  return all.reduce((a, b) => (worst(b) > worst(a) ? b : a));
}
