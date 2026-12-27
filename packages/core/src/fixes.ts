// One-click fixes offered with a check. Each is an ordinary edit, so undo works.

import { lowest, newCoax } from "./coax.ts";
import { addBlock, addLine, connect, isWired, updateBlock } from "./edits.ts";
import { evaluate } from "./formula.ts";
import type { Mount, Project } from "./project.ts";
import { tiesOf } from "./specs.ts";
import { type Kind, LIGHT, toInput, type UnitSystem } from "./units.ts";

export interface Fix { label: string; apply: (p: Project) => Project }

export const setPropsFix = (label: string, id: string, patch: Record<string, unknown>): Fix => ({ label, apply: (p) => updateBlock(p, id, patch) });

export const setPropFix = (label: string, id: string, key: string, value: string | boolean | { value: number; kind: Kind }, units?: UnitSystem): Fix =>
  setPropsFix(label, id, { [key]: typeof value === "object" ? toInput(value.value, value.kind, units) : value });

/** How high radials have to be for an engine that can't handle them on the ground: 10 cm, and less above 300 MHz, where that would be a lot. */
export function liftFor(mhz: number, units?: UnitSystem): string {
  const least = LIGHT / mhz / 10, small = least < 0.1;
  if (units === "feet") return small ? `${+(least / 0.0254).toPrecision(1)} in` : "4 in";
  return !small ? "10 cm" : least >= 0.01 ? `${+(least * 100).toPrecision(1)} cm` : `${+(least * 1000).toPrecision(1)} mm`;
}

/** For an engine that can't handle radials in or on the ground: lifts them, what they are on, and everything else that touches the ground at that place. */
export const liftRadialsFix = (id: string, p: Project, units?: UnitSystem): Fix => ({
  label: `Raise them by ${liftFor(lowest(p), units)}`,
  apply: (p) => {
    const up = liftFor(lowest(p), units), meters = (v = "0 m") => { try { return evaluate(v, "length"); } catch { return NaN; } };
    /** The points on the ground that something stands on in the end. */
    const footing = (m: Mount | undefined, seen: string[] = []): Mount[] => {
      if (!m || m.on === "ground") return [m ?? { on: "ground" }];
      const on = p.blocks.find((b) => b.id === m.on);
      if (!on || seen.includes(on.id)) return [];
      const end = on.type === "wire" ? { near: on.from, far: on.to }[String(m.at)] : undefined;
      return (end ? [end] : on.type === "wire" ? tiesOf(on).map((t) => t.mount) : [on.mount]).flatMap((x) => footing(x, [...seen, on.id]));
    };
    const spots = footing(p.blocks.find((b) => b.id === id)?.mount), same = (x?: string, y?: string) => (x ?? "0 m") === (y ?? "0 m") || Math.abs(meters(x) - meters(y)) < 1e-3;
    const low = (m: Mount) => m.on === "ground" && !(meters(m.offset?.[2]) >= meters(up)) && spots.some((q) => same(m.offset?.[0], q.offset?.[0]) && same(m.offset?.[1], q.offset?.[1]));
    const lift = (m: Mount): Mount => (low(m) ? { ...m, offset: [m.offset?.[0] ?? "0 m", m.offset?.[1] ?? "0 m", up] } : m);
    return { ...p, blocks: p.blocks.map((b) => ({
      ...b, ...(b.mount ? { mount: lift(b.mount) } : {}), ...(b.from ? { from: lift(b.from) } : {}), ...(b.via ? { via: b.via.map(lift) } : {}), ...(b.to ? { to: lift(b.to) } : {}),
      ...(b.type === "radials" && footing(b.mount).some(low) ? { placement: "raised" } : {}),
    })) };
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

/** How high a new mast or tree is. */
export const newHeight = (units?: UnitSystem) => (units === "feet" ? "33 ft" : "10 m");

/** For a part that has nothing to hang from, in a project without any support. */
export const addMastFix = (id: string, prop: string, units?: UnitSystem): Fix => ({
  label: "Add a mast",
  apply: (p) => { const r = addBlock(p, { type: "mast", height: newHeight(units), mount: { on: "ground" } }); return updateBlock(r.project, id, { [prop]: { on: r.id, at: "top" } }); },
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
