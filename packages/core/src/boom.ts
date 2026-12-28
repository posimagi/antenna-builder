// What a metal boom does to an element that crosses it. The current makes a magnetic field around the element, which can't enter the metal. So the
// element has less inductance there, and acts as if it were shorter. Thin conductors can't show this, so an engine doesn't know about it.
//
// The formulas are the solution for a straight conductor and a round tube that are both much thinner than a wavelength. Nothing in them is fitted to
// measurements. In a beam, they agree with what was published for 144 to 1296 MHz: within 13% for bonded elements (VK2KU), 7% for insulated ones that go
// through the boom (SM5BSZ), and 1.5 mm for elements on top of it (DG7YBN).

const MU0 = 4e-7 * Math.PI;
/** The part of the effect that comes from around the tube, and from inside it if the element is insulated from it. Per meter of its radius, over µ0. */
const AROUND = 0.11836, WITHIN = 0.13662;

/** An element that crosses a metal boom at right angles. All in meters. */
export interface Crossing {
  /** Outer diameter of the boom, and the thickness of its wall. */
  boom: number;
  wall: number;
  element: number;
  /** How far the element is above the boom, from surface to surface, or null if it goes through the middle of it. */
  gap: number | null;
  /** Connected to the boom. It only matters for an element that goes through it. */
  bonded: boolean;
  /** How far the boom goes on to either side. */
  ends: [number, number];
}

/** The field of a straight conductor inside a tube of radius 1, but farther from it than `t`. */
const field = (t: number) => (t < 1 ? (Math.log(4 / t) - 1 + t ** 2 / 8 + (3 * t ** 4) / 256) / Math.PI : 0);

/** How much inductance the boom takes from the element, in henries. */
export function takenBy(x: Crossing): number {
  const b = x.boom / 2, a = x.element / 2;
  if (!(b > 0) || !(a > 0)) return 0;
  let all: number; // for an endless boom
  if (x.gap !== null) {
    const h = b + x.gap + a, u = Math.min(b / h, 0.98);
    all = ((0.375 * b * b) / h) * (1 + 0.2431 * u ** 2 + 0.1494 * u ** 4 - 0.1386 * u ** 4 * Math.log(1 - u ** 2));
  } else if (a >= 0.98 * b) all = (0.285 * b * b) / a; // thicker than the boom
  else {
    // An insulated element needs a hole that is a little wider than itself. In a solid boom, there is nothing inside but the hole.
    const hole = Math.min((4 / 3) * a, 0.98 * b), inner = b - Math.max(0, x.wall);
    all = x.bonded ? b * (field(a / b) + AROUND) : b * (field(hole / b) + AROUND) + (inner > hole ? inner * (WITHIN - field(hole / inner)) : 0);
  }
  // Where the boom ends, its far part is missing. At the very end, half of the effect is left. A boom always goes on for at least its own radius.
  const missing = x.ends.reduce((t, d) => t + (b * b) / (2 * (Math.PI * Math.max(d, b) + (b * b) / all)), 0);
  return MU0 * Math.max(0, all - missing);
}

/** How much shorter an element with this much less inductance acts in a beam. It is less for a short director than for a long reflector. Within 7% of what an engine finds. */
export function shorterBy(henries: number, length: number, diameter: number, wavelength: number): number {
  const share = Math.min(1, Math.max(0.7, length / wavelength / 0.46)) ** 1.8;
  return (share * henries) / ((MU0 / (2 * Math.PI)) * Math.max(1, Math.log((2 * length) / diameter) - 1));
}
