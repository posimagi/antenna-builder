// L networks: one part in series, one across. The formulas include the loss of the coil, so the match is exact, not nearly so.

import { type Cx, cabs, cadd, cdiv, cmul, cx } from "./complex.ts";

export interface LNetwork {
  /** A coil in series with a capacitor across, or the other way around. */
  kind: "lowpass" | "highpass";
  /** Which side the part across is on. */
  across: "antenna" | "line";
  /** Henries and farads. */
  l: number;
  c: number;
}

const one = cx(1);
const omega = (f: number) => 2 * Math.PI * f * 1e6;

/** What the radio side of a network sees with this impedance on the antenna side. */
export function throughL(n: LNetwork, z: Cx, q: number, f: number): Cx {
  const w = omega(f), coil = cx((w * n.l) / q, w * n.l), cap = cx(0, -1 / (w * n.c)), none = (x: Cx) => cabs(x) > 1e12;
  const [series, across] = n.kind === "lowpass" ? [coil, cap] : [cap, coil];
  const beside = (a: Cx, b: Cx) => (none(b) ? a : cdiv(cmul(a, b), cadd(a, b)));
  return n.across === "antenna" ? cadd(beside(z, across), series) : beside(cadd(z, series), across);
}

/** The larger root of a·x² + b·x + c, if there is one. */
const root = (a: number, b: number, c: number) => { const d = b * b - 4 * a * c; return d < 0 ? NaN : (-b + Math.sqrt(d)) / (2 * a); };

/** Every L network that turns an impedance into `z0` ohms with a coil of this Q. The first ones have the coil in series. */
export function matchingL(z: Cx, z0: number, q: number, f: number): LNetwork[] {
  const w = omega(f), k = 1 / q, { re: R, im: X } = z, y = cdiv(one, z), out: LNetwork[] = [];
  const put = (kind: LNetwork["kind"], across: LNetwork["across"], xl: number, b: number) => { if (xl >= 0 && b >= 0 && Number.isFinite(xl) && Number.isFinite(b)) out.push({ kind, across, l: xl / w, c: b / w }); };
  { // coil in series, capacitor on the radio side
    const x = root(1 + k * k, 2 * R * k + 2 * X - z0 * k, R * R + X * X - z0 * R), r = R + k * x, u = X + x;
    put("lowpass", "line", x, u / (r * r + u * u));
  }
  { // coil in series, capacitor on the antenna side
    const u = root(z0, -k, z0 * y.re * y.re - y.re);
    put("lowpass", "antenna", u / (y.re * y.re + u * u), u - y.im);
  }
  { // capacitor in series, coil on the radio side
    const v = root(1, -k * z0, R * R - z0 * R);
    put("highpass", "line", (R * R + v * v) / (v * (1 + k * k)), 1 / (v + X));
  }
  { // capacitor in series, coil on the antenna side
    const t = root(1 + k * k, 2 * y.re * k - 2 * y.im - k / z0, y.re * y.re + y.im * y.im - y.re / z0), g = y.re + k * t, b = t - y.im;
    put("highpass", "antenna", 1 / (t * (1 + k * k)), (g * g + b * b) / b);
  }
  return out;
}

/** What a tuner sets itself to: an exact match if its parts allow one, and otherwise the best that they can do. */
export function tune(z: Cx, z0: number, limits: { l: number; c: number; q: number }, f: number): LNetwork {
  const exact = matchingL(z, z0, limits.q, f).filter((n) => n.kind === "lowpass" && n.l <= limits.l && n.c <= limits.c);
  if (exact.length) return exact.reduce((a, b) => (b.l < a.l ? b : a)); // less coil, less loss
  const off = (n: LNetwork) => { const v = throughL(n, z, limits.q, f); return cabs(cdiv(cadd(v, cx(-z0)), cadd(v, cx(z0)))); };
  let best: LNetwork = { kind: "lowpass", across: "line", l: 0, c: 0 }, least = off(best);
  for (const across of ["antenna", "line"] as const) {
    let mine = { l: limits.l / 2, c: limits.c / 2 }, low = Infinity;
    for (let span = 0.5, round = 0; round < 7; round++, span /= 4) {
      const mid = mine, at = (m: number, top: number, i: number) => Math.min(top, Math.max(0, m + (i / 8) * 2 * span * top));
      for (let i = -8; i <= 8; i++) for (let j = -8; j <= 8; j++) {
        const n: LNetwork = { kind: "lowpass", across, l: at(mid.l, limits.l, i / 2), c: at(mid.c, limits.c, j / 2) }, g = off(n);
        if (g < low) { low = g; mine = n; }
      }
    }
    if (low < least) { least = low; best = { kind: "lowpass", across, ...mine }; }
  }
  return best;
}

