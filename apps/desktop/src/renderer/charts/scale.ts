// Shared arithmetic for the charts.

/** Radius for a gain on the scale antenna books use: about a third of the way in at 20 dB down, zero never quite reached. */
export const logRadius = (gain: number, outer: number) => 0.89 ** ((outer - Math.max(gain, outer - 60)) / 2);
export const RINGS = [0, -3, -10, -20, -30];

/** Top of an SWR axis that shows what matters: never less than 3, never more than 10. */
export const swrTop = (values: number[]) => {
  const m = Math.max(...values.filter(Number.isFinite), 1);
  return m <= 2.8 ? 3 : m <= 4.8 ? 5 : 10;
};
export const swrTicks = (top: number) => (top === 3 ? [1, 1.5, 2, 2.5, 3] : top === 5 ? [1, 2, 3, 4, 5] : [1, 2, 4, 6, 8, 10]);

export interface SwrSummary { best: { f: number; swr: number }; usable: [number, number] | null }

/** Lowest point, and the stretch around it below a limit, with edges read between the calculated points. */
/** A share as people read it. A little isn't the same as nothing. */
export const percent = (share: number) => (share > 0 && share < 0.005 ? "under 1%" : `${Math.round(Math.max(0, share) * 100)}%`);

export function summarize(points: { f: number; swr: number }[], limit = 2): SwrSummary | null {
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

/** Three decimals, or four when they are needed: 14.250, 5.3685. More on the lowest bands, and only as many as needed on the highest: 0.1368, 10250. */
export const mhz = (f: number) => (f >= 1000 ? String(+f.toFixed(2)) : f < 1 ? f.toFixed(5).replace(/0$/, "") : f.toFixed(4).replace(/0$/, ""));
/** Decimals for the ends of an axis that spans this many MHz. */
export const axisDigits = (span: number) => (span < 0.005 ? 5 : span < 0.02 ? 4 : span < 2 ? 3 : span < 50 ? 1 : 0);

/** SWR at any frequency, from the points on either side of it. */
export function swrAt(points: { f: number; swr: number }[], f: number): number {
  const i = points.findIndex((p) => p.f >= f - 1e-6), b = points[i], a = points[i - 1];
  if (!b) return NaN;
  if (!a || b.f - f < 1e-6) return b.f - f < 1e-6 ? b.swr : NaN;
  return a.swr + ((b.swr - a.swr) * (f - a.f)) / (b.f - a.f);
}
