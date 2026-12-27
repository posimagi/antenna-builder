// The feed system as a circuit. The engine supplies the antenna as a matrix of admittances between its terminal pairs;
// coax, transformers, coils, and chokes are added here. Changing any of them therefore needs no engine run.

import { type CircuitPart, Groups, LIGHT, type LineConstants, type LoadSpec, type Port } from "@app/core";
import { cableOf } from "@app/parts";
import { type LNetwork, tune } from "./lnet.ts";
import { cabs, cadd, cdiv, cmul, cscale, csub, type Cx, cx, rdot, solveLinear } from "./complex.ts";

export const reflection = (z: Cx, z0: number) => cdiv(csub(z, cx(z0)), cadd(z, cx(z0)));
/**
 * The ratio of the highest to the lowest voltage along a line. It is the same whichever way the power goes: in an array, one element can take
 * power from the air and send it back down its cable, and then its impedance has a negative resistance.
 */
export const swrOf = (z: Cx, z0: number) => {
  const there = cabs(cadd(z, cx(z0))), back = cabs(csub(z, cx(z0))), off = Math.abs(there - back);
  return off > 1e-9 * (there + back) ? (there + back) / off : Infinity;
};

/** Matched loss in dB. */
export const cableLoss = (c: LineConstants, metres: number, f: number) => ((c.k1 * Math.sqrt(f) + c.k2 * f) * metres) / 30.48;

/** Sine and cosine of a lossy line's length. A lossless line of exactly half or a quarter wave makes one of them zero, which the smallest loss avoids. */
function lineTerms(c: LineConstants, metres: number, f: number): { sinh: Cx; cosh: Cx } {
  const a = cableLoss(c, metres, f) / 8.685889638, b = (2 * Math.PI * f * metres) / (LIGHT * c.vf), some = (z: Cx) => (cabs(z) < 1e-9 ? cx(1e-9) : z);
  return { sinh: some(cx(Math.sinh(a) * Math.cos(b), Math.cosh(a) * Math.sin(b))), cosh: some(cx(Math.cosh(a) * Math.cos(b), Math.sinh(a) * Math.sin(b))) };
}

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
    case "stub": {
      const c = typeof l.line === "string" ? cableOf(l.line) : l.line, { sinh, cosh } = lineTerms(c, l.length, f);
      return cscale(l.open ? cdiv(cosh, sinh) : cdiv(sinh, cosh), c.z0);
    }
  }
}

/** `z0` is what the SWR is for: the line's own impedance if there is a line on that side, so that both ends of a connection show the same number. */
export interface Side { z: Cx; swr: number; z0: number; line: boolean }

export interface PartReading {
  /** Watts lost here with the radio's power going in. */
  lost: number;
  /** Peak volts across it, where that matters. */
  volts?: number;
  /** Impedance looking toward the antenna. */
  z?: Cx;
  /** SWR on a line at its antenna end, or in front of a tuner. */
  swr?: number;
  /** For a part with two sides: the impedance looking toward the antenna on each of them, and the SWR for what is used there. */
  sides?: { antenna: Side; radio: Side };
  amps?: number;
  /** What a tuner has set itself to. */
  tuned?: LNetwork;
}

export interface FeedSolution {
  /** Impedance the radio sees. */
  z: Cx;
  swr: number;
  /** Peak volts at each antenna port at full power. */
  ports: Cx[];
  /** Watts into the feed system and into the antenna's conductors. */
  powerIn: number;
  powerAntenna: number;
  parts: Record<string, PartReading>;
  /** SWR on the antenna side of the tuner that is closest to the radio. */
  untuned?: number;
}

/**
 * Tuners set themselves, so each is replaced by the coil and capacitor it would choose. That takes the impedance on its antenna side, which
 * is found with everything on its radio side taken away. The one closest to the antenna goes first, since the others see it.
 */
function settleTuners(parts: CircuitPart[], ports: Port[], y: Float64Array, f: number): { parts: CircuitPart[]; tuned: Map<string, { net: LNetwork; z: Cx; swr: number }> } {
  const tuned = new Map<string, { net: LNetwork; z: Cx; swr: number }>(), source = parts.find((p) => p.kind === "source")!;
  const nodes = (p: CircuitPart) => (p.kind === "tuner" ? [p.a, p.hot, p.ret] : p.kind === "line" ? [...p.near, ...p.far] : p.kind === "transformer" ? [p.a, p.b, p.hot, p.ret] : p.kind === "load" ? [p.p, p.q] : [p.hot, p.ret]);
  const order: CircuitPart[] = [source], seen = new Set([source.hot]); // outward from the radio, along the live side
  for (let i = 0; i < order.length; i++) {
    for (const n of nodes(order[i])) if (order[i].kind !== "tuner" || n !== (order[i] as { ret: string }).ret) seen.add(n);
    for (const p of parts) if (!order.includes(p) && nodes(p).some((n) => seen.has(n))) order.push(p);
  }
  const tuners = [...order.filter((p) => p.kind === "tuner"), ...parts.filter((p) => p.kind === "tuner" && !order.includes(p))].reverse() as Extract<CircuitPart, { kind: "tuner" }>[];
  let now = parts;
  for (const t of tuners) {
    const rest = now.filter((p) => p !== t && p.kind !== "source" && (p.kind !== "tuner"));
    const seenThere = solveFeed([...rest, { kind: "source", block: "", hot: t.a, ret: t.ret, power: 1, z0: source.z0 }], ports, y, f);
    const z = seenThere?.z ?? cx(t.a === t.ret ? 0 : 1e9), net = tune(z, source.z0, t, f), w = 2 * Math.PI * f * 1e6;
    tuned.set(t.block, { net, z, swr: swrOf(z, source.z0) });
    now = now.flatMap((p): CircuitPart[] => p !== t ? [p] : [
      { kind: "load", block: t.block, p: t.a, q: t.hot, ret: t.ret, load: { kind: "coil", l: Math.max(net.l, 1e-3 / w), q: t.q } },
      ...(net.c > 0 ? [{ kind: "load" as const, block: t.block, p: net.across === "antenna" ? t.a : t.hot, q: t.ret, load: { kind: "capacitor" as const, c: net.c } }] : []),
    ]);
  }
  return { parts: now, tuned };
}

/**
 * Nodal analysis. Every part here is balanced within itself (what flows into one side flows out of the other), so groups of
 * points joined only through a line or transformer float against each other. One point of each group is taken as zero.
 */
export function solveFeed(given: CircuitPart[], ports: Port[], y: Float64Array, f: number): FeedSolution | null {
  const source = given.find((p) => p.kind === "source");
  if (!source) return null;
  const { parts, tuned } = given.some((p) => p.kind === "tuner") ? settleTuners(given, ports, y, f) : { parts: given, tuned: null };
  // Points that have some part between them, and so a voltage relative to each other. This joins nothing electrically.
  const islands = new Groups();
  for (const p of ports) islands.join(p.node, p.ref);
  for (const p of parts) {
    if (p.kind === "line") { islands.join(p.near[0], p.near[1]); islands.join(p.far[0], p.far[1]); }
    else if (p.kind === "transformer") { islands.join(p.a, p.b); islands.join(p.hot, p.ret); }
    else if (p.kind === "load") islands.join(p.p, p.q);
    else if (p.kind === "source") islands.join(p.hot, p.ret);
  }
  const index = new Map<string, number>(), zero = new Set<string>();
  for (const n of islands.points()) { const r = islands.find(n); if (!zero.has(r)) { zero.add(r); index.set(r, -1); } }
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
      const c = cableOf(p.cable), { sinh, cosh } = lineTerms(c, Math.max(p.length, 1e-4), f);
      const self = cscale(cdiv(cosh, sinh), 1 / c.z0), mutual = cscale(cdiv(cx(-1), sinh), 1 / c.z0);
      lines.set(p.block, { self, mutual, z0: c.z0 });
      stamp(p.near, p.near, self); stamp(p.far, p.far, self); stamp(p.near, p.far, mutual); stamp(p.far, p.near, mutual);
    } else if (p.kind === "load") stamp([p.p, p.q], [p.p, p.q], cdiv(cx(1), loadImpedance(p.load, f)));
    else if (p.kind === "transformer") stamp([p.hot, p.ret], [p.hot, p.ret], cx(shunt(p)));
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

  /** Impedance of the line that is connected at a point, if there is one. */
  const lineAt = (node: string) => { for (const p of parts) if (p.kind === "line" && (p.near.includes(node) || p.far.includes(node))) return lines.get(p.block)!.z0; return undefined; };
  /** What is on one side of a part, looking toward the antenna. A part that is the other way around has its names, but not its directions, changed. */
  const side = (z: Cx, line: number | undefined, z0 = source.z0, turned = false): Side => ({ z: turned ? cscale(z, -1) : z, swr: swrOf(z, line ?? z0), z0: line ?? z0, line: line !== undefined });
  /** Current that a part takes from a point through its coils and capacitors. */
  const drawn = (block: string, node: string) => {
    let i = cx(0);
    for (const p of parts) if (p.kind === "load" && p.block === block && (p.p === node) !== (p.q === node)) i = cadd(i, cdiv(across(node, p.p === node ? p.q : p.p), loadImpedance(p.load, f)));
    return i;
  };
  const readings: Record<string, PartReading> = {};
  for (const p of parts) {
    if (p.kind === "line") {
      const l = lines.get(p.block)!, vn = across(p.near[0], p.near[1]), vf = across(p.far[0], p.far[1]);
      const inNear = cadd(cmul(l.self, vn), cmul(l.mutual, vf)), inFar = cadd(cmul(l.self, vf), cmul(l.mutual, vn));
      const sides = { antenna: side(cdiv(vn, cscale(inNear, -1)), l.z0, l.z0, p.turned), radio: side(cdiv(vf, inFar), l.z0, l.z0, p.turned) }, end = p.turned ? sides.radio : sides.antenna;
      readings[p.block] = { lost: 0.5 * k2 * (rdot(vn, inNear) + rdot(vf, inFar)), z: end.z, swr: end.swr, volts: cabs(p.turned ? vf : vn) * k, sides };
    } else if (p.kind === "load") {
      const u = across(p.p, p.q), i = cdiv(u, loadImpedance(p.load, f)), other = readings[p.block]; // a matching part can have two of these
      readings[p.block] = { lost: 0.5 * k2 * rdot(u, i) + (other?.lost ?? 0), volts: Math.max(cabs(u) * k, other?.volts ?? 0), amps: Math.max((cabs(i) * k) / Math.SQRT2, other?.amps ?? 0), ...(other?.sides ? { sides: other.sides } : {}) };
      if (p.ret !== undefined) readings[p.block].sides = {
        antenna: side(cdiv(across(p.p, p.ret), cscale(drawn(p.block, p.p), -1)), lineAt(p.p), source.z0, p.turned),
        radio: side(cdiv(across(p.q, p.ret), drawn(p.block, p.q)), lineAt(p.q), source.z0, p.turned),
      };
    } else if (p.kind === "transformer") {
      const u = across(p.hot, p.ret), va = across(p.a, p.b), hot = x[size + xf.indexOf(p)], i = cscale(hot, 1 / Math.sqrt(p.ratio));
      // Without a line, the side toward the antenna counts for what the ratio makes of the radio's impedance: 200 ohms for 4:1.
      const [za, zr] = p.turned ? [source.z0, source.z0 / p.ratio] : [source.z0 * p.ratio, source.z0];
      const sides = { antenna: side(cdiv(va, i), lineAt(p.a), za, p.turned), radio: side(cdiv(u, cadd(hot, cscale(u, shunt(p)))), lineAt(p.hot), zr, p.turned) };
      readings[p.block] = { sides, lost: 0.5 * k2 * shunt(p) * (u.re * u.re + u.im * u.im), z: (p.turned ? sides.radio : sides.antenna).z, volts: cabs(p.turned ? u : va) * k };
    }
  }
  let untuned: number | undefined;
  for (const [block, t] of tuned ?? []) { readings[block] = { ...readings[block], z: t.z, swr: t.swr, tuned: t.net }; untuned = t.swr; }
  const drive = ports.map((p) => across(p.node, p.ref));
  let antenna = 0;
  for (let r = 0; r < N; r++) {
    let i = cx(0);
    for (let c = 0; c < N; c++) i = cadd(i, cmul(cx(y[(r * N + c) * 2], y[(r * N + c) * 2 + 1]), drive[c]));
    antenna += 0.5 * k2 * rdot(drive[r], i);
  }
  return { z, swr: swrOf(z, source.z0), ports: drive.map((d) => cscale(d, k)), powerIn: source.power, powerAntenna: antenna, parts: readings, ...(untuned === undefined ? {} : { untuned }) };
}

/** Transformer loss as a resistance across its low side, sized to give the stated loss into a matched load. That side has 50 ohms, or less if it is turned toward the antenna. */
const shunt = (p: { lossDb: number; ratio: number; turned?: boolean }) => (10 ** (p.lossDb / 10) - 1) / (p.turned ? 50 / p.ratio : 50);
