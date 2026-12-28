// The coax that people use for a band, and how much of it. For designs, for coax that is added, and for the fixes.

import { evaluate } from "./formula.ts";
import type { Project } from "./project.ts";
import { LIGHT, toInput, type UnitSystem } from "./units.ts";

/**
 * From 2.3 GHz up, the loss of even a few meters is too much, so that stations have at least their last stage right at the antenna. Below that
 * the cable goes to the shack: down from the feedpoint, and some way beyond, which people keep shorter on VHF and UHF.
 */
const USUAL: { upTo: number; cable: string; beyond?: number; least?: number; short?: number }[] = [
  { upTo: 35, cable: "RG-213", beyond: 10, least: 20 }, { upTo: 800, cable: "LMR-400", beyond: 5, least: 10 }, { upTo: 2000, cable: "LMR-600", beyond: 5, least: 10 },
  { upTo: 8000, cable: "LMR-400", short: 1 }, { upTo: 20000, cable: "LMR-240", short: 0.3 }, { upTo: 30000, cable: "0.141 semi-rigid", short: 0.1 },
  { upTo: 60000, cable: "0.086 semi-rigid", short: 0.1 }, { upTo: Infinity, cable: "Lossless 50 ohm", short: 0.1 }, // no coax works there
];
/** The bands of a project in MHz. Their names are wavelengths. */
const inMHz = (p: Project) => p.bands.flatMap((b) => { try { return [LIGHT / evaluate(b, "length")]; } catch { return []; } });
export const highest = (p: Project) => Math.max(0, ...inMHz(p));
export const lowest = (p: Project) => Math.min(Infinity, ...inMHz(p));

/** `height` is that of the feedpoint. The length is in meters. */
export function usualCoax(p: Project, height = 10): { cable: string; length: number; hf: boolean } {
  const f = lowest(p) < 2000 ? Math.min(highest(p), 1999) : highest(p), u = USUAL.find((x) => f < x.upTo)!; // an antenna for lower bands too isn't right at the radio
  return { cable: u.cable, length: u.short ?? Math.max(u.least!, Math.round(height + u.beyond!)), hf: u === USUAL[0] };
}

/** A round length in feet, or in inches if it is short. From `fives` feet on, in steps of 5. */
export function wholeFeet(metres: number, fives: number): string {
  const n = metres / 0.3048, inches = Math.max(1, Math.round(n * 12));
  return n > fives ? `${Math.round(n / 5) * 5} ft` : n > 2 ? `${Math.round(n)} ft` : inches % 12 ? `${inches} in` : `${inches / 12} ft`;
}
/** The same as settings of a new block, with a round number in either system of units. */
export function newCoax(p: Project, height?: number, units?: UnitSystem): { type: "feedline"; cable: string; length: string } {
  const { cable, length } = usualCoax(p, height);
  return { type: "feedline", cable, length: units === "feet" ? wholeFeet(length, 10) : toInput(length, "length") };
}
