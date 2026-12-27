// Messages between the interface, the solver process, and the main process.

import type { Answer, SolveRequest } from "@app/analysis";
import type { Issue, Project, UnitSystem } from "@app/core";
import type { EngineInfo } from "@app/engines";
import type { Region } from "@app/parts";

/** `main` is what the user is looking at. `back` fills in the other bands when there is nothing better to do. */
export type Channel = "main" | "back";

export type ToSolver =
  /** Connect to the engine at this path, or to none. */
  | { t: "engine"; path?: string }
  /** What is at this path? Without one: is there an engine in the usual places? */
  | { t: "look"; id: number; path?: string }
  | { t: "solve"; ch: Channel; id: number; q: SolveRequest }
  | { t: "stop"; ch: Channel }
  | { t: "trim"; id: number; project: Project; block: string; prop: string; band: string; focus?: number; units: UnitSystem }
  | { t: "match"; id: number; project: Project; block: string; band: string; focus?: number; units: UnitSystem }
  | { t: "answer"; id: number; q: SolveRequest }
  | { t: "stability"; id: number; project: Project; band: string; focus?: number }
  | { t: "deck"; id: number; project: Project; band: string; focus?: number };

export type PlainIssue = Omit<Issue, "fixes">;

export type FromSolver =
  | { t: "engine"; path?: string; info: EngineInfo | null }
  | { t: "update"; ch: Channel; id: number; issues: PlainIssue[]; answer: Answer | null; done: boolean }
  | { t: "failed"; ch: Channel; id: number; message: string; raw: string }
  /** `stopped`: it was cut short by something else, so there is no answer. */
  | { t: "reply"; id: number; value?: unknown; error?: string; stopped?: boolean };

/** An engine that the user added. The name and version are what it said about itself when it last worked. */
export interface KnownEngine { path: string; name: string; version: string | null }

/** How large the user made the panes, as shares of the window. The ones that are missing have their default size. */
export interface Panes { left?: number; right?: number; parts?: number; view?: number; checks?: number }

export interface Settings { panes?: Panes; /** The size of the window and where it was, if the user changed it. */ window?: { width: number; height: number; x?: number; y?: number; maximized?: boolean }; engines: KnownEngine[]; /** Path of the one used last, which the app connects to at the start. */ engine?: string; units: UnitSystem; theme: "system" | "light" | "dark"; /** Which bands to offer, and whose sub-bands. */ region: Region; /** Size of everything in the window, where 1 is normal. */ zoom: number; started: boolean; autoUpdate: boolean; /** Used last for opening or saving. Only the main process sets it. */ folder?: string }

/** What came of looking for a newer version. More answers follow when there are releases to look for. */
export interface UpdateCheck { state: "unsupported" }

/** What the preload script offers the interface. */
export interface Bridge {
  settings(): Promise<Settings>;
  saveSettings(patch: Partial<Settings>): Promise<void>;
  browseEngine(): Promise<string | null>;
  /** Fetches NEC-2 from the internet, unless it is already there, and says where it is. */
  installNec2(): Promise<{ path: string } | { problem: string }>;
  checkUpdates(): Promise<UpdateCheck>;
  openFile(): Promise<{ path: string; text: string } | { problem: string } | null>;
  /** Saves to `path` when it is a file the user already chose, and asks otherwise. */
  saveFile(path: string | null, text: string, name: string): Promise<string | null>;
  exportText(text: string, name: string, extension: string): Promise<string | null>;
  setTitle(title: string, unsaved: boolean): void;
  /** The user wants to close the window, and there are changes. `closeNow` closes it. */
  onClosing(run: () => void): void;
  /** The solver keeps stopping, so it isn't started again. */
  onSolverGone(run: () => void): void;
  closeNow(): void;
  /** Back to the size and the place of a new window. */
  resetWindow(): void;
  /** The same as clicking the close button of the window. */
  exit(): void;
  connectSolver(): void;
}
