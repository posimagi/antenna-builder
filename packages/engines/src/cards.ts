// What NEC-2 and NEC-5 have in common when their input is written.

import type { Ground, MeshWire } from "@app/core";
import type { Grid } from "./types.ts";

const MU0 = 4e-7 * Math.PI;
export const n = (v: number) => (Math.abs(v) < 1e-9 ? "0" : String(+v.toPrecision(8)));

/**
 * Insulation acts like a slightly thicker bare wire with some added inductance. Good for thin insulation in air.
 * See docs/research/nec5-engine.md.
 */
export function insulated(w: MeshWire): { radius: number; henriesPerMetre: number } {
  if (!w.insulation) return { radius: w.radius, henriesPerMetre: 0 };
  const k = 1 - 1 / w.insulation.er, ratio = (w.radius + w.insulation.thickness) / w.radius;
  return { radius: w.radius * ratio ** k, henriesPerMetre: (MU0 / (2 * Math.PI)) * k * Math.log(ratio) };
}

export function gridFor(ground: Ground, rough = false): Grid {
  if (rough) return ground.kind === "free" ? { thetas: 37, phis: 37, dTheta: 5, dPhi: 10 } : { thetas: 31, phis: 37, dTheta: 3, dPhi: 10 };
  return ground.kind === "free" ? { thetas: 61, phis: 73, dTheta: 3, dPhi: 5 } : { thetas: 46, phis: 73, dTheta: 2, dPhi: 5 };
}
