// What the lines between terminals join, and which way around the parts of the feed system are. Drawing a line and calculating both ask here.

import type { Block, Project } from "./project.ts";
import { isDriven, parseTerminal, plugOf, propText, terminalsOf } from "./specs.ts";

/** Points that are joined to each other. Each group goes by one of its points. */
export class Groups {
  private up = new Map<string, string>();
  find(point: string): string {
    let root = point;
    for (let u = this.up.get(root); u !== undefined && u !== root; u = this.up.get(root)) root = u;
    while (point !== root) { const u = this.up.get(point)!; this.up.set(point, root); point = u; } // the next time is quick
    return root;
  }
  join(a: string, b: string) { const x = this.find(a), y = this.find(b); this.up.set(x, x); this.up.set(y, x); }
  /** Every point that was ever joined to something. */
  points() { return [...this.up.keys()]; }
}

/** The terminals behind a reference: one, or both of a whole plug such as `coax.antenna`. None if there is no such thing. */
export function terminalsAt(p: Project, ref: string): string[] {
  const t = parseTerminal(ref), b = t && p.blocks.find((x) => x.id === t.block);
  if (!b) return [];
  return terminalsOf(b, p).some((x) => x.ref === ref) ? [ref] : plugOf(b, p, t.terminal) ?? [];
}

/** The two sides of a network, a tuner, or an unun share one point, which is what their coax shields are connected to. */
export const sharesReturn = (b: Block) => b.type === "network" || b.type === "tuner" || (b.type === "transformer" && propText(b, "kind") === "unun");

/** The other terminal of the same connector or feedpoint, whether this is the one for the signal, and whether it is a connector that a plug goes into. */
export function mateOf(ref: string): { other: string; first: boolean; plug: boolean } | null {
  const m = /^(.*\.)(pin|shield|arm1|arm2)$/.exec(ref);
  if (!m) return null;
  const other = { pin: "shield", shield: "pin", arm1: "arm2", arm2: "arm1" }[m[2]]!;
  return { other: m[1] + other, first: m[2] === "pin" || m[2] === "arm1", plug: !m[2].startsWith("arm") };
}

const known = new WeakMap<Project["wires"], Map<string, string[]>>();
/** What each terminal has lines to. Kept for as long as the lines stay the same, because lists of what can be connected ask very often. */
function neighbors({ wires }: Project): Map<string, string[]> {
  let out = known.get(wires);
  if (!out) {
    known.set(wires, out = new Map());
    for (const [a, b] of wires) for (const [x, y] of [[a, b], [b, a]]) { const list = out.get(x); if (list) list.push(y); else out.set(x, [y]); }
  }
  return out;
}

/** What the lines at a terminal go to. */
export const linesTo = (p: Project, ref: string): readonly string[] => neighbors(p).get(ref) ?? [];

/** Every terminal that lines join to this one. */
function joinedTo(p: Project, ref: string): Set<string> {
  const all = new Set([ref]), near = neighbors(p); // what is added while this runs is visited, too
  for (const t of all) {
    for (const to of near.get(t) ?? []) all.add(to);
    const m = /^([^.]+)\.(antenna|radio)\.shield$/.exec(t), b = m && p.blocks.find((x) => x.id === m[1]);
    if (b && sharesReturn(b)) all.add(`${b.id}.${m![2] === "antenna" ? "radio" : "antenna"}.shield`);
  }
  return all;
}
/** Whether this belongs to radials that are connected to other radials and to nothing else, as two sets for two bands are at first. */
export function onlyRadials(p: Project, ref: string): boolean {
  const all = [...joinedTo(p, ref)];
  return all.length > 1 && all.every((t) => p.blocks.find((b) => b.id === t.split(".")[0])?.type === "radials");
}
/** The connectors, by their first terminal, whose two sides are joined at one of these terminals. */
export function shortsAt(p: Project, refs: string[]): Set<string> {
  return new Set(refs.flatMap((ref) => { const all = joinedTo(p, ref); return [...all].filter((t) => { const m = mateOf(t); return m?.first && all.has(m.other); }); }));
}

/** Parts with a connector on each side. */
export const TWO_SIDED: readonly string[] = ["feedline", "transformer", "network", "tuner"];
/** The two terminals of a part on one of its sides. */
export const sideOf = (id: string, side: string): [string, string] => [`${id}.${side}.pin`, `${id}.${side}.shield`];

/** What the lines on one side of a part lead to, also through cables, baluns, and tuners. */
export function leadsTo(p: Project, b: Block, plug: string): Block[] {
  const seen = new Set([b.id]), next = [...plugOf(b, p, plug)!], out: Block[] = [];
  for (const ref of next) for (const t of linesTo(p, ref)) {
    const x = p.blocks.find((q) => t.startsWith(`${q.id}.`));
    if (!x || seen.has(x.id)) continue;
    seen.add(x.id); out.push(x);
    if (TWO_SIDED.includes(x.type)) next.push(...plugOf(x, p, t.includes(".radio.") ? "antenna" : "radio")!);
  }
  return out;
}

/**
 * Goes from the radio outward, one part at a time. `order` is the order in which power gets to the parts. `turned` are those that are connected
 * the other way around, so that their antenna side leads to the radio. Where both sides lead there just as directly, or no radio is connected,
 * the names are taken at their word.
 */
export function outward(p: Project, points: Groups): { order: string[]; turned: Set<string> } {
  const out = new Set<string>(), done = new Set<string>(), seen = new Set(p.blocks.filter((b) => b.type === "radio").flatMap((b) => sideOf(b.id, "antenna")).map((t) => points.find(t)));
  const parts = p.blocks.filter((b) => TWO_SIDED.includes(b.type) || b.type === "stub"); // a stub can be in series with one side of the line
  const at = (b: Block, side: string) => sideOf(b.id, side).map((t) => points.find(t));
  for (;;) {
    const reached = parts.flatMap((b) => {
      if (done.has(b.id)) return [];
      const all = b.type === "stub" ? [at(b, "across")] : [at(b, "antenna"), at(b, "radio")], hits = all.map((x) => x.filter((n) => seen.has(n)).length);
      return hits.some((n) => n > 0) ? [{ b, all, hits }] : [];
    });
    // What is reached with both of its terminals comes before what only shares a shield, such as the coax beyond a tuner.
    const most = Math.max(...reached.map((x) => Math.max(...x.hits))), next = reached.filter((x) => x.hits.includes(most));
    if (!next.length) return { order: [...done], turned: out };
    for (const { b, hits } of next) { done.add(b.id); if (hits.length === 2 && hits[0] > hits[1]) out.add(b.id); }
    for (const { all } of next) for (const n of all.flat()) seen.add(n);
  }
}

/** Whether the best values of this part can be searched for. Linear loading isn't part of the circuit, so it takes an element that is fed, and its SWR. */
export function canMatch(p: Project, b: Block): boolean {
  if (!["gamma", "stub", "network", "load", "transformer"].includes(b.type)) return false;
  if (b.type !== "load") return true;
  if (b.kind === "resistor") return false;
  const on = p.blocks.find((x) => x.id === b.mount?.on);
  return !!on && (b.kind !== "linear" || !isIdle(on, p));
}
/** An element without a feedpoint, such as a reflector. */
export const isIdle = (x: Block, p: Project) => x.type === "element" && !isDriven(x, p) && !p.wires.some((w) => w.some((t) => t.startsWith(`${x.id}.`)));
