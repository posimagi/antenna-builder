// Writes NEC-2 input. Like NEC-5's, it has only conductors and driven terminal pairs: everything else is solved in our code.

import { dist, type Mesh, type MeshWire, type Vec3 } from "@app/core";
import { gridFor, insulated, n } from "../cards.ts";

/** `sign` turns the engine's voltage into ours, which runs from the junction into the conductor. */
export interface Source { wire: number; segment: number; sign: 1 | -1 }
/** The wires as NEC-2 gets them: those of the mesh in the same order, and then the ones laid across a feedpoint. */
export interface Plan { wires: MeshWire[]; sources: Source[] }
export interface Nec2Point { f: number; pattern: false | "rough" | "full" }

/**
 * NEC-2 puts a source in the middle of a segment, and our feedpoints are at the end of a wire. Where two wires meet there in a straight line, one
 * segment is laid across the gap, with the source in its middle. Anywhere else, the source goes into the segment next to the feedpoint.
 */
export function plan(m: Mesh): Plan {
  const wires = m.wires.map((w) => ({ ...w })), sources: Source[] = [];
  const end = (w: MeshWire, e: 0 | 1) => (e ? w.b : w.a), ring = (i: number) => !!m.symmetry && i < m.symmetry.sector;
  /** The point at this distance from one end. */
  const from = (w: MeshWire, e: 0 | 1, d: number): Vec3 => { const a = end(w, e), b = end(w, e ? 0 : 1), k = d / dist(a, b); return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; };
  for (const p of m.ports) {
    const w = wires[p.wire], at = end(w, p.end), met = wires.flatMap((o, i) => ([0, 1] as const).filter((e) => i !== p.wire && dist(end(o, e), at) < 1e-6).map((e) => ({ o, i, e })));
    const x = met[0];
    if (met.length === 1 && x.o.radius === w.radius && !ring(p.wire) && !ring(x.i)) {
      const half = Math.min(dist(w.a, w.b) / w.segments, dist(x.o.a, x.o.b) / x.o.segments) / 2, mine = from(w, p.end, half), theirs = from(x.o, x.e, half);
      if (Math.abs(dist(mine, theirs) - 2 * half) < 1e-6) {
        wires.push({ ...w, segments: 1, a: theirs, b: mine });
        if (p.end) w.b = mine; else w.a = mine;
        if (x.e) x.o.b = theirs; else x.o.a = theirs;
        sources.push({ wire: wires.length - 1, segment: 1, sign: 1 });
        continue;
      }
    }
    sources.push({ wire: p.wire, segment: p.end ? w.segments : 1, sign: p.end ? -1 : 1 });
  }
  return { wires, sources };
}

export function writeNec2(m: Mesh, p: Plan, points: Nec2Point[]): string {
  const out = ["CE antenna-builder"], g = m.ground;
  p.wires.forEach((w, i) => {
    if (m.symmetry && i === m.symmetry.sector) out.push(`GR 0 ${m.symmetry.copies}`);
    out.push(`GW ${i + 1} ${w.segments} ${[...w.a, ...w.b].map(n).join(" ")} ${n(insulated(w).radius)}`);
  });
  if (m.symmetry && p.wires.length === m.symmetry.sector) out.push(`GR 0 ${m.symmetry.copies}`);
  out.push(`GE ${g.kind === "free" ? 0 : 1}`);
  p.wires.forEach((w, i) => {
    const { conductivity, henriesPerMetre: l } = insulated(w);
    if (conductivity) out.push(`LD 5 ${i + 1} 0 0 ${conductivity.toExponential(3)}`);
    if (l) out.push(`LD 2 ${i + 1} 0 0 0 ${l.toExponential(5)} 0`);
  });
  for (const { f, pattern } of points) {
    const grid = gridFor(m, f, pattern === "rough");
    out.push(`FR 0 1 0 0 ${n(f)}`);
    if (g.kind !== "free") out.push(g.kind === "perfect" ? "GN 1" : `GN 2 0 0 0 ${n(g.er)} ${n(g.sigma)}`);
    out.push(pattern ? "PT 0" : "PT -1");
    p.sources.forEach((_, driven) => {
      // Feedpoints that aren't driven still need a source, so that their current is printed.
      p.sources.forEach((s, i) => out.push(`EX 0 ${s.wire + 1} ${s.segment} 0 ${i === driven ? s.sign : 1e-12} 0`));
      out.push(pattern ? `RP 0 ${grid.thetas} ${grid.phis} 1000 0 0 ${grid.dTheta} ${grid.dPhi}` : "XQ");
    });
  }
  return [...out, "EN", ""].join("\n");
}
