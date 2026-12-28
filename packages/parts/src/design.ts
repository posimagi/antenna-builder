// Makes a starter for the bands someone picked: everything that belongs to the wavelength grows or shrinks with it.
//
// Tubes, spacings, coils, and capacitors change in proportion, so that a beam or a match keeps working. Wire keeps its gauge, and its length makes up
// for that. Supports get no lower on the higher bands, and on the lower ones no taller than what most people can put up, unless the antenna needs it.

import { type Block, compile, evaluate, isLoop, isPost, LIGHT, type Mount, type Project, SPECS, toInput, type UnitSystem, updateBlock, usualCoax, wholeFeet } from "@app/core";
import { bandOf, BANDS, CABLES, designMHz, groundOf, middleOf } from "./catalog.ts";
import { dishFor, resonantLength, resonantLoop } from "./create.ts";
import { type Starter, STARTERS } from "./starters.ts";

/** The starters to choose from. Those for one part of the spectrum stand in for another one there. */
export const DESIGNS = STARTERS.filter((s) => !s.like);

const middle = (band: string) => middleOf(bandOf(band));
const byFrequency = (bands: readonly string[]) => BANDS.filter((b) => bands.includes(b.id)).map((b) => b.id);
const isCoax = (b: Block) => CABLES.find((c) => c.id === b.cable)?.coax ?? true;
const isGauge = (v: unknown) => /awg|#/i.test(String(v));

/** Taller than this only if the antenna wouldn't fit otherwise. In meters. */
const TALL = 15;
/** No tube gets thicker than this, except a tower, which can double. In meters. */
const WIDE = 0.2;

/** The way a person would write it down. */
const neat = (v: number) => { const step = v > 2 ? 0.01 : v > 0.2 ? 0.001 : v > 0.05 ? 1e-4 : 10 ** (Math.floor(Math.log10(v)) - 2); return toInput(Math.round(v / step) * step, "length"); };

/** A band in a name, without the space: "20m dipole" is how hams write it. */
const said = (band: string) => bandOf(band).label.replace(" ", "");

export function design(starter: Starter, picked: readonly string[]): Project {
  const bands = byFrequency(picked), f = middle(bands[0]);
  const near = (s: Starter) => Math.abs(Math.log(designOf(s.project) / f)), from = [starter, ...STARTERS.filter((s) => s.like === starter.id)].reduce((a, b) => (near(b) < near(a) ? b : a)).project;
  const named = from.name.replace(/^\d+c?m( and \d+m)? /, "");
  const name = named === from.name ? named : starter.id !== "fan" ? `${said(bands[0])} ${named}` : bands.length > 3 ? "Fan dipole" : `${list(bands.map(said))} ${named}`;
  const grow = loopSize(from, f);
  return coax({ ...raise(from, starter.id === "fan" ? fan(from, bands) : resize(from, designOf(from), f, grow), (designOf(from) / f) * grow), name, bands });
}
/** How much larger a loop has to be than in proportion, because its wire is thicker for the wavelength, or because it isn't as near the ground. */
function loopSize(p: Project, to: number): number {
  const loop = p.blocks.find(isLoop), from = designOf(p);
  if (!loop || from === to) return 1;
  const thick = evaluate(String(loop.diameter), "length"), share = (f: number) => resonantLoop(1, Math.min(thick, LIGHT / f < 1 ? LIGHT / f / 150 : Infinity) * (f / LIGHT));
  const now = compile(p, { ground: groundOf(p), designMHz: from }).values[`${loop.id}.length`] * (from / LIGHT);
  return share(to) / (to > from ? now : share(from));
}
/** Above shortwave, the coax of a starter would lose too much. The highest band decides. */
function coax(p: Project): Project {
  if (usualCoax(p).hf) return p;
  const { places } = compile(p, { ground: groundOf(p), designMHz: designMHz(p) });
  return { ...p, blocks: p.blocks.map((b) => {
    if (b.type !== "feedline" || !isCoax(b)) return b;
    const { cable, length } = usualCoax(p, places[b.id]?.[2] ?? 0);
    return { ...b, cable, length: toInput(Math.min(length, evaluate(String(b.length), "length")), "length") };
  }) };
}
/** Starters are cut for their lowest band. */
const designOf = (p: Project) => middle(byFrequency(p.bands)[0]);
const list = (x: string[]) => (x.length < 3 ? x.join(" and ") : `${x.slice(0, -1).join(", ")}, and ${x.at(-1)}`);

const FIXED = new Set(["height"]); // `raise` takes care of it
function resize(p: Project, from: number, to: number, grow: number): Project {
  const tower = p.blocks.find((b) => b.type === "mast" && b.metal === true), wide = tower ? (evaluate(String(tower.diameter), "length") * from) / to : Infinity;
  return { ...p, blocks: p.blocks.map((b) => resizeBlock(b, from, to, wide / 10, grow)) };
}
/** `most` is how thick wire can be on the highest bands, and `grow` how much farther apart supports stand. */
function resizeBlock(b: Block, from: number, to: number, most = Infinity, grow = 1): Block {
  const k = from / to;
  if (k === 1 || (b.type === "feedline" && isCoax(b))) return b; // coax is as long as the way to the shack
  if (b.type === "tuner") return b;
  const out: Block = { ...b }, length = (v: unknown) => evaluate(String(v), "length");
  if (b.type === "dish") return { ...b, ...dishFor(LIGHT / to) };
  if (b.type === "horn") return { ...b, ...Object.fromEntries(["diameter", "width", "height", "flare"].flatMap((key) => (b[key] ? [[key, toInput(+(length(b[key]) * k).toPrecision(3), "length")]] : []))) };
  const gauge = isGauge(b.diameter), old = b.diameter === undefined ? 0 : length(b.diameter), thick = !gauge ? Math.min(old * k, Math.max(old * 2, WIDE)) : Math.min(old, LIGHT / to < 1 ? Math.min(LIGHT / to / 150, most) : Infinity);
  // What is thicker for its wavelength is resonant when it is a little shorter.
  const cut = old && Math.abs(thick / old / k - 1) > 1e-6 && (b.type === "element" || b.type === "wire" || b.type === "radials") ? resonantLength(LIGHT / to, thick) / LIGHT * to / (resonantLength(LIGHT / from, old) / LIGHT * from) : 1;
  for (const s of SPECS[b.type].props) {
    const v = b[s.key];
    if (v === undefined || v === "" || FIXED.has(s.key)) continue;
    if (s.key === "diameter" || s.key === "foldDiameter") out[s.key] = gauge && thick === old ? v : neat(s.key === "diameter" ? thick : length(v) * k);
    else if (s.key === "depth") out[s.key] = LIGHT / to < 2 ? neat(Math.min(length(v), LIGHT / to / 40)) : v; // no deeper than a radial is long
    else if (s.key === "foldSpacing") out[s.key] = neat(Math.max(length(v) * k, thick * 4));
    else if (s.kind === "length") out[s.key] = neat(length(v) * k * (s.key === "length" ? cut : 1));
    else if ((s.kind === "inductance" || s.kind === "capacitance")) out[s.key] = toInput(+(evaluate(String(v), s.kind) * k).toPrecision(3), s.kind);
  }
  const at = (m: Mount): Mount => ({
    ...m,
    ...(m.at && /^[\d.]+ ?(m|cm|mm)$/.test(m.at) && length(m.at) ? { at: neat(length(m.at) * k) } : {}),
    ...(m.offset ? { offset: m.offset.map((v, i) => (i < 2 && length(v) ? toInput(length(v) * k * grow, "length") : v)) as Mount["offset"] } : {}),
  });
  for (const key of ["mount", "from", "to"] as const) if (out[key]) out[key] = at(out[key]);
  if (out.via) out.via = out.via.map(at);
  return out;
}

/**
 * Changes a choice. Where that brings a size with it that nobody has set, such as the tube of a metal boom or the distance between the conductors of
 * a folded dipole, it gets one that suits the band. The usual sizes are for HF.
 */
export function choose(p: Project, id: string, key: string, value: unknown, units: UnitSystem = "metric"): Project {
  const q = updateBlock(p, id, { [key]: value }), b = q.blocks.find((x) => x.id === id)!, f = designMHz(p), brings = b.type === "boom" && key === "metal" ? "diameter" : b.type === "element" && key === "folded" ? "foldSpacing" : null;
  if (value !== true || !brings || b[brings] !== undefined) return q;
  const like = design(DESIGNS.find((s) => s.id === (key === "metal" ? "gamma-yagi" : "folded"))!, [p.bands[0]]).blocks.find((x) => x.type === b.type)!, usual = SPECS[b.type].props.find((s) => s.key === brings)!.default as string;
  const c = compile(q, { ground: groundOf(q), designMHz: f }), size = LIGHT / f < 5 ? String(like[brings]) : usual, thick = 4 * (key === "folded" ? c.values[`${id}.diameter`] ?? 0 : 0);
  const least = evaluate(size, "length") < thick ? neat(thick) : size;
  return least === usual ? q : updateBlock(q, id, { [brings]: units === "feet" ? toInput(evaluate(least, "length"), "length", "feet") : least });
}

/** One dipole for each band, each turned a little from the last. */
function fan(p: Project, bands: string[]): Project {
  const [long, short] = p.blocks.filter((b) => b.type === "element"), turn = Math.min(25, 180 / bands.length), { mount } = long;
  const all = bands.map((band, i): Block => ({
    ...(i ? resizeBlock(short, middle("20m"), middle(band)) : resizeBlock(long, middle("40m"), middle(band))),
    id: i === 0 ? long.id : i === 1 ? short.id : `${short.id}${i}`, name: `${said(band)} dipole`, mount: { ...mount!, ...(i ? { turn: `${+(turn * i).toFixed(1)} deg` } : {}) },
  }));
  const wires = p.wires.filter((w) => !w.some((t) => t.startsWith(`${long.id}.`) || t.startsWith(`${short.id}.`)));
  const lines = p.wires.filter((w) => w.some((t) => t.startsWith(`${long.id}.`)));
  return { ...p, blocks: p.blocks.flatMap((b) => (b === long ? all : b === short ? [] : [b])), wires: [...all.flatMap((b) => lines.map((w) => w.map((t) => t.replace(`${long.id}.`, `${b.id}.`)) as typeof w)), ...wires] };
}

/** Sets the heights of the supports, and lets sloping wires slope less where they would come too close to the ground. */
function raise(old: Project, p: Project, k: number): Project {
  if (k === 1) return p;
  const held = p.blocks.filter((b) => isPost(b.type) && b.mount?.on === "ground"), high = (b: Block) => evaluate(String(old.blocks.find((x) => x.id === b.id)!.height), "length");
  const upright = p.blocks.find((b) => b.type === "element" && b.orientation === "upright" && b.mount?.on === "ground"), up = upright?.mount?.offset?.[2];
  // Where a vertical or a tower stands on the ground, everything above it belongs to the antenna.
  const grounded = (upright && !up) || held.some((b) => b.metal === true), tops = up ? [evaluate(up, "length")] : held.map(high), top = Math.max(...tops), low = Math.min(...tops);
  const now = k < 1 ? top : Math.max(Math.min(top * k, Math.max(top, TALL)), (top - low) * k + low);
  const tenth = (h: number) => Math.round(h * 10) / 10, rough = (h: number) => toInput(grounded ? +h.toPrecision(3) : tenth(h), "length");
  /** The highest support gets a round height. What the others are below it belongs to the antenna, and on the highest bands that is less than what a height is rounded to. */
  const to = (h: number) => { const below = (top - h) * k; return grounded ? rough(h * k) : below > 2 || below < 1e-9 ? rough(now - below) : below > 0.2 ? toInput(tenth(now) - below, "length") : `${rough(now)} - ${neat(below)}`; };
  const q: Project = { ...p, blocks: p.blocks.map((b) => (held.includes(b) ? { ...b, height: to(high(b)) } : b.type === "feedline" && isCoax(b) && !grounded && now > top ? { ...b, length: rough(evaluate(String(b.length), "length") + now - top) } // it still has to reach
    : b === upright && up ? { ...b, mount: { ...b.mount!, offset: [b.mount!.offset![0], b.mount!.offset![1], rough(now)] } } : b)) };
  const lowest = (x: Project) => { const c = compile(x, { ground: groundOf(x), designMHz: designMHz(x) }); return (id: string) => c.strands.filter((s) => s.block === id).reduce((m, s) => s.pieces.reduce((n, y) => Math.min(n, y.a[2], y.b[2]), m), Infinity); };
  const before = lowest(old), after = lowest(q), c = compile(q, { ground: groundOf(q), designMHz: designMHz(q) });
  return { ...q, blocks: q.blocks.map((b) => {
    if (!b.droop || (b.type !== "element" && b.type !== "radials")) return b;
    const least = Math.min(3, before(old.blocks.some((x) => x.id === b.id) ? b.id : old.blocks.find((x) => x.type === b.type)!.id));
    if (after(b.id) >= least - 0.05) return b;
    const arm = c.values[`${b.id}.length`] / (b.type === "element" ? 2 : 1), hub = c.places[b.id][2];
    return { ...b, droop: `${Math.max(0, Math.floor((Math.asin(Math.min(1, Math.max(0, hub - least) / arm)) * 180) / Math.PI))} deg` };
  }) };
}

/**
 * The same antenna with its sizes written in feet and inches. Coax and masts get whole feet, but not a mast that a wire is
 * cut for, or one that radiates itself.
 */
export function inFeet(p: Project): Project {
  const metric = /^-?[\d.]+ ?(m|cm|mm)( - [\d.]+ ?(m|cm|mm))?$/, wires = p.blocks.some((b) => b.type === "wire");
  const plain = <T,>(v: T): T | string => (typeof v === "string" && metric.test(v) ? v.split(" - ").map((x) => toInput(evaluate(x, "length"), "length", "feet")).join(" - ") : v);
  const whole = (v: unknown) => wholeFeet(evaluate(String(v), "length"), 40);
  const at = (m: Mount): Mount => ({ ...m, ...(m.at ? { at: plain(m.at) } : {}), ...(m.offset ? { offset: m.offset.map(plain) as Mount["offset"] } : {}) });
  return { ...p, blocks: p.blocks.map((b) => {
    const out: Block = { ...b };
    for (const s of SPECS[b.type].props) if (s.kind === "length" && b[s.key] !== undefined) out[s.key] = plain(b[s.key]);
    if (b.type === "feedline" && isCoax(b)) out.length = whole(b.length);
    if (b.type === "mast" && !wires && b.metal !== true && evaluate(String(b.height), "length") > 1) out.height = whole(b.height);
    for (const key of ["mount", "from", "to"] as const) if (out[key]) out[key] = at(out[key]);
    if (out.via) out.via = out.via.map(at);
    return out;
  }) };
}
