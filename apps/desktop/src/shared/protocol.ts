// Messages between the interface, the solver process, and the main process.

import type { Answer, SolveRequest } from "@app/analysis";
import type { Issue, Project, UnitSystem } from "@app/core";
import type { EngineInfo } from "@app/engines";

/** `main` is what the user is looking at. `back` fills in the other bands when there is nothing better to do. */
export type Channel = "main" | "back";

export type ToSolver =
  | { t: "engine"; path?: string }
  | { t: "solve"; ch: Channel; id: number; q: SolveRequest }
  | { t: "stop"; ch: Channel }
  | { t: "trim"; id: number; project: Project; block: string; prop: string; band: string; focus?: number; units: UnitSystem }
  | { t: "answer"; id: number; q: SolveRequest }
  | { t: "confidence"; id: number; project: Project; band: string; focus?: number }
  | { t: "deck"; id: number; project: Project; band: string; focus?: number };

export type PlainIssue = Omit<Issue, "fixes">;

export type FromSolver =
  | { t: "engine"; info: EngineInfo | null }
  | { t: "update"; ch: Channel; id: number; issues: PlainIssue[]; answer: Answer | null; done: boolean }
  | { t: "failed"; ch: Channel; id: number; message: string; raw: string }
  | { t: "reply"; id: number; value?: unknown; error?: string };

export interface Settings { enginePath?: string; units: UnitSystem; theme: "system" | "light" | "dark"; started: boolean; autoUpdate: boolean; /** Used last for opening or saving. Only the main process sets it. */ folder?: string }

/** What came of looking for a newer version. More answers follow when there are releases to look for. */
export interface UpdateCheck { state: "unsupported" }

/** What the preload script offers the interface. */
export interface Bridge {
  settings(): Promise<Settings>;
  saveSettings(patch: Partial<Settings>): Promise<Settings>;
  browseEngine(): Promise<string | null>;
  checkUpdates(): Promise<UpdateCheck>;
  openFile(): Promise<{ path: string; text: string } | null>;
  /** Saves to `path` when it is a file the user already chose, and asks otherwise. */
  saveFile(path: string | null, text: string, name: string): Promise<string | null>;
  exportText(text: string, name: string, extension: string): Promise<string | null>;
  setTitle(title: string, unsaved: boolean): void;
  onSaveAndClose(run: () => void): void;
  closeNow(): void;
  connectSolver(): void;
}
