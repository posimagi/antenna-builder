// Dishes and feedhorns as shapes. What they do to a wave is computed in the analysis package, without an engine.

import { add, clean, cross, dot, norm, scale, sub, UP, type Vec3 } from "./vec.ts";

/** Sizes in meters. `flare` is from where the pipe widens to its opening. */
export type HornShape =
  | { kind: "round"; diameter: number; flare: number }
  /** `width` is across the electric field, and `height` along it. */
  | { kind: "rect"; width: number; height: number; flare: number }
  /** Only its pattern is known: the full angle between the directions where it is 10 dB down, in radians. */
  | { kind: "known"; beam: number };

/** `focal` is the focal length over the diameter. An offset dish has nothing in front of it. `error` is how far the surface is off, on average (RMS). */
export interface DishShape { diameter: number; focal: number; offset: boolean; error: number }

/** What the radio feeds when it is a horn, by itself or in front of a dish. */
export interface Aperture {
  horn: string;
  dish?: string;
  feed: HornShape;
  reflector?: DishShape;
  /** Where the beam comes from, and where it goes. */
  at: Vec3;
  axis: Vec3;
  polarization: "horizontal" | "vertical" | "circular";
  /** At the connector, as someone measured it. */
  swr: number;
}

/** The smallest opening that a wave gets through, in wavelengths. */
export const CUTOFF = { round: 1.8411837813406593 / Math.PI, rect: 0.5 };
/** A standard waveguide on an amateur band, in wavelengths, which a horn starts from. */
export const GUIDE = { width: 0.78, height: 0.36, round: 0.75 };

/** A direction by compass and by its angle above the horizon. */
export const toward = (bearing: number, tilt: number): Vec3 => [clean(Math.cos(bearing) * Math.cos(tilt)), clean(-Math.sin(bearing) * Math.cos(tilt)), clean(Math.sin(tilt))];

/** At right angles to a direction, and as far up as possible. For straight up or down, it is north. */
export function above(axis: Vec3): Vec3 {
  const up = sub(UP, scale(axis, dot(UP, axis))), n = norm(up);
  return n > 1e-6 ? scale(up, 1 / n) : [1, 0, 0];
}
/** The electric field of a wave that goes this way. */
export const fieldOf = (axis: Vec3, polarization: Aperture["polarization"]): Vec3 => (polarization === "horizontal" ? cross(axis, above(axis)) : above(axis));

/**
 * Where the focus is, from the middle of the dish: ahead of it, and below. The feed of an offset dish sees it under the same angle as that of a round
 * one with this f/D. It is a piece of a larger parabola, with its lower edge at the middle of that one, as most satellite dishes are.
 */
export function focusOf(d: DishShape): { ahead: number; below: number } {
  if (!d.offset) return { ahead: d.focal * d.diameter, below: 0 };
  const focal = (0.5 * d.diameter) / Math.tan(2 * Math.atan(1 / (4 * d.focal)));
  return { ahead: focal - (d.diameter * d.diameter) / (16 * focal), below: d.diameter / 2 };
}

/** How far behind its opening a horn begins, for drawing it. */
export const hornLength = (s: HornShape, wave: number) => (s.kind === "known" ? 0.8 * wave : s.flare + 0.5 * Math.min(wave, s.kind === "round" ? s.diameter : Math.max(s.width, s.height)));

const ring = (n: number, at: (angle: number) => Vec3): [Vec3, Vec3][] => Array.from({ length: n }, (_, i) => [at((2 * Math.PI * i) / n), at((2 * Math.PI * (i + 1)) / n)]);

/** The rim of a dish, four ribs, and what holds the feed, for drawing it. `middle` is the middle of the dish. */
export function dishLines(d: DishShape, middle: Vec3, axis: Vec3): [Vec3, Vec3][] {
  const up = above(axis), side = cross(axis, up), { ahead, below } = focusOf(d), focal = (ahead + Math.hypot(ahead, below)) / 2, back = below ** 2 / (4 * focal);
  const at = (r: number, angle: number): Vec3 => { const u = r * Math.cos(angle), s = r * Math.sin(angle); return add(middle, add(scale(axis, ((u + below) ** 2 + s * s) / (4 * focal) - back), add(scale(up, u), scale(side, s)))); };
  const R = d.diameter / 2, focus = add(middle, add(scale(axis, ahead), scale(up, -below))), ribs = Array.from({ length: 8 }, (_, k) => Array.from({ length: 5 }, (_, i): [Vec3, Vec3] => [at((R * i) / 5, (k * Math.PI) / 4), at((R * (i + 1)) / 5, (k * Math.PI) / 4)])).flat();
  return [...ring(32, (a) => at(R, a)), ...ribs, ...(d.offset ? [Math.PI] : [0, (2 * Math.PI) / 3, (4 * Math.PI) / 3]).map((a): [Vec3, Vec3] => [at(R, a), focus])];
}

/** The edges of a horn from its back to its opening. `field` is the direction of the electric field, which the narrow side of a rectangular one follows. */
export function hornLines(s: HornShape, wave: number, back: Vec3, axis: Vec3, field: Vec3): [Vec3, Vec3][] {
  const across = cross(axis, field), long = hornLength(s, wave), flare = s.kind === "known" ? long / 2 : s.flare, n = s.kind === "rect" ? 4 : 16;
  const [h, e] = s.kind === "rect" ? [s.width / 2, s.height / 2] : [s.kind === "round" ? s.diameter / 2 : 0.6 * wave, 0], pipe = flare > 0 ? Math.min(1, (s.kind === "rect" ? 0.36 : 0.38) * wave / h) : 1;
  const at = (d: number, k: number) => (a: number): Vec3 => { const [u, v] = s.kind === "rect" ? [Math.sign(Math.cos(a + 0.1)) * h, Math.sign(Math.sin(a + 0.1)) * e] : [h * Math.cos(a), h * Math.sin(a)]; return add(back, add(scale(axis, d), add(scale(across, u * k), scale(field, v * k)))); };
  const rings = [at(0, pipe), ...(flare > 0 ? [at(long - flare, pipe)] : []), at(long, 1)], corners = [0, 1, 2, 3].map((i) => (i * Math.PI) / 2);
  return [...rings.flatMap((q) => ring(n, q)), ...rings.slice(1).flatMap((q, i) => corners.map((a): [Vec3, Vec3] => [rings[i](a), q(a)]))];
}
