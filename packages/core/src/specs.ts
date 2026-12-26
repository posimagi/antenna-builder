// What each block is: its settings, defaults, and terminals. The settings panel and the file reader both use this.

import type { Block, BlockType, Mount, Project } from "./project.ts";
import type { Kind } from "./units.ts";

export type Family = "support" | "conductor" | "feed";

export interface PropSpec {
  key: string;
  label: string;
  kind: Kind | "choice" | "flag" | "place" | "text";
  default: string | boolean;
  choices?: [value: string, label: string][];
  min?: number;
  max?: number;
  whole?: boolean;
  /** Hidden when it has no effect. */
  when?: (b: Block, p: Project) => boolean;
  help?: string;
  /** What the field says while nothing is set. */
  empty?: string;
}

export interface TerminalSpec { id: string; label: string; kind: "single" | "pair"; required: boolean }

export interface BlockSpec {
  type: BlockType;
  label: string;
  family: Family;
  /** What it may be mounted on. Empty means it isn't mounted. */
  mountsOn: (BlockType | "ground")[];
  props: PropSpec[];
  terminals: (b: Block, p: Project) => TerminalSpec[];
  about: string;
}

export const CONDUCTORS: BlockType[] = ["element", "wire", "radials", "counterpoise"];
export const FEED_BLOCKS: BlockType[] = ["transformer", "feedline", "transmitter"];

const parentOf = (b: Block, p: Project, m: Mount | undefined = b.mount) => p.blocks.find((x) => x.id === m?.on);

/** An element stands up on the ground, and lies across a boom or mast, unless told otherwise. */
export function isUpright(b: Block): boolean {
  const o = b.orientation;
  if (o === "upright") return true;
  if (o === "across") return false;
  return !b.mount || b.mount.on === "ground";
}

export const feedPlace = (b: Block): string => {
  const f = b.feed;
  return typeof f === "string" && f ? f : b.type === "element" && isUpright(b) ? "base" : "center";
};
const endFed = (b: Block) => /^(base|start|end|top|0+([.,]0*)?\s*(m|cm|mm|ft|in|'|"|%)?|100([.,]0*)? ?%)$/i.test(feedPlace(b).trim());
/** Which end the feedline goes to, for a conductor that is fed at an end. */
export const fedEnd = (b: Block): "start" | "end" | null =>
  b.fed !== true || !endFed(b) ? null : /^(end|top|100([.,]0*)? ?%)$/i.test(feedPlace(b).trim()) ? "end" : "start";

const MATERIAL: PropSpec = {
  key: "material", label: "Material", kind: "choice", default: "copper",
  choices: [["copper", "Copper"], ["aluminum", "Aluminum"], ["steel", "Galvanized steel"], ["stainless", "Stainless steel"], ["perfect", "Lossless"]],
};
const INSULATION: PropSpec = {
  key: "insulation", label: "Insulation", kind: "choice", default: "none",
  choices: [["none", "Bare"], ["thin", "Thin (0.4 mm)"], ["pvc", "House wire (0.8 mm)"]],
  help: "Insulation makes a wire act a few percent longer. It is an estimate, good for thin insulation.",
};
const wireSize = (d: string, label = "Wire size"): PropSpec => ({
  key: "diameter", label, kind: "length", default: d, min: 1e-5, max: 2, help: "Wire gauge such as #14, or a diameter such as 25 mm or 1/2 in.",
});
const SEGMENTS: PropSpec = {
  key: "segments", label: "Segments", kind: "number", default: "", min: 1, max: 2000, whole: true, empty: "automatic",
  help: "Leave this empty to let the app divide it. A number gives about that many equal segments, with at least one on each side of a feedpoint, coil, or change of diameter. Large numbers are slow: with 2000, a band can take a minute.",
};
const metalProps = (diameter: string): PropSpec[] => [
  { key: "metal", label: "Made of", kind: "flag", default: false, choices: [["false", "Wood or fiberglass (invisible to radio)"], ["true", "Metal (included)"]] },
  { ...wireSize(diameter, "Diameter"), when: (b) => b.metal === true },
];
const FED = (b: Block) => b.fed === true;

export const SPECS: Record<BlockType, BlockSpec> = {
  mast: {
    type: "mast", label: "Mast", family: "support", mountsOn: ["ground"],
    about: "Sets the height of what it carries.",
    props: [{ key: "height", label: "Height", kind: "length", default: "10 m", min: 0.01, max: 1000 }, ...metalProps("50 mm")],
    terminals: () => [],
  },
  anchor: {
    type: "anchor", label: "Tie point", family: "support", mountsOn: ["ground"],
    about: "A tree, stake, or roof edge to tie a wire to. It isn't part of the simulation.",
    props: [{ key: "height", label: "Height", kind: "length", default: "6 m", min: 0.01, max: 1000 }],
    terminals: () => [],
  },
  boom: {
    type: "boom", label: "Boom", family: "support", mountsOn: ["mast", "anchor"],
    about: "Sets the spacing of the elements on it. Drag them along it.",
    props: [
      { key: "length", label: "Length", kind: "length", default: "5.4 m", min: 0.01, max: 500 },
      { key: "heading", label: "Points toward", kind: "angle", default: "0 deg", help: "Compass bearing: 0° is north, 90° is east." },
      { key: "attach", label: "Held at", kind: "place", default: "center", help: "The point of the boom that sits on the mast." },
      ...metalProps("50 mm"),
    ],
    terminals: () => [],
  },
  element: {
    type: "element", label: "Element", family: "conductor", mountsOn: ["boom", "mast", "ground", "anchor"],
    about: "A rod or wire that radiates.",
    props: [
      { key: "length", label: "Length", kind: "length", default: "0.48 * wavelength", min: 0.001, max: 5000 },
      { key: "fed", label: "Role", kind: "flag", default: false, choices: [["true", "Driven (connected to the feedline)"], ["false", "Parasitic (reflector or director)"]] },
      { key: "feed", label: "Fed at", kind: "place", default: "", when: FED, help: "center, base, a distance such as 3 m, or a percentage." },
      { key: "orientation", label: "Direction", kind: "choice", default: "", choices: [["across", "Across its support"], ["upright", "Standing up"]] },
      { key: "droop", label: "Arms droop by", kind: "angle", default: "0 deg", min: 0, max: 1.5, when: (b) => !isUpright(b), help: "0° is straight. 45° makes an inverted V." },
      wireSize("25 mm", "Diameter"), MATERIAL, INSULATION,
      { key: "taper", label: "Tube sections", kind: "text", default: "", when: (b) => !isUpright(b),
        help: "From the center outward: diameter x length, such as 25 mm x 1.8 m, 19 mm x 1.7 m, 12 mm. The last one runs to the tip." },
      SEGMENTS,
    ],
    terminals: (b) => {
      const up = isUpright(b), fed = fedEnd(b);
      const ends: TerminalSpec[] = [{ id: "start", label: up ? "Bottom end" : "First end", kind: "single", required: false }, { id: "end", label: up ? "Top end" : "Second end", kind: "single", required: false }];
      if (fed) return [{ id: "base", label: fed === "end" ? "Fed end" : "Base", kind: "single", required: true }, ends[fed === "end" ? 0 : 1]];
      return FED(b) ? [{ id: "a", label: "Side A", kind: "single", required: true }, { id: "b", label: "Side B", kind: "single", required: true }, ...ends] : ends;
    },
  },
  wire: {
    type: "wire", label: "Wire", family: "conductor", mountsOn: ["mast", "anchor", "boom", "element", "wire", "ground"],
    about: "A wire between two supports, or from one support to a point you describe.",
    props: [
      { key: "setBy", label: "Set by", kind: "choice", default: "" },
      { key: "length", label: "Length", kind: "length", default: "20 m", min: 0.001, max: 5000 },
      { key: "spacing", label: "Distance over ground", kind: "length", default: "20 m", min: 0, max: 5000 },
      { key: "endHeight", label: "Height of far end", kind: "length", default: "2 m", min: -5, max: 1000 },
      { key: "slope", label: "Slopes down by", kind: "angle", default: "30 deg", min: -1.571, max: 1.571 },
      { key: "heading", label: "Runs toward", kind: "angle", default: "0 deg", when: (b) => !b.to, help: "Compass bearing: 0° is north, 90° is east." },
      { key: "fed", label: "Feedpoint", kind: "flag", default: false, choices: [["false", "At an end, or not fed"], ["true", "Along the wire"]] },
      { key: "feed", label: "Fed at", kind: "place", default: "center", when: FED, help: "center, a distance such as 6.7 m, or a percentage such as 33%." },
      wireSize("#14"), MATERIAL, INSULATION, SEGMENTS,
    ],
    terminals: (b) => [
      ...(FED(b) && !endFed(b) ? [{ id: "a", label: "Side A", kind: "single" as const, required: true }, { id: "b", label: "Side B", kind: "single" as const, required: true }] : []),
      { id: "start", label: "Near end", kind: "single", required: false },
      { id: "end", label: "Far end", kind: "single", required: false },
    ],
  },
  radials: {
    type: "radials", label: "Radials", family: "conductor", mountsOn: ["element", "ground", "mast", "wire"],
    about: "A set of equal wires spread around the base of a vertical.",
    props: [
      { key: "count", label: "How many", kind: "number", default: "16", min: 1, max: 180, whole: true },
      { key: "length", label: "Length of each", kind: "length", default: "0.25 * wavelength", min: 0.01, max: 1000 },
      { key: "placement", label: "Placement", kind: "choice", default: "buried", choices: [["buried", "Buried"], ["surface", "On the ground"], ["raised", "Raised"]] },
      { key: "depth", label: "Depth", kind: "length", default: "5 cm", min: 0.005, max: 2, when: (b) => (b.placement ?? "buried") === "buried" },
      { key: "droop", label: "Droop by", kind: "angle", default: "0 deg", min: 0, max: 1.5, when: (b) => b.placement === "raised" },
      wireSize("#14"), MATERIAL, INSULATION, SEGMENTS,
    ],
    terminals: () => [{ id: "hub", label: "Hub", kind: "single", required: true }],
  },
  counterpoise: {
    type: "counterpoise", label: "Counterpoise", family: "conductor", mountsOn: ["wire", "element", "mast", "anchor"],
    about: "A short wire that gives the return current somewhere to go.",
    props: [
      { key: "length", label: "Length", kind: "length", default: "0.05 * wavelength", min: 0.01, max: 1000 },
      { key: "heading", label: "Runs toward", kind: "angle", default: "180 deg", help: "Compass bearing: 0° is north, 90° is east." },
      { key: "droop", label: "Slopes down by", kind: "angle", default: "30 deg", min: -1.571, max: 1.571 },
      wireSize("#14"), MATERIAL, INSULATION, SEGMENTS,
    ],
    terminals: () => [{ id: "start", label: "Start", kind: "single", required: true }],
  },
  load: {
    type: "load", label: "Coil or trap", family: "feed", mountsOn: ["element", "wire", "counterpoise"],
    about: "A coil, capacitor, resistor, or trap in series with the conductor it sits on.",
    props: [
      { key: "kind", label: "Kind", kind: "choice", default: "coil", choices: [["coil", "Coil"], ["trap", "Trap (coil and capacitor in parallel)"], ["capacitor", "Capacitor"], ["resistor", "Resistor"]] },
      { key: "inductance", label: "Inductance", kind: "inductance", default: "10 uH", min: 0, when: (b) => ["coil", "trap"].includes(String(b.kind ?? "coil")) },
      { key: "q", label: "Coil Q", kind: "number", default: "200", min: 1, max: 5000, when: (b) => ["coil", "trap"].includes(String(b.kind ?? "coil")) },
      { key: "capacitance", label: "Capacitance", kind: "capacitance", default: "50 pF", min: 1e-15, when: (b) => ["capacitor", "trap"].includes(String(b.kind)) },
      { key: "resistance", label: "Resistance", kind: "resistance", default: "450 ohm", min: 0, when: (b) => b.kind === "resistor" },
    ],
    terminals: () => [],
  },
  transformer: {
    type: "transformer", label: "Transformer", family: "feed", mountsOn: ["element", "wire", "mast", "boom", "anchor"],
    about: "A balun or unun. It is solved as a circuit, so changing it needs no new simulation.",
    props: [
      { key: "ratio", label: "Ratio", kind: "choice", default: "1:1", choices: ["1:1", "2:1", "4:1", "6:1", "9:1", "49:1", "64:1"].map((r) => [r, r]) },
      { key: "loss", label: "Loss into a matched load", kind: "loss", default: "0 dB", min: 0, max: 20 },
    ],
    terminals: () => [
      { id: "a", label: "Antenna", kind: "single", required: true }, { id: "b", label: "Return", kind: "single", required: true },
      { id: "line", label: "Line side", kind: "pair", required: true },
    ],
  },
  feedline: {
    type: "feedline", label: "Feedline", family: "feed", mountsOn: [],
    about: "The inside is a circuit with loss. The outside of a coax shield is a wire that can radiate.",
    props: [
      { key: "cable", label: "Type", kind: "choice", default: "RG-213" },
      { key: "length", label: "Length", kind: "length", default: "20 m", min: 0, max: 5000 },
      { key: "outside", label: "Outside of the shield", kind: "choice", default: "ignore", choices: [["ignore", "Ignore"], ["include", "Include as a wire"]] },
    ],
    terminals: () => [
      { id: "near", label: "Antenna end", kind: "pair", required: true }, { id: "far", label: "Radio end", kind: "pair", required: true },
      { id: "shield", label: "Shield, outside", kind: "single", required: false },
    ],
  },
  choke: {
    type: "choke", label: "Choke", family: "feed", mountsOn: ["feedline"],
    about: "Stops current on the outside of the coax. Slide it to see what changes.",
    props: [{ key: "impedance", label: "Choking impedance", kind: "resistance", default: "5 kohm", min: 0, max: 1e7 }],
    terminals: () => [],
  },
  transmitter: {
    type: "transmitter", label: "Transmitter", family: "feed", mountsOn: [],
    about: "Where power goes in. SWR is measured here.",
    props: [
      { key: "power", label: "Power", kind: "power", default: "100 W", min: 0.001, max: 1e6 },
      { key: "impedance", label: "Reference impedance", kind: "resistance", default: "50 ohm", min: 1, max: 5000 },
    ],
    terminals: () => [{ id: "out", label: "Output", kind: "pair", required: true }],
  },
};

/** The choices for how a wire is set depend on whether its far end is tied to something. */
export const wireSetBy = (b: Block): [string, string][] => b.to
  ? [["supports", "Where its supports are"], ["length", "Wire length (moves the far support)"], ["spacing", "Support spacing (moves the far support)"]]
  : [["length+slope", "Length and slope"], ["length+height", "Length and far end height"], ["spacing+height", "Ground distance and far end height"]];

export const setByOf = (b: Block): string => {
  const choices = wireSetBy(b).map(([v]) => v);
  return typeof b.setBy === "string" && choices.includes(b.setBy) ? b.setBy : choices[0];
};

/** Which of a wire's values the user sets. The rest are worked out. */
export function wireInputs(b: Block): string[] {
  switch (setByOf(b)) {
    case "length": return ["length"];
    case "spacing": return ["spacing"];
    case "length+slope": return ["length", "slope"];
    case "length+height": return ["length", "endHeight"];
    case "spacing+height": return ["spacing", "endHeight"];
    default: return [];
  }
}

export const specOf = (b: Block) => SPECS[b.type];
export const propSpec = (b: Block, key: string) => SPECS[b.type].props.find((p) => p.key === key);

/** A stored setting as text, or its default. */
export function propText(b: Block, key: string): string {
  const v = b[key];
  if (typeof v === "string" && v.trim() !== "") return v;
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return String(v);
  return String(propSpec(b, key)?.default ?? "");
}

export const parentBlock = parentOf;

export interface Terminal { ref: string; block: string; spec: TerminalSpec }

export const terminalsOf = (b: Block, p: Project): Terminal[] =>
  SPECS[b.type].terminals(b, p).map((spec) => ({ ref: `${b.id}.${spec.id}`, block: b.id, spec }));

/** Terminals worth showing. The tips of an element only matter once a wire goes there. */
export const shownTerminals = (b: Block, p: Project): Terminal[] => terminalsOf(b, p).filter((t) => b.type !== "element" || t.spec.required
  || p.wires.some((w) => w.includes(t.ref)) || p.blocks.some((w) => w.type === "wire" && (w.from?.on === b.id || w.to?.on === b.id)));

/** Splits `coax.near.hot` into block, terminal, and side. */
export function parseTerminal(ref: string): { block: string; terminal: string; side?: "hot" | "return" } | null {
  const [block, terminal, side, extra] = ref.split(".");
  if (!block || !terminal || extra || (side && side !== "hot" && side !== "return")) return null;
  return { block, terminal, ...(side ? { side: side as "hot" | "return" } : {}) };
}
