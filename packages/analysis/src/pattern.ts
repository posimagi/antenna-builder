// Combines the pattern of each port into the antenna's pattern, and reads the usual figures from it.

import type { FrequencyResult, Grid } from "@app/engines";
import type { Cx } from "./complex.ts";

const FLOOR = -99;
const ETA = 376.730313668;

export interface Pattern {
  grid: Grid;
  /** Gain in dBi for each direction, theta fastest. */
  gain: Float32Array;
  /** Where a beam is so narrow that the grid may miss its middle. */
  peak?: { gain: number; elevation: number; bearing: number; beamwidth: number | null; radiated: number };
}

export interface PatternFigures {
  /** Peak gain, dBi, and where: elevation above the horizon and compass bearing, in degrees. */
  gain: number; elevation: number; bearing: number;
  /** Peak against the opposite direction, and against the worst of the rear half, at the same elevation. */
  frontToBack: number; frontToRear: number;
  /** Width of the main lobe at half power, in degrees, or null when it's all around. */
  beamwidth: number | null;
  /** Share of the transmitter's power that leaves as radio waves. */
  radiated: number;
  /** Average gain in the direction of the peak, over the angles in `REACH`. */
  dx: number; nvis: number;
}

/** Angles above the horizon that matter for long distances, and for the region around the station. */
export const REACH = { dx: { label: "DX gain", from: 2, to: 10 }, nvis: { label: "NVIS gain", from: 76, to: 88 } } as const;
/** Which of the two an antenna is made for, going by its best angle. */
export const reach = (f: PatternFigures): keyof typeof REACH => (f.elevation <= 60 ? "dx" : "nvis");

export function combine(r: FrequencyResult, volts: Cx[], powerIn: number): Pattern | null {
  if (r.power && r.grid) {
    const share = (0.5 * (volts[0].re ** 2 + volts[0].im ** 2) * r.y[0]) / powerIn, dB = (g: number) => (g * share > 1e-10 ? 10 * Math.log10(g * share) : FLOOR);
    return { grid: r.grid, gain: Float32Array.from(r.power, dB), ...(r.peak ? { peak: { ...r.peak, gain: dB(r.peak.gain), radiated: r.peak.radiated * share } } : {}) };
  }
  if (!r.fields || !r.grid) return null;
  const { grid, fields, ports } = r, D = grid.thetas * grid.phis, gain = new Float32Array(D), k = (4 * Math.PI) / (2 * ETA * powerIn);
  for (let d = 0; d < D; d++) {
    let tr = 0, ti = 0, pr = 0, pi = 0;
    for (let p = 0; p < ports; p++) {
      const e = (p * D + d) * 4, vr = volts[p].re, vi = volts[p].im;
      tr += vr * fields[e] - vi * fields[e + 1]; ti += vr * fields[e + 1] + vi * fields[e];
      pr += vr * fields[e + 2] - vi * fields[e + 3]; pi += vr * fields[e + 3] + vi * fields[e + 2];
    }
    const g = k * (tr * tr + ti * ti + pr * pr + pi * pi);
    gain[d] = g > 1e-10 ? 10 * Math.log10(g) : FLOOR;
  }
  return { grid, gain };
}

const at = (p: Pattern, theta: number, phi: number) => {
  const n = p.grid.phis - 1; // the last column repeats the first
  return p.gain[(((phi % n) + n) % n) * p.grid.thetas + theta];
};
/**
 * The lowest of many lobes that are practically equal. Many wavelengths up, an antenna has dozens of them, one above another, and which of them the steps hit
 * best is a matter of luck. The average power over some lobes doesn't depend on that. If it is as high at the horizon as around the strongest direction, the
 * first lobe counts. A beam that points up keeps its angle.
 */
function lowest(p: Pattern, theta: number, phi: number): number {
  const { thetas, dTheta } = p.grid, count = dTheta < 0.2 ? 48 : 24, g = (t: number) => at(p, t, phi), horizon = thetas - 1;
  if (dTheta > 0.25 || horizon * dTheta > 90) return theta;
  const mean = (from: number) => { let sum = 0; for (let t = from; t > from - count; t--) sum += 10 ** (g(t) / 10); return sum / count; };
  if (mean(horizon - 1) < 0.966 * mean(Math.min(horizon, Math.max(count, theta + count / 2)))) return theta; // 0.15 dB. At the horizon itself, there is nothing
  let best = -Infinity;
  for (let t = horizon; t > horizon - count; t--) best = Math.max(best, g(t));
  for (let t = horizon - 1; t > horizon - count; t--) if (g(t) > best - 1 && g(t) >= g(t - 1) && g(t) >= g(t + 1)) return t;
  return theta;
}
const degrees = (phi: number, g: Grid) => (360 - phi * g.dPhi + 360) % 360;

export function figures(p: Pattern): PatternFigures {
  const { grid } = p, n = grid.phis - 1;
  let best = -Infinity, bt = 0, bp = 0, sum = 0;
  for (let ph = 0; ph < n; ph++) for (let th = 0; th < grid.thetas; th++) {
    const g = p.gain[ph * grid.thetas + th];
    if (g > best + 1e-4) { best = g; bt = th; bp = ph; }
    const edge = th === grid.thetas - 1 && (grid.thetas - 1) * grid.dTheta < 179 ? 0.5 : 1;
    sum += edge * 10 ** (g / 10) * Math.sin((th * grid.dTheta * Math.PI) / 180);
  }
  bt = lowest(p, bt, bp);
  const front = at(p, bt, bp), step = ((grid.dTheta * Math.PI) / 180) * ((grid.dPhi * Math.PI) / 180);
  let rear = -Infinity;
  const quarter = n / 4;
  for (let k = Math.ceil(quarter); k <= Math.floor(3 * quarter); k++) rear = Math.max(rear, at(p, bt, bp + k));
  const edge = (dir: 1 | -1) => {
    for (let k = 1; k <= n / 2; k++) {
      const g = at(p, bt, bp + dir * k);
      if (g < front - 3) { const before = at(p, bt, bp + dir * (k - 1)); return (k - 1 + (front - 3 - before) / (g - before)) * grid.dPhi; }
    }
    return null;
  };
  const l = edge(-1), r = edge(1);
  /** Plain average of the dBi at every second degree, or at every step of a finer pattern. A rough one has wider steps, so there the field strength is interpolated. */
  const average = ({ from, to }: { from: number; to: number }) => {
    const every = Math.min(2, grid.dTheta), count = Math.round((to - from) / every) + 1;
    let total = 0;
    for (let i = 0; i < count; i++) {
      const t = (90 - from - i * every) / grid.dTheta, lo = Math.floor(t), a = 10 ** (at(p, lo, bp) / 20), b = 10 ** (at(p, Math.ceil(t), bp) / 20);
      total += 20 * Math.log10(a + (b - a) * (t - lo));
    }
    return total / count;
  };
  const top = p.peak?.gain ?? best, ahead = p.peak?.gain ?? front;
  return {
    gain: top, elevation: 90 - bt * grid.dTheta, bearing: degrees(bp, grid),
    frontToBack: ahead - at(p, bt, bp + n / 2), frontToRear: ahead - rear,
    beamwidth: l !== null && r !== null ? l + r : null, radiated: (sum * step) / (4 * Math.PI),
    dx: average(REACH.dx), nvis: average(REACH.nvis),
    ...(p.peak ? { elevation: p.peak.elevation, bearing: p.peak.bearing, beamwidth: p.peak.beamwidth, radiated: p.peak.radiated } : {}),
  };
}

/** Gain up one side of the sky and down the other: angle 0 is the horizon at `bearing`, 90 is straight up. */
export function elevationCut(p: Pattern, bearing: number): { angle: number; gain: number }[] {
  const { grid } = p, n = grid.phis - 1, ph = Math.round((360 - bearing) / grid.dPhi) % n, out: { angle: number; gain: number }[] = [];
  for (let th = grid.thetas - 1; th >= 0; th--) out.push({ angle: 90 - th * grid.dTheta, gain: at(p, th, ph) });
  for (let th = 1; th < grid.thetas; th++) out.push({ angle: 90 + th * grid.dTheta, gain: at(p, th, ph + n / 2) });
  return out;
}

/** Gain all around at one elevation, by compass bearing. */
export function azimuthCut(p: Pattern, elevation: number): { angle: number; gain: number }[] {
  const { grid } = p, t = Math.min(grid.thetas - 1, Math.max(0, (90 - elevation) / grid.dTheta)), lo = Math.floor(t), hi = Math.ceil(t);
  return Array.from({ length: grid.phis }, (_, i) => {
    const ph = grid.phis - 1 - i, a = at(p, lo, ph), b = at(p, hi, ph);
    return { angle: i * grid.dPhi, gain: a + (b - a) * (t - lo) };
  });
}

/** Gain toward one direction, for comparing antennas at useful angles. */
export const gainAt = (p: Pattern, elevation: number, bearing: number) => {
  const c = azimuthCut(p, elevation), i = Math.round(bearing / p.grid.dPhi) % (p.grid.phis - 1);
  return c[i].gain;
};
