// From blocks to physics: evaluates formulas, walks the mounts, and produces conductors, terminal pairs, and a circuit.
// Nothing here knows about any engine. Segment counts are decided later, in mesh.ts.

import { above, type Aperture, dishLines, type DishShape, fieldOf, focusOf, hornLength, hornLines, type HornShape, toward } from "./aperture.ts";
import { shorterBy, takenBy } from "./boom.ts";
import { chokeSpec, type ChokeSpec } from "./choke.ts";
import { highest } from "./coax.ts";
import { coilInductance } from "./coil.ts";
import { addCounterpoiseFix, addRadialsFix, bondFix, connectFix, type Fix, includeShieldFix, plugFix, setPropFix, setPropsFix } from "./fixes.ts";
import { evaluate, FormulaError, type Quantity } from "./formula.ts";
import { gaps } from "./gaps.ts";
import { INSULATION } from "./materials.ts";
import { addBlock, connect, removeBlock, removeLine, turnAround, updateBlock } from "./edits.ts";
import type { Block, Mount, Project } from "./project.ts";
import { coilBySize, conducts, endIds, fedEnd, feedPlace, isBalanced, isDriven, isFolded, isLoop, isMatched, isPost, isUpright, plugOf, type PropSpec, propSpec, onMetalBoom, propText, setByOf, shareOf, SPECS, type Terminal, terminalsOf, usualPlace, wireInputs, usualFocal } from "./specs.ts";
import { DIMS, FEET, format, type Kind, LIGHT, toInput, type UnitSystem } from "./units.ts";
import { add, approach, clean, cross, dist, dot, fromBearing, lerp, norm, reach, rotate, scale, sub, toBearing, UP, type Vec3 } from "./vec.ts";
import { Groups, leadsTo, onlyRadials, outward, sharesReturn, sideOf, terminalsAt, TWO_SIDED } from "./wiring.ts";

export type Ground = { kind: "free" } | { kind: "perfect" } | { kind: "real"; er: number; sigma: number };

/** A label within a sentence: "coil Q", not "coil q", and "SWR", not "sWR". */
const inside = (label: string) => (/^[A-Z]{2}/.test(label) ? label : label[0].toLowerCase() + label.slice(1));
export interface CompileOptions { ground: Ground; designMHz: number; units?: UnitSystem }

export interface Issue {
  level: "error" | "warn" | "info";
  code: string;
  message: string;
  block?: string;
  prop?: string;
  terminal?: string;
  /** If one band is too much for the engine: what would work. */
  instead?: Instead;
  fixes: Fix[];
}
/** `bands` can be calculated as they are. `segments` for each half wave would be few enough, or the usual number, if parts have one of their own (`usual`). */
export interface Instead { band: string; bands: string[]; segments?: number; usual?: boolean }

export interface Piece { a: Vec3; b: Vec3; radius: number }

/** One continuous conductor between two electrical points. A center-fed element is two strands. */
export interface Strand {
  block: string;
  pieces: Piece[];
  /** Electrical point at each end. */
  ends: [string, string];
  material: string;
  insulation: string;
  /** How many segments the whole part gets, if the user has decided that. */
  segments?: number;
  /** What the part has in it: a coil, a trap, or a capacitor, or only a resistor. */
  loaded?: "reactive" | "resistive";
  /** Inductance that a metal boom takes from it, and where, as a distance from its start. */
  boom?: { at: number; henries: number };
  /** A ring of identical copies about a vertical axis (radials). */
  copies?: { count: number; center: Vec3 };
}

/** Where the engine drives the antenna: the gap between one strand's end and everything else joined there. */
export interface Port { strand: number; end: 0 | 1; node: string; ref: string }

/** Two parallel conductors as a line. Loss in dB per 100 ft is k1·√f + k2·f, with f in MHz. */
export interface LineConstants { z0: number; vf: number; k0?: number; k1: number; k2: number }
/** Something with two ends. A stub is a line of its own, shorted or open at the far end: a named cable, or two bare conductors. */
export type LoadSpec =
  | { kind: "coil"; l: number; q: number }
  | { kind: "capacitor"; c: number }
  | { kind: "trap"; l: number; q: number; c: number }
  | { kind: "resistor"; r: number }
  | { kind: "choke"; choke: ChokeSpec }
  | { kind: "stub"; line: string | LineConstants; length: number; open: boolean };

/** `turned` is set where a part is connected the other way around, so that its antenna side leads to the radio. */
export type CircuitPart =
  | { kind: "transformer"; block: string; a: string; b: string; hot: string; ret: string; ratio: number; lossDb: number; turned?: boolean }
  | { kind: "line"; block: string; near: [string, string]; far: [string, string]; cable: string; length: number; turned?: boolean }
  /** `prop` is the setting that a value comes from, for parts that can be matched. `ret` is given for the part of an L network that lies between its antenna side `p` and its radio side `q`: the point that both sides share. */
  | { kind: "load"; block: string; p: string; q: string; load: LoadSpec; prop?: string; ret?: string; turned?: boolean }
  /** An L network that sets itself. `ret` is common to both sides. */
  | { kind: "tuner"; block: string; a: string; hot: string; ret: string; l: number; c: number; q: number }
  | { kind: "source"; block: string; hot: string; ret: string; power: number; z0: number };

export interface Compiled {
  strands: Strand[];
  /** Inert parts, for drawing only. */
  supports: { block: string; a: Vec3; b: Vec3 }[];
  /** The edges of dishes and horns, for drawing only. */
  outlines: { block: string; lines: [Vec3, Vec3][] }[];
  ports: Port[];
  /** Set when the radio feeds a horn. Then there is one port, and no conductor is part of the calculation. */
  aperture?: Aperture;
  parts: CircuitPart[];
  /** Every evaluated setting, including those the app works out, as `block.setting`. SI units. */
  values: Record<string, number>;
  /** Where each block is. Feed blocks take their place from what they are wired to. */
  places: Record<string, Vec3>;
  /** Distance along its support, for blocks on a rail. */
  along: Record<string, number>;
  /** Everything held by something else, for the drawing. */
  ties: Tie[];
  rails: Record<string, Rail>;
  /** How much shorter the elements on a metal boom act, in meters. */
  shorter: Record<string, number>;
  names: Record<string, string>;
  /** Parts that are connected the other way around, with their antenna side toward the radio. */
  turned: string[];
  /** Parts of the feed system, in the order in which power gets to them. */
  outward: string[];
  /** Ends closer than this are one point, and anything lower than `touch` lies on the soil. In meters. */
  same: number;
  touch: number;
  issues: Issue[];
  /** False when an error means that a simulation would be wrong or impossible. */
  ok: boolean;
}

/** `up` is given for elements on a boom, which can be rolled about it. */
export interface Rail { points: Vec3[]; length: number; named: Record<string, number>; axis: Vec3; up?: Vec3 }

/** A place where one part is held by another. */
export interface Tie {
  block: string;
  /** The setting that says so: `mount`, `from`, `via0` and up, or `to`. */
  key: string;
  on: string;
  /** Distance along what it is on. */
  d: number;
  at: Vec3;
  bonded: boolean;
  /** Really connected. Not when it can't be, as past the end of a boom. */
  joined: boolean;
}

/** Where a conductor is divided. Two names mean a gap there, for a feedpoint or a coil. One means that something joins it. */
interface Cut { d: number; left: string; right: string }

const COAX = { shield: 0.0035, jacket: 0.001 }; // the outside of a coax, as a radius and a thickness

class Left extends Error {} // a block that has to be left out of the simulation

const pathLength = (p: Vec3[]) => p.slice(1).reduce((s, q, i) => s + dist(p[i], q), 0);

export function pointAt(r: Rail, d: number): Vec3 {
  let left = d;
  for (let i = 1; i < r.points.length; i++) {
    const n = dist(r.points[i - 1], r.points[i]);
    if (left <= n || i === r.points.length - 1) return n ? lerp(r.points[i - 1], r.points[i], left / n) : r.points[i];
    left -= n;
  }
  return r.points[0];
}

const rail = (points: Vec3[], axis: Vec3, named: Record<string, number> = {}, up?: Vec3): Rail => {
  const length = pathLength(points);
  return { points, length, axis, named: { start: 0, center: length / 2, end: length, ...named }, ...(up ? { up } : {}) };
};
const NOWHERE: Vec3 = [0, 0, 0];
/** The part of `v` at right angles to `axis`, one long, or null when there is none to speak of. */
const beside = (v: Vec3, axis: Vec3): Vec3 | null => { const w = sub(v, scale(axis, dot(v, axis))), n = norm(w); return n > 1e-3 ? scale(w, 1 / n) : null; };

class Compiler {
  issues: Issue[] = [];
  readonly values: Record<string, number> = {};
  readonly places: Record<string, Vec3> = {};
  readonly along: Record<string, number> = {};
  readonly rails: Record<string, Rail> = {};
  names: Record<string, string> = {};
  /** For parts that are left out only because of what they are mounted on. */
  readonly carriedBy = new Map<string, string>();
  /** Whether a formula found a part by the name that it gets from its place, such as "Reflector". */
  guessed = false;
  private strands: Strand[] = [];
  private crossings = new Map<string, { at: number; henries: number }>();
  private shorter: Record<string, number> = {};
  private supports: Compiled["supports"] = [];
  private busy = new Set<string>();
  private left = new Set<string>();
  private byId: Map<string, Block>;
  private mover = new Map<string, string>(); // support → the wire that decides where it stands
  private ties = new Map<string, Tie>(); // by `block.key`
  private cuts = new Map<string, Cut[]>();
  private asides = new Map<string, Vec3>();
  private points = new Groups(); // terminals and conductor ends that are one electrical point
  private turned = new Set<string>();
  private order: string[] = [];
  private p: Project;
  private o: CompileOptions;

  /** Ends closer than this are one point. All these distances shrink with the wavelength, so that a dipole of a few millimeters works too. */
  private same: number;
  /** The shortest wavelength of the project. What is close together on 20 m can be far apart on 3 cm. */
  private shortest: number;
  /** Lower than this counts as touching the soil. NEC-5 bonds an end to it below about 1/10,000 of a segment. */
  private touch: number;
  /** The closest that feedpoints, coils, and ends of a conductor can be. */
  private slot: number;
  /** Clearance between metal supports and what they carry. */
  private gap: number;

  constructor(p: Project, o: CompileOptions, names: Record<string, string>) {
    this.p = p;
    this.o = o;
    const wave = (this.shortest = LIGHT / Math.max(o.designMHz, highest(p)));
    this.same = Math.min(1e-3, wave * 1e-4); this.touch = Math.min(1e-4, wave * 1e-5); this.slot = Math.min(0.02, wave / 50); this.gap = Math.min(0.03, wave / 30);
    this.byId = new Map(p.blocks.map((b) => [b.id, b]));
    this.names = names;
  }

  run(): Compiled {
    this.findMovedSupports();
    for (const b of this.p.blocks) {
      if (SPECS[b.type].family === "feed") continue;
      try { this.railOf(b.id); } catch (e) { if (!(e instanceof Left)) throw e; }
    }
    this.names = blockNames(this.p, this.along, this.rails);
    this.connectLines();
    for (const b of this.p.blocks) if (conducts(b) && this.rails[b.id]) this.cuts.set(b.id, this.cutsOn(b, this.rails[b.id]));
    this.makeJoints();
    this.crossBooms();
    for (const b of this.p.blocks) if (b.type === "gamma") this.rod(b);
    for (const b of this.p.blocks) if (b.type === "load" && b.kind === "linear") this.folded(b);
    for (const b of this.p.blocks) {
      if (SPECS[b.type].family === "feed" || this.left.has(b.id)) continue;
      this.conductors(b);
    }
    for (const b of this.p.blocks) if (b.type === "feedline") this.shield(b);
    this.liftSurfaceHubs();
    this.liftLooseEnds();
    this.settleEnds();
    const loads = this.p.blocks.filter((b) => b.type === "load" && b.kind !== "linear" && this.places[b.id]), loaded = (id: string) => { const all = loads.filter((b) => b.mount?.on === id); return !all.length ? undefined : all.every((b) => b.kind === "resistor") ? "resistive" as const : "reactive" as const; };
    for (const s of this.strands) { const b = this.byId.get(s.block)!; if (propText(b, "segments")) s.segments = this.val(b, "segments"); const has = loaded(s.block); if (has) s.loaded = has; }
    const joints = this.ports(), parts = this.circuit(), aperture = this.aperture(parts);
    const ports: Port[] = aperture ? [{ strand: -1, end: 0, node: this.find(`${aperture.horn}.feedpoint.pin`), ref: this.find(`${aperture.horn}.feedpoint.shield`) }] : joints;
    this.checkTerminals(ports, parts);
    this.checkGeometry();
    // A part that is left out takes with it what it carries, which is said once.
    for (const id of this.carriedBy.keys()) {
      const seen = new Set<string>();
      let root = id;
      while (this.carriedBy.has(root) && !seen.has(root)) { seen.add(root); root = this.carriedBy.get(root)!; }
      for (const i of this.issues) if (i.code === "unmounted" && i.block === root) i.message = i.message.replace(/so it is left out\.$/, "so it and what it carries are left out.");
    }
    const order = { error: 0, warn: 1, info: 2 }, named = (text: string) => text.replace(/\ue000(.*?)\ue001/g, (_, id: string) => this.names[id] ?? id);
    for (const i of this.issues) { i.message = named(i.message); i.fixes = i.fixes.map((f) => ({ ...f, label: named(f.label) })); }
    this.issues.sort((a, b) => order[a.level] - order[b.level]);
    this.rest();
    return {
      strands: this.strands, supports: this.supports, outlines: this.outlines(), ports, ...(aperture ? { aperture } : {}), parts, values: this.values, places: this.places, along: this.along, ties: [...this.ties.values()],
      rails: this.rails, shorter: this.shorter, names: this.names, turned: [...this.turned], outward: this.order, same: this.same, touch: this.touch, issues: this.issues, ok: !this.issues.some((i) => i.level === "error"),
    };
  }

  private issue(level: Issue["level"], code: string, message: string, more: Partial<Issue> = {}) {
    if (this.issues.some((i) => i.code === code && i.message === message)) return;
    this.issues.push({ level, code, message, fixes: [], ...more });
  }
  /** Stands for the name of a part, which can still change while its place isn't known. `run` fills it in. */
  private name(id: string) { return `\ue000${id}\ue001`; }
  private show(v: number, kind: Kind = "length") { return format(v, kind, this.o.units); }

  // ---------- settings ----------

  private context = {
    lookup: (block: string, prop: string): Quantity => {
      const want = block.toLowerCase();
      const plain = (x?: string) => (x ?? "").replace(/\W/g, "").toLowerCase();
      let b = this.byId.get(block) ?? this.p.blocks.find((x) => x.id.toLowerCase() === want || plain(x.name) === want);
      if (!b) { this.guessed = true; b = this.p.blocks.find((x) => plain(this.names[x.id]) === want); }
      if (!b) throw new FormulaError(`There is no part called “${block}”.`);
      if (prop === "position" && b.mount) { this.railOf(b.id); return { value: this.along[b.id] ?? 0, dim: DIMS.length }; }
      const s = propSpec(b, prop);
      if (!s || !(s.kind in DIMS)) throw new FormulaError(`${this.name(b.id)} has no number called “${prop}”.`);
      return { value: this.val(b, prop), dim: DIMS[s.kind as Kind] };
    },
    wavelength: 0,
  };

  private text(text: string, kind: Kind, example = kind === "length" && this.o.units === "feet" ? "33 ft, or a formula, such as 0.95 * Driven.length" : undefined) {
    this.context.wavelength = LIGHT / this.o.designMHz;
    return evaluate(text, kind, { ...this.context, example });
  }

  /** What a value looks like where the usual example wouldn't suit the field: wire sizes, small things, and plain numbers. */
  private like(b: Block, s: PropSpec): string | undefined {
    const feet = this.o.units === "feet", usual = String(s.default);
    if (s.kind === "number") return usual || (s.whole ? undefined : "0.6");
    if (s.kind !== "length") return;
    if (/diameter$/i.test(s.key) && b.type !== "dish" && b.type !== "horn") return feet ? "#14 or 1/2 in" : "#14 or 25 mm";
    const size = this.text(usual || "0", "length") || (b.type === "horn" ? this.context.wavelength : 0);
    if (size > 0 && size < 1) return feet ? `${+(size / 0.0254).toPrecision(1)} in` : this.show(+size.toPrecision(1)).replace(/\.0+(?=\D|$)/, "");
  }

  val(b: Block, key: string): number {
    const id = `${b.id}.${key}`;
    if (id in this.values) return this.values[id];
    const spec = propSpec(b, key)!;
    if (b.type === "wire" && ["length", "spacing", "endHeight", "slope"].includes(key) && !wireInputs(b).includes(key)) {
      this.railOf(b.id);
      return this.values[id];
    }
    if (this.busy.has(id)) throw new FormulaError("Circular reference.");
    if (key === "inductance" && coilBySize(b)) return (this.values[id] = this.wound(b));
    this.busy.add(id);
    let v: number;
    try {
      v = this.text(propText(b, key), spec.kind as Kind, this.like(b, spec));
      if (spec.whole) v = Math.round(v);
      const lo = spec.min ?? -Infinity, hi = spec.max ?? Infinity;
      if (v < lo || v > hi) {
        const k = spec.kind as Kind, round = (x: number) => this.show(x, k).replace(/\.0+(?=\D|$)/, "");
        throw new FormulaError(v < lo ? (lo ? `It has to be at least ${round(lo)}.` : "It can't be negative.") : `It can be at most ${round(hi)}.`);
      }
    } catch (e) {
      if (!(e instanceof FormulaError)) throw e;
      this.issue("error", "bad-value", `${this.name(b.id)}, ${inside(spec.label)}: ${e.message}`, { block: b.id, prop: key });
      v = this.text(String(spec.default || (typeof spec.empty === "function" ? spec.empty(b) : 0)), spec.kind as Kind); // so that the drawing survives
    } finally { this.busy.delete(id); }
    return (this.values[id] = v);
  }

  /** Values that nothing needed, such as those of a part that isn't mounted yet, for whoever reads its settings. What is wrong with them isn't reported. */
  private rest() {
    const said = this.issues.length;
    for (const b of this.p.blocks) for (const s of SPECS[b.type].props) {
      const id = `${b.id}.${s.key}`;
      if (!(s.kind in DIMS) || id in this.values || !propText(b, s.key) || (b.type === "wire" && !wireInputs(b).includes(s.key) && ["length", "spacing", "endHeight", "slope"].includes(s.key))) continue;
      this.val(b, s.key);
      if (this.issues.length > said) { this.issues.length = said; delete this.values[id]; }
    }
  }

  /** The inductance of a coil that is given by its size. */
  private wound(b: Block): number {
    const turns = this.val(b, "turns"), diameter = this.val(b, "coilDiameter"), wire = Math.min(this.val(b, "coilWire"), diameter / 2), length = this.val(b, "coilLength"), least = turns * wire;
    if (length < least * 0.995) {
      this.issue("warn", "tight-coil", `The turns of ${this.name(b.id)} don't fit side by side. They need ${this.show(least)}.`,
        { block: b.id, prop: "coilLength", fixes: [setPropFix("Make the coil longer", b.id, "coilLength", { value: least * 1.05, kind: "length" }, this.o.units)] });
    }
    return Math.max(0, coilInductance({ turns, diameter, length, wire }));
  }

  /** A place along something: a name, a percentage, or a distance. */
  private placeOn(text: string, r: Rail, b: Block, prop: string): number {
    const t = text.trim().toLowerCase();
    if (Object.hasOwn(r.named, t)) return r.named[t];
    const share = shareOf(t);
    if (share !== null) return share * r.length;
    try { return this.text(text, "length"); } catch (e) {
      if (!(e instanceof FormulaError)) throw e;
      const what = /^[a-z][a-z ]*$/.test(t) ? `“${text.trim()}” isn't a place there. Enter one such as center, a distance such as 3 m, or a percentage such as 33%.` : e.message;
      this.issue("error", "bad-value", `${this.name(b.id)}, ${inside(propSpec(b, prop)?.label ?? "position")}: ${what}`, { block: b.id, prop });
      return r.named.center;
    }
  }

  // ---------- mounts ----------

  /** A wire set by its length or spacing decides where its far support stands. */
  private findMovedSupports() {
    for (const w of this.p.blocks) {
      if (w.type !== "wire" || !w.to || setByOf(w) === "supports") continue;
      const s = this.byId.get(w.to.on);
      if (!s || !isPost(s.type) || (s.mount && s.mount.on !== "ground") || w.from?.on === s.id || w.via?.some((v) => v.on === s.id)) {
        this.issue("warn", "fixed-support", `${this.name(w.id)} can't move its far support, so its length follows from where its ends are.`,
          { block: w.id, fixes: [setPropFix("Use the supports as they are", w.id, "setBy", "supports")] });
      } else if (this.mover.has(s.id)) {
        this.issue("warn", "fixed-support", `${this.name(s.id)} is already placed by ${this.name(this.mover.get(s.id)!)}, so the length of ${this.name(w.id)} follows from that.`,
          { block: w.id, fixes: [setPropFix("Use the supports as they are", w.id, "setBy", "supports")] });
      } else this.mover.set(s.id, w.id);
    }
  }

  private offset(b: Block, m: Mount, prop: string): Vec3 {
    if (!m.offset) return [0, 0, 0];
    return m.offset.map((t) => {
      try { return this.text(t, "length"); } catch (e) {
        if (!(e instanceof FormulaError)) throw e;
        this.issue("error", "bad-value", `${this.name(b.id)}, position: ${e.message}`, { block: b.id, prop });
        return 0;
      }
    }) as unknown as Vec3;
  }

  /** A button for each support that carries nothing yet, for something that has none. Without such a support, a button for a mast. A horn goes to a dish first. */
  private homes(b: Block, prop: string): Fix[] {
    if (!["element", "boom", "wire", "dish", "horn"].includes(b.type) || (prop !== "mount" && prop !== "from")) return [];
    const bare = b.type === "horn" ? this.p.blocks.find((s) => s.type === "dish" && !this.p.blocks.some((x) => x.mount?.on === s.id)) : undefined;
    if (bare) return [setPropsFix(`Mount it on ${this.name(bare.id)}`, b.id, { [prop]: { on: bare.id, at: "focus" } })];
    const mast: Fix[] = b.via?.length ? [] : [{ label: "Add a mast", apply: (p) => onNewMast(p, b.id, prop, this.o) }]; // where a wire with corners would go is anyone's guess
    if (!this.p.blocks.some((s) => s !== b && SPECS[s.type].family === "support")) return mast;
    const used = new Set(this.p.blocks.flatMap((x) => [x.mount, x.from, x.to, ...(x.via ?? [])].flatMap((m) => m?.on ?? [])));
    const free: Fix[] = this.p.blocks.filter((s) => s !== b && SPECS[s.type].family === "support" && SPECS[b.type].mountsOn.includes(s.type) && s.mount?.on && !used.has(s.id) && !(b.type === "wire" && s.mount.on === b.to?.on)).slice(0, 2)
      .map((s) => {
        const put = setPropsFix(`${b.type === "wire" ? "Tie" : "Mount"} it ${b.type === "wire" ? "to" : "on"} ${this.name(s.id)}`, b.id, { [prop]: { on: s.id, at: s.type === "boom" ? "center" : "top" } });
        // A wire that was meant for a higher support would run into the ground.
        return b.type !== "wire" ? put : { ...put, apply: (p) => { const q = put.apply(p), low = compile(q, this.o).issues.find((i) => i.code === "below-ground" && i.block === b.id); return low?.fixes[0]?.apply(q) ?? q; } };
      });
    return free.length || b.type === "horn" ? free : mast;
  }

  /** Where a mount puts something. Past the end of its support is allowed, and flagged. */
  private mounted(b: Block, m: Mount | undefined, prop: string): { at: Vec3; on: Block | null; rail: Rail | null } {
    if (!m?.on) {
      this.left.add(b.id);
      const what = b.type === "wire" ? "isn't tied to anything at its near end" : "isn't mounted on anything";
      this.issue("warn", "unmounted", `${this.name(b.id)} ${this.many(b.id) ? what.replace("isn't", "aren't") : what}, so ${this.itIs(b.id)} left out.`, { block: b.id, prop, fixes: this.homes(b, prop) });
      throw new Left();
    }
    if (m.on === "ground") return { at: this.offset(b, m, prop), on: null, rail: null };
    const on = this.byId.get(m.on);
    if (!on || (prop === "mount" && !SPECS[b.type].mountsOn.includes(on.type))) {
      this.left.add(b.id);
      this.issue("warn", "unmounted", on ? `${this.name(b.id)} can't be mounted on ${this.name(on.id)}, so ${this.itIs(b.id)} left out.`
        : `${this.name(b.id)} ${this.many(b.id) ? "are" : "is"} ${b.type === "wire" ? "tied to" : "on"} “${m.on}”, which doesn't exist, so ${this.itIs(b.id)} left out.`, { block: b.id, prop });
      throw new Left();
    }
    let r: Rail;
    try { r = this.railOf(on.id); } catch (e) {
      if (e instanceof Left && !this.left.has(b.id)) {
        this.left.add(b.id);
        this.carriedBy.set(b.id, on.id);
      }
      throw e;
    }
    let d = this.placeOn(m.at ?? usualPlace(on), r, b, prop);
    if (conducts(on)) { // closer to its end than it is thick is at its end
      const near = Math.max(this.same, Math.min(this.val(on, "diameter") / 2, r.length / 20));
      d = Math.abs(d) < near ? 0 : Math.abs(d - r.length) < near ? r.length : d;
    }
    if (prop === "mount") this.along[b.id] = d;
    if (d < -this.same || d > r.length + this.same) {
      this.issue("warn", "past-end", `${this.name(b.id)} ${this.is(b.id)} ${this.show(d < 0 ? -d : d - r.length)} past the end of ${this.name(on.id)}.`, {
        block: b.id, prop,
        fixes: on.type === "boom" && d > 0 ? [setPropFix("Make the boom longer", on.id, "length", { value: d, kind: "length" }, this.o.units)] : [],
      });
    }
    const at = add(pointAt(r, d), this.offset(b, m, prop));
    this.ties.set(`${b.id}.${prop}`, { block: b.id, key: prop, on: on.id, d, at, bonded: m.bonded === true, joined: false });
    return { at, on, rail: r };
  }

  railOf(id: string): Rail {
    if (this.rails[id]) return this.rails[id];
    if (this.left.has(id)) throw new Left();
    const key = `rail:${id}`, b = this.byId.get(id)!;
    if (this.busy.has(key)) {
      this.issue("error", "mount-loop", `${this.name(id)} ends up mounted on itself. Mount one of the parts in the loop somewhere else.`, { block: id, prop: "mount" });
      this.left.add(id);
      throw new Left();
    }
    this.busy.add(key);
    try {
      const r = this.shape(b);
      this.places[id] ??= r.points[0];
      return (this.rails[id] = r);
    } finally { this.busy.delete(key); }
  }

  private shape(b: Block): Rail {
    switch (b.type) {
      case "mast": case "tree": case "building": case "anchor": {
        const h = this.val(b, "height");
        const wire = this.mover.get(b.id);
        let at = this.mounted(b, b.mount, "mount").at;
        if (wire) at = this.movedBy(this.byId.get(wire)!, at, h);
        return rail([at, add(at, [0, 0, h])], UP, { base: 0, top: h });
      }
      case "boom": {
        const { at } = this.mounted(b, b.mount, "mount");
        const n = this.val(b, "length"), dir = fromBearing(this.val(b, "heading"));
        const held = this.placeOn(propText(b, "attach"), rail([[0, 0, 0], [n, 0, 0]], dir), b, "attach");
        const start = sub(at, scale(dir, held));
        this.places[b.id] = at;
        return rail([start, add(start, scale(dir, n))], dir);
      }
      case "element": {
        const { at, on, rail: parent } = this.mounted(b, b.mount, "mount");
        const n = this.val(b, "length");
        this.places[b.id] = at;
        const turn = b.mount?.turn ? this.turn(b, b.mount.turn) : 0;
        if (isUpright(b)) {
          const lift = on && (on.type === "boom" ? b.attach !== "base" : b.attach === "center") ? n / 2 : 0; // on a boom it is held in its middle
          const base = sub(at, [0, 0, lift]);
          return rail([base, add(base, [0, 0, n])], UP, { base: 0, top: n, end1: 0, end2: n });
        }
        // On a boom, at right angles to it, and `turn` rolls it about the boom. It starts on the right of someone who looks along the boom, which is the near end in the
        // drawing. Elsewhere, `turn` is the broadside bearing, and it starts on the left of someone who looks that way, which is the left end in the drawing.
        const ahead = on?.type === "boom" ? parent!.axis : fromBearing(turn), up = on?.type === "boom" ? rotate(UP, ahead, turn) : UP, across = on?.type === "boom" ? cross(up, ahead) : cross(ahead, up);
        const droop = this.val(b, "droop"), tail = this.tail(b, n), half = n / 2 - tail;
        const way = { down: scale(up, -1), up, forward: ahead, back: scale(ahead, -1) }[propText(b, "bend")] ?? NOWHERE;
        const arm = (side: number): Vec3 => add(at, add(scale(across, side * half * Math.cos(droop)), [0, 0, -half * Math.sin(droop)]));
        const [a, z] = [arm(-1), arm(1)], tip = (v: Vec3) => (tail ? [add(v, scale(way, tail))] : []);
        return rail([...tip(a), a, ...(droop ? [at] : []), z, ...tip(z)], across, { end1: 0, end2: n, base: 0, top: n }, up);
      }
      case "wire": return this.wireShape(b);
      case "counterpoise": {
        const { at } = this.mounted(b, b.mount, "mount");
        const dir = this.slopeDir(this.val(b, "heading"), this.val(b, "droop"));
        return rail([at, add(at, scale(dir, this.val(b, "length")))], dir, { near: 0, far: this.val(b, "length") });
      }
      case "radials": {
        const { at } = this.mounted(b, b.mount, "mount");
        return rail([at, add(at, [this.val(b, "length"), 0, 0])], [1, 0, 0], { base: 0 });
      }
      case "dish": {
        const { at } = this.mounted(b, b.mount, "mount"), { ahead, below } = focusOf(this.dishOf(b)), axis = toward(this.val(b, "heading"), this.val(b, "tilt"));
        const focus = add(at, add(scale(axis, ahead), scale(above(axis), -below)));
        return rail([at, focus], axis, { focus: dist(at, focus) });
      }
      case "horn": {
        const { at: held, on } = this.mounted(b, b.mount, "mount"), long = hornLength(this.hornOf(b), LIGHT / this.o.designMHz), dish = on?.type === "dish" ? this.places[on.id] : undefined;
        const at = dish ? this.rails[on!.id].points[1] : held; // at the focus, whatever a file says
        const axis = dish ? scale(sub(dish, at), 1 / dist(dish, at)) : toward(this.val(b, "heading"), this.val(b, "tilt")), back = dish ? sub(at, scale(axis, long)) : at;
        this.places[b.id] = at;
        return rail([back, add(back, scale(axis, long))], axis);
      }
      default: throw new Left();
    }
  }

  // ---------- dishes and horns ----------

  private dishOf(b: Block): DishShape {
    return { diameter: this.val(b, "diameter"), focal: propText(b, "focal") ? this.val(b, "focal") : (this.values[`${b.id}.focal`] = +usualFocal(b)), offset: b.kind === "offset", error: this.val(b, "error") };
  }
  private hornOf(b: Block): HornShape {
    switch (propText(b, "kind")) {
      case "known": return { kind: "known", beam: this.val(b, "beam") };
      case "rect": return { kind: "rect", width: this.val(b, "width"), height: this.val(b, "height"), flare: this.val(b, "flare") };
      default: return { kind: "round", diameter: this.val(b, "diameter"), flare: this.val(b, "flare") };
    }
  }

  private outlines(): Compiled["outlines"] {
    return this.p.blocks.flatMap((b) => {
      const r = this.rails[b.id];
      if (!r || (b.type !== "dish" && b.type !== "horn")) return [];
      return [{ block: b.id, lines: b.type === "dish" ? dishLines(this.dishOf(b), r.points[0], r.axis) : hornLines(this.hornOf(b), LIGHT / this.o.designMHz, r.points[0], r.axis, fieldOf(r.axis, propText(b, "polarization") as Aperture["polarization"])) }];
    });
  }

  /** The horn that the radio feeds, with its dish. */
  private aperture(parts: CircuitPart[]): Aperture | undefined {
    const seen = this.fed(parts), reached = (b: Block) => terminalsOf(b, this.p).filter((t) => seen.has(this.find(t.ref))).length;
    const horns = this.p.blocks.filter((b) => b.type === "horn" && this.rails[b.id]), fed = horns.filter((b) => reached(b) === 2), b = fed[0];
    for (const d of this.p.blocks) if (d.type === "dish" && this.rails[d.id] && !horns.some((h) => h.mount?.on === d.id)) {
      const loose = this.p.blocks.find((h) => h.type === "horn" && !h.mount?.on);
      this.issue("warn", "no-feedhorn", `${this.name(d.id)} has no feedhorn, so it does nothing.`, { block: d.id, fixes: [loose ? setPropsFix(`Put ${this.name(loose.id)} at its focus`, loose.id, { mount: { on: d.id, at: "focus" } })
        : { label: "Add a feedhorn", apply: (p) => {
          const { project, id } = addBlock(p, { type: "horn", mount: { on: d.id, at: "focus" } }), line = p.blocks.find((x) => x.type === "feedline" && ["pin", "shield"].every((t) => !this.hasLine(`${x.id}.antenna.${t}`)));
          return line ? connect(project, `${line.id}.antenna`, `${id}.feedpoint`) : project; // the coax that the one before left behind
        } }] });
    }
    if (!b) return undefined;
    if (fed[1]) this.issue("error", "two-antennas", `The radio is connected to ${this.name(b.id)} and to ${this.name(fed[1].id)}. Only one feedhorn can be calculated at a time.`, { block: fed[1].id });
    const wires = this.p.blocks.filter((x) => SPECS[x.type].family === "conductor" && this.rails[x.id]), both = wires.find(reached);
    if (both) this.issue("error", "two-antennas", `The radio is connected to ${this.name(b.id)} and to ${this.name(both.id)}. A feedhorn can't be calculated together with conductors.`, { block: both.id });
    else if (wires.length) this.issue("info", "left-aside", `The radio feeds ${this.name(b.id)}, so ${wires.length > 1 ? "the other antennas aren't" : `${this.name(wires[0].id)} ${this.is(wires[0].id)}n't`} part of the calculation.`, { block: wires[0].id });
    const on = this.byId.get(b.mount?.on ?? ""), dish = on?.type === "dish" ? on : undefined, r = this.rails[(dish ?? b).id], reflector = dish && this.dishOf(dish);
    const at = dish ? r.points[0] : r.points[1], low = at[2] - (reflector ? (reflector.diameter / 2) * Math.hypot(r.axis[0], r.axis[1]) : 0);
    if (this.o.ground.kind !== "free" && low < -1e-6) this.issue("warn", "below-ground", `${this.name((dish ?? b).id)} goes ${this.show(-low)} below ground. Raise it.`, { block: (dish ?? b).id, prop: "mount" });
    return { horn: b.id, ...(dish ? { dish: dish.id, reflector } : {}), feed: this.hornOf(b), at, axis: r.axis, polarization: propText(b, "polarization") as Aperture["polarization"], swr: this.val(b, "swr") };
  }

  private turn(b: Block, text: string) {
    try { return this.text(text, "angle"); } catch (e) {
      if (!(e instanceof FormulaError)) throw e;
      this.issue("error", "bad-value", `${this.name(b.id)}, turned by: ${e.message}`, { block: b.id, prop: "turn" });
      return 0;
    }
  }

  private slopeDir(heading: number, down: number): Vec3 {
    const h = fromBearing(heading);
    return [h[0] * Math.cos(down), h[1] * Math.cos(down), -Math.sin(down)];
  }

  /** How much of each half of an element is bent away. */
  private tail(b: Block, length: number): number {
    if (isUpright(b) || propText(b, "bend") === "none") return 0;
    const n = this.val(b, "bendLength");
    if (n < length / 2 - this.slot / 2) return n;
    this.issue("error", "bad-value", `${this.name(b.id)}, bent length: Both ends together have to be shorter than the element.`, { block: b.id, prop: "bendLength" });
    return length / 4;
  }

  /** Everything of a wire before its last stretch: where it starts, and where it bends. */
  private corners(b: Block): Vec3[] {
    const points = [this.mounted(b, b.from, "from").at, ...(b.via ?? []).map((m, i) => this.mounted(b, m, `via${i}`).at)];
    return points.filter((q, i) => !i || dist(q, points[i - 1]) > this.same);
  }

  private wireShape(b: Block): Rail {
    const before = this.corners(b), from = before[before.length - 1], used = pathLength(before); // the rest is about the last stretch
    let to: Vec3;
    if (isLoop(b)) to = before[0];
    else if (b.to) to = this.mounted(b, b.to, "to").at;
    else {
      const by = setByOf(b), dir = fromBearing(this.val(b, "heading"));
      let flat: number, drop: number;
      if (by === "length+slope") {
        const n = this.remaining(b, used), s = this.val(b, "slope");
        flat = n * Math.cos(s); drop = n * Math.sin(s);
      } else {
        drop = from[2] - this.val(b, "endHeight");
        flat = by === "spacing+height" ? this.val(b, "spacing") : this.reach(b, this.remaining(b, used), drop);
      }
      to = add(from, [dir[0] * flat, dir[1] * flat, -drop]);
    }
    this.places[b.id] = before[0];
    const run = sub(to, from), flat = Math.hypot(run[0], run[1]), length = used + norm(run);
    const inputs = wireInputs(b);
    const work: Record<string, number> = { length, spacing: flat, endHeight: to[2], slope: Math.atan2(-run[2], flat) };
    for (const k in work) if (!inputs.includes(k) || b.to) this.values[`${b.id}.${k}`] = work[k];
    if (length < this.same) {
      this.issue("error", "no-length", `${this.name(b.id)} starts and ends at the same point.`, { block: b.id });
      to = add(from, [0.01, 0, 0]);
    }
    const points = norm(run) < this.same && before.length > 1 ? before : [...before, to];
    return rail(points, scale(run, 1 / (norm(run) || 1)), { near: 0, far: pathLength(points), ...Object.fromEntries(points.slice(1, -1).map((_, i) => [`bend ${i + 1}`, pathLength(points.slice(0, i + 2))])) });
  }

  /** What is left of a wire of a given length after its last bend. */
  private remaining(b: Block, used: number) {
    const n = this.val(b, "length") - used;
    if (n > this.same) return n;
    this.issue("error", "too-short", `${this.name(b.id)} is too short to go around its bends, which takes ${this.show(used)}.`, { block: b.id, prop: "length" });
    return 0.01;
  }

  /** Ground distance covered by a wire of this length that also drops this far. */
  private reach(b: Block, length: number, drop: number) {
    if (length > Math.abs(drop) - this.same) return Math.sqrt(Math.max(0, length * length - drop * drop)); // straight up or down is fine
    this.issue("error", "too-short", `${this.name(b.id)} is too short to reach: its ${b.via?.length ? "last stretch has to change its height" : "ends differ in height"} by ${this.show(Math.abs(drop))}.`, { block: b.id, prop: "length" });
    return 0.01;
  }

  private movedBy(w: Block, stored: Vec3, height: number): Vec3 {
    let before: Vec3[];
    try { before = this.corners(w); } catch (e) { if (e instanceof Left) return stored; throw e; }
    const from = before[before.length - 1], tie = this.placeOn(w.to!.at ?? "top", rail([[0, 0, 0], [0, 0, height]], UP, { base: 0, top: height }), w, "to");
    const drop = from[2] - (stored[2] + tie);
    const flat = setByOf(w) === "spacing" ? this.val(w, "spacing") : this.reach(w, this.remaining(w, pathLength(before)), drop);
    const run: Vec3 = [stored[0] - from[0], stored[1] - from[1], 0], n = norm(run);
    const dir: Vec3 = n > this.same ? scale(run, 1 / n) : [1, 0, 0];
    return [from[0] + dir[0] * flat, from[1] + dir[1] * flat, stored[2]];
  }

  // ---------- conductors ----------

  private find(node: string) { return this.points.find(node); }
  private join(a: string, b: string) { this.points.join(a, b); }

  private connectLines() {
    for (const [a, b] of this.p.wires) {
      const x = terminalsAt(this.p, a), y = terminalsAt(this.p, b);
      if (x.length && x.length === y.length) continue;
      const gone = !x.length ? a : !y.length ? b : null, on = gone ? this.byId.get(gone.split(".")[0]) : undefined;
      this.issue("warn", "bad-line", !gone ? `The connection from ${a} to ${b} is ignored, because only one of them has two sides.`
        : `The connection from ${a} to ${b} is ignored, because ${on ? `${this.name(on.id)} has no “${gone.slice(on.id.length + 1)}”` : `there is no part called “${gone.split(".")[0]}”`}.`, { block: on?.id });
    }
    this.points = this.joined(this.p.wires);
    ({ turned: this.turned, order: this.order } = outward(this.p, this.points));
  }

  /** What these lines join, together with what is joined inside of parts. */
  private joined(lines: [string, string][]): Groups {
    const out = new Groups();
    for (const [a, b] of lines) {
      const x = terminalsAt(this.p, a), y = terminalsAt(this.p, b);
      if (x.length === y.length) x.forEach((n, i) => out.join(n, y[i]));
    }
    for (const b of this.p.blocks) {
      const at = (t: string) => `${b.id}.${t}`;
      if (sharesReturn(b)) out.join(at("antenna.shield"), at("radio.shield"));
      if (isLoop(b) && b.to!.bonded) out.join(at("near"), at("far"));
      if (b.type !== "gamma") continue;
      const tee = propText(b, "kind") === "tee";
      if (!tee) out.join(at("lead"), at("radio.shield"));
      if (propText(b, "series")) continue;
      out.join(at("rod1"), at("radio.pin"));
      if (tee) out.join(at("rod2"), at("radio.shield"));
    }
    return out;
  }

  private terminal(ref: string): Terminal | undefined {
    const b = this.byId.get(ref.split(".")[0]);
    return b && terminalsOf(b, this.p).find((t) => t.ref === ref);
  }

  // ---------- joints ----------

  /** The names of a conductor's two ends, which are those of its terminals. */
  private endNodes(b: Block): [string, string] {
    const [first, last] = endIds(b);
    return [`${b.id}.${first}`, `${b.id}.${last}`];
  }

  /** The electrical point at some place on a conductor, which is divided there if need be. None where a feedpoint or a coil divides it already. */
  private pointOn(b: Block, d: number): string | null {
    const [first, last] = this.endNodes(b), cuts = this.cuts.get(b.id)!;
    if (d < this.same) return first;
    if (d > this.rails[b.id].length - this.same) return last;
    const old = cuts.find((c) => Math.abs(c.d - d) < this.same);
    if (old) return old.left === old.right ? old.left : null;
    const node = `${b.id}.joint${cuts.length}`;
    cuts.push({ d, left: node, right: node });
    return node;
  }

  /**
   * Joins what is connected. A conductor that meets another halfway divides it there either way, so that the engine sees a junction. Where the
   * two are only tied together, they keep different names, and `ports` puts a gap between them.
   */
  private makeJoints() {
    for (const t of this.ties.values()) {
      const b = this.byId.get(t.block)!, on = this.byId.get(t.on)!, r = this.rails[on.id], mine = this.rails[b.id];
      if (!r || !mine || !conducts(b) || !conducts(on)) continue;
      const own = t.key === "from" ? 0 : t.key === "to" ? mine.length : reach(mine.points, t.at);
      const here = add(pointAt(r, t.d), this.aside(on)), there = add(pointAt(mine, own), this.aside(b)), meets = dist(here, there) < this.same;
      if (t.d < 0 || t.d > r.length) continue; // past the end, which has been said
      if (!t.bonded) { if (meets) { this.pointOn(on, t.d); this.pointOn(b, own); } continue; }
      const x = this.pointOn(on, t.d), y = this.pointOn(b, own);
      if (!x || !y) {
        const split = this.name(x ? b.id : on.id), lead = b.type === "wire" || b.type === "counterpoise";
        this.issue(lead ? "warn" : "info", "joint-at-gap", `${this.name(b.id)} meets ${this.name(on.id)} right where ${split} has its feedpoint or a coil, so the two aren't connected there.${lead ? " Draw a line to the side it belongs to." : ""}`, { block: b.id, prop: t.key });
        continue;
      }
      t.joined = true;
      if (meets) this.join(x, y);
      else this.strand(on, [{ a: here, b: there, radius: Math.min(this.val(on, "diameter"), this.val(b, "diameter")) / 2 }], [x, y], "aluminum", "none"); // a clamp
    }
  }

  /** A metal boom takes some inductance from every element that crosses it, connected or not. The second conductor of a folded dipole keeps clear of it. */
  private crossBooms() {
    for (const b of this.p.blocks) {
      const t = this.ties.get(`${b.id}.mount`), mine = this.rails[b.id], rail = t && this.rails[t.on];
      if (!t || !mine || !rail || !onMetalBoom(b, this.p) || isFolded(b, this.p) || t.d < 0 || t.d > rail.length) continue;
      const boom = this.byId.get(t.on)!, wide = this.val(boom, "diameter"), wall = propText(boom, "wall") ? this.val(boom, "wall") : wide / 20, own = reach(mine.points, t.at);
      const henries = takenBy({ boom: wide, wall, element: this.val(b, "diameter"), gap: propText(b, "crosses") === "top" ? this.val(b, "gap") : null, bonded: t.joined, ends: [t.d, rail.length - t.d] });
      if (!(henries > 0)) continue;
      this.crossings.set(b.id, { at: own, henries });
      this.shorter[b.id] = shorterBy(henries, mine.length, this.val(b, "diameter"), LIGHT / this.o.designMHz);
    }
  }

  /**
   * How far a metal support is moved to the side, so that what it only holds doesn't touch it. One that is connected to everything on it stays
   * where it is. Radials connected to a mast go where it goes.
   */
  private aside(b: Block): Vec3 {
    const on = b.type === "radials" && b.mount?.bonded ? this.byId.get(b.mount.on) : b;
    if (!on || (on.type !== "mast" && on.type !== "boom") || on.metal !== true) return NOWHERE;
    const known = this.asides.get(on.id);
    if (known) return known;
    const held = [...this.ties.values()].filter((t) => t.on === on.id && this.rails[t.block]).map((t) => ({ t, b: this.byId.get(t.block)! }));
    let out = NOWHERE;
    if (held.some((h) => !h.t.bonded || !conducts(h.b))) {
      const axis = this.rails[on.id].axis, u: Vec3 = on.type === "boom" ? [0, 0, -1] : scale([-1, 1, 0], Math.SQRT1_2), v = cross(axis, u);
      const rings = this.p.blocks.filter((x) => x.type === "radials" && this.rails[x.id] && held.some((h) => dist(h.t.at, this.rails[x.id].points[0]) < this.same));
      const busy = [...held.flatMap((h) => this.leads(h.t, h.b, axis)), ...rings.flatMap((x) => this.spokes(x)).map((w) => beside(w, axis)).filter((w) => w !== null)];
      const coax = on.type !== "boom" ? [] : this.p.blocks.filter((x) => x.type === "feedline" && propText(x, "outside") === "include" && !isBalanced(x)).flatMap((x) => ["antenna", "radio"].flatMap((side) => leadsTo(this.p, x, side)));
      if (held.some((h) => coax.some((x) => x.id === h.b.id))) busy.push([0, 0, -1]); // it hangs down from there
      // So does a matching part, to its side of the element that it is on.
      const elements = held.filter((h) => h.b.type === "element"), rods = elements.flatMap((h) => this.p.blocks.filter((x) => propSpec(x, "side") && x.mount?.on === h.b.id).map((x) => beside(this.offSide(x, h.b, this.rails[h.b.id], 0), axis)));
      busy.push(...rods.filter((w) => w !== null));
      let room = -1;
      for (let k = 0; k < 48; k++) { // the direction farthest from everything that leads away here
        const way = add(scale(u, Math.cos((k * Math.PI) / 24)), scale(v, Math.sin((k * Math.PI) / 24))), clear = Math.min(Math.PI / 2, ...busy.map((w) => Math.acos(Math.max(-1, Math.min(1, dot(w, way))))));
        if (clear > room + 1e-6) { room = clear; out = way; }
      }
      const thickest = Math.max(...held.map((h) => (propSpec(h.b, "diameter") ? this.val(h.b, "diameter") / 2 : 0)));
      const far = (this.gap + this.val(on, "diameter") / 2 + thickest) / Math.max(0.38, Math.sin(room));
      out = [clean(out[0] * far), clean(out[1] * far), clean(out[2] * far)];
    }
    this.asides.set(on.id, out);
    return out;
  }

  /** Where the first of a set of radials points. Sets on the same base are turned, so that none lies on another. */
  private firstSpoke(b: Block): number {
    const hub = this.rails[b.id].points[0], count = this.val(b, "count"), both = (m: number, n: number): number => (n ? both(n, m % n) : m);
    const others: { count: number; turn: number }[] = [];
    for (const x of this.p.blocks) {
      if (x.id === b.id) break;
      if (x.type === "radials" && this.rails[x.id] && dist(this.rails[x.id].points[0], hub) < this.same) others.push({ count: this.val(x, "count"), turn: this.firstSpoke(x) });
    }
    let best = 0, room = -1;
    for (let k = 0; others.length && k < 96; k++) {
      const turn = ((k / 96) * 2 * Math.PI) / count;
      // The gaps between the spokes of two sets repeat after a full turn divided by the least common multiple of their numbers.
      const clear = Math.min(...others.map((x) => { const step = (2 * Math.PI * both(count, x.count)) / (count * x.count), off = Math.abs(turn - x.turn) % step; return Math.min(off, step - off); }));
      if (clear > room + 1e-9) { room = clear; best = turn; }
    }
    return best;
  }
  private spokes(b: Block): Vec3[] {
    const count = this.val(b, "count"), first = this.firstSpoke(b);
    return Array.from({ length: count }, (_, k) => rotate([1, 0, 0], UP, first + (2 * Math.PI * k) / count));
  }

  /** The directions in which something leads away from the support it is on, seen along that support. */
  private leads(t: Tie, b: Block, axis: Vec3): Vec3[] {
    if (b.type === "radials") return [];
    const r = this.rails[b.id], at = reach(r.points, t.at), step = Math.min(0.5, r.length / 2);
    const ways = [at - step, at + step].filter((d) => d > -this.same && d < r.length + this.same).map((d) => sub(pointAt(r, d), t.at));
    if (b.type === "boom") { const over = cross(axis, r.axis); ways.push(over, scale(over, -1)); } // elements sit across it
    return ways.map((v) => beside(v, axis)).filter((v) => v !== null);
  }

  private conductors(b: Block) {
    const r = this.rails[b.id];
    if (!r || SPECS[b.type].family === "aperture") return;
    if (!conducts(b)) { this.supports.push({ block: b.id, a: r.points[0], b: r.points[1] }); return; }
    const radius = this.val(b, "diameter") / 2;
    if (b.type === "mast" || b.type === "boom") { const off = this.aside(b); this.divide(b, [{ a: add(r.points[0], off), b: add(r.points[1], off), radius }], "aluminum", "none"); return; }
    if (b.type === "radials") { this.radials(b, r, radius); return; }
    this.divide(b, this.pieces(b, r, radius));
    if (isFolded(b, this.p)) this.fold(b, r);
  }

  private strand(b: Block, pieces: Piece[], ends: [string, string], material = propText(b, "material"), insulation = propText(b, "insulation")) {
    if (!pieces.length) return;
    const strand: Strand = { block: b.id, pieces, ends, material, insulation };
    this.strands.push(strand);
    return strand;
  }

  /** Turns a conductor into strands, from one cut to the next. */
  private divide(b: Block, pieces: Piece[], material?: string, insulation?: string) {
    const length = this.rails[b.id].length, [first, last] = this.endNodes(b), cuts = this.cuts.get(b.id)!.sort((x, y) => x.d - y.d), radius = this.val(b, "diameter") / 2;
    const over = this.crossings.get(b.id);
    const put = (from: number, to: number, ends: [string, string]) => {
      const strand = this.strand(b, slice(pieces, from, to), ends, material, insulation);
      if (!strand || !over || over.at < from - this.same || over.at > to + this.same) return;
      const edge = over.at < from + this.same || over.at > to - this.same; // divided right there, so that each side gets half
      strand.boom = { at: Math.min(Math.max(over.at - from, 0), to - from), henries: over.henries / (edge ? 2 : 1) };
    };
    let start = first, from = 0, before: Cut | null = null;
    for (const c of cuts) {
      if (c.d < this.slot && c.left !== c.right) { this.join(start, c.left); start = c.right; continue; }
      if (c.d > length - this.slot && c.left !== c.right) { this.join(c.right, last); put(from, length, [start, c.left]); from = length; continue; }
      const joints = c.left === c.right || before?.left === before?.right;
      if (before && c.d - from < (joints ? radius : this.slot)) {
        const [one, two] = [before, c].flatMap((x) => { const id = x.left.split(".")[0]; return id === b.id ? [] : [id]; }), room = this.show(this.slot); // none for the feedpoint
        if (joints) this.issue("error", "crowded", `Two things meet ${this.name(b.id)} closer together than it is thick. Put them at the same place, or further apart.`, { block: b.id });
        else this.issue("error", "crowded", two ? `${this.name(one)} and ${this.name(two)} are at the same place on ${this.name(b.id)}. Move them at least ${room} apart.`
          : `${this.name(one)} is at the feedpoint of ${this.name(b.id)}. Move it at least ${room} away.`, { block: two ?? one });
      }
      put(from, c.d, [start, c.left]);
      start = c.right; from = c.d; before = c;
    }
    if (from < length) put(from, length, [start, last]);
  }

  /** The second conductor of a folded dipole. It runs beside the first and meets it at both ends. */
  private fold(b: Block, r: Rail) {
    const s = this.val(b, "foldSpacing"), radius = (propText(b, "foldDiameter") ? this.val(b, "foldDiameter") : this.val(b, "diameter")) / 2;
    if (s < radius + this.val(b, "diameter") / 2 + this.touch) this.issue("error", "touching", `The two conductors of ${this.name(b.id)} touch. Move them further apart.`, { block: b.id, prop: "foldSpacing" });
    const up: Vec3 = r.up ?? [1, 0, 0], flat = ["up", "down"].includes(propText(b, "bend")) && !isUpright(b); // beside the bent ends too, not along them
    const off = scale(flat ? cross(r.axis, up) : up, s), path = [r.points[0], ...r.points.map((q) => add(q, off)), r.points[r.points.length - 1]];
    this.strand(b, path.slice(1).map((q, i) => ({ a: path[i], b: q, radius })), this.endNodes(b));
  }

  private tooLong(b: Block, on: Block, room: number, what: string) {
    return room < 5 * this.same ? `There is no room for ${this.name(b.id)} at this place on ${this.name(on.id)}. Move it.` : `${this.name(b.id)} is longer than there is room for on ${this.name(on.id)}. From here, ${what} can be up to ${this.show(room)} long.`;
  }

  /** The conductors of a gamma match: a lead out from what it feeds, a rod along it, and a strap back to it. A T has two rods and no lead. */
  private rod(b: Block) {
    let on: Block;
    try { on = this.mounted(b, b.mount, "mount").on!; } catch (e) { if (e instanceof Left) return; throw e; }
    if (!conducts(on)) {
      this.left.add(b.id);
      this.issue("error", "wooden", `${this.name(b.id)} needs a metal mast to work on.`, { block: b.id, fixes: [setPropFix(`Make ${this.name(on.id)} of metal`, on.id, "metal", true)] });
      return;
    }
    const r = this.rails[on.id], d = this.along[b.id], n = this.val(b, "length"), s = this.val(b, "spacing"), radius = this.val(b, "diameter") / 2, tee = propText(b, "kind") === "tee";
    const room = tee ? Math.min(d, r.length - d) : r.length - d, off = this.aside(on), out = scale(this.offSide(b, on, r, d), s), at = (x: number) => add(pointAt(r, x), off);
    if (n > room + this.same) {
      this.left.add(b.id);
      this.issue("error", "long-rod", this.tooLong(b, on, room, "its rod"), { block: b.id, prop: "length" });
      return;
    }
    const start = add(at(d), out), run = (path: Vec3[], ends: [string, string | null]) => {
      if (!ends[1]) { this.issue("error", "joint-at-gap", `${this.name(b.id)} meets ${this.name(on.id)} right where a coil divides it. Move one of them.`, { block: b.id }); return; }
      this.strand(b, path.slice(1).map((q, i) => ({ a: path[i], b: q, radius })), ends as [string, string], "aluminum", "none");
    };
    const thick = this.val(on, "diameter") / 2, snap = (x: number) => (x < thick ? 0 : x > r.length - thick ? r.length : x); // no slivers at the tips
    const rodTo = (to: number, node: string, x = snap(to)) => run([start, add(at(x), out), at(x)], [`${b.id}.${node}`, this.pointOn(on, x)]);
    if (tee) rodTo(d - n, "rod2"); else run([start, at(d)], [`${b.id}.lead`, this.pointOn(on, d)]);
    rodTo(d + n, "rod1");
    this.places[b.id] = start;
    this.ties.get(`${b.id}.mount`)!.joined = true;
  }

  /**
   * Linear loading: a wire from one side of a gap, along the conductor to where it folds, and back to the other side. The conductor and the two
   * wires are equally far from each other, so that the wires can meet the gap without crossing.
   */
  private folded(b: Block) {
    const on = this.byId.get(b.mount?.on ?? ""), r = on && this.rails[on.id], d = this.along[b.id];
    if (!on || !r || d === undefined || this.left.has(b.id) || !this.cuts.get(on.id)) return;
    const n = this.val(b, "length"), s = this.val(b, "spacing"), radius = this.val(b, "diameter") / 2;
    // The middle of an element that isn't fed carries the most current, as a feedpoint does.
    const fed = this.values[`${on.id}.feed`] ?? (on.type === "element" && !isUpright(on) ? r.length / 2 : fedEnd(on, this.p) === "end" ? r.length : 0);
    const inward = d > fed + this.same ? -1 : 1, way = propText(b, "runs") === "out" ? -inward : inward, room = way < 0 ? d - (fed < d ? fed : 0) : (fed > d ? fed : r.length) - d;
    if (n > room + this.same) {
      this.left.add(b.id);
      this.issue("error", "long-rod", this.tooLong(b, on, room, "it"), { block: b.id, prop: "length" });
      return;
    }
    const a = pointAt(r, d), away = pointAt(r, Math.max(0, Math.min(r.length, d + way * Math.min(n, 0.01)))), axis = scale(sub(away, a), 1 / dist(away, a)), out = this.offSide(b, on, r, d), flat = cross(axis, out);
    const [u, v] = [0.5, -0.5].map((k) => add(scale(out, s * Math.sqrt(3) / 2), scale(flat, s * k))), far = pointAt(r, d + way * n);
    const path = [a, add(a, u), add(far, u), add(far, v), add(a, v), a];
    this.strand(b, path.slice(1).map((q, i) => ({ a: path[i], b: q, radius })), [`${b.id}.p`, `${b.id}.q`], "copper", "none");
  }

  /** Which way a rod stands off from what it runs along. */
  private offSide(b: Block, on: Block, r: Rail, d: number): Vec3 {
    if (on.type === "mast" || (on.type === "element" && isUpright(on))) return fromBearing(this.val(b, "heading"));
    const axis = on.type === "element" ? r.axis : (() => { const by = Math.min(0.01, r.length / 20), v = sub(pointAt(r, Math.min(r.length, d + by)), pointAt(r, Math.max(0, d - by))); return scale(v, 1 / norm(v)); })();
    const up = r.up ?? beside(UP, axis) ?? [1, 0, 0], front = cross(axis, up);
    return { above: up, below: scale(up, -1), front, behind: scale(front, -1) }[propText(b, "side")] ?? up;
  }

  /** Feedpoints and loads split a conductor. Each leaves two ends at the same place. */
  private cutsOn(b: Block, r: Rail): Cut[] {
    const cuts: Cut[] = [];
    if (terminalsOf(b, this.p).some((t) => t.spec.id === "arm1")) {
      const d = this.placeOn(feedPlace(b), r, b, "feed");
      this.values[`${b.id}.feed`] = d;
      if (r.length < 2 * this.slot) {
        const digit = 10 ** (Math.floor(Math.log10(2 * this.slot)) - 1), least = Math.ceil((2 * this.slot) / digit - 1e-9) * digit; // two digits, never rounded down
        this.issue("error", "too-short", `${this.name(b.id)} is too short for its feedpoint. It has to be at least ${this.show(least)} long.`, { block: b.id, prop: "length" });
      } else if (d < this.slot || d > r.length - this.slot) {
        this.issue("error", "feed-off-end", `The feedpoint of ${this.name(b.id)} is at or past its end.`, {
          block: b.id, prop: "feed", fixes: [setPropFix("Feed it at this end", b.id, "feed", endIds(b)[d > r.length / 2 ? 1 : 0]), setPropFix("Feed it at the center", b.id, "feed", "center")],
        });
      }
      const least = Math.min(this.slot * 1.5, r.length / 4);
      cuts.push({ d: Math.min(Math.max(d, least), r.length - least), left: `${b.id}.arm1`, right: `${b.id}.arm2` });
    }
    for (const x of this.p.blocks) {
      if (x.type !== "load" || x.mount?.on !== b.id) continue;
      let d: number;
      try { this.mounted(x, x.mount, "mount"); d = this.along[x.id]; } catch (e) { if (e instanceof Left) continue; throw e; }
      this.places[x.id] = pointAt(r, d);
      if (d < 0 || d > r.length) { this.left.add(x.id); continue; }
      cuts.push({ d, left: `${x.id}.p`, right: `${x.id}.q` });
    }
    return cuts;
  }

  /** Straight pieces along a rail, with stepped tubing when the element has a tube table. */
  private pieces(b: Block, r: Rail, radius: number): Piece[] {
    const whole: Piece[] = r.points.slice(1).map((q, i) => ({ a: r.points[i], b: q, radius }));
    const table = b.type === "element" && !isUpright(b) ? propText(b, "taper").trim() : "";
    if (!table) return whole;
    const steps: { radius: number; until: number }[] = [];
    let until = 0;
    for (const part of table.split(/[,;]/)) {
      const m = /^(.*?)\s*(?:\bx\b|×)\s*(.*)$/.exec(part.trim());
      try {
        const d = this.text(m ? m[1] : part, "length");
        until = m ? until + this.text(m[2], "length") : Infinity;
        if (!(d > 0) || !(until > 0)) throw new FormulaError("Sizes have to be more than zero.");
        steps.push({ radius: d / 2, until });
      } catch (e) {
        if (!(e instanceof FormulaError)) throw e;
        this.issue("error", "bad-value", `${this.name(b.id)}, tube sections: ${e.message}`, { block: b.id, prop: "taper" });
        return whole;
      }
    }
    const mid = r.length / 2;
    const marks = steps.flatMap((s) => (s.until < mid ? [mid - s.until, mid + s.until] : [])).sort((x, y) => x - y);
    const out: Piece[] = [];
    [...marks, r.length].reduce((from, to) => {
      const away = Math.abs((from + to) / 2 - mid);
      const step = steps.find((s) => away < s.until) ?? steps[steps.length - 1];
      for (const q of slice(whole, from, to)) out.push({ ...q, radius: step.radius });
      return to;
    }, 0);
    return out;
  }

  private radials(b: Block, r: Rail, radius: number) {
    const count = this.val(b, "count"), length = this.val(b, "length"), hub = add(r.points[0], this.aside(b));
    const how = propText(b, "placement"), ground = this.o.ground.kind, node = `${b.id}.hub`, low = Math.min(0.05, this.shortest / 20);
    const on = b.mount && this.byId.get(b.mount.on), first = this.firstSpoke(b), out = (flat: number, down: number) => add(hub, rotate([flat, 0, -down], UP, first));
    const put = (path: Vec3[]) => {
      const pieces = path.slice(1).map((q, i) => ({ a: path[i], b: q, radius }));
      this.strands.push({
        block: b.id, pieces, ends: [node, `${b.id}.tip`], material: propText(b, "material"),
        insulation: propText(b, "insulation"), copies: { count, center: hub },
      });
    };
    if (how === "raised" || ground === "free") {
      const s = how === "raised" ? this.val(b, "droop") : 0;
      if (how !== "raised") this.issue("info", "free-radials", `There is no ground in free space, so ${this.name(b.id)} lie flat at the base.`, { block: b.id });
      else if (ground !== "free" && hub[2] < low) {
        this.issue("error", "raised-at-ground", `${this.name(b.id)} are raised, but the base they're on is at ground level.`, {
          block: b.id, prop: "placement",
          fixes: [
            ...(on && (!on.mount || on.mount.on === "ground") ? [this.raiseBase(on)] : []),
            setPropFix("Bury them", b.id, "placement", "buried"),
          ],
        });
      }
      put([hub, out(length * Math.cos(s), length * Math.sin(s))]);
      return;
    }
    if (hub[2] > low) {
      this.issue("error", "buried-high", `${this.name(b.id)} are ${how === "buried" ? "buried" : "on the ground"}, but the base they're on is ${this.show(hub[2])} up.`, {
        block: b.id, prop: "placement", fixes: [setPropFix("Raise the radials too", b.id, "placement", "raised")],
      });
    }
    if (ground === "perfect") {
      this.issue("info", "perfect-radials", `Simulating ${this.name(b.id)} is unnecessary over perfect ground.`, { block: b.id });
      this.grounds.push({ node, at: hub });
      return;
    }
    if (how === "surface") { put([hub, out(length, 0)]); this.surface.push({ block: b.id, at: hub }); return; }
    const depth = this.val(b, "depth"), slope = Math.min(0.3, length / 3), slant = Math.hypot(slope, depth);
    put([hub, out(slope, depth), out(slope + Math.max(length - slant, Math.min(0.01, length / 10)), depth)]);
  }
  private grounds: { node: string; at: Vec3 }[] = [];
  private surface: { block: string; at: Vec3 }[] = [];

  /**
   * How high the center of a conductor is when it lies on the soil: its own radius and insulation. That small a height matters. It is what makes a
   * few long radials on the ground so lossy, which measurements in the field show too.
   */
  private lying(s: Strand): number {
    return Math.max(...s.pieces.map((q) => q.radius)) + (INSULATION[s.insulation]?.thickness ?? 0);
  }

  /** Radials on the ground lie on their insulation, and what meets them there is lifted too, so nothing touches the soil by accident. */
  private liftSurfaceHubs() {
    const done: Vec3[] = [];
    for (const { at } of this.surface) {
      if (done.some((v) => dist(v, at) < this.same)) continue;
      done.push(at);
      const rings = new Set(this.surface.filter((x) => dist(x.at, at) < this.same).map((x) => x.block));
      const height = Math.max(...this.strands.filter((s) => rings.has(s.block)).map((s) => this.lying(s))), lift = height - at[2];
      const move = (v: Vec3): Vec3 => (dist(v, at) < this.same ? [v[0], v[1], height] : v);
      for (const x of this.strands) {
        if (rings.has(x.block)) x.pieces = x.pieces.map((q) => ({ ...q, a: add(q.a, [0, 0, lift]), b: add(q.b, [0, 0, lift]) }));
        else if (x.copies && dist(x.pieces[0].a, at) < this.same) {
          this.issue("error", "mixed-radials", `${this.name(x.block)} are buried, and other radials on the same base lie on the ground. Use the same placement for both.`, { block: x.block, prop: "placement" });
        } else x.pieces = x.pieces.map((q) => ({ ...q, a: move(q.a), b: move(q.b) }));
      }
    }
  }

  /**
   * The engine connects a wire that ends exactly at ground level to the soil, without saying so. Only radials, a ground they
   * stand for, and a metal mast are meant to be connected. Everything else rests on the soil, as high as its own thickness.
   */
  private liftLooseEnds() {
    if (this.o.ground.kind === "free") return;
    const hubs = [...this.strands.filter((s) => s.copies || this.byId.get(s.block)?.type === "mast").map((s) => s.pieces[0].a), ...this.grounds.map((g) => g.at)];
    const free = this.strands.filter((s) => !s.copies && this.byId.get(s.block)?.type !== "mast");
    const heights = new Map(free.map((s) => [s, this.lying(s)])), most = Math.max(0, ...heights.values());
    const ends = free.flatMap((s) => s.pieces.flatMap((q) => [q.a, q.b]).filter((at) => at[2] < most + this.same).map((at) => ({ at, height: heights.get(s)! }))); // nothing higher up can lie on the ground
    // Conductors that meet there stay together, so the thickest one decides.
    const height = (v: Vec3) => Math.max(...ends.filter((e) => dist(e.at, v) < this.same).map((e) => e.height));
    const loose = (v: Vec3) => v[2] > -this.same && v[2] < most && v[2] < height(v) - 1e-9 && !hubs.some((h) => dist(h, v) < this.same);
    const lift = (v: Vec3): Vec3 => (loose(v) ? [v[0], v[1], height(v)] : v), sunk = new Set(free.filter((s) => s.pieces.some((q) => Math.min(q.a[2], q.b[2]) < -this.same)).map((s) => s.block)); // these have a problem of their own
    for (const s of free) {
      if (!s.pieces.some((q) => loose(q.a) || loose(q.b))) continue;
      s.pieces = s.pieces.map((q) => ({ ...q, a: lift(q.a), b: lift(q.b) }));
      if (!sunk.has(s.block)) this.issue("info", "ground-end", `${this.name(s.block)} ${this.many(s.block) ? "reach the ground. They are" : "reaches the ground. It is"} taken as resting on the soil, not connected to it.`, { block: s.block });
    }
  }

  /** Ends that count as one point get exactly the same place. An engine doesn't join them otherwise. */
  private settleEnds() {
    const known = [...this.strands.filter((s) => s.copies).map((s) => s.pieces[0].a), ...this.grounds.map((g) => g.at)];
    const settle = (v: Vec3) => { const at = known.find((x) => dist(x, v) < this.same); if (!at) known.push(v); return at ?? v; };
    for (const s of this.strands) {
      if (s.copies) continue;
      const n = s.pieces.length - 1, a = settle(s.pieces[0].a), b = settle(s.pieces[n].b);
      if (n || a !== b) s.pieces = s.pieces.map((q, i) => ({ ...q, a: i ? q.a : a, b: i < n ? q.b : b }));
    }
  }

  /** The way of a coax to the ground: straight down from the feedpoint, or a little to the side of what is in the way, such as a metal boom. */
  private wayDown(at: Vec3, drop: number): Vec3[] {
    const low = at[2] - drop, straight: Vec3[] = [at, [at[0], at[1], low]], want = this.gap / 2, most = 8 * this.gap;
    const near = this.strands.filter((s) => !s.copies).flatMap((s) => s.pieces).filter((q) => approach(at, straight[1], q.a, q.b).d < most + q.radius + want + COAX.shield);
    const room = (path: Vec3[]) => Math.min(...path.slice(1).flatMap((b, i) => near.map((q) => {
      const p = { a: path[i], b }, meets = i === 0 && this.sharedEnd(p, q);
      return meets ? (meets.along ? 0 : Infinity) : approach(p.a, p.b, q.a, q.b).d - q.radius - COAX.shield;
    })));
    if (room(straight) >= want) return straight;
    for (let s = this.gap; s <= Math.min(most, drop / 2); s *= 2) {
      const ways = Array.from({ length: 16 }, (_, k): Vec3[] => { const x = at[0] + s * Math.cos((k * Math.PI) / 8), y = at[1] + s * Math.sin((k * Math.PI) / 8); return [at, [x, y, at[2] - s], [x, y, low]]; });
      const best = ways.map((path) => ({ path, room: room(path) })).reduce((x, y) => (y.room > x.room + 1e-6 ? y : x));
      if (best.room >= want) return best.path;
    }
    return straight;
  }

  /** Lifts a vertical off the ground, along with whatever holds the wires that are tied to it. */
  private raiseBase(on: Block): Fix {
    const up = this.o.units === "feet" ? "7 ft" : "2 m", by = evaluate(up, "length"), holds = (w: Block) => [w.from, w.to, ...(w.via ?? [])].flatMap((m) => m?.on ?? []);
    const high = new Set(this.p.blocks.filter((w) => w.type === "wire" && holds(w).includes(on.id)).flatMap(holds).filter((id) => id !== on.id && isPost(this.byId.get(id)?.type ?? "wire")));
    const heights = [...high].map((id): [string, string] => [id, toInput(this.val(this.byId.get(id)!, "height") + by, "length", this.o.units)]);
    return { label: `Raise the base to ${this.show(by).replace(/\.0+(?=\D|$)/, "")}`, apply: (p) => heights.reduce((q, [id, height]) => updateBlock(q, id, { height }), updateBlock(p, on.id, { mount: { on: "ground", ...on.mount, offset: [on.mount?.offset?.[0] ?? "0 m", on.mount?.offset?.[1] ?? "0 m", up] } })) };
  }

  /** The outside of a coax shield, from the feedpoint to the ground. */
  private shield(b: Block) {
    const at = this.locate(b);
    if (at) this.places[b.id] = at;
    const chokes = this.p.blocks.filter((x) => x.type === "choke" && x.mount?.on === b.id);
    for (const c of chokes) this.along[c.id] = this.placeOn(c.mount!.at ?? "0.3 m", rail([[0, 0, 0], [this.val(b, "length"), 0, 0]], UP), c, "mount");
    const [pin, shield] = this.side(b, "antenna"), floor = this.o.ground.kind === "free" ? -Infinity : COAX.shield + COAX.jacket; // its jacket keeps it off the soil
    const length = this.val(b, "length"), drop = at ? Math.min(length, at[2] - floor) : 0, hangs = drop >= 0.1;
    if (propText(b, "outside") !== "include" || isBalanced(b)) {
      // Something between the coax and the antenna feeds a conductor with one side, and its return is on this shield, where nothing else is.
      const node = this.find(shield), returns = this.p.blocks.some((x) => {
        if (x.type === "feedline" || !TWO_SIDED.includes(x.type)) return false;
        const theirs = this.side(x, "antenna");
        return theirs.some((t) => this.hasLine(t) && this.find(t) === node) && theirs.some((t) => this.find(t) !== node && this.reachesConductor(t)) && !theirs.some((t) => this.find(t) === this.find(pin));
      });
      if (returns && !this.reachesConductor(shield)) {
        this.issue("error", "shield-ignored", `The shield of ${this.name(b.id)} is used as a return path, but its outside is set to be ignored.`, { block: b.id, prop: "outside", fixes: isBalanced(b) ? [] : [includeShieldFix(b.id)] });
      }
      for (const c of chokes) {
        this.issue("info", "idle-choke", isBalanced(b) ? `${this.name(c.id)} does nothing on ${this.name(b.id)}. It works on the outside of a coax.` : `${this.name(c.id)} has no effect while the outside of the coax is ignored.`,
          { block: c.id, fixes: isBalanced(b) || !hangs || this.along[c.id] > drop - 0.02 ? [] : [includeShieldFix(b.id)] }); // below that, it would still do nothing
      }
      return;
    }
    if (!at) return;
    if (!hangs) {
      if (at[2] - floor < 0.1) this.issue("info", "no-drop", `The outside of ${this.name(b.id)} isn't included, because the feedpoint is at ground level.`, { block: b.id });
      return;
    }
    if (length > drop + 0.5) this.issue("info", "coax-rest", `${this.name(b.id)} drops ${this.show(drop)} straight down. The other ${this.show(length - drop)} counts for loss, but not as a wire.`, { block: b.id });
    const path = this.wayDown(at, drop), r = rail(path, [0, 0, -1]);
    this.rails[b.id] = r;
    const cuts: Cut[] = [];
    for (const c of chokes) {
      const d = this.along[c.id];
      this.places[c.id] = pointAt(r, Math.min(d, r.length));
      if (d > r.length - 0.02) { this.issue("warn", "choke-past", `${this.name(c.id)} is beyond the part of the coax that is modeled, so it does nothing.`, { block: c.id }); this.left.add(c.id); continue; }
      cuts.push({ d, left: `${c.id}.p`, right: `${c.id}.q` });
    }
    cuts.sort((x, y) => x.d - y.d);
    const apart = cuts.length && !this.reachesConductor(shield) ? this.p.blocks.find((x) => x.type === "transformer" && !sharesReturn(x) && this.side(x, "radio").some((t) => this.find(t) === this.find(shield))) : undefined;
    if (apart) for (const c of chokes.filter((x) => !this.left.has(x.id))) this.issue("info", "isolated-choke", `${this.name(apart.id)} already keeps current off the outside of ${this.name(b.id)}, so ${this.name(c.id)} changes very little.`, { block: c.id });
    const whole = path.slice(1).map((q, i) => ({ a: path[i], b: q, radius: COAX.shield }));
    let start = shield, from = 0;
    for (const [i, c] of cuts.entries()) {
      if (c.d < 0.02) { this.join(start, c.left); start = c.right; continue; }
      const [one, two] = [cuts[i - 1], c].map((x) => x?.left.split(".")[0]);
      if (c.d - from < 0.02) this.issue("error", "crowded", `${this.name(one)} and ${this.name(two)} are at the same place on ${this.name(b.id)}. Move them at least ${this.show(0.02)} apart.`, { block: two });
      this.strand(b, slice(whole, from, c.d), [start, c.left], "copper", "none");
      start = c.right; from = c.d;
    }
    this.strand(b, slice(whole, from, r.length), [start, `${b.id}.bottom`], "copper", "none");
  }

  /** The two terminals of a feed part that face the antenna, or the radio. For a part that is connected the other way around, those have the opposite name. */
  private side(b: Block, toward: "antenna" | "radio"): [string, string] {
    return sideOf(b.id, b.type === "stub" ? "across" : !this.turned.has(b.id) ? toward : toward === "antenna" ? "radio" : "antenna");
  }

  /** Feed blocks sit where they are connected: straight to a conductor, or through a transformer or something else that matches. */
  private locate(b: Block, seen = new Set<string>()): Vec3 | null {
    if (seen.has(b.id)) return null;
    seen.add(b.id);
    if (b.type === "gamma") return this.places[b.id] ?? null;
    const roots = this.side(b, "antenna").map((n) => this.find(n));
    for (const root of roots) for (const e of this.ends()) if (this.find(e.node) === root) return e.at;
    for (const h of this.p.blocks) if (h.type === "horn" && this.places[h.id] && terminalsOf(h, this.p).some((t) => roots.includes(this.find(t.ref)))) return this.places[h.id];
    for (const t of this.p.blocks) {
      if (!["transformer", "network", "tuner", "gamma"].includes(t.type) || t.id === b.id) continue;
      if (this.side(t, "radio").some((n) => roots.includes(this.find(n)))) {
        const at = this.locate(t, seen);
        if (at) return at;
      }
    }
    return null;
  }

  /** Whether a terminal is electrically at the end of some conductor. */
  private reachesConductor(ref: string) { const root = this.find(ref); return this.ends().some((e) => this.find(e.node) === root); }

  private ends() {
    const out: { strand: number; end: 0 | 1; node: string; at: Vec3; ring: boolean }[] = [];
    this.strands.forEach((s, i) => {
      out.push({ strand: i, end: 0, node: s.ends[0], at: s.pieces[0].a, ring: !!s.copies });
      if (!s.copies) out.push({ strand: i, end: 1, node: s.ends[1], at: s.pieces[s.pieces.length - 1].b, ring: false });
    });
    for (const g of this.grounds) out.push({ strand: -1, end: 0, node: g.node, at: g.at, ring: true });
    return out;
  }

  /**
   * Conductors that end at the same place are joined there by the engine, so each electrically separate one gets a port:
   * the gap between it and the rest. Things merely tied to the same support get an open port, which keeps them apart.
   */
  private ports(): Port[] {
    const ends = this.ends(), done = new Set<number>(), ports: Port[] = [];
    ends.forEach((e, i) => {
      if (done.has(i)) return;
      const here = ends.map((x, j) => ({ ...x, j, root: this.find(x.node) })).filter((x) => !done.has(x.j) && dist(x.at, e.at) < this.same);
      here.forEach((x) => done.add(x.j));
      const roots = [...new Set(here.map((x) => x.root))];
      if (roots.length < 2) return;
      const weight = (root: string) => here.reduce((s, x) => s + (x.root === root ? (x.ring ? 100 : 1) : 0), 0);
      const ref = roots.reduce((best, r) => (weight(r) >= weight(best) ? r : best));
      for (const x of here) {
        if (x.root === ref) continue;
        if (x.ring) {
          this.issue("error", "two-hubs", `Two sets of radials meet at one point without being connected. Connect them, or move one.`, { block: this.strands[x.strand]?.block });
          continue;
        }
        ports.push({ strand: x.strand, end: x.end, node: x.root, ref });
      }
      // The end of a conductor that meets another one, with no line between them, is often an oversight.
      const type = (n: string) => this.byId.get(n.split(".")[0])?.type, isEnd = (n: string) => { const t = this.terminal(n); return !!t && !t.spec.plug; };
      const unused = (n: string) => ["radials", "counterpoise"].includes(type(n)!) && !this.hasLine(n); // these say themselves that nothing is connected to them
      const loose = here.filter((x) => isEnd(x.node) && !this.terminal(x.node)!.spec.required && !this.hasLine(x.node) && !unused(x.node)), free = loose.find((x) => type(x.node) === "wire") ?? loose[0];
      const met = (x: (typeof here)[number]) => here.some((y) => y !== free && y.root === free?.root && y.node.split(".")[0] === x.node.split(".")[0]); // connected at the other end of a loop, say
      const other = free && here.find((x) => x.root !== free.root && !met(x) && !unused(x.node) && !this.across(free.root, x.root) && (/\.joint\d+$/.test(x.node) || isEnd(x.node)));
      if (free && other) {
        const [mine, its] = [free, other].map((x) => x.node.split(".")[0]);
        const tie = [...this.ties.values()].find((t) => dist(t.at, e.at) < 3 * this.slot && ((t.block === mine && t.on === its) || (t.block === its && t.on === mine)));
        if (mine === its) this.issue("warn", "open-loop", `The two ends of ${this.name(mine)} meet, but they aren't connected, so it isn't a closed loop.`, { block: mine, terminal: free.node, fixes: isLoop(this.byId.get(mine)!) ? [bondFix("Close the loop", mine, "to")] : [connectFix("Connect them", free.node, other.node)] });
        else this.issue("info", "not-joined", tie ? `${this.name(tie.block)} ${this.is(tie.block)} tied to ${this.name(tie.on)}, but the two aren't connected.` : `${this.name(mine)} and ${this.name(its)} end at the same point, but they aren't connected.`,
          { block: mine, terminal: free.node, fixes: tie ? [bondFix("Connect them", tie.block, tie.key)] : /joint/.test(other.node) ? [] : [connectFix("Connect them", free.node, other.node)] });
      }
    });
    return ports;
  }

  // ---------- circuit ----------

  private hasLine(ref: string) {
    return this.p.wires.some((w) => w.some((t) => terminalsAt(this.p, t).includes(ref)) && w.every((t) => terminalsAt(this.p, t).length));
  }

  private circuit(): CircuitPart[] {
    const parts: CircuitPart[] = [], n = (s: string) => this.find(s), turned = (b: Block) => (this.turned.has(b.id) ? { turned: true } : {});
    for (const b of this.p.blocks) {
      if (SPECS[b.type].family !== "feed" || this.left.has(b.id)) continue;
      const terms = terminalsOf(b, this.p);
      if (terms.length && b.type !== "gamma" && !terms.some((t) => this.hasLine(t.ref))) {
        const fed = b.type === "stub" ? this.p.blocks.filter((x) => !this.left.has(x.id) && plugOf(x, this.p, "feedpoint")) : []; // a hairpin goes across the only feedpoint there is
        if (b.type !== "radio") this.issue("warn", "loose", `${this.name(b.id)} isn't connected to anything, so it is left out.`, { block: b.id, fixes: fed.length === 1 ? [plugFix(`Connect to ${this.name(fed[0].id)}`, `${b.id}.across`, `${fed[0].id}.feedpoint`)] : [] });
        continue;
      }
      if (terms.length) { const at = this.locate(b); if (at) this.places[b.id] = at; }
      switch (b.type) {
        case "transformer": {
          const [x, y] = propText(b, "ratio").split(":").map(Number);
          parts.push({ kind: "transformer", block: b.id, a: n(`${b.id}.antenna.pin`), b: n(`${b.id}.antenna.shield`), hot: n(`${b.id}.radio.pin`), ret: n(`${b.id}.radio.shield`), ratio: x / y || 1, lossDb: this.val(b, "loss"), ...turned(b) });
          break;
        }
        case "feedline":
          parts.push({ kind: "line", block: b.id, near: [n(`${b.id}.antenna.pin`), n(`${b.id}.antenna.shield`)], far: [n(`${b.id}.radio.pin`), n(`${b.id}.radio.shield`)], cable: propText(b, "cable"), length: this.val(b, "length"), ...turned(b) });
          break;
        case "load": {
          if (!b.mount?.on || !this.places[b.id]) { this.issue("warn", "unmounted", `${this.name(b.id)} isn't on a conductor, so it is left out.`, { block: b.id }); break; }
          if (b.kind === "linear") break; // conductors, not a circuit
          parts.push({ kind: "load", block: b.id, p: n(`${b.id}.p`), q: n(`${b.id}.q`), load: this.loadOf(b), prop: { capacitor: "capacitance", resistor: "resistance" }[propText(b, "kind")] ?? "inductance" });
          break;
        }
        case "gamma": {
          const put = (p: string, q: string, key: string) => { if (propText(b, key)) parts.push({ kind: "load", block: b.id, p: n(`${b.id}.${p}`), q: n(`${b.id}.${q}`), load: { kind: "capacitor", c: this.val(b, key) }, prop: key }); };
          put("radio.pin", "rod1", "series");
          if (propText(b, "kind") === "tee") put("radio.shield", "rod2", "series");
          if (propText(b, "kind") === "omega") put("rod1", "lead", "shunt");
          break;
        }
        case "stub": parts.push({ kind: "load", block: b.id, p: n(`${b.id}.across.pin`), q: n(`${b.id}.across.shield`), load: this.loadOf(b), prop: { coil: "inductance", capacitor: "capacitance" }[propText(b, "kind")] ?? "length" }); break;
        case "network": {
          const coil: LoadSpec = { kind: "coil", l: this.val(b, "inductance"), q: this.val(b, "q") }, capacitor: LoadSpec = { kind: "capacitor", c: this.val(b, "capacitance") };
          const [series, across] = propText(b, "kind") === "highpass" ? [capacitor, coil] : [coil, capacitor], from = (x: LoadSpec) => (x === coil ? "inductance" : "capacitance");
          parts.push({ kind: "load", block: b.id, p: n(`${b.id}.antenna.pin`), q: n(`${b.id}.radio.pin`), load: series, prop: from(series), ret: n(`${b.id}.antenna.shield`), ...turned(b) });
          parts.push({ kind: "load", block: b.id, p: n(`${b.id}.${propText(b, "across") === "line" ? "radio.pin" : "antenna.pin"}`), q: n(`${b.id}.antenna.shield`), load: across, prop: from(across) });
          break;
        }
        case "tuner":
          parts.push({ kind: "tuner", block: b.id, a: n(`${b.id}.antenna.pin`), hot: n(`${b.id}.radio.pin`), ret: n(`${b.id}.radio.shield`), l: this.val(b, "inductance"), c: this.val(b, "capacitance"), q: this.val(b, "q") });
          break;
        case "choke":
          if (!b.mount?.on || this.byId.get(b.mount.on)?.type !== "feedline") this.issue("warn", "unmounted", `${this.name(b.id)} isn't on a feedline, so it is left out.`, { block: b.id });
          else if (this.places[b.id]) {
            const choke = chokeSpec(b, (key) => this.val(b, key));
            parts.push({ kind: "load", block: b.id, p: n(`${b.id}.p`), q: n(`${b.id}.q`), load: choke ? { kind: "choke", choke } : { kind: "resistor", r: this.val(b, "impedance") } });
          }
          break;
        case "radio":
          parts.push({ kind: "source", block: b.id, hot: n(`${b.id}.antenna.pin`), ret: n(`${b.id}.antenna.shield`), power: this.val(b, "power"), z0: this.val(b, "impedance") });
          break;
      }
    }
    return parts;
  }

  /** What a coil, trap, or stub is as a circuit. */
  private loadOf(b: Block): LoadSpec {
    switch (propText(b, "kind")) {
      case "capacitor": return { kind: "capacitor", c: this.val(b, "capacitance") };
      case "trap": return { kind: "trap", l: this.val(b, "inductance"), q: this.val(b, "q"), c: this.val(b, "capacitance") };
      case "resistor": return { kind: "resistor", r: this.val(b, "resistance") };
      case "shorted": case "open": return { kind: "stub", line: propText(b, "cable"), length: this.val(b, "length"), open: b.kind === "open" };
      case "hairpin": {
        const s = this.val(b, "spacing"), d = this.val(b, "diameter");
        if (s < d * 1.02) this.issue("error", "touching", `The two sides of ${this.name(b.id)} touch. Move them further apart.`, { block: b.id, prop: "spacing" });
        return { kind: "stub", line: pairOf(Math.max(s, d * 1.02), d), length: this.val(b, "length"), open: false };
      }
      default: return { kind: "coil", l: this.val(b, "inductance"), q: this.val(b, "q") };
    }
  }

  private checkTerminals(ports: Port[], parts: CircuitPart[]) {
    const radios = this.p.blocks.filter((b) => b.type === "radio");
    const conductors = this.p.blocks.some((b) => SPECS[b.type].family === "conductor" || b.type === "horn" || (conducts(b) && isMatched(b, this.p))); // a metal tower with a gamma match is one, also without radials
    const ends = this.ends();
    if (!conductors) { this.issue("info", "empty", `Add something that radiates: ${this.p.blocks.some((b) => b.type === "dish") ? "a feedhorn" : "an element or a wire"}.`); return; }
    if (radios.length > 1) this.issue("error", "two-radios", "There can only be one radio.", { block: radios[1].id, fixes: radios.slice(1, 3).map((r) => ({ label: `Remove ${this.name(r.id)}`, apply: (p: Project) => removeBlock(p, r.id) })) });
    const { found, covered } = gaps({
      p: this.p, units: this.o.units, left: this.left, name: (id) => this.name(id), hasLine: (t) => this.hasLine(t), reaches: (t) => this.reachesConductor(t), together: (a, b) => this.together(a, b),
      antennaSide: (b) => this.side(b, "antenna"), heightOf: (id) => this.places[id]?.[2], returnFor: (hot, open, b) => this.returnFor(hot, open, b), returnOf: (open, b) => this.returnOf(open, b),
    });
    for (const { level, code, message, ...more } of found) this.issue(level, code, message, more);
    // Where a line to a feed part is missing at a conductor, that is all there is to say about its ends.
    const said = new Set([...covered].map((t) => t.split(".")[0]));
    this.issues = this.issues.filter((x) => !(["not-joined", "open-loop"].includes(x.code) && said.has(x.block!)));

    this.checkSides();
    // A line has no length. Both sides of a feedpoint have to be in the same place, or a radiating lead would be left out.
    const at = (node: string) => ends.filter((e) => this.find(e.node) === this.find(node));
    for (const { b, both } of this.connectors()) {
      if (SPECS[b.type].family !== "feed" || b.type === "gamma") continue;
      const [x, y] = both.map(at);
      if (!x.length || !y.length || x.some((e) => y.some((f) => dist(e.at, f.at) < this.same))) continue;
      this.issue("error", "apart", `The two sides of ${this.name(b.id)} connect to points ${this.show(dist(x[0].at, y[0].at))} apart. Lines here have no length, so move one part to the other or add a wire.`, { block: b.id });
    }
    const roots = new Map<string, { at: Vec3; block?: string; told: Vec3[] }>();
    for (const e of ends) {
      const r = this.find(e.node), first = roots.get(r), block = this.strands[e.strand]?.block;
      if (!first) { roots.set(r, { at: e.at, block, told: [e.at] }); continue; }
      if (first.told.some((q) => dist(q, e.at) <= this.same)) continue; // several ends at one place are one problem
      first.told.push(e.at);
      const d = dist(first.at, e.at), where = first.block && block ? (first.block === block ? `two points of ${this.name(block)}` : `points on ${this.name(first.block)} and ${this.name(block)}`) : "two points";
      this.issue("error", "apart", `A line joins ${where} that are ${this.show(d)} apart. Lines have no length and don't radiate. Add a wire between them instead.`, { block });
    }
    if (!this.issues.some((i) => i.level === "error") && !this.reaches(ports, parts)) {
      const out = this.p.blocks.find((b) => this.left.has(b.id) && (["conductor", "aperture"].includes(SPECS[b.type].family) || b.type === "gamma") && terminalsOf(b, this.p).some((t) => this.hasLine(t.ref)));
      this.issue("error", "not-driven", `The radio isn't connected through to the antenna${out ? `, because ${this.name(out.id)} ${this.is(out.id)} left out` : ""}.`, { block: radios[0]?.id, fixes: [] });
    }
  }

  /** Every connector and feedpoint, with its two terminals. */
  private connectors(): { b: Block; both: [string, string]; at: string }[] {
    return this.p.blocks.flatMap((b) => (this.left.has(b.id) ? [] : [...new Map(terminalsOf(b, this.p).flatMap((t) => (t.spec.plug ? [[t.spec.plug.id, t.spec.plug.label] as const] : [])))].flatMap(([id, label]) => {
      const both = plugOf(b, this.p, id);
      return both ? [{ b, both, at: TWO_SIDED.includes(b.type) ? ` at its ${label.toLowerCase()}` : "" }] : [];
    })));
  }

  /** Whether two nodes are the two sides of one feedpoint or connector. Joining them would short it. */
  private across(a: string, b: string): boolean {
    return this.connectors().some(({ both }) => { const [x, y] = both.map((t) => this.find(t)); return (x === a && y === b) || (x === b && y === a); });
  }

  /** Connections that short something, go past a part, or go through it the wrong way. All of them can be calculated, but nobody wants them. */
  private checkSides() {
    const short = new Set<string>(), sided = this.connectors(), said = (ref: string) => this.terminal(ref)!.spec.short;
    const named = (ref: string) => { const t = said(ref); return `${/\d$/.test(t) ? t : t === "hot" || t === "return" ? `the ${t} terminal` : `the ${t}`} of ${this.name(ref.split(".")[0])}`; };
    for (const { b, both: [x, y], at } of [...sided.filter((s) => s.b.type !== "stub"), ...sided.filter((s) => s.b.type === "stub")]) { // a stub that is shorted along with the rest needs no message of its own
      const node = this.find(x);
      if (node !== this.find(y) || short.has(node)) continue;
      const lines = this.p.wires.filter((w) => w.some((t) => terminalsAt(this.p, t).some((r) => this.find(r) === node)));
      if (lines.every((w) => w.every((t) => t === x || t === y)) && b.type !== "stub") continue; // joined on purpose, such as at the end of a shorted piece of coax
      const line = lines.slice(-50).findLast((w) => { const g = this.joined(this.p.wires.filter((q) => q !== w)); return g.find(x) !== g.find(y); }), loop = this.p.blocks.find((q) => isLoop(q) && q.to!.bonded && this.find(`${q.id}.near`) === node);
      const fixes = line && line.every((t) => this.terminal(t)) ? [{ label: `Remove the line from ${named(line[0])} to ${named(line[1])}`, apply: (p: Project) => removeLine(p, ...line) }] : loop ? [setPropsFix(`Open ${this.name(loop.id)} at its start`, loop.id, { to: { on: loop.id, at: loop.to!.at } })] : [];
      if (b.type === "stub") { this.issue("warn", "shorted", `Both sides of ${this.name(b.id)} are connected to the same point, so it does nothing.`, { block: b.id, fixes }); continue; }
      short.add(node);
      this.issue("error", "shorted", `${said(x)[0].toUpperCase()}${said(x).slice(1)} and ${said(y)} of ${this.name(b.id)} are connected to each other${at}, which is a short circuit.`, { block: b.id, fixes });
    }
    for (const b of this.p.blocks) {
      if (!TWO_SIDED.includes(b.type) || this.left.has(b.id)) continue;
      const [near, far] = (["antenna", "radio"] as const).map((s) => this.side(b, s).map((t) => this.find(t)));
      if (near[0] !== near[1] && near.every((n) => far.includes(n))) this.issue("error", "bypassed", `Both sides of ${this.name(b.id)} are connected to the same two points, so it is bypassed.`, { block: b.id });
      if (!this.turned.has(b.id) || b.type === "feedline") continue; // a cable works both ways
      const fixes = [{ label: "Turn it around", apply: (p: Project) => turnAround(p, b.id) }];
      if (b.type === "tuner") this.issue("error", "turned", `${this.name(b.id)} is the wrong way around: its antenna side leads to the radio.`, { block: b.id, fixes });
      else if (b.type === "network" || propText(b, "ratio") !== "1:1") this.issue("info", "turned", `${this.name(b.id)} is the other way around: its antenna side leads to the radio${b.type === "transformer" ? ", so its ratio works backward" : ""}.`, { block: b.id, fixes });
    }
  }

  /** Every point that the circuit leads to from the radio. */
  private fed(parts: CircuitPart[]): Set<string> {
    const src = parts.find((x) => x.kind === "source"), seen = new Set(src ? [src.hot, src.ret] : []);
    for (let grew = true; grew;) {
      grew = false;
      for (const x of parts) {
        const nodes = x.kind === "transformer" ? [x.a, x.b, x.hot, x.ret] : x.kind === "line" ? [...x.near, ...x.far] : x.kind === "load" ? [x.p, x.q] : x.kind === "tuner" ? [x.a, x.hot, x.ret] : []; // a coil at the base is on the way
        if (nodes.some((n) => seen.has(n)) && nodes.some((n) => !seen.has(n))) { nodes.forEach((n) => seen.add(n)); grew = true; }
      }
    }
    return seen;
  }
  /** Whether the radio is connected through to a port. */
  private reaches(ports: Port[], parts: CircuitPart[]) {
    const seen = this.fed(parts);
    // Ports at one junction share a reference, which may be a bystander tied to the same support.
    const junctions = new Map<string, Set<string>>();
    for (const q of ports) junctions.set(q.ref, (junctions.get(q.ref) ?? new Set([q.ref])).add(q.node));
    return [...junctions.values()].some((nodes) => [...nodes].filter((n) => seen.has(n)).length > 1);
  }

  // ---------- wording ----------

  /** Radials are the only part whose name is a plural. */
  private many(id: string) { return this.byId.get(id)?.type === "radials"; }
  private is(id: string) { return this.many(id) ? "are" : "is"; }
  private itIs(id: string) { return this.many(id) ? "they are" : "it is"; }

  // ---------- fixes ----------

  /** Conductor ends electrically at this point, as `block` plus a place on it that a new part can be mounted at. */
  private endAt(node: string) {
    const e = this.ends().find((x) => x.strand >= 0 && this.find(x.node) === this.find(node));
    if (!e) return null;
    const s = this.strands[e.strand], b = this.byId.get(s.block)!, last = s.pieces[s.pieces.length - 1];
    const away = e.end === 0 ? sub(s.pieces[0].b, s.pieces[0].a) : sub(last.a, last.b);
    return { block: b, at: endIds(b)[e.end], away, height: e.at[2] };
  }

  /** For an open return terminal: what is already there for this purpose, but not connected, or parts to add. */
  private returnFor(hot: string, open: string, b: Block): { to?: string; fixes: Fix[] } {
    const e = this.endAt(hot), fixes: Fix[] = [];
    const idle = e && this.p.blocks.filter((x) => ["radials", "counterpoise", "wire"].includes(x.type) && (x !== e.block || isLoop(x)) && !this.left.has(x.id) && !plugOf(x, this.p, "feedpoint")).flatMap((x) => {
      const t = terminalsOf(x, this.p).find((q) => this.find(q.ref) !== this.find(hot) && (!this.hasLine(q.ref) || onlyRadials(this.p, q.ref)) && this.together(hot, q.ref));
      return t ? [{ x, ref: t.ref }] : [];
    }).sort((x, y) => Number(x.x.type === "wire") - Number(y.x.type === "wire"))[0];
    if (idle) return { to: idle.ref, fixes: [connectFix(`Connect to ${this.name(idle.x.id)}`, open, idle.ref)] };
    if (e && (e.block.type === "element" || e.block.type === "wire")) {
      const lam = LIGHT / this.o.designMHz;
      if (e.block.type === "element" && e.at === "base") fixes.push(addRadialsFix(e.block.id, open, e.height > 0.05 ? "raised" : "buried", lam, this.o.units));
      else if (e.height > 0.3) fixes.push(addCounterpoiseFix(e.block.id, e.at, open, toBearing(scale(e.away, -1)), e.height, lam, this.o.units));
    }
    if (b.type !== "feedline") {
      const line = this.p.blocks.find((x) => x.type === "feedline" && !isBalanced(x) && this.find(this.side(x, "antenna")[1]) === this.find(this.side(b, "radio")[1]));
      if (line && (!e || e.height > 0.3)) fixes.push(connectFix("Use the coax shield", open, this.side(line, "antenna")[1], line.id));
    }
    return { fixes };
  }

  /** Whether conductors end in the same place at these two, so that a line can join them. */
  private together(a: string, b: string) {
    const ends = this.ends(), at = (t: string) => ends.filter((e) => this.find(e.node) === this.find(t));
    return at(a).some((x) => at(b).some((y) => dist(x.at, y.at) < this.same));
  }

  /** For radials or a counterpoise that nothing is connected to: the part that needs them, or what they are tied to. */
  private returnOf(terminal: string, b: Block): Fix[] {
    for (const x of this.p.blocks) {
      const [live, back] = this.side(x, "antenna");
      if (TWO_SIDED.includes(x.type) && this.hasLine(live) && !this.hasLine(back) && this.together(live, terminal)) return [connectFix(`Connect to ${this.name(x.id)}`, terminal, back)];
    }
    const tie = b.type === "radials" ? this.ties.get(`${b.id}.mount`) : undefined; // under a tower that is fed further up
    return tie && conducts(this.byId.get(tie.on)!) ? [bondFix(`Connect to ${this.name(tie.on)}`, b.id, "mount")] : [];
  }

  // ---------- geometry checks ----------

  /** Whether one of two parts holds the other, also through something in between, such as a wire that carries a counterpoise. */
  private isHeld(a: string, b: string) {
    const holds = (x: string, y: string) => { const all = new Set([y]); for (const id of all) for (const t of this.ties.values()) if (t.block === id) all.add(t.on); return all.has(x); };
    return holds(a, b) || holds(b, a);
  }

  /** For a wire that only its slope takes into the ground: its far end at a height where nobody walks into it. */
  private higherEnd(id: string): Fix[] {
    const b = this.byId.get(id)!, points = this.rails[id]?.points ?? [], before = points.slice(0, -1).map((q) => q[2]);
    if (b.type !== "wire" || b.to || setByOf(b) !== "length+slope" || Math.min(...before) < this.same) return [];
    const up = Math.min(this.o.units === "feet" ? 6 * FEET : 2, before[before.length - 1] / 2);
    return [setPropsFix(`Raise its far end to ${this.show(up)}`, id, { setBy: "length+height", endHeight: toInput(up, "length", this.o.units) })];
  }

  private checkGeometry() {
    const real = this.o.ground.kind !== "free";
    for (const id of new Set(this.strands.map((s) => s.block))) {
      const own = this.strands.filter((s) => s.block === id).flatMap((s) => s.pieces);
      if (own.reduce((n, q) => n + dist(q.a, q.b), 0) < 2 * Math.max(...own.map((q) => q.radius))) {
        this.issue("error", "thick", `${this.name(id)} ${this.many(id) ? "are thicker than they are" : "is thicker than it is"} long.`, { block: id, prop: "diameter" });
      }
    }
    for (const id of real ? new Set(this.strands.filter((s) => !s.copies).map((s) => s.block)) : []) {
      const own = this.strands.filter((s) => s.block === id && !s.copies).flatMap((s) => s.pieces), low = Math.min(...own.flatMap((q) => [q.a[2], q.b[2]])), many = this.many(id);
      if (low < -1e-6) this.issue("error", "below-ground", many ? `${this.name(id)} go ${this.show(-low)} below ground. Raise them or make them shorter.` : `${this.name(id)} goes ${this.show(-low)} below ground. Raise it or make it shorter.`, { block: id, fixes: this.higherEnd(id) });
      else if (own.some((q) => Math.max(q.a[2], q.b[2]) < this.touch)) {
        this.issue("error", "at-surface", `${this.name(id)} ${many ? "lie" : "lies"} exactly at ground level, which can't be calculated. Raise ${many ? "them" : "it"}.`, { block: id });
      }
    }
    const close = Math.min(0.1, this.shortest / 120), all = this.strands.flatMap((s, i) => s.copies ? [] : s.pieces.map((q) => ({ ...q, i, block: s.block })));
    if (all.length > MOST_PIECES) { this.issue("error", "too-many", `This antenna has ${all.length.toLocaleString("en-US")} straight pieces of conductor, which is more than any engine can calculate.`); return; }
    // Of several places where the same two parts come close in the same way, the first one is enough. Nobody reads more than a hundred of them.
    const found = new Map<string, { x: number; y: number; say: () => void }>();
    nearby(all, close, (x, y) => {
      const p = all[x], q = all[y];
      if (found.size >= 100) return false;
      if (p.block === q.block) return;
      const near = approach(p.a, p.b, q.a, q.b);
      if (near.d > close) return;
      const add = (code: string, say: () => void, key = `${p.block} ${q.block} ${code}`) => { const old = found.get(key); if (!old || x < old.x || (x === old.x && y < old.y)) found.set(key, { x, y, say }); };
      const [a, b] = [this.name(p.block), this.name(q.block)], rod = [p.block, q.block].map((id) => this.byId.get(id)!).find((r) => r.type === "gamma" || r.type === "load"), ends = this.sharedEnd(p, q);
      const coax = [p.block, q.block].map((id) => this.byId.get(id)!).find((r) => r.type === "feedline");
      if (coax) { // where it hangs isn't up to the user
        if (ends ? ends.along : near.d < p.radius + q.radius + this.touch) add("touching", () => this.blocksCoax(coax.id, coax.id === p.block ? b : a), coax.id);
      } else if (ends) {
        if (ends.along) add("overlap", () => this.issue("error", "overlap", `${a} and ${b} lie on top of each other.`, { block: q.block }));
      } else if (near.d < p.radius + q.radius + this.touch) {
        add("touching", () => this.issue("error", "touching", `${a} and ${b} touch where they cross. ${rod ? "Put it on another side, or further away." : [p.block, q.block].some((id) => this.byId.get(id)!.type === "wire") ? "Separate them, or tie one to the other there." : "Move one of them."}`, { block: rod?.id ?? q.block, ...(rod ? { prop: "side" } : {}) }));
      } else if (!rod && !this.isHeld(p.block, q.block)) add("crossing", () => this.issue("warn", "crossing", `${a} and ${b} pass ${this.show(near.d)} apart. They are treated as not connected.`, { block: q.block }));
    });
    for (const f of [...found.values()].sort((p, q) => p.x - q.x || p.y - q.y)) f.say();
    for (const b of this.p.blocks) if (b.type === "wire" && this.rails[b.id] && !this.left.has(b.id)) this.checkPath(b);
    this.checkRadials();
  }

  /** Whether two pieces meet at an end, and if so, whether they run the same way from there, one on top of the other. */
  private sharedEnd(p: { a: Vec3; b: Vec3 }, q: { a: Vec3; b: Vec3 }): { along: boolean } | null {
    for (const [at, x] of [[p.a, p.b], [p.b, p.a]]) for (const [there, y] of [[q.a, q.b], [q.b, q.a]]) {
      if (dist(at, there) < this.same) { const u = sub(x, at), v = sub(y, there); return { along: dot(u, v) / (norm(u) * norm(v)) > 0.9995 }; }
    }
    return null;
  }

  private blocksCoax(coax: string, what: string) {
    this.issue("error", "touching", `The outside of ${this.name(coax)} can't be included, because on its way down it would touch ${what}.`,
      { block: coax, prop: "outside", fixes: [setPropFix("Ignore the outside of the coax", coax, "outside", "ignore")] });
  }

  /** A wire with bends can run back over itself or cross itself. The engine wouldn't notice, or would take it for a joint. */
  private checkPath(b: Block) {
    const at = this.rails[b.id].points, legs = at.slice(1).map((q, i) => ({ a: at[i], b: q })), n = legs.length, thick = this.val(b, "diameter") + this.touch, closed = dist(at[0], at[n]) < this.same;
    const bad = legs.some((p, i) => legs.slice(i + 1).some((q, k) => (k === 0 || (closed && i === 0 && i + 1 + k === n - 1) ? this.sharedEnd(p, q)?.along : approach(p.a, p.b, q.a, q.b).d < thick)));
    if (bad) this.issue("error", "touching", closed && n === 2 ? `${this.name(b.id)} runs back along itself. A loop needs at least two bends.`
      : `${this.name(b.id)} touches itself. Move its bends apart, or use a second wire and tie it to the first where they should be connected.`, { block: b.id });
  }

  /** Radials against everything else, with each one where it really is. */
  private checkRadials() {
    const rings = this.strands.filter((s) => s.copies), limits = (q: Piece) => [Math.min(q.a[2], q.b[2]) - q.radius, Math.max(q.a[2], q.b[2]) + q.radius + this.touch];
    const spread = (s: Strand) => Math.max(...s.pieces.flatMap((q) => [q.a, q.b]).map((v) => Math.hypot(v[0] - s.copies!.center[0], v[1] - s.copies!.center[1])));
    const turned = (s: Strand, q: Piece): Piece[] => Array.from({ length: s.copies!.count }, (_, k) => {
      const c = s.copies!.center, spin = (v: Vec3) => add(c, rotate(sub(v, c), UP, (2 * Math.PI * k) / s.copies!.count));
      return { a: spin(q.a), b: spin(q.b), radius: q.radius };
    });
    /** Whether anything of the one is on anything of the other. Most pieces are at different heights, which is quick to see. */
    const meet = (ring: Strand, other: Strand) => ring.pieces.some((p) => other.pieces.some((q) => {
      const [low, high] = limits(p), [bottom, top] = limits(q);
      if (low > top || bottom > high) return false;
      const theirs = other.copies ? turned(other, q) : [q];
      return turned(ring, p).some((x) => theirs.some((y) => { const ends = this.sharedEnd(x, y); return ends ? ends.along : approach(x.a, x.b, y.a, y.b).d < x.radius + y.radius + this.touch; }));
    }));
    rings.forEach((ring, i) => {
      for (const other of [...this.strands.filter((s) => !s.copies), ...rings.slice(i + 1)]) {
        const hubs = other.copies && dist(ring.copies!.center, other.copies.center);
        if (hubs && hubs > spread(ring) + spread(other) + 0.1) continue;
        if (!meet(ring, other)) continue;
        const [a, b] = [this.name(ring.block), this.name(other.block)];
        if (this.byId.get(other.block)?.type === "feedline") this.blocksCoax(other.block, a);
        else this.issue("error", "touching", other.copies ? `${a} and ${b} cross each other. Make them shorter, or put them at different depths.` : `${b} touches ${a}. Move one of them.`, { block: other.copies ? other.block : ring.block });
      }
    });
  }
}

/** Each piece needs a segment of its own, and no engine takes this many. Checking more could keep the window busy for minutes. */
const MOST_PIECES = 10_000;

/**
 * Visits all pairs of pieces whose boxes are within a distance of each other, in no special order, until `visit` gives false. It goes along the axis on which they are spread out
 * the most, so that a model with thousands of pieces doesn't need millions of comparisons.
 */
export function nearby(all: { a: Vec3; b: Vec3 }[], within: number, visit: (i: number, j: number) => void | false) {
  const box = all.map(({ a, b }) => [0, 1, 2].map((k) => [Math.min(a[k], b[k]), Math.max(a[k], b[k])])), size = (k: number) => box.reduce((m, q) => Math.max(m, q[k][1]), -Infinity) - box.reduce((m, q) => Math.min(m, q[k][0]), Infinity);
  const main = [0, 1, 2].reduce((m, k) => (size(k) > size(m) ? k : m), 0), order = all.map((_, i) => i).sort((i, j) => box[i][main][0] - box[j][main][0]);
  for (const [n, i] of order.entries()) {
    for (let m = n + 1; m < order.length && box[order[m]][main][0] <= box[i][main][1] + within; m++) {
      const j = order[m];
      if ([0, 1, 2].every((k) => box[j][k][0] <= box[i][k][1] + within && box[i][k][0] <= box[j][k][1] + within) && visit(Math.min(i, j), Math.max(i, j)) === false) return;
    }
  }
}

/** Two round conductors side by side in air, as a line. The loss is that of copper, whose skin gets thinner with the root of the frequency. */
export const pairOf = (spacing: number, diameter: number): LineConstants => {
  const z0 = 119.917 * Math.acosh(spacing / diameter), ohms = (2 * Math.sqrt((Math.PI * 1e6 * 4e-7 * Math.PI) / 5.8e7)) / (Math.PI * diameter); // per meter at 1 MHz
  return { z0, vf: 1, k1: (8.686 * 30.48 * ohms) / (2 * z0), k2: 0 };
};

/** The part of a path between two distances along it. */
export function slice(pieces: Piece[], from: number, to: number): Piece[] {
  const out: Piece[] = [];
  let d = 0;
  for (const q of pieces) {
    const n = dist(q.a, q.b), s = Math.max(from - d, 0), e = Math.min(to - d, n);
    if (e - s > 1e-9) out.push({ radius: q.radius, a: s <= 0 ? q.a : lerp(q.a, q.b, s / n), b: e >= n ? q.b : lerp(q.a, q.b, e / n) });
    d += n;
  }
  return out;
}

/**
 * Which way a beam points along its boom: 1 when its front is at the end of the boom, and -1 when it is at the start.
 * Elements get shorter toward the front, because reflectors are longer than the driven element, and directors are shorter.
 */
export function frontOf(p: Project, boom: string, along: Record<string, number>, rails: Record<string, { length: number }>): 1 | -1 {
  const on = p.blocks.flatMap((b) => (b.type === "element" && b.mount?.on === boom && rails[b.id] ? [{ d: along[b.id] ?? 0, n: rails[b.id].length }] : []));
  const mean = (k: "d" | "n") => on.reduce((s, q) => s + q[k], 0) / (on.length || 1), d = mean("d"), n = mean("n");
  return on.reduce((s, q) => s + (q.d - d) * (q.n - n), 0) > 1e-9 ? -1 : 1;
}

/**
 * What the drawing shows from the side, and the 3D view when it opens. `right` is what goes from left to right there, as a vector of length 1, north
 * and west: the front of a beam, or the direction in which a dipole, a wire, or a pair of verticals runs, or else north. `through` is a point in that plane.
 */
export function sideView(p: Project, c: Pick<Compiled, "along" | "rails" | "places">, fronts: Record<string, 1 | -1> = {}): { right: [north: number, west: number]; through: Vec3 | null } {
  const unit = (n: number, w: number, k = 1): [number, number] => { const far = Math.hypot(n, w) * k; return [clean(n / far), clean(w / far)]; }, apart = (a: Vec3, z: Vec3) => Math.hypot(z[0] - a[0], z[1] - a[1]);
  const farthest = (all: Vec3[]) => { let best: [Vec3, Vec3] = [all[0], all[0]]; for (const a of all) for (const z of all) if (apart(a, z) > apart(...best) * (1 + 1e-9)) best = [a, z]; return best; };
  /** For things without a front, the sense closer to north or to east. */
  const either = ([a, z]: [Vec3, Vec3]) => { const [n, w] = [z[0] - a[0], z[1] - a[1]]; return unit(n, w, (Math.abs(n) >= Math.abs(w) * (1 - 1e-9) ? n : -w) < 0 ? -1 : 1); };
  const beam = p.blocks.find((b) => c.rails[b.id] && (b.type === "dish" || (b.type === "horn" && p.blocks.find((x) => x.id === b.mount?.on)?.type !== "dish"))), way = beam && c.rails[beam.id].axis;
  if (beam && way && Math.hypot(way[0], way[1]) > 1e-3 && !p.blocks.some((b) => b.type === "element" && c.rails[b.id])) return { right: unit(way[0], way[1]), through: c.rails[beam.id].points[0] };
  const boom = p.blocks.find((b) => b.type === "boom" && c.rails[b.id]), line = boom && c.rails[boom.id].points;
  if (boom && line && apart(line[0], line[line.length - 1]) > 0) return { right: unit(line[line.length - 1][0] - line[0][0], line[line.length - 1][1] - line[0][1], fronts[boom.id] ?? frontOf(p, boom.id, c.along, c.rails)), through: line[0] };
  const lines = p.blocks.flatMap((b) => {
    const r = c.rails[b.id];
    if (!r || !(b.type === "wire" || (b.type === "element" && !isUpright(b)))) return [];
    const pair: [Vec3, Vec3] = b.type === "wire" ? farthest(r.points) : [r.points[0], r.points[r.points.length - 1]], far = apart(...pair);
    return far > 0.1 * r.length ? [{ b, pair, far, fed: isDriven(b, p) || p.wires.some((w) => w.some((t) => t.startsWith(`${b.id}.`))) }] : [];
  });
  const main = lines.find((q) => q.fed) ?? lines.reduce<(typeof lines)[number] | undefined>((m, q) => (m && m.far >= q.far * (1 - 1e-6) ? m : q), undefined);
  if (main) return { right: main.b.type === "wire" ? either(main.pair) : unit(main.pair[1][0] - main.pair[0][0], main.pair[1][1] - main.pair[0][1]), through: main.pair[0] };
  const rods = p.blocks.flatMap((b) => (b.type === "element" && c.places[b.id] ? [c.places[b.id]] : [])), two = rods.length > 1 ? farthest(rods) : undefined;
  return two && apart(...two) > 1e-6 ? { right: either(two), through: two[0] } : { right: [1, 0], through: rods[0] ?? null };
}
/** The direction to the right in the drawing, north and west. */
export const facing = (...of: Parameters<typeof sideView>) => sideView(...of).right;

/** Names people would use. Elements are named by where they sit: a reflector is behind the driven element, directors ahead. */
export function blockNames(p: Project, along: Record<string, number> = {}, rails: Record<string, { length: number }> = {}): Record<string, string> {
  const names: Record<string, string> = {}, groups = new Map<string, Block[]>();
  const put = (label: string, b: Block) => { const list = groups.get(label); if (list) list.push(b); else groups.set(label, [b]); };
  /** The driven elements on each support, found once, because a file can hold many parts. */
  const driven = new Map<string | undefined, Block[]>(), matched = new Set(p.blocks.flatMap((x) => (x.type === "gamma" && x.mount?.on ? [x.mount.on] : []))), booms = new Set(p.blocks.flatMap((x) => (x.type === "boom" ? [x.id] : [])));
  for (const x of p.blocks) if (x.type === "element" && (x.fed === true || matched.has(x.id))) { const on = x.mount?.on, list = driven.get(on); if (list) list.push(x); else driven.set(on, [x]); }
  const matesOf = (b: Block) => driven.get(b.mount?.on) ?? [];
  /** How far an element is ahead of the driven one. Number 1 is next to it, on both sides. */
  const ahead = (b: Block, first = matesOf(b)[0]) => ((along[b.id] ?? 0) - (along[first?.id ?? ""] ?? 0)) * frontOf(p, b.mount?.on ?? "", along, rails);
  for (const b of p.blocks) {
    if (b.type === "element") {
      const mates = matesOf(b), boom = booms.has(b.mount?.on ?? "");
      if (isDriven(b, p)) put(boom ? "Driven element" : isUpright(b) ? (fedEnd(b, p) || isMatched(b, p) ? "Vertical" : "Vertical dipole") : isFolded(b, p) ? "Folded dipole" : "Dipole", b);
      else if (boom && mates.length === 1 && b.id in along) put(ahead(b, mates[0]) < 0 ? "Reflector" : "Director", b);
      else put("Parasitic element", b);
    } else if (b.type === "transformer") put(propText(b, "ratio") === "1:1" ? "Balun" : "Transformer", b);
    else if (b.type === "load") put({ coil: "Coil", linear: "Linear loading", trap: "Trap", capacitor: "Capacitor", resistor: "Resistor" }[propText(b, "kind")] ?? "Load", b);
    else if (b.type === "gamma") put({ omega: "Omega match", tee: "T match" }[propText(b, "kind")] ?? "Gamma match", b);
    else if (b.type === "stub") put({ hairpin: "Hairpin", coil: "Shunt coil", capacitor: "Shunt capacitor" }[propText(b, "kind")] ?? "Stub", b);
    else if (b.type === "feedline") put(isBalanced(b) ? "Ladder line" : "Coax", b);
    else if (b.type === "tuner") put(b.place === "remote" ? "Remote tuner" : "Tuner", b);
    else put(SPECS[b.type].label, b);
  }
  for (const [label, list] of groups) {
    if (label === "Director" || label === "Reflector") list.sort((x, y) => Math.abs(ahead(x)) - Math.abs(ahead(y)));
    list.forEach((b, i) => { names[b.id] = b.name?.trim() || (list.length > 1 ? `${label} ${i + 1}` : label); });
  }
  return names;
}

/**
 * Elements are named by where they are, and a formula can use such a name. But places can depend on formulas. So if one does, everything is worked out
 * again with the names that came out, until they stay the same.
 */
export function compile(p: Project, o: CompileOptions): Compiled {
  let names = blockNames(p);
  for (let round = 1; ; round++) {
    const c = new Compiler(p, o, names), r = c.run();
    if (!c.guessed || round > 4 || p.blocks.every((b) => r.names[b.id] === names[b.id])) return r;
    names = r.names;
  }
}

/** A mast for a part that has nothing to hang from: beyond whatever stands on the ground, and at the first height that the part fits. */
function onNewMast(p: Project, id: string, prop: string, o: CompileOptions): Project {
  const poor = (q: Project) => compile(q, o).issues.filter((i) => ["touching", "overlap", "below-ground", "too-short"].includes(i.code)).length;
  const { places } = compile(p, o), north = p.blocks.flatMap((b) => (b.mount?.on === "ground" && places[b.id] ? [places[b.id][0]] : [])), half = LIGHT / o.designMHz / 2, before = poor(p);
  const far = p.blocks.find((b) => b.id === p.blocks.find((x) => x.id === id)!.to?.on)?.height; // a wire is level if its new mast is as high as what holds its other end
  const spots = north.length ? [Math.max(...north) + half, Math.min(...north) - half] : [0], usual = o.units === "feet" ? [33, 50, 65, 100, 130, 200, 20, 10, 6].map((h) => `${h} ft`) : [10, 15, 20, 30, 40, 60, 6, 3, 2].map((h) => `${h} m`), heights = far ? [String(far), ...usual] : usual;
  let best = p, least = Infinity;
  for (const x of spots) for (const height of heights) {
    const r = addBlock(p, { type: "mast", height, mount: { on: "ground", ...(x ? { offset: [toInput(x, "length", o.units), toInput(0, "length", o.units), toInput(0, "length", o.units)] } : {}) } });
    const q = updateBlock(r.project, id, { [prop]: { on: r.id, at: "top" } }), n = poor(q);
    if (n < least) { best = q; least = n; }
    if (n <= before) return q;
  }
  return best;
}
