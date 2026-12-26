// One-click fixes offered with a check. Each is an ordinary edit, so undo works.

import { addBlock, addLine, connect, isWired, updateBlock } from "./edits.ts";
import type { Project } from "./project.ts";
import { type Kind, toInput, type UnitSystem } from "./units.ts";

export interface Fix { label: string; apply: (p: Project) => Project }

export const setPropsFix = (label: string, id: string, patch: Record<string, unknown>): Fix => ({ label, apply: (p) => updateBlock(p, id, patch) });

export const setPropFix = (label: string, id: string, key: string, value: string | boolean | { value: number; kind: Kind }, units?: UnitSystem): Fix =>
  setPropsFix(label, id, { [key]: typeof value === "object" ? toInput(value.value, value.kind, units) : value });

export const includeShieldFix = (id: string): Fix => setPropFix("Include the outside of the coax", id, "outside", "include");

/** Connect two terminals. With `shield`, that coax also gets its outside included. */
export const connectFix = (label: string, a: string, b: string, shield?: string): Fix => ({
  label,
  apply: (p) => addLine(shield ? updateBlock(p, shield, { outside: "include" }) : p, a, b),
});

/** Coax and a transmitter for an element that has neither, reusing a transmitter that is waiting. */
export const feedFix = (label: string, blockId: string): Fix => ({
  label,
  apply: (p) => {
    const line = addBlock(p, { type: "feedline", cable: "RG-213", length: "20 m" });
    const next = connect(line.project, `${line.id}.near`, `${blockId}.a`);
    return transmitterFix("", line.id).apply(next);
  },
});

export const transmitterFix = (label: string, lineId: string): Fix => ({
  label,
  apply: (p) => {
    const waiting = p.blocks.find((b) => b.type === "transmitter" && !isWired(p, `${b.id}.out`));
    const tx = waiting ? { project: p, id: waiting.id } : addBlock(p, { type: "transmitter", power: "100 W" });
    return addLine(tx.project, `${lineId}.far`, `${tx.id}.out`);
  },
});

export const addCounterpoiseFix = (on: string, at: string, terminal: string, bearing: number, wavelength: number, units?: UnitSystem): Fix => ({
  label: "Add a counterpoise",
  apply: (p) => {
    const r = addBlock(p, {
      type: "counterpoise", mount: { on, at }, length: toInput(wavelength * 0.05, "length", units),
      heading: toInput(bearing, "angle"), droop: "30 deg", diameter: "#14",
    });
    return addLine(r.project, `${r.id}.start`, terminal);
  },
});

export const addRadialsFix = (on: string, terminal: string, placement: "buried" | "raised", wavelength: number, units?: UnitSystem): Fix => ({
  label: "Add radials",
  apply: (p) => {
    const r = addBlock(p, {
      type: "radials", mount: { on, at: "base" }, count: placement === "raised" ? "4" : "16",
      length: toInput(wavelength * 0.24, "length", units), placement, diameter: "#14",
    });
    return addLine(r.project, `${r.id}.hub`, terminal);
  },
});
