// Works out where everything goes in the block diagram. Pure, so it can be tested without a screen.
// Three areas, one above the other: the antenna seen from the side, the feedline, and the shack.
// The front of an antenna on a boom points right. Its elements would be dots from there, so they are turned a little toward the viewer.
// Dipoles and wires are seen in their full length. A line of text above the soil says which direction is on the right, see `sideView`.
// The feed system runs from left, the antenna, to right, the radio. Only wires and cables cross from one area to another.

import { branches } from "../posts.ts";
import {
  type Area, areasOf, type Block, cableAt, type Compiled, dist, focusOf, format, frontOf, isBalanced, isBonded, isDriven, isFolded, isLoop, isPost, isUpright, isWired, kindOf, mateOf, type Mount, plugOf, type Project, propText, reach, shownTerminals, sideView, SPECS, terminalsOf, tiesOf, toBearing, usualFocal, type Vec3,
} from "@app/core";

export interface Pt { x: number; y: number }
/** A point with the direction in which a line leaves it. */
export interface End extends Pt { dx: number; dy: number; /** For a line that has to go around something: where it goes past, and up or down to where. `level` is where it turns sideways, if it leaves downward. */ via?: Pt & { level?: number } }

/** Something long that other parts can sit on: a support or a conductor. */
export interface Bar {
  block: string;
  kind: "support" | "metal";
  pts: Pt[];
  /** What is drawn in place of `pts`, if that is something else: the trunk of a tree, a building with its roof, or the outline of a dish or a horn. */
  drawn?: Pt[];
  /** The branches of a tree, which end on `pts`, or what holds the feed of a dish. */
  limbs?: [Pt, Pt][];
  /** Metres from one end of `pts` to the other. */
  length: number;
  width: number;
  title: string;
  sub: string;
  label: Pt;
  anchor: "start" | "middle" | "end";
  /** The bar it slides along, if it does. */
  on?: string;
  /** Where it sits on that bar. */
  at?: Pt;
  ticks?: Pt[];
  /** Distances along it and how far down they are drawn, if that isn't to scale. */
  steps?: Heights;
  /** Two conductors side by side. */
  hollow?: boolean;
  /** Which end is closer to the viewer, for something that is drawn at a slant to look deep. */
  near?: "start" | "end";
}
export interface Box {
  block: string; kind: "metal" | "elec"; x: number; y: number; w: number; h: number; title: string; sub: string; readings?: string[];
  /** The top of its area, which positions chosen by the user count from. */
  top: number;
  /** Small, and on something else. */
  chip?: boolean; loose?: boolean;
  /** Where the name and the reading of a coil, a trap, or the like are written. Its box is only a mark on the conductor. `lead` goes there from the mark, if it isn't next to it. */
  note?: Pt & { anchor: "start" | "middle" | "end"; lead?: [Pt, Pt] };
  /** Where its text starts, and how much room there is. */
  text?: { x: number; y: number; w: number };
  /** Where the SWR on each side is written. */
  sides?: Partial<Record<Side, Pt & { turned: boolean }>>;
}
export type Side = "antenna" | "radio";
const SIDES: Side[] = ["antenna", "radio"];
/** The connectors of a part that show an SWR. It can differ from one side of a part to the other. */
const sidesOf = (b: Block): Side[] => (["feedline", "transformer", "network", "tuner"].includes(b.type) ? SIDES : b.type === "radio" ? ["antenna"] : []);
/** A box in its column and row, and all boxes that hang together, with the stubs below them. `left` and `right` is room for lines that go around. */
interface Spot { b: Block; col: number; row: number }
interface Group { spots: Spot[]; hang: Map<string, { b: Block; side: "below" | Side }[]>; widths: number[]; left: number; right: number; wide: number }
export interface Pin extends End { ref: string; block: string; open: boolean; wired: boolean; required: boolean; kind: "metal" | "elec"; label: string; tag?: { text: string; x: number; y: number; anchor: "start" | "middle" | "end" };
  /** How far around it a press counts, if it is part of a connector. */
  hit?: number }
/** Two pins that belong together, drawn as one connector. Dragging it connects both. */
export interface Plug extends End { ref: string; block: string; left: number; top: number; w: number; h: number; kind: "metal" | "elec"; label: string }
export interface Line { index: number; a: End; b: End; look: "wire" | "coax" | "ladder"; metal: boolean; /** Whether it passes over other parts. */ over?: boolean }
export interface Fan { block: string; at: Pt; spread: Pt[]; title: string; sub: string; label: Pt; anchor: "start" | "end" }
export interface Zone { id: Area; label: string; top: number; bottom: number }
/** The room that a loss takes, such as "66.3 W ground loss": with some air around it, and without. */
const LOSS = { wide: 142, least: 112 };

export interface Scene { width: number; height: number; /** Where the drawing ends. Below that, it only fills the pane. */ low: number; ground: number; zones: Zone[]; bars: Bar[]; boxes: Box[]; pins: Pin[]; plugs: Plug[]; lines: Line[]; fans: Fan[]; tray: number | null; /** What stands on the ground, from left to right. */ posts: { block: string; x: number }[]; /** The direction to the right, written just above the soil. */ way: Pt & { text: string }; fronts: Fronts; heights: Heights; /** Where the loss in the ground is written, just below the line, and the one in the feedline, at the top of its area: their right ends. */ soil: Pt; feed: Pt }

/** For each boom, whether its front is where distances along it grow (1) or shrink (-1). */
export type Fronts = Record<string, 1 | -1>;
/** Pairs of a distance in metres and where it is drawn, both growing or one growing and the other shrinking. */
export type Heights = [metres: number, px: number][];
/** Looks a value up between the pairs of a list. `from` says which side is known. The list goes on in a straight line past its ends. */
export function lookUp(list: Heights, value: number, from: 0 | 1 = 0): number {
  const to = from ? 0 : 1, rising = list[list.length - 1][from] >= list[0][from];
  let i = 1;
  while (i < list.length - 1 && (rising ? list[i][from] < value : list[i][from] > value)) i++;
  const a = list[i - 1], b = list[i], span = b[from] - a[from];
  return span ? a[to] + ((b[to] - a[to]) * (value - a[from])) / span : a[to];
}
/** Something is drawn at least this many pixels above something else. */
interface Apart { low: number; high: number; px: number }
/**
 * How high above the ground each height is drawn. It is to scale, unless things would be drawn on top of each other. Those move apart, and the rest
 * gets closer to make room. `tall` is what this needs, if there isn't enough.
 */
export function spread(highest: number, room: number, rules: Apart[]): { heights: Heights; tall: number } {
  const knots = [...new Set([0, highest, ...rules.flatMap((r) => [r.low, r.high])])].sort((a, b) => a - b), index = new Map(knots.map((h, i) => [h, i]));
  const below: { from: number; px: number }[][] = knots.map(() => []);
  for (const r of rules) below[index.get(r.high)!].push({ from: index.get(r.low)!, px: r.px });
  const drawn = (scale: number) => knots.reduce<number[]>((y, h, i) => { y.push(i ? Math.max(y[i - 1] + scale * (h - knots[i - 1]), ...below[i].map((r) => y[r.from] + r.px)) : 0); return y; }, []);
  const least = drawn(0).at(-1)!, tall = Math.max(room, least * 1.1);
  let low = 0, high = tall / highest;
  if (drawn(high).at(-1)! > tall + 0.5) for (let i = 0; i < 24; i++) { const mid = (low + high) / 2; if (drawn(mid).at(-1)! > tall) high = mid; else low = mid; }
  else low = high;
  const y = drawn(low);
  return { heights: knots.map((h, i) => [h, y[i]]), tall };
}
/**
 * Where the points of a wire go from left to right. Those that hang in the air keep their place between or beside the ones whose place is `known`,
 * with `right` to the right, or else what is farther away from the viewer. If there are none, the wire takes 300 pixels around `middle`.
 */
export function sideways(points: Vec3[], known: (number | null)[], middle = 0, right: readonly [number, number] = [1, 0]): number[] {
  const way = (i: number, j: number) => [points[j][0] - points[i][0], points[j][1] - points[i][1]], far = (i: number, j: number) => Math.hypot(...way(i, j));
  const all = points.map((_, i) => i), tied = all.filter((i) => known[i] !== null), farthest = (i: number) => all.reduce((m, j) => (far(i, j) > far(i, m) * 1.001 ? j : m), i);
  const a = tied[0] ?? farthest(0), x0 = known[a] ?? null, apart = (j: number) => (far(a, j) > 1e-9 ? Math.abs(known[j]! - x0!) : 0), last = tied.reduce((m, j) => (apart(j) > apart(m) ? j : m), a), two = apart(last) > 30;
  const z = two ? last : farthest(a), [north, west] = way(a, z), n = far(a, z), toward = [north * right[0] + west * right[1], west * right[0] - north * right[1]].find((d) => Math.abs(d) > n * 1e-3) ?? 0;
  const px = two ? known[last]! - x0! : (x0 === null ? 300 : 150) * (toward >= 0 ? 1 : -1), beyond = two ? 200 / Math.abs(px) : 0;
  const x = all.map((i) => { if (known[i] !== null) return known[i]!; const [p, q] = way(a, i), t = n ? clamp((p * north + q * west) / (n * n), two ? -beyond : -1, 1 + beyond) : 0; return x0 === null ? middle + px * (t - 0.5) : x0 + px * t; });
  for (const i of all) if (known[i] === null) for (const j of [i - 1, i + 1]) if (known[j] != null && Math.abs(x[i] - x[j]) < 30) x[i] = x[j] + 40 * (Math.sign(px) || 1); // not on top of the mast that holds the other end
  return x;
}
/** The start of a long name, where there isn't room for all of it. */
export const brief = (name: string, most = 28): string => { const all = [...name]; return all.length > most ? `${all.slice(0, most - 1).join("").trimEnd()}…` : name; };
/** How far the trunk of a tree is from what hangs on it, how much a branch rises, and how far the trunk goes on above the top one. A roof is as wide as it is high. */
const TREE = { off: 44, rise: 11, over: 10 }, ROOF = 40;
/** How tall a dish is, and how long a horn, in pixels. */
const DISH = 140, HORN = 34;
/** Half of the longest element on a boom, from its middle to the far end. */
const DEPTH = { x: 34, y: -46 };

/** `apart` and `gap` are between boxes, sideways and downward. `mark` is the room that an SWR takes at the side of a box. */
export const BOX = { w: 154, h: 50, least: 72, line: 16, apart: 84, gap: 22, chip: 26, mark: 20 };
/** How far from a box a line goes past it, and how far apart several of them are. */
const AROUND = { off: 46, step: 14 };
/** Room for the names of a connector on the side of a box, besides the usual distance from the edge of the drawing. */
const NAMES = 26;
/** The same for a line that goes past a feedpoint. */
const LANE = { off: 16, step: 24 };
/** How far apart elements at the same place are drawn, and their names. */
const FAN = { step: 42, name: 30 };
/** How far apart counterpoises at the same place are drawn, and their names. */
const BESIDE = { x: 30, y: 32 };
/** A mark on a conductor: how long it is across that, and along it, and how far apart several of them are. The room that a reading such as "210 V, 0.2 W lost" takes. */
const MARK = { across: 20, along: 10, apart: 14, reading: 96 };
/** Where the text of a mark can go: how far beside it and up or down from there, or above and below it. The best places come first. */
const NOTES = [0, 14, 30, 50, 74, 102].flatMap((out) => [0, 4, -4, 9, -9, 14, -14, 20, -20, 27, -27, 35, -35, 44, -44, 54, -54, 65, -65, 77, -77, 90, -90].map((down) => ({ out, down, cost: Math.abs(down) + out / 2 }))).sort((a, b) => a.cost - b.cost);
const ROWS = [0, 13, 26, 39, 52, 65, 78].flatMap((more) => (["middle", "start", "end"] as const).flatMap((anchor) => [-1, 1].map((way) => ({ more, anchor, way, cost: more + (anchor === "middle" ? 0 : 4) + (way > 0 ? 6 : 0) })))).sort((a, b) => a.cost - b.cost);
/** Where else it can go if all of those are taken: how far up or down, and which part of it is above or below the mark. */
const NEARBY = Array.from({ length: 16 }, (_, i) => 14 + 6 * i).flatMap((off) => [-1, 1].flatMap((way) => [0.5, 0.25, 0.75, 0.05, 0.95].map((part) => ({ down: way * off, part }))));
/** Where something that hangs below a box starts: beside the cable that goes down from its middle. */
const besides = (w: number) => w / 2 + 27;
/** Two terminals of one connector: how far apart, how far when what they lead to is farther apart, and the connector around them. */
export const PAIR = { gap: 44, widest: 100, r: 10 };
/** Room for connectors and their labels above and below the boxes of an area. */
const AIR = { above: 46, below: 34 };

export const along = (pts: Pt[], t: number): Pt => {
  const n = pts.slice(1).map((q, i) => Math.hypot(q.x - pts[i].x, q.y - pts[i].y)), total = n.reduce((a, b) => a + b, 0);
  let left = t * total;
  for (let i = 0; i < n.length; i++) {
    if (left <= n[i] || i === n.length - 1) { const k = n[i] ? left / n[i] : 0; return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * k, y: pts[i].y + (pts[i + 1].y - pts[i].y) * k }; }
    left -= n[i];
  }
  return pts[0];
};

/** The point of a bar at a distance along it. */
export const pointOf = (bar: Pick<Bar, "pts" | "length" | "steps">, metres: number): Pt => {
  const d = clamp(metres, 0, bar.length);
  return bar.steps ? { x: bar.pts[0].x, y: lookUp(bar.steps, d) } : along(bar.pts, bar.length ? d / bar.length : 0);
};

/** Closest point of a bar to a point on screen: how far away it is, and the distance along the bar in metres. */
export function project(bar: Pick<Bar, "pts" | "length" | "steps" | "drawn">, p: Pt): { metres: number; away: number; at: Pt } {
  const beside = (bar.drawn?.[0].x ?? bar.pts[0].x) - bar.pts[0].x; // everything between a trunk and the ends of its branches is the tree
  if (beside) p = { x: p.x - clamp(p.x - bar.pts[0].x, Math.min(0, beside), Math.max(0, beside)), y: p.y };
  let best = { metres: 0, away: Infinity, at: bar.pts[0] }, before = 0;
  const n = bar.pts.slice(1).map((q, i) => Math.hypot(q.x - bar.pts[i].x, q.y - bar.pts[i].y)), total = n.reduce((a, b) => a + b, 0) || 1;
  bar.pts.slice(1).forEach((q, i) => {
    const a = bar.pts[i], len = n[i] || 1, t = Math.min(1, Math.max(0, ((p.x - a.x) * (q.x - a.x) + (p.y - a.y) * (q.y - a.y)) / (len * len)));
    const at = { x: a.x + (q.x - a.x) * t, y: a.y + (q.y - a.y) * t }, away = Math.hypot(p.x - at.x, p.y - at.y);
    if (away < best.away) best = { metres: ((before + t * len) / total) * bar.length, away, at };
    before += len;
  });
  if (bar.steps) best.metres = clamp(lookUp(bar.steps, best.at.y, 1), 0, bar.length);
  return best;
}

export interface LayoutOptions {
  show: (v: number) => string;
  /** Lines of results to show on a block. */
  readings?: Record<string, string[]>;
  /** The space there is, in pixels. The drawing keeps to it when it can, and grows past it when it must. */
  room?: { w: number; h: number };
  /** Keeps booms the way they are, so that nothing turns around while a part is dragged. */
  fronts?: Fronts;
  /** Keeps heights where they are drawn, for the same reason. */
  heights?: Heights;
}

const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
const RANK: Record<Area, number> = { antenna: 0, feedline: 1, shack: 2 };
const POINTS = ["North", "Northeast", "East", "Southeast", "South", "Southwest", "West", "Northwest"];
const degrees = (north: number, west: number) => Math.round((toBearing([north, west, 0]) * 1800) / Math.PI) / 10 % 360;
/** What a direction is called: its name if it has one, or else its bearing. `to` makes it a part of a sentence. */
export const compass = ([north, west]: readonly [number, number], to = ""): string => { const d = degrees(north, west), k = Math.round(d / 45), named = Math.abs(d - 45 * k) < 0.5; return to ? (named ? `${to}${POINTS[k % 8].toLowerCase()}` : `toward ${d}°`) : named ? POINTS[k % 8] : `Toward ${d}°`; };

/** The antenna is moved sideways, if there is room, so that its feedpoint is right above the first box of the feedline. */
export function layout(p: Project, c: Compiled, o: LayoutOptions): Scene {
  const first = arrange(p, c, o, 0);
  return Math.abs(first.lean) < 2 ? first.scene : arrange(p, c, o, -first.lean).scene;
}

/** `lean` is how far the feedpoint is to the right of what it is connected to. */
function arrange(p: Project, c: Compiled, o: LayoutOptions, shift: number): { scene: Scene; lean: number } {
  const bars: Bar[] = [], boxes: Box[] = [], pins: Pin[] = [], plugs: Plug[] = [], fans: Fan[] = [], bar = new Map<string, Bar>();
  const byId = new Map(p.blocks.map((b) => [b.id, b])), name = (b: Block) => c.names[b.id] ?? b.id, areas = areasOf(p);
  const placed = (b: Block) => !!c.rails[b.id], v = (b: Block, k: string) => c.values[`${b.id}.${k}`] ?? 0;
  const put = (b: Bar) => { bars.push(b); bar.set(b.block, b); return b; };
  const mountId = (b: Block) => (b.type === "wire" ? b.from?.on : b.mount?.on);
  const parent = (b: Block) => byId.get(mountId(b) ?? "");
  const root = (b: Block): Block => { const seen = new Set<string>(); let x = b; for (let q = parent(x); q && !seen.has(q.id); q = parent(x)) { seen.add(q.id); x = q; } return x; };
  const inner = p.blocks.filter((b) => placed(b) && SPECS[b.type].family !== "feed");
  const results = (b: Block) => o.readings?.[b.id] ?? [], room = o.room ?? { w: 660, h: 660 };
  /** What a terminal is connected to. */
  const partner = (ref: string): string | undefined => { const w = p.wires.find((q) => q.includes(ref)); return w && (w[0] === ref ? w[1] : w[0]); };
  const blockAt = (ref: string | undefined) => (ref ? byId.get(ref.slice(0, ref.indexOf("."))) : undefined);

  // ---------- the feedline and the shack: which box goes in which column ----------
  const riders = (hostId: string) => p.blocks.filter((b) => (b.type === "load" || b.type === "choke") && b.mount?.on === hostId).sort((a, b) => (c.along[a.id] ?? 0) - (c.along[b.id] ?? 0));
  const tall = (b: Block) => Math.max(BOX.least, BOX.h + results(b).length * BOX.line + 6) + (b.type === "feedline" && riders(b.id).length ? 34 : 0);
  const upside = (b: Block) => (b.type === "stub" ? "across" : "antenna");
  // From here on, a side is what it faces. Only a part that is connected the other way around has a connector with another name there.
  /** The name of the connector on a side, or the side that a connector is on. */
  const swap = (b: Block, side: string) => (!c.turned.includes(b.id) || side === "across" ? side : side === "antenna" ? "radio" : "antenna");
  const joined = new Map<string, { block: Block; plug: string }[]>();
  /** Everything a connector leads to, nearest first: from its pin if it can, or from its shield. Several lines can meet at one point. */
  const others = (b: Block, plug: string): { block: Block; plug: string }[] => {
    const key = `${b.id}.${plug}`, known = joined.get(key);
    if (known) return known;
    let out: { block: Block; plug: string }[] = [];
    for (const ref of plugOf(b, p, swap(b, plug)) ?? []) {
      const found = [ref];
      for (let i = 0; i < found.length; i++) for (const w of p.wires) { const to = w[0] === found[i] ? w[1] : w[1] === found[i] ? w[0] : null; if (to && !found.includes(to)) found.push(to); }
      out = found.flatMap((r) => { const q = blockAt(r); return q && q !== b ? [{ block: q, plug: swap(q, r.slice(q.id.length + 1).split(".")[0]) }] : []; });
      if (out.length) break;
    }
    joined.set(key, out);
    return out;
  };
  /** Boxes of an area that are connected to each other from left to right. Those that are parallel are below each other, in one column. */
  const groupsOf = (area: Area): Group[] => {
    const all = p.blocks.filter((b) => areas.get(b.id) === area && b.type !== "choke"), hang: Group["hang"] = new Map();
    const main = all.filter((b) => b.type !== "stub").sort((a, b) => (c.places[a.id]?.[0] ?? 0) - (c.places[b.id]?.[0] ?? 0)), here = new Set(main); // in the order of what they lead to
    const after = new Map(main.map((b) => { const to = others(b, "radio").filter((q) => q.plug === "antenna").map((q) => q.block); return [b, main.filter((q) => to.includes(q))]; }));
    const before = new Map(main.map((b) => [b, main.filter((q) => after.get(q)!.includes(b))])), depth = new Map<Block, number>();
    const measure = (b: Block, path: Block[]): number => { // as far right as the longest way there
      if (path.includes(b)) return -1; // a ring
      if (!depth.has(b)) depth.set(b, Math.max(-1, ...before.get(b)!.map((q) => measure(q, [...path, b]))) + 1);
      return depth.get(b)!;
    };
    for (const b of main) measure(b, []);
    const groups: Group[] = [], done = new Set<Block>(), group = (spots: Spot[]) => {
      const least = Math.min(...spots.map((q) => q.col));
      for (const q of spots) q.col -= least;
      const g: Group = { spots, hang, widths: [], left: 0, right: 0, wide: 0 };
      for (const q of spots) g.widths[q.col] = Math.max(g.widths[q.col] ?? BOX.w, BOX.w + BOX.mark * sidesOf(q.b).filter((x) => !edge(g, q, x).way).length);
      const around = (side: (typeof SIDES)[number], col: number) => spots.filter((q) => q.col === col && plugOf(q.b, p, side) && edge(g, q, side).around).length, room = (n: number, free: number) => (n ? AROUND.off + AROUND.step * n + free : 0);
      const named = (side: (typeof SIDES)[number], col: number) => (spots.some((q) => q.col === col && plugOf(q.b, p, side) && !edge(g, q, side).way) ? NAMES : 0);
      const first = spots.some((q) => q.col === 0 && hang.get(q.b.id)?.some((h) => h.side === "antenna")) ? (BOX.apart + BOX.w) / 2 : 0; // a stub on the left
      g.left = Math.max(named("antenna", 0), room(around("antenna", 0), 46), first); g.right = Math.max(named("radio", g.widths.length - 1), room(around("radio", g.widths.length - 1), 8)); // on the left is the name of the area
      const last = Math.max(0, ...spots.filter((q) => q.col === g.widths.length - 1).flatMap((q) => hang.get(q.b.id) ?? []).map((q) => (q.side === "below" ? besides(g.widths.at(-1)!) + BOX.w - g.widths.at(-1)! : (BOX.apart + BOX.w) / 2)));
      g.wide = g.left + g.widths.reduce((n, w) => n + w + BOX.apart, -BOX.apart) + Math.max(g.right, last);
      groups.push(g);
    };
    const loose: Block[] = [];
    for (const s of all) if (s.type === "stub") { const h = hostOf(s); if (h && here.has(h.host)) hang.set(h.host.id, [...(hang.get(h.host.id) ?? []), { b: s, side: h.side }]); else loose.push(s); }
    for (const first of [...main].sort((x, y) => depth.get(x)! - depth.get(y)!)) {
      if (done.has(first)) continue;
      const spots: Spot[] = [];
      const put = (b: Block, row: number) => {
        if (done.has(b)) return;
        done.add(b);
        while (spots.some((q) => q.col === depth.get(b) && q.row === row)) row++;
        spots.push({ b, col: depth.get(b)!, row });
        for (const q of [...after.get(b)!, ...before.get(b)!]) put(q, row);
      };
      put(first, 0);
      group(spots);
    }
    for (const s of loose) group([{ b: s, col: 0, row: 0 }]);
    return groups;
  };
  /** The box that a stub hangs from: below the cable there, or below the space beside the box. A stub across an antenna, or across the top of a box, stands next to it. */
  const hostOf = (s: Block): { host: Block; side: "below" | Side } | null => {
    const near = (plugOf(s, p, "across") ?? []).flatMap((r) => p.wires.flatMap(([a, b]) => (a === r ? [b] : b === r ? [a] : []))), to = near.find((r) => blockAt(r)?.type !== "stub"), host = blockAt(to);
    if (!host || areas.get(host.id) !== areas.get(s.id)) return null;
    const side = swap(host, to!.includes(".antenna.") ? "antenna" : "radio") as Side, way = wayOf(host, side);
    return way < 0 ? null : { host, side: way ? "below" : side };
  };
  /** The way that a connector faces: up or down to another area, or 0 for sideways. */
  const wayOf = (b: Block, side: string): number => {
    const mine = areas.get(b.id)!, to = others(b, side), facing = side === "radio" ? "antenna" : "radio";
    if (to.some((q) => areas.get(q.block.id) === mine && q.plug === facing) && b.type !== "stub") return 0;
    const far = to.find((q) => areas.get(q.block.id) !== mine);
    return far ? Math.sign(RANK[areas.get(far.block.id)!] - RANK[mine]) : side === "radio" ? (mine === "feedline" ? 1 : 0) : -1;
  };
  /** The same, unless another box is in the way there, or the other connector of the box is. Then the connector is on the side, and its line goes `around` the box. */
  const edge = (g: Pick<Group, "spots">, s: Spot, side: string): { way: number; around: number } => {
    const way = wayOf(s.b, side), second = side === "radio" && !!plugOf(s.b, p, "antenna") && wayOf(s.b, "antenna") === way;
    const blocked = way !== 0 && (second || g.spots.some((q) => q.col === s.col && (way < 0 ? q.row < s.row : q.row > s.row)));
    return blocked ? { way: 0, around: way } : { way, around: 0 };
  };
  /**
   * How tall each row is. Boxes side by side are equally tall, so that the connectors in the middle of their sides are level, and their text starts
   * at the same height. Room for results is kept, so that nothing jumps when they arrive.
   */
  const rowsOf = (area: "feedline" | "shack") => {
    const groups = groupsOf(area), rows: { top: number; tall: number; lead: number; tail: number }[] = [];
    let height = 0;
    for (let r = 0; groups.some((g) => g.spots.some((q) => q.row === r)); r++) {
      const here = groups.flatMap((g) => g.spots.filter((q) => q.row === r).map((q) => ({ g, q }))), marked = (way: number) => here.some(({ g, q }) => sidesOf(q.b).some((side) => edge(g, q, side).way === way));
      const lead = marked(-1) ? BOX.line : 0, tail = marked(1) ? BOX.line + 2 : 0, tallest = lead + tail + Math.max(...here.map(({ q }) => tall(q.b)));
      rows.push({ top: height, tall: tallest, lead, tail });
      height += tallest + Math.max(0, ...here.map(({ g, q }) => (g.hang.get(q.b.id) ?? []).reduce((h, s) => h + BOX.gap + tall(s.b), 0))) + BOX.gap;
    }
    return { groups, rows, height: Math.max(0, height - BOX.gap), wide: Math.max(0, groups.reduce((n, g) => n + g.wide + BOX.apart, -BOX.apart)) };
  };
  const plans = { feedline: rowsOf("feedline"), shack: rowsOf("shack") };

  // ---------- where the ground-standing things go ----------
  const booms = inner.filter((b) => b.type === "boom");
  /** Whether nothing holds a wire: its points are all given by their coordinates. */
  const inAir = (b: Block) => b.type === "wire" && !tiesOf(b).some(({ mount }) => mount.on !== b.id && c.rails[mount.on]);
  const { right: faces, through } = sideView(p, c, o.fronts), ahead = (q: readonly number[]) => q[0] * faces[0] + q[1] * faces[1];
  /** How far something is behind the plane of the drawing, away from the viewer. */
  const away = (q: readonly number[]) => q[1] * faces[0] - q[0] * faces[1];
  /** Where something stands, by which it has its place from left to right: how far to the right, and then how far away, like the ends of an element on a boom. A wire in the air counts with its middle. */
  const stands = (b: Block) => { const at = inAir(b) ? c.rails[b.id].points : [c.places[b.id] ?? [0, 0, 0]]; return [ahead, away].map((f) => Math.round((Math.min(...at.map(f)) + Math.max(...at.map(f))) * 5e5)); };
  const stations = inner.filter((b) => root(b) === b && (b.type !== "wire" || inAir(b)) && b.type !== "boom" && !(b.type === "radials" && parent(b)))
    .map((b) => ({ b, at: stands(b) })).sort((q, z) => q.at[0] - z.at[0] || q.at[1] - z.at[1]).map(({ b }) => b);
  const place = new Map(stations.map((s, i) => [s.id, i]));
  const across = (b: Block) => b.type === "element" && !isUpright(b);
  /** Several booms on one mast. Their elements are drawn smaller if there are many. */
  const floors = new Map<string, number>();
  for (const b of booms) floors.set(root(b).id, (floors.get(root(b).id) ?? 0) + 1);
  const stacked = (b: Block) => floors.get(root(b).id)! > 1, small = Math.max(0, ...floors.values()) > 2 ? 0.74 : 1, HALF = 62 * small, deep = { x: DEPTH.x * small, y: DEPTH.y * small };
  /** Whether there are coils, traps, or the like on it. What they read takes room beside it. */
  const loaded = (b: Block) => p.blocks.some((q) => q.type === "load" && q.mount?.on === b.id);
  const crowd = inner.some((b) => across(b) && parent(b)?.type === "boom" && loaded(b)), boomPx = Math.min(560, Math.max(crowd ? 470 : 380, booms.length > 1 ? 380 : room.w - (crowd ? 220 : 130)));
  /** Where along a boom the thing that carries it is, from 0 to 1. */
  const hold = (b: Block) => { const n = c.rails[b.id].length; return n ? reach(c.rails[b.id].points, c.places[b.id]) / n : 0; };
  /** How far along a boom an element is drawn. One that is past the end is drawn past it, but not so far away that nothing else can be seen. */
  const share = (q: Block, b: Block) => clamp((c.along[q.id] ?? 0) / (c.rails[b.id].length || 1), -0.5, 1.5);
  const fronts: Fronts = Object.fromEntries(booms.map((b) => [b.id, o.fronts?.[b.id] ?? frontOf(p, b.id, c.along, c.rails)]));
  /** What a boom or a dipole says of itself if it runs another way than the drawing shows. */
  const elsewhereTo = (b: Block): string => {
    const [a, z] = [c.rails[b.id].points[0], c.rails[b.id].points.at(-1)!], way = fronts[b.id] ?? 1, [n, w] = [(z[0] - a[0]) * way, (z[1] - a[1]) * way], far = Math.hypot(n, w);
    if (b.type === "boom") return ahead([n, w]) < 0.9998 * far ? `, toward ${degrees(n, w)}°` : "";
    return ahead([n, w]) < 0.9998 * far ? `, broadside toward ${degrees(-w, n)}°` : "";
  };
  /** How far along its support a boom or a horizontal element is, from the start of that support: the foot of a mast. */
  const upAt = (b: Block): string => { const q = parent(b); return q && c.rails[q.id] ? `, at ${o.show(c.along[b.id] ?? reach(c.rails[q.id].points, c.places[b.id]))}` : ""; };
  const boomSays = (b: Block): string => `${o.show(c.rails[b.id].length)}${upAt(b)}${b.metal === true ? ", metal" : ""}${elsewhereTo(b)}`;
  const hornSays = (b: Block) => `${kindOf(b) === "round" ? o.show(v(b, "diameter")) : kindOf(b) === "rect" ? `${o.show(v(b, "width"))} × ${o.show(v(b, "height"))}` : `${format(v(b, "beam"), "angle")} wide`}${parent(b)?.type === "dish" ? "" : `${upAt(b)}${aims(b)}`}`;
  /** The size of something that stands on the ground, and how far in front of the drawing's plane or behind it that is, because left and right don't show it. */
  const sizeOf = (b: Block): string => {
    const q = c.places[b.id], off = q && through ? away(q) - away(through) : 0, across = q && through ? ahead(q) - ahead(through) : 0, s = Math.sign(off);
    return `${o.show(c.rails[b.id].length)}${Math.abs(off) > 0.05 * Math.hypot(off, across) && Math.abs(off) > 1e-3 ? `, ${o.show(Math.abs(off))} ${compass([-faces[1] * s, faces[0] * s], "to the ")}` : ""}`;
  };
  /**
   * A dish from the side, by its real shape as far as there is room: the curve, the focus, and what holds the feed, in pixels from its middle. It points
   * to the right, or to the left if it points away from what is on the right.
   */
  const dishShape = (b: Block) => {
    const offset = kindOf(b) === "offset", focal = clamp(c.values[`${b.id}.focal`] ?? Number(usualFocal(b)), 0.32, 0.75), f = focusOf({ diameter: 1, focal, offset, error: 0 }), deep = offset ? f.below ** 2 / ((f.ahead + Math.hypot(f.ahead, f.below)) * 2) : 0;
    const full = offset ? f.ahead + deep : focal, turn = turned(b), curve = Array.from({ length: 17 }, (_, i) => { const u = i / 16 + (offset ? 0 : -0.5); return turn((u * u) / (4 * full) - deep, u - (offset ? 0.5 : 0)); }), focus = turn(f.ahead, -f.below);
    return { curve, focus, arms: (offset ? [curve[0]] : [curve[0], curve[16]]).map((q): [Pt, Pt] => [q, focus]) };
  };
  /** From “ahead” and “up” to the drawing, for something that points up by an angle. */
  const turned = (b: Block, size = DISH) => { const [n, w] = headingOf(b), way = ahead([n, w]) < -0.01 ? -1 : 1, t = clamp(v(b, "tilt"), -Math.PI / 2, Math.PI / 2); return (x: number, up: number): Pt => ({ x: (x * Math.cos(t) - up * Math.sin(t)) * size * way, y: -(x * Math.sin(t) + up * Math.cos(t)) * size }); };
  const headingOf = (b: Block): [number, number] => { const h = v(b, "heading"); return [Math.cos(h), -Math.sin(h)]; };
  const aims = (b: Block) => { const [n, w] = headingOf(b), t = v(b, "tilt"); return `${ahead([n, w]) < 0.9998 && Math.cos(t) > 0.01 ? `, toward ${degrees(n, w)}°` : ""}${Math.abs(t) > 1e-3 ? `, ${format(Math.abs(t), "angle")} ${t > 0 ? "up" : "down"}` : ""}`; };
  const label = (b: Block) => (b.type === "tree" ? TREE.off + 28 : 52) + Math.max(7.4 * brief(name(b)).length, 52, 5.9 * sizeOf(b).length - 16); // supports have their names beside them
  /** What holds each point of a wire. The end of a loop is its start, and an end that isn't tied to anything has no mount. */
  const stopsOf = (b: Block): (Mount | undefined)[] => [b.from, ...(b.via ?? []), ...(isLoop(b) ? [] : [b.to])];
  /**
   * How far to the right a wire goes that is only tied at one end, or to the left if it is negative. Of several on one support, those that run more
   * toward the viewer or away are shorter, as they would look from the side, and no two are the same.
   */
  const free = new Map<string, number>();
  for (const s of stations) {
    const all = inner.filter((b) => b.type === "wire" && !b.to && !b.via?.length && !inAir(b) && root(b) === s).map((b) => { const [a, z] = [c.rails[b.id].points[0], c.rails[b.id].points.at(-1)!], to = [z[0] - a[0], z[1] - a[1]]; return { b, h: a[2], by: Math.abs(ahead(to)), side: sideways([a, z], [0, null], 0, faces)[1] < 0 ? -1 : 1 }; });
    const most = Math.max(0, ...all.map((q) => q.by)), done: { h: number; side: number; px: number }[] = [];
    for (const q of all.sort((u, w) => w.by - u.by)) {
      const near = done.filter((z) => z.side === q.side && Math.abs(z.h - q.h) < 0.3), px = Math.max(100, Math.min(290 * (most > 1e-6 ? Math.max(0.45, q.by / most) : 1), ...near.map((z) => z.px - 46)));
      done.push({ h: q.h, side: q.side, px }); free.set(q.b.id, px * q.side);
    }
  }
  /** A counterpoise is drawn on the left, unless it runs to the right. */
  const lies = (b: Block): 1 | -1 => { const [a, z] = [c.rails[b.id].points[0], c.rails[b.id].points.at(-1)!]; return ahead(z) - ahead(a) > 0.1 * dist(a, z) ? 1 : -1; };
  /** The counterpoises that would be drawn at the same place, such as after one was duplicated. They are drawn side by side. */
  const twins = (b: Block) => inner.filter((q) => q.type === "counterpoise" && q.mount?.on === b.mount?.on && lies(q) === lies(b) && dist(c.rails[q.id].points[0], c.rails[b.id].points[0]) < 0.03 * (c.rails[b.mount?.on ?? ""]?.length || 1));
  /** The side on which a support has its name, and a tree its trunk or a building its roof. Those face away from what hangs there. */
  const sides = stations.map((b, i): 1 | -1 => {
    const usual = i ? 1 : -1;
    if (b.type !== "tree" && b.type !== "building") return usual;
    let pull = 0;
    for (const w of inner) if (w.type === "wire") {
      const stops = tiesOf(w).map((t) => { const q = byId.get(t.mount.on); return q && place.get(root(q).id); });
      stops.forEach((s, k) => { if (s === i) for (const z of [stops[k - 1], stops[k + 1]]) pull += Math.sign((z ?? i) - i); });
      if (root(w).id === b.id) pull += Math.sign(free.get(w.id) ?? 0);
    }
    if (inner.some((q) => root(q) === b && q.type === "element" && isUpright(q) && isDriven(q, p))) pull--; // its feedpoint is on the left
    return pull ? (pull > 0 ? -1 : 1) : usual;
  });
  const lefts = stations.map((b, i): number => (sides[i] < 0 ? Math.max(i ? 34 : 100, label(b)) : i ? 34 : 100)), rights = stations.map((b, i): number => (sides[i] > 0 ? Math.max(i === stations.length - 1 ? 100 : 60, label(b)) : 60));
  for (const b of inner) {
    const r = place.get(root(b).id);
    if (r === undefined) continue;
    // What is on the arm of a dipole is as far from the support as that place on the arm.
    const arm = parent(b), aside = arm?.type === "element" && !isUpright(arm) && parent(arm)?.type !== "boom" ? (2 * clamp((c.along[b.id] ?? reach(c.rails[arm.id].points, c.places[b.id])) / (c.rails[arm.id].length || 1), 0, 1) - 1) * 170 * Math.cos(v(arm, "droop")) : 0;
    const more = (l: number, z: number) => { lefts[r] = Math.max(lefts[r], l - aside); rights[r] = Math.max(rights[r], z + aside); };
    if (across(b) && parent(b)?.type !== "boom") more(190, 190);
    if (b.type === "boom") { const k = fronts[b.id] > 0 ? hold(b) : 1 - hold(b), beside = stacked(b) ? 34 + Math.max(7.4 * Math.max(brief(name(b)).length, 7), 5.9 * boomSays(b).length) : 0; more(boomPx * k + Math.max(60, beside), boomPx * (1 - k) + Math.max(74 + DEPTH.x, beside));
      for (const q of inner) if (q.type === "element" && q.mount?.on === b.id) { const s = share(q, b), at = boomPx * ((fronts[b.id] > 0 ? s : 1 - s) - k); more(60 - at, at + (loaded(q) ? 160 + DEPTH.x : stacked(b) && isUpright(q) ? 150 : 74 + DEPTH.x)); }
      // The names of a feedpoint are to the right of it.
      for (const q of inner) if (q.mount?.on === b.id && (isDriven(q, p) || p.blocks.some((x) => x.type === "gamma" && x.mount?.on === q.id))) { const s = clamp((c.along[q.id] ?? 0) / (c.rails[b.id].length || 1), 0, 1); more(0, boomPx * ((fronts[b.id] > 0 ? s : 1 - s) - k) + 146 + LANE.step * (floors.get(root(b).id)! - 1)); }
    }
    if (b.type === "radials") more(84, 215);
    if (b.type === "dish") { const s = dishShape(b), xs = [...s.curve, s.focus].map((q) => q.x), fed = inner.some((q) => q.mount?.on === b.id) ? HORN + 130 : 20; more(Math.max(90, 30 - Math.min(...xs), s.focus.x < 0 ? fed - s.focus.x : 0), Math.max(90, 30 + Math.max(...xs), s.focus.x < 0 ? 0 : fed + s.focus.x)); }
    if (b.type === "horn" && parent(b)?.type !== "dish") { const px = HORN + 40 + Math.max(90, 7.4 * brief(name(b)).length, 5.9 * hornSays(b).length); more(turned(b)(1, 0).x < 0 ? px : 60, px); }
    if (b.type === "counterpoise") { const px = 184 + BESIDE.x * (twins(b).length - 1); more(lies(b) < 0 ? px : 0, lies(b) > 0 ? px : 0); }
    if (b.type === "element" && isUpright(b)) more(0, loaded(b) ? 172 : 150);
    if (b.type === "element" && parent(b)?.type !== "boom" && isDriven(b, p)) more(76 + LANE.step * inner.filter((q) => q !== b && isDriven(q, p) && root(q) === root(b) && isUpright(q) === isUpright(b)).length, 0);
    if (b.type === "wire" && inAir(b)) more(190, 190);
    else if (free.has(b.id)) more(Math.max(0, 40 - free.get(b.id)!), Math.max(0, 40 + free.get(b.id)!));
  }
  for (const b of inner) if (b.type === "wire" && !inAir(b) && !free.has(b.id)) { // room for points in the air beside the supports
    const at = stopsOf(b).map((m) => { const q = m && byId.get(m.on); return (q && place.get(root(q).id)) ?? null; }), held = at.filter((i) => i !== null);
    if (held.length === at.length || !held.length) continue;
    const each = sideways(c.rails[b.id].points.slice(0, at.length), at.map((i) => (i === null ? null : i * 430)), 0, faces), low = Math.min(...held), high = Math.max(...held);
    if (Math.min(...each) < low * 430 - 8) lefts[low] = Math.max(lefts[low], 240);
    if (Math.max(...each) > high * 430 + 8) rights[high] = Math.max(rights[high], 240);
  }
  const linked = (i: number, j: number) => inner.some((w) => {
    if (w.type !== "wire") return false;
    const stops = tiesOf(w).map((t) => { const q = byId.get(t.mount.on); return q && place.get(root(q).id); });
    return stops.some((a, k) => k > 0 && ((stops[k - 1] === i && a === j) || (stops[k - 1] === j && a === i)));
  });
  const many = stations.length > 2 ? 210 : 430, xs: number[] = [];
  stations.forEach((_, i) => { xs.push(i ? xs[i - 1] + Math.max(rights[i - 1] + lefts[i], linked(i - 1, i) ? many : 0) : 26 + lefts[0]); });
  const structure = stations.length ? xs[xs.length - 1] + rights[rights.length - 1] : 0;
  const width = Math.max(structure, plans.feedline.wide + 48, plans.shack.wide + 48, room.w);
  const slack = (width - structure) / 2, moved = clamp(shift, -slack, slack);
  xs.forEach((x, i) => { xs[i] = x + slack + moved; });
  let lean = 0;

  /** Elements across the same spot of a mast, longest first: a fan dipole. Drawn a little apart, or only one could be seen. */
  const isAcross = (b: Block) => b.type === "element" && !isUpright(b) && parent(b)?.type !== "boom";
  const fanned = (b: Block) => inner.filter((q) => isAcross(q) && q.mount?.on === b.mount?.on && Math.abs((c.along[q.id] ?? 0) - (c.along[b.id] ?? 0)) < 0.3)
    .sort((q, z) => c.rails[z.id].length - c.rails[q.id].length);
  const tops = inner.filter((b) => !["radials", "counterpoise"].includes(b.type)).flatMap((b) => c.rails[b.id].points.map((q) => q[2]));
  const highest = Math.max(1e-6, ...tops), pad = booms.length ? 176 : inner.some((b) => b.type === "dish") ? DISH / 2 + 66 : (inner.some((b) => b.type === "building") ? ROOF + 58 : 74) + FAN.name * (Math.max(1, ...inner.filter(isAcross).map((b) => fanned(b).length)) - 1), least = booms.length ? 320 : 270, top = Math.max(0, ...floors.values()) > 1 ? HALF + 76 : pad;
  const isLoose = (b: Block) => (b.type === "choke" ? byId.get(b.mount?.on ?? "")?.type !== "feedline" : areas.get(b.id) === "antenna" && !placed(b) && !(SPECS[b.type].family === "feed" && c.places[b.id]));
  const loose = p.blocks.filter(isLoose), perRow = Math.max(1, Math.floor((width - 40) / 184)), wired = loose.some((b) => b.type === "stub" || terminalsOf(b, p).some((t) => isWired(p, t.ref))), looseRow = wired ? 78 : 64, trayHeight = loose.length ? 30 + Math.ceil(loose.length / perRow) * looseRow : 0;
  const rings = inner.filter((b) => b.type === "radials" && propText(b, "placement") !== "raised"), under = 48 + 32 * Math.max(0, ...rings.map((b) => rings.filter((q) => q.mount?.on === b.mount?.on && root(q).id === root(b).id).length - 1)); // one below the other, their names need room
  const feedArea = plans.feedline.height ? AIR.above + plans.feedline.height + AIR.below : 60, shackArea = plans.shack.height ? AIR.above + plans.shack.height + 18 : 60;
  const space = clamp(room.h * (width / room.w) - feedArea - shackArea - under - trayHeight, least, 760);

  // ---------- heights ----------
  // Whatever sits on the same support needs room for its name above it, and for its feedpoint below it.
  interface Level { id: string; on?: string; h: number; up: number; down: number }
  const levels = new Map<string, Level[]>(), rules: Apart[] = [], raise = (b: Block, h: number, up: number, down: number) => { const at = root(b).id; levels.set(at, [...(levels.get(at) ?? []), { id: b.id, on: mountId(b), h, up, down }]); };
  const hasStub = (b: Block) => p.blocks.some((q) => q.type === "stub" && areas.get(q.id) === "antenna" && plugOf(q, p, "across")!.some((r) => partner(r)?.startsWith(`${b.id}.`)));
  for (const b of inner) {
    const z = c.places[b.id]?.[2] ?? 0, held = parent(b);
    if (b.type === "boom") {
      const on = inner.filter((q) => q.type === "element" && q.mount?.on === b.id), half = !on.length ? 0 : on.some(isUpright) ? HALF : -deep.y;
      raise(b, z, half + (on.length ? 34 : 24), Math.max(half + 6, on.some((q) => isDriven(q, p)) ? 56 : 24) + (on.some(hasStub) ? 68 : 0));
      if (z > 0) rules.push({ low: 0, high: z, px: 110 });
    } else if (b.type === "element" && held?.type !== "boom") {
      if (!isUpright(b)) {
        const all = fanned(b), k = Math.max(0, all.indexOf(b)), below = FAN.step * k + (isDriven(b, p) ? 48 : 16) + (hasStub(b) ? 74 : 0);
        if (held) raise(b, z, 44 + FAN.name * Math.max(0, all.length - 1 - k), below);
        if (k > 0 && z > 0) rules.push({ low: 0, high: z, px: below + 8 }); // all of a fan dipole is above the soil
        continue;
      }
      const [low, high] = [c.rails[b.id].points[0][2], c.rails[b.id].points.at(-1)![2]], fed = isDriven(b, p);
      if (high > low) rules.push({ low: Math.max(0, low), high, px: fed ? 76 : 34 });
      if (held && low > 0) rules.push({ low: 0, high: low, px: 44 });
      raise(b, low + (high - low) * (fed ? (c.values[`${b.id}.feed`] ?? c.rails[b.id].length / 2) / (c.rails[b.id].length || 1) : 0.5), fed ? 50 : 42, fed ? 50 : 42);
    } else if (b.type === "radials" && held) raise(b, z, 10, 40);
    else if (b.type === "dish") {
      const s = dishShape(b), ys = s.curve.map((q) => q.y), below = Math.max(...ys, s.focus.y + (inner.some((q) => q.mount?.on === b.id) ? 62 : 0)) + 10;
      raise(b, z, 44 - Math.min(...ys), below);
      if (z > 0) rules.push({ low: 0, high: z, px: below });
    } else if (b.type === "horn" && held?.type !== "dish") { raise(b, z, 44, 52); if (z > 0) rules.push({ low: 0, high: z, px: 60 }); }
    else if (b.type === "wire") {
      // A wire that climbs for its length also does so in the drawing, even if all of it is small and high up.
      c.rails[b.id].points.forEach((q, i, all) => { const r = all[i + 1], rise = r && Math.abs(q[2] - r[2]) / (dist(q, r) || 1), [low, high] = r ? [Math.max(0, Math.min(q[2], r[2])), Math.max(q[2], r[2])] : [0, 0]; if (high > low && rise > 0.04) rules.push({ low, high, px: Math.min(76, 120 * rise) }); });
      for (const t of c.ties) if (t.block === b.id && byId.has(t.on)) { const at = root(byId.get(t.on)!).id; levels.set(at, [...(levels.get(at) ?? []), { id: b.id, on: t.on, h: t.at[2], up: 38, down: 36 }]); }
    }
  }
  const fan = (a: string, b: string) => { const [q, r] = [byId.get(a)!, byId.get(b)!]; return isAcross(q) && isAcross(r) && fanned(q).includes(r); };
  for (const all of levels.values()) {
    all.sort((a, b) => a.h - b.h);
    all.forEach((a, i) => { for (const b of all.slice(i + 1, i + 6)) if (b.h - a.h > 1e-3 && a.h >= 0 && a.id !== b.id && a.on !== b.id && b.on !== a.id && !fan(a.id, b.id)) rules.push({ low: a.h, high: b.h, px: a.up + b.down }); });
    if (all.length > 1 && all[0].h > 0) rules.push({ low: 0, high: all[0].h, px: Math.min(60, all[0].down + 8) });
  }
  const { heights, tall: needs } = o.heights ? { heights: o.heights, tall: o.heights.at(-1)![1] } : spread(highest, space - top, rules), ground = Math.max(space, needs + top);
  const y = (h: number) => ground - lookUp(heights, Math.max(0, h));
  /** The same for distances along something upright. */
  const stepsOf = (from: Vec3, to: Vec3, n: number): Heights => { const h = (d: number) => from[2] + ((to[2] - from[2]) * d) / (n || 1), low = Math.min(from[2], to[2]), high = Math.max(from[2], to[2]);
    return [0, ...heights.map(([q]) => q).filter((q) => q > low + 1e-6 && q < high - 1e-6).map((q) => ((q - from[2]) * n) / (to[2] - from[2])).sort((a, b) => a - b), n].map((d) => [d, y(h(d))]); };

  // ---------- supports, then what sits on them ----------
  const shown = new Set<string>();
  /** The point of a bar that belongs to a place on what it stands for. */
  const spot = (on: string, d: number): Pt | null => { const h = bar.get(on); return h ? pointOf(h, d) : null; };
  /** Moves a name up until it is clear of the ones that are already there. */
  const named: Pt[] = [], clear = (q: Pt): Pt => { for (let i = 0; i < 6 && q.y > 50; i++) { const near = named.filter((z) => Math.abs(z.x - q.x) < 104 && Math.abs(z.y - q.y) < 29); if (!near.length) break; q = { x: q.x, y: Math.min(...near.map((z) => z.y)) - 30 }; } named.push(q); return q; };
  const drawn = (b: Block): boolean => {
    if (shown.has(b.id) || !placed(b)) return bar.has(b.id);
    shown.add(b.id);
    const up = parent(b);
    if (up) drawn(up);
    const host = up && bar.get(up.id), d = c.along[b.id] ?? (up && c.rails[up.id] ? reach(c.rails[up.id].points, c.places[b.id]) : 0);
    const at = host ? pointOf(host, d) : { x: xs[place.get(root(b).id) ?? 0] ?? 60, y: y(c.places[b.id]?.[2] ?? 0) };
    const rail = c.rails[b.id], base = rail.points[0], last = rail.points[rail.points.length - 1];
    const slide = host && b.type !== "wire" ? { on: up!.id, at } : {};
    switch (b.type) {
      case "mast": case "tree": case "building": case "anchor": {
        const i = place.get(b.id) ?? 0, x = xs[i], foot = y(base[2]), top = y(last[2]), side = sides[i] ?? -1, trunk = x + TREE.off * side, clear = b.type === "tree" ? TREE.off + 14 : inner.some((q) => q.type === "radials" && q.mount?.on === b.id) ? 58 : 36;
        put({ block: b.id, kind: b.metal === true ? "metal" : "support", pts: [{ x, y: foot }, { x, y: top }],
          ...(b.type === "tree" ? { drawn: [{ x: trunk, y: foot }, { x: trunk, y: top - TREE.over }], limbs: branches(p, c, b.id, last[2]).map((h): [Pt, Pt] => [{ x: trunk, y: Math.min(foot, y(h) + TREE.rise) }, { x, y: y(h) }]) }
            : b.type === "building" ? { drawn: [{ x, y: foot }, { x, y: top }, { x: x + ROOF * side, y: top - ROOF }] } : {}),
          steps: stepsOf(base, last, rail.length), length: rail.length, width: b.type === "mast" || b.type === "tree" ? 11 : 7, title: name(b), sub: sizeOf(b), label: { x: x + clear * side, y: ground - 26 }, anchor: side > 0 ? "start" : "end" });
        break;
      }
      case "boom": {
        // Its name goes below it, into the first gap that is wide enough, or below the near ends of the elements, where only the mast and feedlines are in the way.
        // If there is no room there either, it goes farther down, at the end where no feedline comes down.
        // Its elements need room above the soil, but while something is dragged, it stays under the pointer.
        const way = fronts[b.id], share = (d: number) => (way > 0 ? d : 1 - d);
        const fedRight = inner.some((q) => q.mount?.on === b.id && isDriven(q, p) && boomPx * (1 - share((c.along[q.id] ?? 0) / (rail.length || 1))) < 130);
        const by = o.heights ? at.y : Math.min(at.y, ground - 110), x0 = at.x - boomPx * share(hold(b)), x1 = x0 + boomPx, n = rail.length, step = [1, 2.5, 5, 10, 20, 50, 100].map((s) => s * 10 ** (Math.floor(Math.log10(n)) - 1)).find((s) => n / s <= 14) ?? n;
        const sub = boomSays(b), need = Math.max(7.4 * brief(name(b)).length, 6.2 * sub.length) + 16;
        const trunk = up?.type === "tree" ? bar.get(up.id)!.drawn![0].x : at.x;
        const busy = [[x0, x0], [Math.min(at.x, trunk) - 14, Math.max(at.x, trunk) + 14], ...inner.filter((q) => q.mount?.on === b.id).map((q) => {
          const x = x0 + boomPx * share((c.along[q.id] ?? 0) / (n || 1)), more = isUpright(q) || hasStub(q) || p.blocks.some((z) => z.mount?.on === q.id && z.type !== "gamma") ? 110 : 0;
          const bent = Math.min((v(q, "bendLength") * boomPx) / n, 150), [back, ahead] = ["back", "forward"].map((k) => (propText(q, "bend") === k ? bent : 0));
          return [x - DEPTH.x - 12 - Math.max(more, back), x + Math.max(isDriven(q, p) ? 130 : 14 + more, ahead)];
        }), [x1, x1]];
        const lower = [[x0 - deep.x, x0 - deep.x], busy[1], ...inner.filter((q) => q.mount?.on === b.id).flatMap((q) => {
          const x = x0 + boomPx * share((c.along[q.id] ?? 0) / (n || 1)), more = isUpright(q) || inner.some((z) => z.mount?.on === q.id);
          return more || propText(q, "bend") === "down" ? [[x - deep.x - 122, x + 130]] : isDriven(q, p) ? [[x - 46, x + (hasStub(q) ? 175 : PAIR.gap + 22)]] : []; // a hairpin or a stub hangs on the right
        }), [x1, x1]];
        const gap = (all: number[][]) => { let end = all[0][0]; for (const [from, to] of [...all].sort((q, r) => q[0] - r[0])) { if (from - end >= need) return (end + from) / 2; end = Math.max(end, to); } return null; };
        const high = gap(busy), spot = high ?? gap(lower), below = high === null ? 22 - deep.y : 24, foot = Math.min(at.x, trunk) - 14 - need, past = Math.max(at.x, trunk) + 14 + need;
        put({
          block: b.id, kind: b.metal === true ? "metal" : "support", pts: way > 0 ? [{ x: x0, y: by }, { x: x1, y: by }] : [{ x: x1, y: by }, { x: x0, y: by }], length: n, width: 11, title: name(b),
          sub, ...(stacked(b) ? { label: { x: fedRight ? x0 - 18 : x1 + 18, y: by + (fedRight ? -18 : 14) }, anchor: fedRight ? "end" as const : "start" as const } // beside its end, where no element is in the way
            : spot !== null ? { label: { x: spot, y: by + below }, anchor: "middle" as const } : { label: { x: fedRight ? Math.min(x0, foot) : Math.max(x1, past), y: by + 92 }, anchor: fedRight ? "start" as const : "end" as const }), ...slide,
          ticks: Array.from({ length: Math.floor(n / step + 1e-6) + 1 }, (_, i) => ({ x: (way > 0 ? x0 : x1) + (way * boomPx * i * step) / n, y: by })),
        });
        break;
      }
      case "element": {
        const n = rail.length, tail = propText(b, "bend") === "none" ? 0 : v(b, "bendLength"), two = isFolded(b, p), hollow = two ? { hollow: true } : {}, thick = two ? 16 : 12, also = two ? ", folded" : "";
        if (up?.type === "boom" && host) {
          const mates = inner.filter((q) => q.type === "element" && q.mount?.on === up.id).sort((q, r) => (c.along[q.id] ?? 0) - (c.along[r.id] ?? 0));
          const pxPerM = boomPx / host.length, way = { forward: 1, back: -1 }[propText(b, "bend")] ?? 0, span = (q: Block) => c.rails[q.id].length - (["forward", "back"].includes(propText(q, "bend")) ? 2 * v(q, "bendLength") : 0);
          const size = span(b) / Math.max(...mates.map(span)), ahead = fronts[up.id], out = Math.min(tail * pxPerM, 150) * way * ahead;
          const x = host.pts[0].x + ahead * share(b, up) * boomPx, y0 = host.pts[0].y;
          // Seen with the front to the right, the end on the right-hand side of the boom is the near one.
          const level = !isUpright(b), [fx, fy] = c.rails[up.id].points.slice(-1)[0].map((q, j) => (q - c.rails[up.id].points[0][j]) * ahead), [ex, ey] = [last[0] - base[0], last[1] - base[1]];
          const starts = fx * ey - fy * ex > 0, far = level ? { x: deep.x * size, y: deep.y * size } : { x: 0, y: -HALF * size }, s = level && !starts ? -1 : 1; // whether the element starts at its near end
          const tips = [{ x: x - far.x * s, y: y0 - far.y * s }, { x: x + far.x * s, y: y0 + far.y * s }], tail1 = (q: Pt) => (way ? [{ x: q.x + out, y: q.y }] : []);
          const beside = !level && stacked(up) && mates.length === 1; // bays above each other have their names beside them
          put({ block: b.id, kind: "metal", ...hollow, pts: [...tail1(tips[0]), ...tips, ...tail1(tips[1])], length: n, width: thick, ...(level ? { near: starts ? "start" as const : "end" as const } : {}), title: name(b), sub: `${o.show(n)}, at ${o.show(d)}${also}`, ...(beside ? { label: { x: x + 16, y: y0 - HALF * size + 14 }, anchor: "start" as const } : { label: clear({ x: x + far.x, y: Math.min(y0 + far.y - 27, y0 - 36) }), anchor: "middle" as const }), on: up.id, at: { x, y: y0 } });
        } else if (isUpright(b)) {
          const rod = p.blocks.some((q) => q.type === "gamma" && q.mount?.on === b.id); // it has its name on the right
          put({ block: b.id, kind: "metal", ...hollow, pts: [{ x: at.x, y: y(base[2]) - 8 }, { x: at.x, y: y(last[2]) }], steps: stepsOf(base, last, n), length: n, width: thick, title: name(b), sub: `${up ? o.show(n) : sizeOf(b)}${also}`, label: { x: at.x + (rod ? -16 : 16), y: (y(base[2]) + y(last[2])) / 2 }, anchor: rod ? "end" : "start", ...slide });
        } else {
          const all = fanned(b), k = Math.max(0, all.indexOf(b)), mid = { x: at.x, y: at.y + FAN.step * k }, hang = { down: 26, up: -26 }[propText(b, "bend")] ?? 0;
          const drop = v(b, "droop"), half = Math.max(50, (170 * n) / c.rails[all[0]?.id ?? b.id].length), dx = half * Math.cos(drop), dy = Math.min(half * Math.sin(drop), Math.max(0, ground - mid.y - 12));
          put({ block: b.id, kind: "metal", ...hollow, pts: [...(hang ? [{ x: mid.x - dx, y: mid.y + dy + hang }] : []), { x: mid.x - dx, y: mid.y + dy }, mid, { x: mid.x + dx, y: mid.y + dy }, ...(hang ? [{ x: mid.x + dx, y: mid.y + dy + hang }] : [])], length: n, width: two ? 16 : 8, title: name(b), sub: `${o.show(n)}${upAt(b)}${also}${elsewhereTo(b)}`, label: { x: at.x, y: at.y - 30 - FAN.name * (all.length - 1 - k) }, anchor: "middle", ...slide, ...(host ? { at: mid } : {}) });
        }
        break;
      }
      case "wire": {
        const mounts = stopsOf(b), held = mounts.map((m, i): Pt | null => {
          const q = m && byId.get(m.on), key = i === 0 ? "from" : m === b.to ? "to" : `via${i - 1}`;
          if (!q || !c.rails[q.id]) return null;
          drawn(q);
          return i ? spot(q.id, c.ties.find((t) => t.block === b.id && t.key === key)?.d ?? reach(c.rails[q.id].points, rail.points[i] ?? last)) : host ? at : null;
        });
        const x = free.has(b.id) ? [at.x, at.x + free.get(b.id)!] : sideways(mounts.map((_, i) => rail.points[i] ?? last), held.map((q) => q?.x ?? null), at.x, faces);
        const stops = held.map((q, i) => ({ at: q ?? { x: x[i], y: y((rail.points[i] ?? last)[2]) }, tied: !!q }));
        /** The end of a branch and the edge of a roof touch the wire that they hold. If they hold two, those need room for their terminals. */
        const short = (i: number) => {
          const on = byId.get(tiesOf(b)[i]?.mount.on ?? ""), tie = c.ties.find((t) => t.block === b.id && t.on === on?.id), shared = c.ties.some((t) => t.block !== b.id && t.on === on?.id && Math.abs(t.at[2] - (tie?.at[2] ?? 0)) < 0.3);
          return shared ? 14 : on?.type === "tree" ? 5 : on?.type === "building" ? 8 : 14;
        };
        const loop = isLoop(b), pts = stops.map((s, i): Pt => {
          if (loop) return s.at;
          const next = stops[i ? i - 1 : 1]?.at ?? s.at, joined = isBonded(b, p, i ? "far" : "near"), off = (i === 0 || i === stops.length - 1) && s.tied && !joined ? short(i) * Math.sign(next.x - s.at.x) : 0; // the ends stop just short of what holds them
          return { x: s.at.x + off, y: s.at.y };
        });
        if (loop) { // both ends are at the same point, and each is drawn on the side that its wire goes to
          const s0 = pts[0], [one, other] = [pts[1] ?? s0, pts[pts.length - 1]], side = (PAIR.gap / 2) * (one.x > other.x ? 1 : -1);
          pts[0] = { x: s0.x + side, y: s0.y }; pts.push({ x: s0.x - side, y: s0.y });
        }
        const a = pts[0], z = pts[1] ?? a, mid = along([a, z], 0.5), dir = Math.sign(z.x - a.x) || 1;
        const tilt = Math.sign((z.y - a.y) * dir) || 1, flat = Math.abs((z.y - a.y) / (z.x - a.x || 1)) < 0.12; // the label goes on the open side of a slope
        const level = loop && Math.max(...pts.map((q) => q.y)) - Math.min(...pts.map((q) => q.y)) < 40; // seen from the side, a level loop is a line
        const label = level ? { x: (Math.min(...pts.map((q) => q.x)) + at.x) / 2, y: Math.max(33, Math.min(...pts.map((q) => q.y)) - 28) } : loop ? { x: (Math.min(...pts.map((q) => q.x)) + Math.max(...pts.map((q) => q.x))) / 2 + 30, y: (Math.min(...pts.map((q) => q.y)) + Math.max(...pts.map((q) => q.y))) / 2 } : flat ? { x: mid.x, y: mid.y - 32 } : { x: mid.x + 14 * tilt, y: mid.y - 22 };
        const long = o.show(rail.length), apart = b.to && !loop && !b.via ? o.show(v(b, "spacing")) : ""; // between the ends as seen from above, for a wire that isn't level
        put({ block: b.id, kind: "metal", pts, length: rail.length, width: 7, title: name(b), sub: apart && apart !== long ? `${long}, ${apart} apart` : long, label, anchor: level ? "middle" : loop ? "start" : flat ? "middle" : tilt > 0 ? "start" : "end" });
        break;
      }
      case "dish": {
        const { curve, focus, arms } = dishShape(b), to = (q: Pt): Pt => ({ x: at.x + q.x, y: at.y + q.y }), high = Math.min(...curve.map((q) => q.y));
        put({ block: b.id, kind: "metal", pts: [at, to(focus)], drawn: curve.map(to), limbs: arms.map(([q, z]) => [to(q), to(z)]), length: rail.length, width: 6, title: name(b), sub: `${o.show(v(b, "diameter"))}${upAt(b)}${aims(b)}`, label: { x: at.x, y: at.y + high - 30 }, anchor: "middle", ...slide });
        break;
      }
      case "horn": {
        // In front of a dish, it looks at the middle of it, and its opening is at the focus.
        const dish = up?.type === "dish" && host ? host.pts : null, [from, to] = dish ?? [], far = dish ? Math.hypot(to!.x - from!.x, to!.y - from!.y) || 1 : 1, side = turned(b, 1)(1, 0);
        const u = dish ? { x: (from!.x - to!.x) / far, y: (from!.y - to!.y) / far } : side, mouth = dish ? to! : { x: at.x + u.x * (HORN + 10), y: at.y + u.y * (HORN + 10) }, back = { x: mouth.x - u.x * HORN, y: mouth.y - u.y * HORN };
        const wide = kindOf(b) === "known" || v(b, "flare") > 0 ? 13 : 7, spot = (a: number, s: number): Pt => ({ x: back.x + u.x * a - u.y * s, y: back.y + u.y * a + u.x * s });
        const right = dish ? u.x <= 0 : u.x >= 0, edge = right ? Math.max(back.x, mouth.x) : Math.min(back.x, mouth.x);
        put({ block: b.id, kind: "metal", pts: [back, mouth], drawn: [spot(HORN, -wide), spot(HORN * 0.4, -7), spot(0, -7), spot(0, 7), spot(HORN * 0.4, 7), spot(HORN, wide)], length: rail.length, width: 4, title: name(b), sub: hornSays(b), label: { x: edge + (right ? 16 : -16), y: (back.y + mouth.y) / 2 - 6 }, anchor: right ? "start" : "end", ...(dish ? {} : slide) });
        break;
      }
      case "counterpoise": {
        const s = lies(b), all = twins(b), k = Math.max(0, all.indexOf(b)), first = PAIR.gap + BESIDE.x * k;
        put({ block: b.id, kind: "metal", pts: [{ x: at.x + first * s, y: at.y }, { x: at.x + (first + 60) * s, y: at.y + 34 }], length: rail.length, width: 5, title: name(b), sub: o.show(v(b, "length")), label: { x: at.x + (PAIR.gap + 42 + BESIDE.x * (all.length - 1)) * s, y: at.y + 58 + BESIDE.y * k }, anchor: s < 0 ? "end" : "start" });
        break;
      }
      case "radials": {
        const how = propText(b, "placement"), n = Math.min(24, v(b, "count")), top = host ? at.y + (isUpright(up!) && d < c.rails[up!.id].length / 2 ? 8 : 0) : y(base[2]), twin = fans.filter((f) => f.at.x === at.x && Math.abs(f.at.y - top) < 30).length;
        const beside = top + (how === "raised" ? -2 : 16) + 32 * twin, level = beside > ground - 20 && beside < ground + 13 ? (beside < ground + 4 ? ground - 21 : ground + 14) : beside; // the soil line doesn't run through the name
        fans.push({
          block: b.id, at: { x: at.x, y: top }, title: name(b), sub: `${v(b, "count")} × ${o.show(v(b, "length"))}, ${{ buried: "buried", surface: "on ground", raised: "raised" }[how] ?? ""}`, label: { x: at.x + 84, y: level }, anchor: "start",
          spread: Array.from({ length: n }, (_, i) => { const t = Math.PI * (n > 1 ? i / (n - 1) : 0); return { x: at.x + 74 * Math.cos(t), y: top + ({ raised: 12, surface: 5 }[how] ?? 22) * Math.sin(t) + (how === "raised" ? 4 : 1) }; }),
        });
        break;
      }
    }
    return true;
  };
  for (const b of inner) drawn(b);

  // ---------- terminals ----------
  const pin = (ref: string, at: End, tag?: Pin["tag"]) => {
    const b = blockAt(ref)!, t = terminalsOf(b, p).find((x) => x.ref === ref);
    if (!t || pins.some((q) => q.ref === ref)) return;
    const wired = isWired(p, ref) || isBonded(b, p, t.spec.id), required = t.spec.required;
    if (tag && tag.y - 8 < ground - 1 && tag.y + 2 > ground + 1) tag = { ...tag, y: tag.y < ground + 4 ? ground - 5 : ground + 12 }; // the soil line doesn't run through it
    pins.push({ ref, block: b.id, ...at, wired, required, open: required && !wired, kind: SPECS[b.type].family === "conductor" ? "metal" : "elec", label: `${name(b)}: ${t.spec.label.toLowerCase()}`, ...(tag ? { tag } : {}) });
  };
  /**
   * Both sides of a plug, with their names. The side that is wired to something on the right goes on the right, so that lines don't cross,
   * except between two connectors where the pin really goes to the shield. If they lead to two places that are farther apart, such as a wire
   * and its radials, they move apart too, so that both lines run straight.
   */
  const plug = (b: Block, id: string, at: End, tags = true, kind: "metal" | "elec" = "elec") => {
    const refs = plugOf(b, p, id);
    if (!refs) return;
    const flat = at.dy !== 0, terms = terminalsOf(b, p), [u, w] = refs.map(partner), mate = u && w ? mateOf(u) : null, over = !!mate && mate.other === w && !mate.first;
    const where = (over ? [w, u] : [u, w]).map((r) => pins.find((q) => q.ref === r)), flip = flat && !!where[0] && !!where[1] && (where[0].x > where[1].x + 4 || (where[0].dx < 0 && where[0].dx === where[1].dx && where[0].y > where[1].y)); // of two that leave to the left, the upper one goes around the lower one
    const gap = flat && where[0] && where[1] ? clamp(Math.abs(where[0].x - where[1].x), PAIR.gap, PAIR.widest) : PAIR.gap;
    (flip ? [refs[1], refs[0]] : refs).forEach((ref, i) => {
      const s = i ? 1 : -1, x = at.x + (flat ? (s * gap) / 2 : 0), py = at.y + (flat ? 0 : (s * gap) / 2), text = terms.find((t) => t.ref === ref)!.spec.short;
      const tag: Pin["tag"] = flat ? { text, x: x + 13 * s, y: py + (at.dy < 0 ? -6 : 14), anchor: s < 0 ? "end" : "start" } : { text, x: x + 8 * at.dx, y: py + (s < 0 ? -11 : 19), anchor: at.dx < 0 ? "end" : "start" };
      const out = at.via && (at.via.y < at.y ? s > 0 : s < 0) ? 5 : -5; // so that the two don't cross
      pin(ref, { x, y: py, dx: at.dx, dy: at.dy, ...(at.via ? { via: { x: at.via.x + at.dx * out, y: at.via.y } } : {}) }, tags ? tag : undefined);
    });
    addPlug(b, id, refs, at, kind);
  };
  const addPlug = (b: Block, id: string, refs: [string, string], at: Pick<End, "dx" | "dy" | "via">, kind: "metal" | "elec") => {
    const [q, r] = refs.map((x) => pins.find((z) => z.ref === x));
    if (!q || !r) return;
    const left = Math.min(q.x, r.x) - PAIR.r, top = Math.min(q.y, r.y) - PAIR.r, w = Math.abs(q.x - r.x) + 2 * PAIR.r, h = Math.abs(q.y - r.y) + 2 * PAIR.r;
    q.hit = r.hit = Math.min(PAIR.r, Math.hypot(q.x - r.x, q.y - r.y) / 2 - 6); // leaves at least 12 in the middle, for both at once
    plugs.push({ ref: `${b.id}.${id}`, block: b.id, x: left + w / 2, y: top + h / 2, dx: at.dx, dy: at.dy, ...(at.via ? { via: at.via } : {}), left, top, w, h, kind, label: `${name(b)}: ${terminalsOf(b, p).find((t) => t.ref === refs[0])!.spec.plug!.label.toLowerCase()}` });
  };

  /** The names of two terminals on the same side of them, because something is in the way on the other: on the right, unless `side` is -1. */
  const both = (b: Block, last: boolean, x: number, y: number, side = 1): Pin["tag"] => (last ? { text: terminalsOf(b, p).filter((t) => t.spec.plug).map((t) => t.spec.short).join(", "), x: x + 14 * side, y: y + 5, anchor: side < 0 ? "end" : "start" } : undefined);

  /** Whether a line joins two terminals, or both lead to the same one. */
  const sameNet = (a: string, z: string) => { const near = (r: string) => [r, ...p.wires.flatMap(([m, n]) => (m === r ? [n] : n === r ? [m] : []))], to = near(z); return near(a).some((r) => to.includes(r)); };
  // Conductors first, because boxes line up with them.
  for (const b of inner) {
    const host = bar.get(b.id), fan = fans.find((f) => f.block === b.id);
    if (b.type === "horn" && host) { const [q, z] = host.pts, low = Math.max(...host.drawn!.map((s) => s.y)); plug(b, "feedpoint", { x: q.x - Math.sign(z.x - q.x) * 3, y: low + 18, dx: 0, dy: 1 }); continue; }
    for (const t of shownTerminals(b, p)) {
      const id = t.spec.id;
      if (fan) {
        const nth = fans.filter((f) => f.at.x === fan.at.x && Math.abs(f.at.y - fan.at.y) < 30).indexOf(fan), room = Math.floor((fan.at.x - 30) / PAIR.gap); // several on one base
        const wanted = (parent(b) && isUpright(parent(b)!) && parent(b)!.type === "element" ? 1 : -1) * [1, -1, 2, -2][nth % 4], side = room < 2 ? nth + 1 : wanted; // at the left edge, all go to the right
        if (isBonded(b, p, id) && !isWired(p, t.ref)) continue; // it is connected already
        pin(t.ref, { x: fan.at.x + PAIR.gap * side, y: fan.at.y + 5, dx: 0, dy: 1 }, { text: t.spec.short, x: fan.at.x + PAIR.gap * side + 11 * Math.sign(side), y: fan.at.y + (propText(b, "placement") === "buried" ? 26 : 22), anchor: side > 0 ? "start" : "end" });
      }
      if (!host) continue;
      const a = host.pts[0], z = host.pts[host.pts.length - 1], upright = Math.abs(z.x - a.x) < 4 && host.pts.length === 2;
      if (id === "arm1" || id === "arm2") {
        const side = id === "arm1" ? -1 : 1, tag = (x: number, y: number, s = side): Pin["tag"] => ({ text: t.spec.short, x: x + 14 * s, y: y + 5, anchor: s < 0 ? "end" : "start" });
        if (host.on && byId.get(host.on)?.type === "boom") {
          const next = Math.min(...bars.filter((q) => q.on === host.on && q.at!.x > host.at!.x + 1).map((q) => q.at!.x - host.at!.x)), half = (host.near ? clamp(next - 38, 22, PAIR.gap) : PAIR.gap) / 2; // short of the next element
          const x = host.at!.x + (host.near ? 6 + half : 0) + half * side, y = host.at!.y + 21, post = bar.get(byId.get(host.on)!.mount?.on ?? ""), first = host.at!.x + 6;
          const crossed = !stacked(byId.get(host.on)!) && !!post && Math.abs(post.pts[0].x - post.pts[post.pts.length - 1].x) < 4 && post.pts[0].x > first + 2 * half + 4 && post.pts[0].x < first + 2 * half + 82; // the mast is where the names would be, so they go below the near half
          const by = !host.near && !stacked(byId.get(host.on)!) && post && isUpright(byId.get(post.block)!) ? post.pts[0].x - host.at!.x : 0; // beside a mast, both names go to the other side
          pin(t.ref, { x, y, dx: 0, dy: 1 }, !host.near ? (by && Math.abs(by) < PAIR.gap / 2 + 60 ? both(b, by < 0 ? side > 0 : side < 0, x, y, by < 0 ? 1 : -1) : tag(x, y)) : crossed ? both(b, side > 0, first, Math.max(...host.pts.map((q) => q.y)) + 11, -1) : both(b, side > 0, x, y)); // to the right of the near half
        }
        else {
          const f = pointOf(host, c.values[`${b.id}.feed`] ?? host.length / 2);
          const half = PAIR.gap / 2; // beside the conductor, clear of the handle that it is dragged by
          const beside = (ty: number) => (host.at && Math.abs(ty - 4 - host.at.y) < 17 ? host.at.y + 23 : ty); // a name below the connector goes below that handle too
          if (upright) pin(t.ref, { x: f.x - 18, y: f.y - half * side, dx: -1, dy: 0 }, { text: t.spec.short, x: f.x - 9, y: side > 0 ? f.y - half * side - 14 : beside(f.y - half * side + 22), anchor: "end" }); // above and below the connector, clear of the lines
          else {
            // The name is beside the connector, or below an arm that slopes down there. Where the lines of another element pass at that place, it is above the arm.
            const x = f.x + half * side, aside = host.at ? host.at.x - f.x : 0, blocked = !!host.on && byId.get(host.on)?.type === "mast" && Math.abs(aside) > half && Math.abs(aside) < half + 56, right = f.x - half < 52 || (!!host.on && byId.get(host.on)?.type === "tree"), tip = (right || side > 0) === a.x < z.x ? z : a, reach = Math.min(1, (half + (right || blocked ? 84 : 48)) / Math.max(1, Math.abs(tip.x - f.x))), low = bars.some((q) => q !== host && q.on === host.on && !!q.at && !!host.at && q.at.y > host.at.y + 1);
            const near = Math.min(1, (half + 14) / Math.max(1, Math.abs(tip.x - f.x))), ty = low ? ((tip.y - f.y) * reach > 6 ? f.y + (tip.y - f.y) * near - 8 - Math.min(12, host.width) / 2 : f.y + 21) : Math.max(f.y + 21, f.y + (tip.y - f.y) * reach + 13);
            pin(t.ref, { x, y: f.y + 21, dx: 0, dy: 1 }, right ? both(b, side > 0, x, ty) : blocked ? both(b, side * aside < 0, x, ty, side) : tag(x, ty)); // the edge of the drawing, a trunk, or a mast is in the way on one side
          }
        }
      } else {
        const first = ["base", "end1", "near"].includes(id), q = first ? a : z, base = id === "base", aside = plugOf(b, p, "feedpoint") ? 1 : -1; // away from the lines of a feedpoint farther up
        const tag = base ? { text: t.spec.short, x: q.x + 12 * aside, y: q.y - 6, anchor: aside < 0 ? "end" as const : "start" as const } : undefined; // above the soil and the radials
        const next = first ? host.pts[1] : host.pts[host.pts.length - 2]; // a name goes above a wire that leads down
        if (isLoop(b)) pin(t.ref, { x: q.x, y: q.y + 8, dx: 0, dy: 1 }, { text: t.spec.short, x: q.x + 12 * (first === a.x < z.x ? -1 : 1), y: q.y + (next.y > q.y + 4 ? -2 : 13), anchor: first === a.x < z.x ? "end" : "start" });
        else if (base) pin(t.ref, { x: q.x, y: q.y + 5, dx: 0, dy: 1 }, tag);
        else {
          // Where several wires end at one point without being connected there, each has its terminal a little farther along.
          const at = { x: q.x, y: q.y + (upright ? 0 : 9) }, n = Math.hypot(next.x - q.x, next.y - q.y) || 1;
          for (let k = 0; b.type === "wire" && k < 6 && pins.some((o) => o.block !== b.id && Math.hypot(o.x - at.x, o.y - at.y) < 12 && !sameNet(o.ref, t.ref)); k++) { at.x += ((next.x - q.x) / n) * 20; at.y += ((next.y - q.y) / n) * 20; }
          pin(t.ref, { ...at, dx: upright ? -1 : 0, dy: upright ? 0 : 1 });
        }
      }
    }
    const arms = plugOf(b, p, "feedpoint");
    if (arms && host) addPlug(b, "feedpoint", arms, pins.find((q) => q.ref === arms[0]) ?? { dx: 0, dy: 1 }, "metal");
  }

  // ---------- things on a conductor or at a feedpoint ----------
  const chip = (q: Block, x: number, at: number, w = 76, h = BOX.chip) => boxes.push({ block: q.id, kind: "elec", x: Math.max(4, x), y: at, w, h, title: "", sub: name(q), readings: results(q), top: 0, chip: true });
  for (const h of bars) { // a coil, a trap, or the like is a mark at its place
    const all = riders(h.block).filter((b) => b.type === "load"), total = h.pts.slice(1).reduce((n, q, i) => n + Math.hypot(q.x - h.pts[i].x, q.y - h.pts[i].y), 0);
    if (!all.length) continue;
    const px = (d: number) => clamp(h.steps ? Math.abs(lookUp(h.steps, clamp(d, 0, h.length)) - h.pts[0].y) : (d / (h.length || 1)) * total, 0, total);
    // Clear of what holds it, and of its terminals.
    const taken: [number, number][] = [];
    for (const s of [...(h.at ? [h.at] : []), ...pins.filter((q) => q.block === h.block)].map((q) => project(h, q)).filter((q) => q.away < 30).map((q) => px(q.metres)).sort((a, b) => a - b)) {
      const last = taken.at(-1);
      if (last && s - 16 < last[1] + 12) last[1] = s + 16; else taken.push([s - 16, s + 16]);
    }
    const out = (s: number) => { const t = taken.find(([a, z]) => s > a && s < z); return !t ? s : (s < (t[0] + t[1]) / 2 && t[0] > 0) || t[1] > total ? t[0] : t[1]; };
    const at = all.map((b) => out(px(c.along[b.id] ?? 0)));
    for (let n = 0; n < 12; n++) for (let i = 1; i < at.length; i++) { // and of each other
      const near = MARK.apart - (at[i] - at[i - 1]);
      if (near > 0.1) { at[i - 1] = out(Math.max(4, at[i - 1] - near / 2)); at[i] = out(Math.min(total - 4, at[i] + near / 2)); }
    }
    all.forEach((b, i) => {
      const f = clamp(at[i] / (total || 1), 0, 1), q = along(h.pts, f), [a, z] = [along(h.pts, Math.max(0, f - 0.01)), along(h.pts, Math.min(1, f + 0.01))], flat = Math.abs(z.x - a.x) > Math.abs(z.y - a.y), [w, tall] = flat ? [MARK.along, MARK.across] : [MARK.across, MARK.along];
      chip(b, q.x - w / 2, q.y - tall / 2, w, tall);
      boxes[boxes.length - 1].note = { x: q.x, y: q.y, anchor: "start" };
    });
  }
  for (const b of p.blocks) {
    if (areas.get(b.id) !== "antenna" || isLoose(b)) continue;
    if (b.type === "gamma") {
      const host = b.mount && bar.get(b.mount.on), at = b.mount && spot(b.mount.on, c.along[b.id] ?? 0);
      if (!host || !at) continue;
      const d = clamp(c.along[b.id] ?? 0, 0, host.length), last = d > host.length * 0.98, step = pointOf(host, d + host.length * (last ? -0.02 : 0.02)), n = (last ? -1 : 1) * (Math.hypot(step.x - at.x, step.y - at.y) || 1), u = { x: (step.x - at.x) / n, y: (step.y - at.y) / n };
      const beside = Math.sign(-u.y) || 1, off = host.near ? { x: -u.y * 26 * beside, y: u.x * 26 * beside } : Math.abs(u.y) > 0.5 ? { x: PAIR.gap - 4, y: 0 } : { x: 0, y: 18 }, total = host.pts.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - host.pts[i].x, q.y - host.pts[i].y), 0);
      const long = clamp((v(b, "length") / (host.length || 1)) * total, host.near ? 34 : 60, total * 0.45), to = (k: number, side = 1): Pt => ({ x: at.x + u.x * k + off.x * side, y: at.y + u.y * k + off.y * side }), tee = kindOf(b) === "tee";
      // On an element at a slant, both terminals go to the right of its near half, side by side.
      const slant = !!host.near, left = { x: at.x + (tee ? 14 : 5), y: at.y + (tee ? 28 : 21) }, right = { x: left.x + PAIR.gap, y: left.y }, gap = slant ? 14 : 8, half = PAIR.gap / 2;
      const pts = [...(tee ? [to(-long, 0), to(-long), to(-gap), ...(slant ? [left] : [])] : []), ...(slant ? [right] : []), ...(tee ? [to(gap)] : slant ? [] : [to(off.x ? 0 : half)]), to(long), to(long, 0)], tip = slant && tee && u.y > 0 ? to(-long) : to(long);
      const series = v(b, "series"), sub = [o.show(v(b, "length")), ...(series ? [`${+(series * 1e12).toPrecision(3)} pF`] : [])].join(", ");
      const names = terminalsOf(b, p).map((t) => t.spec.short), pair = `${names[1]}, ${names[0]}`, tight = !slant && !off.x && u.x > 0 && at.x - half - 14 - 5.8 * names[1].length < 4; // at the left edge, both names go to the right
      const other = slant && bars.find((q) => byId.get(q.block)?.type === "gamma" && Math.abs(q.label.y - tip.y + 14) < 30 && Math.abs(q.label.x - tip.x - 14) < 100); // the name of a second one goes beside that of the first
      put({ block: b.id, kind: "metal", pts, length: v(b, "length"), width: 4, title: name(b), sub, label: other ? { x: other.label.x + Math.max(6.8 * brief(other.title).length, 5.8 * other.sub.length) + 12, y: other.label.y } : slant ? { x: tip.x + 14, y: tip.y - 14 } : off.x ? { x: tip.x + 12, y: tip.y - (Math.abs(tip.y - at.y) < 60 ? 6 : -16) } : { x: Math.max(tip.x + 10, tight ? at.x + half + 22 + 5.8 * pair.length : 0), y: tip.y + 20 }, anchor: "start" });
      const [rod, element] = plugOf(b, p, "radio")!, tag = (q: Pt, text: string, s: number): Pin["tag"] => ({ text, x: q.x + 14 * s, y: q.y + 5, anchor: s < 0 ? "end" : "start" });
      if (slant) {
        pin(element, { ...left, dx: 0, dy: 1 });
        pin(rod, { ...right, dx: 0, dy: 1 }, { text: pair, x: right.x + 14, y: right.y + 5, anchor: "start" });
      } else if (off.x && tee) { // on the rods beside something upright
        pin(rod, { ...to(half), dx: 1, dy: 0 }, tag(to(half), names[0], 1));
        pin(element, { ...to(-half), dx: 1, dy: 0 }, tag(to(-half), names[1], 1));
      } else {
        let under = off.x ? 14 : 4;
        for (let k = 0; off.x && k < 4 && pins.some((o) => o.block !== b.id && [to(0).x, to(0).x - PAIR.gap].some((x) => Math.hypot(o.x - x, o.y - to(0).y - under) < 14)); k++) under += 24; // below other terminals, such as those of radials
        const side = off.x ? 1 : Math.sign(u.x) || 1, a = off.x ? to(0) : to(half), z = off.x ? { x: a.x - PAIR.gap, y: a.y } : to(-half), first = { x: a.x, y: a.y + under }, second = { x: z.x, y: z.y + under };
        // Beside something upright, both names are on the right, and above the soil, where the radials aren't in the way. Below a rod, they are clear of it.
        pin(rod, { ...first, dx: 0, dy: 1 }, off.x ? { text: pair, x: first.x + 14, y: Math.abs(first.y - ground) < 24 ? ground - 6 : first.y + 5, anchor: "start" } : tag({ x: first.x, y: first.y + 10 }, tight ? pair : names[0], side));
        pin(element, { ...second, dx: 0, dy: 1 }, off.x || tight ? undefined : tag({ x: second.x, y: second.y + 10 }, names[1], -side));
      }
      addPlug(b, "radio", [rod, element], off.x && tee && !slant ? { dx: 1, dy: 0 } : { dx: 0, dy: 1 }, "elec");
    }
  }
  for (const b of p.blocks.filter((q) => q.type === "stub" && areas.get(q.id) === "antenna" && !isLoose(q))) { // below the feedpoint it goes across, and to the right of its lines
    const refs = plugOf(b, p, "across")!, near = pins.find((q) => q.ref === partner(refs[0])) ?? pins.find((q) => q.ref === partner(refs[1])) ?? pins.find((q) => q.ref.endsWith(".arm2"));
    const twins = boxes.filter((q) => q.chip && byId.get(q.block)?.type === "stub").length, w = 92, h = 36, most = ground + under - h - 4;
    const fan = near && fans.find((f) => Math.abs(f.at.x - near.x) < 60 && Math.abs(f.at.y - ground) < 12 && near.y > ground - 40); // beside the radials, whose name makes room for it
    if (fan) { fan.label.x = fan.at.x - 84; fan.anchor = "end"; }
    const x = Math.min(fan ? fan.at.x + 84 : near ? Math.max(...pins.filter((q) => q.block === near.block).map((q) => q.x)) + 26 : width, width - w - 18), y0 = Math.min(near ? near.y + 62 + 54 * twins : ground - 70, most);
    chip(b, x, y0, w, h);
    plug(b, "across", { x: x + w / 2, y: y0, dx: 0, dy: -1 }, false);
  }

  // ---------- parts that aren't on anything yet ----------
  let bottom = ground + under;
  const tray = loose.length ? bottom + 8 : null;
  loose.forEach((b, i) => {
    const box = { block: b.id, kind: SPECS[b.type].family === "feed" ? "elec" as const : "metal" as const, x: 20 + (i % perRow) * 184, y: tray! + 12 + Math.floor(i / perRow) * looseRow, w: BOX.w, h: looseRow - 14, title: name(b), sub: "drag onto a support", top: 0, loose: true };
    if (b.type === "gamma" || b.type === "load") box.sub = "drag onto a conductor";
    if (b.type === "choke") box.sub = "drag onto a feedline";
    if (b.type === "horn") box.sub = "drag onto a dish";
    if (b.type === "stub") box.sub = isWired(p, `${b.id}.across`) ? "feedpoint not mounted" : "connect to a feedpoint";
    boxes.push(box);
    terminalsOf(b, p).filter((t) => b.type === "stub" || isWired(p, t.ref)).forEach((t, k, all) => pin(t.ref, { x: box.x + box.w / 2 + PAIR.gap * (k - (all.length - 1) / 2), y: box.y + box.h, dx: 0, dy: 1 })); // only lines that are already there
    for (const id of new Set(terminalsOf(b, p).flatMap((t) => t.spec.plug?.id ?? []))) addPlug(b, id, plugOf(b, p, id)!, { dx: 0, dy: 1 }, box.kind);
  });
  bottom += trayHeight;
  const zones: Zone[] = [{ id: "antenna", label: "Antenna", top: 0, bottom }];

  // ---------- the feedline and the shack ----------
  const text: Partial<Record<Block["type"], (b: Block) => string>> = {
    transformer: (b) => propText(b, "ratio") + (c.places[b.id] ? `, ${o.show(c.places[b.id][2])} up` : ""),
    feedline: (b) => `${propText(b, "cable")}, ${o.show(v(b, "length"))}`,
    network: (b) => `${format(v(b, "inductance"), "inductance")}, ${+(v(b, "capacitance") * 1e12).toPrecision(3)} pF`,
    stub: (b) => `${propText(b, "cable")}, ${o.show(v(b, "length"))}`,
    tuner: (b) => (b.place === "remote" ? "at the antenna" : "in the shack"),
    radio: (b) => propText(b, "power"),
  };
  const draw = (id: "feedline" | "shack", label: string) => {
    const { groups, rows, height, wide } = plans[id], top = bottom, y0 = top + AIR.above;
    // The first box of each group hangs right below what it is connected to, so that its cable runs straight down.
    const wishes = new Map(groups.map((g) => {
      const b = g.spots[0].b, hits = (plugOf(b, p, swap(b, upside(b))) ?? []).flatMap((r) => p.wires.flatMap(([m, n]) => (m === r ? [n] : n === r ? [m] : []))).flatMap((r) => pins.find((q) => q.ref === r) ?? []);
      return [g, hits.length ? hits.reduce((n, q) => n + (q.via?.x ?? q.x), 0) / hits.length - g.widths[0] / 2 : null]; // between them, if there are several
    }));
    const order = [...groups].sort((a, b) => (wishes.get(a) ?? Infinity) - (wishes.get(b) ?? Infinity) || 0), one = order[0], wish = one ? wishes.get(one)! : null;
    // From left to right, unless there is much less room on the right.
    const ahead = one ? one.wide - one.left : 0, behind = one ? ahead - one.widths[0] : 0, w0 = one?.widths[0] ?? 0;
    const miss = (low: number, high: number) => (wish === null ? 0 : Math.max(0, Math.abs(clamp(wish - moved, low, high) - (wish - moved)) - slack)); // as far as the antenna can't be moved
    const plain = one ? [24 + one.left, Math.max(24 + one.left, width - 24 - ahead)] as const : [0, 0] as const, mirrored = one ? [24 + behind, Math.max(24 + behind, width - 24 - one.left - w0)] as const : plain;
    const back = groups.length === 1 && one.widths.length > 1 && miss(...plain) > miss(...mirrored) + 60;
    /** Where the first box of each group starts. */
    const starts = new Map<Group, number>();
    if (back) starts.set(one, clamp(wish ?? 0, ...mirrored));
    else {
      let from = wish === null ? Math.max(24, (width - wide) / 2) : 24, to = width - 24;
      for (const g of order) { const x = Math.max(from, (wishes.get(g) ?? -Infinity) - g.left); starts.set(g, x + g.left); from = x + g.wide + BOX.apart; }
      for (const g of [...order].reverse()) { const x = Math.max(24, Math.min(starts.get(g)! - g.left, to - g.wide)); starts.set(g, x + g.left); to = x - BOX.apart; }
    }
    if (id === "feedline" && wish !== null && !p.canvas?.[one.spots[0].b.id]) lean = wish - starts.get(one)!;
    let low = groups.length ? y0 + height : top + 60 - AIR.below;
    const box = (b: Block, x: number, y: number, w: number, h: number, lead: number, tail: number, least = 14): Box => {
      const own = p.canvas?.[b.id], chokes = b.type === "feedline" ? riders(b.id) : [], at = { x: own ? Math.max(least, own[0]) : x, y: own ? y0 + own[1] : y }, each = Math.min(100, (w - 28) / Math.max(1, chokes.length));
      const it: Box = { block: b.id, kind: "elec", ...at, w, h, title: name(b), sub: text[b.type]?.(b) ?? "", readings: results(b), top: y0, text: { x: at.x + 16, y: at.y + 23 + lead, w: w - 26 } };
      boxes.push(it);
      chokes.forEach((q, k) => boxes.push({ block: q.id, kind: "elec", x: at.x + 14 + k * each, y: at.y + h - 38 - tail, w: each - 4, h: 24, title: "", sub: chokes.length > 1 ? o.show(c.along[q.id] ?? 0) : `${name(q)} ${o.show(c.along[q.id] ?? 0)}`, top: 0, chip: true }));
      low = Math.max(low, at.y + h);
      return it;
    };
    /** A connector of a box, and where the SWR on that side is written: along the edge, just inside the box. */
    const connect = (b: Block, it: Box, side: string, way: number, via?: { up: boolean; out: number }) => {
      const right = side !== "across" && (side === "radio") === !back, dx = way ? 0 : right ? 1 : -1, x = way ? it.x + it.w / 2 : right ? it.x + it.w : it.x, y = way < 0 ? it.y : way > 0 ? it.y + it.h : it.y + it.h / 2;
      plug(b, swap(b, side), { x, y, dx, dy: way, ...(via ? { via: { x: x + dx * via.out, y: via.up ? y0 - 8 : y0 + height + 8 } } : {}) }, b.type !== "stub"); // the sides of a stub are the same
      if (!sidesOf(b).includes(side as Side)) return;
      (it.sides ??= {})[swap(b, side) as Side] = way ? { x, y: way < 0 ? y + PAIR.r + 12 : y - PAIR.r - 5, turned: false } : { x: right ? x - PAIR.r - 5 : x + PAIR.r + 13, y, turned: true };
      if (!way && it.text) { it.text.w -= BOX.mark - 4; if (!right) it.text.x += BOX.mark - 4; }
    };
    const jobs: (() => void)[] = []; // connectors come after all boxes, because they look at where the others are
    for (const g of order) {
      const start = starts.get(g)!, left = (col: number) => { const n = g.widths.slice(0, col).reduce((h, w) => h + w + BOX.apart, 0); return back ? start + w0 - n - g.widths[col] : start + n; };
      for (const s of g.spots) {
        const x = left(s.col), w = g.widths[s.col], r = rows[s.row], out = [upside(s.b), "radio"].some((side) => (side === "radio") === back && plugOf(s.b, p, side) && !edge(g, s, side).way);
        const it = box(s.b, x, y0 + r.top, w, r.tall, r.lead, r.tail, out ? 24 + NAMES : 14);
        for (const side of [upside(s.b), "radio"]) {
          if (!plugOf(s.b, p, side)) continue;
          const e = edge(g, s, side), n = e.around && g.spots.filter((q) => q.col === s.col && (e.around < 0 ? q.row < s.row : q.row > s.row) && plugOf(q.b, p, side) && edge(g, q, side).around).length;
          jobs.push(() => connect(s.b, it, side, e.way, e.around ? { up: e.around < 0, out: AROUND.off + AROUND.step * n } : undefined));
        }
        let down = r.top + r.tall + BOX.gap;
        for (const q of g.hang.get(s.b.id) ?? []) { // beside the cable that goes down, or below the one that goes sideways
          const right = (q.side === "radio") === !back, at = q.side === "below" ? x + besides(w) : (right ? x + w + BOX.apart / 2 : x - BOX.apart / 2) - BOX.w / 2, stub = box(q.b, at, y0 + down, BOX.w, tall(q.b), 0, 0);
          down += tall(q.b) + BOX.gap;
          jobs.push(() => connect(q.b, stub, "across", q.side === "below" ? 0 : -1));
        }
      }
    }
    bottom = low + (id === "shack" ? 18 : AIR.below);
    zones.push({ id, label, top, bottom });
    for (const job of jobs) job();
    // Chokes on a coax leave room for the SWR that is written at its sides.
    for (const it of boxes) {
      const own = it.chip ? [] : boxes.filter((q) => q.chip && byId.get(q.block)?.type === "choke" && byId.get(q.block)?.mount?.on === it.block), marks = Object.values(it.sides ?? {}).filter((m) => m.turned), step = BOX.mark - 4;
      if (!own.length || !marks.length) continue;
      const from = it.x + 14 + (marks.some((m) => m.x < it.x + it.w / 2) ? step : 0), each = Math.min(100, (it.w - 28 - step * marks.length) / own.length);
      own.forEach((q, k) => { q.x = from + k * each; q.w = each - 4; });
    }
  };
  draw("feedline", "Feedline");
  draw("shack", "Shack");
  // The name of the first mast changes sides if lines come down over it.
  for (const b of bars) {
    const first = b.kind === "support" || byId.get(b.block)?.type === "mast" ? stations[0]?.id === b.block : false, box = first && boxes.find((q) => areas.get(q.block) === "feedline" && !q.chip);
    if (!box || b.pts.length !== 2 || Math.abs(b.pts[0].x - b.pts[1].x) > 1) continue;
    const lands = box.x + box.w / 2, leaves = pins.filter((q) => q.wired && q.dy > 0 && q.y < ground && q.block !== b.block).map((q) => q.x), x = b.pts[0].x;
    if (((lands < x - 16 && leaves.some((q) => Math.abs(q - lands) > PAIR.widest / 2 + 4)) || (lands < x - 10 && lands > x - 130)) && xs.length === 1) { b.label = { x: x + (x - b.label.x), y: b.label.y }; b.anchor = "start"; }
  }

  // ---------- lines ----------
  /** Roughly the room that the name of a bar takes. */
  const textOf = (b: Bar, at = b.label, anchor = b.anchor) => { const w = Math.max(brief(b.title).length * 6.8, b.sub.length * 5.8); return { left: anchor === "start" ? at.x : anchor === "end" ? at.x - w : at.x - w / 2, top: at.y - 11, w, h: 29 }; };
  // Lines from a feedpoint with others below it go down beside those, the ones from higher up farther out.
  const lanes = new Map<string, End["via"]>(), spots = plugs.filter((q) => areas.get(q.block) === "antenna" && byId.get(q.block)!.type !== "stub").sort((a, b) => b.y - a.y), taken = new Map<string, number>();
  for (const q of spots) {
    const refs = plugOf(byId.get(q.block)!, p, q.ref.slice(q.block.length + 1)) ?? [], mine = refs.map((r) => pins.find((x) => x.ref === r)!), ends = refs.flatMap((r) => pins.find((x) => x.ref === partner(r)) ?? []).filter((x) => x.y > ground);
    const lower = spots.filter((x) => x.y > q.y + 8 && x.y < ground && Math.abs(x.x - q.x) < 110);
    if (!ends.length || !lower.length || mine.some((x) => !x)) continue;
    const to = ends.reduce((n, x) => n + (x.via?.x ?? x.x), 0) / ends.length, side = q.dx || Math.sign(to - q.x) || 1, tags = pins.filter((x) => x.tag && [q, ...lower].some((z) => z.block === x.block)).map((x) => ({ from: x.tag!.x, to: x.tag!.x + (x.tag!.anchor === "end" ? -1 : 1) * 5.6 * x.tag!.text.length }));
    const key = `${root(byId.get(q.block)!).id} ${side}`, before = taken.get(key) ?? 0, own = lower.flatMap((z) => bar.get(byId.get(z.block)!.type === "gamma" ? byId.get(z.block)!.mount!.on : z.block) ?? []), beams = own.filter((b) => b.on && byId.get(b.on)?.type === "boom");
    const edges = [...lower.flatMap((z) => [z.left, z.left + z.w]), ...tags.flatMap((t) => [t.from, t.to]), ...beams.flatMap((b) => b.pts.map((z) => z.x)), ...own.flatMap((b) => { const t = textOf(b); return b.anchor === "middle" || (b.on && byId.get(b.on)?.type === "boom") ? [t.left, t.left + t.w] : []; })], tips = own.flatMap((b) => b.pts.map((z) => z.x));
    /** Clear of everything below on that side, and not right at the end of an element. */
    const past = (way: number) => { const x = (way > 0 ? Math.max(...edges) : Math.min(...edges)) + way * (LANE.off + (q.dx ? 14 : 0)), tip = tips.find((t) => Math.abs(t - x) < 16); return tip === undefined ? x : tip + way * 18; };
    // If both go to the same terminals as the ones of a feedpoint below, as in a fan dipole, one goes down on each side.
    if (q.dy && refs.every((r) => lower.some((z) => (plugOf(byId.get(z.block)!, p, z.ref.slice(z.block.length + 1)) ?? []).some((m) => partner(m) === partner(r))))) {
      const nth = lower.length - 1;
      for (const x of mine) { const way = Math.sign(x.x - q.x) || 1; lanes.set(x.ref, { x: past(way) + way * 12 * nth, y: Math.max(...lower.map((z) => z.top + z.h)) + 14, level: x.y + 17 }); }
      continue;
    }
    taken.set(key, before + 1);
    const lane = past(side) + side * LANE.step * before, foot = Math.max(...lower.map((z) => z.top + z.h)) + 14;
    // The outer one of the two turns first, so that they don't cross.
    for (const x of mine) { const other = mine.find((z) => z !== x)!, outer = q.dy ? (x.x - other.x) * side > 0 : x.y < other.y; lanes.set(x.ref, { x: lane + (outer ? 5 : -5) * side, y: foot, level: x.y + (outer ? 17 : 27) }); }
  }
  const lines = p.wires.flatMap(([a, b], index): Line[] => {
    const q = pins.find((x) => x.ref === a), r = pins.find((x) => x.ref === b), pair = cableAt(p, index);
    if (!q || !r) return [];
    const ends = [a, b].map((ref) => plugs.find((x) => ref.startsWith(`${x.ref}.`)));
    if (pair.length === 2 && ends[0] && ends[1]) {
      return pair[0] !== index ? [] : [{ index, a: ends[0], b: ends[1], look: [a, b].some((ref) => { const x = blockAt(ref)!; return x.type === "feedline" && isBalanced(x); }) ? "ladder" : "coax", metal: false }];
    }
    const [u, w] = [lanes.get(a), lanes.get(b)], over = u || w ? { over: true } : {};
    return [{ index, a: u ? { ...q, via: u } : q, b: w ? { ...r, via: w } : r, look: "wire", metal: q.kind === "metal" || r.kind === "metal", ...over }];
  });
  // The name of a mast goes to its other side, farther away from it, or higher up, if something would cover it.
  const routes = lines.filter((l) => l.look === "wire" || Math.min(l.a.y, l.b.y) < ground).map((l) => trace(curve(l.a, l.b)));
  type Room = ReturnType<typeof textOf>;
  const crosses = (t: Room, q: Pt[], x: number, y: number) => q.some((z) => z.x > t.left - x && z.x < t.left + t.w + x && z.y > t.top - y && z.y < t.top + t.h + y), covered = (t: Room) => routes.some((q) => crosses(t, q, 8, 4));
  const meets = (a: Room, b: Room) => a.left < b.left + b.w && b.left < a.left + a.w && a.top < b.top + b.h && b.top < a.top + a.h;
  const frame = (q: { x: number; y: number; w: number; h: number }): Room => ({ left: q.x, top: q.y, w: q.w, h: q.h }), written = (x: number, y: number, w: number, anchor: Bar["anchor"]): Room => ({ left: anchor === "start" ? x : anchor === "end" ? x - w : x - w / 2, top: y - 9, w, h: 12 });
  // The names of two terminals on a beam step down where the next element would be in their way.
  for (const { block, tag } of pins) if (tag?.text.includes(", ")) {
    const w = tag.text.length * 5.6, hit = (b: Bar) => b.block !== block && b.pts.slice(1).some((z, i) => Array.from({ length: 25 }, (_, k) => k / 24).some((t) => {
      const a = b.pts[i], x = a.x + (z.x - a.x) * t, y = a.y + (z.y - a.y) * t, off = b.width / 2 + 2;
      return x > tag.x - off && x < tag.x + w + off && y > tag.y - 9 - off && y < tag.y + 3 + off;
    }));
    for (let i = 0; i < 4 && bars.some(hit); i++) tag.y += 11;
  }
  const firm = [...boxes.map(frame), ...plugs.map((q) => ({ left: q.left, top: q.top, w: q.w, h: q.h })), ...pins.flatMap(({ tag }) => (tag ? [written(tag.x, tag.y, tag.text.length * 5.6, tag.anchor)] : []))];
  /** Whether a line runs through it, or closer to it than `off`. */
  const passes = (t: Room, q: Pt[], off = 0) => q.slice(1).some((z, i) => Array.from({ length: 41 }, (_, k) => k / 40).some((f) => { const x = q[i].x + (z.x - q[i].x) * f, py = q[i].y + (z.y - q[i].y) * f; return x > t.left - off && x < t.left + t.w + off && py > t.top - off && py < t.top + t.h + off; }));
  const inWay = (t: Room, b: Bar) => covered(t) || firm.some((z) => meets(t, z)) || bars.some((z) => z !== b && ((z.title && meets(t, textOf(z))) || (z.kind === "metal" && passes(t, z.drawn ?? z.pts, z.width / 2 + 2))));
  for (const b of bars) if (isPost(byId.get(b.block)?.type ?? "") && inWay(textOf(b), b)) {
    const x = b.pts[0].x, off = Math.abs(b.label.x - x), first = b.anchor === "end" ? -1 : 1;
    const found = [0, -30, -60].flatMap((up) => [0, 30, 60, 90, 120].flatMap((more) => [first, -first].map((s) => ({ label: { x: x + s * (off + more), y: b.label.y + up }, anchor: s < 0 ? "end" as const : "start" as const }))))
      .find((q) => { const t = textOf(b, q.label, q.anchor); return t.left > 4 && t.left + t.w < width - 4 && !inWay(t, b); });
    if (found) Object.assign(b, found);
  }
  // A name that something lies on goes to a better place along its conductor, if there is one.
  const nameOf = (f: Fan, at = f.label, anchor = f.anchor): Room => ({ ...written(at.x, at.y, Math.max(brief(f.title).length * 6.8, f.sub.length * 5.8), anchor), h: 29 });
  const loss: Room = { left: width - 14 - LOSS.least, top: ground + 6, w: LOSS.least, h: 16 }; // the one in the ground goes to the right edge, see below
  for (const f of fans) { // the name of radials goes to their other side, or farther away, if a connector, a line, or the ground loss is in its way
    const busy = (q: Pick<Fan, "label" | "anchor">) => { const t = nameOf(f, q.label, q.anchor); return t.left < 4 || t.left + t.w > width - 4 ? 9 : firm.filter((z) => meets(t, z)).length + fans.filter((z) => z !== f && meets(t, nameOf(z))).length + (covered(t) ? 1 : 0) + bars.filter((z) => (z.title && meets(t, textOf(z))) || passes(t, z.drawn ?? z.pts)).length + (meets(t, loss) ? 1 : 0); };
    const first = f.anchor === "end" ? -1 : 1, off = Math.abs(f.label.x - f.at.x), places = [0, 60, 120, 180].flatMap((more) => [first, -first].map((s) => ({ label: { x: f.at.x + s * (off + more), y: f.label.y }, anchor: s < 0 ? "end" as const : "start" as const })));
    Object.assign(f, places.reduce((a, q) => { const n = a.n && busy(q); return n < a.n ? { q, n } : a; }, { q: places[0], n: Infinity }).q); // the first free one, or the one with least in the way
  }
  const solid = [...firm, ...fans.map((f) => nameOf(f))];
  const hits = (b: Bar, at = b.label, anchor = b.anchor) => {
    const { left, top, w, h } = textOf(b, at, anchor), t = { left: left + 3, top: top + 3, w: w - 6, h: h - 6 };
    return (left < 4 || left + w > width - 4 || top < 4 ? 9 : 0) + (t.top < ground - 1 && t.top + t.h > ground + 1 ? 1 : 0) + ((b.drawn ?? b.pts).length > 2 && passes(t, b.drawn ?? b.pts) ? 1 : 0) + 2 * solid.filter((z) => meets(t, z)).length + routes.filter((q) => crosses(t, q, 0, 0)).length
      + bars.reduce((n, z) => n + (z === b ? 0 : (z.title && meets(t, textOf(z)) ? 2 : 0) + ([z.drawn ?? z.pts, ...(z.limbs ?? [])].some((q) => passes(t, q)) ? 1 : 0)), 0); // a line through a text is easier to read than another text
  };
  const elsewhere = (b: Bar): Pick<Bar, "label" | "anchor">[] => {
    const q = byId.get(b.block)!, [a, z] = [b.pts[0], b.pts[b.pts.length - 1]], put = (x: number, y: number, anchor: Bar["anchor"] = "middle") => ({ label: { x, y }, anchor });
    if (q.type === "element" && isUpright(q)) return [0.5, 0.7, 0.3, 0.88, 0.12].flatMap((f) => { const y = a.y + (z.y - a.y) * f; return [put(a.x + 16, y, "start"), put(a.x - 16, y, "end")]; });
    if (q.type === "wire" && b.pts.length === 2 && !isLoop(q)) return [0.5, 0.3, 0.7, 0.16, 0.84].flatMap((f) => { const at = along(b.pts, f), t = Math.sign((z.y - a.y) * (z.x - a.x)) || 1; return Math.abs(z.y - a.y) < 0.12 * Math.abs(z.x - a.x) ? [put(at.x, at.y - 32), put(at.x, at.y + 22)] : [put(at.x + 14 * t, at.y - 22, t > 0 ? "start" : "end"), put(at.x - 14 * t, at.y + 16, t > 0 ? "end" : "start")]; });
    if (q.type === "dish" && b.drawn) { const all = [...b.drawn, ...(b.limbs ?? []).flat()], [l, r, t, u] = [Math.min(...all.map((s) => s.x)), Math.max(...all.map((s) => s.x)), Math.min(...all.map((s) => s.y)), Math.max(...all.map((s) => s.y))]; return [0.5, 0.2, 0.8].flatMap((f) => { const y = t + (u - t) * f; return [put(r + 12, y, "start"), put(l - 12, y, "end")]; }).concat([put((l + r) / 2, u + 22)]); }
    if (q.type === "wire" && b.pts.length > 2) { // beside each of its sides, first away from the middle of it all and then toward it
      const m = { x: b.pts.reduce((n, s) => n + s.x, 0) / b.pts.length, y: b.pts.reduce((n, s) => n + s.y, 0) / b.pts.length };
      return [1, -1].flatMap((way) => [0.5, 0.3, 0.7].flatMap((f) => b.pts.slice(1).map((s, i) => {
        const o = b.pts[i], at = { x: o.x + (s.x - o.x) * f, y: o.y + (s.y - o.y) * f }, n = Math.hypot(s.x - o.x, s.y - o.y) || 1, side = ((at.x - m.x) * (s.y - o.y) - (at.y - m.y) * (s.x - o.x) < 0 ? -1 : 1) * way, u = { x: (side * (s.y - o.y)) / n, y: (-side * (s.x - o.x)) / n };
        return put(at.x + u.x * 14, at.y + (u.y < 0 ? u.y * 26 : u.y * 20), u.x > 0.25 ? "start" : u.x < -0.25 ? "end" : "middle");
      })));
    }
    if (q.type === "boom") { const [l, r] = [Math.min(a.x, z.x), Math.max(a.x, z.x)], m = (l + r) / 2; return [put(l - 14, b.label.y, "end"), put(r + 14, b.label.y, "start"), ...[0, -0.3, 0.3].flatMap((f) => [put(m + (r - l) * f, a.y + 22), put(m + (r - l) * f, a.y - 26)])]; }
    if (q.type === "counterpoise") { const s = Math.sign(z.x - a.x) || 1, way = s < 0 ? "end" as const : "start" as const; return [put(a.x + 10 * s, a.y - 22, way), put(z.x + 9 * s, z.y - 2, way), put(b.label.x, b.label.y + 24, way)]; }
    if (q.type === "gamma") { const xs = b.pts.map((s) => s.x), ys = b.pts.map((s) => s.y), [l, r, t, u] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]; return [0, 0.5, 1].flatMap((f) => { const y = t + (u - t) * f; return [put(r + 14, y, "start"), put(l - 14, y, "end")]; }).concat([put(r + 14, u + 24, "start"), put(l - 14, u + 24, "end"), put(r + 14, t - 24, "start"), put(l - 14, t - 24, "end")]); }
    if (q.type !== "element" || b.near || !b.at) return [];
    const { x, y } = b.at, arm = (s: number, f: number) => { const tip = s > 0 === a.x < z.x ? z : a; return { x: x + (tip.x - x) * f, y: y + (tip.y - y) * f }; };
    return [put(x - 16, b.label.y, "end"), put(x + 16, b.label.y, "start"), ...[0.6, 0.85].flatMap((f) => [-1, 1].flatMap((s) => { const m = arm(s, f); return [put(m.x, m.y - 26), put(m.x, m.y + 24)]; })), ...(Math.abs(a.y - z.y) < 4 ? [put(Math.max(a.x, z.x) + 14, y - 4, "start"), put(Math.min(a.x, z.x) - 14, y - 4, "end")] : [])];
  };
  for (let again = true, round = 0; again && round < 3; round++) { // a name that moved may be in the way of one before it
    again = false;
    for (const b of bars) {
      let least = b.title ? hits(b) : 0;
      for (const q of least ? elsewhere(b) : []) { const n = hits(b, q.label, q.anchor); if (n < least) { Object.assign(b, q); least = n; again = true; } if (!least) break; }
    }
  }
  // What a mark is and reads goes next to it, or to the closest place with nothing in it.
  const noted = boxes.filter((b) => b.note);
  if (noted.length) {
    const texts: Room[] = [...firm, ...fans.map((f) => nameOf(f)), ...bars.flatMap((b) => (b.title ? [textOf(b)] : [])), { left: 0, top: 0, w: 84, h: 28 }, { left: width - 160, top: 0, w: 160, h: 42 }]; // the last two are the name of the area and what is radiated
    const dots = [...bars.flatMap((b) => [b.drawn ?? b.pts, ...(b.limbs ?? [])].flatMap((q) => q.slice(1).flatMap((z, i) => { const n = Math.ceil(Math.hypot(z.x - q[i].x, z.y - q[i].y) / 6) || 1; return Array.from({ length: n + 1 }, (_, k) => ({ x: q[i].x + ((z.x - q[i].x) * k) / n, y: q[i].y + ((z.y - q[i].y) * k) / n, r: b.width / 2 + 2, on: b.block })); }))), ...routes.flatMap((q, i) => q.map((z) => ({ ...z, r: 5, on: `line ${i}` })))];
    for (const b of noted) {
      const m = { x: b.x + b.w / 2, y: b.y + b.h / 2 }, flat = b.h > b.w, title = brief(b.sub, 22).length * 6 + 6, own = b.readings?.[0], host = byId.get(b.block)!.mount!.on;
      let best: { t: Room; note: NonNullable<Box["note"]> } | null = null, least = Infinity;
      const close = (x0: number, y0: number, x1: number, y1: number) => x1 > m.x - 280 && x0 < m.x + 280 && y1 > m.y - 120 && y0 < m.y + 120, near = texts.filter((z) => close(z.left, z.top, z.left + z.w, z.top + z.h)), points = dots.filter((q) => close(q.x, q.y, q.x, q.y)), others = points.filter((q) => q.on !== host);
      /** How much is in the way of a text and of its line. Something that the line crosses counts least. It stops at `least`, because then another place is better anyway. */
      const busy = (t: Room, lead?: [Pt, Pt]) => {
        let n = t.left < 6 || t.left + t.w > width - 6 || t.top < 6 || t.top + t.h > ground + under ? 999 : 0; // outside of the drawing, nobody can read it
        const on = (q: Pt, r: number) => q.x > t.left - r && q.x < t.left + t.w + r && q.y > t.top - r && q.y < t.top + t.h + r;
        for (const z of near) { if (n >= least) return n; if (meets(t, z)) n += Math.min(t.top + t.h - z.top, z.top + z.h - t.top, t.left + t.w - z.left, z.left + z.w - t.left) > 3 ? 9 : 2; } // a touch can still be read
        for (const q of points) { if (n >= least) return n; if (on(q, q.r)) n += on(q, q.r - 3) ? 9 : 1; }
        if (!lead || n >= least) return n;
        const steps = Math.ceil(Math.hypot(lead[1].x - lead[0].x, lead[1].y - lead[0].y) / 4), path = Array.from({ length: steps + 1 }, (_, k) => ({ x: lead[0].x + ((lead[1].x - lead[0].x) * k) / steps, y: lead[0].y + ((lead[1].y - lead[0].y) * k) / steps })), crossed = new Set<string>();
        for (const z of near) if (path.some((q) => q.x > z.left && q.x < z.left + z.w && q.y > z.top && q.y < z.top + z.h)) n += 9;
        if (n < least) for (const q of others) if (!crossed.has(q.on) && path.some((z) => Math.abs(q.x - z.x) < q.r && Math.hypot(q.x - z.x, q.y - z.y) < q.r)) crossed.add(q.on);
        return n + crossed.size;
      };
      const widths = own ? [title + Math.max(MARK.reading, own.length * 5.7), title + own.length * 5.7] : [title + MARK.reading, title];
      for (const w of widths) {
        const beside = () => { for (const { out, down } of NOTES) for (const s of [1, -1]) {
          const x = m.x + s * (b.w / 2 + 5 + out), y = m.y + 4 + down, lead: [Pt, Pt] | undefined = out || Math.abs(down) > 5 ? [{ x: m.x + s * (b.w / 2 + 1), y: m.y }, { x: x - s * 2, y: y - 4 }] : undefined, anchor = s > 0 ? "start" as const : "end" as const, t = written(x, y, w, anchor), n = busy(t, lead);
          if (n < least) { least = n; best = { t, note: { x, y, anchor, ...(lead ? { lead } : {}) } }; }
          if (!least) return;
        } };
        const over = () => { for (const { more, anchor, way } of ROWS) {
          const x = m.x + (anchor === "start" ? -5 : anchor === "end" ? 5 : 0), y = m.y + way * (b.h / 2 + more) + (way < 0 ? -5 : 13), lead: [Pt, Pt] | undefined = more ? [{ x: m.x, y: m.y + way * (b.h / 2 + 1) }, { x: m.x, y: y + (way < 0 ? 3 : -11) }] : undefined, t = written(x, y, w, anchor), n = busy(t, lead);
          if (n < least) { least = n; best = { t, note: { x, y, anchor, ...(lead ? { lead } : {}) } }; }
          if (!least) return;
        } };
        for (const look of flat ? [over, beside] : [beside, over]) if (least) look();
        if (!least) break;
      }
      for (const w of least < 3 ? [] : widths) for (const { down, part } of NEARBY) {
        const x = clamp(m.x - w * part, 7, width - 7 - w), y = m.y + 4 + down, way = Math.sign(down), lead: [Pt, Pt] = [{ x: m.x, y: m.y + way * (b.h / 2 + 1) }, { x: clamp(m.x, x + 8, x + w - 8), y: y + (way < 0 ? 3 : -11) }], t = written(x, y, w, "start"), n = busy(t, lead);
        if (n < least) { least = n; best = { t, note: { x, y, anchor: "start", lead } }; }
        if (!least) break;
      }
      const found = best as { t: Room; note: NonNullable<Box["note"]> } | null;
      if (found) { b.note = found.note; texts.push(found.t); solid.push(found.t); }
    }
  }
  let right = Math.max(width, ...boxes.map((b) => b.x + b.w + 16), ...bars.flatMap((b) => [...b.pts, ...(b.drawn ?? [])].map((q) => q.x + 20)), ...pins.flatMap(({ tag }) => (tag ? [(tag.anchor === "end" ? tag.x : tag.x + 5.8 * tag.text.length) + 8] : [])));
  /** The first free place from the right edge. If there is none, the drawing gets wider. In a low pane, that doesn't make it smaller. */
  const farRight = (step: number, end: number, free: (x: number) => boolean) => {
    for (let x = right - 14; x >= end; x -= step) if (free(x)) return x;
    for (let x = right - 14; x < right + 400; x += 8) if (free(x)) { right = Math.max(right, x + 14); return x; }
    return right - 14;
  };
  // The losses in the ground and in the feedline go to the right, or to the first free place from there if radials or lines are in the way.
  const blocked = (from: number, to: number, line: number) => fans.some((f) => line === ground && f.at.y > ground - 12 && f.at.x - 80 < to && f.at.x + 80 > from)
    || [...fans.map((f) => nameOf(f)), ...bars.flatMap((b) => (b.title ? [textOf(b)] : []))].some((t) => meets(t, { left: from, top: line + 6, w: to - from, h: 16 }))
    || lines.some((l) => [l.a.y, l.b.y].some((q) => q < line + 24) && [l.a.y, l.b.y].some((q) => q > line) && Math.min(l.a.x, l.b.x, l.a.via?.x ?? l.a.x, l.b.via?.x ?? l.b.x) - 8 < to && Math.max(l.a.x, l.b.x, l.a.via?.x ?? l.a.x, l.b.via?.x ?? l.b.x) + 8 > from)
    || boxes.some((b) => b.y < line + 24 && b.y + b.h > line && b.x < to && b.x + b.w > from);
  const spare = (line: number, down: number, start: number): Pt => {
    const roomy = Array.from({ length: Math.max(1, Math.floor((right - start - 14 - LOSS.wide) / 16)) }, (_, i) => right - 14 - 16 * i).find((x) => !blocked(x - LOSS.wide, x, line));
    return { x: roomy ?? farRight(16, start + LOSS.least, (x) => !blocked(x - LOSS.least, x, line)), y: line + down };
  };
  const soil = spare(ground, 18, 14), feed = spare(zones[1].top, 20, 84); // the name of the area is on the left
  // The direction to the right goes just above the soil: to the edge, or to the first free place from there.
  const words = `${compass(faces)} →`, broad = 6.7 * words.length, line = ground - 8;
  const inUse = (x: number) => {
    const t = written(x, line, broad, "end"), r = { left: t.left - 9, top: t.top - 5, w: t.w + 18, h: t.h + 9 };
    return covered(t) || solid.some((z) => meets(r, z)) || boxes.some((b) => meets(r, frame(b))) || pins.some((q) => q.x > r.left && q.x < r.left + r.w && Math.abs(q.y - line) < 16)
      || bars.some((z) => (z.title && meets(t, textOf(z))) || passes(r, z.drawn ?? z.pts)) || fans.some((f) => Math.abs(f.at.y - ground) < 14 && f.at.x - 78 < x && f.at.x + 78 > r.left);
  };
  const way = { text: words, x: farRight(14, 28 + broad, (x) => !inUse(x)), y: line };
  const low = Math.max(bottom, ...boxes.map((b) => b.y + b.h + 18)), height = Math.max(low, room.h * (right / room.w));
  zones[2].bottom = height;
  return { scene: { width: right, height, low, ground, zones, bars, boxes, pins, plugs, lines, fans, tray, posts: stations.map((b, i) => ({ block: b.id, x: xs[i] })), way, fronts, heights, soil, feed }, lean };
}

/** The outline of a conductor at a slant: thick at the near end, and thin at the far one. */
export function tapered(b: Pick<Bar, "pts" | "width" | "near">, less = 0): string {
  const n = b.pts.length, main = n > 2 ? 1 : 0, wide = (i: number) => (b.width * (i <= main === (b.near === "start") ? 1.2 : 0.7) - less) / 2;
  return b.pts.map((q, i) => {
    const r = wide(i), z = b.pts[i + 1], dot = `M${q.x - r} ${q.y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
    if (!z) return dot;
    const w = wide(i + 1), d = Math.hypot(z.x - q.x, z.y - q.y) || 1, u = { x: -(z.y - q.y) / d, y: (z.x - q.x) / d };
    return `${dot}M${q.x + u.x * r} ${q.y + u.y * r}L${z.x + u.x * w} ${z.y + u.y * w}L${z.x - u.x * w} ${z.y - u.y * w}L${q.x - u.x * r} ${q.y - u.y * r}Z`;
  }).join("");
}

/** Points along a line as it is drawn, close enough together to tell what it runs across. */
export function trace(d: string): Pt[] {
  const out: Pt[] = [];
  for (const [, way, rest] of d.matchAll(/([MLQC])([^MLQC]*)/g)) {
    const n = rest.trim().split(/[ ,]+/).map(Number), q = [...out.slice(-1), ...Array.from({ length: n.length / 2 }, (_, i) => ({ x: n[2 * i], y: n[2 * i + 1] }))];
    const steps = way === "M" ? 0 : Math.max(1, Math.ceil(q.slice(1).reduce((s, z, i) => s + Math.hypot(z.x - q[i].x, z.y - q[i].y), 0) / 8));
    if (!steps) out.push(q[q.length - 1]);
    for (let k = 1; k <= steps; k++) { let at = q; while (at.length > 1) at = at.slice(1).map((z, i) => ({ x: at[i].x + ((z.x - at[i].x) * k) / steps, y: at[i].y + ((z.y - at[i].y) * k) / steps })); out.push(at[0]); }
  }
  return out;
}

/** A smooth line that leaves each terminal the way it faces, and goes around a box if it must. */
export function curve(a: End, b: End): string {
  const past = (e: End, other: End) => (e.via && (e.via.y < e.y ? other.y <= e.via.y : other.y >= e.via.y) ? { ...e.via, dx: 0, dy: Math.sign(e.via.y - e.y) } : null), u = past(a, b), v = past(b, a);
  const from = u ?? a, to = v ?? b, away = Math.hypot(to.x - from.x, to.y - from.y), r = 12;
  /** From a terminal to where its line goes past something, and the same backward. */
  const around = (e: End, q: End, back: boolean) => {
    const level = e.dy ? e.via!.level ?? e.y : e.y, s = Math.sign(q.x - e.x) || 1, k = Math.min(r, Math.abs(level - e.y), Math.abs(q.x - e.x) / 2);
    const legs: [Pt, Pt, Pt][] = [...(k > 0 && e.dy ? [[{ x: e.x, y: level - k * Math.sign(level - e.y) }, { x: e.x, y: level }, { x: e.x + s * k, y: level }] as [Pt, Pt, Pt]] : []), [{ x: q.x - s * r, y: level }, { x: q.x, y: level }, { x: q.x, y: level + q.dy * r }]];
    const bend = ([a, b, c]: [Pt, Pt, Pt]) => `L${a.x} ${a.y}Q${b.x} ${b.y} ${c.x} ${c.y}`;
    return back ? `${legs.reverse().map(([a, b, c]) => bend([c, b, a])).join("")}L${e.x} ${e.y}` : `M${e.x} ${e.y}${legs.map(bend).join("")}L${q.x} ${q.y}`;
  };
  const k = clamp(away * 0.42, 26, 120), middle = away < 30 ? `L${to.x} ${to.y}` : `C${from.x + from.dx * k} ${from.y + from.dy * k} ${to.x + to.dx * k} ${to.y + to.dy * k} ${to.x} ${to.y}`; // ends that meet get a straight line
  return (u ? around(a, u, false) : `M${a.x} ${a.y}`) + middle + (v ? around(b, v, true) : "");
}
