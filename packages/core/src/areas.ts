// A station has three areas: the antenna with its feedpoint and ground, the feedline with what hangs in it, and the shack.
// The diagram shows them one above the other, and only wires and cables run from one to another.

import type { Block, Project } from "./project.ts";
import { kindOf, parseTerminal, SPECS } from "./specs.ts";

export type Area = "antenna" | "feedline" | "shack";

export function areasOf(p: Project): Map<string, Area> {
  const byId = new Map(p.blocks.map((b) => [b.id, b])), out = new Map<string, Area>();
  /** What a part is connected to on one of its sides. */
  const beside = (b: Block, plug: string): Block[] => p.wires.flatMap(([x, y]) => [[x, y], [y, x]].flatMap(([mine, other]) => {
    const t = parseTerminal(mine), q = byId.get(parseTerminal(other)?.block ?? "");
    return t?.block === b.id && (t.terminal === plug || t.terminal.startsWith(`${plug}.`)) && q ? [q] : [];
  }));
  const conductor = (b: Block) => ["conductor", "aperture"].includes(SPECS[b.type].family) || b.type === "gamma";
  for (const b of p.blocks) {
    if (SPECS[b.type].family !== "feed" || b.type === "load" || b.type === "gamma") out.set(b.id, "antenna");
    else if (b.type === "radio" || (b.type === "tuner" && b.place !== "remote")) out.set(b.id, "shack");
    else if (b.type === "stub" && (kindOf(b) === "hairpin" || (["coil", "capacitor"].includes(kindOf(b)) && beside(b, "across").some(conductor)))) out.set(b.id, "antenna");
    else out.set(b.id, "feedline");
  }
  // A balun behind the tuner is in the shack, and so is the short coax between two boxes there.
  const inShack = (list: Block[]) => list.length > 0 && list.every((q) => out.get(q.id) === "shack");
  for (let again = true; again;) {
    again = false;
    for (const b of p.blocks) {
      if (out.get(b.id) !== "feedline") continue;
      const up = beside(b, "antenna"), down = beside(b, "radio");
      const moves = b.type === "feedline" ? inShack(up) && inShack(down) : (b.type === "transformer" || b.type === "network") && inShack(down) && up.length > 0 && !up.some(conductor);
      if (moves) { out.set(b.id, "shack"); again = true; }
    }
  }
  return out;
}
