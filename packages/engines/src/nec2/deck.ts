// Writes the input of NEC-2 and NEC-4. Like NEC-5's, it has only conductors and driven terminal pairs: everything else is solved in our code.

import { dist, type Mesh, type MeshWire, type Vec3 } from "@app/core";
import { boomLoads, gridFor, insulated, n, rounded } from "../cards.ts";

/** `sign` turns the engine's voltage into ours, which runs from the junction into the conductor. */
export interface Source { wire: number; segment: number; sign: 1 | -1 }
/** The wires as the engine gets them: those of the mesh in the same order, and then the ones laid across a feedpoint. */
export interface Plan { wires: MeshWire[]; sources: Source[] }
export interface Nec2Point { f: number; pattern: false | "rough" | "full" }

/**
 * NEC-2 and NEC-4 put a source in the middle of a segment, and our feedpoints are at the end of a wire. Where two wires meet there in a straight line, one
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
        // What a boom takes from the segments on both sides goes to the one across the gap.
        const taken = [{ o: w, e: p.end }, x].flatMap(({ o, e }) => { const last = e ? o.segments : 1, own = o.boom?.filter((q) => q.segment === last) ?? []; if (own.length) o.boom = o.boom!.filter((q) => q.segment !== last); return own; });
        wires.push({ ...w, segments: 1, a: theirs, b: mine, boom: taken.length ? [{ segment: 1, henries: taken.reduce((t, q) => t + q.henries, 0) }] : undefined });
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

/** Where versions of NEC want something different. */
export interface Dialect {
  /** Writes a ring of radials as one radial and a number of copies, which is faster. */
  rings: boolean;
  /** The kind of ground for real soil. */
  soil: number;
  /** The most characters on a line. Where a wire needs more, all coordinates get fewer digits, so that ends that meet still meet. */
  width: number;
}
export const NEC2_DIALECT: Dialect = { rings: true, soil: 2, width: Infinity };

/** The lines for the conductors. */
function wires(m: Mesh, p: Plan, dialect: Dialect, digits: number): string[] {
  const out = ["CE antenna-builder"], { sector, copies } = m.symmetry ?? { sector: 0, copies: 0 };
  const put = (i: number, turn = 0) => {
    const w = p.wires[i], cos = Math.cos(turn), sin = Math.sin(turn), at = ([x, y, z]: Vec3) => (turn ? [x * cos - y * sin, x * sin + y * cos, z] : [x, y, z]);
    out.push(`GW ${i + 1} ${w.segments} ${[...at(w.a), ...at(w.b), insulated(w).radius].map((v) => rounded(v, digits)).join(" ")}`);
  };
  // Written out or not, the copies have the same tags and come in the same order.
  for (let k = 0; k < (dialect.rings ? 1 : copies); k++) for (let i = 0; i < sector; i++) put(i, (2 * Math.PI * k) / copies);
  if (sector && dialect.rings) out.push(`GR 0 ${copies}`);
  for (let i = sector; i < p.wires.length; i++) put(i);
  return out;
}

export function writeNec2(m: Mesh, p: Plan, points: Nec2Point[], dialect = NEC2_DIALECT): string {
  const g = m.ground;
  let digits = 8, out = wires(m, p, dialect, digits);
  while (digits > 6 && out.some((l) => l.length > dialect.width)) out = wires(m, p, dialect, --digits);
  out.push(`GE ${g.kind === "free" ? 0 : m.touchesSoil ? -1 : 1}`);
  p.wires.forEach((w, i) => {
    const { conductivity, henriesPerMetre: l } = insulated(w);
    if (conductivity) out.push(`LD 5 ${i + 1} 0 0 ${conductivity.toExponential(3)}`);
    if (l) out.push(`LD 2 ${i + 1} 0 0 0 ${l.toExponential(5)} 0`);
    for (const x of boomLoads(w)) out.push(`LD 2 ${i + 1} ${x.segment} ${x.segment} 0 ${x.henriesPerMetre.toExponential(5)} 0`);
  });
  for (const { f, pattern } of points) {
    const grid = gridFor(m, f, pattern === "rough");
    out.push(`FR 0 1 0 0 ${n(f)}`);
    if (g.kind !== "free") out.push(g.kind === "perfect" ? "GN 1" : `GN ${dialect.soil} 0 0 0 ${n(g.er)} ${n(g.sigma)}`);
    out.push(pattern ? "PT 0" : "PT -1");
    p.sources.forEach((_, driven) => {
      // Feedpoints that aren't driven still need a source, so that their current is printed.
      p.sources.forEach((s, i) => out.push(`EX 0 ${s.wire + 1} ${s.segment} 0 ${i === driven ? s.sign : "1.0E-12"} 0`));
      out.push(pattern ? `RP 0 ${grid.thetas} ${grid.phis} 1000 0 0 ${grid.dTheta} ${grid.dPhi}` : "XQ");
    });
  }
  return [...out, "EN", ""].join("\n");
}
