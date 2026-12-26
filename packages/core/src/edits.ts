// Changes to a project, as pure functions. The interface, the fixes, and the tests all go through these.

import type { Block, BlockType, Mount, Project } from "./project.ts";
import { parseTerminal, terminalsOf } from "./specs.ts";

const ID_BASE: Partial<Record<BlockType, string>> = { feedline: "coax", transmitter: "radio", anchor: "tie" };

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
      return next;
    }),
    wires: p.wires.filter((w) => !w.some((t) => t.split(".")[0] === id)),
  };
}

const same = (w: [string, string], a: string, b: string) => (w[0] === a && w[1] === b) || (w[0] === b && w[1] === a);

export const addLine = (p: Project, a: string, b: string): Project =>
  a === b || p.wires.some((w) => same(w, a, b)) ? p : { ...p, wires: [...p.wires, [a, b]] };

export const removeLine = (p: Project, a: string, b: string): Project => ({ ...p, wires: p.wires.filter((w) => !same(w, a, b)) });

const specFor = (p: Project, ref: string) => {
  const t = parseTerminal(ref), b = t && p.blocks.find((x) => x.id === t.block);
  const found = b && terminalsOf(b, p).find((x) => x.spec.id === t!.terminal);
  return found ? { block: b!, spec: found.spec, side: t!.side } : null;
};
export const isWired = (p: Project, ref: string) => p.wires.some((w) => w.some((t) => t === ref || t.startsWith(`${ref}.`)));

/** Whether a line may be drawn between two terminals. */
export function canConnect(p: Project, a: string, b: string): boolean {
  const x = specFor(p, a), y = specFor(p, b);
  return !!x && !!y && x.block.id !== y.block.id;
}

/**
 * Draw a line the way a person means it. Coax dropped on a center-fed element connects both sides at once. Coax dropped on
 * a single terminal connects its center conductor first, then its shield.
 */
export function connect(p: Project, a: string, b: string): Project {
  const x = specFor(p, a), y = specFor(p, b);
  if (!x || !y || x.block.id === y.block.id) return p;
  const wide = (s: typeof x) => s.spec.kind === "pair" && !s.side;
  if (wide(x) === wide(y)) return addLine(p, a, b);
  const [pair, single, singleRef] = wide(x) ? [a, y, b] : [b, x, a];
  if (single.spec.id === "a" || single.spec.id === "b") {
    return addLine(addLine(p, `${pair}.hot`, `${single.block.id}.a`), `${pair}.return`, `${single.block.id}.b`);
  }
  return addLine(p, isWired(p, `${pair}.hot`) ? `${pair}.return` : `${pair}.hot`, singleRef);
}
