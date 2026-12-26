// The feed system as a circuit. The engine supplies the antenna as a matrix of admittances between its terminal pairs;
// coax, transformers, coils, and chokes are added here. Changing any of them therefore needs no engine run.

import type { CircuitPart, LoadSpec, Port } from "@app/core";
import { LIGHT } from "@app/core";
import { type Cable, cableOf } from "@app/parts";
import { cabs, cadd, cdiv, cmul, cscale, csub, type Cx, cx, rdot, solveLinear } from "./complex.ts";

export const reflection = (z: Cx, z0: number) => cdiv(csub(z, cx(z0)), cadd(z, cx(z0)));
export const swrOf = (z: Cx, z0: number) => {
  const g = cabs(reflection(z, z0));
  return g >= 1 - 1e-9 ? Infinity : (1 + g) / (1 - g);
};

/** Matched loss in dB. */
export const cableLoss = (c: Cable, metres: number, f: number) => ((c.k1 * Math.sqrt(f) + c.k2 * f) * metres) / 30.48;

export function loadImpedance(l: LoadSpec, f: number): Cx {
  const w = 2 * Math.PI * f * 1e6;
  switch (l.kind) {
    case "resistor": return cx(Math.max(l.r, 1e-6));
    case "capacitor": return cx(0, -1 / (w * l.c));
    case "coil": return cx(Math.max((w * l.l) / l.q, 1e-6), w * l.l);
    case "trap": {
      const coil = cx((w * l.l) / l.q, w * l.l);
      return cdiv(cx(1), cadd(cdiv(cx(1), coil), cx(0, w * l.c)));
    }
  }
}

export interface PartReading {
  /** Watts lost here with the transmitter's power going in. */
  lost: number;
  /** Peak volts across it, where that matters. */
  volts?: number;
  /** Impedance looking toward the antenna. */
  z?: Cx;
  /** SWR on a line at its antenna end. */
  swr?: number;
  amps?: number;
}

export interface FeedSolution {
  /** Impedance the transmitter sees. */
  z: Cx;
  swr: number;
  /** Peak volts at each antenna port at full power. */
  ports: Cx[];
  /** Watts into the feed system and into the antenna's conductors. */
  powerIn: number;
  powerAntenna: number;
  parts: Record<string, PartReading>;
}

/**
 * Groups points into islands: sets that have some part between them, and so a voltage relative to each other. This merges nothing.
 * Every point keeps its own voltage, and the groups only decide which points are taken as zero.
 */
class Islands {
  private up = new Map<string, string>();
  of(a: string): string { const u = this.up.get(a); if (u === undefined) { this.up.set(a, a); return a; } if (u === a) return a; const r = this.of(u); this.up.set(a, r); return r; }
  sameIsland(a: string, b: string) { this.up.set(this.of(b), this.of(a)); }
  points() { return [...this.up.keys()]; }
}

/**
 * Nodal analysis. Every part here is balanced within itself (what flows into one side flows out of the other), so groups of
 * points joined only through a line or transformer float against each other. One point of each group is taken as zero.
 */
export function solveFeed(parts: CircuitPart[], ports: Port[], y: Float64Array, f: number): FeedSolution | null {
  const source = parts.find((p) => p.kind === "source");
  if (!source) return null;
  const islands = new Islands();
  for (const p of ports) islands.sameIsland(p.node, p.ref);
  for (const p of parts) {
    if (p.kind === "line") { islands.sameIsland(p.near[0], p.near[1]); islands.sameIsland(p.far[0], p.far[1]); }
    else if (p.kind === "transformer") { islands.sameIsland(p.a, p.b); islands.sameIsland(p.hot, p.ret); }
    else if (p.kind === "load") islands.sameIsland(p.p, p.q);
    else islands.sameIsland(p.hot, p.ret);
  }
  const index = new Map<string, number>(), zero = new Set<string>();
  for (const n of islands.points()) { const r = islands.of(n); if (!zero.has(r)) { zero.add(r); index.set(r, -1); } }
  let size = 0;
  for (const n of islands.points()) if (!index.has(n)) index.set(n, size++);
  const at = (n: string) => index.get(n) ?? -1;
  const xf = parts.filter((p) => p.kind === "transformer");
  const n = size + xf.length + 1, W = (n + 1) * 2, A = new Float64Array(n * W);
  const put = (r: number, c: number, v: Cx) => { if (r >= 0 && c >= 0) { A[r * W + c * 2] += v.re; A[r * W + c * 2 + 1] += v.im; } };
  /** Current into pair p for a voltage across pair q. */
  const stamp = (p: [string, string], q: [string, string], v: Cx) => {
    const m = cscale(v, -1);
    put(at(p[0]), at(q[0]), v); put(at(p[0]), at(q[1]), m); put(at(p[1]), at(q[0]), m); put(at(p[1]), at(q[1]), v);
  };
  const N = ports.length;
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const k = (r * N + c) * 2;
    stamp([ports[r].node, ports[r].ref], [ports[c].node, ports[c].ref], cx(y[k], y[k + 1]));
  }
  const lines = new Map<string, { self: Cx; mutual: Cx; z0: number }>();
  for (const p of parts) {
    if (p.kind === "line") {
      const c = cableOf(p.cable), len = Math.max(p.length, 1e-4);
      const a = cableLoss(c, len, f) / 8.685889638, b = (2 * Math.PI * f * len) / (LIGHT * c.vf);
      const sinh = cx(Math.sinh(a) * Math.cos(b), Math.cosh(a) * Math.sin(b)), cosh = cx(Math.cosh(a) * Math.cos(b), Math.sinh(a) * Math.sin(b));
      // A lossless line of exactly half a wave has no admittance matrix. The smallest loss avoids that.
      const s = cabs(sinh) < 1e-9 ? cx(1e-9) : sinh;
      const self = cscale(cdiv(cosh, s), 1 / c.z0), mutual = cscale(cdiv(cx(-1), s), 1 / c.z0);
      lines.set(p.block, { self, mutual, z0: c.z0 });
      stamp(p.near, p.near, self); stamp(p.far, p.far, self); stamp(p.near, p.far, mutual); stamp(p.far, p.near, mutual);
    } else if (p.kind === "load") stamp([p.p, p.q], [p.p, p.q], cdiv(cx(1), loadImpedance(p.load, f)));
    else if (p.kind === "transformer") stamp([p.hot, p.ret], [p.hot, p.ret], cx(shunt(p.lossDb)));
  }
  xf.forEach((p, i) => {
    const row = size + i, k = Math.sqrt(p.ratio); // turns
    put(at(p.hot), row, cx(1)); put(at(p.ret), row, cx(-1)); put(at(p.a), row, cx(-1 / k)); put(at(p.b), row, cx(1 / k));
    put(row, at(p.a), cx(1)); put(row, at(p.b), cx(-1)); put(row, at(p.hot), cx(-k)); put(row, at(p.ret), cx(k));
  });
  const src = n - 1;
  put(at(source.hot), src, cx(-1)); put(at(source.ret), src, cx(1));
  put(src, at(source.hot), cx(1)); put(src, at(source.ret), cx(-1));
  A[src * W + n * 2] = 1;
  const x = solveLinear(A, n);
  if (!x) return null;

  const v = (p: string) => { const i = at(p); return i < 0 ? cx(0) : x[i]; };
  const across = (p: string, q: string) => csub(v(p), v(q));
  const z = cdiv(cx(1), x[src]);
  const unit = 0.5 * x[src].re;
  if (!(unit > 0) || !Number.isFinite(unit)) return null;
  const k = Math.sqrt(source.power / unit), k2 = k * k;

  const readings: Record<string, PartReading> = {};
  for (const p of parts) {
    if (p.kind === "line") {
      const l = lines.get(p.block)!, vn = across(p.near[0], p.near[1]), vf = across(p.far[0], p.far[1]);
      const inNear = cadd(cmul(l.self, vn), cmul(l.mutual, vf)), inFar = cadd(cmul(l.self, vf), cmul(l.mutual, vn));
      const load = cdiv(vn, cscale(inNear, -1));
      readings[p.block] = { lost: 0.5 * k2 * (rdot(vn, inNear) + rdot(vf, inFar)), z: load, swr: swrOf(load, l.z0), volts: cabs(vn) * k };
    } else if (p.kind === "load") {
      const u = across(p.p, p.q), i = cdiv(u, loadImpedance(p.load, f));
      readings[p.block] = { lost: 0.5 * k2 * rdot(u, i), volts: cabs(u) * k, amps: (cabs(i) * k) / Math.SQRT2 };
    } else if (p.kind === "transformer") {
      const u = across(p.hot, p.ret), va = across(p.a, p.b), i = cscale(x[size + xf.indexOf(p)], 1 / Math.sqrt(p.ratio));
      readings[p.block] = { lost: 0.5 * k2 * shunt(p.lossDb) * (u.re * u.re + u.im * u.im), z: cdiv(va, i), volts: cabs(va) * k };
    }
  }
  const drive = ports.map((p) => across(p.node, p.ref));
  let antenna = 0;
  for (let r = 0; r < N; r++) {
    let i = cx(0);
    for (let c = 0; c < N; c++) i = cadd(i, cmul(cx(y[(r * N + c) * 2], y[(r * N + c) * 2 + 1]), drive[c]));
    antenna += 0.5 * k2 * rdot(drive[r], i);
  }
  return { z, swr: swrOf(z, source.z0), ports: drive.map((d) => cscale(d, k)), powerIn: source.power, powerAntenna: antenna, parts: readings };
}

/** Transformer loss as a resistance across its 50 ohm side, sized to give the stated loss into a matched load. */
const shunt = (db: number) => (10 ** (db / 10) - 1) / 50;
