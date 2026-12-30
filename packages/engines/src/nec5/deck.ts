// Writes NEC-5 input. Only conductors and driven terminal pairs go in: lines, transformers, and loads are solved in our code.

import { dist, type Ground, type Mesh, type MeshRules, type MeshPort, type Vec3 } from "@app/core";
import { boomLoads, gridFor, insulated, n, ohmsPerMeter } from "../cards.ts";

/** Short segments near open ends and feedpoints matter most where voltage is high. */
export const NEC5_RULES: MeshRules = { density: 50, tips: 1 / 32, feeds: 1 / 8, ends: 1 / 8, loads: null, shortest: 1, reach: 1.5, joins: 1e-4 };

/** Wires of different strands or sizes get their own tag. Copies made by symmetry share their original's tag. */
const tagOf = (wire: number) => wire + 1;

/** Segment and end that a source sits on, and the sign that turns the engine's voltage into ours. */
export function sourceAt(m: Mesh, p: MeshPort) {
  const w = m.wires[p.wire];
  // The engine's positive direction runs along the wire. Ours runs from the junction into the conductor.
  return { tag: tagOf(p.wire), segment: p.end === 0 ? 1 : w.segments, end: p.end + 1, sign: p.end === 0 ? 1 : -1 };
}

export const groundCard = (g: Ground, table?: string) =>
  g.kind === "free" ? null : g.kind === "perfect" ? "GN 1" : `GN 0 0 0 0 ${n(g.er)} ${n(g.sigma)}${table ? ` 1 0 ${table}` : ""}`;

export interface DeckPoint { f: number; pattern: false | "rough" | "full"; table?: string }

/** The most resistance, in ohms, that conductors outside a ring of radials may have for the ring to be kept. */
export const RING = { most: 0.2 };

/**
 * NEC-5 is several times faster when a ring of radials is written as one radial and a number of copies. But then it ignores the resistance and the
 * insulation of every wire outside the ring, and what a metal boom does to it, without a word. So a ring is kept only if there is nothing to lose.
 */
function keepsRing(m: Mesh, f: number): boolean {
  const others = m.wires.slice(m.symmetry!.sector);
  return !others.some((w) => w.insulation || w.boom) && others.reduce((t, w) => t + (w.conductivity ? ohmsPerMeter(w.radius, w.conductivity, f) * dist(w.a, w.b) : 0), 0) <= RING.most;
}

export function writeDeck(m: Mesh, points: DeckPoint[]): string {
  const out = ["CE antenna-builder"], sector = m.symmetry?.sector ?? 0, copies = m.symmetry?.copies ?? 0;
  const put = (i: number, turn = 0) => {
    const w = m.wires[i], cos = Math.cos(turn), sin = Math.sin(turn), at = ([x, y, z]: Vec3) => (turn ? [x * cos - y * sin, x * sin + y * cos, z] : [x, y, z]);
    out.push(`GW ${tagOf(i)} ${w.segments} ${[...at(w.a), ...at(w.b)].map(n).join(" ")} ${n(insulated(w).radius)}`);
  };
  const ring = sector > 0 && keepsRing(m, Math.max(...points.map((p) => p.f)));
  // Written out or not, the copies have the same tags and come in the same order, so nothing else depends on it.
  for (let k = 0; k < (ring ? 1 : copies); k++) for (let i = 0; i < sector; i++) put(i, (2 * Math.PI * k) / copies);
  if (ring) out.push(`GR 0 ${copies}`);
  for (let i = sector; i < m.wires.length; i++) put(i);
  out.push(`GE ${m.ground.kind === "free" ? 0 : m.touchesSoil ? -1 : 1}`);
  m.wires.forEach((w, i) => {
    const { conductivity, henriesPerMetre: l } = insulated(w);
    if (conductivity) out.push(`LD 5 ${tagOf(i)} 0 0 ${conductivity.toExponential(3)}`);
    if (l) out.push(`LD 2 ${tagOf(i)} 0 0 0 ${l.toExponential(5)} 0`);
    for (const x of boomLoads(w)) out.push(`LD 2 ${tagOf(i)} ${x.segment} ${x.segment} 0 ${x.henriesPerMetre.toExponential(5)} 0`);
  });
  for (const p of points) {
    const grid = gridFor(m, p.f, p.pattern === "rough");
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
