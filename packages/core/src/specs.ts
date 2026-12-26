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

/** One point that a line can go to. */
export interface TerminalSpec {
  /** Unique within the part, such as `arm1` or `antenna.pin`. It never changes with the settings of the part. */
  id: string;
  /** What files call it, where that isn't its id: ladder line has two wires, not a pin and a shield. */
  name?: string;
  label: string;
  /** Short, for the drawing. */
  short: string;
  required: boolean;
  /** The plug or feedpoint that it forms with one other terminal. Two of those can be connected in one go. */
  plug?: { id: string; label: string };
}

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
/** Part of the antenna as the engine sees it: a conductor, or a support made of metal. */
export const conducts = (b: Block) => CONDUCTORS.includes(b.type) || ((b.type === "mast" || b.type === "boom") && b.metal === true);

const parentOf = (b: Block, p: Project, m: Mount | undefined = b.mount) => p.blocks.find((x) => x.id === m?.on);

/** An element stands up on the ground, and lies across a boom or mast, unless told otherwise. */
export function isUpright(b: Block): boolean {
  const o = b.orientation;
  if (o === "upright") return true;
  if (o === "across") return false;
  return !b.mount || b.mount.on === "ground";
}

/** The terminals at the two ends of a conductor. */
export function endIds(b: Block): [string, string] {
  switch (b.type) {
    case "element": return isUpright(b) ? ["base", "top"] : ["end1", "end2"];
    case "wire": case "counterpoise": return ["near", "far"];
    case "radials": return ["hub", "tip"];
    case "mast": return ["base", "top"];
    default: return ["end1", "end2"];
  }
}

export const feedPlace = (b: Block): string => {
  const f = b.feed;
  return typeof f === "string" && f ? f : b.type === "element" && isUpright(b) ? "base" : "center";
};
const endFed = (b: Block) => /^(base|start|end|top|near|far|end1|end2|0+([.,]0*)?\s*(m|cm|mm|ft|in|'|"|%)?|100([.,]0*)? ?%)$/i.test(feedPlace(b).trim());
/** Fed through a rod beside it. Such a conductor has no gap of its own, whatever its other settings say. */
export const isMatched = (b: Block, p: Project) => p.blocks.some((x) => x.type === "gamma" && x.mount?.on === b.id);
/** Connected to the feedline, at a feedpoint of its own or through a gamma match. */
export const isDriven = (b: Block, p: Project) => b.fed === true || isMatched(b, p);
/** Which end the feedline goes to, for a conductor that is fed at an end. */
export const fedEnd = (b: Block, p: Project): "start" | "end" | null =>
  b.fed !== true || !endFed(b) || isMatched(b, p) ? null : /^(end|top|far|end2|100([.,]0*)? ?%)$/i.test(feedPlace(b).trim()) ? "end" : "start";
/** Whether a feedpoint splits it somewhere along its length. */
const isSplit = (b: Block, p: Project) => b.fed === true && !endFed(b) && !isMatched(b, p);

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
  key: "diameter", label, kind: "length", default: d, min: 1e-6, max: 2, help: "Wire gauge such as #14, or a diameter such as 25 mm or 1/2 in.",
});
const SEGMENTS: PropSpec = {
  key: "segments", label: "Segments", kind: "number", default: "", min: 1, max: 2000, whole: true, empty: "automatic",
  help: "Leave this empty to let the app divide it. A number gives about that many equal segments, with at least one on each side of a feedpoint, coil, or change of diameter. Large numbers are slow: with 2000, a band can take a minute.",
};
const metalProps = (diameter: string): PropSpec[] => [
  { key: "metal", label: "Made of", kind: "flag", default: false, choices: [["false", "Wood or fiberglass (invisible to radio)"], ["true", "Metal (included)"]] },
  { ...wireSize(diameter, "Diameter"), when: (b) => b.metal === true },
];
const FED = (b: Block, p: Project) => b.fed === true && !isMatched(b, p);
export const kindOf = (b: Block) => String(b.kind ?? SPECS[b.type].props[0].default);
/** Ladder line and the like: two equal wires instead of a pin and a shield. */
export const isBalanced = (b: Block) => /line/i.test(String(b.cable ?? ""));
/** Rods that stand along something upright point away from it by compass, others go above or below. */
const besideUpright = (b: Block, p: Project) => { const on = parentOf(b, p); return !!on && (on.type === "mast" || (on.type === "element" && isUpright(on))); };

/** Two terminals that belong together. The first carries the signal, and the second is its return. */
function plug(id: string, label: string, names: [string, string], labels: [string, string] = [names[0], names[1]], required = true): TerminalSpec[] {
  return labels.map((x, i) => ({ id: `${id}.${["pin", "shield"][i]}`, name: `${id}.${names[i]}`, label: `${x[0].toUpperCase()}${x.slice(1)}, ${label.toLowerCase()}`, short: x, required, plug: { id, label } }));
}
const COAX_PLUG: [string, string] = ["pin", "shield"], STUDS: [string, string] = ["hot", "return"], TWO_WIRES: [string, string] = ["wire1", "wire2"];
const point = (id: string, label: string, required = false): TerminalSpec => ({ id, label, short: label.toLowerCase(), required });
const arms = (labels: [string, string] = ["Arm 1", "Arm 2"]): TerminalSpec[] => labels.map((label, i) => ({ id: `arm${i + 1}`, label, short: `arm ${i + 1}`, required: true, plug: { id: "feedpoint", label: "Feedpoint" } }));

export const SPECS: Record<BlockType, BlockSpec> = {
  mast: {
    type: "mast", label: "Mast", family: "support", mountsOn: ["ground"],
    about: "Sets the height of what it carries.",
    props: [{ key: "height", label: "Height", kind: "length", default: "10 m", min: 1e-4, max: 1000 }, ...metalProps("50 mm")],
    terminals: () => [],
  },
  anchor: {
    type: "anchor", label: "Tie point", family: "support", mountsOn: ["ground"],
    about: "A tree, stake, or roof edge to tie a wire to. It isn't part of the simulation.",
    props: [{ key: "height", label: "Height", kind: "length", default: "6 m", min: 1e-4, max: 1000 }],
    terminals: () => [],
  },
  boom: {
    type: "boom", label: "Boom", family: "support", mountsOn: ["mast", "anchor"],
    about: "Sets the spacing of the elements on it. Drag them along it.",
    props: [
      { key: "length", label: "Length", kind: "length", default: "5.4 m", min: 1e-4, max: 500 },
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
      { key: "length", label: "Length", kind: "length", default: "0.48 * wavelength", min: 1e-4, max: 5000 },
      { key: "fed", label: "Role", kind: "flag", default: false, when: (b, p) => !isMatched(b, p), choices: [["true", "Driven (connected to the feedline)"], ["false", "Parasitic (reflector or director)"]] },
      { key: "feed", label: "Fed at", kind: "place", default: "", when: FED, help: "center, base, a distance such as 3 m, or a percentage." },
      { key: "orientation", label: "Direction", kind: "choice", default: "", choices: [["across", "Across its support"], ["upright", "Standing up"]] },
      { key: "droop", label: "Arms droop by", kind: "angle", default: "0 deg", min: 0, max: 1.5, when: (b) => !isUpright(b), help: "0° is straight. 45° makes an inverted V." },
      { key: "bend", label: "Ends", kind: "choice", default: "none", when: (b) => !isUpright(b),
        choices: [["none", "Straight"], ["down", "Bent down"], ["up", "Bent up"], ["forward", "Bent forward"], ["back", "Bent back"]] },
      { key: "bendLength", label: "Length of each bent end", kind: "length", default: "0.07 * wavelength", min: 1e-4, max: 1000, when: (b) => !isUpright(b) && (b.bend ?? "none") !== "none", help: "This is part of the length above, not extra." },
      { key: "folded", label: "Conductors", kind: "flag", default: false, when: isSplit, choices: [["false", "One"], ["true", "Two (folded dipole)"]] },
      { key: "foldSpacing", label: "Distance between the two", kind: "length", default: "50 mm", min: 1e-4, max: 10, when: (b, p) => isSplit(b, p) && b.folded === true, help: "Between their centers, in air. In ribbon line, the plastic makes a difference that isn't included." },
      { key: "foldDiameter", label: "Diameter of the second one", kind: "length", default: "", min: 1e-6, max: 2, empty: "the same", when: (b, p) => isSplit(b, p) && b.folded === true, help: "A thicker second conductor raises the impedance, a thinner one lowers it." },
      wireSize("25 mm", "Diameter"), MATERIAL, INSULATION,
      { key: "taper", label: "Tube sections", kind: "text", default: "", when: (b) => !isUpright(b),
        help: "From the center outward: diameter x length, such as 25 mm x 1.8 m, 19 mm x 1.7 m, 12 mm. The last one runs to the tip." },
      SEGMENTS,
    ],
    terminals: (b, p) => {
      const fed = fedEnd(b, p), ends = isUpright(b) ? [point("base", "Base", fed === "start"), point("top", "Top", fed === "end")] : [point("end1", "End 1", fed === "start"), point("end2", "End 2", fed === "end")];
      return isSplit(b, p) ? [...arms(), ...ends] : ends;
    },
  },
  wire: {
    type: "wire", label: "Wire", family: "conductor", mountsOn: ["mast", "anchor", "boom", "element", "wire", "ground"],
    about: "A wire between two supports, or from one support to a point you describe.",
    props: [
      { key: "setBy", label: "Set by", kind: "choice", default: "" },
      { key: "length", label: "Length", kind: "length", default: "20 m", min: 1e-4, max: 5000 },
      { key: "spacing", label: "Distance over ground", kind: "length", default: "20 m", min: 0, max: 5000 },
      { key: "endHeight", label: "Height of far end", kind: "length", default: "2 m", min: -5, max: 1000 },
      { key: "slope", label: "Slopes down by", kind: "angle", default: "30 deg", min: -1.571, max: 1.571 },
      { key: "heading", label: "Runs toward", kind: "angle", default: "0 deg", when: (b) => !b.to, help: "Compass bearing: 0° is north, 90° is east." },
      { key: "fed", label: "Feedpoint", kind: "flag", default: false, when: (b, p) => !isMatched(b, p), choices: [["false", "At an end, or not fed"], ["true", "Along the wire"]] },
      { key: "feed", label: "Fed at", kind: "place", default: "center", when: FED, help: "center, a distance such as 6.7 m, or a percentage such as 33%." },
      wireSize("#14"), MATERIAL, INSULATION, SEGMENTS,
    ],
    terminals: (b, p) => [...(isSplit(b, p) ? arms(["Arm 1, toward the near end", "Arm 2, toward the far end"]) : []), point("near", "Near end"), point("far", "Far end")],
  },
  radials: {
    type: "radials", label: "Radials", family: "conductor", mountsOn: ["element", "ground", "mast", "wire"],
    about: "A set of equal wires spread around the base of a vertical.",
    props: [
      { key: "count", label: "How many", kind: "number", default: "16", min: 1, max: 180, whole: true },
      { key: "length", label: "Length of each", kind: "length", default: "0.25 * wavelength", min: 1e-4, max: 1000 },
      { key: "placement", label: "Placement", kind: "choice", default: "buried", choices: [["buried", "Buried"], ["surface", "On the ground"], ["raised", "Raised"]] },
      { key: "depth", label: "Depth", kind: "length", default: "5 cm", min: 0.005, max: 2, when: (b) => (b.placement ?? "buried") === "buried" },
      { key: "droop", label: "Droop by", kind: "angle", default: "0 deg", min: 0, max: 1.5, when: (b) => b.placement === "raised" },
      wireSize("#14"), MATERIAL, INSULATION, SEGMENTS,
    ],
    terminals: () => [point("hub", "Hub", true)],
  },
  counterpoise: {
    type: "counterpoise", label: "Counterpoise", family: "conductor", mountsOn: ["wire", "element", "mast", "anchor"],
    about: "A short wire that gives the return current somewhere to go.",
    props: [
      { key: "length", label: "Length", kind: "length", default: "0.05 * wavelength", min: 1e-4, max: 1000 },
      { key: "heading", label: "Runs toward", kind: "angle", default: "180 deg", help: "Compass bearing: 0° is north, 90° is east." },
      { key: "droop", label: "Slopes down by", kind: "angle", default: "30 deg", min: -1.571, max: 1.571 },
      wireSize("#14"), MATERIAL, INSULATION, SEGMENTS,
    ],
    terminals: () => [point("near", "Near end", true)],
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
  gamma: {
    type: "gamma", label: "Gamma match", family: "feed", mountsOn: ["element", "mast", "wire"],
    about: "A rod beside a conductor that isn't cut at its feedpoint. The coax goes to the rod, and its shield to the conductor.",
    props: [
      { key: "kind", label: "Kind", kind: "choice", default: "gamma", choices: [["gamma", "Gamma"], ["omega", "Omega (a second capacitor instead of a longer rod)"], ["tee", "T (a rod on both sides)"]] },
      { key: "length", label: "Rod length", kind: "length", default: "0.05 * wavelength", min: 1e-4, max: 500, help: "From the feedpoint to the strap. A longer rod gives a higher impedance." },
      { key: "spacing", label: "Distance between centers", kind: "length", default: "0.006 * wavelength", min: 1e-4, max: 20, help: "From the center of the rod to the center of what it runs along." },
      wireSize("10 mm", "Rod diameter"),
      { key: "series", label: "Series capacitor", kind: "capacitance", default: "", min: 1e-15, empty: "none", help: "It cancels the inductance of the rod. A T has one of this size on each side." },
      { key: "shunt", label: "Second capacitor", kind: "capacitance", default: "", min: 1e-15, empty: "none", when: (b) => kindOf(b) === "omega", help: "From the start of the rod to the conductor. It does what a longer rod would." },
      { key: "side", label: "Rod runs", kind: "choice", default: "above", when: (b, p) => !besideUpright(b, p), choices: [["above", "Above it"], ["below", "Below it"], ["front", "In front of it"], ["behind", "Behind it"]] },
      { key: "heading", label: "Stands off toward", kind: "angle", default: "0 deg", when: besideUpright, help: "Compass bearing: 0° is north, 90° is east." },
    ],
    terminals: (b) => (kindOf(b) === "tee" ? plug("radio", "Feedline side", ["rod1", "rod2"], ["rod 1", "rod 2"]) : plug("radio", "Feedline side", ["rod", "element"])),
  },
  stub: {
    type: "stub", label: "Hairpin or stub", family: "feed", mountsOn: [],
    about: "Something across a feedpoint: a hairpin, a coil, a capacitor, or a short piece of cable. It is solved as a circuit.",
    props: [
      { key: "kind", label: "Kind", kind: "choice", default: "hairpin", choices: [["hairpin", "Hairpin"], ["coil", "Coil"], ["capacitor", "Capacitor"], ["shorted", "Piece of cable, shorted"], ["open", "Piece of cable, open"]] },
      { key: "length", label: "Length", kind: "length", default: "0.03 * wavelength", min: 1e-4, max: 500, when: (b) => ["hairpin", "shorted", "open"].includes(kindOf(b)) },
      { key: "spacing", label: "Distance between centers", kind: "length", default: "50 mm", min: 1e-4, max: 5, when: (b) => kindOf(b) === "hairpin", help: "Between the two sides of the hairpin." },
      { ...wireSize("6 mm", "Diameter"), when: (b) => kindOf(b) === "hairpin" },
      { key: "cable", label: "Type", kind: "choice", default: "RG-213", when: (b) => ["shorted", "open"].includes(kindOf(b)) },
      { key: "inductance", label: "Inductance", kind: "inductance", default: "1 uH", min: 1e-12, when: (b) => kindOf(b) === "coil" },
      { key: "q", label: "Coil Q", kind: "number", default: "200", min: 1, max: 5000, when: (b) => kindOf(b) === "coil" },
      { key: "capacitance", label: "Capacitance", kind: "capacitance", default: "100 pF", min: 1e-15, when: (b) => kindOf(b) === "capacitor" },
    ],
    terminals: () => plug("across", "Across", ["side1", "side2"], ["side 1", "side 2"]),
  },
  network: {
    type: "network", label: "L network", family: "feed", mountsOn: [],
    about: "A coil and a capacitor that match almost anything at one frequency. It is solved as a circuit.",
    props: [
      { key: "kind", label: "Kind", kind: "choice", default: "lowpass", choices: [["lowpass", "Coil in series, capacitor across"], ["highpass", "Capacitor in series, coil across"]] },
      { key: "across", label: "The part across is at", kind: "choice", default: "antenna", choices: [["antenna", "The antenna side (for a high impedance)"], ["line", "The line side (for a low impedance)"]] },
      { key: "inductance", label: "Inductance", kind: "inductance", default: "1 uH", min: 1e-12 },
      { key: "q", label: "Coil Q", kind: "number", default: "200", min: 1, max: 5000 },
      { key: "capacitance", label: "Capacitance", kind: "capacitance", default: "100 pF", min: 1e-15 },
    ],
    terminals: () => [...plug("antenna", "Antenna side", STUDS), ...plug("radio", "Radio side", COAX_PLUG)],
  },
  tuner: {
    type: "tuner", label: "Tuner", family: "feed", mountsOn: [],
    about: "It finds the best match by itself at every frequency, as far as its coil and capacitor go. In the shack, it makes the radio happy but doesn't change the SWR on the feedline.",
    props: [
      { key: "place", label: "Where", kind: "choice", default: "shack", choices: [["shack", "In the shack"], ["remote", "Remote, at the antenna"]], help: "This is where it is drawn. What it does follows from what it is connected to." },
      { key: "inductance", label: "Largest inductance", kind: "inductance", default: "20 uH", min: 1e-9 },
      { key: "capacitance", label: "Largest capacitance", kind: "capacitance", default: "2000 pF", min: 1e-15 },
      { key: "q", label: "Coil Q", kind: "number", default: "150", min: 1, max: 5000 },
    ],
    terminals: (b) => [...plug("antenna", "Antenna side", b.place === "remote" ? STUDS : COAX_PLUG), ...plug("radio", "Radio side", COAX_PLUG)],
  },
  transformer: {
    type: "transformer", label: "Transformer", family: "feed", mountsOn: ["element", "wire", "mast", "boom", "anchor"],
    about: "A balun or unun. It is solved as a circuit, so changing it needs no new simulation.",
    props: [
      { key: "ratio", label: "Ratio", kind: "choice", default: "1:1", choices: ["1:1", "2:1", "4:1", "6:1", "9:1", "49:1", "64:1"].map((r) => [r, r]) },
      { key: "loss", label: "Loss into a matched load", kind: "loss", default: "0 dB", min: 0, max: 20 },
    ],
    terminals: () => [...plug("antenna", "Antenna side", STUDS), ...plug("radio", "Radio side", COAX_PLUG)],
  },
  feedline: {
    type: "feedline", label: "Feedline", family: "feed", mountsOn: [],
    about: "The inside is a circuit with loss. The outside of a coax shield is a wire that can radiate.",
    props: [
      { key: "cable", label: "Type", kind: "choice", default: "RG-213" },
      { key: "length", label: "Length", kind: "length", default: "20 m", min: 0, max: 5000 },
      { key: "outside", label: "Outside of the shield", kind: "choice", default: "ignore", choices: [["ignore", "Ignore"], ["include", "Include as a wire"]] },
    ],
    terminals: (b) => {
      const names = isBalanced(b) ? TWO_WIRES : COAX_PLUG, labels: [string, string] = isBalanced(b) ? ["wire 1", "wire 2"] : COAX_PLUG;
      return [...plug("antenna", "Antenna end", names, labels), ...plug("radio", "Radio end", names, labels)];
    },
  },
  choke: {
    type: "choke", label: "Choke", family: "feed", mountsOn: ["feedline"],
    about: "Stops current on the outside of the coax. Slide it to see what changes.",
    props: [{ key: "impedance", label: "Choking impedance", kind: "resistance", default: "5 kohm", min: 0, max: 1e7 }],
    terminals: () => [],
  },
  radio: {
    type: "radio", label: "Radio", family: "feed", mountsOn: [],
    about: "Where the power goes in. SWR is measured here. An amplifier needs no part of its own: set its power here.",
    props: [
      { key: "power", label: "Power", kind: "power", default: "100 W", min: 0.001, max: 1e6 },
      { key: "impedance", label: "Reference impedance", kind: "resistance", default: "50 ohm", min: 1, max: 5000 },
    ],
    terminals: () => plug("antenna", "Antenna jack", COAX_PLUG),
  },
};

/** A wire whose far end goes back to its own start. */
export const isLoop = (b: Block) => b.type === "wire" && b.to?.on === b.id;

/** The choices for how a wire is set depend on whether its far end is tied to something. */
export const wireSetBy = (b: Block): [string, string][] => isLoop(b) ? [["supports", "Where its supports are"]] : b.to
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

/** The two terminals of a plug or a feedpoint, signal first. Null when the part has none of that name. */
export function plugOf(b: Block, p: Project, plug: string): [string, string] | null {
  const t = terminalsOf(b, p).filter((x) => x.spec.plug?.id === plug);
  return t.length === 2 ? [t[0].ref, t[1].ref] : null;
}

/** Everything that holds a part, with the setting that says so. */
export const tiesOf = (b: Block): { key: string; mount: Mount }[] => b.type === "wire"
  ? [...(b.from ? [{ key: "from", mount: b.from }] : []), ...(b.via ?? []).map((mount, i) => ({ key: `via${i}`, mount })), ...(b.to ? [{ key: "to", mount: b.to }] : [])]
  : b.mount ? [{ key: "mount", mount: b.mount }] : [];

/** Whether a terminal is connected to what its own part is tied to, without a line. */
export function isBonded(b: Block, p: Project, terminal: string): boolean {
  if (isLoop(b) && b.to!.bonded && (terminal === "near" || terminal === "far")) return true;
  const m = b.type === "wire" ? (terminal === "near" ? b.from : terminal === "far" ? b.to : undefined) : (b.type === "radials" || b.type === "counterpoise") && terminal === endIds(b)[0] ? b.mount : undefined;
  const on = m?.bonded ? parentOf(b, p, m) : undefined;
  return !!on && conducts(on);
}

/** Splits `coax.antenna.pin` into the part and its terminal. */
export function parseTerminal(ref: string): { block: string; terminal: string } | null {
  const i = ref.indexOf(".");
  return i > 0 && i < ref.length - 1 ? { block: ref.slice(0, i), terminal: ref.slice(i + 1) } : null;
}
