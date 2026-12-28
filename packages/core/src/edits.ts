// Changes to a project, as pure functions. The interface, the fixes, and the tests all go through these.

import type { Block, BlockType, Mount, Project } from "./project.ts";
import { endIds, fedEnd, feedPlace, isMatched, plugOf, SPECS, terminalsOf, usualPlace } from "./specs.ts";
import { mateOf, shortsAt, terminalsAt } from "./wiring.ts";

const ID_BASE: Partial<Record<BlockType, string>> = { feedline: "coax" };

export function uniqueId(p: Project, type: BlockType, base = ID_BASE[type] ?? type): string {
  const used = new Set(p.blocks.map((b) => b.id));
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}${n}`)) return `${base}${n}`;
}

export type NewBlock = { type: BlockType; id?: string } & Record<string, unknown>;

export function addBlock(p: Project, b: NewBlock): { project: Project; id: string } {
  const id = b.id ?? uniqueId(p, b.type);
  return { project: { ...p, blocks: [...p.blocks, { ...b, id } as Block] }, id };
}

export const updateBlock = (p: Project, id: string, patch: Record<string, unknown>): Project => ({
  ...p,
  blocks: p.blocks.map((b) => {
    if (b.id !== id) return b;
    const next: Record<string, unknown> = { ...b, ...patch };
    for (const k in patch) if (patch[k] === undefined) delete next[k];
    return next as Block;
  }),
});

/**
 * Positions that blocks of the feed system were given by hand hold until a connection is made or broken. Then the drawing arranges itself
 * again. Where a part sits on the antenna isn't touched.
 */
export function rearranged(before: Project, after: Project): Project {
  if (!Object.keys(after.canvas ?? {}).length) return after;
  if (before.wires.length === after.wires.length && before.wires.every(([a, b]) => after.wires.some((w) => same(w, a, b)))) return after;
  const { canvas: _, ...rest } = after;
  return rest;
}

/** What a feedline goes to on a conductor: both arms of its feedpoint, or the end that is fed. */
function fedAt(b: Block, p: Project): string[] {
  const end = fedEnd(b, p);
  return plugOf(b, p, "feedpoint") ?? (end ? [`${b.id}.${endIds(b)[end === "end" ? 1 : 0]}`] : []);
}
/** The signal side of a cable, a balun, a tuner, or a radio. */
const isLive = (p: Project, ref: string) => { const m = mateOf(ref); return !!m?.plug && m.first && ["feedline", "transformer", "network", "tuner", "radio"].includes(p.blocks.find((x) => ref.startsWith(`${x.id}.`))?.type ?? ""); };

/**
 * End 1 of an element is its base once it stands upright, and end 2 is its top. So when it is turned, its lines, its feedpoint, and what sits
 * on it take the new names and stay where they are. That goes for the usual places too, which differ between the two directions.
 */
function turned(before: Project, after: Project): Project {
  let p = after;
  for (const b of after.blocks) {
    const a = before.blocks.find((x) => x.id === b.id);
    if (!a || a.type !== "element" || b.type !== "element") continue;
    const old: string[] = endIds(a), now = endIds(b);
    if (old[0] === now[0]) continue;
    const place = (t: string) => now[old.indexOf(t.trim().toLowerCase())] ?? t, line = (t: string) => (t.startsWith(`${b.id}.`) ? `${b.id}.${place(t.slice(b.id.length + 1))}` : t);
    const sits = (m: Mount): Mount => (m.on === b.id ? { ...m, at: place(m.at ?? usualPlace(a)) } : m);
    p = {
      ...p, wires: p.wires.map(([x, y]) => [line(x), line(y)]),
      blocks: p.blocks.map((x) => ({
        ...x, ...(x.mount ? { mount: sits(x.mount) } : {}), ...(x.from ? { from: sits(x.from) } : {}), ...(x.to ? { to: sits(x.to) } : {}), ...(x.via ? { via: x.via.map(sits) } : {}),
        ...(x.id === b.id && b.fed === true && (b.feed || (a.fed === true && !a.feed)) ? { feed: place(feedPlace(b.feed ? b : a)) } : {}),
      })),
    };
  }
  return p;
}

/**
 * Lines go along when a setting moves a feedpoint. At an end there is a place for the pin only, so the shield waits for a return path. Back in the
 * middle, the shield gets the second arm, and radials that it went to stay connected to the conductor. A feedpoint that is gone takes its lines
 * with it. An element whose end gets a feedline is a driven one.
 */
export function followFeed(before: Project, edited: Project): Project {
  if (before === edited) return edited;
  const after = turned(before, edited);
  let p = after;
  const at = (t: string) => p.wires.flatMap(([x, y]) => (x === t ? [y] : y === t ? [x] : []));
  for (const b of after.blocks) {
    const a = before.blocks.find((x) => x.id === b.id);
    if (!a || a.type !== b.type || (b.type !== "element" && b.type !== "wire")) continue;
    const ends = endIds(b).map((x) => `${b.id}.${x}`), then = endIds(a).map((x) => `${b.id}.${x}`), name = (t: string) => (then.includes(t) ? ends[then.indexOf(t)] : t);
    const old = fedAt(a, before).map(name), next = fedAt(b, after);
    if (old.join() === next.join()) continue;
    const was = old.length || isMatched(a, before) ? old : ends.filter((t) => at(t).some((x) => isLive(p, x))).slice(0, 1);
    const now = next.length || b.type === "element" || isMatched(b, after) ? next : was.length === 2 ? [ends[0]] : was; // a wire without a feedpoint is fed at an end
    const isRing = (t: string) => p.blocks.some((x) => x.type === "radials" && t.startsWith(`${x.id}.`));
    if (!was.length && now.length === 1) p = { ...p, wires: p.wires.filter((w) => !(w.includes(now[0]) && w.some(isRing))) }; // free for the shield
    if (!was.length || was.join() === now.join()) continue;
    const live = [...new Set(was.flatMap((t) => at(t).filter((x) => isLive(p, x))))], back = live.map((x) => mateOf(x)!.other);
    const rings = was.length === 1 && now.length !== 1 ? back.flatMap(at).filter(isRing) : [];
    const cut = (w: [string, string]) => (was.length === 2 ? w.some((t) => was.includes(t)) : w.some((t) => live.includes(t) || back.includes(t)) && (now.length !== 1 || w.includes(was[0])) && w.some((t) => !mateOf(t)));
    p = { ...p, wires: p.wires.filter((w) => !cut(w)) };
    for (const x of now.length ? live : []) p = addLine(p, x, now[0]);
    if (now.length === 2) for (const s of back) p = addLine(p, s, now[1]);
    for (const r of rings) p = addLine(p, r, was[0]);
  }
  for (const b of p.blocks) {
    if (b.type !== "element" || b.fed === true || isMatched(b, p)) continue;
    const end = endIds(b).find((x) => at(`${b.id}.${x}`).some((t) => isLive(p, t) && !hasLine(before, t, `${b.id}.${x}`)));
    if (end && before.blocks.find((x) => x.id === b.id)?.fed !== true) p = updateBlock(p, b.id, { fed: true, feed: end });
  }
  return p;
}

/** What was mounted on a removed block stays, unmounted, so that nothing the user made disappears with it. */
export function removeBlock(p: Project, id: string): Project {
  const drop = (m: Mount | undefined) => (m?.on === id ? undefined : m);
  const canvas = p.canvas && Object.fromEntries(Object.entries(p.canvas).filter(([k]) => k !== id));
  return {
    ...p,
    ...(canvas ? { canvas } : {}),
    blocks: p.blocks.filter((b) => b.id !== id).map((b) => {
      const next = { ...b };
      for (const k of ["mount", "from", "to"] as const) if (next[k] && !drop(next[k])) delete next[k];
      if (next.via) { next.via = next.via.filter(drop); if (!next.via.length) delete next.via; }
      return next;
    }),
    wires: p.wires.filter((w) => !w.some((t) => t.startsWith(`${id}.`))),
  };
}

const same = (w: [string, string], a: string, b: string) => (w[0] === a && w[1] === b) || (w[0] === b && w[1] === a);

export const addLine = (p: Project, a: string, b: string): Project =>
  a === b || p.wires.some((w) => same(w, a, b)) ? p : { ...p, wires: [...p.wires, [a, b]] };

export const removeLine = (p: Project, a: string, b: string): Project => ({ ...p, wires: p.wires.filter((w) => !same(w, a, b)) });

/** Whether a line goes to a terminal, or to either side of a plug. */
export const isWired = (p: Project, ref: string) => { const mine = terminalsAt(p, ref); return p.wires.some((w) => w.some((t) => mine.includes(t))); };

const hasLine = (p: Project, a: string, b: string) => p.wires.some((w) => same(w, a, b));

/** Whether drawing a line between two terminals or connectors would change anything. */
export const canConnect = (p: Project, a: string, b: string) => connect(p, a, b) !== p;

/**
 * Draws a line the way a person means it:
 * - A whole connector goes to another one, or to both arms of a feedpoint, in one go. That takes the place of any other lines between the two.
 * - Between two feed parts, connecting the pins also connects the shields if both are free, as a real plug would.
 * - A terminal goes to one side of another connector only, because lines to both would be a short circuit. Drawing a pin to a shield where the
 *   two connectors are already joined turns the connection over, and drawing it back to the pin turns it back.
 * - The same goes for single points, such as the end of a wire: if the shield is there already, pin and shield change places.
 * - A whole connector on a single point brings its pin first, then its shield.
 * - What would join the two sides of a connector in some other way, such as through a third part, isn't drawn at all.
 */
export function connect(p: Project, a: string, b: string): Project {
  const x = terminalsAt(p, a), y = terminalsAt(p, b);
  if (a.split(".")[0] === b.split(".")[0] || !x.length || !y.length) return p;
  const ends = [...x, ...y].flatMap((t) => [t, mateOf(t)?.other ?? t]), before = shortsAt(p, ends);
  for (const plugs of [true, false]) { const next = drawn(p, x, y, plugs); if ([...shortsAt(next, ends)].every((t) => before.has(t))) return next; }
  return p;
}

/** `plugs`: whether shields follow their pins. */
function drawn(p: Project, x: string[], y: string[], plugs: boolean): Project {
  if (x.length === 2 && y.length === 2) {
    if (hasLine(p, x[0], y[0]) && hasLine(p, x[1], y[1])) return p;
    return addLine(addLine(x.reduce((q, s) => y.reduce((r, t) => removeLine(r, s, t), q), p), x[0], y[0]), x[1], y[1]);
  }
  if (x.length !== y.length) {
    const [pair, one] = x.length === 2 ? [x, y[0]] : [y, x[0]];
    return pair.some((t) => hasLine(p, t, one)) ? p : addLine(p, isWired(p, pair[0]) ? pair[1] : pair[0], one);
  }
  const [a, b] = [x[0], y[0]], m = mateOf(a), n = mateOf(b);
  if (hasLine(p, a, b)) return p;
  if (m && n) {
    const against = ([[a, n.other], [m.other, b]] as const).filter(([s, t]) => hasLine(p, s, t)), next = addLine(against.reduce((q, [s, t]) => removeLine(q, s, t), p), a, b);
    const plugged = plugs && m.plug && n.plug && m.first && n.first && !isWired(next, m.other) && !isWired(next, n.other);
    return against.length === 2 || plugged ? addLine(next, m.other, n.other) : next;
  }
  const mate = m ?? n, [mine, point] = m ? [a, b] : [b, a];
  if (!mate || !hasLine(p, mate.other, point)) return addLine(p, a, b);
  // Only what goes to single points changes places. A cable that is on the same connector stays as it is.
  const swap = (t: string) => (t === mine ? mate.other : t === mate.other ? mine : t);
  return { ...p, wires: p.wires.map((w) => (w.some((t) => t === mine || t === mate.other) && w.some((t) => !mateOf(t)) ? [swap(w[0]), swap(w[1])] as [string, string] : w)) };
}

/** Turns a connector over: what its pin is connected to goes to its shield, and the other way around. */
export function swapSides(p: Project, ref: string): Project {
  const [a, b] = terminalsAt(p, ref), swap = (t: string) => (t === a ? b : t === b ? a : t);
  return b ? { ...p, wires: p.wires.map((w) => (w.includes(a) || w.includes(b) ? [swap(w[0]), swap(w[1])] as [string, string] : w)) } : p;
}

/** Changes the two sides of a part with each other, for one that was put in the wrong way around. */
export function turnAround(p: Project, id: string): Project {
  const swap = (t: string) => (t.startsWith(`${id}.antenna.`) ? t.replace(`${id}.antenna.`, `${id}.radio.`) : t.startsWith(`${id}.radio.`) ? t.replace(`${id}.radio.`, `${id}.antenna.`) : t);
  return { ...p, wires: p.wires.map(([a, b]) => [swap(a), swap(b)] as [string, string]) };
}

/** The plug a terminal belongs to, if a cable can go there. */
export function plugAt(p: Project, ref: string): { ref: string; second: boolean } | null {
  const b = p.blocks.find((x) => ref.startsWith(`${x.id}.`)), t = b && (SPECS[b.type].family === "feed" || b.type === "horn") ? terminalsOf(b, p).find((x) => x.ref === ref) : undefined;
  return t?.spec.plug ? { ref: `${b!.id}.${t.spec.plug.id}`, second: ref.endsWith(".shield") } : null;
}

/** The positions of the lines that make up one cable: a line between two plugs goes with the one for the other side. Any other line is alone. */
export function cableAt(p: Project, index: number): number[] {
  const [a, b] = p.wires[index] ?? ["", ""], x = plugAt(p, a), y = plugAt(p, b);
  if (!x || !y || x.second !== y.second) return [index];
  const j = p.wires.findIndex((w, k) => k !== index && [w, [w[1], w[0]]].some(([c, d]) => { const u = plugAt(p, c), v = plugAt(p, d); return u?.ref === x.ref && v?.ref === y.ref && u.second !== x.second && v.second !== y.second; }));
  return j < 0 ? [index] : [index, j].sort((m, n) => m - n);
}
