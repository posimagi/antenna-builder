// Changes to a project, as pure functions. The interface, the fixes, and the tests all go through these.

import type { Block, BlockType, Mount, Project } from "./project.ts";
import { parseTerminal, plugOf, SPECS, terminalsOf } from "./specs.ts";

const ID_BASE: Partial<Record<BlockType, string>> = { feedline: "coax", anchor: "tie" };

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

/** The terminals behind a reference: one, or both of a whole plug such as `coax.antenna`. None if there is no such thing. */
export function terminalsAt(p: Project, ref: string): string[] {
  const t = parseTerminal(ref), b = t && p.blocks.find((x) => x.id === t.block);
  if (!b) return [];
  return terminalsOf(b, p).some((x) => x.ref === ref) ? [ref] : plugOf(b, p, t.terminal) ?? [];
}
/** Whether a line goes to a terminal, or to either side of a plug. */
export const isWired = (p: Project, ref: string) => { const mine = terminalsAt(p, ref); return p.wires.some((w) => w.some((t) => mine.includes(t))); };

/** Whether a line may be drawn between two terminals. */
export function canConnect(p: Project, a: string, b: string): boolean {
  return a.split(".")[0] !== b.split(".")[0] && terminalsAt(p, a).length > 0 && terminalsAt(p, b).length > 0;
}

/** The other terminal of the same plug, with the position of the one given: 0 for the pin, 1 for the shield. */
function partner(p: Project, ref: string): { other: string; at: number } | null {
  const b = p.blocks.find((x) => ref.startsWith(`${x.id}.`)), plug = b && terminalsOf(b, p).find((x) => x.ref === ref)?.spec.plug;
  const both = plug && SPECS[b.type].family === "feed" ? plugOf(b, p, plug.id) : null;
  return both && { other: both[ref === both[0] ? 1 : 0], at: both.indexOf(ref) };
}

/**
 * Draw a line the way a person means it. A whole plug goes to another plug, or to both arms of a feedpoint, in one go. Between two feed
 * parts, connecting the pins also connects the shields, as a real plug would. A plug dropped on a single point brings its pin first, then
 * its shield.
 */
export function connect(p: Project, a: string, b: string): Project {
  if (!canConnect(p, a, b)) return p;
  const x = terminalsAt(p, a), y = terminalsAt(p, b);
  if (x.length === 2 && y.length === 2) return addLine(addLine(p, x[0], y[0]), x[1], y[1]);
  if (x.length === 1 && y.length === 1) {
    const m = partner(p, a), n = partner(p, b), next = addLine(p, a, b);
    return m && n && m.at === n.at && !isWired(p, m.other) && !isWired(p, n.other) ? addLine(next, m.other, n.other) : next;
  }
  const [pair, one] = x.length === 2 ? [x, y[0]] : [y, x[0]];
  return addLine(p, isWired(p, pair[0]) ? pair[1] : pair[0], one);
}

/** The plug a terminal belongs to, if a cable can go there. */
export function plugAt(p: Project, ref: string): { ref: string; second: boolean } | null {
  const b = p.blocks.find((x) => ref.startsWith(`${x.id}.`)), t = b && SPECS[b.type].family === "feed" ? terminalsOf(b, p).find((x) => x.ref === ref) : undefined;
  return t?.spec.plug ? { ref: `${b!.id}.${t.spec.plug.id}`, second: ref.endsWith(".shield") } : null;
}

/** The positions of the lines that make up one cable: a line between two plugs goes with the one for the other side. Any other line is alone. */
export function cableAt(p: Project, index: number): number[] {
  const [a, b] = p.wires[index] ?? ["", ""], x = plugAt(p, a), y = plugAt(p, b);
  if (!x || !y || x.second !== y.second) return [index];
  const j = p.wires.findIndex((w, k) => k !== index && [w, [w[1], w[0]]].some(([c, d]) => { const u = plugAt(p, c), v = plugAt(p, d); return u?.ref === x.ref && v?.ref === y.ref && u.second !== x.second && v.second !== y.second; }));
  return j < 0 ? [index] : [index, j].sort((m, n) => m - n);
}
