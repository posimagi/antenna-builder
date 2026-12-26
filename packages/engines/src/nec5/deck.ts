// Writes NEC-5 input. Only conductors and driven terminal pairs go in: lines, transformers, and loads are solved in our code.

import type { Ground, Mesh, MeshPort, MeshWire } from "@app/core";
import type { Grid } from "../types.ts";

const MU0 = 4e-7 * Math.PI;
const n = (v: number) => (Math.abs(v) < 1e-9 ? "0" : String(+v.toPrecision(8)));

/** Wires of different strands or sizes get their own tag. Copies made by symmetry share their original's tag. */
const tagOf = (wire: number) => wire + 1;

/**
 * Insulation acts like a slightly thicker bare wire with some added inductance. Good for thin insulation in air.
 * See docs/research/nec5-engine.md.
 */
export function insulated(w: MeshWire): { radius: number; henriesPerMetre: number } {
  if (!w.insulation) return { radius: w.radius, henriesPerMetre: 0 };
  const k = 1 - 1 / w.insulation.er, ratio = (w.radius + w.insulation.thickness) / w.radius;
  return { radius: w.radius * ratio ** k, henriesPerMetre: (MU0 / (2 * Math.PI)) * k * Math.log(ratio) };
}

/** Segment and end that a source sits on, and the sign that turns the engine's voltage into ours. */
export function sourceAt(m: Mesh, p: MeshPort) {
  const w = m.wires[p.wire];
  // The engine's positive direction runs along the wire. Ours runs from the junction into the conductor.
  return { tag: tagOf(p.wire), segment: p.end === 0 ? 1 : w.segments, end: p.end + 1, sign: p.end === 0 ? 1 : -1 };
}

export function gridFor(ground: Ground, rough = false): Grid {
  if (rough) return ground.kind === "free" ? { thetas: 37, phis: 37, dTheta: 5, dPhi: 10 } : { thetas: 31, phis: 37, dTheta: 3, dPhi: 10 };
  return ground.kind === "free" ? { thetas: 61, phis: 73, dTheta: 3, dPhi: 5 } : { thetas: 46, phis: 73, dTheta: 2, dPhi: 5 };
}

export const groundCard = (g: Ground, table?: string) =>
  g.kind === "free" ? null : g.kind === "perfect" ? "GN 1" : `GN 0 0 0 0 ${n(g.er)} ${n(g.sigma)}${table ? ` 1 0 ${table}` : ""}`;

export interface DeckPoint { f: number; pattern: false | "rough" | "full"; table?: string }

export function writeDeck(m: Mesh, points: DeckPoint[]): string {
  const out = ["CE antenna-builder"];
  m.wires.forEach((w, i) => {
    if (m.symmetry && i === m.symmetry.sector) out.push(`GR 0 ${m.symmetry.copies}`);
    out.push(`GW ${tagOf(i)} ${w.segments} ${[...w.a, ...w.b].map(n).join(" ")} ${n(insulated(w).radius)}`);
  });
  if (m.symmetry && m.wires.length === m.symmetry.sector) out.push(`GR 0 ${m.symmetry.copies}`);
  out.push(`GE ${m.ground.kind === "free" ? 0 : m.touchesSoil ? -1 : 1}`);
  m.wires.forEach((w, i) => {
    if (w.conductivity) out.push(`LD 5 ${tagOf(i)} 0 0 ${w.conductivity.toExponential(3)}`);
    const l = insulated(w).henriesPerMetre;
    if (l) out.push(`LD 2 ${tagOf(i)} 0 0 0 ${l.toExponential(5)} 0`);
  });
  for (const p of points) {
    const grid = gridFor(m.ground, p.pattern === "rough");
    out.push(`FR 0 1 0 0 ${n(p.f)}`);
    const g = groundCard(m.ground, p.table);
    if (g) out.push(g);
    out.push(p.pattern ? "PT 0" : "PT -1");
    m.ports.forEach((_, driven) => {
      m.ports.forEach((q, i) => {
        const s = sourceAt(m, q);
        // Undriven ports still need a source, so that the engine prints their current.
        out.push(`EX 0 ${s.tag} ${s.segment} ${s.end} ${i === driven ? s.sign : 1e-12} 0`);
      });
      out.push(p.pattern ? `RP 0 ${grid.thetas} ${grid.phis} 1000 0 0 ${grid.dTheta} ${grid.dPhi}` : "XQ");
    });
  }
  out.push("EN", "");
  return out.join("\r\n");
}
