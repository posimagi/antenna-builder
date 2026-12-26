// Data tables. Cable and soil figures are typical published values, rounded: good for planning, not for a lab.

import { type Ground, type Project, SPECS } from "@app/core";

export interface Cable {
  id: string; label: string;
  z0: number;
  /** Velocity factor. */
  vf: number;
  /** Matched loss in dB per 100 ft is k1·√f + k2·f, with f in MHz. */
  k1: number; k2: number;
  /** A shield has an outside that can carry current. */
  coax: boolean;
}

export const CABLES: Cable[] = [
  { id: "RG-174", label: "RG-174 (thin)", z0: 50, vf: 0.66, k1: 0.8, k2: 0.005, coax: true },
  { id: "RG-316", label: "RG-316 (thin, PTFE)", z0: 50, vf: 0.695, k1: 0.8, k2: 0.003, coax: true },
  { id: "RG-58", label: "RG-58", z0: 50, vf: 0.66, k1: 0.334, k2: 0.0043, coax: true },
  { id: "RG-8X", label: "RG-8X", z0: 50, vf: 0.8, k1: 0.276, k2: 0.0027, coax: true },
  { id: "LMR-240", label: "LMR-240", z0: 50, vf: 0.84, k1: 0.2421, k2: 0.00033, coax: true },
  { id: "RG-213", label: "RG-213", z0: 50, vf: 0.66, k1: 0.183, k2: 0.0021, coax: true },
  { id: "LMR-400", label: "LMR-400", z0: 50, vf: 0.85, k1: 0.1223, k2: 0.00026, coax: true },
  { id: "LMR-600", label: "LMR-600", z0: 50, vf: 0.87, k1: 0.0756, k2: 0.00026, coax: true },
  { id: "RG-6", label: "RG-6 (75 Ω)", z0: 75, vf: 0.82, k1: 0.19, k2: 0.0008, coax: true },
  { id: "Window line", label: "Window line (450 Ω type)", z0: 400, vf: 0.9, k1: 0.026, k2: 0, coax: false },
  { id: "TV ribbon line", label: "TV ribbon line (300 Ω)", z0: 300, vf: 0.82, k1: 0.09, k2: 0.0002, coax: false },
  { id: "Open-wire line", label: "Open-wire line (600 Ω)", z0: 600, vf: 0.95, k1: 0.01, k2: 0, coax: false },
  { id: "Lossless 50 ohm", label: "Lossless 50 Ω line", z0: 50, vf: 1, k1: 0, k2: 0, coax: true },
];
export const cableOf = (id: string) => CABLES.find((c) => c.id === id) ?? CABLES.find((c) => c.id === "RG-213")!;

export interface Soil { id: string; label: string; about: string; ground: Ground }

const real = (er: number, sigma: number): Ground => ({ kind: "real", er, sigma });
export const SOILS: Soil[] = [
  { id: "salt-water", label: "Salt water", about: "At the shore or on a boat", ground: real(81, 5) },
  { id: "fresh-water", label: "Fresh water", about: "Lakes and rivers", ground: real(80, 0.001) },
  { id: "very-good", label: "Very good soil", about: "Rich, damp farmland", ground: real(20, 0.03) },
  { id: "average", label: "Average soil", about: "Pasture, gardens, most suburbs", ground: real(13, 0.005) },
  { id: "poor", label: "Poor soil", about: "Rocky, sandy, or hilly", ground: real(10, 0.002) },
  { id: "very-poor", label: "Very poor soil", about: "Cities, dry sand, mountains", ground: real(5, 0.001) },
  { id: "perfect", label: "Perfect ground", about: "A textbook mirror. Real ground is worse", ground: { kind: "perfect" } },
  { id: "free-space", label: "Free space", about: "No ground at all", ground: { kind: "free" } },
];

export function groundOf(p: Project): Ground {
  if (p.site.soil === "custom") return real(p.site.er ?? 13, p.site.sigma ?? 0.005);
  return (SOILS.find((s) => s.id === p.site.soil) ?? SOILS.find((s) => s.id === "average")!).ground;
}

export interface Band { id: string; label: string; from: number; to: number }
/** United States amateur bands. */
export const BANDS: Band[] = ([
  ["160m", 1.8, 2], ["80m", 3.5, 4], ["60m", 5.3305, 5.4065], ["40m", 7, 7.3], ["30m", 10.1, 10.15], ["20m", 14, 14.35], ["17m", 18.068, 18.168],
  ["15m", 21, 21.45], ["12m", 24.89, 24.99], ["10m", 28, 29.7], ["6m", 50, 54], ["2m", 144, 148], ["70cm", 420, 450],
] as [string, number, number][]).map(([id, from, to]) => ({ id, label: id.replace(/(c?m)$/, " $1"), from, to }));

export const bandOf = (id: string) => BANDS.find((b) => b.id === id) ?? BANDS[5];
export const middleOf = (b: { from: number; to: number }) => (b.from + b.to) / 2;

export interface Section { label: string; from: number; to: number }
/**
 * Where each mode is used, from the ARRL's frequency allocations and band plan (arrl.org/frequency-allocations and arrl.org/band-plan, read
 * 2026-12-26). On 160 m and above 29.3 MHz only the voluntary plan makes a difference. 60 m has no split, and 30 m has no voice.
 */
const SECTIONS: Record<string, [string, number, number][]> = {
  "160m": [["CW/digital", 1.8, 1.843], ["Voice", 1.843, 2]], "80m": [["CW/digital", 3.5, 3.6], ["Voice", 3.6, 4]], "40m": [["CW/digital", 7, 7.125], ["Voice", 7.125, 7.3]],
  "20m": [["CW/digital", 14, 14.15], ["Voice", 14.15, 14.35]], "17m": [["CW/digital", 18.068, 18.11], ["Voice", 18.11, 18.168]], "15m": [["CW/digital", 21, 21.2], ["Voice", 21.2, 21.45]],
  "12m": [["CW/digital", 24.89, 24.93], ["Voice", 24.93, 24.99]], "10m": [["CW/digital", 28, 28.3], ["Voice", 28.3, 29.3]],
  "6m": [["CW", 50, 50.1], ["SSB", 50.1, 50.3], ["FM", 51.1, 54]], "2m": [["CW", 144, 144.1], ["SSB", 144.1, 144.275], ["FM", 146, 148]], "70cm": [["CW", 432, 432.1], ["SSB", 432.1, 432.3], ["FM", 442, 450]],
};
export const sectionsOf = (b: Band): Section[] => (SECTIONS[b.id] ?? []).map(([label, from, to]) => ({ label, from, to }));

/** Reads a typed frequency: 14.1, 14,1, 14.1 MHz, or 14100. Null when it isn't a frequency in this band. */
export function frequencyIn(b: Band, text: string): number | null {
  const m = /^\s*(\d+(?:[.,]\d*)?|[.,]\d+)\s*(mhz|khz)?\s*$/i.exec(text);
  if (!m) return null;
  const n = Number(m[1].replace(",", ".")), inside = (f: number) => f >= b.from - 1e-9 && f <= b.to + 1e-9;
  const tries = m[2] ? [/k/i.test(m[2]) ? n / 1000 : n] : [n, n / 1000];
  return tries.find(inside) ?? null;
}
/** New parts are sized for the first band of the project. */
export const designMHz = (p: Project) => middleOf(bandOf(p.bands[0]));

export const SWEEP_POINTS = 21;
/** The same points for every antenna, so that ground tables can be reused. */
export const sweepOf = (b: Band) =>
  Array.from({ length: SWEEP_POINTS }, (_, i) => +(b.from + ((b.to - b.from) * i) / (SWEEP_POINTS - 1)).toFixed(5));

/**
 * A file can name a cable, soil, or band that isn't in these lists, because it is newer or was edited by hand. Using something
 * else without a word would give a believable wrong answer, so each replacement comes with a note.
 */
export function settle(p: Project): { project: Project; notes: string[] } {
  const notes: string[] = [];
  let next = p;
  const patch = (id: string, key: string, value: unknown) => { next = { ...next, blocks: next.blocks.map((x) => (x.id === id ? { ...x, [key]: value } : x)) }; };
  for (const b of p.blocks) {
    for (const s of SPECS[b.type].props) {
      const v = b[s.key], label = s.label.toLowerCase(), who = b.name ?? b.id;
      if (v === undefined || v === "" || (s.key === "cable" && typeof v === "string")) continue; // cables follow below
      const fits = s.kind === "flag" ? typeof v === "boolean" : typeof v === "string" || (typeof v === "number" && s.kind !== "choice" && s.kind !== "text");
      if (fits && (s.kind !== "choice" || !s.choices || s.choices.some(([id]) => id === v))) continue;
      const usual = s.choices?.find(([id]) => id === String(s.default))?.[1];
      notes.push(`This file sets “${label}” of ${who} to ${typeof v === "object" ? "something" : `“${v}”`}, which isn't known here. ${usual ? `“${usual}”` : "The usual value"} is used instead.`);
      patch(b.id, s.key, undefined);
    }
    if (b.type !== "feedline" || typeof b.cable !== "string" || CABLES.some((c) => c.id === b.cable)) continue;
    notes.push(`This file uses a cable called “${b.cable}”, which isn't known here. ${cableOf("").label} is used instead.`);
    patch(b.id, "cable", cableOf("").id);
  }
  if (p.site.soil !== "custom" && !SOILS.some((x) => x.id === p.site.soil)) {
    notes.push(`This file uses a soil called “${p.site.soil}”, which isn't known here. Average soil is used instead.`);
    next = { ...next, site: { soil: "average" } };
  }
  const bands = p.bands.filter((id) => BANDS.some((b) => b.id === id));
  if (bands.length < p.bands.length || !bands.length) {
    const lost = p.bands.filter((id) => !bands.includes(id));
    notes.push(`${lost.length ? `Left out, because they aren't known here: ${lost.join(", ")}.` : "This file names no band."}${bands.length ? "" : " It is shown on 20 m."}`);
    next = { ...next, bands: bands.length ? bands : ["20m"] };
  }
  return { project: next, notes };
}
