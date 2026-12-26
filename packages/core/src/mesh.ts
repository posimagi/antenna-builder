// Divides conductors into straight wires with segment counts, for engines that place sources at segment ends.

import type { Compiled, Ground, Piece, Strand } from "./compile.ts";
import { CONDUCTIVITY, INSULATION } from "./materials.ts";
import { LIGHT } from "./units.ts";
import { dist, lerp, type Vec3 } from "./vec.ts";

export interface MeshWire {
  /** Strand it came from. Results are mapped back through this. */
  strand: number;
  block: string;
  segments: number;
  a: Vec3;
  b: Vec3;
  radius: number;
  conductivity: number | null;
  insulation: { thickness: number; er: number } | null;
  buried: boolean;
}

/** A source position: a wire of the mesh, and the end of it that the gap is at. */
export interface MeshPort { wire: number; end: 0 | 1 }

export interface Mesh {
  wires: MeshWire[];
  /** The first `sector` wires are repeated `copies` times about a vertical axis through x = y = 0. */
  symmetry: { sector: number; copies: number } | null;
  ports: MeshPort[];
  ground: Ground;
  touchesSoil: boolean;
  segments: number;
  /** Moved by this much, so that a ring of radials is centered on the axis. Subtract to get back to real positions. */
  shift: Vec3;
}

/** Fewest segments per half wavelength: coarse while something is being dragged, fine once it stops. */
export const DENSITY = { coarse: 20, fine: 40 } as const;
export type Quality = keyof typeof DENSITY;

/** Wavelength inside soil is much shorter, so buried wires need shorter segments. */
export function soilWavelength(g: Ground, f: number): number {
  if (g.kind !== "real") return LIGHT / f;
  const loss = (g.sigma * 17975.1) / f; // sigma / (omega * epsilon0), f in MHz
  const mag = Math.hypot(g.er, loss), n = Math.sqrt((mag + g.er) / 2);
  return LIGHT / f / n;
}

/**
 * In salt water the current on a radial fades within about one wavelength of the water, which is half a meter on 40 m. Short segments
 * matter up to there and only cost time beyond it.
 */
function graded(q: Piece, wave: number, reach: number): { piece: Piece; far: boolean }[] {
  const length = dist(q.a, q.b), near = wave * reach;
  if (length < near * 1.5) return [{ piece: q, far: false }];
  const m = lerp(q.a, q.b, near / length);
  return [{ piece: { ...q, b: m }, far: false }, { piece: { ...q, a: m }, far: true }];
}
/** How much of a buried radial gets short segments, in wavelengths in the soil. */
export const NEAR_HUB = 1.5;

export function mesh(c: Compiled, ground: Ground, topMHz: number, quality: Quality = "fine", reach = NEAR_HUB): Mesh {
  const air = LIGHT / topMHz / 2 / DENSITY[quality];
  const wave = soilWavelength(ground, topMHz), soil = Math.min(air * 2, wave / 16);
  const real = ground.kind === "real";

  // The ring with the most copies uses the engine's symmetry, which has to be about the origin.
  const rings = c.strands.map((s, i) => ({ s, i })).filter((x) => x.s.copies);
  const main = rings.sort((a, b) => b.s.copies!.count - a.s.copies!.count)[0];
  const useRing = main && main.s.copies!.count > 1 ? main : null;
  const shift: Vec3 = useRing ? [-useRing.s.copies!.center[0], -useRing.s.copies!.center[1], 0] : [0, 0, 0];
  const move = (v: Vec3): Vec3 => [v[0] + shift[0], v[1] + shift[1], v[2]];

  const wires: MeshWire[] = [], edges = new Map<number, [number, number]>();
  const put = (s: Strand, strand: number, turn = 0, center: Vec3 = [0, 0, 0]) => {
    const first = wires.length, cos = Math.cos(turn), sin = Math.sin(turn);
    const spin = (v: Vec3): Vec3 => {
      if (!turn) return move(v);
      const x = v[0] - center[0], y = v[1] - center[1];
      return move([center[0] + x * cos - y * sin, center[1] + x * sin + y * cos, v[2]]);
    };
    const wet = s.copies && real ? s.pieces.flatMap((q) => (Math.max(q.a[2], q.b[2]) < -1e-6 ? graded(q, wave, reach) : [{ piece: q, far: false }])) : s.pieces.map((piece) => ({ piece, far: false }));
    for (const { piece: q, far } of wet) {
      const length = dist(q.a, q.b), buried = real && Math.min(q.a[2], q.b[2]) < -1e-6;
      const want = Math.ceil(length / (buried ? (far ? Math.min(air * 2, soil * 8) : soil) : air) - 1e-6);
      // Shorter than a radius gains nothing. NEC-5 stays accurate down to there (`short_pieces` in research/scripts/experiments.py).
      const most = Math.max(1, Math.floor(length / q.radius));
      const least = s.pieces.length === 1 ? Math.min(4, most) : 1;
      wires.push({
        strand, block: s.block, segments: Math.max(least, Math.min(want, most)), a: spin(q.a), b: spin(q.b), radius: q.radius,
        conductivity: CONDUCTIVITY[s.material] === undefined ? CONDUCTIVITY.copper : CONDUCTIVITY[s.material], insulation: buried ? null : INSULATION[s.insulation] ?? null, buried,
      });
    }
    edges.set(strand, [first, wires.length - 1]);
  };

  if (useRing) put(useRing.s, useRing.i);
  const sector = wires.length;
  c.strands.forEach((s, i) => {
    if (s === useRing?.s) return;
    if (!s.copies) { put(s, i); return; }
    for (let k = 0; k < s.copies.count; k++) put(s, i, (2 * Math.PI * k) / s.copies.count, s.copies.center);
  });

  const copies = useRing ? useRing.s.copies!.count : 1;
  return {
    wires, ground, shift,
    symmetry: useRing ? { sector, copies } : null,
    ports: c.ports.map((p) => ({ wire: edges.get(p.strand)![p.end], end: p.end })),
    touchesSoil: real && wires.some((w) => w.buried),
    segments: wires.reduce((n, w, i) => n + w.segments * (i < sector && useRing ? copies : 1), 0),
  };
}
