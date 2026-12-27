// The inductance of a coil from its size: one layer, wound on air or on a form that isn't magnetic.

const MU0 = 4e-7 * Math.PI;

export interface CoilSize {
  turns: number;
  /** From the center of the wire on one side to that on the other. */
  diameter: number;
  /** From the first turn to the last, so turns times the distance between two of them. */
  length: number;
  wire: number;
}

/** The complete elliptic integrals K and E of modulus k, by the arithmetic-geometric mean. */
function elliptic(k: number): [K: number, E: number] {
  let a = 1, b = Math.sqrt(1 - k * k), c = k, sum = c * c / 2;
  for (let n = 1; Math.abs(c) > 1e-16 && n < 40; n *= 2) { c = (a - b) / 2; [a, b] = [(a + b) / 2, Math.sqrt(a * b)]; sum += n * c * c; }
  const K = Math.PI / (2 * a);
  return [K, K * (1 - sum)];
}

/**
 * Nagaoka's formula for a sheet of current as long as the coil, with Rosa's corrections for round wire with gaps between its turns. At radio
 * frequencies the current stays in the surface of the wire, so there is no inductance inside it.
 */
export function coilInductance({ turns: n, diameter, length, wire }: CoilSize): number {
  const r = diameter / 2, k = diameter / Math.hypot(diameter, length), k1 = length / Math.hypot(diameter, length), [K, E] = elliptic(k);
  const nagaoka = (4 / (3 * Math.PI * k1)) * (((k1 * k1) / (k * k)) * (K - E) + E - k), sheet = (MU0 * Math.PI * r * r * n * n * nagaoka) / length;
  const self = 1.5 - Math.log((2 * length) / (n * wire)), mutual = Math.log(2 * Math.PI) - 1.5 - Math.log(n) / (6 * n) - 0.33084236 / n - 1 / (120 * n ** 3);
  return sheet - MU0 * n * r * (self + mutual);
}

/** How many turns on the same form, spread over the same length, have this inductance. */
export function turnsFor(l: number, size: Omit<CoilSize, "turns">): number {
  let from = 1, to = 1e5;
  if (coilInductance({ ...size, turns: from }) >= l) return from;
  for (let i = 0; i < 60; i++) { const mid = Math.sqrt(from * to); if (coilInductance({ ...size, turns: mid }) < l) from = mid; else to = mid; }
  return from;
}

const WIRES: [from: number, gauge: string, thick: number][] = [[0.02, "#14", 0.001628], [0.008, "#18", 0.001024], [0, "#24", 0.000511]];
/** A coil that someone could wind for an inductance: about as long as it is wide, with a gap as wide as the wire between its turns. */
export function coilFor(l: number): CoilSize & { gauge: string } {
  const all = [0.1, 0.075, 0.05, 0.04, 0.03, 0.02, 0.015, 0.01, 0.007, 0.005, 0.003].map((diameter) => {
    const [, gauge, wire] = WIRES.find(([from]) => diameter >= from)!, at = (turns: number) => ({ turns, diameter, length: 2 * wire * turns, wire });
    let from = 1, to = 1e4;
    for (let i = 0; i < 50; i++) { const mid = Math.sqrt(from * to); if (coilInductance(at(mid)) < l) from = mid; else to = mid; }
    return { ...at(from), gauge };
  });
  return all.reduce((a, b) => (Math.abs(Math.log(b.length / b.diameter)) < Math.abs(Math.log(a.length / a.diameter)) ? b : a));
}
