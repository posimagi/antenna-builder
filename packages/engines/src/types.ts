// What the rest of the app knows about an engine. Nothing outside this package may depend on a particular one.

import type { Issue, Compiled, Mesh, MeshRules, Ground, UnitSystem } from "@app/core";

export interface EngineInfo {
  id: string;
  name: string;
  path: string;
  /** Build marker printed by the engine, such as `x13`. */
  version: string | null;
  ok: boolean;
  /** How it wants conductors divided, unless the project asks for something else. */
  rules: MeshRules;
  /** In plain words, when something is wrong or worth knowing. */
  problem?: string;
  /** This is some other program, so it's worth trying whether it is another engine. */
  stranger?: boolean;
  notes: string[];
}

export interface Capabilities { buriedWires: boolean; sourceAt: "segment-end" | "segment-center"; maxSegments: number }

/** Directions of a pattern: theta from straight up, phi counterclockwise from north. */
export interface Grid { thetas: number; phis: number; dTheta: number; dPhi: number }

export interface Job {
  mesh: Mesh;
  /** MHz. The first is run first, so put the one the user is looking at there. */
  frequencies: number[];
  /** Frequencies that also need a radiation pattern and wire currents. */
  patterns: number[];
  /** A rough pattern takes a fraction of the time: `only` stops there, `first` follows it with the full one. */
  rough?: "only" | "first";
}

/** What the antenna does at one frequency, per volt at each port. */
export interface FrequencyResult {
  f: number;
  ports: number;
  /** Current into port r for one volt at port c: re, im, row by row. */
  y: Float64Array;
  grid?: Grid;
  /** The pattern has wide steps. */
  rough?: boolean;
  /** For each port and direction: E-theta re, im, E-phi re, im, in volts at unit distance. */
  fields?: Float32Array;
  /** For a single-port engine, dish, or horn, gain in each direction, not in dB, for the power that goes into its one port. */
  power?: Float32Array;
  /** The strongest direction, for a beam that is narrower than the steps of the grid, and the share of its power that isn't lost in the ground. */
  peak?: { gain: number; elevation: number; bearing: number; beamwidth: number | null; radiated: number };
  /** For each port and segment: current re, im in amps. */
  currents?: Float32Array;
  /** For automatic, unequal spacing, one row per current sample with original wire index and both endpoints. */
  samples?: Float64Array;
}

/** What flows at one frequency: both ends of each segment in meters (x, y, z, x, y, z), its current in amps, and the part that it belongs to. */
export interface Currents { ends: Float32Array; amps: Float32Array; blocks: string[] }

export interface RunStats { runs: number; seconds: number }

export interface Engine {
  id: string;
  capabilities: Capabilities;
  /** How this engine wants conductors divided. */
  rules: MeshRules;
  /** Power can go missing in it, or come from nowhere. Over soil, that looks like more or less ground loss, so only a second calculation without soil shows it. */
  leaks?: true;
  detect(): Promise<EngineInfo>;
  /** What this engine cannot do with this model. */
  review(c: Compiled, m: Mesh, ground: Ground, mhz: number, units?: UnitSystem): Issue[];
  /** What only shows once it has calculated. */
  doubts?(c: Compiled, currents: Currents, ground: Ground, mhz: number): Issue[];
  run(job: Job, onResult: (r: FrequencyResult) => void, signal: AbortSignal): Promise<RunStats>;
  /** The input of the run, for people who want to see it. */
  describe(job: Job): string;
}

/** Something the user should be told, with the engine's own words kept for those who want them. */
export class EngineError extends Error {
  readonly raw: string;
  constructor(message: string, raw = "") { super(message); this.name = "EngineError"; this.raw = raw; }
}
/** The program itself couldn't be started: it was moved or deleted, or its drive is gone. */
export class EngineLost extends EngineError {}
/** It didn't end in time, and was stopped. */
export class EngineBusy extends EngineError {}
export class Cancelled extends Error { constructor() { super("Cancelled"); this.name = "Cancelled"; } }
