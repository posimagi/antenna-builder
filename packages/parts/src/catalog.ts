// Data tables. The loss of a cable follows the data sheet of a maker, within 7% from 10 MHz up. Soils are typical published values, rounded.

import { type Compiled, CUTOFF, format, type Ground, GUIDE, type Issue, LIGHT, type LineConstants, meantBy, type Project, setPropFix, spaced, SPECS, type UnitSystem } from "@app/core";

export interface Cable {
  id: string; label: string;
  z0: number;
  /** Velocity factor. */
  vf: number;
  /** Matched loss in dB per 100 ft is k0 + k1·√f + k2·f, with f in MHz. Thin cables have a steel core with less copper on it than HF would use, which is k0. */
  k0?: number; k1: number; k2: number;
  /** The highest frequency in GHz: the maker's, or where a second wave fits into the cable. */
  top?: number;
  /** A shield has an outside that can carry current. */
  coax: boolean;
}

export const CABLES: Cable[] = [
  { id: "RG-174", label: "RG-174, thin", z0: 50, vf: 0.66, k0: 1.3, k1: 0.555, k2: 0.015, top: 62, coax: true },
  { id: "RG-316", label: "RG-316, thin, PTFE", z0: 50, vf: 0.7, k0: 0.44, k1: 0.731, k2: 0.0049, top: 65, coax: true },
  { id: "RG-58", label: "RG-58", z0: 50, vf: 0.66, k1: 0.317, k2: 0.0048, top: 33, coax: true },
  { id: "RG-8X", label: "RG-8X", z0: 50, vf: 0.82, k1: 0.286, k2: 0.0022, top: 25, coax: true },
  { id: "LMR-240", label: "LMR-240", z0: 50, vf: 0.84, k1: 0.24208, k2: 0.00033, top: 31, coax: true },
  { id: "RG-213", label: "RG-213", z0: 50, vf: 0.66, k1: 0.161, k2: 0.0028, top: 13, coax: true },
  { id: "Ecoflex 10", label: "Ecoflex 10", z0: 50, vf: 0.85, k1: 0.115, k2: 0.00066, top: 6, coax: true },
  { id: "LMR-400", label: "LMR-400", z0: 50, vf: 0.85, k1: 0.12229, k2: 0.00026, top: 16.2, coax: true },
  { id: "LMR-600", label: "LMR-600", z0: 50, vf: 0.87, k1: 0.07555, k2: 0.00026, top: 10.3, coax: true },
  { id: "LDF4-50A", label: "LDF4-50A, Heliax", z0: 50, vf: 0.88, k1: 0.0641, k2: 0.00019, top: 8.8, coax: true },
  { id: "LDF5-50A", label: "LDF5-50A, Heliax", z0: 50, vf: 0.89, k1: 0.0348, k2: 0.00015, top: 5, coax: true },
  { id: "0.141 semi-rigid", label: "0.141 semi-rigid", z0: 50, vf: 0.7, k1: 0.346, k2: 0.001, top: 36, coax: true },
  { id: "0.086 semi-rigid", label: "0.086 semi-rigid", z0: 50, vf: 0.7, k1: 0.587, k2: 0.00088, top: 60, coax: true },
  { id: "RG-6", label: "RG-6, 75 Ω", z0: 75, vf: 0.83, k0: 0.14, k1: 0.195, k2: 0.00024, top: 28, coax: true },
  { id: "Window line", label: "Window line, 450 Ω", z0: 400, vf: 0.9, k1: 0.026, k2: 0, coax: false },
  { id: "TV ribbon line", label: "TV ribbon, 300 Ω", z0: 300, vf: 0.82, k1: 0.09, k2: 0.0002, coax: false },
  { id: "Open-wire line", label: "Open wire, 600 Ω", z0: 600, vf: 0.95, k1: 0.01, k2: 0, coax: false },
  { id: "Lossless 50 ohm", label: "Lossless, 50 Ω", z0: 50, vf: 1, k1: 0, k2: 0, coax: true },
];
export const cableOf = (id: string) => CABLES.find((c) => c.id === id) ?? CABLES.find((c) => c.id === "RG-213")!;
/** Matched loss in dB. */
export const cableLoss = (c: LineConstants, metres: number, f: number) => (((c.k0 ?? 0) + c.k1 * Math.sqrt(f) + c.k2 * f) * metres) / 30.48;

/** Above a certain frequency, a second wave fits into a cable, and nobody can say what it loses. */
export function cableIssues(c: Compiled, band: string): Issue[] {
  const { from, to, label } = bandOf(band), used = new Map<string, string>();
  for (const x of c.parts) if (x.kind === "line") used.set(x.block, x.cable); else if (x.kind === "load" && x.load.kind === "stub" && typeof x.load.line === "string") used.set(x.block, x.load.line);
  return [...used].flatMap(([block, id]) => {
    const cable = cableOf(id); if (!cable.top || to <= cable.top * 1000) return [];
    const better = CABLES.filter((x) => x.z0 === cable.z0 && x.top && x.top * 1000 >= to).sort((a, b) => cableLoss(a, 1, to) - cableLoss(b, 1, to))[0];
    return [{ level: "warn", code: "cable-too-thick", message: `${c.names[block] ?? block} can't be used on ${from > cable.top * 1000 ? "" : "all of "}${label}. ${cable.id} works up to ${cable.top} GHz.`, block, prop: "cable", fixes: better ? [setPropFix(`Use ${better.id}`, block, "cable", better.id)] : [] }];
  });
}

/** A waveguide lets nothing through below a certain frequency, and more than one mode far above it. A dish of a few wavelengths is hardly a mirror. */
export function hornIssues(c: Compiled, band: string, units?: UnitSystem): Issue[] {
  const a = c.aperture; if (!a) return [];
  const { from, to, label } = bandOf(band), wave = LIGHT / from, short = LIGHT / to, { feed, reflector } = a, least = feed.kind === "known" ? 0 : wave * CUTOFF[feed.kind], size = feed.kind === "round" ? feed.diameter : feed.kind === "rect" ? feed.width : Infinity, out: Issue[] = [];
  if (size <= least * 1.01) out.push({ level: "error", code: "horn-cutoff", message: `${c.names[a.horn]} is too narrow for ${label}. A ${feed.kind === "round" ? "round" : "rectangular"} waveguide has to be wider than ${format(least, "length", units)}.`, block: a.horn, prop: feed.kind === "round" ? "diameter" : "width",
    fixes: [setPropFix("Make it wider", a.horn, feed.kind === "round" ? "diameter" : "width", { value: wave * (feed.kind === "round" ? 0.76 : 0.75), kind: "length" }, units)] });
  // Fed in the middle, a round pipe and the wide side of a rectangular one only carry the next mode when they are much wider. The narrow side does from half a wavelength on.
  const modes = feed.kind === "known" || feed.flare ? null : feed.kind === "round" ? size > 1.22 * short && "diameter" : size > 1.5 * short ? "width" : feed.height > short / 2 && "height";
  // The opening is taken to be lit as evenly as a flare of up to 45° on each side does it.
  const steep = feed.kind !== "known" && feed.flare > 0 && (feed.kind === "round" ? feed.diameter - GUIDE.round * wave : Math.max(feed.width - GUIDE.width * wave, feed.height - GUIDE.height * wave)) / 2 > feed.flare;
  if (steep && size > least * 1.01) out.push({ level: "warn", code: "horn-steep", message: `${c.names[a.horn]} widens by more than 45° on each side. Results are less exact.`, block: a.horn, prop: "flare", fixes: [] });
  if (modes && size > least * 1.01) out.push({ level: "warn", code: "horn-modes", message: `${c.names[a.horn]} is wide enough for other waveguide modes on ${label}. Results are less exact.`, block: a.horn, prop: modes, fixes: [] });
  if (reflector && reflector.diameter < 5 * wave) out.push({ level: reflector.diameter < 2 * wave ? "error" : "warn", code: "small-dish", message: `${c.names[a.dish!]} is only ${+(reflector.diameter / wave).toPrecision(2)} wavelengths wide on ${label}. ${reflector.diameter < 2 * wave ? "It needs at least 2." : "Results are less exact below 5."}`, block: a.dish, prop: "diameter", fixes: [] });
  for (const [id, prop, size, most, is] of [[a.dish, "diameter", reflector?.diameter ?? 0, 1000, "wide"], [a.horn, feed.kind === "rect" ? "width" : "diameter", feed.kind === "round" ? feed.diameter : feed.kind === "rect" ? Math.max(feed.width, feed.height) : 0, 100, "wide"], [a.horn, "flare", feed.kind === "known" ? 0 : feed.flare, 500, "long"]] as const)
    if (id && size > most * short) out.push({ level: "error", code: "big-aperture", message: `${c.names[id]} is ${Math.round(size / short).toLocaleString("en-US")} wavelengths ${is} on ${label}. The app can only handle up to ${most.toLocaleString("en-US")}.`, block: id, prop, fixes: [] });
  return out;
}

export interface Soil { id: string; label: string; about: string; ground: Ground }

const real = (er: number, sigma: number): Ground => ({ kind: "real", er, sigma });
export const SOILS: Soil[] = [
  { id: "salt-water", label: "Salt water", about: "At the shore or on a boat", ground: real(81, 5) },
  { id: "fresh-water", label: "Fresh water", about: "Lakes and rivers", ground: real(80, 0.001) },
  { id: "very-good", label: "Very good soil", about: "Rich, damp farmland", ground: real(20, 0.03) },
  { id: "average", label: "Average soil", about: "Pasture, gardens, most suburbs", ground: real(13, 0.005) },
  { id: "poor", label: "Poor soil", about: "Rocky, sandy, or hilly", ground: real(10, 0.002) },
  { id: "very-poor", label: "Very poor soil", about: "Cities, dry sand, mountains", ground: real(5, 0.001) },
  { id: "perfect", label: "Perfect ground", about: "A perfect conductor", ground: { kind: "perfect" } },
  { id: "free-space", label: "Free space", about: "No ground", ground: { kind: "free" } },
];

export function groundOf(p: Project): Ground {
  if (p.site.soil === "custom") return real(p.site.er ?? 13, p.site.sigma ?? 0.005);
  return (SOILS.find((s) => s.id === p.site.soil) ?? SOILS.find((s) => s.id === "average")!).ground;
}

export interface Band {
  id: string; label: string; from: number; to: number;
  /** Not an amateur band in the United States. */
  elsewhere?: boolean;
  /** Where it is one, if that isn't everywhere. */
  where?: string;
}
/**
 * Every amateur band of the three ITU regions, with the widest edges that apply anywhere. Shares and edges differ by country, so this isn't
 * a license to transmit. Sources, read 2026-12-26: IARU, "Amateur and Amateur-Satellite Service Spectrum" (January 2020), and
 * arrl.org/frequency-allocations. 8 m, 5 m, and 4 m are national allocations, taken from their Wikipedia articles.
 */
const ELSEWHERE: Record<string, string> = { "8m": "some countries, such as Ireland", "5m": "some countries", "4m": "parts of Region 1" };
const WHERE: Record<string, string> = { ...ELSEWHERE, "1.25m": "Region 2", "33cm": "Region 2", "9cm": "Regions 2 and 3, and parts of Region 1" };
export const BANDS: Band[] = ([
  ["2200m", 0.1357, 0.1378], ["630m", 0.472, 0.479], ["160m", 1.8, 2], ["80m", 3.5, 4], ["60m", 5.3305, 5.4065], ["40m", 7, 7.3], ["30m", 10.1, 10.15], ["20m", 14, 14.35], ["17m", 18.068, 18.168],
  ["15m", 21, 21.45], ["12m", 24.89, 24.99], ["10m", 28, 29.7], ["8m", 40, 40.7], ["6m", 50, 54], ["5m", 58, 60.1], ["4m", 70, 70.5], ["2m", 144, 148], ["1.25m", 220, 225], ["70cm", 420, 450],
  ["33cm", 902, 928], ["23cm", 1240, 1300], ["13cm", 2300, 2450], ["9cm", 3300, 3500], ["5cm", 5650, 5925], ["3cm", 10000, 10500], ["1.2cm", 24000, 24250], ["6mm", 47000, 47200], ["4mm", 76000, 81500],
  ["2.5mm", 122250, 123000], ["2mm", 134000, 141000], ["1mm", 241000, 250000],
] as [string, number, number][]).map(([id, from, to]) => ({ id, label: id.replace(/(c?m|mm)$/, " $1"), from, to, ...(ELSEWHERE[id] ? { elsewhere: true } : {}), ...(WHERE[id] ? { where: WHERE[id] } : {}) }));

export type Region = "us" | "global";
/** The bands to choose from. One that a project already uses stays in the list, wherever it comes from. */
export const bandsFor = (region: Region, used: readonly string[] = []) => BANDS.filter((b) => region === "global" || !b.elsewhere || used.includes(b.id));

/** Bands that most people look for: those of the big contests on shortwave, 2 m, and 70 cm. */
const POPULAR = ["160m", "80m", "40m", "20m", "15m", "10m", "2m", "70cm"];
/** Round the lower edge of the band for display in the two lists. */
export function bandLabel({ label, from }: Band) {
  if (from < 1) return `${label} · ${Math.round(from * 1000)} kHz`;
  if (from < 1000) return `${label} · ${Math.round(from * 10) / 10} MHz`;
  const ghz = from < 10000 ? Math.round(from / 100) / 10 : Math.round(from / 1000);
  return `${label} · ${ghz} GHz`;
}

export const bandMenu = (region: Region, used: readonly string[] = []) => bandsFor(region, used).map((b) => ({ id: b.id, label: b.label, display: bandLabel(b), popular: POPULAR.includes(b.id) }));

export const bandOf = (id: string) => BANDS.find((b) => b.id === id) ?? BANDS.find((b) => b.id === "20m")!;
export const middleOf = (b: { from: number; to: number }) => (b.from + b.to) / 2;

export interface Section { label: string; from: number; to: number }
/**
 * Where each mode is used in the United States, from the ARRL's frequency allocations and band plan (arrl.org/frequency-allocations and
 * arrl.org/band-plan, read 2026-12-26). On 160 m and above 29.3 MHz only the voluntary plan makes a difference. 60 m has no split, and 30 m has
 * no voice.
 */
const SECTIONS: Record<string, [string, number, number][]> = {
  "160m": [["CW/digital", 1.8, 1.843], ["Voice", 1.843, 2]], "80m": [["CW/digital", 3.5, 3.6], ["Voice", 3.6, 4]], "40m": [["CW/digital", 7, 7.125], ["Voice", 7.125, 7.3]],
  "20m": [["CW/digital", 14, 14.15], ["Voice", 14.15, 14.35]], "17m": [["CW/digital", 18.068, 18.11], ["Voice", 18.11, 18.168]], "15m": [["CW/digital", 21, 21.2], ["Voice", 21.2, 21.45]],
  "12m": [["CW/digital", 24.89, 24.93], ["Voice", 24.93, 24.99]], "10m": [["CW/digital", 28, 28.3], ["Voice", 28.3, 29.3]],
  "6m": [["CW", 50, 50.1], ["SSB", 50.1, 50.3], ["FM", 51.1, 54]], "2m": [["CW", 144, 144.1], ["SSB", 144.1, 144.275], ["FM", 146, 148]], "70cm": [["CW", 432, 432.1], ["SSB", 432.1, 432.3], ["FM", 442, 450]],
};
/** Outside the United States, modes follow national band plans, but the edges of some bands differ by region. */
const REGIONS: Record<string, [string, number, number][]> = {
  "160m": [["Region 1", 1.81, 1.85], ["Regions 2 and 3", 1.8, 2]], "80m": [["Region 1", 3.5, 3.8], ["Region 2", 3.5, 4], ["Region 3", 3.5, 3.9]], "60m": [["Worldwide", 5.3515, 5.3665]],
  "40m": [["Regions 1 and 3", 7, 7.2], ["Region 2", 7, 7.3]], "6m": [["Region 1", 50, 52], ["Regions 2 and 3", 50, 54]], "2m": [["Region 1", 144, 146], ["Regions 2 and 3", 144, 148]],
  "70cm": [["Worldwide", 430, 440]], "5cm": [["Regions 1 and 3", 5650, 5850], ["Region 2", 5650, 5925]],
};
export const sectionsOf = (b: Band, region: Region = "us"): Section[] => ((region === "us" ? SECTIONS : REGIONS)[b.id] ?? []).map(([label, from, to]) => ({ label, from, to }));

/** Reads a typed frequency: 14.1, 14,1, 14.1 MHz, 14100, or 10.4 GHz. Null when it isn't a frequency in this band. */
export function frequencyIn(b: Band, text: string): number | null {
  const m = /^\s*(\d+(?:[.,]\d*)?|[.,]\d+)\s*(ghz|mhz|khz)?\s*$/i.exec(text);
  if (!m) return null;
  const n = Number(m[1].replace(",", ".")), thousands = Number(m[1].replace(",", "")), inside = (f: number) => f >= b.from - 1e-9 && f <= b.to + 1e-9;
  const tries = m[2] ? (/k/i.test(m[2]) ? [n / 1000, thousands / 1000] : [/g/i.test(m[2]) ? n * 1000 : n]) : [n, n / 1000, n * 1000]; // 14,250 kHz too
  return tries.find(inside) ?? null;
}
/** Three decimals, or four when they are needed: 14.250, 5.3685. More on the lowest bands, and only as many as needed on the highest: 0.1368, 10250. */
export const mhz = (f: number) => (f >= 1000 ? String(+f.toFixed(2)) : f < 1 ? f.toFixed(5).replace(/0$/, "") : f.toFixed(4).replace(/0$/, ""));
/** New parts are sized for the first band of the project. */
export const designMHz = (p: Project) => middleOf(bandOf(p.bands[0]));

export const SWEEP_POINTS = 21;
/** The same points for every antenna, so that ground tables can be reused. */
export const sweepOf = (b: Band) =>
  Array.from({ length: SWEEP_POINTS }, (_, i) => +(b.from + ((b.to - b.from) * i) / (SWEEP_POINTS - 1)).toPrecision(9));

/** The band that is meant: 20 m, 20M, 20 meters, and a plain 20 are all 20m. */
export function bandId(text: string): string | undefined {
  const t = text.toLowerCase().replace(/\s+/g, "").replace(/met(?:er|re)s?$/, "m");
  return [text, t, `${t}m`].find((x) => BANDS.some((b) => b.id === x));
}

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
      const v = b[s.key], label = spaced(s.key), who = b.name ?? b.id;
      if (v === undefined || v === "" || (s.key === "cable" && typeof v === "string")) continue; // cables follow below
      const fits = s.kind === "flag" ? typeof v === "boolean" : typeof v === "string" || (typeof v === "number" && s.kind !== "choice" && s.kind !== "text");
      if (fits && (s.kind !== "choice" || !s.choices || s.choices.some(([id]) => id === v))) continue;
      const usual = s.choices?.find(([id]) => id === String(s.default))?.[1];
      notes.push(`This file sets “${label}” of ${who} to ${typeof v === "object" ? "something" : `“${v}”`}, which isn't known here. ${usual ? `“${usual}”` : "The usual value"} is used instead.`);
      patch(b.id, s.key, undefined);
    }
    if (!["feedline", "stub"].includes(b.type) || typeof b.cable !== "string" || CABLES.some((c) => c.id === b.cable)) continue;
    const cable = meantBy(b.cable, CABLES.map((c) => [c.id, c.label]));
    if (!cable) notes.push(`This file uses a cable called “${b.cable}”, which isn't known here. ${cableOf("").label} is used instead.`);
    patch(b.id, "cable", cable ?? cableOf("").id);
  }
  if (p.site.soil !== "custom" && !SOILS.some((x) => x.id === p.site.soil)) {
    const soil = meantBy(p.site.soil, SOILS.map((x) => [x.id, x.label]));
    if (!soil) notes.push(`This file uses a soil called “${p.site.soil.replaceAll("-", " ")}”, which isn't known here. Average soil is used instead.`);
    next = { ...next, site: { soil: soil ?? "average" } };
  }
  const bands = [...new Set(p.bands.flatMap((x) => bandId(x) ?? []))];
  if (bands.some((x, i) => x !== p.bands[i])) next = { ...next, bands };
  if (!bands.length || p.bands.some((x) => !bandId(x))) {
    const lost = p.bands.filter((x) => !bandId(x));
    const all = lost.map((x) => `“${x}”`).join(", "), one = lost.length === 1;
    notes.push(`${lost.length ? `This file uses ${one ? "a band" : "bands"} called ${all}, which ${one ? "isn't" : "aren't"} known here.` : "This file names no band."} ${bands.length ? `${one ? "It is" : "They are"} left out.` : `20 m is used${lost.length ? " instead" : ""}.`}`);
    next = { ...next, bands: bands.length ? bands : ["20m"] };
  }
  return { project: next, notes };
}
