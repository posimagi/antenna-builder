// Adding a part the way a person would: it lands somewhere sensible, at a workable size, connected to the obvious thing.

import {
  addBlock, addLine, type Block, type BlockType, chokeFor, compile, conducts, connect, dist, evaluate, facing, fedEnd, FEET, FormulaError, frontOf, INCH, isBalanced, isLoop, isPost, isDriven, isMatched, isUpright, isWired, LIGHT, type Mount, type NewBlock, newCoax, newHeight, onlyRadials, plugOf, pointAt,
  type Project, propText, removeBlock, setByOf, shareOf, terminalsOf, toBearing, toInput, type UnitSystem, updateBlock, usualCoax, usualFocal, type Vec3,
} from "@app/core";
import { bandOf, CABLES, designMHz, groundOf, middleOf } from "./catalog.ts";

export type PartId = "mast" | "tree" | "building" | "anchor" | "boom" | "driven" | "parasitic" | "vertical" | "wire" | "radials" | "counterpoise" | "dish" | "horn"
  | "coil" | "linear" | "trap" | "resistor" | "gamma" | "hairpin" | "feedline" | "transformer" | "choke" | "remote-tuner" | "network" | "stub" | "radio" | "tuner";

export type PartGroup = "Supports" | "Antenna" | "On the antenna" | "Feedline" | "Shack";
/** `words` are other names for it, which only the search knows. */
export interface Part { id: PartId; type: BlockType; label: string; group: PartGroup; about: string; words?: string }

export const PARTS: Part[] = [
  { id: "mast", type: "mast", label: "Mast", group: "Supports", about: "Sets the height of what it carries. Wood, or metal as part of the antenna", words: "tower, pole, fiberglass pole, telescoping pole, telescopic mast, tripod, support" },
  { id: "boom", type: "boom", label: "Boom", group: "Supports", about: "Carries elements and sets their spacing", words: "beam, Yagi, cross boom, crossarm, spreader" },
  { id: "tree", type: "tree", label: "Tree", group: "Supports", about: "Holds things at the end of a branch", words: "branch, rope, support" },
  { id: "building", type: "building", label: "Building", group: "Supports", about: "Holds things at the edge of its roof", words: "house, roof, chimney, balcony, support" },
  { id: "anchor", type: "anchor", label: "Anchor point", group: "Supports", about: "A stake, or another fixed point", words: "fence, hook, tie point, support" },
  { id: "driven", type: "element", label: "Driven element", group: "Antenna", about: "Connected to the feedline", words: "dipole, doublet, inverted V, radiator, beam, Yagi, folded dipole" },
  { id: "parasitic", type: "element", label: "Parasitic element", group: "Antenna", about: "A reflector or director", words: "reflector, director, beam, Yagi" },
  { id: "vertical", type: "element", label: "Vertical", group: "Antenna", about: "Stands on the ground or a mast", words: "monopole, whip, ground plane, radiator" },
  { id: "wire", type: "wire", label: "Wire", group: "Antenna", about: "Runs between two supports, or slopes down from one", words: "long wire, random wire, end fed, EFHW, sloper, inverted L, delta loop, quad, Beverage, top hat, capacity hat, capacitance hat" },
  { id: "radials", type: "radials", label: "Radials", group: "Antenna", about: "Buried, on the ground, or raised", words: "ground plane, elevated radials, raised radials, ground system" },
  { id: "counterpoise", type: "counterpoise", label: "Counterpoise", group: "Antenna", about: "A short return wire", words: "tail" },
  { id: "dish", type: "dish", label: "Dish", group: "Antenna", about: "A parabolic reflector, with a feedhorn at its focus", words: "parabolic" },
  { id: "horn", type: "horn", label: "Feedhorn", group: "Antenna", about: "An open waveguide or a horn, in front of a dish or by itself", words: "waveguide, cantenna, horn" },
  { id: "coil", type: "load", label: "Coil", group: "On the antenna", about: "Adds electrical length", words: "loading coil, inductor, inductance, series capacitor" },
  { id: "linear", type: "load", label: "Linear loading", group: "On the antenna", about: "Wire folded back along the conductor", words: "loading" },
  { id: "trap", type: "load", label: "Trap", group: "On the antenna", about: "Isolates the outer part of the wire on one band" },
  { id: "resistor", type: "load", label: "Resistor", group: "On the antenna", about: "A termination", words: "load, terminating resistor" },
  { id: "gamma", type: "gamma", label: "Gamma match", group: "On the antenna", about: "A rod beside an element that isn't cut. Also omega and T, and shunt feed for a tower", words: "T match, tee match, omega match, tower, matching" },
  { id: "hairpin", type: "stub", label: "Hairpin match", group: "On the antenna", about: "A loop of rod across the feedpoint, for a low impedance. Also a coil or a capacitor there", words: "beta match, inductor, matching" },
  { id: "feedline", type: "feedline", label: "Coax or ladder line", group: "Feedline", about: "With loss. The outside of the shield is optional", words: "cable, coaxial cable, feed line, transmission line, window line, open wire, twin lead, hardline, Heliax, 300 ohm, 450 ohm, 600 ohm" },
  { id: "transformer", type: "transformer", label: "Balun or unun", group: "Feedline", about: "A transformer with a ratio such as 1:1, 4:1, or 49:1", words: "matching transformer" },
  { id: "choke", type: "choke", label: "Choke", group: "Feedline", about: "Stops current on the outside of coax", words: "common mode choke, current balun, ugly balun, ferrites, line isolator" },
  { id: "remote-tuner", type: "tuner", label: "Remote tuner", group: "Feedline", about: "At the antenna, so that the coax runs at a low SWR", words: "ATU, antenna tuner, autotuner, automatic tuner, matching" },
  { id: "network", type: "network", label: "L network", group: "Feedline", about: "A fixed coil and capacitor that match one frequency", words: "L match, matching" },
  { id: "stub", type: "stub", label: "Cable stub", group: "Feedline", about: "A piece of cable across the line, shorted or open", words: "shorted stub, open stub, quarter wave, matching" },
  { id: "radio", type: "radio", label: "Radio", group: "Shack", about: "The transmitter", words: "transceiver, rig, receiver" },
  { id: "tuner", type: "tuner", label: "Tuner", group: "Shack", about: "Between the radio and the feedline", words: "ATU, antenna tuner, autotuner, automatic tuner, transmatch, matchbox" },
];
export const partOf = (id: PartId) => PARTS.find((p) => p.id === id)!;
/** What someone looks for, without the difference between "twin lead", "twin-lead", and "twinlead". */
const plain = (text: string) => ` ${text.toLowerCase().replace(/[-\s]+/g, " ").trim()}`, joined = (text: string) => plain(text).replaceAll(" ", "");
/** Parts for a search, the best ones first: those with that name, those that hams also call so, and those whose description has the word. */
export function findParts(search: string): Part[] {
  const q = plain(search), one = joined(search);
  const rank = (p: Part) => {
    const names = [p.id, ...(p.words ?? "").split(", "), ...(p.id === "feedline" ? CABLES.map((c) => c.id) : [])];
    return plain(p.label).startsWith(q) ? 0 : plain(p.label).includes(q) ? 1 : p.label.toLowerCase().includes(q.trim()) ? 2 : names.some((n) => `${plain(n)} `.includes(`${q} `)) ? 3 : names.some((n) => plain(n).includes(q) || joined(n).startsWith(one)) ? 4 : plain(p.about).includes(q) ? 5 : 9;
  };
  return PARTS.map((p) => ({ p, at: rank(p) })).filter((x) => x.at < 9).sort((a, b) => a.at - b.at).map((x) => x.p);
}

export interface AddOptions {
  /** Dropped on this rail, at this place. */
  target?: { on: string; at: string };
  /** Dropped on the ground between these two, or beside one of them. */
  between?: Between;
  units?: UnitSystem;
}
/** What stands on the ground to the left and to the right of a place in the drawing. */
export interface Between { left?: string; right?: string }

const supports = (p: Project) => p.blocks.filter((b) => isPost(b.type));
/** The things that a wire is tied to. */
const tiedTo = (b: Block) => (b.type === "wire" ? [b.from, ...(b.via ?? []), b.to].flatMap((m) => m?.on ?? []) : []);
/** The top of a support that carries nothing yet, or else a place on one that only has wires tied to it, below them. */
function onSupport(p: Project, upright = false): Mount[] {
  const free = supports(p).filter((b) => !p.blocks.some((x) => x.mount?.on === b.id)), tied = new Set(p.blocks.flatMap(tiedTo)), bare = free.find((b) => !tied.has(b.id));
  return bare ? [{ on: bare.id, at: "top" }] : free[0] && !upright ? [{ on: free[0].id, at: "75%" }] : [];
}
/**
 * Places on the ground: in the middle if nothing stands there, and then beyond everything that does, to the right in the drawing. Something dropped
 * farther left goes there. Verticals are far enough apart for their radials.
 */
function onGround(p: Project, c: ReturnType<typeof compile>, lam: number, { units, between }: AddOptions): Mount[] {
  const [n, w] = facing(p, c), ahead = (q: readonly number[]) => q[0] * n + q[1] * w, there = p.blocks.filter((b) => (isPost(b.type) || (b.type === "element" && isUpright(b))) && c.places[b.id]).map((b) => ahead(c.places[b.id]));
  const place = (north: number, west: number): Mount => ({ on: "ground", offset: [size(north, units), size(west, units), size(0, units)] }), at = (along: number, across = 0) => place(n * along - w * across, w * along + n * across);
  const far = Math.max(...there), near = Math.min(...there), [l, r] = [between?.left, between?.right].map((id) => (id === undefined ? undefined : c.places[id]));
  const dropped = l && r ? [place((l[0] + r[0]) / 2, (l[1] + r[1]) / 2)] : r ? [at(ahead(r) - lam / 2)] : [];
  return there.length ? [...dropped, at(far + lam / 2), at(near - lam / 2), at(far, lam / 2), at(far, -lam / 2)] : [{ on: "ground" }, at(lam / 2)];
}
/** Where a wire from this place can run: down to a safe height, and to any side. A dipole on the same mast runs toward 90° and 270°. Without a place yet, it gets one on a new mast. */
function sloping(p: Project, c: ReturnType<typeof compile>, from: Mount | undefined, length: number): Partial<NewBlock>[] {
  const r = from && c.rails[from.on], start = r && pointAt(r, r.named[from.at ?? ""] ?? parseAt(from.at, r.length)), high = start?.[2] ?? evaluate(newHeight(), "length");
  const most = groundOf(p).kind === "free" ? 30 : (Math.asin(Math.max(0, Math.min(0.5, (high - Math.min(2, high / 2)) / length))) * 180) / Math.PI, slope = `${most < 5 ? Math.floor(most * 10) / 10 : Math.floor(most + 1e-6)} deg`;
  return [0, 180, 45, 225, 135, 315, 90, 270].map((h) => ({ setBy: "length+slope", slope, ...(h ? { heading: `${h} deg` } : {}) }));
}
/** Whether there is nothing wrong with a part, or not this. */
const fits = (p: Project, id: string, code?: string) => !compile(p, { ground: groundOf(p), designMHz: designMHz(p) }).issues.some((i) => i.level === "error" && i.block === id && (!code || i.code === code));

/** Adds a part at the first of these places where it doesn't run into anything, or where it runs into the least. */
function addClear(p: Project, choices: NewBlock[]): { project: Project; id: string } {
  const hits = (q: Project) => compile(q, { ground: groundOf(q), designMHz: designMHz(q) }).issues.filter((i) => ["touching", "overlap", "two-hubs"].includes(i.code)).length;
  let best = addBlock(p, choices[0]);
  if (choices.length < 2) return best;
  const before = hits(p);
  for (let k = 0, least = Infinity; k < choices.length && least > before; k++) { const r = addBlock(p, choices[k]), n = hits(r.project); if (n < least) { best = r; least = n; } }
  return best;
}

/**
 * Where a new element goes on a boom: into the biggest gap. The first one goes near the middle if it is driven, and to the back as a reflector if it
 * isn't. The driven element then still gets its place near the middle.
 */
function freeSpot(p: Project, boom: Block, length: number, along: Record<string, number>, driven = false): number {
  const at = p.blocks.filter((b) => b.mount?.on === boom.id).map((b) => along[b.id] ?? 0).sort((a, b) => a - b), usual = length * 0.45;
  if (driven && at.every((x) => Math.abs(x - usual) > length / 5)) return usual;
  if (!at.length) return 0;
  const gaps: [number, number][] = at.slice(1).map((x, i) => [x - at[i], (x + at[i]) / 2]);
  gaps.push([(at[0] - 0) * 1.9, 0], [(length - at[at.length - 1]) * 1.9, length]); // the ends count for more: a gap there is wasted boom
  return gaps.reduce((best, g) => (g[0] > best[0] ? g : best))[1];
}

/**
 * A size the way a person would write it down: to 5 cm, 5 mm, or 1 mm, or to 1", 1/4", or 0.05", and to three digits if it is smaller than that.
 * `whole` is what it is a part of, such as the length of the boom for a place on it.
 */
function size(m: number, units?: UnitSystem, whole = m): string {
  const one = units === "feet" ? INCH : 1, n = Math.abs(whole) / one, fine = n > 0 ? 10 ** (Math.floor(Math.log10(n)) - 2) : 1;
  const step = units === "feet" ? (n > 80 ? 1 : n > 8 ? 0.25 : n > 2 ? 0.05 : fine) : n > 2 ? 0.05 : n > 0.2 ? 0.005 : n > 0.05 ? 0.001 : fine;
  return toInput(Math.round(m / one / step) * step * one, "length", units);
}
/** Sizes that are usual in inches, for the ones in millimeters. */
const IN_INCHES: Record<string, string> = { "50 mm": '2"', "25 mm": '1"', "10 mm": '3/8"', "6 mm": '1/4"', "3 mm": '1/8"' };

/**
 * The length at which a dipole is resonant in free space. Half a wave has about 42.5 ohms of reactance, and how much shorter it must be to lose
 * that depends on its thickness: 48.7% of a wavelength for a 20 m wire dipole, and 48% for one of 25 mm tubing.
 */
export const resonantLength = (lam: number, diameter: number) => lam * (0.5 - 42.5 / (Math.PI * 120 * (Math.log(lam / diameter) - 1)));
/**
 * The same for a loop half a wavelength or more above the ground. It gets longer with thicker wire: from 1.06 wavelengths on 20 m to 1.13 on 70 cm.
 * Fitted to delta loops in NEC-5 on ten bands, within 0.6%. Conductors above 1/200 of a wavelength are never quite
 * resonant, and have their lowest SWR at 1.15.
 */
export const resonantLoop = (lam: number, diameter: number) => lam * Math.min(1.15, 1 + 0.832 / (2 * Math.log((2 * lam) / diameter) - 7.06));

/** The band of a project that a conductor is cut for, going by its length. None if that fits no band, or more than one. */
function cutFor(p: Project, b: Block, length: number): string | undefined {
  if (!(length > 0) || p.blocks.some((x) => x.type === "load" && x.mount?.on === b.id)) return undefined; // with coils or traps, the length says little
  const split = b.fed === true && !fedEnd(b, p) && !isMatched(b, p); // at an end, or through a gamma match, it may be a quarter or a half wave
  const shares = isLoop(b) ? [1.02] : split || (b.type === "element" && !isUpright(b)) ? [0.48] : b.type === "element" && !isMatched(b, p) ? [0.24] : [0.24, 0.48];
  const fits = shares.flatMap((k) => p.bands.map((id) => ({ id, off: Math.abs(Math.log((length * middleOf(bandOf(id))) / LIGHT / k)) })).filter((x) => x.off < 0.2).sort((x, y) => x.off - y.off).slice(0, 1));
  return fits.length === 1 ? fits[0].id : undefined;
}
/**
 * The band to trim or match a part for: the selected one, unless the antenna has conductors for several bands, like a fan dipole. Then it is the one
 * that this part's conductor is cut for. For any other, a search would ruin it.
 */
export function bandFor(p: Project, id: string, values: Record<string, number>, selected: string): string {
  const part = p.blocks.find((b) => b.id === id), b = part?.type === "gamma" || part?.type === "load" ? p.blocks.find((x) => x.id === part.mount?.on) : part;
  // Without a length, it isn't in the model: not mounted, for example.
  const fed = p.blocks.filter((x) => values[`${x.id}.length`] > 0 && ((x.type === "element" && isDriven(x, p)) || (x.type === "wire" && p.wires.some((w) => w.some((t) => t.startsWith(`${x.id}.`))))));
  const own = (x: Block) => cutFor(p, x, values[`${x.id}.length`]), mine = b && fed.includes(b) ? own(b) : undefined;
  return mine && fed.some((x) => own(x) !== mine) ? mine : selected;
}

/** A dish as wide as people use it on a band, with a surface that is good enough there. */
export function dishFor(lam: number, units?: UnitSystem): { diameter: string; error: string } {
  const wide = lam > 0.5 ? 6 : lam > 0.2 ? 3 : lam > 0.1 ? 1.8 : lam > 0.055 ? 1.2 : lam > 0.04 ? 0.9 : lam > 0.007 ? 0.6 : 0.3;
  return { diameter: units === "feet" ? `${+(wide / FEET).toFixed(0)} ft` : wide < 1 ? `${wide * 100} cm` : `${wide} m`, error: toInput(Math.min(0.002, +(lam / 60).toPrecision(1)), "length", units) };
}
/** A dish without a feedhorn. */
const bareDish = (p: Project) => p.blocks.find((b) => b.type === "dish" && !p.blocks.some((x) => x.type === "horn" && x.mount?.on === b.id));
/** The opening of a round horn that suits a dish with this f/D, in wavelengths. Fitted to the sizes that give the most gain. An open pipe is good enough for deep dishes. */
const hornFor = (focal: number) => { const diameter = 0.45 + 1.48 * focal; return focal < 0.43 ? { diameter: 0.76, flare: 0 } : { diameter, flare: (diameter - 0.75) * 1.2 }; };

export function addPart(p: Project, part: PartId, o: AddOptions = {}): { project: Project; id: string } {
  const lam = LIGHT / designMHz(p);
  /** A share of a wavelength. */
  const L = (k: number) => size(lam * k, o.units), feet = o.units === "feet";
  /** A usual thickness, or a thinner one where that would be thick for the wavelength. */
  const thick = (usual: string) => (lam < 1 ? L(1 / 150) : (feet && IN_INCHES[usual]) || usual);
  const c = compile(p, { ground: groundOf(p), designMHz: designMHz(p) });
  const target: Mount | undefined = o.target && { on: o.target.on, at: o.target.at };
  const targetBlock = p.blocks.find((b) => b.id === o.target?.on);
  const put = (b: NewBlock) => addBlock(p, b);
  const wired = (r: { project: Project; id: string }) => ({ project: autoConnect(r.project, r.id), id: r.id });
  const small = lam < 6; // VHF and up: thinner tubes, shorter everything
  /** How far along its support a place is. */
  const alongOf = (m: Mount) => { const r = c.rails[m.on]; return r ? r.named[m.at ?? ""] ?? parseAt(m.at, r.length) : 0; };
  /** The place where something was dropped, and the closest ones beside it on the same support, in case that one is taken. */
  const beside = (m: Mount): Mount[] => {
    const whole = c.rails[m.on]?.length ?? 0, x = alongOf(m);
    return [m, ...[0.05, 0.1, 0.025].flatMap((k) => [x - lam * k, x + lam * k]).filter((y) => y > 0 && y < whole).map((y) => ({ ...m, at: size(y, o.units, whole) }))];
  };

  switch (part) {
    case "mast": case "tree": case "building": case "anchor": {
      return put({ type: part, height: part === "mast" || part === "tree" ? newHeight(o.units) : feet ? "20 ft" : "6 m", mount: onGround(p, c, lam, o)[0] });
    }
    case "boom": {
      const free = supports(p).find((b) => !p.blocks.some((x) => x.mount?.on === b.id));
      const mount = target && targetBlock?.type !== "boom" ? target : free && { on: free.id, at: "top" };
      return put({ type: "boom", length: L(0.25), heading: "0 deg", ...(mount ? { mount } : {}) });
    }
    case "driven": case "parasitic": {
      const boom = targetBlock ? (targetBlock.type === "boom" ? targetBlock : undefined) : p.blocks.find((b) => b.type === "boom" && c.rails[b.id]);
      let mount = target;
      if (!mount && boom) {
        const length = c.values[`${boom.id}.length`], spot = freeSpot(p, boom, length, c.along, part === "driven");
        mount = { on: boom.id, at: spot >= length ? "end" : spot <= 0 ? "start" : size(spot, o.units, length) };
      }
      const driven = p.blocks.find((b) => b.type === "element" && b.fed === true && b.mount?.on === mount?.on);
      const lead = driven && c.values[`${driven.id}.length`];
      const diameter = thick(boom ? (small ? "6 mm" : "25 mm") : "#14");
      // Without a driven element, a parasitic one goes by its place on the boom, and by the band.
      const front = boom ? frontOf(p, boom.id, c.along, c.rails) : 1, from = driven ? (c.along[driven.id] ?? 0) : (c.values[`${boom?.id}.length`] ?? 0) * 0.45;
      const share = (m?: Mount) => (part === "driven" || !(driven ? lead : boom) || !m ? 1 : (alongOf(m) - from) * front < 0 ? 1.05 : 0.94), own = resonantLength(lam, evaluate(diameter, "length"));
      const length = (m?: Mount) => size((part === "parasitic" && lead ? lead : own) * share(m), o.units);
      const it: NewBlock = {
        type: "element", length: length(), fed: part === "driven", orientation: "across", diameter,
        material: boom ? "aluminum" : "copper", ...(part === "driven" ? { id: p.blocks.some((b) => b.id === "driven") ? undefined : "driven" } : {}),
      };
      // On a metal boom, it is held like the others, and crosses it like them: those that aren't fed in the middle are all bonded, or none is.
      const others = p.blocks.filter((b) => b.type === "element" && b.fed !== true && b.mount?.on === boom?.id), bonded = part === "parasitic" && boom?.metal === true && others.length > 0 && others.every((b) => b.mount!.bonded === true);
      if (boom?.metal === true && others.length) for (const k of ["crosses", "gap"]) if (others[0][k] !== undefined && others.every((b) => b[k] === others[0][k])) it[k] = others[0][k];
      return wired(mount ? addClear(p, (target ? beside(mount) : [mount]).map((m) => ({ ...it, length: length(m), mount: bonded ? { ...m, bonded: true } : m }))) : addClear(p, [...onSupport(p).map((m) => ({ ...it, mount: m })), it]));
    }
    case "vertical": {
      // Radials that are there already are meant for it.
      const ring = p.blocks.find((b) => b.type === "radials" && !isWired(p, `${b.id}.hub`) && !b.mount?.bonded && (b.mount?.on === "ground" || supports(p).some((s) => s.id === b.mount?.on)));
      const places = target && targetBlock?.type !== "wire" ? beside(target) : [...(ring?.mount ? [ring.mount] : []), ...onSupport(p, true), ...onGround(p, c, lam, o)];
      const r = addClear(p, places.map((mount) => ({
        type: "element", ...(targetBlock?.type === "boom" ? { length: L(0.47), feed: "center" } : { length: L(0.24), feed: "base" }), fed: true, orientation: "upright", diameter: thick(small ? "3 mm" : "25 mm"), material: "aluminum", mount,
      })));
      return wired(ring && r.project.blocks.find((b) => b.id === r.id)!.mount === ring.mount ? { ...r, project: updateBlock(r.project, ring.id, { mount: { on: r.id, at: "base" } }) } : r);
    }
    case "wire": {
      const posts = supports(p).filter((s) => c.rails[s.id]), apart = (x: string, y: string) => x !== y && !p.blocks.some((q) => [x, y].every((s) => tiedTo(q).includes(s))); // no wire between them yet
      const a = posts.find((x) => posts.some((y) => apart(x.id, y.id))) ?? posts[0], from = target ?? (a && { on: a.id, at: "top" });
      const place = (m: Mount) => { const r = c.rails[m.on]; return r && pointAt(r, alongOf(m)); }, start = from && place(from);
      const other = posts.find((s) => { const end = place({ on: s.id, at: "top" }); return from && apart(from.on, s.id) && !(start && end && dist(start, end) < lam / 20); }); // a mast that holds the boom where the wire starts is no other end
      const it: NewBlock = { type: "wire", ...(from ? { from } : {}), length: L(0.475), diameter: thick("#14") }, down = (m = from) => sloping(p, c, m, lam * 0.475).map((s) => ({ ...it, ...(m ? { from: m } : {}), ...s }));
      return wired(addClear(p, [...(other ? [{ ...it, to: { on: other.id, at: "top" }, setBy: "supports" }] : []), ...down(), ...(target ? beside(target).slice(1).flatMap((m) => down(m)) : from ? down({ on: from.on, at: "75%" }) : [])]));
    }
    case "radials": {
      const uprights = p.blocks.filter((b) => b.type === "element" && isUpright(b)), ring = (b?: Block) => p.blocks.find((r) => r.type === "radials" && r.mount?.on === b?.id);
      const base = targetBlock?.type === "element" ? targetBlock : uprights.find((b) => !ring(b)) ?? uprights[0], first = ring(base); // a second set is usual for a second band
      const high = base ? (c.places[base.id]?.[2] ?? 0) > Math.min(0.05, lam / 20) : false;
      const it: NewBlock = {
        type: "radials", count: high ? "4" : "16", length: L(0.24), placement: first ? propText(first, "placement") : high ? "raised" : "buried", ...(first?.droop ? { droop: first.droop } : {}), diameter: thick("#14"),
        ...(!high && !(first && propText(first, "placement") !== "buried") && (feet || lam < 2) ? { depth: lam < 2 ? L(1 / 40) : IN_INCHES["50 mm"] } : {}), // no deeper than one is long
      };
      return wired(addClear(p, (base ? [{ on: base.id, at: "base" }] : [{ on: "ground" }, ...onGround(p, c, lam, o)]).map((mount) => ({ ...it, mount }))));
    }
    case "counterpoise": {
      const wires = p.blocks.filter((b) => b.type === "wire" && c.rails[b.id]), waits = (b: Block, end: string) => p.wires.some((l) => l.includes(`${b.id}.${end}`) && l.some((t) => t.endsWith(".antenna.pin") && !isWired(p, t.replace(/pin$/, "shield"))));
      const far = wires.find((b) => waits(b, "far")), w = far ?? wires.find((b) => waits(b, "near")) ?? wires[0]; // the end that has no return path yet
      const mount = target ?? (w && { on: w.id, at: far ? "far" : "near" });
      const rail = mount && c.rails[mount.on], high = rail ? pointAt(rail, rail.named[mount.at ?? ""] ?? parseAt(mount.at, rail.length))[2] : Infinity, droop = groundOf(p).kind === "free" || lam * 0.025 < high * 0.8 ? "30 deg" : "0 deg";
      return wired(addClear(p, [180, 90, 270, 0, 135, 225, 45, 315].map((h) => ({ type: "counterpoise", length: L(0.05), heading: `${h} deg`, droop, diameter: thick("#14"), ...(mount ? { mount } : {}) }))));
    }
    case "dish": {
      const mount = target ?? onSupport(p)[0];
      const r = put({ type: "dish", ...dishFor(lam, o.units), ...(mount ? { mount } : {}) }), loose = p.blocks.find((b) => b.type === "horn" && !b.mount?.on);
      return loose ? { ...r, project: updateBlock(r.project, loose.id, { mount: { on: r.id, at: "focus" } }) } : r;
    }
    case "horn": {
      const on = targetBlock ?? bareDish(p);
      const mount = on?.type === "dish" ? { on: on.id, at: "focus" } : target ?? onSupport(p)[0], { diameter, flare } = hornFor(on?.type === "dish" ? c.values[`${on.id}.focal`] ?? Number(usualFocal(on)) : 0.4);
      return wired(put({ type: "horn", diameter: toInput(+(lam * diameter).toPrecision(3), "length", o.units), ...(flare ? { flare: toInput(+(lam * flare).toPrecision(2), "length", o.units) } : {}), ...(mount ? { mount } : {}) }));
    }
    case "coil": case "linear": case "trap": case "resistor": {
      const hosts = p.blocks.filter((b) => (b.type === "wire" || b.type === "element") && c.rails[b.id]), host = targetBlock ?? hosts.find((b) => isDriven(b, p)) ?? hosts[0];
      const length = host ? c.rails[host.id]?.length ?? 0 : 0, there = p.blocks.filter((b) => b.mount?.on === host?.id).map((b) => (c.along[b.id] ?? 0) / (length || 1));
      const free = [0.25, 0.75].find((k) => there.every((x) => Math.abs(x - k) > 0.02)) ?? largestGap([0.5, ...there], 1); // one on each side, and then between
      const mount = target ?? (host && { on: host.id, at: `${+(free * 100).toFixed(1)}%` });
      const f = designMHz(p), l = +(2.5e-7 * lam).toPrecision(2); // 10 µH on 40 m
      const r = put({
        type: "load", kind: part, ...(mount ? { mount } : {}),
        ...(part === "linear" ? { length: L(0.03), spacing: L(small ? 0.01 : 0.002), diameter: thick("#12") } : {}),
        ...(part === "coil" ? { inductance: toInput(l, "inductance") } : {}),
        ...(part === "trap" ? { inductance: toInput(l, "inductance"), capacitance: toInput(1 / ((2 * Math.PI * f * 1e6) ** 2 * l), "capacitance") } : {}),
      });
      if (part !== "linear" || !host) return r;
      // As long as there is room for, and on a side where nothing is in the way. If it doesn't fit at all, such as right beside the feedpoint, it goes to the closest place where it does.
      const sides = [{}, ...(isUpright(host) ? [90, 180, 270].map((h) => ({ heading: `${h} deg` })) : ["below", "front", "behind"].map((side) => ({ side })))];
      const place = length ? (compile(r.project, { ground: groundOf(p), designMHz: f }).along[r.id] ?? 0) / length : 0, near = [0.06, 0.1, 0.15, 0.2, 0.25].flatMap((by) => (place > 0.5 ? [place + by, place - by] : [place - by, place + by])).filter((x) => x > 0.02 && x < 0.98);
      for (const mounted of [mount, ...near.map((x) => ({ ...mount, on: host.id, at: `${+(x * 100).toFixed(1)}%` }))]) for (const k of [1, 0.7, 0.5, 0.35, 0.25]) for (const side of sides) {
        const q = updateBlock(r.project, r.id, { mount: mounted, length: L(0.03 * k), ...side });
        if (fits(q, r.id)) return { project: q, id: r.id };
      }
      return r;
    }
    case "gamma": {
      const open = p.blocks.filter((b) => !isMatched(b, p)), all = open.some((b) => b.type === "element") ? open : p.blocks; // one that has no gamma match yet, if there is one
      const host = targetBlock ?? all.find((b) => b.type === "element" && b.fed === true) ?? all.find((b) => b.type === "mast" && b.metal === true) ?? all.find((b) => b.type === "element");
      const upright = !!host && (host.type === "mast" || (host.type === "element" && isUpright(host)));
      const at = o.target && !upright ? o.target.at : upright ? L(1 / 80) : "center", c0 = 1 / (2 * Math.PI * designMHz(p) * 1e6 * 110);
      // Far enough from what it runs along, which matters on the highest bands.
      const rod = thick(small ? "3 mm" : "10 mm"), apart = Math.max(lam * 0.006, 0.75 * ((host ? c.values[`${host.id}.diameter`] ?? 0 : 0) + evaluate(rod, "length")));
      const it: NewBlock = { type: "gamma", length: L(upright ? 0.12 : 0.05), spacing: size(apart, o.units), diameter: rod, series: toInput(+c0.toPrecision(2), "capacitance"), ...(host ? { mount: { on: host.id, at } } : {}) };
      if (!host) return put(it);
      // Below is usual, where the boom is out of the way. Something else there means above. On a tower, a second one goes to another side.
      const ways = upright ? [it, ...["90 deg", "180 deg", "270 deg"].map((heading) => ({ ...it, heading }))] : [{ ...it, side: "below" }, it];
      let r = addClear(p, ways);
      if (!upright && !fits(r.project, r.id, "long-rod")) r = addClear(p, ways.map((x) => ({ ...x, mount: { on: host.id, at: "center" } }))); // it was dropped too close to an end
      return { project: takeOver(r.project, r.id, host), id: r.id };
    }
    case "hairpin": return wired(put({ type: "stub", length: L(0.03), spacing: lam < 1 ? L(0.02) : thick("50 mm"), diameter: thick("6 mm") }));
    case "stub": return wired(put({ type: "stub", kind: "shorted", cable: usualCoax(p).cable, length: L(0.1) }));
    case "transformer": {
      const endFed = !p.blocks.some((b) => plugOf(b, p, "feedpoint"));
      return wired(put({ type: "transformer", ratio: endFed && p.blocks.some((b) => b.type === "wire") ? "49:1" : "1:1" }));
    }
    case "network": { const w = 2 * Math.PI * designMHz(p) * 1e6; return wired(put({ type: "network", inductance: toInput(+(50 / w).toPrecision(2), "inductance"), capacitance: toInput(+(1 / (w * 100)).toPrecision(2), "capacitance") })); }
    case "tuner": case "remote-tuner": return wired(put({ type: "tuner", place: part === "tuner" ? "shack" : "remote" }));
    case "feedline": { const fed = p.blocks.find((b) => isDriven(b, p) || b.type === "gamma" || b.type === "horn"); return wired(put({ ...newCoax(p, fed && c.places[fed.id]?.[2], o.units), outside: "ignore" })); }
    case "choke": {
      const line = targetBlock?.type === "feedline" ? targetBlock : p.blocks.find((b) => b.type === "feedline");
      const high = line && c.places[line.id]?.[2], long = Math.min(line ? c.values[`${line.id}.length`] ?? 0 : 0, high && high > 0.6 ? high : Infinity), there = p.blocks.filter((b) => b.mount?.on === line?.id).map((b) => c.along[b.id] ?? 0);
      const at = there.some((x) => Math.abs(x - 0.3) < 0.1) ? largestGap(there, long) : feet ? FEET : 0.3;
      const { core, ferrite, turns, cores } = chokeFor(p.bands.map((id) => middleOf(bandOf(id)))), added = put({ type: "choke", setBy: "core", core, ferrite, turns: String(turns), ...(cores > 1 ? { cores: String(cores) } : {}), ...(line ? { mount: { on: line.id, at: target?.at ?? size(at, o.units) } } : {}) });
      // Nothing flows through it while the outside of the coax is ignored. A coax on the ground has no outside that could be included.
      const hangs = line && !isBalanced(line) && (groundOf(p).kind === "free" || (high ?? 0) > 0.1);
      return hangs ? { ...added, project: updateBlock(added.project, line.id, { outside: "include" }) } : added;
    }
    case "radio": return wired(put({ type: "radio", power: "100 W", impedance: "50 ohm" }));
  }
}

/**
 * A half-wave dipole over the same ground, to compare with. It is fed without any loss and faces the given way. It doesn't take over the
 * project's segment settings, because a reference shouldn't get worse when the antenna is tried with fewer segments.
 */
export function referenceDipole(p: Project, band: string, height: number, bearing: number): Project {
  const lam = LIGHT / middleOf(bandOf(band)), thick = lam < 1 ? lam / 150 : evaluate("#14", "length"), length = resonantLength(lam, thick);
  return {
    name: "Dipole", site: p.site, bands: [band],
    blocks: [
      { id: "mast", type: "mast", height: `${height.toFixed(3)} m`, mount: { on: "ground" } },
      { id: "dipole", type: "element", fed: true, orientation: "across", length: `${length.toFixed(7)} m`, diameter: lam < 1 ? `${thick.toFixed(7)} m` : "#14", mount: { on: "mast", at: "top", turn: `${bearing} deg` } },
      { id: "radio", type: "radio", power: propText(p.blocks.find((b) => b.type === "radio") ?? { id: "x", type: "radio" }, "power") },
    ],
    wires: [["radio.antenna.pin", "dipole.arm1"], ["radio.antenna.shield", "dipole.arm2"]],
  };
}

/** Removes a part. The wires that it held keep their shape, so the antenna is still the same one. */
export function removePart(p: Project, id: string, units?: UnitSystem): Project {
  const held = p.blocks.filter((b) => b.type === "wire" && b.id !== id && (b.to?.on === id || b.via?.some((m) => m.on === id)));
  if (!held.length) return removeBlock(p, id);
  const { rails } = compile(p, { ground: groundOf(p), designMHz: designMHz(p) }), fine = LIGHT / designMHz(p) < 2; // meters with micrometers for tiny antennas
  let q = p;
  for (const w of held) {
    if (w.to?.on === id) q = freeEnd(q, w.id, units);
    const at = rails[w.id]?.points; if (!w.via || at?.length !== w.via.length + 2) continue;
    q = updateBlock(q, w.id, { via: w.via.map((m, i) => (m.on === id ? { on: "ground", offset: at[i + 1].map((v) => (fine ? `${+v.toFixed(6)} m` : toInput(v, "length", units))) as [string, string, string] } : m)) });
  }
  return removeBlock(q, id);
}

/** Unties the far end of a wire, which stays where it is, but from now on because of its length, slope, and direction. */
export function freeEnd(p: Project, id: string, units?: UnitSystem): Project {
  const b = p.blocks.find((x) => x.id === id)!, c = compile(p, { ground: groundOf(p), designMHz: designMHz(p) }), at = c.rails[id]?.points, long = c.values[`${id}.length`], loose = { to: undefined, setBy: undefined };
  if (!at || !long) return updateBlock(p, id, loose);
  const [y, z] = at.slice(-2), run: Vec3 = [z[0] - y[0], z[1] - y[1], 0], flat = Math.hypot(run[0], run[1]), last = dist(y, z);
  return updateBlock(p, id, {
    ...loose, setBy: "length+slope", slope: `${+((Math.atan2(y[2] - z[2], flat) * 180) / Math.PI).toFixed(3)} deg`,
    heading: flat > last * 1e-6 ? `${+((toBearing(run) * 180) / Math.PI).toFixed(3)} deg` : undefined,
    // A closed loop gets a gap, or its ends would still touch. One that is fed there keeps its feedpoint.
    ...(setByOf(b) === "length" ? {} : { length: toInput(isLoop(b) && b.to!.bonded ? long - Math.min(long / 20, last / 2) : long, "length", units) }),
  });
}

/** "Long wire copy", and after that "Long wire copy 2". */
function copyName(p: Project, name: string): string {
  const base = name.replace(/ copy( \d+)?$/, ""), taken = new Set(p.blocks.map((b) => b.name)), called = (end: string) => base.slice(0, 80 - end.length) + end; // 80 characters is the most that a file can have
  let next = called(" copy");
  for (let n = 2; taken.has(next); n++) next = called(` copy ${n}`);
  return next;
}

/** A copy that lands beside the original, not on top of it. It isn't connected to anything. */
export function duplicatePart(p: Project, id: string, units?: UnitSystem): { project: Project; id: string } {
  const { id: _, name, ...rest } = structuredClone(p.blocks.find((x) => x.id === id)!);
  const c = compile(p, { ground: groundOf(p), designMHz: designMHz(p) }), lam = LIGHT / designMHz(p);
  const copy: NewBlock = { ...rest, ...(name ? { name: copyName(p, name) } : {}) };
  // Across the way it runs now. A wire between supports has no heading of its own.
  const mine = c.strands.filter((x) => x.block === id).flatMap((x) => x.pieces), a = mine[0]?.a, z = mine.at(-1)?.b;
  const heading = a && z && Math.hypot(z[0] - a[0], z[1] - a[1]) > 1e-6 ? toBearing([z[0] - a[0], z[1] - a[1], 0]) : c.values[`${id}.heading`] ?? 0;
  const turned = [2, 6, 1, 5, 3, 7, 4].map((k) => ({ heading: toInput((heading + (k * Math.PI) / 4) % (2 * Math.PI), "angle") })); // the first of these where nothing else runs yet
  const on = p.blocks.find((x) => x.id === rest.mount?.on), length = on ? c.values[`${on.id}.${isPost(on.type) ? "height" : "length"}`] ?? 1 : 0;
  const taken = p.blocks.filter((x) => x.mount?.on === on?.id && x.type === rest.type).map((x) => c.along[x.id] ?? 0);

  if (rest.type === "wire") {
    const { to: _to, via: _via, setBy: _setBy, ...free } = copy;
    return addClear(p, turned.map((way) => ({ // the same wire, running off to the side
      ...free, ...way, setBy: "length+height", length: toInput(c.values[`${id}.length`] ?? lam / 2, "length", units), endHeight: toInput(c.values[`${id}.endHeight`] ?? 2, "length", units),
    })));
  }
  if (rest.type === "counterpoise") return addClear(p, turned.map((way) => ({ ...copy, ...way })));
  if (rest.type === "radials") { const { mount: _mount, ...loose } = copy; return addBlock(p, loose); }
  if (!rest.mount) return addBlock(p, copy);
  if (rest.mount.on === "ground") {
    const [x, y] = c.places[id] ?? [0, 0], step = lam / (rest.type === "element" ? 4 : 2), up = rest.mount.offset?.[2] ?? size(0, units);
    const [n, w] = facing(p, c); // to the right in the drawing
    let k = 1;
    while (p.blocks.some((b) => b.mount?.on === "ground" && c.places[b.id] && Math.hypot(c.places[b.id][0] - x - k * step * n, c.places[b.id][1] - y - k * step * w) < 0.1)) k++;
    return addBlock(p, { ...copy, mount: { ...rest.mount, offset: [n ? size(x + k * step * n, units) : toInput(x, "length", units), w ? size(y + k * step * w, units) : toInput(y, "length", units), up] } });
  }
  if (!on) return addBlock(p, copy);
  if (on.type === "dish") { // there is one focus, so it goes to a dish that has none yet
    const { mount: _mount, ...loose } = copy, next = bareDish(p);
    return addBlock(p, next ? { ...loose, mount: { on: next.id, at: "focus" } } : loose);
  }
  if (rest.type === "element" && rest.fed === true && !isUpright(rest as Block) && on.type !== "boom") { // a fan: same height, another direction
    const there = p.blocks.filter((x) => x.type === "element" && x.mount?.on === on.id && Math.abs((c.along[x.id] ?? 0) - (c.along[id] ?? 0)) < 0.01).length;
    let turn = 0;
    try { turn = evaluate(String(rest.mount.turn ?? "0"), "angle"); } catch { /* a formula: start from zero */ }
    // The second conductors of two folded dipoles would meet under the mast, so the copy hangs lower.
    const step = Math.max(0.5, 5 * (c.values[`${id}.foldSpacing`] ?? 0)), lower = rest.folded === true ? [1, 2, 3, 4, 5].map((k) => ({ at: size(Math.max(0.1, (c.along[id] ?? 0) - k * step), units) })) : [{}];
    const turns = [0, 1, 2, 3, 4, 5].map((k) => toInput((turn + ((there + k) * Math.PI) / 6) % (2 * Math.PI), "angle"));
    return addClear(p, lower.flatMap((way) => turns.map((t) => ({ ...copy, mount: { ...rest.mount!, ...way, turn: t } }))));
  }
  let at: number;
  if (on.type === "boom") at = freeSpot(p, on, length, c.along);
  else if (rest.type === "load") { // coils and traps come in pairs, one on each side
    const mirror = length - (c.along[id] ?? 0);
    at = taken.some((d) => Math.abs(d - mirror) < 0.03) ? largestGap(taken, length) : mirror;
  } else at = largestGap(taken, length);
  return addBlock(p, { ...copy, mount: { ...rest.mount, at: size(at, units, length) } });
}

const largestGap = (taken: number[], length: number) => {
  const marks = [0, ...taken, length].sort((a, b) => a - b);
  let best = 0;
  for (let i = 1; i < marks.length; i++) if (marks[i] - marks[i - 1] > marks[best + 1] - marks[best] + 1e-9) best = i - 1;
  return (marks[best] + marks[best + 1]) / 2;
};

/** A place on something, in metres. Formulas are left to the compiler: this only decides a default size. */
const parseAt = (at: string | undefined, length: number) => {
  if (at === "start" || at === "near") return 0;
  if (at === "end" || at === "far") return length;
  const share = shareOf(at ?? "");
  if (share !== null) return share * length;
  try { return evaluate(at ?? "", "length", { lookup: () => { throw new FormulaError(""); }, wavelength: 0 }); } catch { return length / 2; }
};

/** Moves the lines of some terminals to others. */
const moveLines = (p: Project, to: Record<string, string>): Project => ({ ...p, wires: p.wires.map(([a, b]) => [to[a] ?? a, to[b] ?? b]) });
/** Puts a part with two sides into a connection that is already there: what the plug was wired to goes to its antenna side. */
const splice = (p: Project, id: string, plug: string) => connect(moveLines(p, { [`${plug}.pin`]: `${id}.antenna.pin`, [`${plug}.shield`]: `${id}.antenna.shield` }), `${id}.radio`, plug);
/** Parts at the antenna end of a feedline that have an antenna side and a radio side. */
const atAntenna = (b: Block) => b.type === "transformer" || b.type === "network" || (b.type === "tuner" && b.place === "remote");

/** A gamma match takes the place of the feedpoint that its conductor had, or waits for a feedline. */
function takeOver(p: Project, id: string, host: Block): Project {
  const before = { ...p, blocks: p.blocks.filter((b) => b.id !== id) }, base = `${host.id}.base`;
  const arms = plugOf(host, before, "feedpoint");
  if (arms && isWired(before, arms[0])) return moveLines(p, { [arms[0]]: `${id}.radio.pin`, [arms[1]]: `${id}.radio.shield` });
  const live = isUpright(host) ? before.wires.map((w) => (w.includes(base) ? w.find((t) => t !== base)! : "")).find((t) => t.endsWith(".pin")) : undefined;
  if (live) { // the shield goes from the radials to the vertical itself, and the radials are bonded to it
    const shield = live.replace(/pin$/, "shield"), rings = p.blocks.filter((b) => b.type === "radials" && b.mount?.on === host.id);
    const cut = { ...p, wires: p.wires.filter((w) => !w.includes(live) && !(w.includes(shield) && rings.some((r) => w.includes(`${r.id}.hub`)))) };
    return addLine(addLine(rings.reduce((q, r) => updateBlock(q, r.id, { mount: { ...r.mount, bonded: true } }), cut), live, `${id}.radio.pin`), shield, `${id}.radio.shield`);
  }
  const loose = p.blocks.find((x) => (atAntenna(x) || x.type === "feedline") && !isWired(p, `${x.id}.antenna`)), under = p.blocks.filter((b) => isUpright(host) && b.type === "radials" && b.mount?.on === host.id && !isWired(p, `${b.id}.hub`));
  const q = under.reduce((r, b) => updateBlock(r, b.id, { mount: { ...b.mount, bonded: true } }), p);
  return loose ? connect(q, `${loose.id}.antenna`, `${id}.radio`) : q;
}

/** Adds a line, unless its ends would be in two different places. */
function ifClose(p: Project, a: string, b: string): Project {
  const next = addLine(p, a, b), apart = (q: Project) => compile(q, { ground: groundOf(q), designMHz: designMHz(q) }).issues.filter((i) => i.code === "apart").length;
  return apart(next) > apart(p) ? p : next;
}

/** Join a new part to terminals that are open and clearly meant for it. Anything ambiguous is left for the user. */
export function autoConnect(p: Project, id: string): Project {
  const b = p.blocks.find((x) => x.id === id)!, free = (ref: string) => !isWired(p, ref), others = p.blocks.filter((x) => x.id !== id);
  const find = (fits: (x: Block) => boolean) => others.find(fits)?.id;
  const conductor = (x: Block) => x.type === "element" || x.type === "wire" || x.type === "horn";
  const line = find((x) => x.type === "feedline" && free(`${x.id}.antenna`)), radio = find((x) => x.type === "radio" && free(`${x.id}.antenna`));
  /** Connects the antenna side of a feed part to whatever is waiting to be fed. */
  const feed = (q: Project): Project => {
    const gamma = find((x) => x.type === "gamma" && free(`${x.id}.radio`)), split = find((x) => conductor(x) && !!plugOf(x, p, "feedpoint") && free(`${x.id}.feedpoint`));
    if (gamma) return connect(q, `${id}.antenna`, `${gamma}.radio`);
    if (split) return connect(q, `${id}.antenna`, `${split}.feedpoint`);
    const unused = (x: Block) => !["near", "far", "base", "arm1"].some((t) => isWired(p, `${x.id}.${t}`)) && !isMatched(x, p);
    const end = others.find((x) => x.type === "element" && x.fed === true && terminalsOf(x, p).some((t) => t.spec.id === "base" && t.spec.required) && unused(x)) ?? others.find((x) => x.type === "wire" && x.fed !== true && x.from && ![x.from, x.to, ...(x.via ?? [])].some((m) => m?.bonded) && unused(x)); // not one that belongs to another conductor, such as the top of a T
    const back = others.find((x) => (x.type === "radials" && (free(`${x.id}.hub`) || onlyRadials(p, `${x.id}.hub`)) && !x.mount?.bonded) || (x.type === "counterpoise" && free(`${x.id}.near`)));
    const out = end ? addLine(q, `${id}.antenna.pin`, `${end.id}.${end.type === "element" ? "base" : "near"}`) : q;
    return end && back ? ifClose(out, `${id}.antenna.shield`, `${back.id}.${back.type === "radials" ? "hub" : "near"}`) : out;
  };
  /** A plug that something is connected to, where another part can go in between. */
  const inUse = (type: BlockType) => find((x) => x.type === type && !free(`${x.id}.antenna`));

  switch (b.type) {
    case "feedline": {
      const at = find((x) => atAntenna(x) && free(`${x.id}.radio`)), tuner = find((x) => x.type === "tuner" && x.place !== "remote" && free(`${x.id}.antenna`)), direct = inUse("radio");
      if (!radio && !tuner && direct && !others.some((x) => x.type === "feedline")) return splice(p, id, `${direct}.antenna`);
      const q = at ? connect(p, `${id}.antenna`, `${at}.radio`) : feed(p), to = tuner ?? radio;
      return to ? connect(q, `${id}.radio`, `${to}.antenna`) : q;
    }
    case "radio": {
      const tuner = find((x) => x.type === "tuner" && free(`${x.id}.radio`)), end = tuner ?? find((x) => x.type === "feedline" && free(`${x.id}.radio`));
      return end ? connect(p, `${end}.radio`, `${id}.antenna`) : p;
    }
    case "tuner": if (b.place !== "remote") {
      const used = inUse("radio"), end = find((x) => x.type === "feedline" && free(`${x.id}.radio`));
      if (used) return splice(p, id, `${used}.antenna`);
      const q = radio ? connect(p, `${id}.radio`, `${radio}.antenna`) : p;
      return end ? connect(q, `${end}.radio`, `${id}.antenna`) : q;
    }
    // falls through
    case "transformer": case "network": {
      const used = inUse("feedline") ?? (others.some((x) => x.type === "feedline") ? undefined : inUse("radio"));
      if (!line && used) return splice(p, id, `${used}.antenna`);
      const q = feed(p);
      return line ? connect(q, `${id}.radio`, `${line}.antenna`) : q;
    }
    case "stub": {
      const at = others.find((x) => conductor(x) && plugOf(x, p, "feedpoint")), end = others.find((x) => x.type === "element" && terminalsOf(x, p).some((t) => t.spec.id === "base" && t.spec.required)), ring = others.find((x) => x.type === "radials");
      if (at) return connect(p, `${id}.across`, `${at.id}.feedpoint`);
      const across = end && ring && addLine(p, `${id}.across.pin`, `${end.id}.base`), both = across && ifClose(across, `${id}.across.shield`, `${ring.id}.hub`);
      return both && both !== across ? both : p;
    }
    case "radials": case "counterpoise": {
      const twin = b.type === "radials" && b.mount ? others.find((x) => x.type === "radials" && x.mount?.on === b.mount!.on && (x.mount.at ?? "base") === (b.mount!.at ?? "base") && x.mount.on !== "ground") : undefined;
      if (twin) return twin.mount!.bonded ? updateBlock(p, id, { mount: { ...b.mount, bonded: true } }) : addLine(p, `${id}.hub`, `${twin.id}.hub`);
      const open = find((x) => (atAntenna(x) || x.type === "feedline") && !free(`${x.id}.antenna.pin`) && free(`${x.id}.antenna.shield`)), host = others.find((x) => x.id === b.mount?.on);
      if (b.type === "radials" && host?.type === "element" && isMatched(host, p)) return updateBlock(p, id, { mount: { ...b.mount, bonded: true } }); // a gamma match feeds it further up
      return open ? ifClose(p, `${id}.${b.type === "radials" ? "hub" : "near"}`, `${open}.antenna.shield`) : p;
    }
    case "horn": case "element": case "wire": {
      const meets = joinEnds(p, id);
      if (meets !== p) return meets;
      const to = find((x) => atAntenna(x) && free(`${x.id}.antenna.pin`)) ?? line;
      if (!to) return p;
      if (plugOf(b, p, "feedpoint")) return connect(p, `${to}.antenna`, `${id}.feedpoint`);
      if (b.type === "element") {
        if (b.fed !== true) return p;
        const q = addLine(p, `${to}.antenna.pin`, `${id}.base`), ring = find((x) => x.type === "radials" && free(`${x.id}.hub`) && !x.mount?.bonded);
        return ring && free(`${to}.antenna.shield`) ? ifClose(q, `${to}.antenna.shield`, `${ring}.hub`) : q;
      }
      return b.from ? addLine(p, `${to}.antenna.pin`, `${id}.near`) : p;
    }
    default: return p;
  }
}

/** A wire tied to another conductor continues or crosses it, so the two are connected. Sharing a support isn't enough. */
function joinEnds(p: Project, id: string): Project {
  let next = p;
  for (const key of ["from", "to"] as const) {
    const b = next.blocks.find((x) => x.id === id), m = b?.type === "wire" ? b[key] : undefined, host = p.blocks.find((x) => x.id === m?.on);
    if (!m || !host || (host.type !== "element" && host.type !== "wire") || !conducts(host) || host.id === id || isWired(next, `${id}.${key === "from" ? "near" : "far"}`)) continue;
    const tied = updateBlock(next, id, { [key]: { ...m, bonded: true } }), c = compile(tied, { ground: groundOf(p), designMHz: designMHz(p) });
    if (c.ties.some((t) => t.block === id && t.key === key && t.joined)) next = tied;
  }
  return next;
}

/** Mount a part on a rail at a place, or tie a wire's near end there. */
export function mountOn(p: Project, id: string, on: string, at: string): Project {
  const b = p.blocks.find((x) => x.id === id);
  if (!b || on === id) return p;
  if (b.type === "wire") return joinEnds(updateBlock(p, id, b.from && !b.to && b.from.on !== on ? { to: { on, at }, setBy: "supports" } : { from: { on, at } }), id);
  return updateBlock(p, id, { mount: { ...b.mount, on, at } });
}
