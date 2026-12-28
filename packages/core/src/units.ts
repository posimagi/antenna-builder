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
  cm: len(0.01), centimetre: len(0.01), centimetres: len(0.01), centimeter: len(0.01), centimeters: len(0.01), mm: len(0.001), millimetre: len(0.001), millimetres: len(0.001), millimeter: len(0.001), millimeters: len(0.001), km: len(1000),
  ft: len(FEET), foot: len(FEET), feet: len(FEET), "'": len(FEET), "′": len(FEET),
  in: len(INCH), inch: len(INCH), inches: len(INCH), '"': len(INCH), "″": len(INCH),
  yd: len(0.9144), yard: len(0.9144), yards: len(0.9144), yds: len(0.9144),
  deg: unit(Math.PI / 180, DIMS.angle), degree: unit(Math.PI / 180, DIMS.angle), degrees: unit(Math.PI / 180, DIMS.angle), "°": unit(Math.PI / 180, DIMS.angle), "\u00ba": unit(Math.PI / 180, DIMS.angle), rad: unit(1, DIMS.angle),
  Hz: unit(1e-6, DIMS.frequency), kHz: unit(1e-3, DIMS.frequency), MHz: unit(1, DIMS.frequency), GHz: unit(1e3, DIMS.frequency),
  ohm: unit(1, DIMS.resistance), ohms: unit(1, DIMS.resistance), "\u03a9": unit(1, DIMS.resistance), "\u2126": unit(1, DIMS.resistance),
  kohm: unit(1e3, DIMS.resistance), kohms: unit(1e3, DIMS.resistance), "k\u03a9": unit(1e3, DIMS.resistance), "k\u2126": unit(1e3, DIMS.resistance),
  W: unit(1, DIMS.power), watt: unit(1, DIMS.power), watts: unit(1, DIMS.power), kW: unit(1e3, DIMS.power), mW: unit(1e-3, DIMS.power),
  dB: unit(1, DIMS.loss),
  H: unit(1, DIMS.inductance), mH: unit(1e-3, DIMS.inductance), uH: unit(1e-6, DIMS.inductance), "\u00b5H": unit(1e-6, DIMS.inductance),
  "\u03bcH": unit(1e-6, DIMS.inductance), nH: unit(1e-9, DIMS.inductance),
  F: unit(1, DIMS.capacitance), uF: unit(1e-6, DIMS.capacitance), "\u00b5F": unit(1e-6, DIMS.capacitance), "\u03bcF": unit(1e-6, DIMS.capacitance), nF: unit(1e-9, DIMS.capacitance), pF: unit(1e-12, DIMS.capacitance),
};

const LOWER = new Map(Object.entries(UNITS).map(([k, v]) => [k.toLowerCase(), v]));
/** Exact spelling first, so `mH` and `MHz` are safe, then any case, so `10 M` and `100 w` work. */
export const findUnit = (name: string) => UNITS[name] ?? LOWER.get(name.toLowerCase());

/** American Wire Gauge to diameter in metres. */
export const awg = (gauge: number) => 0.000127 * 92 ** ((36 - gauge) / 39);
/** The British Standard Wire Gauge from 1 to 30, in thousandths of an inch. */
const SWG = [300, 276, 252, 232, 212, 192, 176, 160, 144, 128, 116, 104, 92, 80, 72, 64, 56, 48, 40, 36, 32, 28, 24, 22, 20, 18, 16.4, 14.8, 13.6, 12.4];
export const swg = (gauge: number): number | undefined => (SWG[gauge - 1] ? SWG[gauge - 1] * 0.001 * INCH : undefined);
/** Wire that is sold by its cross-section, such as 1.5 mm²: the diameter of a solid one. */
export const wireOf = (mm2: number) => 0.002 * Math.sqrt(mm2 / Math.PI);

export const sameDim = (a: Dim, b: Dim) => {
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if ((a[k] ?? 0) !== (b[k] ?? 0)) return false;
  return true;
};

/** Units as people shorten them on parts and in diagrams: 100p, 10u, 1k, 50R. */
const SHORT: Partial<Record<Kind, Record<string, string>>> = {
  capacitance: { p: "pF", n: "nF", u: "uF" }, inductance: { n: "nH", u: "uH" }, resistance: { k: "kohm", r: "ohm" }, power: { k: "kW" },
};
export const longUnit = (text: string, kind: Kind) => text.replace(/^(\s*[-−]?[\d.,]*\d)\s*([a-z\u00b5\u03bc])\s*$/i, (all, n: string, u: string) => { const full = SHORT[kind]?.[/[\u00b5\u03bc]/.test(u) ? "u" : u.toLowerCase()]; return full ? `${n} ${full}` : all; });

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
export const plainUnits = (text: string) => text.replace(/\s*[°\u00ba]/g, " deg").replace(/[\u00b5\u03bc]([HF])\b/g, "u$1").replace(/\s*(k?)[\u03a9\u2126]/g, " $1ohm");

const trim = (n: number, digits: number) => {
  const s = n.toFixed(digits);
  return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
};

/** Decimals that leave a small number with this many digits. */
const digitsOf = (n: number, count: number) => (n > 0 ? Math.min(12, count - 1 - Math.floor(Math.log10(n))) : 0);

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
      if (system === "feet") return a < 0.0127 && a > 0 ? `${trim(value / INCH, Math.max(3, digitsOf(a / INCH, 2)))}"` : feetInches(value, a < 0.1 ? 2 : 1);
      if (a === 0) return "0 m";
      if (a < 0.02) return `${trim(value * 1000, a < 1e-3 ? Math.max(3, digitsOf(a * 1000, 2)) : 2)} mm`;
      if (a < 0.5) return `${trim(value * 100, a < 0.1 ? 2 : 1)} cm`; // three digits, or a horn or a dipole for 3 cm would be off by some percent
      return `${value.toFixed(2)} m`;
    case "angle": return `${trim((value * 180) / Math.PI, 1)}°`;
    case "resistance": return a >= 1000 ? `${trim(value / 1000, 2)} kΩ` : `${trim(value, 1)} Ω`;
    case "power": return a >= 1000 ? `${trim(value / 1000, 2)} kW` : `${trim(value, a < 1 ? Math.max(1, digitsOf(a, 2)) : 1)} W`;
    case "loss": return `${trim(value, 2)} dB`;
    case "inductance": return a < 1e-6 ? `${trim(value * 1e9, a < 1e-8 ? digitsOf(a * 1e9, 2) : 0)} nH` : `${trim(value * 1e6, 2)} µH`;
    case "capacitance": return a < 1e-9 ? `${trim(value * 1e12, a < 1e-12 ? digitsOf(a * 1e12, 2) : 1)} pF` : `${trim(value * 1e9, 2)} nF`;
    case "frequency": return `${trim(value, 3)} MHz`;
    default: return trim(value, 3);
  }
}

/**
 * One way to write a whole column of lengths: the unit that suits the largest, and as many decimals as it takes to tell them apart. The unit
 * goes above the column, except for feet and inches, which are marked on every value.
 */
export function lengthScale(values: number[], system: UnitSystem = "metric"): { unit: string; show: (v: number) => string } {
  const all = [0, ...values.filter(Number.isFinite)].sort((a, b) => a - b), most = Math.max(-all[0], all[all.length - 1]), same = most * 1e-7;
  const gap = all.reduce((least, v, i) => (i && v - all[i - 1] > same ? Math.min(least, v - all[i - 1]) : least), Infinity);
  const own = values.filter(Number.isFinite), range = own.length ? Math.max(...own) - Math.min(...own) : 0;
  /** Decimals for three digits of the largest value, and for one of the smallest difference, up to `cap`. More only if all values would look the same otherwise. */
  const decimals = (one: number, base: number, cap: number) => { const need = (d: number) => (d > same && d < Infinity ? Math.ceil(-Math.log10(d / one) - 1e-9) : 0); return Math.max(base, most > 0 ? 2 - Math.floor(Math.log10(most / one)) : 0, Math.min(cap, need(gap)), need(range)); };
  const write = (v: number, body: (a: number) => string) => { const text = body(Math.abs(v)); return v < 0 && /[1-9]/.test(text) ? `\u2212${text}` : text; };
  if (system === "feet") {
    const small = most > 0 && most < FEET, digits = decimals(INCH, small ? 2 : 1, 4), part = 10 ** digits;
    return { unit: "", show: (v) => write(v, (a) => { const n = Math.round((a / INCH) * part), feet = small ? 0 : Math.floor(n / (12 * part)); return `${small ? "" : `${feet}' `}${((n - feet * 12 * part) / part).toFixed(digits)}"`; }) };
  }
  const [unit, one, base, cap] = most > 0 && most < 0.02 ? ["mm", 1e-3, 2, 4] as const : most > 0 && most < 0.5 ? ["cm", 1e-2, 1, 3] as const : ["m", 1, 2, 4] as const, digits = decimals(one, base, cap);
  return { unit, show: (v) => write(v, (a) => (a / one).toFixed(digits)) };
}

/** A value for storing in a field: short, exact enough, and typed back in without change. */
export function toInput(value: number, kind: Kind, system: UnitSystem = "metric"): string {
  if (kind === "length") {
    if (system === "feet") return feetInches(value, Math.abs(value) < INCH ? digitsOf(Math.abs(value) / INCH, 4) : Math.abs(value) < FEET ? 3 : Math.abs(value) < 3 ? 2 : 1);
    const a = Math.abs(value);
    return a < 0.1 && a > 0 ? `${trim(value * 1000, a < 1e-3 ? digitsOf(a * 1000, 4) : a < 0.005 ? 3 : 2)} mm` : `${trim(value, a < 0.2 ? 4 : 3)} m`;
  }
  const u = bareUnit(kind, system);
  const x = value / u.value;
  return `${trim(x, kind === "inductance" || kind === "capacitance" ? Math.max(3, digitsOf(Math.abs(x), 3)) : 3)}${u.suffix}`;
}
