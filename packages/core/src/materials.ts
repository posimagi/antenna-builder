/** Conductivity in S/m. Null means lossless. */
export const CONDUCTIVITY: Record<string, number | null> = {
  copper: 5.8e7, aluminum: 2.5e7, steel: 6e6, stainless: 1.4e6, perfect: null,
};

/** Insulation thickness in metres and relative permittivity. */
export const INSULATION: Record<string, { thickness: number; er: number } | null> = {
  none: null, thin: { thickness: 0.0004, er: 2.3 }, pvc: { thickness: 0.0008, er: 3 },
};
