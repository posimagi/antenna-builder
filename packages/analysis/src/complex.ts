export interface Cx { re: number; im: number }
export const cx = (re: number, im = 0): Cx => ({ re, im });
export const cadd = (a: Cx, b: Cx): Cx => cx(a.re + b.re, a.im + b.im);
export const csub = (a: Cx, b: Cx): Cx => cx(a.re - b.re, a.im - b.im);
export const cmul = (a: Cx, b: Cx): Cx => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
export const cdiv = (a: Cx, b: Cx): Cx => { const d = b.re * b.re + b.im * b.im; return cx((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d); };
export const cscale = (a: Cx, k: number): Cx => cx(a.re * k, a.im * k);
export const cabs = (a: Cx) => Math.hypot(a.re, a.im);
/** Real part of a times the conjugate of b. */
export const rdot = (a: Cx, b: Cx) => a.re * b.re + a.im * b.im;

/** Solves A x = b in place by elimination with pivoting. A is n rows of n + 1 complex numbers, the last being b. */
export function solveLinear(A: Float64Array, n: number): Cx[] | null {
  const W = (n + 1) * 2;
  for (let c = 0; c < n; c++) {
    let p = c, best = 0;
    for (let r = c; r < n; r++) { const k = r * W + c * 2, m = Math.hypot(A[k], A[k + 1]); if (m > best) { best = m; p = r; } }
    if (!(best > 1e-18)) return null;
    if (p !== c) for (let j = 0; j < W; j++) { const t = A[c * W + j]; A[c * W + j] = A[p * W + j]; A[p * W + j] = t; }
    const q = c * W + c * 2, m = A[q] * A[q] + A[q + 1] * A[q + 1], dr = A[q] / m, di = -A[q + 1] / m;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = r * W + c * 2;
      if (!A[k] && !A[k + 1]) continue;
      const fr = A[k] * dr - A[k + 1] * di, fi = A[k] * di + A[k + 1] * dr;
      for (let j = c; j <= n; j++) {
        const u = r * W + j * 2, v = c * W + j * 2;
        A[u] -= fr * A[v] - fi * A[v + 1];
        A[u + 1] -= fr * A[v + 1] + fi * A[v];
      }
    }
  }
  return Array.from({ length: n }, (_, r) => cdiv(cx(A[r * W + n * 2], A[r * W + n * 2 + 1]), cx(A[r * W + r * 2], A[r * W + r * 2 + 1])));
}
