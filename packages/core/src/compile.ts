// From blocks to physics: evaluates formulas, walks the mounts, and produces conductors, terminal pairs, and a circuit.
// Nothing here knows about any engine. Segment counts are decided later, in mesh.ts.

import { addCounterpoiseFix, addRadialsFix, connectFix, feedFix, type Fix, includeShieldFix, setPropFix, setPropsFix, transmitterFix } from "./fixes.ts";
import { evaluate, FormulaError, type Quantity } from "./formula.ts";
import { INSULATION } from "./materials.ts";
import type { Block, Mount, Project } from "./project.ts";
import { fedEnd, feedPlace, isUpright, parseTerminal, propSpec, propText, setByOf, SPECS, terminalsOf, wireInputs } from "./specs.ts";
import { DIMS, format, type Kind, LIGHT, type UnitSystem } from "./units.ts";
import { add, approach, cross, dist, dot, fromBearing, lerp, norm, rotate, scale, sub, toBearing, UP, type Vec3 } from "./vec.ts";

export type Ground = { kind: "free" } | { kind: "perfect" } | { kind: "real"; er: number; sigma: number };

export interface CompileOptions { ground: Ground; designMHz: number; units?: UnitSystem }

export interface Issue {
  level: "error" | "warn" | "info";
  code: string;
  message: string;
  block?: string;
  prop?: string;
  terminal?: string;
  fixes: Fix[];
}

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
  /** A ring of identical copies about a vertical axis (radials). */
  copies?: { count: number; center: Vec3 };
}

/** Where the engine drives the antenna: the gap between one strand's end and everything else joined there. */
export interface Port { strand: number; end: 0 | 1; node: string; ref: string }

export interface LoadSpec { kind: "coil" | "trap" | "capacitor" | "resistor"; l: number; q: number; c: number; r: number }

export type CircuitPart =
  | { kind: "transformer"; block: string; a: string; b: string; hot: string; ret: string; ratio: number; lossDb: number }
  | { kind: "line"; block: string; near: [string, string]; far: [string, string]; cable: string; length: number }
  | { kind: "load"; block: string; p: string; q: string; load: LoadSpec }
  | { kind: "source"; block: string; hot: string; ret: string; power: number; z0: number };

export interface Compiled {
  strands: Strand[];
  /** Inert parts, for drawing only. */
  supports: { block: string; a: Vec3; b: Vec3 }[];
  ports: Port[];
  parts: CircuitPart[];
  /** Every evaluated setting, including those the app works out, as `block.setting`. SI units. */
  values: Record<string, number>;
  /** Where each block is. Feed blocks take their place from what they are wired to. */
  places: Record<string, Vec3>;
  /** Distance along its support, for blocks on a rail. */
  along: Record<string, number>;
  rails: Record<string, Rail>;
  names: Record<string, string>;
  issues: Issue[];
  /** False when an error means that a simulation would be wrong or impossible. */
  ok: boolean;
}

export interface Rail { points: Vec3[]; length: number; named: Record<string, number>; axis: Vec3 }

export const SAME = 1e-3; // metres: ends closer than this are one point
/** Lower than this counts as touching the soil. NEC-5 bonds an end to it below about 1/10,000 of a segment (`ends` in research/scripts/near_ground.py). */
export const TOUCH = 1e-4;
const COAX = { shield: 0.0035, jacket: 0.001 }; // the outside of a coax, as a radius and a thickness
const GAP = 0.03; // clearance between metal supports and what they carry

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

const rail = (points: Vec3[], axis: Vec3, named: Record<string, number> = {}): Rail => {
  const length = pathLength(points);
  return { points, length, axis, named: { start: 0, center: length / 2, end: length, ...named } };
};

class Compiler {
  readonly issues: Issue[] = [];
  readonly values: Record<string, number> = {};
  readonly places: Record<string, Vec3> = {};
  readonly along: Record<string, number> = {};
  readonly rails: Record<string, Rail> = {};
  names: Record<string, string> = {};
  private strands: Strand[] = [];
  private supports: Compiled["supports"] = [];
  private busy = new Set<string>();
  private left = new Set<string>();
  private byId: Map<string, Block>;
  private mover = new Map<string, string>(); // support → the wire that decides where it stands
  private parent = new Map<string, string>(); // union-find over electrical points
  private p: Project;
  private o: CompileOptions;

  constructor(p: Project, o: CompileOptions) {
    this.p = p;
    this.o = o;
    this.byId = new Map(p.blocks.map((b) => [b.id, b]));
    this.names = blockNames(p);
  }

  run(): Compiled {
    this.findMovedSupports();
    for (const b of this.p.blocks) {
      if (SPECS[b.type].family === "feed") continue;
      try { this.railOf(b.id); } catch (e) { if (!(e instanceof Left)) throw e; }
    }
    this.names = blockNames(this.p, this.along);
    this.connectLines();
    for (const b of this.p.blocks) {
      if (SPECS[b.type].family === "feed" || this.left.has(b.id)) continue;
      this.conductors(b);
    }
    for (const b of this.p.blocks) if (b.type === "feedline") this.shield(b);
    this.liftSurfaceHubs();
    this.liftLooseEnds();
    for (const s of this.strands) { const b = this.byId.get(s.block)!; if (propText(b, "segments")) s.segments = this.val(b, "segments"); }
    const ports = this.ports();
    const parts = this.circuit();
    this.checkTerminals(ports, parts);
    this.checkGeometry();
    const order = { error: 0, warn: 1, info: 2 };
    this.issues.sort((a, b) => order[a.level] - order[b.level]);
    return {
      strands: this.strands, supports: this.supports, ports, parts, values: this.values, places: this.places, along: this.along,
      rails: this.rails, names: this.names, issues: this.issues, ok: !this.issues.some((i) => i.level === "error"),
    };
  }

  private issue(level: Issue["level"], code: string, message: string, more: Partial<Issue> = {}) {
    if (this.issues.some((i) => i.code === code && i.message === message)) return;
    this.issues.push({ level, code, message, fixes: [], ...more });
  }
  private name(id: string) { return this.names[id] ?? id; }
  private show(v: number, kind: Kind = "length") { return format(v, kind, this.o.units); }

  // ---------- settings ----------

  private context = {
    lookup: (block: string, prop: string): Quantity => {
      const want = block.toLowerCase();
      const b = this.byId.get(block) ?? this.p.blocks.find((x) =>
        x.id.toLowerCase() === want || (x.name ?? this.names[x.id] ?? "").replace(/\W/g, "").toLowerCase() === want);
      if (!b) throw new FormulaError(`There is no part called “${block}”.`);
      if (prop === "position" && b.mount) { this.railOf(b.id); return { value: this.along[b.id] ?? 0, dim: DIMS.length }; }
      const s = propSpec(b, prop);
      if (!s || !(s.kind in DIMS)) throw new FormulaError(`${this.name(b.id)} has no number called “${prop}”.`);
      return { value: this.val(b, prop), dim: DIMS[s.kind as Kind] };
    },
    wavelength: 0,
  };

  private text(text: string, kind: Kind) {
    this.context.wavelength = LIGHT / this.o.designMHz;
    return evaluate(text, kind, this.context);
  }

  val(b: Block, key: string): number {
    const id = `${b.id}.${key}`;
    if (id in this.values) return this.values[id];
    const spec = propSpec(b, key)!;
    if (b.type === "wire" && ["length", "spacing", "endHeight", "slope"].includes(key) && !wireInputs(b).includes(key)) {
      this.railOf(b.id);
      return this.values[id];
    }
    if (this.busy.has(id)) throw new FormulaError("These formulas refer to each other in a circle.");
    this.busy.add(id);
    let v: number;
    try {
      v = this.text(propText(b, key), spec.kind as Kind);
      if (spec.whole) v = Math.round(v);
      const lo = spec.min ?? -Infinity, hi = spec.max ?? Infinity;
      if (v < lo || v > hi) {
        const k = spec.kind as Kind;
        throw new FormulaError(v < lo ? `It has to be at least ${this.show(lo, k)}.` : `It can be at most ${this.show(hi, k)}.`);
      }
    } catch (e) {
      if (!(e instanceof FormulaError)) throw e;
      this.issue("error", "bad-value", `${this.name(b.id)}, ${spec.label.toLowerCase()}: ${e.message}`, { block: b.id, prop: key });
      v = this.text(String(spec.default || 0), spec.kind as Kind); // so that the drawing survives
    } finally { this.busy.delete(id); }
    return (this.values[id] = v);
  }

  /** A place along something: a name, a percentage, or a distance. */
  private placeOn(text: string, r: Rail, b: Block, prop: string): number {
    const t = text.trim().toLowerCase();
    if (t in r.named) return r.named[t];
    const pct = /^(-?\d+(?:\.\d+)?)\s*%$/.exec(t);
    if (pct) return (+pct[1] / 100) * r.length;
    try { return this.text(text, "length"); } catch (e) {
      if (!(e instanceof FormulaError)) throw e;
      this.issue("error", "bad-value", `${this.name(b.id)}, position: ${e.message}`, { block: b.id, prop });
      return r.named.center;
    }
  }

  // ---------- mounts ----------

  /** A wire set by its length or spacing decides where its far support stands. */
  private findMovedSupports() {
    for (const w of this.p.blocks) {
      if (w.type !== "wire" || !w.to || setByOf(w) === "supports") continue;
      const s = this.byId.get(w.to.on);
      if (!s || !["mast", "anchor"].includes(s.type) || (s.mount && s.mount.on !== "ground") || w.from?.on === s.id) {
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

  /** Where a mount puts something. Past the end of its support is allowed, and flagged. */
  private mounted(b: Block, m: Mount | undefined, prop: "mount" | "from" | "to"): { at: Vec3; on: Block | null; rail: Rail | null } {
    if (!m?.on) {
      this.left.add(b.id);
      const what = b.type === "wire" ? "isn't tied to anything at its near end" : "isn't mounted on anything";
      this.issue("warn", "unmounted", `${this.name(b.id)} ${what}, so it is left out.`, { block: b.id, prop });
      throw new Left();
    }
    if (m.on === "ground") return { at: this.offset(b, m, prop), on: null, rail: null };
    const on = this.byId.get(m.on);
    if (!on || (prop === "mount" && !SPECS[b.type].mountsOn.includes(on.type))) {
      this.left.add(b.id);
      this.issue("warn", "unmounted", on ? `${this.name(b.id)} can't be mounted on ${this.name(on.id)}, so it is left out.`
        : `What ${this.name(b.id)} was mounted on is gone, so it is left out.`, { block: b.id, prop });
      throw new Left();
    }
    let r: Rail;
    try { r = this.railOf(on.id); } catch (e) {
      if (e instanceof Left && !this.left.has(b.id)) {
        this.left.add(b.id);
        this.issue("warn", "unmounted", `${this.name(b.id)} is on ${this.name(on.id)}, which is left out, so it is left out too.`, { block: b.id });
      }
      throw e;
    }
    const fallback = on.type === "mast" || on.type === "anchor" ? "top" : on.type === "element" && isUpright(on) ? "base" : on.type === "wire" ? "start" : "center";
    const d = this.placeOn(m.at ?? fallback, r, b, prop);
    if (prop === "mount") this.along[b.id] = d;
    if (d < -SAME || d > r.length + SAME) {
      this.issue("warn", "past-end", `${this.name(b.id)} is ${this.show(d < 0 ? -d : d - r.length)} past the end of ${this.name(on.id)}.`, {
        block: b.id, prop,
        fixes: on.type === "boom" && d > 0 ? [setPropFix("Make the boom longer", on.id, "length", { value: d, kind: "length" }, this.o.units)] : [],
      });
    }
    return { at: add(pointAt(r, d), this.offset(b, m, prop)), on, rail: r };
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
      case "mast": case "anchor": {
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
          const lift = on && b.attach === "center" ? n / 2 : 0;
          const base = sub(at, [0, 0, lift]);
          return rail([base, add(base, [0, 0, n])], UP, { base: 0, top: n });
        }
        // On a boom, at right angles to it, and `turn` rolls it about the boom. Elsewhere, `turn` is the broadside bearing.
        const across = on?.type === "boom" ? rotate(cross(UP, parent!.axis), parent!.axis, turn) : cross(UP, fromBearing(turn));
        const droop = this.val(b, "droop");
        const arm = (side: number): Vec3 => add(at, add(scale(across, (side * n * Math.cos(droop)) / 2), [0, 0, (-n * Math.sin(droop)) / 2]));
        return rail(droop ? [arm(-1), at, arm(1)] : [arm(-1), arm(1)], across, { base: 0, top: n });
      }
      case "wire": return this.wireShape(b);
      case "counterpoise": {
        const { at } = this.mounted(b, b.mount, "mount");
        const dir = this.slopeDir(this.val(b, "heading"), this.val(b, "droop"));
        return rail([at, add(at, scale(dir, this.val(b, "length")))], dir);
      }
      case "radials": {
        const { at } = this.mounted(b, b.mount, "mount");
        return rail([at, add(at, [this.val(b, "length"), 0, 0])], [1, 0, 0], { base: 0 });
      }
      default: throw new Left();
    }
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

  private wireShape(b: Block): Rail {
    const from = this.mounted(b, b.from, "from").at;
    let to: Vec3;
    if (b.to) to = this.mounted(b, b.to, "to").at;
    else {
      const by = setByOf(b), dir = fromBearing(this.val(b, "heading"));
      let flat: number, drop: number;
      if (by === "length+slope") {
        const n = this.val(b, "length"), s = this.val(b, "slope");
        flat = n * Math.cos(s); drop = n * Math.sin(s);
      } else {
        drop = from[2] - this.val(b, "endHeight");
        flat = by === "spacing+height" ? this.val(b, "spacing") : this.reach(b, this.val(b, "length"), drop);
      }
      to = add(from, [dir[0] * flat, dir[1] * flat, -drop]);
    }
    this.places[b.id] = from;
    const run = sub(to, from), flat = Math.hypot(run[0], run[1]);
    const inputs = wireInputs(b);
    const work: Record<string, number> = { length: norm(run), spacing: flat, endHeight: to[2], slope: Math.atan2(-run[2], flat) };
    for (const k in work) if (!inputs.includes(k) || b.to) this.values[`${b.id}.${k}`] = work[k];
    if (norm(run) < SAME) {
      this.issue("error", "no-length", `${this.name(b.id)} starts and ends at the same point.`, { block: b.id });
      to = add(from, [0.01, 0, 0]);
    }
    return rail([from, to], scale(run, 1 / (norm(run) || 1)));
  }

  /** Ground distance covered by a wire of this length that also drops this far. */
  private reach(b: Block, length: number, drop: number) {
    if (length > Math.abs(drop) - SAME) return Math.sqrt(Math.max(0, length * length - drop * drop)); // straight up or down is fine
    this.issue("error", "too-short", `${this.name(b.id)} is too short to reach: its ends differ in height by ${this.show(Math.abs(drop))}.`, { block: b.id, prop: "length" });
    return 0.01;
  }

  private movedBy(w: Block, stored: Vec3, height: number): Vec3 {
    let from: Vec3;
    try { from = this.mounted(w, w.from, "from").at; } catch (e) { if (e instanceof Left) return stored; throw e; }
    const tie = this.placeOn(w.to!.at ?? "top", rail([[0, 0, 0], [0, 0, height]], UP, { base: 0, top: height }), w, "to");
    const drop = from[2] - (stored[2] + tie);
    const flat = setByOf(w) === "spacing" ? this.val(w, "spacing") : this.reach(w, this.val(w, "length"), drop);
    const run: Vec3 = [stored[0] - from[0], stored[1] - from[1], 0], n = norm(run);
    const dir: Vec3 = n > SAME ? scale(run, 1 / n) : [1, 0, 0];
    return [from[0] + dir[0] * flat, from[1] + dir[1] * flat, stored[2]];
  }

  // ---------- conductors ----------

  private find(node: string): string {
    const up = this.parent.get(node);
    if (up === undefined || up === node) return node;
    const root = this.find(up);
    this.parent.set(node, root);
    return root;
  }
  private join(a: string, b: string) { const x = this.find(a), y = this.find(b); if (x !== y) this.parent.set(y, x); }

  private connectLines() {
    for (const [a, b] of this.p.wires) {
      const x = this.sides(a), y = this.sides(b);
      if (!x || !y || x.length !== y.length) {
        this.issue("warn", "bad-line", `A line joins ${a} to ${b}, which don't fit together. It is ignored.`);
        continue;
      }
      x.forEach((n, i) => this.join(n, y[i]));
    }
    // Inside and outside of a shield meet at the end of the coax.
    for (const b of this.p.blocks) if (b.type === "feedline" && propText(b, "outside") === "include") this.join(`${b.id}.near.return`, `${b.id}.shield`);
  }

  /** The electrical points behind a terminal name: one for a single, hot, and return for a pair. */
  private sides(ref: string): string[] | null {
    const t = parseTerminal(ref), b = t && this.byId.get(t.block);
    if (!t || !b) return null;
    const spec = terminalsOf(b, this.p).find((x) => x.spec.id === t.terminal)?.spec;
    if (!spec) return null;
    if (spec.kind === "single") return t.side ? null : [ref];
    return t.side ? [ref] : [`${ref}.hot`, `${ref}.return`];
  }

  private conductors(b: Block) {
    const r = this.rails[b.id];
    if (!r) return;
    if (b.type === "anchor" || ((b.type === "mast" || b.type === "boom") && b.metal !== true)) {
      this.supports.push({ block: b.id, a: r.points[0], b: r.points[1] });
      return;
    }
    const radius = this.val(b, "diameter") / 2;
    if (b.type === "mast" || b.type === "boom") {
      // Moved slightly aside, so that insulated mounts don't touch.
      const c = GAP + radius + this.p.blocks.reduce((m, x) => (x.mount?.on === b.id && propSpec(x, "diameter") ? Math.max(m, this.val(x, "diameter") / 2) : m), 0);
      const aside: Vec3 = b.type === "boom" ? [0, 0, -c] : [-c, c, 0];
      this.strand(b, [{ a: add(r.points[0], aside), b: add(r.points[1], aside), radius }], [`${b.id}.start`, `${b.id}.end`], "aluminum", "none");
      return;
    }
    if (b.type === "radials") { this.radials(b, r, radius); return; }
    const cuts = this.cutsOn(b, r);
    // The ends carry the names of their terminals.
    const fed = b.type === "element" ? fedEnd(b) : null, last = `${b.id}.${fed === "end" ? "base" : "end"}`;
    let start = `${b.id}.${fed === "start" ? "base" : "start"}`, from = 0;
    const pieces = this.pieces(b, r, radius);
    for (const c of cuts) {
      if (c.d < 0.02) { this.join(start, c.left); start = c.right; continue; }
      if (c.d > r.length - 0.02) { this.join(c.right, last); this.strand(b, slice(pieces, from, r.length), [start, c.left]); from = r.length; continue; }
      if (c.d - from < 0.02) this.issue("error", "crowded", `Two things sit at the same place on ${this.name(b.id)}. Move them at least 2 cm apart.`, { block: b.id });
      this.strand(b, slice(pieces, from, c.d), [start, c.left]);
      start = c.right; from = c.d;
    }
    if (from < r.length) this.strand(b, slice(pieces, from, r.length), [start, last]);
  }

  private strand(b: Block, pieces: Piece[], ends: [string, string], material = propText(b, "material"), insulation = propText(b, "insulation")) {
    if (pieces.length) this.strands.push({ block: b.id, pieces, ends, material, insulation });
  }

  /** Feedpoints and loads split a conductor. Each leaves two ends at the same place. */
  private cutsOn(b: Block, r: Rail) {
    const cuts: { d: number; left: string; right: string }[] = [];
    if (terminalsOf(b, this.p).some((t) => t.spec.id === "a")) {
      const d = this.placeOn(feedPlace(b), r, b, "feed");
      this.values[`${b.id}.feed`] = d;
      if (d < 0.02 || d > r.length - 0.02) {
        this.issue("error", "feed-off-end", `The feedpoint of ${this.name(b.id)} is at or past its end.`, {
          block: b.id, prop: "feed", fixes: [setPropFix("Feed it at this end", b.id, "feed", d > r.length / 2 ? "end" : "start"), setPropFix("Feed it at the center", b.id, "feed", "center")],
        });
      }
      cuts.push({ d: Math.min(Math.max(d, 0.03), r.length - 0.03), left: `${b.id}.a`, right: `${b.id}.b` });
    }
    for (const x of this.p.blocks) {
      if (x.type !== "load" || x.mount?.on !== b.id) continue;
      let d: number;
      try { this.mounted(x, x.mount, "mount"); d = this.along[x.id]; } catch (e) { if (e instanceof Left) continue; throw e; }
      this.places[x.id] = pointAt(r, d);
      if (d < 0 || d > r.length) { this.left.add(x.id); continue; }
      cuts.push({ d, left: `${x.id}.p`, right: `${x.id}.q` });
    }
    return cuts.sort((x, y) => x.d - y.d);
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
    const count = this.val(b, "count"), length = this.val(b, "length"), hub = r.points[0];
    const how = propText(b, "placement"), ground = this.o.ground.kind, node = `${b.id}.hub`;
    const on = b.mount && this.byId.get(b.mount.on);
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
      else if (ground !== "free" && hub[2] < 0.05) {
        this.issue("error", "raised-at-ground", `${this.name(b.id)} are raised, but the base they're on is at ground level.`, {
          block: b.id, prop: "placement",
          fixes: [
            ...(on && (!on.mount || on.mount.on === "ground") ? [setPropsFix("Raise the base to 2 m", on.id, { mount: { on: "ground", ...on.mount, offset: [on.mount?.offset?.[0] ?? "0 m", on.mount?.offset?.[1] ?? "0 m", "2 m"] } })] : []),
            setPropFix("Bury them", b.id, "placement", "buried"),
          ],
        });
      }
      put([hub, add(hub, [length * Math.cos(s), 0, -length * Math.sin(s)])]);
      return;
    }
    if (hub[2] > 0.05) {
      this.issue("error", "buried-high", `${this.name(b.id)} are ${how === "buried" ? "buried" : "on the ground"}, but the base they're on is ${this.show(hub[2])} up.`, {
        block: b.id, prop: "placement", fixes: [setPropFix("Raise the radials too", b.id, "placement", "raised")],
      });
    }
    if (ground === "perfect") {
      this.issue("info", "perfect-radials", `Perfect ground does the job of ${this.name(b.id)}, so they aren't simulated.`, { block: b.id });
      this.grounds.push({ node, at: hub });
      return;
    }
    if (how === "surface") { put([hub, add(hub, [length, 0, 0])]); this.surface.push({ block: b.id, at: hub }); return; }
    const depth = this.val(b, "depth"), out = Math.min(0.3, length / 3), slant = Math.hypot(out, depth);
    put([hub, add(hub, [out, 0, -depth]), add(hub, [out + Math.max(length - slant, 0.01), 0, -depth])]);
  }
  private grounds: { node: string; at: Vec3 }[] = [];
  private surface: { block: string; at: Vec3 }[] = [];

  /**
   * How high the center of a conductor is when it lies on the soil: its own radius and insulation. That small a height matters. It is what makes a
   * few long radials on the ground so lossy (`severns` in research/scripts/near_ground.py, with measurements).
   */
  private lying(s: Strand): number {
    return Math.max(...s.pieces.map((q) => q.radius)) + (INSULATION[s.insulation]?.thickness ?? 0);
  }

  /** Radials on the ground lie on their insulation, and what meets them there is lifted too, so nothing touches the soil by accident. */
  private liftSurfaceHubs() {
    const done: Vec3[] = [];
    for (const { at } of this.surface) {
      if (done.some((v) => dist(v, at) < SAME)) continue;
      done.push(at);
      const rings = new Set(this.surface.filter((x) => dist(x.at, at) < SAME).map((x) => x.block));
      const height = Math.max(...this.strands.filter((s) => rings.has(s.block)).map((s) => this.lying(s))), lift = height - at[2];
      const move = (v: Vec3): Vec3 => (dist(v, at) < SAME ? [v[0], v[1], height] : v);
      for (const x of this.strands) {
        if (rings.has(x.block)) x.pieces = x.pieces.map((q) => ({ ...q, a: add(q.a, [0, 0, lift]), b: add(q.b, [0, 0, lift]) }));
        else if (x.copies && dist(x.pieces[0].a, at) < SAME) {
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
    const hubs = [...this.strands.filter((s) => s.copies).map((s) => s.pieces[0].a), ...this.grounds.map((g) => g.at)];
    const free = this.strands.filter((s) => !s.copies && this.byId.get(s.block)?.type !== "mast");
    const ends = free.flatMap((s) => s.pieces.flatMap((q) => [q.a, q.b]).map((at) => ({ at, height: this.lying(s) })));
    // Conductors that meet there stay together, so the thickest one decides.
    const height = (v: Vec3) => Math.max(...ends.filter((e) => dist(e.at, v) < SAME).map((e) => e.height));
    const loose = (v: Vec3) => v[2] > -SAME && v[2] < height(v) - 1e-9 && !hubs.some((h) => dist(h, v) < SAME);
    const lift = (v: Vec3): Vec3 => (loose(v) ? [v[0], v[1], height(v)] : v);
    for (const s of free) {
      if (!s.pieces.some((q) => loose(q.a) || loose(q.b))) continue;
      s.pieces = s.pieces.map((q) => ({ ...q, a: lift(q.a), b: lift(q.b) }));
      this.issue("info", "ground-end", `${this.name(s.block)} reaches the ground. It is taken as resting on the soil, not connected to it.`, { block: s.block });
    }
  }

  /** The outside of a coax shield, straight down from the feedpoint. */
  private shield(b: Block) {
    const at = this.locate(b);
    if (at) this.places[b.id] = at;
    const chokes = this.p.blocks.filter((x) => x.type === "choke" && x.mount?.on === b.id);
    for (const c of chokes) this.along[c.id] = this.placeOn(c.mount!.at ?? "0.3 m", rail([[0, 0, 0], [this.val(b, "length"), 0, 0]], UP), c, "mount");
    if (propText(b, "outside") !== "include") {
      if (this.p.wires.some((w) => w.includes(`${b.id}.shield`))) {
        this.issue("error", "shield-ignored", `The shield of ${this.name(b.id)} is used as a return path, but its outside is set to be ignored.`, { block: b.id, prop: "outside", fixes: [includeShieldFix(b.id)] });
      }
      for (const c of chokes) this.issue("info", "idle-choke", `${this.name(c.id)} has nothing to do while the outside of the coax is ignored.`, { block: c.id, fixes: [includeShieldFix(b.id)] });
      return;
    }
    if (!at) return;
    const floor = this.o.ground.kind === "free" ? -Infinity : COAX.shield + COAX.jacket; // its jacket keeps it off the soil
    const length = this.val(b, "length"), drop = Math.min(length, at[2] - floor);
    if (drop < 0.1) {
      this.issue("info", "no-drop", `The feedpoint is at ground level, so the outside of ${this.name(b.id)} has no height to run down and isn't included.`, { block: b.id });
      return;
    }
    if (length > drop + 0.5) this.issue("info", "coax-rest", `${this.name(b.id)} drops ${this.show(drop)} straight down. The other ${this.show(length - drop)} counts for loss, but not as a wire.`, { block: b.id });
    const end = sub(at, [0, 0, drop]), r = rail([at, end], [0, 0, -1]);
    this.rails[b.id] = r;
    const cuts: { d: number; left: string; right: string }[] = [];
    for (const c of chokes) {
      const d = this.along[c.id];
      this.places[c.id] = pointAt(r, Math.min(d, r.length));
      if (d > drop - 0.02) { this.issue("warn", "choke-past", `${this.name(c.id)} is beyond the part of the coax that is modeled, so it does nothing.`, { block: c.id }); this.left.add(c.id); continue; }
      cuts.push({ d, left: `${c.id}.p`, right: `${c.id}.q` });
    }
    cuts.sort((x, y) => x.d - y.d);
    const whole = [{ a: at, b: end, radius: COAX.shield }];
    let start = `${b.id}.shield`, from = 0;
    for (const c of cuts) {
      if (c.d < 0.02) { this.join(start, c.left); start = c.right; continue; }
      if (c.d - from < 0.02) this.issue("error", "crowded", `Two chokes sit at the same place on ${this.name(b.id)}.`, { block: b.id });
      this.strand(b, slice(whole, from, c.d), [start, c.left], "copper", "none");
      start = c.right; from = c.d;
    }
    this.strand(b, slice(whole, from, r.length), [start, `${b.id}.bottom`], "copper", "none");
  }

  /** Feed blocks sit where they are connected: straight to a conductor, or through a transformer. */
  private locate(b: Block, seen = new Set<string>()): Vec3 | null {
    if (seen.has(b.id)) return null;
    seen.add(b.id);
    const mine = b.type === "feedline" ? [`${b.id}.near.hot`, `${b.id}.near.return`]
      : b.type === "transformer" ? [`${b.id}.a`, `${b.id}.b`] : [`${b.id}.out.hot`, `${b.id}.out.return`];
    const roots = mine.map((n) => this.find(n));
    for (const root of roots) for (const e of this.ends()) if (this.find(e.node) === root) return e.at;
    for (const t of this.p.blocks) {
      if (t.type !== "transformer" || t.id === b.id) continue;
      if ([`${t.id}.line.hot`, `${t.id}.line.return`].some((n) => roots.includes(this.find(n)))) {
        const at = this.locate(t, seen);
        if (at) return at;
      }
    }
    return null;
  }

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
      const here = ends.map((x, j) => ({ ...x, j, root: this.find(x.node) })).filter((x) => !done.has(x.j) && dist(x.at, e.at) < SAME);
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
      const plain = (n: string) => /\.(start|end)$/.test(n) && this.sides(n) && !this.hasLine(n);
      const type = (n: string) => this.byId.get(n.split(".")[0])?.type;
      const loose = here.filter((x) => plain(x.node) && type(x.node) !== "counterpoise"), free = loose.find((x) => type(x.node) === "wire") ?? loose[0];
      const other = free && here.find((x) => x.root !== free.root && /\.(start|end|base|hub)$/.test(x.node) && this.sides(x.node)?.length === 1);
      if (free && other) {
        const [mine, its] = [free, other].map((x) => x.node.split(".")[0]);
        this.issue("info", "not-joined", `${this.name(mine)} and ${this.name(its)} end at the same point, but they aren't connected.`, { block: mine, terminal: free.node, fixes: [connectFix("Connect them", free.node, other.node)] });
      }
    });
    return ports;
  }

  // ---------- circuit ----------

  private hasLine(ref: string) {
    return this.p.wires.some((w) => w.some((t) => t === ref || t.startsWith(`${ref}.`)) && w.every((t) => this.sides(t)));
  }

  private circuit(): CircuitPart[] {
    const parts: CircuitPart[] = [], n = (s: string) => this.find(s);
    for (const b of this.p.blocks) {
      if (SPECS[b.type].family !== "feed" || this.left.has(b.id)) continue;
      const terms = terminalsOf(b, this.p);
      if (terms.length && !terms.some((t) => this.hasLine(t.ref))) {
        if (b.type !== "transmitter") this.issue("warn", "loose", `${this.name(b.id)} isn't connected to anything, so it is left out.`, { block: b.id });
        continue;
      }
      if (terms.length) { const at = this.locate(b); if (at) this.places[b.id] = at; }
      switch (b.type) {
        case "transformer": {
          const [x, y] = propText(b, "ratio").split(":").map(Number);
          parts.push({ kind: "transformer", block: b.id, a: n(`${b.id}.a`), b: n(`${b.id}.b`), hot: n(`${b.id}.line.hot`), ret: n(`${b.id}.line.return`), ratio: x / y || 1, lossDb: this.val(b, "loss") });
          break;
        }
        case "feedline":
          parts.push({ kind: "line", block: b.id, near: [n(`${b.id}.near.hot`), n(`${b.id}.near.return`)], far: [n(`${b.id}.far.hot`), n(`${b.id}.far.return`)], cable: propText(b, "cable"), length: this.val(b, "length") });
          break;
        case "load": {
          if (!b.mount?.on || !this.places[b.id]) { this.issue("warn", "unmounted", `${this.name(b.id)} isn't on a conductor, so it is left out.`, { block: b.id }); break; }
          const kind = propText(b, "kind") as LoadSpec["kind"];
          parts.push({ kind: "load", block: b.id, p: n(`${b.id}.p`), q: n(`${b.id}.q`), load: { kind, l: this.val(b, "inductance"), q: this.val(b, "q"), c: this.val(b, "capacitance"), r: this.val(b, "resistance") } });
          break;
        }
        case "choke":
          if (!b.mount?.on || this.byId.get(b.mount.on)?.type !== "feedline") this.issue("warn", "unmounted", `${this.name(b.id)} isn't on a feedline, so it is left out.`, { block: b.id });
          else if (this.places[b.id]) parts.push({ kind: "load", block: b.id, p: n(`${b.id}.p`), q: n(`${b.id}.q`), load: { kind: "resistor", l: 0, q: 1, c: 0, r: this.val(b, "impedance") } });
          break;
        case "transmitter":
          parts.push({ kind: "source", block: b.id, hot: n(`${b.id}.out.hot`), ret: n(`${b.id}.out.return`), power: this.val(b, "power"), z0: this.val(b, "impedance") });
          break;
      }
    }
    return parts;
  }

  private checkTerminals(ports: Port[], parts: CircuitPart[]) {
    const tx = this.p.blocks.filter((b) => b.type === "transmitter");
    const conductors = this.p.blocks.some((b) => SPECS[b.type].family === "conductor");
    const ends = this.ends();
    if (!conductors) { this.issue("info", "empty", "Add something that radiates: an element or a wire."); return; }
    if (!tx.length) this.issue("error", "no-transmitter", "There is no transmitter yet, so there is nothing to feed.", { fixes: this.feedFixes() });
    if (tx.length > 1) this.issue("error", "two-transmitters", "Only one transmitter at a time is supported so far.", { block: tx[1].id });

    for (const b of this.p.blocks) {
      if (this.left.has(b.id)) continue;
      const terms = terminalsOf(b, this.p), used = terms.filter((t) => this.hasLine(t.ref));
      const loose = SPECS[b.type].family === "feed" && !used.length;
      for (const t of terms) {
        if (!t.spec.required || used.includes(t)) continue;
        if (b.type === "transmitter") {
          if (tx.length === 1) this.issue("error", "open-terminal", "Nothing is connected to the transmitter.", { block: b.id, terminal: t.ref, fixes: this.feedFixes() });
          continue;
        }
        if (loose) continue;
        if (b.type === "radials" || b.type === "counterpoise") {
          this.issue("warn", "open-terminal", `${this.name(b.id)} ${b.type === "radials" ? "aren't" : "isn't"} connected to anything.`, { block: b.id, terminal: t.ref, fixes: this.returnFixesFor(t.ref) });
          continue;
        }
        const isReturn = b.type === "transformer" && t.spec.id === "b";
        this.issue("error", "open-terminal", isReturn
          ? `The return terminal of ${this.name(b.id)} is open. An end-fed wire needs somewhere for the return current to flow.`
          : `${this.name(b.id)}: “${t.spec.label.toLowerCase()}” isn't connected.`,
        { block: b.id, terminal: t.ref, fixes: isReturn ? this.returnFixes(`${b.id}.a`, t.ref, b) : SPECS[b.type].family === "conductor" ? this.feedFixes() : [] });
      }
      // A pair with only one side wired.
      if (b.type === "feedline" && used.some((t) => t.spec.id === "near")) {
        const hot = this.wired(`${b.id}.near.hot`), ret = this.wired(`${b.id}.near.return`);
        if (hot && !ret) {
          this.issue("error", "open-terminal", `The shield side of ${this.name(b.id)} is open at the antenna. The return current needs somewhere to flow.`,
            { block: b.id, terminal: `${b.id}.near.return`, fixes: this.returnFixes(`${b.id}.near.hot`, `${b.id}.near.return`, b) });
        } else if (ret && !hot) this.issue("error", "open-terminal", `The center conductor of ${this.name(b.id)} isn't connected at the antenna.`, { block: b.id, terminal: `${b.id}.near.hot` });
      }
    }

    // A line has no length. Both sides of a feedpoint have to be in the same place, or a radiating lead would be left out.
    const at = (node: string) => ends.filter((e) => this.find(e.node) === this.find(node));
    const pairs = this.p.blocks.flatMap((b): [Block, string, string][] => this.left.has(b.id) ? []
      : b.type === "transformer" ? [[b, `${b.id}.a`, `${b.id}.b`]] : b.type === "feedline" ? [[b, `${b.id}.near.hot`, `${b.id}.near.return`]]
        : b.type === "transmitter" ? [[b, `${b.id}.out.hot`, `${b.id}.out.return`]] : []);
    for (const [b, hot, ret] of pairs) {
      const x = at(hot), y = at(ret);
      if (!x.length || !y.length || x.some((e) => y.some((f) => dist(e.at, f.at) < SAME))) continue;
      this.issue("error", "apart", `The two sides of ${this.name(b.id)} connect to points ${this.show(dist(x[0].at, y[0].at))} apart. Lines here have no length, so move one part to the other or add a wire.`, { block: b.id });
    }
    const roots = new Map<string, Vec3>();
    for (const e of ends) {
      const r = this.find(e.node), first = roots.get(r);
      if (!first) roots.set(r, e.at);
      else if (dist(first, e.at) > SAME) this.issue("error", "apart", `A line joins two points that are ${this.show(dist(first, e.at))} apart. Lines have no length and don't radiate. Add a wire between them instead.`, { block: this.strands[e.strand]?.block });
    }
    if (!this.issues.some((i) => i.level === "error") && !this.reaches(ports, parts)) {
      this.issue("error", "not-driven", "The transmitter isn't connected through to the antenna.", { block: tx[0]?.id, fixes: [] });
    }
  }

  private wired(node: string) {
    const root = this.find(node);
    return [...this.parent.keys()].some((k) => k !== node && this.find(k) === root) || root !== node;
  }

  /** Follow the circuit from the transmitter and see whether it arrives at a port. */
  private reaches(ports: Port[], parts: CircuitPart[]) {
    const src = parts.find((x) => x.kind === "source");
    if (!src) return false;
    const seen = new Set([src.hot, src.ret]);
    for (let grew = true; grew;) {
      grew = false;
      for (const x of parts) {
        const nodes = x.kind === "transformer" ? [x.a, x.b, x.hot, x.ret] : x.kind === "line" ? [...x.near, ...x.far] : x.kind === "load" ? [x.p, x.q] : []; // a coil at the base is on the way
        if (nodes.some((n) => seen.has(n)) && nodes.some((n) => !seen.has(n))) { nodes.forEach((n) => seen.add(n)); grew = true; }
      }
    }
    // Ports at one junction share a reference, which may be a bystander tied to the same support.
    const junctions = new Map<string, Set<string>>();
    for (const q of ports) junctions.set(q.ref, (junctions.get(q.ref) ?? new Set([q.ref])).add(q.node));
    return [...junctions.values()].some((nodes) => [...nodes].filter((n) => seen.has(n)).length > 1);
  }

  // ---------- fixes ----------

  /** Conductor ends electrically at this point, as `block` plus a place on it that a new part can be mounted at. */
  private endAt(node: string) {
    const e = this.ends().find((x) => x.strand >= 0 && this.find(x.node) === this.find(node));
    if (!e) return null;
    const s = this.strands[e.strand], b = this.byId.get(s.block)!, last = s.pieces[s.pieces.length - 1];
    const away = e.end === 0 ? sub(s.pieces[0].b, s.pieces[0].a) : sub(last.a, last.b);
    return { block: b, at: e.end === 1 ? "end" : isUpright(b) && b.type === "element" ? "base" : "start", away, height: e.at[2] };
  }

  private returnFixes(hot: string, open: string, b: Block): Fix[] {
    const e = this.endAt(hot), out: Fix[] = [];
    if (e && (e.block.type === "element" || e.block.type === "wire")) {
      const lam = LIGHT / this.o.designMHz;
      if (e.block.type === "element" && isUpright(e.block)) out.push(addRadialsFix(e.block.id, open, e.height > 0.05 ? "raised" : "buried", lam, this.o.units));
      if (e.height > 0.3 && !(e.block.type === "element" && isUpright(e.block))) out.push(addCounterpoiseFix(e.block.id, e.at, open, toBearing(scale(e.away, -1)), lam, this.o.units));
    }
    if (b.type === "transformer") {
      const line = this.p.blocks.find((x) => x.type === "feedline" && this.find(`${x.id}.near.return`) === this.find(`${b.id}.line.return`));
      if (line && (!e || e.height > 0.3)) out.push(connectFix("Use the coax shield", open, `${line.id}.shield`, line.id));
    }
    return out;
  }

  private returnFixesFor(terminal: string): Fix[] {
    for (const x of this.p.blocks) {
      if (x.type === "transformer" && !this.hasLine(`${x.id}.b`) && this.hasLine(`${x.id}.a`)) return [connectFix(`Connect to ${this.name(x.id)}`, terminal, `${x.id}.b`)];
      if (x.type === "feedline" && this.hasLine(`${x.id}.near`) && !this.wired(`${x.id}.near.return`)) return [connectFix(`Connect to ${this.name(x.id)}`, terminal, `${x.id}.near.return`)];
    }
    return [];
  }

  /** Offer to connect the transmitter to an obvious feedpoint. */
  private feedFixes(): Fix[] {
    for (const b of this.p.blocks) {
      if (b.type === "feedline" && this.hasLine(`${b.id}.near`) && !this.hasLine(`${b.id}.far`)) return [transmitterFix("Connect a transmitter to the feedline", b.id)];
      if ((b.type === "element" || b.type === "wire") && !this.left.has(b.id)) {
        const t = terminalsOf(b, this.p).filter((x) => x.spec.id === "a" || x.spec.id === "b");
        if (t.length === 2 && !t.some((x) => this.hasLine(x.ref))) return [feedFix(`Feed ${this.name(b.id)} through coax`, b.id)];
      }
    }
    return [];
  }

  // ---------- geometry checks ----------

  private checkGeometry() {
    const real = this.o.ground.kind !== "free";
    for (const id of new Set(this.strands.map((s) => s.block))) {
      const own = this.strands.filter((s) => s.block === id).flatMap((s) => s.pieces);
      if (own.reduce((n, q) => n + dist(q.a, q.b), 0) < 2 * Math.max(...own.map((q) => q.radius))) {
        this.issue("error", "thick", `${this.name(id)} is thicker than it is long.`, { block: id, prop: "diameter" });
      }
    }
    for (const s of this.strands) {
      if (!real || s.copies) continue;
      const zs = s.pieces.flatMap((q) => [q.a[2], q.b[2]]), low = Math.min(...zs);
      if (low < -1e-6) this.issue("error", "below-ground", `${this.name(s.block)} goes ${this.show(-low)} below ground. Raise it or make it shorter.`, { block: s.block });
      else if (s.pieces.some((q) => Math.max(q.a[2], q.b[2]) < TOUCH)) {
        this.issue("error", "at-surface", `${this.name(s.block)} lies exactly at ground level, where results mean nothing. Raise it a little.`, { block: s.block });
      }
    }
    // Radials: only those that pass under or over other conductors matter, and the ring is checked as one ring.
    const all = this.strands.flatMap((s, i) => s.copies ? [] : s.pieces.map((q) => ({ ...q, i, block: s.block })));
    for (let x = 0; x < all.length; x++) {
      for (let y = x + 1; y < all.length; y++) {
        const p = all[x], q = all[y];
        if (p.block === q.block) continue;
        const near = approach(p.a, p.b, q.a, q.b);
        if (near.d > 0.1) continue;
        const [a, b] = [this.name(p.block), this.name(q.block)];
        const tips = [p.a, p.b].some((u) => [q.a, q.b].some((v) => dist(u, v) < SAME));
        if (tips) {
          const shared = [p.a, p.b].find((u) => [q.a, q.b].some((v) => dist(u, v) < SAME))!;
          const u = sub(dist(p.a, shared) < SAME ? p.b : p.a, shared), v = sub(dist(q.a, shared) < SAME ? q.b : q.a, shared);
          if (dot(u, v) / (norm(u) * norm(v)) > 0.9995) this.issue("error", "overlap", `${a} and ${b} lie on top of each other.`, { block: q.block });
        } else if (near.d < p.radius + q.radius + 1e-4) {
          this.issue("error", "touching", `${a} and ${b} touch where they cross. Separate them, or join them at their ends.`, { block: q.block });
        } else this.issue("warn", "crossing", `${a} and ${b} pass ${this.show(near.d)} apart. They are treated as not connected.`, { block: q.block });
      }
    }
  }
}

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

/** Names people would use. Elements are named by where they sit: a reflector is behind the driven element, directors ahead. */
export function blockNames(p: Project, along: Record<string, number> = {}): Record<string, string> {
  const names: Record<string, string> = {}, groups = new Map<string, Block[]>();
  const put = (label: string, b: Block) => groups.set(label, [...(groups.get(label) ?? []), b]);
  const byPlace = (x: Block, y: Block) => (along[x.id] ?? 0) - (along[y.id] ?? 0);
  for (const b of p.blocks) {
    if (b.type === "element") {
      const mates = p.blocks.filter((x) => x.type === "element" && x.mount?.on === b.mount?.on && x.fed === true);
      const boom = p.blocks.find((x) => x.id === b.mount?.on)?.type === "boom";
      if (b.fed === true) put(isUpright(b) ? "Vertical" : boom ? "Driven element" : "Dipole", b);
      else if (boom && mates.length === 1) put((along[b.id] ?? 0) < (along[mates[0].id] ?? 0) ? "Reflector" : "Director", b);
      else put("Parasitic element", b);
    } else if (b.type === "transformer") put(propText(b, "ratio") === "1:1" ? "Balun" : "Transformer", b);
    else if (b.type === "load") put({ coil: "Coil", trap: "Trap", capacitor: "Capacitor", resistor: "Resistor" }[propText(b, "kind")] ?? "Load", b);
    else if (b.type === "feedline") put(/line|open/i.test(propText(b, "cable")) ? "Feedline" : "Coax", b);
    else put(SPECS[b.type].label, b);
  }
  for (const [label, list] of groups) {
    if (label === "Director" || label === "Reflector") list.sort(byPlace);
    list.forEach((b, i) => { names[b.id] = b.name || (list.length > 1 ? `${label} ${i + 1}` : label); });
  }
  return names;
}

export const compile = (p: Project, o: CompileOptions): Compiled => new Compiler(p, o).run();
