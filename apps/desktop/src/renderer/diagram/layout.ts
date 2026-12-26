// Works out where everything goes in the block diagram. Pure, so it can be tested without a screen.
// Structure is on top, seen from the side (elements on a boom are seen from above). The feed system has its own rows below.

import { type Block, type Compiled, isUpright, isWired, type Project, propText, shownTerminals, SPECS, type Terminal, type Vec3 } from "@app/core";

export interface Pt { x: number; y: number }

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
}
export interface Box { block: string; kind: "metal" | "elec"; x: number; y: number; w: number; h: number; title: string; sub: string; readings?: string[]; loose?: boolean }
export interface Pin { ref: string; terminal: string; x: number; y: number; dx: number; dy: number; open: boolean; wired: boolean; required: boolean; pair: boolean; kind: "metal" | "elec"; label: string }
export interface Line { index: number; a: Pin; b: Pin; metal: boolean }
export interface Fan { block: string; at: Pt; spread: Pt[] }
export interface Scene { width: number; height: number; ground: number; feedTop: number; bars: Bar[]; boxes: Box[]; pins: Pin[]; lines: Line[]; fans: Fan[]; tray: number | null }

export const BOX = { w: 154, h: 50, line: 16, column: 184, gap: 26 };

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
}

/** How far along a rail the point closest to `at` is, in metres. */
function reach(points: Vec3[], at: Vec3): number {
  let best = Infinity, d = 0, before = 0;
  points.slice(1).forEach((q, i) => {
    const a = points[i], n = q.map((v, k) => v - a[k]), len = Math.hypot(...n) || 1e-9;
    const t = Math.min(1, Math.max(0, n.reduce((x, v, k) => x + v * (at[k] - a[k]), 0) / (len * len))), away = Math.hypot(...n.map((v, k) => a[k] + v * t - at[k]));
    if (away < best - 1e-9) { best = away; d = before + t * len; }
    before += len;
  });
  return d;
}

export function layout(p: Project, c: Compiled, o: LayoutOptions): Scene {
  const bars: Bar[] = [], boxes: Box[] = [], pins: Pin[] = [], fans: Fan[] = [], bar = new Map<string, Bar>();
  const byId = new Map(p.blocks.map((b) => [b.id, b])), name = (b: Block) => c.names[b.id] ?? b.id;
  const placed = (b: Block) => !!c.rails[b.id], v = (b: Block, k: string) => c.values[`${b.id}.${k}`] ?? 0;
  const put = (b: Bar) => { bars.push(b); bar.set(b.block, b); return b; };
  const mountId = (b: Block) => (b.type === "wire" ? b.from?.on : b.mount?.on);
  const parent = (b: Block) => byId.get(mountId(b) ?? "");
  const root = (b: Block): Block => { const seen = new Set<string>(); let x = b; for (let q = parent(x); q && !seen.has(q.id); q = parent(x)) { seen.add(q.id); x = q; } return x; };
  const inner = p.blocks.filter((b) => placed(b) && b.type !== "feedline");

  // ---------- who is next to whom in the feed system ----------
  const isBox = (b: Block) => b.type === "transformer" || b.type === "feedline" || b.type === "transmitter" || (placed(b) && (b.type === "radials" || b.type === "counterpoise"));
  const list = p.blocks.filter(isBox), rank = new Map<string, number>();
  const joined = (a: string, b: string) => p.wires.some((w) => { const [x, z] = w.map((t) => t.split(".")[0]); return (x === a && z === b) || (x === b && z === a); });
  const seeds = list.filter((b) => b.type === "transmitter");
  let wave = seeds.length ? seeds : list.filter((b) => b.type === "feedline");
  const offset = seeds.length ? 0 : 1;
  wave.forEach((b) => rank.set(b.id, offset));
  while (wave.length) {
    const next: Block[] = [];
    for (const b of wave) for (const q of list) if (!rank.has(q.id) && joined(b.id, q.id)) { rank.set(q.id, rank.get(b.id)! + 1); next.push(q); }
    wave = next;
  }
  for (const b of list) if (!rank.has(b.id)) rank.set(b.id, { transmitter: 0, feedline: 1, transformer: 2 }[b.type as string] ?? 3);
  // ---------- where the ground-standing things go ----------
  const booms = inner.filter((b) => b.type === "boom");
  const stations = inner.filter((b) => root(b) === b && b.type !== "wire" && b.type !== "boom" && !(b.type === "radials" && parent(b)))
    .sort((a, b) => (c.places[a.id]?.[0] ?? 0) - (c.places[b.id]?.[0] ?? 0) || (c.places[b.id]?.[1] ?? 0) - (c.places[a.id]?.[1] ?? 0));
  const place = new Map(stations.map((s, i) => [s.id, i]));
  const across = (b: Block) => b.type === "element" && !isUpright(b);
  const room = o.room ?? { w: 660, h: 660 };
  const boomPx = Math.min(560, Math.max(380, booms.length > 1 ? 380 : room.w - 130));
  /** Where along a boom the thing that carries it is, from 0 to 1. */
  const hold = (b: Block) => { const n = c.rails[b.id].length; return n ? reach(c.rails[b.id].points, c.places[b.id]) / n : 0; };
  const lefts = stations.map((_, i): number => (i ? 34 : 100)), rights = stations.map((_, i): number => (i === stations.length - 1 && i ? 100 : 60));
  const free = new Map<string, 1 | -1>();
  for (const b of inner) {
    const r = place.get(root(b).id);
    if (r === undefined) continue;
    if (across(b) && parent(b)?.type !== "boom") { lefts[r] = Math.max(lefts[r], 190); rights[r] = Math.max(rights[r], 190); }
    if (b.type === "boom") { const k = hold(b); lefts[r] = Math.max(lefts[r], boomPx * k + 60); rights[r] = Math.max(rights[r], boomPx * (1 - k) + 60); }
    if (b.type === "radials") { lefts[r] = Math.max(lefts[r], 84); rights[r] = Math.max(rights[r], 90); }
    if (b.type === "element" && isUpright(b)) rights[r] = Math.max(rights[r], 150);
    if (b.type === "wire" && !b.to) {
      const used = [...free.keys()].filter((k) => root(byId.get(k)!).id === root(b).id).length, side = used % 2 ? -1 : 1;
      free.set(b.id, side);
      if (side > 0) rights[r] = Math.max(rights[r], 330); else lefts[r] = Math.max(lefts[r], 330);
    }
  }
  const linked = (i: number, j: number) => inner.some((w) => {
    if (w.type !== "wire" || !w.to) return false;
    const a = place.get(root(w).id), q = byId.get(w.to.on), b = q && place.get(root(q).id);
    return (a === i && b === j) || (a === j && b === i);
  });
  const xs: number[] = [];
  stations.forEach((_, i) => { xs.push(i ? xs[i - 1] + Math.max(rights[i - 1] + lefts[i], linked(i - 1, i) ? 430 : 0) : 26 + lefts[0]); });
  const structure = stations.length ? xs[xs.length - 1] + rights[rights.length - 1] : 0;
  const deepest = Math.max(1, ...rank.values()), columns = (deepest + 1) * BOX.column - (BOX.column - BOX.w), width = Math.max(structure, columns + 32, room.w);
  xs.forEach((x, i) => { xs[i] = x + (width - structure) / 2; });

  const results = (b: Block) => o.readings?.[b.id] ?? [], tall = (b: Block) => BOX.h + results(b).length * BOX.line;
  const stacks = new Map<number, number>();
  for (const b of list) if (!p.canvas?.[b.id]) stacks.set(rank.get(b.id)!, (stacks.get(rank.get(b.id)!) ?? 0) + tall(b) + BOX.gap);
  const riding = p.blocks.some((b) => b.type === "choke"), feedHeight = Math.max(0, ...stacks.values()) + (riding ? 10 : 0);
  const waiting = p.blocks.some((b) => !placed(b) && !rank.has(b.id) && !(b.mount && byId.has(b.mount.on)));

  /** Elements across the same spot of a mast, longest first: a fan dipole. Drawn a little apart, or only one could be seen. */
  const isAcross = (b: Block) => b.type === "element" && !isUpright(b) && parent(b)?.type !== "boom";
  const fanned = (b: Block) => inner.filter((q) => isAcross(q) && q.mount?.on === b.mount?.on && Math.abs((c.along[q.id] ?? 0) - (c.along[b.id] ?? 0)) < 0.3)
    .sort((q, z) => c.rails[z.id].length - c.rails[q.id].length);
  const tops = inner.filter((b) => !["radials", "counterpoise"].includes(b.type)).flatMap((b) => c.rails[b.id].points.map((q) => q[2]));
  const highest = Math.max(1, ...tops), pad = booms.length ? 138 : 66 + 30 * (Math.max(1, ...inner.filter(isAcross).map((b) => fanned(b).length)) - 1), least = booms.length ? 320 : 270;
  const ground = Math.min(560, Math.max(least, room.h * (width / room.w) - feedHeight - (waiting ? 110 : 0) - 78));
  const y = (h: number) => ground - Math.max(0, h) * ((ground - pad) / highest);

  // ---------- supports, then what sits on them ----------
  const shown = new Set<string>();
  const drawn = (b: Block): boolean => {
    if (shown.has(b.id) || !placed(b)) return bar.has(b.id);
    shown.add(b.id);
    const up = parent(b);
    if (up) drawn(up);
    const host = up && bar.get(up.id), d = c.along[b.id] ?? (up ? reach(c.rails[up.id].points, c.places[b.id]) : 0);
    const at = host ? along(host.pts, host.length ? d / host.length : 0) : { x: xs[place.get(root(b).id) ?? 0] ?? 60, y: y(c.places[b.id]?.[2] ?? 0) };
    const rail = c.rails[b.id], base = rail.points[0], last = rail.points[rail.points.length - 1];
    const slide = host && b.type !== "wire" ? { on: up!.id, at } : {};
    switch (b.type) {
      case "mast": case "anchor": {
        const i = place.get(b.id) ?? 0, x = xs[i], top = y(last[2]), side = i ? 1 : -1;
        put({ block: b.id, kind: b.metal === true ? "metal" : "support", pts: [{ x, y: y(base[2]) }, { x, y: top }], length: rail.length, width: b.type === "mast" ? 11 : 7, title: name(b), sub: o.show(rail.length), label: { x: x + 14 * side, y: ground - 26 }, anchor: i ? "start" : "end" });
        break;
      }
      case "boom": {
        const by = Math.min(at.y, ground - 110), x0 = at.x - boomPx * hold(b), x1 = x0 + boomPx, n = rail.length, step = [0.1, 0.25, 0.5, 1, 2, 5, 10].find((s) => n / s <= 14) ?? 20;
        put({
          block: b.id, kind: b.metal === true ? "metal" : "support", pts: [{ x: x0, y: by }, { x: x1, y: by }], length: n, width: 11, title: name(b),
          sub: `${o.show(n)}${b.metal === true ? ", metal" : ""}`, label: { x: x1, y: by + 92 }, anchor: "end", ...slide,
          ticks: Array.from({ length: Math.floor(n / step + 1e-6) + 1 }, (_, i) => ({ x: x0 + (boomPx * i * step) / n, y: by })),
        });
        break;
      }
      case "element": {
        const n = rail.length;
        if (up?.type === "boom" && host) {
          const mates = inner.filter((q) => q.type === "element" && q.mount?.on === up.id).sort((q, r) => (c.along[q.id] ?? 0) - (c.along[r.id] ?? 0));
          const half = (62 * n) / Math.max(...mates.map((q) => c.rails[q.id].length)), i = mates.indexOf(b), pxPerM = boomPx / host.length;
          const tight = mates.some((q, j) => Math.abs(j - i) === 1 && Math.abs((c.along[q.id] ?? 0) - d) * pxPerM < 104);
          const x = host.pts[0].x + d * pxPerM; // past the end of the boom is drawn past the end
          put({ block: b.id, kind: "metal", pts: [{ x, y: host.pts[0].y + half }, { x, y: host.pts[0].y - half }], length: n, width: 12, title: name(b), sub: `${o.show(n)}, at ${o.show(d)}`, label: { x, y: host.pts[0].y - half - (tight && i % 2 ? 50 : 24) }, anchor: "middle", on: up.id, at: { x, y: host.pts[0].y } });
        } else if (isUpright(b)) {
          put({ block: b.id, kind: "metal", pts: [{ x: at.x, y: y(base[2]) - 8 }, { x: at.x, y: y(last[2]) }], length: n, width: 12, title: name(b), sub: o.show(n), label: { x: at.x + 16, y: (y(base[2]) + y(last[2])) / 2 }, anchor: "start", ...slide });
        } else {
          const all = fanned(b), k = Math.max(0, all.indexOf(b)), mid = { x: at.x, y: at.y + 20 * k };
          const drop = v(b, "droop"), half = Math.max(50, (170 * n) / c.rails[all[0]?.id ?? b.id].length), dx = half * Math.cos(drop), dy = Math.min(half * Math.sin(drop), ground - mid.y - 12);
          put({ block: b.id, kind: "metal", pts: [{ x: mid.x - dx, y: mid.y + dy }, mid, { x: mid.x + dx, y: mid.y + dy }], length: n, width: 8, title: name(b), sub: o.show(n), label: { x: at.x, y: at.y - 30 - 30 * (all.length - 1 - k) }, anchor: "middle", ...slide, ...(host ? { at: mid } : {}) });
        }
        break;
      }
      case "wire": {
        const far = b.to && byId.get(b.to.on);
        if (far) drawn(far);
        const h2 = far && bar.get(far.id);
        const end = h2 ? along(h2.pts, Math.min(1, Math.max(0, h2.length ? ((last[2] - c.rails[far!.id].points[0][2]) / h2.length) : 0))) : { x: at.x + 290 * (free.get(b.id) ?? 1), y: y(last[2]) };
        const dir = Math.sign(end.x - at.x) || 1;
        const a = { x: at.x + 14 * dir, y: at.y }, z = { x: end.x - (h2 ? 14 * dir : 0), y: end.y }, mid = along([a, z], 0.5);
        const tilt = Math.sign((z.y - a.y) * dir) || 1, flat = Math.abs((z.y - a.y) / (z.x - a.x || 1)) < 0.12; // the label goes on the open side of a slope
        put({ block: b.id, kind: "metal", pts: [a, z], length: rail.length, width: 7, title: name(b), sub: o.show(rail.length) + (b.to ? `, ${o.show(v(b, "spacing"))} apart` : ""), label: flat ? { x: mid.x, y: mid.y - 32 } : { x: mid.x + 14 * tilt, y: mid.y - 22 }, anchor: flat ? "middle" : tilt > 0 ? "start" : "end" });
        break;
      }
      case "counterpoise": put({ block: b.id, kind: "metal", pts: [at, { x: at.x - 60, y: at.y + 34 }], length: rail.length, width: 5, title: "", sub: "", label: at, anchor: "end" }); break;
      case "radials": {
        const raised = b.placement === "raised", flat = b.placement === "surface", n = Math.min(24, v(b, "count")), top = host ? host.pts[0].y + (isUpright(up!) ? 8 : 0) : y(base[2]);
        fans.push({ block: b.id, at: { x: at.x, y: top }, spread: Array.from({ length: n }, (_, i) => { const t = Math.PI * (n > 1 ? i / (n - 1) : 0); return { x: at.x + 74 * Math.cos(t), y: top + (raised ? 12 : flat ? 5 : 22) * Math.sin(t) + (raised ? 4 : 1) }; }) });
        break;
      }
    }
    return true;
  };
  for (const b of inner) drawn(b);

  // ---------- the feed system ----------
  const feedTop = ground + (inner.length ? 62 : 40), used = new Map<number, number>(), start = (width - columns) / 2;
  let bottom = feedTop + 40;
  for (const b of list) {
    const r = rank.get(b.id)!, down = used.get(r) ?? 0, own = p.canvas?.[b.id], readings = results(b), h = tall(b);
    if (!own) used.set(r, down + h + BOX.gap);
    const x = own ? own[0] : start + (deepest - r) * BOX.column, by = feedTop + (own ? own[1] : down);
    const text: Record<string, () => string> = {
      transformer: () => (propText(b, "ratio") + (c.places[b.id] ? `, ${o.show(c.places[b.id][2])} up` : "")),
      feedline: () => `${propText(b, "cable")}, ${o.show(v(b, "length"))}`,
      transmitter: () => propText(b, "power"),
      radials: () => `${v(b, "count")} × ${o.show(v(b, "length"))}, ${{ buried: "buried", surface: "on ground", raised: "raised" }[propText(b, "placement")] ?? ""}`,
      counterpoise: () => o.show(v(b, "length")),
    };
    boxes.push({ block: b.id, kind: SPECS[b.type].family === "conductor" ? "metal" : "elec", x, y: by, w: BOX.w, h, title: name(b), sub: text[b.type]?.() ?? "", readings });
    bottom = Math.max(bottom, by + h);
  }

  // ---------- things on a conductor or a feedline ----------
  const riders = (hostId: string) => p.blocks.filter((b) => (b.type === "load" || b.type === "choke") && b.mount?.on === hostId).sort((a, b) => (c.along[a.id] ?? 0) - (c.along[b.id] ?? 0));
  for (const b of p.blocks) {
    if (b.type === "feedline") {
      const host = boxes.find((q) => q.block === b.id)!;
      riders(b.id).forEach((q, i) => boxes.push({ block: q.id, kind: "elec", x: host.x + 14 + i * 74, y: host.y + host.h - 1, w: 70, h: 24, title: "", sub: `${name(q)} ${o.show(c.along[q.id] ?? 0)}` }));
      if (riders(b.id).length) bottom = Math.max(bottom, host.y + host.h + 26);
    } else {
      const host = bar.get(b.id);
      if (!host) continue;
      for (const q of riders(b.id)) {
        if (!c.places[q.id]) continue;
        const at = along(host.pts, Math.min(1, Math.max(0, (c.along[q.id] ?? 0) / (host.length || 1))));
        boxes.push({ block: q.id, kind: "elec", x: at.x - 38, y: at.y - 12, w: 76, h: 24, title: "", sub: name(q), readings: results(q) });
      }
    }
  }

  // ---------- parts that aren't on anything yet ----------
  const seen = new Set([...bars.map((b) => b.block), ...boxes.map((b) => b.block), ...fans.map((f) => f.block)]);
  const loose = p.blocks.filter((b) => !seen.has(b.id));
  let tray: number | null = null;
  if (loose.length) {
    tray = bottom + 34;
    const per = Math.max(1, Math.floor((width - 40) / BOX.column));
    loose.forEach((b, i) => boxes.push({ block: b.id, kind: SPECS[b.type].family === "conductor" ? "metal" : "elec", x: 20 + (i % per) * BOX.column, y: tray! + 12 + Math.floor(i / per) * 64, w: BOX.w, h: BOX.h, title: name(b), sub: SPECS[b.type].mountsOn.length ? "drag onto a support" : "not connected", loose: true }));
    bottom = tray + 12 + Math.ceil(loose.length / per) * 64;
  }

  // ---------- terminals ----------
  const partner = (ref: string) => { const w = p.wires.find((q) => q.includes(ref)); return w && byId.get((w[0] === ref ? w[1] : w[0]).split(".")[0]); };
  const leftward = (ref: string) => { const q = partner(ref); return !!q && (q.type === "radials" || q.type === "counterpoise"); };
  const pin = (t: Terminal, ref: string, at: Pt, dx: number, dy: number, pair = t.spec.kind === "pair", required = t.spec.required) => {
    const wired = isWired(p, ref) || (ref !== t.ref && p.wires.some((w) => w.includes(t.ref)));
    pins.push({ ref, terminal: t.ref, x: at.x, y: at.y, dx, dy, wired, open: required && !wired, required, pair, kind: SPECS[byId.get(t.block)!.type].family === "conductor" ? "metal" : "elec", label: `${name(byId.get(t.block)!)}: ${ref.endsWith(".return") ? "return" : t.spec.label.toLowerCase()}` });
  };
  for (const b of p.blocks) {
    const box = boxes.find((q) => q.block === b.id), host = bar.get(b.id);
    for (const t of shownTerminals(b, p)) {
      const id = t.spec.id;
      if (box?.loose && !isWired(p, t.ref)) continue; // only lines that are already there
      if (box) {
        const top = (dx: number) => ({ x: box.x + dx, y: box.y }), mid = box.y + 26;
        if (id === "line" || id === "far" || id === "out") {
          const x = id === "out" ? box.x : box.x + box.w, out = id === "out" ? -1 : 1;
          // Open-wire line into a balun is joined side by side.
          if (p.wires.some((w) => w.some((q) => q.startsWith(`${t.ref}.`)))) [".hot", ".return"].forEach((side, i) => pin(t, t.ref + side, { x, y: mid - 9 + 18 * i }, out, 0, false));
          else pin(t, t.ref, { x, y: mid }, out, 0);
        }
        else if (id === "hub" || id === "start") pin(t, t.ref, { x: box.x + box.w, y: mid }, 1, 0);
        else if ((id === "a" || id === "b") && partner(t.ref)?.type === "feedline") pin(t, t.ref, { x: box.x, y: mid + (id === "a" ? -9 : 9) }, -1, 0); // open-wire line, from the box before
        else if (id === "a") pin(t, t.ref, top(40), 0, -1);
        else if (id === "b") pin(t, t.ref, leftward(t.ref) || !isWired(p, t.ref) ? { x: box.x, y: mid } : top(74), ...((leftward(t.ref) || !isWired(p, t.ref) ? [-1, 0] : [0, -1]) as [number, number]));
        else if (id === "near") {
          if (p.wires.some((w) => w.some((q) => q.startsWith(`${t.ref}.`)))) {
            const hot = `${t.ref}.hot`, ret = `${t.ref}.return`, side = leftward(ret) || !isWired(p, ret);
            pin(t, hot, top(40), 0, -1, false);
            pin(t, ret, side ? { x: box.x, y: mid } : top(74), side ? -1 : 0, side ? 0 : -1, false);
          } else pin(t, t.ref, { x: box.x, y: mid }, -1, 0);
        } else if (id === "shield" && (b.outside === "include" || isWired(p, t.ref))) pin(t, t.ref, { x: box.x + 30, y: box.y + box.h }, 0, 1, false, false);
        else if (box.loose) pin(t, t.ref, top(id === "end" ? 130 : 108), 0, -1);
      } else if (host) {
        const a = host.pts[0], z = host.pts[host.pts.length - 1];
        if (id === "a" || id === "b") {
          const side = id === "a" ? -1 : 1;
          if (host.on && byId.get(host.on)?.type === "boom") pin(t, t.ref, { x: a.x + 8 * side, y: a.y + 10 }, 0, 1);
          else {
            const f = along(host.pts, (c.values[`${b.id}.feed`] ?? host.length / 2) / (host.length || 1)), flat = Math.abs(z.x - a.x) > 4;
            pin(t, t.ref, flat ? { x: f.x + 11 * side, y: f.y + 14 } : { x: f.x - 13, y: f.y + 8 * side }, flat ? 0 : -1, flat ? 1 : 0);
          }
        } else if (id === "base") pin(t, t.ref, { x: a.x, y: a.y + 3 }, 0, 1);
        else if (id === "start" || id === "end") {
          const q = id === "start" ? a : z, up = Math.abs(z.x - a.x) < 4;
          pin(t, t.ref, { x: q.x, y: q.y + (up && id === "start" ? -6 : 9) }, up ? -1 : 0, up ? 0 : 1);
        }
      }
    }
  }
  const pinOf = (ref: string) => pins.find((q) => q.ref === ref) ?? pins.find((q) => q.terminal === ref);
  const lines = p.wires.flatMap((w, index) => { const a = pinOf(w[0]), b = pinOf(w[1]); return a && b ? [{ index, a, b, metal: a.kind === "metal" || b.kind === "metal" }] : []; });
  const right = Math.max(width, ...boxes.map((b) => b.x + b.w + 16), ...bars.flatMap((b) => b.pts.map((q) => q.x + 20)));
  return { width: right, height: Math.max(bottom + 18, room.h * (right / room.w)), ground, feedTop, bars, boxes, pins, lines, fans, tray };
}

/** A smooth line that leaves each terminal the way it faces. */
export function curve(a: Pick<Pin, "x" | "y" | "dx" | "dy">, b: Pick<Pin, "x" | "y" | "dx" | "dy">): string {
  const away = Math.hypot(b.x - a.x, b.y - a.y);
  if (away < 30) return `M${a.x} ${a.y}L${b.x} ${b.y}`; // ends that meet
  const k = Math.max(26, Math.min(120, away * 0.42));
  return `M${a.x} ${a.y}C${a.x + a.dx * k} ${a.y + a.dy * k} ${b.x + b.dx * k} ${b.y + b.dy * k} ${b.x} ${b.y}`;
}
