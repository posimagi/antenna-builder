// What NEC-2 and NEC-5 have in common when their input is written.

import { dist, type Mesh, type MeshWire } from "@app/core";
import type { Grid } from "./types.ts";

const MU0 = 4e-7 * Math.PI;
/** A number with this many digits. */
export const rounded = (v: number, digits: number) => (Math.abs(v) < 1e-9 ? "0" : String(+v.toPrecision(digits)));
export const n = (v: number) => rounded(v, 8);

/**
 * Insulation acts like a slightly thicker bare wire with some added inductance. Good for thin insulation in air.
 */
export function insulated(w: MeshWire): { radius: number; henriesPerMetre: number; conductivity: number | null } {
  if (!w.insulation) return { radius: w.radius, henriesPerMetre: 0, conductivity: w.conductivity };
  const k = 1 - 1 / w.insulation.er, ratio = (w.radius + w.insulation.thickness) / w.radius;
  // The metal is as thin as before, so the thicker wire gets a lower conductivity, for the same resistance.
  return { radius: w.radius * ratio ** k, henriesPerMetre: (MU0 / (2 * Math.PI)) * k * Math.log(ratio), conductivity: w.conductivity && w.conductivity / ratio ** (2 * k) };
}

/** For each segment that a metal boom takes some inductance from: how much per meter of it. */
export const boomLoads = (w: MeshWire) => (w.boom ?? []).map(({ segment, henries }) => ({ segment, henriesPerMetre: (-henries * w.segments) / dist(w.a, w.b) }));

/** Resistance of a meter of round conductor, where the current keeps to its skin. Within half a percent of what the engines use. */
export function ohmsPerMeter(radius: number, conductivity: number, f: number) {
  const skin = Math.sqrt(1 / (Math.PI * f * 1e6 * MU0 * conductivity));
  return 1 / (Math.PI * conductivity * (skin < radius ? skin * (2 * radius - skin) : radius * radius));
}

/** How far a step is from a whole number of lobes, 0 to 0.5. At 0, it hits each lobe at the same spot, and the average over them is wrong. */
const spread = (step: number, tall: number) => { const lobes = (step * Math.PI * tall) / 180; return Math.abs(lobes - Math.round(lobes)); };
/** Steps for the highest antennas, the usual one first. A degree is a whole number of each, and of two of them, for the 3D view and for rough patterns. */
const FINEST = [20, 18, 22, 26, 24, 28, 30, 32, 34].map((x) => 1 / x);
const highUp = (tall: number) => FINEST.find((x) => spread(x, tall) > 0.1 && spread(2 * x, tall) > 0.1) ?? FINEST[0];
/**
 * Directions of the pattern. An antenna that is many wavelengths up has many narrow lobes, above one another. Steps of 2° would then miss the lobes, or hit
 * only the gaps between them, and gain, best angle, and radiated power would all be wrong. So the steps get finer with the height in wavelengths, where the
 * reflection in the soil counts as well. Around the compass, 5° is enough up to a length of 8 wavelengths.
 *
 * Each lobe gets at least seven steps, down to 0.25°. From there on, there are so many lobes that two and a half steps for each still find the strongest.
 * With more than 230 wavelengths, not every lobe gets a step. The averages are still right, as long as the steps don't fall in with the lobes, and finer
 * ones would only take longer: each direction is a line that the engine writes.
 */
export function gridFor(m: Mesh, f: number, rough = false): Grid {
  const free = m.ground.kind === "free", lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], wave = 299.792458 / f;
  for (const w of m.wires) for (const q of [w.a, w.b]) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i]); hi[i] = Math.max(hi[i], q[i]); }
  const long = Math.hypot(hi[0] - lo[0], hi[1] - lo[1]) / wave, tall = (free ? hi[2] - lo[2] : 2 * hi[2]) / wave, most = free ? 3 : 2;
  const up = [most, 1, 0.5, 0.25].find((x) => x * tall <= 8) ?? [0.25, 0.1, 0.05].find((x) => x * tall <= 23) ?? highUp(tall), round = [5, 3].find((x) => x * long <= 40) ?? 2;
  const dTheta = !rough ? up : up < most ? up * 2 : free ? 5 : 3, dPhi = !rough ? round : round < 5 ? round * 2 : 10;
  return { thetas: Math.round((free ? 180 : 90) / dTheta) + 1, phis: 360 / dPhi + 1, dTheta, dPhi };
}
