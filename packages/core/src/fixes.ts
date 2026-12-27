// One-click fixes offered with a check. Each is an ordinary edit, so undo works.

import { newCoax } from "./coax.ts";
import { addBlock, addLine, connect, isWired, updateBlock } from "./edits.ts";
import type { Mount, Project } from "./project.ts";
import { type Kind, toInput, type UnitSystem } from "./units.ts";

export interface Fix { label: string; apply: (p: Project) => Project }

export const setPropsFix = (label: string, id: string, patch: Record<string, unknown>): Fix => ({ label, apply: (p) => updateBlock(p, id, patch) });

export const setPropFix = (label: string, id: string, key: string, value: string | boolean | { value: number; kind: Kind }, units?: UnitSystem): Fix =>
  setPropsFix(label, id, { [key]: typeof value === "object" ? toInput(value.value, value.kind, units) : value });

/** For an engine that can't handle radials in or on the ground: lifts them, and what stands on them, a little. */
export const liftRadialsFix = (id: string, units?: UnitSystem): Fix => ({
  label: units === "feet" ? "Raise them by 4 in" : "Raise them by 10 cm",
  apply: (p) => {
    let base = p.blocks.find((b) => b.id === id);
    const on = base?.mount?.on;
    for (let i = 0; base?.mount && base.mount.on !== "ground" && i < 20; i++) base = p.blocks.find((b) => b.id === base!.mount!.on);
    if (!base || base.id === id) return p;
    const lifted = updateBlock(p, base.id, { mount: { ...(base.mount ?? { on: "ground" }), offset: [base.mount?.offset?.[0] ?? "0 m", base.mount?.offset?.[1] ?? "0 m", units === "feet" ? "4 in" : "10 cm"] } });
    return p.blocks.filter((b) => b.type === "radials" && b.mount?.on === on).reduce((q, b) => updateBlock(q, b.id, { placement: "raised" }), lifted);
  },
});

export const includeShieldFix = (id: string): Fix => setPropFix("Include the outside of the coax", id, "outside", "include");

/** Connect a part to what it is tied to, there and then. */
export const bondFix = (label: string, id: string, key: string): Fix => ({
  label,
  apply: (p) => {
    const b = p.blocks.find((x) => x.id === id);
    if (!b) return p;
    const bond = (m: Mount): Mount => ({ ...m, bonded: true }), via = /^via(\d+)$/.exec(key);
    if (via) return updateBlock(p, id, { via: b.via?.map((m, i) => (i === +via[1] ? bond(m) : m)) });
    const m = b[key] as Mount | undefined;
    return m ? updateBlock(p, id, { [key]: bond(m) }) : p;
  },
});

/** Connect two terminals. With `shield`, that coax also gets its outside included. */
export const connectFix = (label: string, a: string, b: string, shield?: string): Fix => ({
  label,
  apply: (p) => addLine(shield ? updateBlock(p, shield, { outside: "include" }) : p, a, b),
});

interface Feeding {
  /** Where the shield goes if the other side is a single end. */
  back?: string;
  /** How high the feedpoint is, which sets the length of new coax. */
  height?: number;
  units?: UnitSystem;
  /** What has to change before there is anything to connect to. */
  first?: Fix["apply"];
}
/** Connects a whole connector to another one or to a feedpoint, or its pin to a single end. */
export const plugFix = (label: string, from: string, to: string, { back, first }: Feeding = {}): Fix => ({
  label,
  apply: (p) => { const q = connect(first ? first(p) : p, from, to); return back ? addLine(q, `${from}.shield`, back) : q; },
});

/** New coax and a radio, or the radio that is waiting. */
export const feedFix = (label: string, to: string, how: Feeding = {}): Fix => ({
  label,
  apply: (p) => {
    const line = addBlock(p, newCoax(p, how.height, how.units));
    return radioFix("", `${line.id}.radio`).apply(plugFix("", `${line.id}.antenna`, to, how).apply(line.project));
  },
});

export const radioFix = (label: string, plug: string): Fix => ({
  label,
  apply: (p) => {
    const waiting = p.blocks.find((b) => b.type === "radio" && !isWired(p, `${b.id}.antenna`));
    const radio = waiting ? { project: p, id: waiting.id } : addBlock(p, { type: "radio", power: "100 W" });
    return connect(radio.project, plug, `${radio.id}.antenna`);
  },
});

/** One that slopes down by 30°, unless that would take it into the ground. */
export const addCounterpoiseFix = (on: string, at: string, terminal: string, bearing: number, height: number, wavelength: number, units?: UnitSystem): Fix => ({
  label: "Add a counterpoise",
  apply: (p) => {
    const r = addBlock(p, {
      type: "counterpoise", mount: { on, at }, length: toInput(wavelength * 0.05, "length", units),
      heading: toInput(bearing, "angle"), droop: wavelength * 0.025 < height * 0.8 ? "30 deg" : "0 deg", diameter: "#14",
    });
    return addLine(r.project, `${r.id}.near`, terminal);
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
