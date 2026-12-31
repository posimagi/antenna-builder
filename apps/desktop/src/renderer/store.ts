// Everything the interface shows, in one place. Edits are pure functions on the project, so undo is a list of projects.

import { create } from "zustand";
import type { Answer, Stability } from "@app/analysis";
import { compile, type Compiled, emptyProject, followFeed, parseProject, type Project, rearranged, serializeProject, type UnitSystem } from "@app/core";
import type { EngineInfo } from "@app/engines";
import { designMHz, groundOf, settle } from "@app/parts";
import type { Bridge, PlainIssue, Settings } from "../shared/protocol.ts";
import { web } from "./platform.ts";
import type { Update } from "./updates.ts";

export type Pane = "blocks" | "view" | "results";
export type Dialog = "NEC-5" | "NEC-4.2" | "deck" | "add" | "keys" | "report" | "reset" | "detail" | "about" | "updates" | "disclaimer" | "license" | "others" | "local" | null;

/** What people answer when something could be lost. */
export type Reply = "save" | "leave" | "replace" | "as" | "stay";
export interface Pinned {
  /** Goes before the old value, as in “was 1.4” or “dipole 7.7”. */
  word: "was" | "dipole";
  /** Of the dipole, in meters. */
  height?: number;
  answers: Record<string, Answer>;
}

export interface State {
  project: Project;
  compiled: Compiled;
  past: Project[];
  future: Project[];
  /** The project as last saved or opened. A recovered draft has no saved copy. */
  saved: Project | null;
  path: string | null;
  selected: string | null;
  /** A selected line between terminals, by its position in the project. */
  line: number | null;
  band: string;
  /** The frequency being looked at. Undefined means the middle of the band. */
  focus: number | undefined;
  answers: Record<string, Answer>;
  /** Whether the shown answer belongs to the current project. */
  fresh: boolean;
  busy: boolean;
  engineIssues: PlainIssue[];
  /** Bands that the engine can't calculate this antenna on, each with a word for it and the reason. */
  unfit: Record<string, { word: string; why: string }>;
  /** How far to trust what is shown. Null until it has been worked out. */
  stability: Stability | null;
  failure: { message: string; raw: string } | null;
  /** Undefined while connecting, and null without one. One that doesn't respond isn't `ok`. */
  engine: EngineInfo | null | undefined;
  settings: Settings;
  pinned: Pinned | null;
  /** The project at the start of a drag or a stretch of typing, which become one undo step. */
  gesture: Project | null;
  /** What was typed during that time, before any lines followed a feedpoint: “0.3 m” starts as “0”, which is an end. */
  typed: Project | null;
  /** True while something is being moved, when a quick answer beats a fine one. */
  dragging: boolean;
  /** The pane that takes the place of the others, if one does. */
  big: Pane | null;
  dialog: Dialog;
  /** Waits for an answer: save the current antenna, leave it, or stay. */
  question: { about: "leave" | "changed" | "download"; name?: string; answer: (a: Reply) => void } | null;
  /** Something went wrong, or is only worth a look. */
  message: string | { check: string } | null;
  /** Null until something was looked for. */
  update: Update | null;
  /** The start page is shown in place of the drawing. */
  choosing: boolean;
  /** How much larger the drawing is than what fits, and which place of it is in the middle, from 0 to 1. */
  view: { zoom: number; x: number; y: number };
  /** For the drawing as it is now: the largest zoom, and how far down its middle is, from 0 to 1. A wide one has empty room below it. */
  most: number;
  middle: number;
  /** Goes up each time a project is opened, so that views know to start afresh. */
  opened: number;
}

const look = (p: Project, units: UnitSystem) => compile(p, { ground: groundOf(p), designMHz: designMHz(p), units });
const first = emptyProject();

/** The whole drawing. */
const WHOLE = { zoom: 1, x: 0.5, y: 0.5 };
/** How far the drawing can be zoomed in. One with many parts side by side can go further, until its names have twice their usual size. */
export const mostZoom = (share: number) => Math.max(5, 2 / share);

export const useApp = create<State>(() => ({
  project: first, compiled: look(first, "metric"), past: [], future: [], saved: first, path: null, selected: null, line: null, band: "20m", focus: undefined,
  answers: {}, fresh: false, busy: false, engineIssues: [], unfit: {}, stability: null, failure: null, engine: undefined,
  settings: { engines: [], units: "metric", theme: "system", region: "us", zoom: 1, started: true, autoUpdate: false }, pinned: null, gesture: null, typed: null, dragging: false, big: null, dialog: null, question: null, message: null, update: null, view: WHOLE, most: mostZoom(1), middle: 0.5, opened: 0, choosing: true,
}));

const get = useApp.getState, set = useApp.setState;
export const units = () => get().settings.units;
// Convert pointer coordinates to editor pixels. Electron handles scaling outside the page.
export const pageScale = () => web ? get().settings.zoom : 1;

/** Swap in a project and everything that follows from it. */
function show(p: Project, more: Partial<State> = {}) {
  const s = get(), band = p.bands.includes(s.band) ? s.band : p.bands[0];
  const has = (id: string | null) => (id && p.blocks.some((b) => b.id === id) ? id : null);
  // Only the current band keeps its old answer, dimmed, until the new one arrives. Without an engine, none will.
  const old = s.engine === undefined || s.engine?.ok ? s.answers[band] : undefined;
  set({
    project: p, compiled: look(p, s.settings.units), selected: has(s.selected), line: null, band, stability: null,
    focus: band === s.band ? s.focus : undefined, fresh: false, answers: old ? { [band]: old } : {}, unfit: {}, choosing: false, ...more,
  });
}

export type Edit = (p: Project) => Project;

export function edit(fn: Edit, more: Partial<State> = {}) {
  const s = get(), base = s.gesture ?? s.project, from = s.typed ?? s.project, typed = fn(from), next = rearranged(base, followFeed(base, typed));
  if (typed === from || next === s.project) { if (Object.keys(more).length) set(more); return; }
  show(next, { ...(s.gesture ? { typed } : { past: [...s.past.slice(-199), s.project], future: [] }), message: null, ...more });
}

/** Everything until `endGesture` is one undo step. */
export function beginGesture(dragging: boolean) { if (!get().gesture) set({ gesture: get().project, typed: null, dragging }); }
export function endGesture(keep = true) {
  const s = get();
  if (!s.gesture) return;
  const base = s.gesture, preview = s.dragging && !!s.engine?.ok && s.answers[s.band]?.quality === "coarse"; // the exact numbers follow
  const over = { gesture: null, typed: null, dragging: false, ...(preview ? { fresh: false } : {}) };
  if (!keep) show(base, over);
  else if (base !== s.project) set({ ...over, past: [...s.past.slice(-199), base], future: [] });
  else set(over);
}

export function undo() {
  endGesture();
  const s = get(), p = s.past[s.past.length - 1];
  if (p) show(p, { past: s.past.slice(0, -1), future: [s.project, ...s.future] });
}
export function redo() {
  endGesture();
  const s = get(), p = s.future[0];
  if (p) show(p, { past: [...s.past, s.project], future: s.future.slice(1) });
}

export function load(p: Project, path: string | null, saved: Project | null = p) {
  show(p, { selected: null, answers: {}, pinned: null, failure: null, engineIssues: [], band: p.bands[0], focus: undefined, gesture: null, typed: null, dragging: false, view: WHOLE, opened: get().opened + 1,
    past: [], future: [], saved, path, dialog: null, message: null });
}

export const select = (id: string | null) => { finishTyping(); set({ selected: id, line: null }); };
export const selectLine = (line: number) => { finishTyping(); set({ selected: null, line }); };
/** Applies what is in the field being typed in, before its panel goes away. */
function finishTyping() { const el = document.activeElement; if (el instanceof HTMLInputElement) el.blur(); }
/** Shows the start page in place of the drawing. What is open stays until something else is chosen. */
export function newAntenna() {
  finishTyping();
  set({ choosing: true, dialog: null, selected: null, line: null });
  requestAnimationFrame(() => document.querySelector<HTMLElement>(".new .blank")?.focus());
}
export const showDrawing = () => { if (get().choosing) set({ choosing: false }); };
/** Makes the drawing larger or smaller by a factor. With 0, all of it is shown. */
export const zoomDrawing = (by: number) => set((s) => ({ view: by ? { ...s.view, ...(s.view.zoom > 1 ? {} : { y: s.middle }), zoom: Math.min(s.most, Math.max(1, s.view.zoom * by)) } : WHOLE }));
export const openDialog = (dialog: Dialog) => set({ dialog });
/**
 * Results without those of one band. An edit clears all of them except for the band on screen, and `fresh` says whether those are from before the
 * change. They have to go before another band is on screen.
 */
export const without = (answers: Record<string, Answer>, band: string) => Object.fromEntries(Object.entries(answers).filter(([b]) => b !== band));
export const setBand = (band: string) => set((s) => (s.band === band ? {} : { band, focus: undefined, stability: null, fresh: !!s.answers[band], answers: s.fresh ? s.answers : without(s.answers, s.band), message: null }));
export const setFocus = (f: number) => set((s) => (s.focus === f ? {} : { focus: f, stability: null }));

export async function changeSettings(patch: Partial<Settings>) {
  set({ settings: { ...get().settings, ...patch } });
  if (patch.units) set({ compiled: look(get().project, patch.units) });
  try { await window.app.saveSettings(patch); } catch (e) { set({ message: `The settings couldn't be saved. ${e instanceof Error ? e.message : ""}` }); }
}

/** The panes, the window, and the interface scaling as they are for someone who starts the app for the first time. */
export async function resetInterface() {
  set({ big: null, dialog: null });
  await changeSettings({ panes: undefined, zoom: 1 });
  window.app.resetWindow();
}

// ---------- files ----------

export const isUnsaved = (s: State) => s.project !== s.saved && JSON.stringify(s.project) !== JSON.stringify(s.saved);

/** The answer to a question on top of everything else. */
const asked = (about: NonNullable<State["question"]>["about"], name?: string) => new Promise<Reply>((resolve) => {
  get().question?.answer("stay"); // only one question at a time
  const question = { about, name, answer: (a: Reply) => { if (get().question === question) set({ question: null }); resolve(a); } };
  set({ question });
});
let saving = false;
/** Ask before unsaved work goes away, and offer to save it first. */
export async function mayLeave(): Promise<boolean> {
  finishTyping();
  if (saving) return false;
  if (!isUnsaved(get())) return true;
  const answer = await asked("leave");
  return answer === "leave" || (answer === "save" && (await saveProject()) && !isUnsaved(get())); // an edit made while the file was being written counts
}

export async function openProject(choose: Bridge["openFile"] = window.app.openFile) {
  if (saving || get().question) return;
  try {
    // The web picker needs the click that opened it. Saving first can consume that click.
    if (!web && !(await mayLeave())) return;
    const selection = await choose();
    if (!selection || (web && !(await mayLeave()))) return;
    const { project: before, opened } = get();
    const f = "read" in selection ? await selection.read() : selection;
    if (opened !== get().opened || before !== get().project || saving) return;
    if ("problem" in f) { set({ message: f.problem }); return; }
    const said: string[] = [], file = parseProject(f.text, (note) => said.push(note)), { project, notes } = settle(file);
    load(project, f.path, f.recovered ? null : file);
    f.accept?.();
    if (said.length + notes.length) set({ message: { check: [...said, ...notes].join(" ") } });
  } catch (e) { set({ message: e instanceof Error ? e.message : String(e) }); }
}
export async function saveProject(as = false): Promise<boolean> {
  if (saving || get().question) return false;
  saving = true;
  endGesture();
  const { project, path, opened } = get();
  try {
    const text = serializeProject(project);
    let to = await window.app.saveFile(as ? null : path, text, project.name);
    if (to && typeof to === "object" && "changed" in to) {
      const answer = await asked("changed");
      to = answer === "stay" ? null : await window.app.saveFile(answer === "as" ? null : path, text, project.name, true);
    }
    if (!to || (typeof to === "object" && ("changed" in to || await asked("download", to.download) !== "save"))) return false;
    if (opened !== get().opened) return false;
    set({ saved: project, path: typeof to === "string" ? to : null, message: null });
    return true;
  } catch (e) { notSaved(e); return false; }
  finally { saving = false; }
}
/** Electron puts the name of the call in front of the message. */
const notSaved = (e: unknown) => set({ message: `The file couldn't be saved. ${e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, "") : ""}` });
export const exportText = (text: string, name: string, extension: string) => window.app.exportText(text, name, extension).catch((e) => { set({ dialog: null }); notSaved(e); });

declare global { interface Window { app: import("../shared/protocol.ts").Bridge } }
