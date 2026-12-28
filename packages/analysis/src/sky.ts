// The beam of a horn or a dish as a pattern over the ground, in the same form as what an engine gives.
//
// Each direction gets the wave that goes there, and the one that the ground reflects there, with the same coefficients that the engines use for ground
// far away. At many wavelengths above the ground, the two make ripples finer than any grid. So each direction stands for the average of its cell.

import { type Aperture, cross, dot, fieldOf, type Ground, type Mesh, scale, sub, toBearing, type Vec3 } from "@app/core";
import type { FrequencyResult, Grid } from "@app/engines";
import { type Beam, dishBeam, hornBeam, waveOf } from "./aperture.ts";

/** The strongest direction, found between the directions of the grid. Not in dB, for a watt into the antenna. */
export interface Peak { gain: number; elevation: number; bearing: number; beamwidth: number | null; radiated: number }

const DEG = Math.PI / 180;

/** Both reflection coefficients at an angle above the ground, with real and imaginary parts: vertical, then horizontal. */
function reflected(ground: Ground, sine: number, wave: number): [number, number, number, number] {
  if (ground.kind === "free") return [0, 0, 0, 0];
  if (ground.kind === "perfect") return [1, 0, -1, 0];
  const er = ground.er, ei = -60 * ground.sigma * wave, x = er - 1 + sine * sine, m = Math.hypot(x, ei), rr = Math.sqrt((m + x) / 2), ri = -Math.sqrt(Math.max(0, (m - x) / 2));
  const ratio = (a: number, b: number, c: number, d: number): [number, number] => { const n = c * c + d * d; return [(a * c + b * d) / n, (b * c - a * d) / n]; };
  return [...ratio(er * sine - rr, ei * sine - ri, er * sine + rr, ei * sine + ri), ...ratio(sine - rr, -ri, sine + rr, ri)];
}

/** What the beam gives in a direction: the field up and down, the field across, both complex, and the power that is only scattered there. */
function shine(beam: Beam, a: Aperture): (d: Vec3, theta: Vec3, phi: Vec3, out: Float64Array) => void {
  const p = fieldOf(a.axis, a.polarization), q = cross(a.axis, p), round = a.polarization === "circular", { steps, box } = beam;
  const read = (t: Float64Array, x: number) => { const i = Math.min(t.length - 2, Math.floor(x)); return t[i] + (t[i + 1] - t[i]) * (x - i); };
  return (d, theta, phi, out) => {
    const cos = Math.max(-1, Math.min(1, dot(d, a.axis))), sin = Math.sqrt(Math.max(0, 1 - cos * cos)), x = (Math.acos(cos) / Math.PI) * steps;
    const u = sin > 1e-9 ? scale(sub(d, scale(a.axis, cos)), 1 / sin) : p, c = dot(u, p), s = dot(u, q), along = sub(scale(u, cos), scale(a.axis, sin)), around = cross(a.axis, u);
    const at1 = dot(along, theta), at2 = dot(around, theta), at3 = dot(along, phi), at4 = dot(around, phi);
    let e: number, h: number, e2: number, h2: number; // for a field along `p`, and for one across it
    if (box) {
      const n = box.x.length - 1, f = read(box.x, Math.min(1, sin * Math.abs(s)) * n) * read(box.y, Math.min(1, sin * Math.abs(c)) * n);
      e = f * (1 + box.most * cos) * c; h = -f * (box.most + cos) * s;
      const g = round ? read(box.x, Math.min(1, sin * Math.abs(c)) * n) * read(box.y, Math.min(1, sin * Math.abs(s)) * n) : 0;
      e2 = g * (1 + box.most * cos) * s; h2 = g * (box.most + cos) * c;
    } else { const E = read(beam.e, x), H = read(beam.h, x); e = E * c; h = -H * s; e2 = E * s; h2 = H * c; }
    const k = round ? Math.SQRT1_2 : 1;
    out[0] = k * (e * at1 + h * at2); out[1] = round ? k * (e2 * at1 + h2 * at2) : 0;
    out[2] = k * (e * at3 + h * at4); out[3] = round ? k * (e2 * at3 + h2 * at4) : 0;
    out[4] = read(beam.loose, x);
  };
}

/** The grid that shows a beam, with at least four steps across it as far as that is possible. */
function gridOf(beam: Beam, free: boolean, rough: boolean): Grid {
  const wide = beam.width / DEG / 4, fine = [2, 1, 0.5].find((x) => x <= wide) ?? 0.25, d = rough ? fine * 2 : fine;
  return { thetas: (free ? 180 : 90) / d + 1, phis: 360 / d + 1, dTheta: d, dPhi: d };
}

export function skyOf(a: Aperture, ground: Ground, f: number, rough = false): { grid: Grid; power: Float32Array; peak?: Peak; beam: Beam } {
  const wave = waveOf(f), beam = a.reflector ? dishBeam(a.reflector, a.feed, wave) : hornBeam(a.feed, wave), free = ground.kind === "free", grid = gridOf(beam, free, rough), light = shine(beam, a);
  const height = Math.max(0, a.at[2]), up = new Float64Array(5), down = new Float64Array(5), cell = grid.dTheta * DEG;
  /** At `t` from straight up, averaged over a cell of the grid. The one at the horizon only has an upper half. */
  const at = (t: number, ph: number, R: readonly number[], shake: readonly [number, number]) => {
    const st = Math.sin(t), ct = Math.cos(t), cp = Math.cos(ph), sp = Math.sin(ph), across: Vec3 = [-sp, cp, 0];
    light([st * cp, st * sp, ct], [ct * cp, ct * sp, -st], across, up);
    const direct = up[0] ** 2 + up[1] ** 2 + up[2] ** 2 + up[3] ** 2 + up[4];
    if (free) return direct;
    light([st * cp, st * sp, -ct], [-ct * cp, -ct * sp, -st], across, down);
    const v = R[0] ** 2 + R[1] ** 2, h = R[2] ** 2 + R[3] ** 2, [re, im] = shake;
    let mix = 0;
    for (const i of [0, 2]) { // twice the real part of the direct field times the other one, with its coefficient and its way
      const rr = R[i] * re - R[i + 1] * im, ri = R[i] * im + R[i + 1] * re, br = down[i] * rr - down[i + 1] * ri, bi = down[i] * ri + down[i + 1] * rr;
      mix += 2 * (up[i] * br + up[i + 1] * bi);
    }
    return Math.max(0, direct + v * (down[0] ** 2 + down[1] ** 2) + h * (down[2] ** 2 + down[3] ** 2) + (down[4] * (v + h)) / 2 + mix);
  };
  /** What depends on the angle above the horizon only: where the cell has its middle, what the ground does, and how much of the ripple is left. */
  const row = (t: number, size = cell) => {
    const edge = !free && t > Math.PI / 2 - size / 2, lo = Math.max(0, Math.PI / 2 - t - size / 2), hi = Math.PI / 2 - t + size / 2, el = edge ? (lo + hi) / 2 : Math.PI / 2 - t;
    const way = (4 * Math.PI * height) / wave, turns = (way * Math.cos(el) * (edge ? hi - lo : size)) / 2, left = Math.abs(turns) < 1e-6 ? 1 : Math.sin(turns) / turns, phase = -way * Math.sin(el);
    return { t: Math.PI / 2 - el, R: reflected(ground, Math.sin(el), wave), shake: [left * Math.cos(phase), left * Math.sin(phase)] as const };
  };
  const power = new Float32Array(grid.thetas * grid.phis);
  let lost = 0;
  for (let i = 0; i < grid.thetas; i++) {
    const { t, R, shake } = row(i * cell), take = 1 - (R[0] ** 2 + R[1] ** 2 + R[2] ** 2 + R[3] ** 2) / 2, tv = 1 - R[0] ** 2 - R[1] ** 2, th = 1 - R[2] ** 2 - R[3] ** 2, ring = Math.sin(t) * (i === 0 || (!free && i === grid.thetas - 1) ? 0.5 : 1) * cell * cell;
    for (let j = 0; j < grid.phis - 1; j++) {
      power[j * grid.thetas + i] = at(t, j * cell, R, shake);
      if (!free) lost += ring * (tv * (down[0] ** 2 + down[1] ** 2) + th * (down[2] ** 2 + down[3] ** 2) + take * down[4]);
    }
  }
  power.copyWithin((grid.phis - 1) * grid.thetas, 0, grid.thetas); // the last column repeats the first
  return { grid, power, beam, ...top() };

  /** The strongest direction is above or below the one that the beam points in, but not beside it. */
  function top(): { peak?: Peak } {
    const flat = Math.hypot(a.axis[0], a.axis[1]) > 1e-6, bearing = flat ? toBearing(a.axis) : 0, el = Math.asin(Math.max(-1, Math.min(1, a.axis[2]))), least = free ? -Math.PI / 2 : 0;
    const from = Math.max(least, el - 2 * beam.width), to = Math.max(from + beam.width / 2, Math.min(Math.PI / 2, el + 2 * beam.width)), N = 800;
    let best = -1, angle = 0;
    for (let i = 0; i <= N; i++) { const e = Math.min(Math.PI / 2, from + ((to - from) * i) / N), { t, R, shake } = row(Math.PI / 2 - e), g = at(t, -bearing, R, shake); if (g > best * (1 + 1e-6)) { best = g; angle = Math.PI / 2 - t; } }
    if (free && best <= at(Math.PI / 2 - el, -bearing, [0, 0, 0, 0], [0, 0]) * (1 + 1e-6)) angle = el;
    let more = 0;
    for (const g of power) if (g > more) more = g;
    if (more > best * 1.02) return {}; // a horn that looks at the ground, say
    return { peak: { gain: best, elevation: +(angle / DEG).toFixed(2), bearing: +(bearing / DEG).toFixed(1) % 360, beamwidth: beam.width / DEG, radiated: 1 - Math.min(1, lost / (4 * Math.PI)) } };
  }
}

/** Nothing for an engine to do, in the form that everything else expects. */
export const noMesh = (ground: Ground): Mesh => ({ wires: [], symmetry: null, ports: [], ground, touchesSoil: false, segments: 0, shift: [0, 0, 0] });

/** What an engine would return for a horn at these frequencies: a plain resistance that gives the SWR that was entered, and the pattern. */
export function calculate(a: Aperture, ground: Ground, frequencies: number[], patterns: number[], rough: boolean, each: (r: FrequencyResult) => void) {
  for (const f of frequencies) {
    const r: FrequencyResult = { f, ports: 1, y: Float64Array.of(1 / (50 * a.swr), 0) };
    if (patterns.includes(f)) { const { grid, power, peak } = skyOf(a, ground, f, rough); Object.assign(r, { grid, power, ...(peak ? { peak } : {}), ...(rough ? { rough } : {}) }); }
    each(r);
  }
}
