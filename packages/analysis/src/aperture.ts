// Horns and dishes. An engine for thin conductors can't handle surfaces of many wavelengths, so these are computed here, from the field across their opening.
//
// A horn is the field of its waveguide, spread over its opening and curved by the flare. A dish turns the pattern of its feed into a field across its own
// opening. What misses the dish goes past its edge. What hits the feed, or a bump in the surface, is scattered. All of the power is accounted for.
//
// All angles here are in radians from the axis. E and H are the planes along the electric field, and across it.

import type { DishShape, HornShape } from "@app/core";
import type { Cx } from "./complex.ts";

/** Gain by angle from the axis: field in both planes, and scattered power that adds without phase. Tables with `STEPS` steps to 180°. */
export interface Beam {
  e: Float64Array; h: Float64Array; loose: Float64Array;
  /** On the axis, not in dB. */
  gain: number;
  /** Full angle at half power in the wider plane. */
  width: number;
  steps: number;
  /** For the rectangular opening of a horn, which isn't the same all around. */
  box?: { x: Float64Array; y: Float64Array; most: number };
}
export interface DishFigures { /** Share of the power that the area of the dish could use. */ efficiency: number; /** Share that goes past the edge. */ spill: number; /** How much weaker the field at the edge is than in the middle, in dB. */ taper: number }

const C = 299.792458, TE11 = 1.8411837813406593;
/** A standard waveguide on an amateur band, in wavelengths, which a horn starts from. */
const GUIDE = { width: 0.78, height: 0.36, round: 0.75 };

/** Bessel functions of the first kind, order 0 and 2, from a table: they are needed by the million. */
const TABLE = 0.01, bessel = (() => {
  let j0 = new Float64Array(0), j2 = new Float64Array(0);
  const exact = (n: number, x: number) => { // the integral over half a turn, which the plain sum gives exactly once it has more points than x
    const points = Math.ceil(x / 2 + 14) * 2; let sum = 0;
    for (let i = 0; i < points; i++) { const t = (Math.PI * (i + 0.5)) / points; sum += Math.cos(n * t - x * Math.sin(t)); }
    return sum / points;
  };
  const far = (n: number, x: number) => { // for large arguments
    const m = 4 * n * n, a = (m - 1) * (m - 9), p = 1 - a / (128 * x * x) + (a * (m - 25) * (m - 49)) / (98304 * x ** 4), q = (m - 1) / (8 * x) - (a * (m - 25)) / (3072 * x ** 3), w = x - (n / 2 + 0.25) * Math.PI;
    return Math.sqrt(2 / (Math.PI * x)) * (p * Math.cos(w) - q * Math.sin(w));
  };
  const grow = (x: number) => {
    const size = Math.ceil((x * 1.25 + 40) / TABLE) + 2, a = new Float64Array(size), b = new Float64Array(size);
    a.set(j0); b.set(j2);
    for (let i = j0.length; i < size; i++) { const v = i * TABLE; a[i] = v > 25 ? far(0, v) : exact(0, v); b[i] = v > 25 ? far(2, v) : exact(2, v); }
    j0 = a; j2 = b;
  };
  return (x: number): [number, number] => {
    const t = Math.abs(x) / TABLE, i = Math.floor(t), s = t - i;
    if (i + 2 > j0.length) grow(Math.abs(x));
    return [j0[i] + (j0[i + 1] - j0[i]) * s, j2[i] + (j2[i + 1] - j2[i]) * s];
  };
})();

type Field = (angle: number) => { e: Cx; h: Cx };
const cx = (re: number, im = 0): Cx => ({ re, im }), abs2 = (z: Cx) => z.re * z.re + z.im * z.im;

/** How far the wave has bulged at the rim of a flare, as the distance to the point that it seems to come from. */
const apex = (flare: number, size: number, start: number) => (flare > 0 && size > start ? (flare * size) / (size - start) : Infinity);

/** The far field of a horn, before its power is known. */
function hornField(s: HornShape, wave: number): Field {
  const k = (2 * Math.PI) / wave;
  if (s.kind === "known") {
    const n = -1 / Math.log10(Math.cos(Math.min(s.beam, 2.97) / 2)); // power goes with the n-th power of the cosine
    return (a) => { const v = cx(a < Math.PI / 2 ? Math.cos(a) ** (n / 2) : 0); return { e: v, h: v }; };
  }
  if (s.kind === "round") {
    const r = s.diameter / 2, kc = TE11 / r, slow = Math.sqrt(Math.max(0, 1 - (kc / k) ** 2)), from = apex(s.flare, s.diameter, GUIDE.round * wave), N = 48 + Math.ceil(k * r * 2) * 2;
    return (a) => {
      let er = 0, ei = 0, hr = 0, hi = 0;
      for (let i = 0; i < N; i++) {
        const q = ((i + 0.5) * r) / N, [a0, a2] = bessel(kc * q), [b0, b2] = bessel(k * q * Math.sin(a)), p = -(k * q * q) / (2 * from), c = Math.cos(p) * q, d = Math.sin(p) * q;
        er += (a0 * b0 + a2 * b2) * c; ei += (a0 * b0 + a2 * b2) * d; hr += (a0 * b0 - a2 * b2) * c; hi += (a0 * b0 - a2 * b2) * d;
      }
      const e = (1 + slow * Math.cos(a)) / N, h = (slow + Math.cos(a)) / N;
      return { e: cx(er * e, ei * e), h: cx(hr * h, hi * h) };
    };
  }
  const { along, across, slow } = box(s, wave), mid = across(0), top = along(0);
  return (a) => { const e = along(Math.sin(a)), h = across(Math.sin(a)), ue = 1 + slow * Math.cos(a), uh = slow + Math.cos(a); return { e: times(e, mid, ue), h: times(h, top, uh) }; };
}
const times = (a: Cx, b: Cx, u: number): Cx => cx((a.re * b.re - a.im * b.im) * u, (a.re * b.im + a.im * b.re) * u);

/** The two directions of a rectangular opening, by the sine of the angle in each. */
function box(s: Extract<HornShape, { kind: "rect" }>, wave: number) {
  const k = (2 * Math.PI) / wave, slow = Math.sqrt(Math.max(0, 1 - (wave / (2 * s.width)) ** 2));
  const line = (size: number, from: number, shape: (x: number) => number) => {
    const N = 48 + Math.ceil(k * size) * 2;
    return (sine: number) => {
      let re = 0, im = 0;
      for (let i = 0; i < N; i++) { const x = ((i + 0.5) / N - 0.5) * size, p = -(k * x * x) / (2 * from), v = shape(x) * Math.cos(k * x * sine); re += v * Math.cos(p); im += v * Math.sin(p); } // the sides are alike, so the odd part cancels
      return cx(re / N, im / N);
    };
  };
  return { slow, along: line(s.height, apex(s.flare, s.height, GUIDE.height * wave), () => 1), across: line(s.width, apex(s.flare, s.width, GUIDE.width * wave), (x) => Math.cos((Math.PI * x) / s.width)) };
}

const STEP = Math.PI / 720;
/** Power of a pattern over the whole sphere, as a share of one that has a gain of 1 everywhere. */
function whole(p: (i: number) => number, steps: number): number {
  let sum = 0; const d = Math.PI / steps;
  for (let i = 0; i <= steps; i++) sum += p(i) * Math.sin(i * d) * (i === 0 || i === steps ? 0.5 : 1);
  return (sum * d) / 2;
}
const halfWidth = (p: (i: number) => number, steps: number) => {
  const top = p(0) / 2; let i = 1;
  while (i < steps && p(i) > top) i++;
  return (2 * (i - 1 + (p(i - 1) - top) / (p(i - 1) - p(i) || 1)) * Math.PI) / steps;
};

export function hornBeam(s: HornShape, wave: number): Beam {
  const f = hornField(s, wave), steps = Math.round(Math.PI / STEP), at = Array.from({ length: steps + 1 }, (_, i) => f(i * STEP));
  const loose = new Float64Array(steps + 1);
  if (s.kind === "rect") { // the same all around it is not, so its power is summed over both angles
    const { along, across, slow } = box(s, wave), N = 400, x = Float64Array.from({ length: N + 1 }, (_, i) => Math.sqrt(abs2(across(i / N)))), y = Float64Array.from({ length: N + 1 }, (_, i) => Math.sqrt(abs2(along(i / N))));
    const read = (t: Float64Array, v: number) => { const q = Math.min(v, 1) * N, i = Math.min(N - 1, Math.floor(q)); return t[i] + (t[i + 1] - t[i]) * (q - i); };
    let sum = 0; const turns = 90;
    for (let i = 1; i < steps; i++) { const a = i * STEP, si = Math.sin(a), ue = 1 + slow * Math.cos(a), uh = slow + Math.cos(a); let ring = 0; for (let j = 0; j < turns; j++) { const t = ((j + 0.5) * Math.PI) / 2 / turns, c = Math.cos(t), d = Math.sin(t); ring += (read(x, si * d) * read(y, si * c)) ** 2 * (ue * ue * c * c + uh * uh * d * d); } sum += (ring / turns) * si; }
    const u = 1 / Math.sqrt((sum * STEP) / 2), e = Float64Array.from(at, (v) => Math.sqrt(abs2(v.e)) * u), h = Float64Array.from(at, (v) => Math.sqrt(abs2(v.h)) * u);
    return { e, h, loose, gain: e[0] ** 2, width: Math.max(halfWidth((i) => e[i] ** 2, steps), halfWidth((i) => h[i] ** 2, steps)), steps, box: { x: x.map((v) => v * Math.sqrt(u)), y: y.map((v) => v * Math.sqrt(u)), most: slow } };
  }
  const u = 1 / Math.sqrt(whole((i) => (abs2(at[i].e) + abs2(at[i].h)) / 2, steps)), e = Float64Array.from(at, (v) => Math.sqrt(abs2(v.e)) * u), h = Float64Array.from(at, (v) => Math.sqrt(abs2(v.h)) * u);
  return { e, h, loose, gain: e[0] ** 2, width: Math.max(halfWidth((i) => e[i] ** 2, steps), halfWidth((i) => h[i] ** 2, steps)), steps };
}

/** How wide the feed is, seen from the dish. For one of which only the pattern is known, about what a scalar ring for that wavelength needs. */
export const shadow = (s: HornShape, wave: number) => (s.kind === "round" ? s.diameter : s.kind === "rect" ? Math.max(s.width, s.height) : 1.2 * wave);

/** The light of the feed on a dish, and the place on the axis where the feed gives the most gain. */
function lightOn(dish: DishShape, feed: HornShape, wave: number, M: number) {
  const k = (2 * Math.PI) / wave, R = dish.diameter / 2, f = dish.focal * dish.diameter, edge = 2 * Math.atan(R / (2 * f)), field = hornField(feed, wave);
  // The pattern of the feed, by angle from its own axis, with a gain of 1 on average.
  const own = Array.from({ length: M + 1 }, (_, i) => field((i * Math.PI) / M)), u = 1 / Math.sqrt(whole((i) => (abs2(own[i].e) + abs2(own[i].h)) / 2, M));
  const feedAt = (a: number): [Cx, Cx] => {
    const t = Math.min(M, Math.max(0, (a / Math.PI) * M)), i = Math.min(M - 1, Math.floor(t)), s = t - i, // rounding can put an angle just past either end
      mix = (p: Cx, q: Cx) => cx((p.re + (q.re - p.re) * s) * u, (p.im + (q.im - p.im) * s) * u);
    return [mix(own[i].e, own[i + 1].e), mix(own[i].h, own[i + 1].h)];
  };
  // Rings of the dish. The same share of the power per solid angle arrives on a smaller or a larger area, and has gone further at the edge.
  const N = Math.max(200, Math.ceil((k * R) / 1.2)), rings = Array.from({ length: N }, (_, i) => {
    const r = ((i + 0.5) * R) / N, a = 2 * Math.atan(r / (2 * f)), [e, h] = feedAt(a), w = (Math.cos(a / 2) ** 2 / (f * Math.sqrt(4 * Math.PI))) * r * (R / N);
    return { r, a, w, e, h };
  });
  const dark = dish.offset ? 0 : Math.min(R, shadow(feed, wave) / 2), lit = rings.filter((q) => q.r >= dark);
  // The wave from a horn seems to come from somewhere inside it. The feed is moved to where the gain is highest, as one does with a real dish.
  const axis = (move: number) => { let re = 0, im = 0; for (const q of lit) { const p = k * move * Math.cos(q.a), c = Math.cos(p) * q.w, s = Math.sin(p) * q.w, x = (q.e.re + q.h.re) / 2, y = (q.e.im + q.h.im) / 2; re += x * c - y * s; im += x * s + y * c; } return re * re + im * im; };
  let best = 0, most = axis(0); const reach = feed.kind === "known" ? 0 : feed.flare + 2 * wave, tick = wave / 8;
  for (let m = -Math.ceil(reach / tick); m <= Math.ceil(reach / tick); m++) { const v = axis(m * tick); if (v > most) { most = v; best = m * tick; } }
  for (let d = tick / 2; d > wave / 400; d /= 2) for (const m of [best - d, best + d]) { const v = axis(m); if (v > most) { most = v; best = m; } }
  return { k, R, f, edge, feedAt, rings, lit, best, most };
}

/** How much of the power that arrives at the dish it could collect with this feed, on the axis. */
function efficiencyOf(dish: DishShape, feed: HornShape, wave: number): number {
  const { R, most } = lightOn(dish, feed, wave, 240);
  return (4 * Math.PI * most * Math.exp(-(((4 * Math.PI * dish.error) / wave) ** 2))) / (R * R);
}

/** The same kind of horn in the size that gives a dish the most gain. A round pipe gets a flare once it would be wide enough for other modes. */
export function fitHorn(dish: DishShape, feed: HornShape, wave: number): HornShape {
  const flare = (size: number, pipe: number) => (feed.kind !== "known" && feed.flare > 0 ? feed.flare : Math.max(0, size - pipe * wave) * 1.2);
  const horn = (x: number): HornShape => (feed.kind === "known" ? { kind: "known", beam: x } : feed.kind === "round" ? { kind: "round", diameter: x * wave, flare: x > 0.9 ? flare(x * wave, 0.75) : feed.flare }
    : { kind: "rect", width: x * wave, height: x * wave * 0.78, flare: flare(x * wave, 0.6) }); // so that both planes are about equally wide. Without a flare, the narrow side stays below half a wavelength
  // There is one best size, so the interval gets shorter by the golden section, on a logarithmic scale.
  const g = (Math.sqrt(5) - 1) / 2, score = (x: number) => efficiencyOf(dish, horn(Math.exp(x)), wave), [lo, hi] = feed.kind === "known" ? [0.2, 2.9] : [0.62, 6];
  let a = Math.log(lo), b = Math.log(hi), c = b - g * (b - a), d = a + g * (b - a), fc = score(c), fd = score(d);
  while (b - a > 0.004) { if (fc > fd) { b = d; d = c; fd = fc; c = b - g * (b - a); fc = score(c); } else { a = c; c = d; fc = fd; d = a + g * (b - a); fd = score(d); } }
  return horn(Math.exp((a + b) / 2));
}

export function dishBeam(dish: DishShape, feed: HornShape, wave: number): Beam & DishFigures {
  const M = 720, { k, R, f, edge, feedAt, rings, lit, best } = lightOn(dish, feed, wave, M), N = rings.length;
  const rough = Math.exp(-(((4 * Math.PI * dish.error) / wave) ** 2)), big = ((4 * Math.PI) / (wave * wave)) * 4 * Math.PI * Math.PI * rough;
  const placed = lit.map((q) => { const p = k * best * Math.cos(q.a), c = Math.cos(p) * q.w, s = Math.sin(p) * q.w, turn = (z: Cx) => cx(z.re * c - z.im * s, z.re * s + z.im * c), e = turn(q.e), h = turn(q.h); return { r: q.r, sr: (e.re + h.re) / 2, si: (e.im + h.im) / 2, dr: (e.re - h.re) / 2, di: (e.im - h.im) / 2 }; });
  // Fine enough for the beam: at least 12 steps for the main lobe.
  const steps = Math.max(720, Math.ceil((Math.PI * 12 * dish.diameter) / (1.2 * wave) / 180) * 180), step = Math.PI / steps;
  const e = new Float64Array(steps + 1), h = new Float64Array(steps + 1), loose = new Float64Array(steps + 1);
  for (let i = 0; i * step < Math.PI / 2; i++) {
    if (i > 1500 && i % 8) { e[i] = e[i - 1]; h[i] = h[i - 1]; continue; } // past more than a hundred side lobes, one step in eight gives the same average
    const a = i * step, s = k * Math.sin(a), lean = (1 + Math.cos(a)) / 2; let sr = 0, si = 0, dr = 0, di = 0;
    for (const q of placed) { const [j0, j2] = bessel(s * q.r); sr += q.sr * j0; si += q.si * j0; dr += q.dr * j2; di += q.di * j2; }
    e[i] = Math.sqrt(big * ((sr - dr) ** 2 + (si - di) ** 2)) * lean; h[i] = Math.sqrt(big * ((sr + dr) ** 2 + (si + di) ** 2)) * lean;
  }
  // What misses the dish goes on behind it. The edge isn't sharp for a wave.
  const soft = 0.6 * Math.sqrt(wave / (f / Math.cos(edge / 2) ** 2)), past = (a: number) => 1 / (1 + Math.exp((-1.7 * (a - edge)) / (soft / 1.5)));
  let spill = 0;
  for (let i = 0; i <= M; i++) { const a = (i * Math.PI) / M, [fe, fh] = feedAt(a); if (a > edge) spill += ((abs2(fe) + abs2(fh)) / 2) * Math.sin(a) * (Math.PI / M) / 2; }
  for (let i = 0; i <= steps; i++) { const a = Math.PI - i * step, [fe, fh] = feedAt(a); loose[i] = ((abs2(fe) + abs2(fh)) / 2) * past(a); }
  // Straight behind the dish, the waves around its edge arrive together, as strong as the feed shines past there. That sets the front-to-back ratio.
  const rim = feedAt(edge), spot = ((abs2(rim[0]) + abs2(rim[1])) / 2) * Math.cos(edge / 2) ** 4;
  for (let i = 0; i * step < Math.PI / 2; i++) loose[steps - i] += spot * bessel(k * R * Math.sin(i * step))[0] ** 2;
  // The rest is scattered by the feed and the surface, mostly forward.
  const beam = whole((i) => (e[i] ** 2 + h[i] ** 2) / 2, steps), rest = 1 - beam - whole((i) => loose[i], steps);
  if (rest > 0) for (let i = 0; i <= steps; i++) loose[i] += rest * 3 * ((1 + Math.cos(i * step)) / 2) ** 2;
  else { const less = 1 / (1 - rest); for (let i = 0; i <= steps; i++) { e[i] *= Math.sqrt(less); h[i] *= Math.sqrt(less); loose[i] *= less; } }
  const gain = e[0] ** 2 + loose[0], last = rings[N - 1], first = rings[0], power = (q: typeof last) => ((abs2(q.e) + abs2(q.h)) / 2) * Math.cos(q.a / 2) ** 4;
  return {
    e, h, loose, gain, steps, width: Math.max(halfWidth((i) => e[i] ** 2 + loose[i], steps), halfWidth((i) => h[i] ** 2 + loose[i], steps)),
    efficiency: gain / ((Math.PI * dish.diameter) / wave) ** 2, spill, taper: 10 * Math.log10(power(first) / Math.max(1e-12, power(last))),
  };
}
export const waveOf = (f: number) => C / f;
