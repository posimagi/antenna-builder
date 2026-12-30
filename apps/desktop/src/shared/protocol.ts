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

/** An engine in the list. The name and version are what it said about itself when it last worked. `included` is set for the built-in engines. */
export interface KnownEngine { path: string; name: string; version: string | null; included?: true }

/** How large the user made the panes, as shares of the window. The ones that are missing have their default size. */
export interface Panes { left?: number; right?: number; parts?: number; view?: number; checks?: number }

export interface Settings { keepLocal?: boolean; panes?: Panes; /** The size of the window and where it was, if the user changed it. */ window?: { width: number; height: number; x?: number; y?: number; maximized?: boolean }; engines: KnownEngine[]; /** Path of the one chosen last, which the app connects to at the start. Until one is, NEC-2 is used. */ engine?: string; units: UnitSystem; theme: "system" | "light" | "dark"; /** Which bands to offer, and whose sub-bands. */ region: Region; /** Size of everything in the window, where 1 is normal. */ zoom: number; started: boolean; autoUpdate: boolean; /** Used last for opening or saving. Only the main process sets it. */ folder?: string }

/** Software by others that is in the app. The build collects them. */
export interface License { name: string; version: string; license: string; url?: string; text: string }

/** What came of looking for a newer release. `own`: the app can download it and replace itself. Otherwise the user gets it from the page with the downloads. */
export type UpdateCheck = { state: "none" } | { state: "failed"; why: string } | { state: "available"; version: string; own: boolean };

/** The browser keeps a writable handle only after the file passes validation. */
export type OpenedFile = { path: string | null; text: string; accept?: () => void; recovered?: boolean } | { problem: string };

/** Available in the browser. A restored draft opens as an unsaved copy. */
export interface LocalFile {
  id: string;
  name: string;
  when: number;
  draft: boolean;
  choose: Bridge["openFile"];
  forget(): Promise<void>;
}

/** What the preload script offers the interface. */
export interface Bridge {
  /** Prepare a local run in a separate worker. The external program never connects to this page. */
  external?(kind: "NEC-5" | "NEC-4.2", q: SolveRequest): {
    deck: Promise<string>;
    read(text: string): Promise<{ answer: Answer; info: EngineInfo; issues: PlainIssue[] }>;
    close(): void;
  };
  settings(): Promise<Settings>;
  saveSettings(patch: Partial<Settings>): Promise<void>;
  browseEngine(): Promise<string | null>;
  checkUpdates(): Promise<UpdateCheck>;
  /** Downloads the newest release. It takes the place of this one when the app is closed. */
  getUpdate(): Promise<void>;
  /** How much of it has arrived, from 0 to 1. */
  onUpdate(run: (share: number) => void): void;
  licenses(): Promise<License[]>;
  /** Opens the list that comes with Electron in the browser. It is about Chromium, Node.js, and what they contain, and far too long to show here. */
  openChromiumLicenses(): Promise<void>;
  /** A browser picker must run during a user gesture. Read the selection after any pending save. */
  openFile(): Promise<OpenedFile | { read: () => Promise<OpenedFile> } | null>;
  localFiles?: { list(): Promise<LocalFile[]>; clear(): Promise<void> };
  /** Saves to `path` when it is a file the user already chose, and asks otherwise. */
  /** Where it was saved. `changed` if another program has changed the file since, and nothing was written. With `replace`, that doesn't matter. */
  saveFile(path: string | null, text: string, name: string, replace?: boolean): Promise<string | null | { changed: true } | { download: string }>;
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
