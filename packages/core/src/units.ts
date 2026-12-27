// Units a ham would type, and how numbers are shown. Internally: metres, radians, MHz, ohms, watts, henries, farads.

export type Kind =
  | "length" | "angle" | "number" | "resistance" | "power" | "loss" | "inductance" | "capacitance" | "frequency";

/** Exponents of each base unit, so that `2 * 5 m` is a length and `5 m * 5 m` isn't. */
export type Dim = Readonly<Record<string, number>>;

export const DIMS: Record<Kind, Dim> = {
  length: { m: 1 }, angle: { rad: 1 }, number: {}, resistance: { ohm: 1 }, power: { W: 1 }, loss: { dB: 1 },
  inductance: { H: 1 }, capacitance: { F: 1 }, frequency: { MHz: 1 },
};

export type UnitSystem = "metric" | "feet";

export const FEET = 0.3048;
export const INCH = 0.0254;
export const LIGHT = 299.792458; // metres times MHz

const unit = (value: number, dim: Dim) => ({ value, dim });
const len = (v: number) => unit(v, DIMS.length);

/** Unit names as typed. Case matters only where it must (mW against MW is not worth supporting). */
export const UNITS: Record<string, { value: number; dim: Dim }> = {
  m: len(1), metre: len(1), metres: len(1), meter: len(1), meters: len(1),
  cm: len(0.01), mm: len(0.001), km: len(1000),
  ft: len(FEET), foot: len(FEET), feet: len(FEET), "'": len(FEET), "′": len(FEET),
  in: len(INCH), inch: len(INCH), inches: len(INCH), '"': len(INCH), "″": len(INCH),
  yd: len(0.9144),
  deg: unit(Math.PI / 180, DIMS.angle), "°": unit(Math.PI / 180, DIMS.angle), rad: unit(1, DIMS.angle),
  Hz: unit(1e-6, DIMS.frequency), kHz: unit(1e-3, DIMS.frequency), MHz: unit(1, DIMS.frequency), GHz: unit(1e3, DIMS.frequency),
  ohm: unit(1, DIMS.resistance), ohms: unit(1, DIMS.resistance), "\u03a9": unit(1, DIMS.resistance), "\u2126": unit(1, DIMS.resistance),
  kohm: unit(1e3, DIMS.resistance), kohms: unit(1e3, DIMS.resistance), "k\u03a9": unit(1e3, DIMS.resistance), "k\u2126": unit(1e3, DIMS.resistance),
  W: unit(1, DIMS.power), kW: unit(1e3, DIMS.power), mW: unit(1e-3, DIMS.power),
  dB: unit(1, DIMS.loss),
  H: unit(1, DIMS.inductance), mH: unit(1e-3, DIMS.inductance), uH: unit(1e-6, DIMS.inductance), "\u00b5H": unit(1e-6, DIMS.inductance),
  "\u03bcH": unit(1e-6, DIMS.inductance), nH: unit(1e-9, DIMS.inductance),
  F: unit(1, DIMS.capacitance), uF: unit(1e-6, DIMS.capacitance), nF: unit(1e-9, DIMS.capacitance), pF: unit(1e-12, DIMS.capacitance),
};

const LOWER = new Map(Object.entries(UNITS).map(([k, v]) => [k.toLowerCase(), v]));
/** Exact spelling first, so `mH` and `MHz` are safe, then any case, so `10 M` and `100 w` work. */
export const findUnit = (name: string) => UNITS[name] ?? LOWER.get(name.toLowerCase());

/** American Wire Gauge to diameter in metres. */
export const awg = (gauge: number) => 0.000127 * 92 ** ((36 - gauge) / 39);

export const sameDim = (a: Dim, b: Dim) => {
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if ((a[k] ?? 0) !== (b[k] ?? 0)) return false;
  return true;
};

/** What a plain number means in a field of this kind, when no unit is typed. */
export function bareUnit(kind: Kind, system: UnitSystem): { suffix: string; value: number } {
  switch (kind) {
    case "length": return system === "feet" ? { suffix: " ft", value: FEET } : { suffix: " m", value: 1 };
    case "angle": return { suffix: " deg", value: Math.PI / 180 };
    case "resistance": return { suffix: " ohm", value: 1 };
    case "power": return { suffix: " W", value: 1 };
    case "loss": return { suffix: " dB", value: 1 };
    case "inductance": return { suffix: " uH", value: 1e-6 };
    case "capacitance": return { suffix: " pF", value: 1e-12 };
    case "frequency": return { suffix: " MHz", value: 1 };
    default: return { suffix: "", value: 1 };
  }
}

/** Units the way people write them: `45°`, `2.2 µH`, `5 kΩ`. Files keep to plain letters. */
export const prettyUnits = (text: string) => text.replace(/(\d)\s*deg\b/g, "$1°").replace(/(\d)\s*uH\b/g, "$1 µH").replace(/(\d)\s*(k?)ohms?\b/g, "$1 $2\u03a9");
/** The other way around, for what was typed. */
export const plainUnits = (text: string) => text.replace(/\s*°/g, " deg").replace(/[\u00b5\u03bc]H\b/g, "uH").replace(/\s*(k?)[\u03a9\u2126]/g, " $1ohm");

const trim = (n: number, digits: number) => {
  const s = n.toFixed(digits);
  return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
};

/** Feet and inches, with inches to one decimal unless asked for more. */
function feetInches(m: number, digits = 1): string {
  const sign = m < 0 ? "-" : "", part = 10 ** digits;
  let rest = Math.round((Math.abs(m) / INCH) * part);
  const feet = Math.floor(rest / (12 * part));
  rest -= feet * 12 * part;
  if (!feet) return `${sign}${trim(rest / part, digits)}"`;
  return rest ? `${sign}${feet}' ${trim(rest / part, digits)}"` : `${sign}${feet}'`;
}

/** A value for reading: `10.10 m`, `5 cm`, `33' 6"`, `45°`, `2.2 µH`. */
export function format(value: number, kind: Kind, system: UnitSystem = "metric"): string {
  if (!Number.isFinite(value)) return "–";
  const a = Math.abs(value);
  switch (kind) {
    case "length":
      if (system === "feet") return a < 0.0127 && a > 0 ? `${trim(value / INCH, 3)}"` : feetInches(value);
      if (a === 0) return "0 m";
      if (a < 0.02) return `${trim(value * 1000, a < 1e-3 ? 3 : 2)} mm`;
      if (a < 0.5) return `${trim(value * 100, 1)} cm`;
      return `${value.toFixed(2)} m`;
    case "angle": return `${trim((value * 180) / Math.PI, 1)}°`;
    case "resistance": return a >= 1000 ? `${trim(value / 1000, 2)} kΩ` : `${trim(value, 1)} Ω`;
    case "power": return a >= 1000 ? `${trim(value / 1000, 2)} kW` : `${trim(value, 1)} W`;
    case "loss": return `${trim(value, 2)} dB`;
    case "inductance": return a < 1e-6 ? `${trim(value * 1e9, 0)} nH` : `${trim(value * 1e6, 2)} µH`;
    case "capacitance": return a < 1e-9 ? `${trim(value * 1e12, 1)} pF` : `${trim(value * 1e9, 2)} nF`;
    case "frequency": return `${trim(value, 3)} MHz`;
    default: return trim(value, 3);
  }
}

/** A value for storing in a field: short, exact enough, and typed back in without change. */
export function toInput(value: number, kind: Kind, system: UnitSystem = "metric"): string {
  if (kind === "length") {
    if (system === "feet") return feetInches(value, Math.abs(value) < FEET ? 3 : Math.abs(value) < 3 ? 2 : 1);
    const a = Math.abs(value);
    return a < 0.02 && a > 0 ? `${trim(value * 1000, a < 1e-3 ? 4 : a < 0.005 ? 3 : 2)} mm` : `${trim(value, a < 0.2 ? 4 : 3)} m`;
  }
  const u = bareUnit(kind, system);
  return `${trim(value / u.value, 3)}${u.suffix}`;
}
