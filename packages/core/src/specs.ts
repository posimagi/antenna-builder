// What each block is: its settings, defaults, and terminals. The settings panel and the file reader both use this.

import type { Block, BlockType, Mount, Project } from "./project.ts";
import type { Kind } from "./units.ts";

/** An aperture is a dish or a horn: a surface that radiates, which engines for conductors can't handle. */
export type Family = "support" | "conductor" | "aperture" | "feed";

export interface PropSpec {
  key: string;
  label: string;
  kind: Kind | "choice" | "flag" | "place" | "text";
  default: string | boolean;
  /** What it is unless something is set, where that depends on the part's other settings. */
  usual?: (b: Block) => string | undefined;
  choices?: [value: string, label: string][];
  min?: number;
  max?: number;
  whole?: boolean;
  /** Hidden when it has no effect. */
  when?: (b: Block, p: Project) => boolean;
  help?: string;
  /** What the field says while nothing is set. */
  empty?: string | ((b: Block) => string);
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

/** A word in the one spelling that others are compared with: RG58 is RG-58, “window line” is Window line, and aluminium is aluminum. */
export const plainWord = (s: string) => s.toLowerCase().replaceAll("aluminium", "aluminum").replace(/,.*$/s, "").replace(/\/u\s*$/, "").replace(/[\s_-]+/g, "");
/** The choice that a file means, by its name there or by what the app calls it. */
export function meantBy(text: string, choices: readonly (readonly [value: string, label: string])[]): string | undefined {
  if (choices.some(([v]) => v === text)) return text;
  const words = [text, ...(/^\d+$/.test(text) ? [`${text}:1`] : [])].map(plainWord), hits = choices.filter(([v, label]) => words.some((w) => w === plainWord(v) || w === plainWord(label)));
  return hits.length === 1 ? hits[0][0] : undefined;
}

/** What people call the named places along something. */
const PLACE_NAMES: Record<string, string> = { start: "Start", center: "Center", end: "End", base: "Base", top: "Top", near: "Near end", far: "Far end", end1: "End 1", end2: "End 2", focus: "Focus" };
/** “Near end” for `near`, and nothing for a distance or a percentage. */
export function placeName(place: string): string | undefined {
  const t = place.trim().toLowerCase();
  return Object.hasOwn(PLACE_NAMES, t) ? PLACE_NAMES[t] : /^bend \d+$/.test(t) ? `B${t.slice(1)}` : undefined;
}
/** The other way around, for what was typed. Anything else stays as it is. */
export function placeFrom(text: string): string {
  const t = text.trim().toLowerCase().replace(/^the\s+/, "").replace(/^(?:centre|middle)$/, "center").replace(/^bottom$/, "base");
  return Object.keys(PLACE_NAMES).find((k) => PLACE_NAMES[k].toLowerCase() === t) ?? (placeName(t) ? t : text);
}

/** How much of a length “33%” is, also with a decimal comma. */
export const shareOf = (text: string): number | null => { const m = /^\s*(-?\d+(?:[.,]\d+)?)\s*%\s*$/.exec(text); return m && +m[1].replace(",", ".") / 100; };

/** Where something sits on the part that carries it, if nothing is said about it. */
export const usualPlace = (on: Block): string => (isPost(on.type) ? "top" : on.type === "dish" ? "focus" : on.type === "element" && isUpright(on) ? "base" : on.type === "wire" ? "near" : "center");

export const feedPlace = (b: Block): string => {
  const f = b.feed;
  return typeof f === "string" && f ? f : b.type === "element" && isUpright(b) ? "base" : "center";
};
const endFed = (b: Block) => /^(base|start|end|top|near|far|end1|end2|0+([.,]0*)?\s*(m|cm|mm|ft|in|'|"|%)?|100([.,]0*)? ?%)$/i.test(feedPlace(b).trim());
/** An element that crosses a boom made of metal, which takes some inductance from it. */
export const onMetalBoom = (b: Block, p: Project) => { const on = b.type === "element" ? parentOf(b, p) : undefined; return on?.type === "boom" && on.metal === true; };
const crossesOnTop = (b: Block) => b.crosses === "top";
/** Fed through a rod beside it. Such a conductor has no gap of its own, whatever its other settings say. */
export const isMatched = (b: Block, p: Project) => p.blocks.some((x) => x.type === "gamma" && x.mount?.on === b.id);
/** Connected to the feedline, at a feedpoint of its own or through a gamma match. */
export const isDriven = (b: Block, p: Project) => b.fed === true || isMatched(b, p);
/** Which end the feedline goes to, for a conductor that is fed at an end. */
export const fedEnd = (b: Block, p: Project): "start" | "end" | null =>
  b.fed !== true || !endFed(b) || isMatched(b, p) ? null : /^(end|top|far|end2|100([.,]0*)? ?%)$/i.test(feedPlace(b).trim()) ? "end" : "start";
/** Whether a feedpoint splits it somewhere along its length. */
const isSplit = (b: Block, p: Project) => b.fed === true && !endFed(b) && !isMatched(b, p);
/** An element with a second conductor beside it, joined to it at both ends. */
export const isFolded = (b: Block, p: Project) => b.type === "element" && b.folded === true && isSplit(b, p);

const MATERIAL: PropSpec = {
  key: "material", label: "Material", kind: "choice", default: "copper",
  choices: [["copper", "Copper"], ["aluminum", "Aluminum"], ["steel", "Galvanized steel"], ["stainless", "Stainless steel"], ["perfect", "Lossless"]],
};
const INSULATION: PropSpec = {
  key: "insulation", label: "Insulation", kind: "choice", default: "none",
  choices: [["none", "Bare"], ["thin", "Thin"], ["pvc", "House wire"]],
  help: "Adds a few percent of electrical length. Thin is 0.4 mm of plastic, and house wire has 0.8 mm. The effect is an estimate.",
};
const STEEPEST = (85 * Math.PI) / 180 + 1e-9; // of arms and radials that slope down
const wireSize = (d: string, label = "Wire size"): PropSpec => ({
  key: "diameter", label, kind: "length", default: d, min: 1e-7, max: 2, help: "A wire gauge such as #14, or a diameter such as 25 mm or 1/2 in.",
});
const SEGMENTS: PropSpec = {
  key: "segments", label: "Segments", kind: "number", default: "", min: 1, max: 2000, whole: true, empty: "automatic",
  help: "Number of equal pieces for the calculation. Leave empty for automatic.",
};
const metalProps = (diameter: string): PropSpec[] => [
  { key: "metal", label: "Made of", kind: "flag", default: false, choices: [["false", "Wood or fiberglass"], ["true", "Metal"]], help: "Only conductive materials contribute to the calculation." },
  { ...wireSize(diameter, "Diameter"), when: (b) => b.metal === true },
];
/** The f/D of a dish for which nothing is said: usual for one with its feed in the middle, and for satellite dishes. */
export const usualFocal = (b: Block) => (b.kind === "offset" ? "0.65" : "0.4");
/** Whether a horn has a direction of its own. In front of a dish, it looks at that. */
const aimed = (b: Block, p: Project) => parentOf(b, p)?.type !== "dish";
const TILT: PropSpec = { key: "tilt", label: "Points up by", kind: "angle", default: "0 deg", min: -1.571, max: 1.571, help: "0° is the horizon, 90° is straight up." };
const onCore = (b: Block) => b.setBy === "core", inAir = (b: Block) => b.setBy === "air";
/** The coil in a part, given by its inductance or by its size. */
const COIL = (inductance: string, min: number): PropSpec[] => [
  { key: "setBy", label: "Coil defined by", kind: "choice", default: "inductance", choices: [["inductance", "Inductance"], ["size", "Turns and size"]], when: hasCoil },
  { key: "inductance", label: "Inductance", kind: "inductance", default: inductance, min, when: hasCoil },
  { key: "turns", label: "Turns", kind: "number", default: "10", min: 1, max: 10000, when: coilBySize, help: "Can be a fraction, such as 18.5." },
  { key: "coilDiameter", label: "Coil diameter", kind: "length", default: "50 mm", min: 1e-4, max: 5, when: coilBySize, help: "From the center of the wire on one side to that on the other." },
  { key: "coilLength", label: "Coil length", kind: "length", default: "35 mm", min: 1e-4, max: 20, when: coilBySize, help: "The number of turns times the distance between the centers of two neighboring turns." },
  { key: "coilWire", label: "Coil wire", kind: "length", default: "#14", min: 1e-6, max: 0.1, when: coilBySize, help: "A wire gauge such as #14, or a diameter such as 2 mm." },
  { key: "q", label: "Coil Q", kind: "number", default: "200", min: 1, max: 5000, when: hasCoil },
];
const FED = (b: Block, p: Project) => b.fed === true && !isMatched(b, p);
export const kindOf = (b: Block) => String(b.kind ?? SPECS[b.type].props[0].default);
export const hasCoil = (b: Block) => b.type === "network" || (b.type === "load" && ["coil", "trap"].includes(kindOf(b))) || (b.type === "stub" && kindOf(b) === "coil");
/** Whether the inductance of a coil follows from its turns and its size. */
export const coilBySize = (b: Block) => hasCoil(b) && b.setBy === "size";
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

/** Supports that things hang on, and that never conduct. They only differ in how they are drawn. */
const FIXED: BlockType[] = ["tree", "building", "anchor"];
/** Whether it stands on the ground and holds things at a height. */
export const isPost = (type: string) => type === "mast" || FIXED.includes(type as BlockType);
const height = (usual: string, help?: string): PropSpec => ({ key: "height", label: "Height", kind: "length", default: usual, min: 1e-5, max: 1000, ...(help ? { help } : {}) });

export const SPECS: Record<BlockType, BlockSpec> = {
  mast: {
    type: "mast", label: "Mast", family: "support", mountsOn: ["ground"],
    about: "Sets the height of what it carries.",
    props: [height("10 m"), ...metalProps("50 mm")],
    terminals: () => [],
  },
  tree: {
    type: "tree", label: "Tree", family: "support", mountsOn: ["ground"],
    about: "Holds things at the end of a branch. It isn't part of the simulation.",
    props: [height("10 m")], terminals: () => [],
  },
  building: {
    type: "building", label: "Building", family: "support", mountsOn: ["ground"],
    about: "Holds things at the edge of its roof. It isn't part of the simulation.",
    props: [height("6 m", "The edge of the roof.")], terminals: () => [],
  },
  anchor: {
    type: "anchor", label: "Anchor point", family: "support", mountsOn: ["ground"],
    about: "A stake, or another fixed point. It isn't part of the simulation.",
    props: [height("6 m")], terminals: () => [],
  },
  boom: {
    type: "boom", label: "Boom", family: "support", mountsOn: ["mast", ...FIXED],
    about: "Sets the spacing of the elements on it.",
    props: [
      { key: "length", label: "Length", kind: "length", default: "5.4 m", min: 1e-5, max: 1000 },
      { key: "heading", label: "Points toward", kind: "angle", default: "0 deg", help: "Compass bearing: 0° is north, 90° is east." },
      { key: "attach", label: "Held at", kind: "place", default: "center", help: "The point of the boom that sits on the mast." },
      ...metalProps("50 mm").map((x) => (x.key === "diameter" ? { ...x, help: "For a square boom, enter 1.18 times its side." } : x)),
      { key: "wall", label: "Wall", kind: "length", default: "", min: 1e-6, max: 1, empty: "5% of the diameter", help: "How thick the metal is. It matters for insulated elements that go through the boom.",
        when: (b, p) => b.metal === true && p.blocks.some((x) => x.mount?.on === b.id && onMetalBoom(x, p) && !crossesOnTop(x) && x.mount.bonded !== true) },
    ],
    terminals: () => [],
  },
  element: {
    type: "element", label: "Element", family: "conductor", mountsOn: ["boom", "mast", "ground", ...FIXED],
    about: "A rod or wire that radiates.",
    props: [
      { key: "length", label: "Length", kind: "length", default: "0.48 * wavelength", min: 1e-5, max: 5000 },
      { key: "fed", label: "Role", kind: "flag", default: false, when: (b, p) => !isMatched(b, p), choices: [["true", "Driven"], ["false", "Parasitic"]], help: "A driven element is connected to the feedline. A parasitic one is a reflector or a director." },
      { key: "feed", label: "Fed at", kind: "place", default: "", when: FED, help: "The center, the base, a distance such as 3 m, or a percentage such as 33%." },
      { key: "orientation", label: "Direction", kind: "choice", default: "", choices: [["across", "Horizontal"], ["upright", "Vertical"]] },
      { key: "droop", label: "Arms droop by", kind: "angle", default: "0 deg", min: 0, max: STEEPEST, when: (b) => !isUpright(b), help: "0° is straight. 45° makes an inverted V." },
      { key: "bend", label: "Ends", kind: "choice", default: "none", when: (b) => !isUpright(b),
        choices: [["none", "Straight"], ["down", "Bent down"], ["up", "Bent up"], ["forward", "Bent forward"], ["back", "Bent back"]], help: "Bent ends make an element shorter from side to side, as in a Moxon." },
      { key: "bendLength", label: "Bent length", kind: "length", default: "0.07 * wavelength", min: 1e-5, max: 1000, when: (b) => !isUpright(b) && (b.bend ?? "none") !== "none", help: "Of each bent end. It is part of the length above, not extra." },
      { key: "folded", label: "Conductors", kind: "flag", default: false, when: isSplit, choices: [["false", "One"], ["true", "Two (folded)"]], help: "Two make a folded dipole, with about four times the impedance." },
      { key: "foldSpacing", label: "Spacing", kind: "length", default: "50 mm", min: 1e-6, max: 10, when: (b, p) => isSplit(b, p) && b.folded === true, help: "Between the centers of the two conductors, in air. The plastic of ribbon line makes a difference that isn't included." },
      { key: "foldDiameter", label: "Second diameter", kind: "length", default: "", min: 1e-7, max: 2, empty: "the same", when: (b, p) => isSplit(b, p) && b.folded === true, help: "A thicker second conductor raises the impedance, a thinner one lowers it." },
      wireSize("25 mm", "Diameter"),
      { key: "crosses", label: "Crosses it", kind: "choice", default: "through", when: onMetalBoom, choices: [["through", "Through the middle"], ["top", "On top"]], help: "A metal boom makes an element act shorter, most of all one that goes through and is connected." },
      { key: "gap", label: "Gap to it", kind: "length", default: "0 mm", min: 0, max: 1, when: (b, p) => onMetalBoom(b, p) && crossesOnTop(b), help: "From the metal of the boom to the element. 0 if they touch." },
      MATERIAL, INSULATION,
      { key: "taper", label: "Tube sections", kind: "text", default: "", when: (b) => !isUpright(b),
        empty: "one diameter", help: "From the center outward: diameter x length, such as 25 mm x 1.8 m, 19 mm x 1.7 m, 12 mm. The last one runs to the tip." },
      SEGMENTS,
    ],
    terminals: (b, p) => {
      const fed = fedEnd(b, p), ends = isUpright(b) ? [point("base", "Base", fed === "start"), point("top", "Top", fed === "end")] : [point("end1", "End 1", fed === "start"), point("end2", "End 2", fed === "end")];
      return isSplit(b, p) ? [...arms(), ...ends] : ends;
    },
  },
  wire: {
    type: "wire", label: "Wire", family: "conductor", mountsOn: ["mast", ...FIXED, "boom", "element", "wire", "ground"],
    about: "A wire between two supports, or from one support to a point you describe.",
    props: [
      { key: "setBy", label: "Defined by", kind: "choice", default: "", help: "The values that you give. The others are computed from them, and a support at the far end moves to fit." },
      { key: "length", label: "Length", kind: "length", default: "20 m", min: 1e-5, max: 5000 },
      { key: "spacing", label: "Ground distance", kind: "length", default: "20 m", min: 0, max: 5000 },
      { key: "endHeight", label: "Height of far end", kind: "length", default: "2 m", min: -5, max: 1000 },
      { key: "slope", label: "Slopes down by", kind: "angle", default: "30 deg", min: -1.571, max: 1.571 },
      { key: "heading", label: "Runs toward", kind: "angle", default: "0 deg", when: (b) => !b.to, help: "Compass bearing: 0° is north, 90° is east." },
      { key: "fed", label: "Feedpoint", kind: "flag", default: false, when: (b, p) => !isMatched(b, p), choices: [["false", "At an end, or none"], ["true", "Along the wire"]], help: "At an end, the feedline is connected to that end. Along the wire, a feedpoint splits it in two." },
      { key: "feed", label: "Fed at", kind: "place", default: "center", when: FED, help: "The center, a distance such as 6.7 m, or a percentage such as 33%." },
      wireSize("#14"), MATERIAL, INSULATION, SEGMENTS,
    ],
    terminals: (b, p) => [...(isSplit(b, p) ? arms(["Arm 1, toward the near end", "Arm 2, toward the far end"]) : []), point("near", "Near end"), point("far", "Far end")],
  },
  radials: {
    type: "radials", label: "Radials", family: "conductor", mountsOn: ["element", "ground", "mast", "wire"],
    about: "A set of equal wires spread around the base of a vertical.",
    props: [
      { key: "count", label: "How many", kind: "number", default: "16", min: 1, max: 180, whole: true },
      { key: "length", label: "Length of each", kind: "length", default: "0.25 * wavelength", min: 1e-5, max: 1000 },
      { key: "placement", label: "Placement", kind: "choice", default: "buried", choices: [["buried", "Buried"], ["surface", "On the ground"], ["raised", "Raised"]] },
      { key: "depth", label: "Depth", kind: "length", default: "5 cm", min: 1e-5, max: 2, when: (b) => (b.placement ?? "buried") === "buried" },
      { key: "droop", label: "Droop by", kind: "angle", default: "0 deg", min: 0, max: STEEPEST, when: (b) => b.placement === "raised" },
      wireSize("#14"), MATERIAL, INSULATION, SEGMENTS,
    ],
    terminals: () => [point("hub", "Hub", true)],
  },
  counterpoise: {
    type: "counterpoise", label: "Counterpoise", family: "conductor", mountsOn: ["wire", "element", "mast", ...FIXED],
    about: "A short return wire for an end-fed antenna.",
    props: [
      { key: "length", label: "Length", kind: "length", default: "0.05 * wavelength", min: 1e-5, max: 1000 },
      { key: "heading", label: "Runs toward", kind: "angle", default: "180 deg", help: "Compass bearing: 0° is north, 90° is east." },
      { key: "droop", label: "Slopes down by", kind: "angle", default: "30 deg", min: -1.571, max: 1.571 },
      wireSize("#14"), MATERIAL, INSULATION, SEGMENTS,
    ],
    terminals: () => [point("near", "Near end", true)],
  },
  dish: {
    type: "dish", label: "Dish", family: "aperture", mountsOn: ["mast", ...FIXED],
    about: "A parabolic reflector, with a feedhorn at its focus.",
    props: [
      { key: "kind", label: "Kind", kind: "choice", default: "prime", choices: [["prime", "Prime focus"], ["offset", "Offset"]], help: "The feed of an offset dish is below the beam, where it has no shadow. Most satellite dishes are offset." },
      { key: "diameter", label: "Diameter", kind: "length", default: "60 cm", min: 1e-4, max: 1e5, help: "Across. An offset dish is a little taller than that." },
      { key: "focal", label: "f/D", kind: "number", default: "", min: 0.15, max: 3, empty: usualFocal, help: "Focal length divided by diameter. For an offset dish, that of a round one that its feed sees under the same angle: 0.6 to 0.8 for most." },
      { key: "heading", label: "Points toward", kind: "angle", default: "0 deg", help: "Compass bearing: 0° is north, 90° is east." },
      TILT,
      { key: "error", label: "Surface error", kind: "length", default: "0.5 mm", min: 0, max: 1, help: "Average distance from the ideal shape (RMS)." },
    ],
    terminals: () => [],
  },
  horn: {
    type: "horn", label: "Feedhorn", family: "aperture", mountsOn: ["dish", "mast", ...FIXED],
    about: "An open waveguide or a horn, in front of a dish or by itself.",
    props: [
      { key: "kind", label: "Kind", kind: "choice", default: "round", choices: [["round", "Round"], ["rect", "Rectangular"], ["known", "Defined by its beamwidth"]], help: "Beamwidth is for horns with rings, steps, or a septum." },
      { key: "diameter", label: "Diameter", kind: "length", default: "0.76 * wavelength", min: 1e-5, max: 1e4, when: (b) => kindOf(b) === "round", help: "Of the opening, inside." },
      { key: "width", label: "H-plane width", kind: "length", default: "0.76 * wavelength", min: 1e-5, max: 1e4, when: (b) => kindOf(b) === "rect", help: "Of the opening, inside, across the electric field. This is the wide side of the waveguide." },
      { key: "height", label: "E-plane width", kind: "length", default: "0.34 * wavelength", min: 1e-5, max: 1e4, when: (b) => kindOf(b) === "rect", help: "Of the opening, inside, along the electric field. This is the narrow side of the waveguide." },
      { key: "flare", label: "Flare length", kind: "length", default: "0 mm", min: 0, max: 1e5, when: (b) => kindOf(b) !== "known", help: "From where the waveguide begins to widen to the opening. 0 for an open pipe." },
      { key: "beam", label: "10 dB beamwidth", kind: "angle", default: "120 deg", min: 0.05, max: 2.96, when: (b) => kindOf(b) === "known", help: "The full angle between the directions where it is 10 dB down." },
      { key: "polarization", label: "Polarization", kind: "choice", default: "horizontal", choices: [["horizontal", "Horizontal"], ["vertical", "Vertical"], ["circular", "Circular"]] },
      { key: "heading", label: "Points toward", kind: "angle", default: "0 deg", when: aimed, help: "Compass bearing: 0° is north, 90° is east." },
      { ...TILT, when: aimed },
      { key: "swr", label: "SWR", kind: "number", default: "1.2", min: 1, max: 100, help: "At its connector, as measured or from a data sheet. It isn't computed." },
    ],
    terminals: () => plug("feedpoint", "Connector", COAX_PLUG),
  },
  load: {
    type: "load", label: "Coil or trap", family: "feed", mountsOn: ["element", "wire", "counterpoise"],
    about: "A coil, linear loading, a trap, a capacitor, or a resistor in series with the conductor it sits on.",
    props: [
      { key: "kind", label: "Kind", kind: "choice", default: "coil", choices: [["coil", "Coil"], ["linear", "Linear loading"], ["trap", "Trap"], ["capacitor", "Capacitor"], ["resistor", "Resistor"]], help: "Linear loading is wire folded back along the conductor. A trap is a coil and a capacitor in parallel." },
      ...COIL("10 uH", 0),
      { key: "capacitance", label: "Capacitance", kind: "capacitance", default: "50 pF", min: 1e-15, when: (b) => ["capacitor", "trap"].includes(String(b.kind)) },
      { key: "resistance", label: "Resistance", kind: "resistance", default: "450 ohm", min: 0, when: (b) => b.kind === "resistor" },
      { key: "length", label: "Folded length", kind: "length", default: "0.05 * wavelength", min: 1e-5, max: 500, when: (b) => b.kind === "linear", help: "From the gap in the conductor to the fold. The wire goes there and back." },
      { key: "runs", label: "Folded toward", kind: "choice", default: "in", choices: [["in", "The feedpoint"], ["out", "The tip"]], when: (b) => b.kind === "linear" },
      { key: "spacing", label: "Spacing", kind: "length", default: "0.003 * wavelength", min: 1e-6, max: 20, when: (b) => b.kind === "linear", help: "Between the centers of the conductor and of both wires, which are equally far apart." },
      { ...wireSize("#12"), when: (b) => b.kind === "linear" },
      { key: "side", label: "Runs", kind: "choice", default: "above", when: (b, p) => b.kind === "linear" && !besideUpright(b, p), choices: [["above", "Above it"], ["below", "Below it"], ["front", "In front of it"], ["behind", "Behind it"]] },
      { key: "heading", label: "Stands off toward", kind: "angle", default: "0 deg", when: (b, p) => b.kind === "linear" && besideUpright(b, p), help: "Compass bearing: 0° is north, 90° is east." },
    ],
    terminals: () => [],
  },
  gamma: {
    type: "gamma", label: "Gamma match", family: "feed", mountsOn: ["element", "mast", "wire"],
    about: "A rod beside a conductor that isn't cut at its feedpoint. The coax goes to the rod, and its shield to the conductor.",
    props: [
      { key: "kind", label: "Kind", kind: "choice", default: "gamma", choices: [["gamma", "Gamma"], ["omega", "Omega"], ["tee", "T"]], help: "An omega match has a second capacitor instead of a longer rod. A T match has a rod on both sides." },
      { key: "length", label: "Rod length", kind: "length", default: "0.05 * wavelength", min: 1e-5, max: 500, help: "From the feedpoint to the strap. A longer rod gives a higher impedance." },
      { key: "spacing", label: "Spacing", kind: "length", default: "0.006 * wavelength", min: 1e-6, max: 20, help: "From the center of the rod to the center of what it runs along." },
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
    about: "A hairpin, coil, capacitor, or short piece of cable across a feedpoint. It is calculated as a circuit, so it doesn't radiate.",
    props: [
      { key: "kind", label: "Kind", kind: "choice", default: "hairpin", choices: [["hairpin", "Hairpin"], ["coil", "Coil"], ["capacitor", "Capacitor"], ["shorted", "Shorted cable"], ["open", "Open cable"]] },
      { key: "length", label: "Length", kind: "length", default: "0.03 * wavelength", min: 1e-5, max: 500, when: (b) => ["hairpin", "shorted", "open"].includes(kindOf(b)) },
      { key: "spacing", label: "Spacing", kind: "length", default: "50 mm", min: 1e-6, max: 20, when: (b) => kindOf(b) === "hairpin", help: "Between the centers of its two sides." },
      { ...wireSize("6 mm", "Diameter"), when: (b) => kindOf(b) === "hairpin" },
      { key: "cable", label: "Type", kind: "choice", default: "RG-213", when: (b) => ["shorted", "open"].includes(kindOf(b)) },
      ...COIL("1 uH", 1e-12),
      { key: "capacitance", label: "Capacitance", kind: "capacitance", default: "100 pF", min: 1e-15, when: (b) => kindOf(b) === "capacitor" },
    ],
    terminals: () => plug("across", "Across", ["side1", "side2"], ["side 1", "side 2"]),
  },
  network: {
    type: "network", label: "L network", family: "feed", mountsOn: [],
    about: "A coil and a capacitor that match an antenna at one frequency.",
    props: [
      { key: "kind", label: "Kind", kind: "choice", default: "lowpass", choices: [["lowpass", "Low-pass"], ["highpass", "High-pass"]], help: "Low-pass has the coil in series and the capacitor across. High-pass has the capacitor in series and the coil across." },
      { key: "across", label: "Part across is on", kind: "choice", default: "antenna", choices: [["antenna", "Antenna side"], ["line", "Radio side"]], help: "On the antenna side for a high impedance, and on the radio side for a low one." },
      ...COIL("1 uH", 1e-12),
      { key: "capacitance", label: "Capacitance", kind: "capacitance", default: "100 pF", min: 1e-15 },
    ],
    terminals: () => [...plug("antenna", "Antenna side", STUDS), ...plug("radio", "Radio side", COAX_PLUG)],
  },
  tuner: {
    type: "tuner", label: "Tuner", family: "feed", mountsOn: [],
    about: "Finds the lowest SWR at every frequency, within the range of its coil and capacitor.",
    props: [
      { key: "place", label: "Where", kind: "choice", default: "shack", choices: [["shack", "In the shack"], ["remote", "At the antenna"]], help: "Where it is drawn. The connections decide what it does." },
      { key: "inductance", label: "Largest inductance", kind: "inductance", default: "20 uH", min: 1e-9 },
      { key: "capacitance", label: "Largest capacitance", kind: "capacitance", default: "2000 pF", min: 1e-15 },
      { key: "q", label: "Coil Q", kind: "number", default: "150", min: 1, max: 5000 },
    ],
    terminals: (b) => [...plug("antenna", "Antenna side", b.place === "remote" ? STUDS : COAX_PLUG), ...plug("radio", "Radio side", COAX_PLUG)],
  },
  transformer: {
    type: "transformer", label: "Transformer", family: "feed", mountsOn: ["element", "wire", "mast", "boom", ...FIXED],
    about: "A balun or unun, which changes the impedance by its ratio.",
    props: [
      { key: "ratio", label: "Ratio", kind: "choice", default: "1:1", choices: ["1:1", "2:1", "4:1", "6:1", "9:1", "49:1", "64:1"].map((r) => [r, r]) },
      { key: "kind", label: "Type", kind: "choice", default: "balun", usual: (b) => (parseFloat(propText(b, "ratio")) >= 9 ? "unun" : undefined), choices: [["balun", "Balun"], ["unun", "Unun"]],
        help: "An unun connects the coax shield to the antenna's return. A balun keeps them apart. From 9:1 up, it is an unun unless set otherwise." },
      { key: "loss", label: "Loss", kind: "loss", default: "0 dB", min: 0, max: 20, help: "Into a matched load." },
    ],
    terminals: () => [...plug("antenna", "Antenna side", STUDS), ...plug("radio", "Radio side", COAX_PLUG)],
  },
  feedline: {
    type: "feedline", label: "Feedline", family: "feed", mountsOn: [],
    about: "Coax or ladder line, with its loss.",
    props: [
      { key: "cable", label: "Type", kind: "choice", default: "RG-213" },
      { key: "length", label: "Length", kind: "length", default: "20 m", min: 0, max: 5000 },
      { key: "outside", label: "Outside of shield", kind: "choice", default: "ignore", choices: [["ignore", "Ignored"], ["include", "Included"]], help: "The outside of a coax shield can carry current and radiate. Included, it is a wire straight down from the feedpoint." },
    ],
    terminals: (b) => {
      const names = isBalanced(b) ? TWO_WIRES : COAX_PLUG, labels: [string, string] = isBalanced(b) ? ["wire 1", "wire 2"] : COAX_PLUG;
      return [...plug("antenna", "Antenna end", names, labels), ...plug("radio", "Radio end", names, labels)];
    },
  },
  choke: {
    type: "choke", label: "Choke", family: "feed", mountsOn: ["feedline"],
    about: "Stops current on the outside of coax.",
    props: [
      { key: "setBy", label: "Defined by", kind: "choice", default: "impedance", choices: [["impedance", "Impedance"], ["core", "Ferrite core"], ["air", "Air core"]] },
      { key: "impedance", label: "Impedance", kind: "resistance", default: "5 kohm", min: 0, max: 1e7, help: "For current on the outside of the coax." },
      { key: "core", label: "Core", kind: "choice", default: "FT240", choices: [["FT240", "FT240, 61 mm"], ["FT140", "FT140, 36 mm"], ["bead", "Bead, 26 × 29 mm"]], when: onCore },
      { key: "ferrite", label: "Ferrite", kind: "choice", default: "31", choices: ["31", "43", "52", "61"].map((m) => [m, `Type ${m}`]), when: onCore },
      { key: "cores", label: "Number of cores", kind: "number", default: "1", min: 1, max: 100, whole: true, when: onCore, help: "Side by side, with every turn through all of them." },
      { key: "turns", label: "Turns", kind: "number", default: "12", min: 1, max: 100, when: (b) => onCore(b) || inAir(b), help: "On a core, how many times the coax goes through the hole." },
      { key: "coilDiameter", label: "Coil diameter", kind: "length", default: "120 mm", min: 0.01, max: 5, when: inAir, help: "From the center of the coax on one side to that on the other." },
      { key: "coilLength", label: "Coil length", kind: "length", default: "108 mm", usual: (b) => { const n = Number(propText(b, "turns")); return n > 0 ? `${+(9 * n).toFixed(1)} mm` : undefined; }, min: 1e-3, max: 20, when: inAir, help: "The number of turns times the distance between the centers of two neighboring turns." },
    ],
    terminals: () => [],
  },
  radio: {
    type: "radio", label: "Radio", family: "feed", mountsOn: [],
    about: "The transmitter. SWR is measured here.",
    props: [
      { key: "power", label: "Power", kind: "power", default: "100 W", min: 0.001, max: 1e6, help: "With an amplifier, this is what comes out of it." },
      { key: "impedance", label: "Impedance", kind: "resistance", default: "50 ohm", min: 1, max: 5000, help: "SWR is 1 at this impedance." },
    ],
    terminals: () => plug("antenna", "Antenna jack", COAX_PLUG),
  },
};

/** A wire whose far end goes back to its own start. */
export const isLoop = (b: Block) => b.type === "wire" && b.to?.on === b.id;

/** The choices for how a wire is set depend on whether its far end is tied to something. */
export const wireSetBy = (b: Block): [string, string][] => isLoop(b) ? [["supports", "Its supports"]] : b.to
  ? [["supports", "Its supports"], ["length", "Its length"], ["spacing", "Ground distance"]]
  : [["length+slope", "Length and slope"], ["length+height", "Length and height"], ["spacing+height", "Distance and height"]];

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
  const spec = propSpec(b, key);
  return spec?.usual?.(b) ?? String(spec?.default ?? "");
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
