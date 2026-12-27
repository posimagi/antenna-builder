// Works out where everything goes in the block diagram. Pure, so it can be tested without a screen.
// Three areas, one above the other: the antenna seen from the side, the feedline, and the shack.
// The front of an antenna on a boom points right. Its elements would be dots from there, so they are turned a little toward the viewer.
// The feed system runs from left, the antenna, to right, the radio. Only wires and cables cross from one area to another.

import {
  type Area, areasOf, type Block, cableAt, type Compiled, frontOf, isBalanced, isBonded, isDriven, isLoop, isUpright, isWired, kindOf, type Mount, plugOf, type Project, propText, reach, shownTerminals, SPECS, terminalsOf, tiesOf,
} from "@app/core";

export interface Pt { x: number; y: number }
/** A point with the direction in which a line leaves it. */
export interface End extends Pt { dx: number; dy: number }

/** Something long that other parts can sit on: a support or a conductor. */
export interface Bar {
  block: string;
  kind: "support" | "metal";
  pts: Pt[];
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
}
export interface Pin extends End { ref: string; block: string; open: boolean; wired: boolean; required: boolean; kind: "metal" | "elec"; label: string; tag?: { text: string; x: number; y: number; anchor: "start" | "middle" | "end" };
  /** How far around it a press counts, if it is part of a connector. */
  hit?: number }
/** Two pins that belong together, drawn as one connector. Dragging it connects both. */
export interface Plug extends End { ref: string; block: string; left: number; top: number; w: number; h: number; kind: "metal" | "elec"; label: string }
export interface Line { index: number; a: End; b: End; look: "wire" | "coax" | "ladder"; metal: boolean }
export interface Fan { block: string; at: Pt; spread: Pt[]; title: string; sub: string; label: Pt; anchor: "start" | "end" }
export interface Zone { id: Area; label: string; top: number; bottom: number }
export interface Scene { width: number; height: number; ground: number; zones: Zone[]; bars: Bar[]; boxes: Box[]; pins: Pin[]; plugs: Plug[]; lines: Line[]; fans: Fan[]; tray: number | null; fronts: Fronts; /** Where the loss in the ground is written, just below the line. */ soil: { x: number; y: number; anchor: "start" | "end" } }

/** For each boom, whether its front is where distances along it grow (1) or shrink (-1). */
export type Fronts = Record<string, 1 | -1>;
/** Half of the longest element on a boom, from its middle to the far end. */
const DEPTH = { x: 34, y: -46 };

export const BOX = { w: 154, h: 50, line: 16, column: 238, gap: 22, chip: 26, beside: 104 };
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

/** Closest point of a bar to a point on screen: how far away it is, and the distance along the bar in metres. */
export function project(bar: Pick<Bar, "pts" | "length">, p: Pt): { metres: number; away: number; at: Pt } {
  let best = { metres: 0, away: Infinity, at: bar.pts[0] }, before = 0;
  const n = bar.pts.slice(1).map((q, i) => Math.hypot(q.x - bar.pts[i].x, q.y - bar.pts[i].y)), total = n.reduce((a, b) => a + b, 0) || 1;
  bar.pts.slice(1).forEach((q, i) => {
    const a = bar.pts[i], len = n[i] || 1, t = Math.min(1, Math.max(0, ((p.x - a.x) * (q.x - a.x) + (p.y - a.y) * (q.y - a.y)) / (len * len)));
    const at = { x: a.x + (q.x - a.x) * t, y: a.y + (q.y - a.y) * t }, away = Math.hypot(p.x - at.x, p.y - at.y);
    if (away < best.away) best = { metres: ((before + t * len) / total) * bar.length, away, at };
    before += len;
  });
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
}

const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
const RANK: Record<Area, number> = { antenna: 0, feedline: 1, shack: 2 };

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
  const tall = (b: Block) => Math.max(b.type === "stub" ? 72 : 0, BOX.h + (results(b).length ? results(b).length * BOX.line + 6 : 0) + (b.type === "feedline" && riders(b.id).length ? 34 : 0));
  /** What the plug of a part is connected to: its pin if it can, or its shield. */
  const mate = (b: Block, plug: string) => { const t = plugOf(b, p, plug); return t && blockAt(partner(t[0]) ?? partner(t[1])); };
  const upside = (b: Block) => (b.type === "stub" ? "across" : "antenna");
  /** Boxes of an area from left to right, each with what hangs below it. */
  const columns = (area: Area): Block[][] => {
    const all = p.blocks.filter((b) => areas.get(b.id) === area && b.type !== "choke"), stubs = all.filter((b) => b.type === "stub"), out: Block[][] = [], seen = new Set<string>();
    const inside = (b: Block | null | undefined) => (b && areas.get(b.id) === area ? b : undefined);
    const follow = (b: Block | undefined) => {
      for (let x = b; x && !seen.has(x.id) && x.type !== "stub"; x = inside(mate(x, "radio")) ?? all.find((q) => q.type !== "stub" && !seen.has(q.id) && mate(q, upside(q))?.id === x!.id)) { seen.add(x.id); out.push([x]); }
    };
    const rest = all.filter((b) => b.type !== "stub");
    for (const b of rest) if (!inside(mate(b, "antenna")) && b.type !== "radio") follow(b);
    for (const b of rest) if (b.type !== "radio") follow(b);
    for (const b of rest) follow(b);
    for (const s of stubs) { const at = mate(s, "across"), col = at && out.find((x) => x[0].id === at.id); if (col) col.push(s); else out.push([s]); }
    return out;
  };
  const rows = { feedline: columns("feedline"), shack: columns("shack") };
  /** Boxes side by side are equally tall, so that the connectors in the middle of their sides are level. Room for results is kept, so that nothing jumps when they arrive. */
  const headOf = (row: Block[][], least: number) => Math.max(least, ...row.map((col) => tall(col[0])));
  const heads = { feedline: headOf(rows.feedline, BOX.h + 2 * BOX.line + 6), shack: headOf(rows.shack, BOX.h + BOX.line + 6) };
  const rowHeight = (id: "feedline" | "shack") => Math.max(0, ...rows[id].map((col) => col.slice(1).reduce((h, b) => h + BOX.gap + tall(b), heads[id])));
  const feedHeight = rowHeight("feedline"), shackHeight = rowHeight("shack");
  const rowWidth = (row: Block[][]) => Math.max(0, row.length * BOX.column - (BOX.column - BOX.w) + ((row.at(-1)?.length ?? 0) > 1 ? BOX.beside : 0));

  // ---------- where the ground-standing things go ----------
  const booms = inner.filter((b) => b.type === "boom");
  const stations = inner.filter((b) => root(b) === b && b.type !== "wire" && b.type !== "boom" && !(b.type === "radials" && parent(b)))
    .sort((a, b) => (c.places[a.id]?.[0] ?? 0) - (c.places[b.id]?.[0] ?? 0) || (c.places[b.id]?.[1] ?? 0) - (c.places[a.id]?.[1] ?? 0));
  const place = new Map(stations.map((s, i) => [s.id, i]));
  const across = (b: Block) => b.type === "element" && !isUpright(b);
  const boomPx = Math.min(560, Math.max(380, booms.length > 1 ? 380 : room.w - 130));
  /** Where along a boom the thing that carries it is, from 0 to 1. */
  const hold = (b: Block) => { const n = c.rails[b.id].length; return n ? reach(c.rails[b.id].points, c.places[b.id]) / n : 0; };
  const fronts: Fronts = Object.fromEntries(booms.map((b) => [b.id, o.fronts?.[b.id] ?? frontOf(p, b.id, c.along, c.rails)]));
  const label = (b: Block) => 52 + 7.4 * Math.max(name(b).length, 7); // supports have their names beside them
  const lefts = stations.map((b, i): number => (i ? 34 : Math.max(100, label(b)))), rights = stations.map((b, i): number => (i ? Math.max(i === stations.length - 1 ? 100 : 60, label(b)) : 60));
  const free = new Map<string, 1 | -1>();
  for (const b of inner) {
    const r = place.get(root(b).id);
    if (r === undefined) continue;
    const more = (l: number, z: number) => { lefts[r] = Math.max(lefts[r], l); rights[r] = Math.max(rights[r], z); };
    if (across(b) && parent(b)?.type !== "boom") more(190, 190);
    if (b.type === "boom") { const k = fronts[b.id] > 0 ? hold(b) : 1 - hold(b); more(boomPx * k + 60, boomPx * (1 - k) + 74 + DEPTH.x);
      // The names of a feedpoint are to the right of it.
      for (const q of inner) if (q.mount?.on === b.id && (isDriven(q, p) || p.blocks.some((x) => x.type === "gamma" && x.mount?.on === q.id))) { const s = clamp((c.along[q.id] ?? 0) / (c.rails[b.id].length || 1), 0, 1); more(0, boomPx * ((fronts[b.id] > 0 ? s : 1 - s) - k) + 146); }
    }
    if (b.type === "radials") more(84, 215);
    if (b.type === "counterpoise") more(184, 0);
    if (b.type === "element" && isUpright(b)) more(0, 150);
    if (b.type === "wire" && !b.to) {
      const used = [...free.keys()].filter((k) => root(byId.get(k)!).id === root(b).id).length, side = used % 2 ? -1 : 1;
      free.set(b.id, side);
      more(side > 0 ? 0 : 330, side > 0 ? 330 : 0);
    }
  }
  const linked = (i: number, j: number) => inner.some((w) => {
    if (w.type !== "wire") return false;
    const stops = tiesOf(w).map((t) => { const q = byId.get(t.mount.on); return q && place.get(root(q).id); });
    return stops.some((a, k) => k > 0 && ((stops[k - 1] === i && a === j) || (stops[k - 1] === j && a === i)));
  });
  const many = stations.length > 2 ? 210 : 430, xs: number[] = [];
  stations.forEach((_, i) => { xs.push(i ? xs[i - 1] + Math.max(rights[i - 1] + lefts[i], linked(i - 1, i) ? many : 0) : 26 + lefts[0]); });
  const structure = stations.length ? xs[xs.length - 1] + rights[rights.length - 1] : 0;
  const width = Math.max(structure, rowWidth(rows.feedline) + 48, rowWidth(rows.shack) + 48, room.w);
  const slack = (width - structure) / 2, moved = clamp(shift, -slack, slack);
  xs.forEach((x, i) => { xs[i] = x + slack + moved; });
  let lean = 0;

  /** Elements across the same spot of a mast, longest first: a fan dipole. Drawn a little apart, or only one could be seen. */
  const isAcross = (b: Block) => b.type === "element" && !isUpright(b) && parent(b)?.type !== "boom";
  const fanned = (b: Block) => inner.filter((q) => isAcross(q) && q.mount?.on === b.mount?.on && Math.abs((c.along[q.id] ?? 0) - (c.along[b.id] ?? 0)) < 0.3)
    .sort((q, z) => c.rails[z.id].length - c.rails[q.id].length);
  const heights = inner.filter((b) => !["radials", "counterpoise"].includes(b.type)).flatMap((b) => c.rails[b.id].points.map((q) => q[2]));
  const highest = Math.max(1e-6, ...heights), pad = booms.length ? 162 : 74 + 30 * (Math.max(1, ...inner.filter(isAcross).map((b) => fanned(b).length)) - 1), least = booms.length ? 320 : 270;
  const isLoose = (b: Block) => areas.get(b.id) === "antenna" && !placed(b) && !(SPECS[b.type].family === "feed" && c.places[b.id]);
  const loose = p.blocks.filter(isLoose), perRow = Math.max(1, Math.floor((width - 40) / 184)), trayHeight = loose.length ? 30 + Math.ceil(loose.length / perRow) * 64 : 0;
  const under = 48, feedArea = feedHeight ? AIR.above + feedHeight + AIR.below : 60, shackArea = shackHeight ? AIR.above + shackHeight + 18 : 60;
  const ground = clamp(room.h * (width / room.w) - feedArea - shackArea - under - trayHeight, least, 760);
  const y = (h: number) => ground - Math.max(0, h) * ((ground - pad) / highest);

  // ---------- supports, then what sits on them ----------
  const shown = new Set<string>();
  /** The point of a bar that belongs to a place on what it stands for. */
  const spot = (on: string, d: number): Pt | null => { const h = bar.get(on); return h ? along(h.pts, h.length ? clamp(d / h.length, 0, 1) : 0) : null; };
  /** Moves a name up until it is clear of the ones that are already there. */
  const named: Pt[] = [], clear = (q: Pt): Pt => { for (let i = 0; i < 2 && named.some((z) => Math.abs(z.x - q.x) < 104 && Math.abs(z.y - q.y) < 27); i++) q = { x: q.x, y: q.y - 28 }; named.push(q); return q; };
  const drawn = (b: Block): boolean => {
    if (shown.has(b.id) || !placed(b)) return bar.has(b.id);
    shown.add(b.id);
    const up = parent(b);
    if (up) drawn(up);
    const host = up && bar.get(up.id), d = c.along[b.id] ?? (up && c.rails[up.id] ? reach(c.rails[up.id].points, c.places[b.id]) : 0);
    const at = host ? along(host.pts, host.length ? d / host.length : 0) : { x: xs[place.get(root(b).id) ?? 0] ?? 60, y: y(c.places[b.id]?.[2] ?? 0) };
    const rail = c.rails[b.id], base = rail.points[0], last = rail.points[rail.points.length - 1];
    const slide = host && b.type !== "wire" ? { on: up!.id, at } : {};
    switch (b.type) {
      case "mast": case "anchor": {
        const i = place.get(b.id) ?? 0, x = xs[i], top = y(last[2]), side = i ? 1 : -1, clear = inner.some((q) => q.type === "radials" && q.mount?.on === b.id) ? 58 : 36;
        put({ block: b.id, kind: b.metal === true ? "metal" : "support", pts: [{ x, y: y(base[2]) }, { x, y: top }], length: rail.length, width: b.type === "mast" ? 11 : 7, title: name(b), sub: o.show(rail.length), label: { x: x + clear * side, y: ground - 26 }, anchor: i ? "start" : "end" });
        break;
      }
      case "boom": {
        // Its name goes to the end where no feedline comes down.
        const way = fronts[b.id], share = (d: number) => (way > 0 ? d : 1 - d);
        const fedRight = inner.some((q) => q.mount?.on === b.id && isDriven(q, p) && boomPx * (1 - share((c.along[q.id] ?? 0) / (rail.length || 1))) < 130);
        const by = Math.min(at.y, ground - 110), x0 = at.x - boomPx * share(hold(b)), x1 = x0 + boomPx, n = rail.length, step = [1, 2.5, 5, 10, 20, 50, 100].map((s) => s * 10 ** (Math.floor(Math.log10(n)) - 1)).find((s) => n / s <= 14) ?? n;
        put({
          block: b.id, kind: b.metal === true ? "metal" : "support", pts: way > 0 ? [{ x: x0, y: by }, { x: x1, y: by }] : [{ x: x1, y: by }, { x: x0, y: by }], length: n, width: 11, title: name(b),
          sub: `${o.show(n)}${b.metal === true ? ", metal" : ""}`, label: { x: fedRight ? x0 : x1, y: by + 92 }, anchor: fedRight ? "start" : "end", ...slide,
          ticks: Array.from({ length: Math.floor(n / step + 1e-6) + 1 }, (_, i) => ({ x: (way > 0 ? x0 : x1) + (way * boomPx * i * step) / n, y: by })),
        });
        break;
      }
      case "element": {
        const n = rail.length, tail = propText(b, "bend") === "none" ? 0 : v(b, "bendLength"), hollow = propText(b, "folded") === "true" ? { hollow: true } : {};
        if (up?.type === "boom" && host) {
          const mates = inner.filter((q) => q.type === "element" && q.mount?.on === up.id).sort((q, r) => (c.along[q.id] ?? 0) - (c.along[r.id] ?? 0));
          const pxPerM = boomPx / host.length, way = { forward: 1, back: -1 }[propText(b, "bend")] ?? 0, span = (q: Block) => c.rails[q.id].length - (["forward", "back"].includes(propText(q, "bend")) ? 2 * v(q, "bendLength") : 0);
          const size = span(b) / Math.max(...mates.map(span)), ahead = fronts[up.id], out = Math.min(tail * pxPerM, 150) * way * ahead;
          const x = host.pts[0].x + ahead * d * pxPerM, y0 = host.pts[0].y; // past the end of the boom is drawn past the end
          // Seen with the front to the right, the end on the right-hand side of the boom is the near one.
          const level = !isUpright(b), [fx, fy] = c.rails[up.id].points.slice(-1)[0].map((q, j) => (q - c.rails[up.id].points[0][j]) * ahead), [ex, ey] = [last[0] - base[0], last[1] - base[1]];
          const starts = fx * ey - fy * ex > 0, far = level ? { x: DEPTH.x * size, y: DEPTH.y * size } : { x: 0, y: -62 * size }, s = level && !starts ? -1 : 1; // whether the element starts at its near end
          const tips = [{ x: x - far.x * s, y: y0 - far.y * s }, { x: x + far.x * s, y: y0 + far.y * s }], tail1 = (q: Pt) => (way ? [{ x: q.x + out, y: q.y }] : []);
          put({ block: b.id, kind: "metal", ...hollow, pts: [...tail1(tips[0]), ...tips, ...tail1(tips[1])], length: n, width: 12, ...(level ? { near: starts ? "start" as const : "end" as const } : {}), title: name(b), sub: `${o.show(n)}, at ${o.show(d)}`, label: clear({ x: x + far.x, y: y0 + far.y - 24 }), anchor: "middle", on: up.id, at: { x, y: y0 } });
        } else if (isUpright(b)) {
          const rod = p.blocks.some((q) => q.type === "gamma" && q.mount?.on === b.id); // it has its name on the right
          put({ block: b.id, kind: "metal", ...hollow, pts: [{ x: at.x, y: y(base[2]) - 8 }, { x: at.x, y: y(last[2]) }], length: n, width: 12, title: name(b), sub: o.show(n), label: { x: at.x + (rod ? -16 : 16), y: (y(base[2]) + y(last[2])) / 2 }, anchor: rod ? "end" : "start", ...slide });
        } else {
          const all = fanned(b), k = Math.max(0, all.indexOf(b)), mid = { x: at.x, y: at.y + 42 * k }, hang = { down: 26, up: -26 }[propText(b, "bend")] ?? 0;
          const drop = v(b, "droop"), half = Math.max(50, (170 * n) / c.rails[all[0]?.id ?? b.id].length), dx = half * Math.cos(drop), dy = Math.min(half * Math.sin(drop), ground - mid.y - 12);
          put({ block: b.id, kind: "metal", ...hollow, pts: [...(hang ? [{ x: mid.x - dx, y: mid.y + dy + hang }] : []), { x: mid.x - dx, y: mid.y + dy }, mid, { x: mid.x + dx, y: mid.y + dy }, ...(hang ? [{ x: mid.x + dx, y: mid.y + dy + hang }] : [])], length: n, width: hollow.hollow ? 10 : 8, title: name(b), sub: o.show(n), label: { x: at.x, y: at.y - 30 - 30 * (all.length - 1 - k) }, anchor: "middle", ...slide, ...(host ? { at: mid } : {}) });
        }
        break;
      }
      case "wire": {
        const place = (m: Mount, key: string, i: number): { at: Pt; tied: boolean } | null => {
          const q = byId.get(m.on), point = rail.points[i];
          if (q && q.id !== b.id) drawn(q);
          const d = c.ties.find((t) => t.block === b.id && t.key === key)?.d ?? (q && c.rails[q.id] && point ? reach(c.rails[q.id].points, point) : 0), s = q && spot(q.id, d);
          return s ? { at: s, tied: true } : point ? { at: { x: at.x + 130 * i * (free.get(b.id) ?? 1), y: y(point[2]) }, tied: true } : null;
        };
        const stops = [{ at, tied: true }, ...tiesOf(b).slice(1).filter(({ key }) => key !== "to" || !isLoop(b)).flatMap(({ key, mount }, i) => place(mount, key, i + 1) ?? [])];
        if (!b.to) stops.push({ at: { x: stops[stops.length - 1].at.x + 290 * (free.get(b.id) ?? 1), y: y(last[2]) }, tied: false });
        const loop = isLoop(b), pts = stops.map((s, i): Pt => {
          if (loop) return s.at;
          const next = stops[i ? i - 1 : 1]?.at ?? s.at, joined = isBonded(b, p, i ? "far" : "near"), off = (i === 0 || i === stops.length - 1) && s.tied && !joined ? 14 * Math.sign(next.x - s.at.x) : 0; // the ends stop just short of what holds them
          return { x: s.at.x + off, y: s.at.y };
        });
        if (loop) { const to = (q: Pt) => (PAIR.gap / 2) * (Math.sign(q.x - at.x) || 1); pts[0] = { x: at.x + to(pts[1] ?? at), y: at.y }; pts.push({ x: at.x + to(pts[pts.length - 1]), y: at.y }); }
        const a = pts[0], z = pts[1] ?? a, mid = along([a, z], 0.5), dir = Math.sign(z.x - a.x) || 1;
        const tilt = Math.sign((z.y - a.y) * dir) || 1, flat = Math.abs((z.y - a.y) / (z.x - a.x || 1)) < 0.12; // the label goes on the open side of a slope
        const label = loop ? { x: (Math.min(...pts.map((q) => q.x)) + Math.max(...pts.map((q) => q.x))) / 2 + 30, y: (Math.min(...pts.map((q) => q.y)) + Math.max(...pts.map((q) => q.y))) / 2 } : flat ? { x: mid.x, y: mid.y - 32 } : { x: mid.x + 14 * tilt, y: mid.y - 22 };
        put({ block: b.id, kind: "metal", pts, length: rail.length, width: 7, title: name(b), sub: o.show(rail.length) + (b.to && !loop && !b.via ? `, ${o.show(v(b, "spacing"))} apart` : ""), label, anchor: loop ? "start" : flat ? "middle" : tilt > 0 ? "start" : "end" });
        break;
      }
      case "counterpoise": put({ block: b.id, kind: "metal", pts: [{ x: at.x - PAIR.gap, y: at.y }, { x: at.x - PAIR.gap - 60, y: at.y + 34 }], length: rail.length, width: 5, title: name(b), sub: o.show(v(b, "length")), label: { x: at.x - PAIR.gap - 42, y: at.y + 58 }, anchor: "end" }); break;
      case "radials": {
        const how = propText(b, "placement"), n = Math.min(24, v(b, "count")), top = host ? at.y + (isUpright(up!) && d < c.rails[up!.id].length / 2 ? 8 : 0) : y(base[2]), twin = fans.filter((f) => f.at.x === at.x && Math.abs(f.at.y - top) < 30).length;
        fans.push({
          block: b.id, at: { x: at.x, y: top }, title: name(b), sub: `${v(b, "count")} × ${o.show(v(b, "length"))}, ${{ buried: "buried", surface: "on ground", raised: "raised" }[how] ?? ""}`, label: { x: at.x + 84, y: top + (how === "raised" ? -2 : 16) + 32 * twin }, anchor: "start",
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
    pins.push({ ref, block: b.id, ...at, wired, required, open: required && !wired, kind: SPECS[b.type].family === "conductor" ? "metal" : "elec", label: `${name(b)}: ${t.spec.label.toLowerCase()}`, ...(tag ? { tag } : {}) });
  };
  /**
   * Both sides of a plug, with their names. The side that is wired to something on the right goes on the right, so that lines don't cross.
   * If they lead to two places that are farther apart, such as a wire and its radials, they move apart too, so that both lines run straight.
   */
  const plug = (b: Block, id: string, at: End, tags = true, kind: "metal" | "elec" = "elec") => {
    const refs = plugOf(b, p, id);
    if (!refs) return;
    const flat = at.dy !== 0, terms = terminalsOf(b, p), where = refs.map((r) => pins.find((q) => q.ref === partner(r))), flip = flat && !!where[0] && !!where[1] && where[0].x > where[1].x + 4;
    const gap = flat && where[0] && where[1] ? clamp(Math.abs(where[0].x - where[1].x), PAIR.gap, PAIR.widest) : PAIR.gap;
    (flip ? [refs[1], refs[0]] : refs).forEach((ref, i) => {
      const s = i ? 1 : -1, x = at.x + (flat ? (s * gap) / 2 : 0), py = at.y + (flat ? 0 : (s * gap) / 2), text = terms.find((t) => t.ref === ref)!.spec.short;
      const tag: Pin["tag"] = flat ? { text, x: x + 13 * s, y: py + (at.dy < 0 ? -6 : 14), anchor: s < 0 ? "end" : "start" } : { text, x: x + 8 * at.dx, y: py + (s < 0 ? -11 : 19), anchor: at.dx < 0 ? "end" : "start" };
      pin(ref, { x, y: py, dx: at.dx, dy: at.dy }, tags ? tag : undefined);
    });
    addPlug(b, id, refs, at, kind);
  };
  const addPlug = (b: Block, id: string, refs: [string, string], at: Pick<End, "dx" | "dy">, kind: "metal" | "elec") => {
    const [q, r] = refs.map((x) => pins.find((z) => z.ref === x));
    if (!q || !r) return;
    const left = Math.min(q.x, r.x) - PAIR.r, top = Math.min(q.y, r.y) - PAIR.r, w = Math.abs(q.x - r.x) + 2 * PAIR.r, h = Math.abs(q.y - r.y) + 2 * PAIR.r;
    q.hit = r.hit = Math.min(PAIR.r, Math.hypot(q.x - r.x, q.y - r.y) / 2 - 6); // leaves at least 12 in the middle, for both at once
    plugs.push({ ref: `${b.id}.${id}`, block: b.id, x: left + w / 2, y: top + h / 2, dx: at.dx, dy: at.dy, left, top, w, h, kind, label: `${name(b)}: ${terminalsOf(b, p).find((t) => t.ref === refs[0])!.spec.plug!.label.toLowerCase()}` });
  };

  /** The names of two terminals, both on the right of them, because the near half of an element is on the left. */
  const both = (b: Block, last: boolean, x: number, y: number): Pin["tag"] => (last ? { text: terminalsOf(b, p).filter((t) => t.spec.plug).map((t) => t.spec.short).join(", "), x: x + 14, y: y + 5, anchor: "start" } : undefined);

  // Conductors first, because boxes line up with them.
  for (const b of inner) {
    const host = bar.get(b.id), fan = fans.find((f) => f.block === b.id);
    for (const t of shownTerminals(b, p)) {
      const id = t.spec.id;
      if (fan) {
        const side = parent(b) && isUpright(parent(b)!) && parent(b)!.type === "element" ? 1 : -1;
        pin(t.ref, { x: fan.at.x + PAIR.gap * side, y: fan.at.y + 5, dx: 0, dy: 1 }, { text: t.spec.short, x: fan.at.x + (PAIR.gap + 11) * side, y: fan.at.y + 22, anchor: side > 0 ? "start" : "end" });
      }
      if (!host) continue;
      const a = host.pts[0], z = host.pts[host.pts.length - 1], upright = Math.abs(z.x - a.x) < 4 && host.pts.length === 2;
      if (id === "arm1" || id === "arm2") {
        const side = id === "arm1" ? -1 : 1, tag = (x: number, y: number, s = side): Pin["tag"] => ({ text: t.spec.short, x: x + 14 * s, y: y + 5, anchor: s < 0 ? "end" : "start" });
        if (host.on && byId.get(host.on)?.type === "boom") {
          const next = Math.min(...bars.filter((q) => q.on === host.on && q.at!.x > host.at!.x + 1).map((q) => q.at!.x - host.at!.x)), half = (host.near ? clamp(next - 38, 22, PAIR.gap) : PAIR.gap) / 2; // short of the next element
          const x = host.at!.x + (host.near ? 6 + half : 0) + half * side, y = host.at!.y + 21; pin(t.ref, { x, y, dx: 0, dy: 1 }, host.near ? both(b, side > 0, x, y) : tag(x, y)); // to the right of the near half
        }
        else {
          const f = along(host.pts, (c.values[`${b.id}.feed`] ?? host.length / 2) / (host.length || 1));
          const half = PAIR.gap / 2; // beside the conductor, clear of the handle that it is dragged by
          if (upright) pin(t.ref, { x: f.x - 18, y: f.y - half * side, dx: -1, dy: 0 }, tag(f.x - 18, f.y - half * side, -1));
          else pin(t.ref, { x: f.x + half * side, y: f.y + 21, dx: 0, dy: 1 }, tag(f.x + half * side, f.y + 21));
        }
      } else {
        const first = ["base", "end1", "near"].includes(id), q = first ? a : z, base = id === "base", tag = base ? { text: t.spec.short, x: q.x - 12, y: q.y + 12, anchor: "end" as const } : undefined;
        if (isLoop(b)) pin(t.ref, { x: q.x, y: q.y + 8, dx: 0, dy: 1 }, { text: t.spec.short, x: q.x + 12 * (first === a.x < z.x ? -1 : 1), y: q.y + 13, anchor: first === a.x < z.x ? "end" : "start" });
        else if (base) pin(t.ref, { x: q.x, y: q.y + 5, dx: 0, dy: 1 }, tag);
        else pin(t.ref, { x: q.x, y: q.y + (upright ? 0 : 9), dx: upright ? -1 : 0, dy: upright ? 0 : 1 });
      }
    }
    const arms = plugOf(b, p, "feedpoint");
    if (arms && host) addPlug(b, "feedpoint", arms, pins.find((q) => q.ref === arms[0]) ?? { dx: 0, dy: 1 }, "metal");
  }

  // ---------- things on a conductor or at a feedpoint ----------
  const chip = (q: Block, x: number, at: number, w = 76, h = BOX.chip) => boxes.push({ block: q.id, kind: "elec", x, y: at, w, h, title: "", sub: name(q), readings: results(q), top: 0, chip: true });
  for (const b of p.blocks) {
    if (areas.get(b.id) !== "antenna" || SPECS[b.type].family !== "feed" || isLoose(b)) continue;
    if (b.type === "load") {
      const at = b.mount && spot(b.mount.on, c.along[b.id] ?? 0);
      const host = at && byId.get(b.mount!.on)!, h = host && bar.get(host.id);
      if (!at || !host || !h) continue;
      // On a driven element of a beam it goes beside it, clear of the feedpoint.
      if (h.on && byId.get(h.on)?.type === "boom" && isDriven(host, p)) { const side = at.y < h.at!.y ? -1 : 1; chip(b, at.x - 84, h.at!.y + side * Math.max(44, Math.abs(at.y - h.at!.y)) - 13); }
      else chip(b, at.x - 38, at.y - 13);
    } else if (b.type === "gamma") {
      const host = b.mount && bar.get(b.mount.on), at = b.mount && spot(b.mount.on, c.along[b.id] ?? 0);
      if (!host || !at) continue;
      const step = along(host.pts, clamp(((c.along[b.id] ?? 0) + host.length * 0.02) / (host.length || 1), 0, 1)), n = Math.hypot(step.x - at.x, step.y - at.y) || 1, u = { x: (step.x - at.x) / n, y: (step.y - at.y) / n };
      const beside = Math.sign(-u.y) || 1, off = host.near ? { x: -u.y * 26 * beside, y: u.x * 26 * beside } : Math.abs(u.y) > 0.5 ? { x: PAIR.gap - 4, y: 0 } : { x: 0, y: 18 }, total = host.pts.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - host.pts[i].x, q.y - host.pts[i].y), 0);
      const long = clamp((v(b, "length") / (host.length || 1)) * total, host.near ? 34 : 60, total * 0.45), to = (k: number, side = 1): Pt => ({ x: at.x + u.x * k + off.x * side, y: at.y + u.y * k + off.y * side }), tee = kindOf(b) === "tee";
      // On an element at a slant, both terminals go to the right of its near half, side by side.
      const slant = !!host.near, left = { x: at.x + (tee ? 14 : 5), y: at.y + (tee ? 28 : 21) }, right = { x: left.x + PAIR.gap, y: left.y }, gap = slant ? 14 : 8, half = PAIR.gap / 2;
      const pts = [...(tee ? [to(-long, 0), to(-long), to(-gap), ...(slant ? [left] : [])] : []), ...(slant ? [right] : []), ...(tee ? [to(gap)] : slant ? [] : [to(off.x ? 0 : half)]), to(long), to(long, 0)], tip = slant && tee && u.y > 0 ? to(-long) : to(long);
      const series = v(b, "series"), sub = [o.show(v(b, "length")), ...(series ? [`${+(series * 1e12).toPrecision(3)} pF`] : [])].join(", ");
      put({ block: b.id, kind: "metal", pts, length: v(b, "length"), width: 4, title: name(b), sub, label: slant ? { x: tip.x + 14, y: tip.y - 14 } : off.x ? { x: tip.x + 12, y: tip.y - (Math.abs(tip.y - at.y) < 60 ? 6 : -16) } : { x: tip.x + 10, y: tip.y + 20 }, anchor: "start" });
      const [rod, element] = plugOf(b, p, "radio")!, tag = (q: Pt, text: string, s: number): Pin["tag"] => ({ text, x: q.x + 14 * s, y: q.y + 5, anchor: s < 0 ? "end" : "start" }), names = terminalsOf(b, p).map((t) => t.spec.short);
      if (slant) {
        pin(element, { ...left, dx: 0, dy: 1 });
        pin(rod, { ...right, dx: 0, dy: 1 }, { text: `${names[1]}, ${names[0]}`, x: right.x + 14, y: right.y + 5, anchor: "start" });
      } else if (off.x && tee) { // on the rods beside something upright
        pin(rod, { ...to(half), dx: 1, dy: 0 }, tag(to(half), names[0], 1));
        pin(element, { ...to(-half), dx: 1, dy: 0 }, tag(to(-half), names[1], 1));
      } else {
        const under = off.x ? 14 : 4, side = off.x ? 1 : Math.sign(u.x) || 1, a = off.x ? to(0) : to(half), z = off.x ? { x: a.x - PAIR.gap, y: a.y } : to(-half), first = { x: a.x, y: a.y + under }, second = { x: z.x, y: z.y + under };
        const low = off.x ? 0 : 10; // clear of the rod
        pin(rod, { ...first, dx: 0, dy: 1 }, tag({ x: first.x, y: first.y + low }, names[0], side));
        pin(element, { ...second, dx: 0, dy: 1 }, tag({ x: second.x, y: second.y + low }, names[1], -side));
      }
      addPlug(b, "radio", [rod, element], off.x && tee && !slant ? { dx: 1, dy: 0 } : { dx: 0, dy: 1 }, "elec");
    }
  }
  for (const b of p.blocks.filter((q) => q.type === "stub" && areas.get(q.id) === "antenna")) { // below the feedpoint it goes across, and to the right of its lines
    const refs = plugOf(b, p, "across")!, near = pins.find((q) => q.ref === partner(refs[0])) ?? pins.find((q) => q.ref === partner(refs[1])) ?? pins.find((q) => q.ref.endsWith(".arm2"));
    const twins = boxes.filter((q) => q.chip && byId.get(q.block)?.type === "stub").length, w = 92, h = 36, most = ground + under - h - 4;
    const x = Math.min(near ? Math.max(...pins.filter((q) => q.block === near.block).map((q) => q.x)) + 26 : width, width - w - 18), y0 = Math.min(near ? near.y + 62 + 54 * twins : ground - 70, most);
    chip(b, x, y0, w, h);
    plug(b, "across", { x: x + w / 2, y: y0, dx: 0, dy: -1 }, false);
  }

  // ---------- parts that aren't on anything yet ----------
  let bottom = ground + under;
  const tray = loose.length ? bottom + 8 : null;
  loose.forEach((b, i) => {
    const box = { block: b.id, kind: SPECS[b.type].family === "feed" ? "elec" as const : "metal" as const, x: 20 + (i % perRow) * 184, y: tray! + 12 + Math.floor(i / perRow) * 64, w: BOX.w, h: BOX.h, title: name(b), sub: "drag onto a support", top: 0, loose: true };
    if (b.type === "gamma" || b.type === "load") box.sub = "drag onto a conductor";
    boxes.push(box);
    terminalsOf(b, p).filter((t) => isWired(p, t.ref)).forEach((t, k, all) => pin(t.ref, { x: box.x + box.w / 2 + PAIR.gap * (k - (all.length - 1) / 2), y: box.y + box.h, dx: 0, dy: 1 })); // only lines that are already there
    for (const id of new Set(terminalsOf(b, p).flatMap((t) => t.spec.plug?.id ?? []))) addPlug(b, id, plugOf(b, p, id)!, { dx: 0, dy: 1 }, box.kind);
  });
  bottom += trayHeight;
  const zones: Zone[] = [{ id: "antenna", label: "Antenna", top: 0, bottom }];

  // ---------- the feedline and the shack ----------
  const text: Partial<Record<Block["type"], (b: Block) => string>> = {
    transformer: (b) => propText(b, "ratio") + (c.places[b.id] ? `, ${o.show(c.places[b.id][2])} up` : ""),
    feedline: (b) => `${propText(b, "cable")}, ${o.show(v(b, "length"))}`,
    network: (b) => `${+(v(b, "inductance") * 1e6).toPrecision(3)} µH, ${+(v(b, "capacitance") * 1e12).toPrecision(3)} pF`,
    stub: (b) => `${propText(b, "cable")}, ${o.show(v(b, "length"))}`,
    tuner: (b) => (b.place === "remote" ? "at the antenna" : "in the shack"),
    radio: (b) => propText(b, "power"),
  };
  const draw = (id: "feedline" | "shack", label: string, height: number) => {
    const row = rows[id], top = bottom, y0 = top + AIR.above, wide = rowWidth(row);
    // The first box hangs right below what it is connected to, so that its cable runs straight down.
    const above = row[0] && (() => { const refs = plugOf(row[0][0], p, upside(row[0][0])); const hits = (refs ?? []).flatMap((r) => pins.find((q) => q.ref === partner(r)) ?? []); return hits.length ? hits.reduce((s, q) => s + q.x, 0) / hits.length : null; })();
    const wish = above === null || above === undefined ? (width - wide) / 2 : above - BOX.w / 2, room = Math.max(24, width - wide - 24);
    // From left to right, unless there is much less room on the right.
    const plain = clamp(wish, 24, room), mirrored = clamp(wish, 24 + wide - BOX.w, Math.max(24 + wide - BOX.w, width - 24 - BOX.w));
    const miss = (low: number, high: number) => Math.max(0, Math.abs(clamp(wish - moved, low, high) - (wish - moved)) - slack); // as far as the antenna can't be moved
    const back = row.length > 1 && miss(24, room) > miss(24 + wide - BOX.w, Math.max(24 + wide - BOX.w, width - 24 - BOX.w)) + 60;
    const x0 = back ? mirrored : plain, step = back ? -BOX.column : BOX.column;
    if (id === "feedline" && above !== null && above !== undefined && !p.canvas?.[row[0][0].id]) lean = wish - x0;
    let low = row.length ? y0 + height : top + 60 - AIR.below;
    row.forEach((col, i) => {
      let down = 0;
      for (const b of col) {
        const own = p.canvas?.[b.id], h = b === col[0] ? heads[id] : tall(b), by = own ? y0 + own[1] : y0 + down, chokes = b.type === "feedline" ? riders(b.id) : [];
        let x = own ? own[0] : x0 + i * step;
        if (!own) down += h + BOX.gap;
        if (b !== col[0] && !own) x += BOX.beside; // beside the cable that goes down
        boxes.push({ block: b.id, kind: "elec", x, y: by, w: BOX.w, h, title: name(b), sub: text[b.type]?.(b) ?? "", readings: results(b), top: y0 });
        const w = Math.min(100, (BOX.w - 28) / Math.max(1, chokes.length));
        chokes.forEach((q, k) => boxes.push({ block: q.id, kind: "elec", x: x + 14 + k * w, y: by + h - 38, w: w - 4, h: 24, title: "", sub: chokes.length > 1 ? o.show(c.along[q.id] ?? 0) : `${name(q)} ${o.show(c.along[q.id] ?? 0)}`, top: 0, chip: true }));
        low = Math.max(low, by + h);
      }
    });
    bottom = low + (id === "shack" ? 18 : AIR.below);
    zones.push({ id, label, top, bottom });
    for (const col of row) for (const b of col) {
      const box = boxes.find((q) => q.block === b.id)!;
      for (const side of [upside(b), "radio"]) {
        if (!plugOf(b, p, side)) continue;
        const to = mate(b, side), far = to && RANK[areas.get(to.id)!] - RANK[id], inward = (side === "radio") === !back ? 1 : -1;
        const way = far === undefined || far === null ? (side === "radio" ? (id === "feedline" ? 1 : 0) : -1) : Math.sign(far); // up, sideways, or down
        plug(b, side, way ? { x: box.x + box.w / 2, y: way < 0 ? box.y : box.y + box.h, dx: 0, dy: way } : { x: inward > 0 ? box.x + box.w : box.x, y: box.y + box.h / 2, dx: inward, dy: 0 }, b.type !== "stub"); // the sides of a stub are the same
      }
    }
  };
  draw("feedline", "Feedline", feedHeight);
  draw("shack", "Shack", shackHeight);
  // The name of the first mast changes sides if lines come down over it.
  for (const b of bars) {
    const first = b.kind === "support" || byId.get(b.block)?.type === "mast" ? stations[0]?.id === b.block : false, box = first && rows.feedline[0] && boxes.find((q) => q.block === rows.feedline[0][0].id);
    if (!box || b.pts.length !== 2 || Math.abs(b.pts[0].x - b.pts[1].x) > 1) continue;
    const lands = box.x + box.w / 2, leaves = pins.filter((q) => q.wired && q.dy > 0 && q.y < ground && q.block !== b.block).map((q) => q.x), x = b.pts[0].x;
    if (((lands < x - 16 && leaves.some((q) => Math.abs(q - lands) > PAIR.widest / 2 + 4)) || (lands < x - 10 && lands > x - 130)) && xs.length === 1) { b.label = { x: x + (x - b.label.x), y: b.label.y }; b.anchor = "start"; }
  }
  // Chokes that aren't on a feedline yet
  p.blocks.filter((b) => b.type === "choke" && !boxes.some((q) => q.block === b.id)).forEach((b, i) => {
    const z = zones[1];
    boxes.push({ block: b.id, kind: "elec", x: width - BOX.w - 24 - i * 20, y: z.top + AIR.above + i * 20, w: BOX.w, h: BOX.h, title: name(b), sub: "drag onto a feedline", top: 0, loose: true });
  });

  // ---------- lines ----------
  const lines = p.wires.flatMap(([a, b], index): Line[] => {
    const q = pins.find((x) => x.ref === a), r = pins.find((x) => x.ref === b), pair = cableAt(p, index);
    if (!q || !r) return [];
    const ends = [a, b].map((ref) => plugs.find((x) => ref.startsWith(`${x.ref}.`)));
    if (pair.length === 2 && ends[0] && ends[1]) {
      return pair[0] !== index ? [] : [{ index, a: ends[0], b: ends[1], look: [a, b].some((ref) => { const x = blockAt(ref)!; return x.type === "feedline" && isBalanced(x); }) ? "ladder" : "coax", metal: false }];
    }
    return [{ index, a: q, b: r, look: "wire", metal: q.kind === "metal" || r.kind === "metal" }];
  });
  const right = Math.max(width, ...boxes.map((b) => b.x + b.w + 16), ...bars.flatMap((b) => b.pts.map((q) => q.x + 20)));
  const low = Math.max(bottom, ...boxes.map((b) => b.y + b.h + 18)), height = Math.max(low, room.h * (right / room.w));
  zones[2].bottom = height;
  // The ground's loss goes to the left, or to the right if radials or lines are in the way there.
  const wide = 172, blocked = (from: number, to: number) => fans.some((f) => f.at.y > ground - 12 && f.at.x - 80 < to && f.label.x + 7 * Math.max(f.title.length, f.sub.length) > from)
    || lines.some((l) => Math.min(l.a.y, l.b.y) < ground + 24 && Math.max(l.a.y, l.b.y) > ground && Math.min(l.a.x, l.b.x) - 8 < to && Math.max(l.a.x, l.b.x) + 8 > from)
    || boxes.some((b) => b.y < ground + 24 && b.y + b.h > ground && b.x < to && b.x + b.w > from);
  const soil: Scene["soil"] = blocked(14, 14 + wide) && !blocked(right - 14 - wide, right - 14) ? { x: right - 14, y: ground + 18, anchor: "end" } : { x: 14, y: ground + 18, anchor: "start" };
  return { scene: { width: right, height, ground, zones, bars, boxes, pins, plugs, lines, fans, tray, fronts, soil }, lean };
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

/** A smooth line that leaves each terminal the way it faces. */
export function curve(a: End, b: End): string {
  const away = Math.hypot(b.x - a.x, b.y - a.y);
  if (away < 30) return `M${a.x} ${a.y}L${b.x} ${b.y}`; // ends that meet
  const k = clamp(away * 0.42, 26, 120);
  return `M${a.x} ${a.y}C${a.x + a.dx * k} ${a.y + a.dy * k} ${b.x + b.dx * k} ${b.y + b.dy * k} ${b.x} ${b.y}`;
}
