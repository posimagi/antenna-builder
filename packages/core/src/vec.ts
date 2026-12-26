/** North, west, up, in metres. */
export type Vec3 = readonly [number, number, number];

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 =>
  [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
export const dist = (a: Vec3, b: Vec3) => norm(sub(a, b));
export const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => add(a, scale(sub(b, a), t));
export const UP: Vec3 = [0, 0, 1];

/** Compass bearing (clockwise from north) to a direction. This is the only place the two conventions meet. */
export const fromBearing = (bearing: number): Vec3 => [clean(Math.cos(bearing)), clean(-Math.sin(bearing)), 0];
export const toBearing = (v: Vec3) => { const b = Math.atan2(-v[1], v[0]); return b < -1e-12 ? b + 2 * Math.PI : Math.abs(b); };
/** Keeps cos(90°) from leaving 6e-17 in coordinates, where exact zeros matter to the engine. */
export const clean = (n: number) => (Math.abs(n) < 1e-12 ? 0 : n);

/** Turn a vector about a unit axis. */
export function rotate(v: Vec3, axis: Vec3, angle: number): Vec3 {
  if (!angle) return v;
  const c = Math.cos(angle), s = Math.sin(angle), k = dot(axis, v) * (1 - c), x = cross(axis, v);
  return [clean(v[0] * c + x[0] * s + axis[0] * k), clean(v[1] * c + x[1] * s + axis[1] * k), clean(v[2] * c + x[2] * s + axis[2] * k)];
}

/** How far along a path the point closest to `at` is. */
export function reach(points: Vec3[], at: Vec3): number {
  let best = Infinity, d = 0, before = 0;
  points.slice(1).forEach((q, i) => {
    const a = points[i], v = sub(q, a), len = norm(v) || 1e-9, t = Math.min(1, Math.max(0, dot(sub(at, a), v) / (len * len))), away = dist(lerp(a, q, t), at);
    if (away < best - 1e-9) { best = away; d = before + t * len; }
    before += len;
  });
  return d;
}

/** Closest approach of two straight pieces: distance, and how far along each it happens (0 to 1). */
export function approach(a0: Vec3, a1: Vec3, b0: Vec3, b1: Vec3): { d: number; s: number; t: number } {
  const u = sub(a1, a0), v = sub(b1, b0), w = sub(a0, b0);
  const a = dot(u, u), b = dot(u, v), c = dot(v, v), d = dot(u, w), e = dot(v, w), D = a * c - b * b;
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  let s = D > 1e-9 * a * c ? clamp((b * e - c * d) / D) : 0;
  let t = c > 0 ? (b * s + e) / c : 0;
  if (t < 0 || t > 1) { t = clamp(t); s = a > 0 ? clamp((b * t - d) / a) : 0; }
  return { d: dist(lerp(a0, a1, s), lerp(b0, b1, t)), s, t };
}
