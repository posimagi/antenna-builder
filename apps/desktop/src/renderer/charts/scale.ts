// Shared arithmetic for the charts and the tables beside them.

import type { Loss, SweepPoint } from "@app/analysis";
import { mhz } from "@app/parts";

/** An angle in degrees, to one decimal, and to the first digit that counts right above the horizon. */
export const angle = (n: number) => String(n > 0 && n < 0.1 ? +n.toPrecision(1) : +n.toFixed(1));
/** Radius for a gain on the scale antenna books use: about a third of the way in at 20 dB down, zero never quite reached. */
export const logRadius = (gain: number, outer: number) => 0.89 ** ((outer - Math.max(gain, outer - 60)) / 2);
export const RINGS = [0, -3, -10, -20, -30];

/** Top of an SWR axis that shows what matters: never less than 3, and more than 10 only if nothing would be on the chart otherwise. */
export const swrTop = (values: number[]) => {
  const all = values.filter(Number.isFinite), high = Math.max(...all, 1), low = Math.min(...(all.length ? all : [1]));
  return high <= 2.8 ? 3 : high <= 4.8 ? 5 : low <= 8 ? 10 : low <= 16 ? 20 : low <= 40 ? 50 : 100;
};
const TICKS: Record<number, number[]> = { 3: [1, 1.5, 2, 2.5, 3], 5: [1, 2, 3, 4, 5], 10: [1, 2, 4, 6, 8, 10], 20: [1, 5, 10, 15, 20], 50: [1, 10, 20, 30, 40, 50], 100: [1, 20, 40, 60, 80, 100] };
export const swrTicks = (top: number) => TICKS[top];

/** A share as people read it. A little isn't the same as nothing. */
export const percent = (share: number, under = "under 1%") => (share > 0 && share < 0.005 ? under : `${Math.round(Math.max(0, share) * 100)}%`);

const decimals = (power: number) => (power >= 1000 ? 0 : power >= 100 ? 1 : power >= 1 ? 2 : Math.min(6, 2 - Math.floor(Math.log10(power))));
/** Watts, with the decimals that suit the power from the radio. */
export const watts = (w: number, power: number) => `${w.toFixed(decimals(power))} W`;
/** The same, or nothing if it is next to nothing. */
export const someWatts = (w: number, power: number) => (w > power * 1e-3 && +w.toFixed(decimals(power)) > 0 ? watts(w, power) : null);

/** `bar` is where its bar starts and ends, as shares of the power from the radio. */
export interface PowerRow { label: string; kind: Loss["kind"] | "output"; watts: string; level: string; unit: "dB" | "dBm"; share: string; bar: [from: number, to: number] }
/**
 * The power from the radio to the sky as a calculation: what goes out, minus each loss, is what is radiated. Every loss in dB is counted from
 * what is left at that point, so that they add up as well. The bars show the same: each loss takes its share off the right end of what is left.
 */
export function powerTable(power: number, losses: Loss[]): PowerRow[] {
  const dbm = (w: number) => (w > 0 ? (10 * Math.log10(w * 1000)).toFixed(2).replace("-", "−") : "–");
  const row = (label: string, kind: PowerRow["kind"], w: number, level: string, sign: string, from = 0): PowerRow => ({ label, kind, watts: sign + watts(w, power), level: sign + level, unit: sign ? "dB" : "dBm", share: `${sign}${((w / power) * 100).toFixed(1)}%`, bar: [from / power, Math.min(1, Math.max(0, (from + w) / power))] });
  let left = power;
  return [row("Output", "output", power, dbm(power), ""), ...losses.map((l) => {
    if (l.kind === "radiated") return row(l.label, l.kind, l.watts, dbm(l.watts), "");
    const before = left;
    left = Math.max(0, left - l.watts);
    return row(l.label, l.kind, l.watts, left > 0 ? (10 * Math.log10(before / left)).toFixed(2) : "∞", "−", left);
  })];
}

export interface SwrSummary<T = { f: number; swr: number }> { best: T; usable: [number, number] | null }

export const closestTo = (points: SweepPoint[], f: number) => points.reduce((b, p) => (Math.abs(p.f - f) < Math.abs(b.f - f) ? p : b), points[0]);

export function impedance({ re, im }: { re: number; im: number }) {
  const x = +im.toFixed(1);
  return `${+re.toFixed(1)} ${x < 0 ? "−" : "+"} j${Math.abs(x)}`;
}
/** Lowest point, and the stretch around it below a limit, with edges read between the calculated points. */
export function summarize<T extends { f: number; swr: number }>(points: T[], limit = 2): SwrSummary<T> | null {
  if (!points.length) return null;
  const i = points.reduce((b, p, k) => (p.swr < points[b].swr ? k : b), 0);
  if (points[i].swr > limit) return { best: points[i], usable: null };
  const edge = (step: 1 | -1) => {
    let k = i;
    while (points[k + step] && points[k + step].swr <= limit) k += step;
    const a = points[k], b = points[k + step];
    return b ? a.f + ((b.f - a.f) * (limit - a.swr)) / (Math.min(b.swr, 1e6) - a.swr) : a.f;
  };
  return { best: points[i], usable: [edge(-1), edge(1)] };
}

/** Where the SWR crosses the limit. That lies between two calculated points, so 1 kHz is as fine as it gets, or 1 MHz on microwaves. */
const crossing = (f: number) => mhz(f < 1 ? f : f >= 1000 ? Math.round(f) : Math.round(f * 1000) / 1000);
/** An edge that is a calculated point, such as the edge of the band, is known exactly. Rounding never leaves the best frequency outside. */
export function rangeOf(points: { f: number }[], best: number, [from, to]: [number, number]): string {
  const known = (f: number) => points.some((p) => Math.abs(p.f - f) < 1e-9), text = (f: number, out: boolean) => (known(f) || out ? mhz(f) : crossing(f));
  return `${text(from, +crossing(from) > best)} to ${text(to, +crossing(to) < best)}`;
}
/** Round frequencies along a band, as many as there is room for, with the decimals that their distance needs. */
export function bandTicks(from: number, to: number, most = 7): { f: number; text: string }[] {
  for (let e = Math.floor(Math.log10((to - from) / most)); ; e++) for (const k of [1, 2, 5]) {
    const step = k * 10 ** e, first = Math.ceil(from / step - 1e-6), last = Math.floor(to / step + 1e-6);
    if (last - first < most) return Array.from({ length: last - first + 1 }, (_, i) => ({ f: (first + i) * step, text: ((first + i) * step).toFixed(Math.max(0, -e)) }));
  }
}

/** SWR at any frequency, from the points on either side of it. */
export function swrAt(points: { f: number; swr: number }[], f: number): number {
  const i = points.findIndex((p) => p.f >= f - 1e-6), b = points[i], a = points[i - 1];
  if (!b) return NaN;
  if (!a || b.f - f < 1e-6) return b.f - f < 1e-6 ? b.swr : NaN;
  return a.swr + ((b.swr - a.swr) * (f - a.f)) / (b.f - a.f);
}
