// Divides conductors into straight wires with segment counts. How finely depends on the engine and on what the user asks for.
// Segment lengths are the only thing decided here: no answer is ever corrected afterward.

import { type Compiled, type Ground, nearby, type Piece, type Strand } from "./compile.ts";
import { CONDUCTIVITY, INSULATION } from "./materials.ts";
import { LIGHT } from "./units.ts";
import { approach, dist, dot, lerp, norm, sub, type Vec3 } from "./vec.ts";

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
  /** Let a solver with variable segment lengths choose them at this density per wavelength. */
  autoDensity?: number;
  /** Inductance that a metal boom takes from some of its segments, counted from 1. */
  boom?: { segment: number; henries: number }[];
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

/** Coarse has half as many segments: for dragging, and to see how much the answer depends on them. */
export type Quality = "coarse" | "fine";

/** What an engine needs from the segments. Each engine brings its own rules, and a project can override some of them. */
export interface MeshRules {
  /** Fewest segments per half wavelength. */
  density: number;
  /** Toward an open end, segments halve again and again, down to this share of the usual length. 1 means that they don't. */
  tips: number;
  /** The same toward a feedpoint at the end of a conductor. */
  feeds: number;
  /** The same for a long wire that is fed at its very end, where the current changes fastest. */
  ends: number;
  /**
   * The same for a conductor with a coil or a trap in it, along all of its length, but none shorter than this many conductor radii: `shortest`,
   * or `joined` if it meets something else at one of its ends, such as radials. If that is thicker or thinner, a resistor alone needs none of this.
   * Null where short segments beside the feedpoints (`feeds`) are enough.
   */
  loads: { density: number; shortest: number; joined: number } | null;
  /** Halving stops at this many conductor radii. */
  shortest: number;
  /** How much of a buried radial gets short segments, in wavelengths in the soil. */
  reach: number;
  /**
   * An end that is closer than this share of its segment to the soil, or to the end of another segment, is joined to it by the engine, without a word.
   * Segments are kept short enough to prevent it.
   */
  joins: number;
  variableSpacing?: boolean;
  buriedInsulation?: boolean;
}

/** What a project can ask for instead of the engine's own rules: more or fewer segments, and short ones where they help or not. */
export interface Detail { segments?: number; tips?: boolean; feeds?: boolean }
/** How short, for an engine that doesn't shorten them by itself. */
const SHORT = { tips: 1 / 32, feeds: 1 / 8 };
/** As many segments as `loads` may take for all conductors with a coil or a trap in them. Beyond that, they get longer, up to the usual length. */
const MANY = 300;
export function withDetail(rules: MeshRules, d: Detail = {}): MeshRules {
  const pick = (k: "tips" | "feeds") => (d[k] === undefined ? rules[k] : !d[k] ? 1 : rules[k] < 1 ? rules[k] : SHORT[k]);
  return { ...rules, ...(rules.variableSpacing && (d.tips !== undefined || d.feeds !== undefined) ? { variableSpacing: false } : {}), density: d.segments ?? rules.density, tips: pick("tips"), feeds: pick("feeds"), ends: d.feeds === undefined ? rules.ends : pick("feeds") };
}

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

/**
 * Divides a piece into runs of equal segments. `start` and `end` say how many times the outermost segment is halved: with 2, a segment
 * at the end becomes one of a half and two of a quarter.
 */
export function runs(length: number, n: number, start: number, end: number): { from: number; to: number; segments: number }[] {
  if (n === 1 && start && end) start = end = 0;
  const one = length / n, half = (k: number) => Array.from({ length: k }, (_, i) => ({ size: (one / 2 ** (i + 1)) * (i === k - 1 ? 2 : 1), segments: i === k - 1 ? 2 : 1 }));
  const middle = n - +!!start - +!!end;
  const all = [...half(start).reverse(), ...(middle ? [{ size: one * middle, segments: middle }] : []), ...half(end)];
  let at = 0;
  return all.map(({ size, segments }, i) => { const from = at; at = i === all.length - 1 ? length : at + size; return { from, to: at, segments }; });
}

/** Shortens segments that are so long that the engine would join their ends to something close by, or would lose a much shorter segment beside them. */
function keepApart(wires: MeshWire[], joins: number) {
  const each = (w: MeshWire) => dist(w.a, w.b) / w.segments, spare = joins / 0.8;
  nearby(wires, wires.reduce((m, w) => Math.max(m, each(w)), 0) * spare, (i, j) => {
    const [v, w] = [wires[i], wires[j]], meet = [v.a, v.b].some((p) => [w.a, w.b].some((q) => dist(p, q) < 1e-9)), apart = meet ? 0 : approach(v.a, v.b, w.a, w.b).d;
    if (!meet && apart < 1e-9) return; // they cross, which is reported elsewhere
    for (const [x, y] of [[v, w], [w, v]]) { const most = (meet ? each(y) : apart) / spare; if (each(x) > most * 1.000001) x.segments = Math.ceil(dist(x.a, x.b) / most); }
  });
}

/** Takes the inductance from the segments beside the boom: from one length of a segment, with the boom in its middle. Too short for the current to change along it. */
function takeAway(wires: MeshWire[], { at, henries }: NonNullable<Strand["boom"]>) {
  let from = 0;
  const all = wires.flatMap((w) => { const each = dist(w.a, w.b) / w.segments; return Array.from({ length: w.segments }, (_, i) => ({ w, segment: i + 1, from, to: (from += each) })); });
  const here = all.find((s) => at <= s.to) ?? all[all.length - 1], half = (here.to - here.from) / 2;
  const share = all.map((s) => ({ ...s, over: Math.min(s.to, at + half) - Math.max(s.from, at - half) })).filter((s) => s.over > half * 1e-6), whole = share.reduce((t, s) => t + s.over, 0);
  for (const { w, segment, over } of share) (w.boom ??= []).push({ segment, henries: (henries * over) / whole });
}

export function mesh(c: Compiled, ground: Ground, topMHz: number, quality: Quality, rules: MeshRules): Mesh {
  const less = quality === "coarse" ? 2 : 1, air = (LIGHT / topMHz / 2 / rules.density) * less;
  const wave = soilWavelength(ground, topMHz), soil = Math.min(air * 2, wave / 16);
  const real = ground.kind === "real";

  // The ring with the most copies uses the engine's symmetry, which has to be about the origin.
  const rings = c.strands.map((s, i) => ({ s, i })).filter((x) => x.s.copies);
  const main = rings.sort((a, b) => b.s.copies!.count - a.s.copies!.count)[0];
  const useRing = main && main.s.copies!.count > 1 ? main : null;
  const shift: Vec3 = useRing ? [-useRing.s.copies!.center[0], -useRing.s.copies!.center[1], 0] : [0, 0, 0];
  const move = (v: Vec3): Vec3 => [v[0] + shift[0], v[1] + shift[1], v[2]];

  // An end is open when no other conductor, port, or ground is there. The current has to stop at it, which takes short segments to follow.
  const tip = (s: Strand, end: 0 | 1): Vec3 => (end ? s.pieces[s.pieces.length - 1].b : s.pieces[0].a);
  const ends = c.strands.flatMap((s, i) => ([0, 1] as const).map((end) => ({ i, end, at: tip(s, end) }))), joints = c.ports.filter((p) => c.strands[p.strand]), fed = joints.map((p) => tip(c.strands[p.strand], p.end)); // a horn has no wires
  /**
   * Whether this feedpoint is at the end of a long wire: one of the conductors that meet there is nearly half a wavelength or longer, and they aren't
   * the two halves of a straight dipole, or of several dipoles. All of them count then, since an engine wants segments of the same length on every side.
   */
  const endFed = (at: Vec3) => {
    const met = ends.filter((e) => dist(e.at, at) < c.same).map(({ i, end }) => { const s = c.strands[i], p = s.pieces, q = end ? p[p.length - 1] : p[0]; return { s, way: end ? sub(q.a, q.b) : sub(q.b, q.a), long: p.reduce((t, x) => t + dist(x.a, x.b), 0) }; });
    if (met.length < 2 || met.some((x) => x.s.copies) || !met.some((x) => x.long > (0.4 * LIGHT) / topMHz)) return false;
    const cos = (x: typeof met[number], y: typeof met[number]) => dot(x.way, y.way) / (norm(x.way) * norm(y.way));
    return met.length === 2 ? cos(met[0], met[1]) > -0.99 : !met.every((x) => met.some((y) => cos(x, y) < 0 && Math.abs(Math.log(x.long / y.long)) < 0.1));
  };
  const whole = new Map<string, number>(); // length of each part
  for (const s of c.strands) whole.set(s.block, (whole.get(s.block) ?? 0) + s.pieces.reduce((t, q) => t + dist(q.a, q.b), 0));
  /** How many times thicker than the thinnest the thickest is where a conductor meets something else at one of its ends, or null if it doesn't. The other arm of a dipole and the other end of a loop don't count. */
  const meets = (block: string) => {
    const width = (e: typeof ends[number]) => { const q = c.strands[e.i].pieces; return q[e.end ? q.length - 1 : 0].radius; };
    const all = ends.filter((e) => c.strands[e.i].block === block).map((e) => ends.filter((x) => dist(x.at, e.at) < c.same)).filter((met) => met.some((x) => c.strands[x.i].copies || met.filter((y) => c.strands[y.i].block === c.strands[x.i].block).length < 2) && met.length > 1);
    return all.length ? Math.max(...all.map((met) => Math.max(...met.map(width)) / Math.min(...met.map(width)))) : null;
  };
  const steps = new Map((rules.loads ? [...new Set(c.strands.filter((s) => s.loaded).map((s) => s.block))] : []).map((block) => [block, meets(block)]));
  /** Length of the segments of a conductor with a coil or a trap in it, if the engine wants short ones there. */
  const loaded = c.strands.filter((s) => s.loaded && !s.segments && (s.loaded === "reactive" || (steps.get(s.block) ?? 1) < 1.5)), many = loaded.reduce((t, s) => t + s.pieces.reduce((u, q) => u + dist(q.a, q.b), 0), 0);
  const fine = new Map(loaded.flatMap((s) => (rules.loads ? [[s.block, Math.min(air, less * Math.max(LIGHT / topMHz / 2 / rules.loads.density, many / MANY, (steps.get(s.block) ? rules.loads.joined : rules.loads.shortest) * Math.max(...s.pieces.map((q) => q.radius))))] as const] : [])));
  const share = (i: number, end: 0 | 1) => {
    const s = c.strands[i], at = tip(s, end);
    if (fine.has(s.block)) return 1;
    const beside = ends.filter((e) => fine.has(c.strands[e.i].block) && dist(e.at, at) < c.same).map((e) => fine.get(c.strands[e.i].block)! / air);
    if (beside.length) return Math.min(...beside);
    if (fed.some((v) => dist(v, at) < c.same)) return endFed(at) ? rules.ends : rules.feeds;
    const hub = s.copies && s.copies.count > 1 && dist(at, s.copies.center) < c.same;
    const joined = hub || ends.some((e) => (e.i !== i || e.end !== end) && dist(e.at, at) < c.same) || (ground.kind !== "free" && at[2] < c.touch);
    return joined ? 1 : rules.tips;
  };
  const halvings = (segment: number, radius: number, to: number) => Math.max(0, Math.min(Math.round(-Math.log2(to)), Math.floor(Math.log2(segment / radius / rules.shortest))));

  const wires: MeshWire[] = [], edges = new Map<number, [number, number]>();
  const put = (s: Strand, strand: number, turn = 0, center: Vec3 = [0, 0, 0]) => {
    const first = wires.length, cos = Math.cos(turn), sin = Math.sin(turn);
    const spin = (v: Vec3): Vec3 => {
      if (!turn) return move(v);
      const x = v[0] - center[0], y = v[1] - center[1];
      return move([center[0] + x * cos - y * sin, center[1] + x * sin + y * cos, v[2]]);
    };
    const wet = s.copies && real ? s.pieces.flatMap((q) => (Math.max(q.a[2], q.b[2]) < -1e-6 ? graded(q, wave, rules.reach) : [{ piece: q, far: false }])) : s.pieces.map((piece) => ({ piece, far: false }));
    wet.forEach(({ piece: q, far }, j) => {
      const length = dist(q.a, q.b), buried = real && Math.min(q.a[2], q.b[2]) < -1e-6;
      const low = Math.min(...[q.a[2], q.b[2]].filter((z) => ground.kind !== "free" && z > 0)); // infinite when neither end is just above the soil
      const want = Math.ceil(length / (buried ? (far ? Math.min(air * 2, soil * 8) : soil) : Math.min(fine.get(s.block) ?? air, (0.8 * low) / rules.joins)) - 1e-6);
      // Shorter than a radius gains nothing. NEC-5 stays accurate down to there.
      const most = Math.max(1, Math.floor(length / q.radius));
      const least = s.pieces.length === 1 ? Math.min((fine.has(s.block) ? 2 : 4) / less, most) : 1;
      const own = s.segments ? Math.max(1, Math.round((s.segments * length) / whole.get(s.block)! / less)) : 0;
      const n = own || Math.max(least, Math.min(want, most)), halve = (end: 0 | 1) => (own || buried ? 0 : halvings(length / n, q.radius, share(strand, end)));
      for (const { from, to, segments } of runs(length, n, j ? 0 : halve(0), j < wet.length - 1 ? 0 : halve(1))) {
        wires.push({
          strand, block: s.block, segments, a: spin(from ? lerp(q.a, q.b, from / length) : q.a), b: spin(to < length ? lerp(q.a, q.b, to / length) : q.b), radius: q.radius,
          conductivity: CONDUCTIVITY[s.material] === undefined ? CONDUCTIVITY.copper : CONDUCTIVITY[s.material], insulation: buried && !rules.buriedInsulation ? null : INSULATION[s.insulation] ?? null, buried,
          ...(rules.variableSpacing && !own ? { autoDensity: 2 * rules.density / less } : {}),
        });
      }
    });
    edges.set(strand, [first, wires.length - 1]);
  };

  if (useRing) put(useRing.s, useRing.i);
  const sector = wires.length;
  c.strands.forEach((s, i) => {
    if (s === useRing?.s) return;
    if (!s.copies) { put(s, i); return; }
    for (let k = 0; k < s.copies.count; k++) put(s, i, (2 * Math.PI * k) / s.copies.count, s.copies.center);
  });

  keepApart(wires, rules.joins);
  c.strands.forEach((s, i) => { if (s.boom) { const [first, last] = edges.get(i)!; takeAway(wires.slice(first, last + 1), s.boom); } });

  const copies = useRing ? useRing.s.copies!.count : 1;
  return {
    wires, ground, shift,
    symmetry: useRing ? { sector, copies } : null,
    ports: joints.map((p) => ({ wire: edges.get(p.strand)![p.end], end: p.end })),
    touchesSoil: real && wires.some((w) => w.buried),
    segments: wires.reduce((n, w, i) => n + w.segments * (i < sector && useRing ? copies : 1), 0),
  };
}
