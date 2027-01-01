// Keeps the solver working on what the user is looking at.

import type { Answer, Match, Stability } from "@app/analysis";
import type { EngineInfo } from "@app/engines";
import type { Project } from "@app/core";
import { referenceDipole } from "@app/parts";
import type { Channel, FromSolver, PlainIssue, Settings, ToSolver } from "../shared/protocol.ts";
import { type Pinned, type State, useApp, without } from "./store.ts";

const get = useApp.getState, set = useApp.setState;
/** What a band says if a dish or its feedhorn has the wrong size for it. */
const SIZES: Record<string, string> = { "horn-cutoff": "too small", "small-dish": "too small", "big-aperture": "too large" };
let port: MessagePort | null = null, count = 0;
const replies = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
/** A question that was cut short by something else. */
class Stopped extends Error { constructor() { super("The calculation was interrupted. Try again."); } }
const send = (m: ToSolver) => port?.postMessage(m);

interface Asked { id: number; project: Project; band: string; coarse: boolean; focus?: number; done: boolean }
const asked: Record<Channel, Asked | null> = { main: null, back: null };
let waiting = false;
/** Bands already asked for in the background, so that one that fails isn't asked for again until something changes. */
let tried: { project: Project | null; bands: Set<string> } = { project: null, bands: new Set() };

function solve(ch: Channel, band: string) {
  const s = get(), coarse = ch === "main" && s.dragging, focus = ch === "main" ? s.focus : undefined;
  asked[ch] = { id: ++count, project: s.project, band, coarse, focus, done: false };
  send({ t: "solve", ch, id: count, q: { project: s.project, band, quality: coarse ? "coarse" : "fine", focus, units: s.settings.units } });
}

/** Ask for whatever is missing. While dragging, let each quick answer finish, or nothing would ever show. */
function next() {
  const s = get();
  if (!port || !s.engine?.ok || s.engine.id === "manual") return;
  const m = asked.main;
  const stale = !m || m.project !== s.project || m.band !== s.band || m.focus !== s.focus || m.coarse !== s.dragging;
  if (stale) {
    if (s.dragging && m && !m.done) { waiting = true; return; }
    waiting = false;
    if (asked.back && !asked.back.done && asked.back.project !== s.project) { send({ t: "stop", ch: "back" }); asked.back = null; }
    set({ busy: true });
    solve("main", s.band);
    return;
  }
  if (!m.done || s.dragging || !s.compiled.ok) return;
  if (asked.back && !asked.back.done && asked.back.project === s.project) return;
  if (tried.project !== s.project) tried = { project: s.project, bands: new Set() };
  const other = s.project.bands.find((b) => b !== s.band && !s.answers[b] && !tried.bands.has(b));
  if (other) { tried.bands.add(other); solve("back", other); return; }
  // With everything else done, find out how far to trust it.
  if (s.stability || (checking && fits(checking))) return;
  const mine = (checking = { project: s.project, band: s.band, focus: s.focus });
  const rate = (stability: Stability | null) => {
    if (checking !== mine) return;
    if (stability || !fits(mine)) checking = null; // without a rating there is nothing to gain from asking again
    if (fits(mine)) set({ stability });
  };
  ask<Stability | null>((id) => ({ t: "stability", id, ...mine })).then(rate, (e) => {
    if (!(e instanceof Stopped)) rate({ stable: false, reason: "The check with less detail couldn't be done." });
    else if (checking === mine) { checking = null; next(); } // once things are quiet again
  });
}
interface Checking { project: Project; band: string; focus?: number }
/** The rating that is on its way. It goes with any change, even one that is undone, so whether there is one is up to the store. */
let checking: Checking | null = null;
const fits = (c: Checking) => { const s = get(); return c.project === s.project && c.band === s.band && c.focus === s.focus; };

function hear(m: FromSolver) {
  if (m.t === "engine") {
    if (m.path !== wanted || get().engine?.id === "manual") return; // another one was chosen in the meantime
    const s = get(), old = s.answers[s.band];
    // Another engine has other answers. Without one, answers that still fit stay, and the others would never be replaced.
    set({ engine: m.info, ...(m.info?.ok ? { answers: old ? { [s.band]: old } : {}, fresh: false, stability: null, failure: null, unfit: {} } : { busy: false, ...(s.fresh ? {} : { answers: without(s.answers, s.band) }) }) });
    asked.main = asked.back = checking = null;
    tried.project = null;
    next();
    return;
  }
  if (m.t === "reply") {
    const r = replies.get(m.id);
    replies.delete(m.id);
    if (m.stopped) r?.reject(new Stopped()); else if (m.error) r?.reject(new Error(m.error)); else r?.resolve(m.value);
    return;
  }
  const a = asked[m.ch];
  if (!a || a.id !== m.id) return;
  const s = get(), current = a.project === s.project, seen = a.band === s.band;
  /** A band without results says why, instead of waiting for them forever. */
  const none = (word: string, why: string) => { if (current) set({ unfit: { ...s.unfit, [a.band]: { word, why } } }); };
  if (m.t === "failed") {
    a.done = true;
    none("failed", m.message);
    if (m.ch === "main") set({ busy: false, ...(current ? { failure: { message: m.message, raw: m.raw }, answers: without(s.answers, a.band), fresh: false } : {}) });
  } else {
    a.done = m.done;
    const bad = m.issues.find((i) => i.instead), size = m.issues.find((i) => i.level === "error" && SIZES[i.code]), unsolved = m.done && m.answer && !m.answer.focus && m.issues[0], wrong = m.done && !m.answer && s.compiled.ok && m.issues.find((i) => i.level === "error");
    if (bad) none(bad.code === "engine-too-big" ? "too large" : "too thick", bad.message); else if (size) none(SIZES[size.code], size.message); else if (unsolved) none("unsolvable", unsolved.message); else if (wrong) none("no result", wrong.message);
    if (m.ch === "back") { if (m.done && m.answer && current) set({ answers: { ...s.answers, [a.band]: m.answer } }); }
    else {
      const patch: Partial<State> = { busy: !m.done, failure: null, engineIssues: m.issues };
      // Hold the last full picture until the new one has a pattern, so that the charts don't blink.
      if (m.answer?.focus && (current || (s.dragging && seen))) { patch.answers = { ...s.answers, [a.band]: m.answer }; patch.fresh = current && seen; }
      if (m.done && !m.answer?.focus && current) { patch.answers = without(s.answers, a.band); patch.fresh = false; } // the other bands may be fine
      set(patch);
    }
  }
  if (m.t === "failed" || m.done || waiting) next();
}

/** The engine that was chosen last. Before the first choice, it is NEC-2, which is always in the list. */
export const engineOf = ({ engine, engines }: Settings) => engine ?? engines.find((e) => e.included)?.path;

let wanted: string | undefined;
/**
 * Connects to the engine at this path, or to none. A dipole to compare with was calculated by the engine before, so it goes. Results that were
 * pinned stay, for comparing the engines.
 */
export function connect(path?: string) {
  const dipole = path !== wanted && get().pinned?.word === "dipole";
  wanted = path;
  asked.main = asked.back = checking = null;
  waiting = false;
  const engine = get().engine;
  const manual = engine?.id === "manual";
  set({ engine: undefined, engineIssues: [], stability: null, ...(manual ? { answers: {}, fresh: false } : {}), ...(dipole ? { pinned: null } : {}) });
  // A report can be read even when the solver worker failed to start.
  // A new port will connect to the latest wanted engine when it arrives.
  if (!port && (manual || engine === null)) window.app.connectSolver();
  else send({ t: "engine", path });
}

/** A pasted calculation stays on screen until the model, band, frequency, or engine changes. */
export function showReport({ info, answer, issues }: { info: EngineInfo; answer: Answer; issues: PlainIssue[] }) {
  send({ t: "stop", ch: "main" });
  send({ t: "stop", ch: "back" });
  asked.main = asked.back = checking = null;
  waiting = false;
  const live = get().settings.engines.find(e => e.path === wanted)?.name ?? "the built-in engine";
  set({ engine: info, engineIssues: [...issues, { level: "info", code: "engine-pasted",
    message: "Showing a pasted " + info.name + " report. Editing or changing frequency returns to " + live + "." }],
    answers: { [answer.band]: answer }, fresh: true, busy: false, stability: null, failure: null, unfit: {}, dialog: null,
    ...(get().pinned?.word === "dipole" ? { pinned: null } : {}) });
}

/** A dead port won't answer pending requests and mustn't receive any more. */
export function disconnectSolver() {
  port?.close?.();
  port = null;
  for (const r of replies.values()) r.reject(new Stopped());
  replies.clear();
  asked.main = asked.back = checking = null;
  tried.project = null;
  waiting = false;
}

export function startSolver() {
  wanted = engineOf(get().settings);
  window.addEventListener("message", (e) => {
    if (e.source !== window || e.data !== "solver-port" || !e.ports[0]) return;
    disconnectSolver();
    port = e.ports[0];
    port.onmessage = (x) => hear(x.data as FromSolver);
    // Keep the pasted result until the user changes the project, band, frequency, or engine.
    if (get().engine?.id !== "manual") connect(wanted);
  });
  useApp.subscribe((s, was) => {
    if (s.engine?.id === "manual" && (s.project !== was.project || s.band !== was.band || s.focus !== was.focus)) {
      connect(wanted);
      return;
    }
    if (s.project !== was.project) tried.project = null; // the results of the other bands went with the change, and don't come back when it is undone
    if (s.project !== was.project || s.band !== was.band || s.focus !== was.focus || s.dragging !== was.dragging) next();
  });
  window.app.connectSolver();
}

const ask = <T>(make: (id: number) => ToSolver) => new Promise<T>((resolve, reject) => {
  if (!port) { reject(new Error("Nothing can be calculated right now. Try again in a moment.")); return; }
  const id = ++count;
  replies.set(id, { resolve: resolve as (v: unknown) => void, reject });
  send(make(id));
});

/** What is at this path, or without one, the engine in the usual places. The one in use stays in use. */
export const lookForEngine = (path?: string) => ask<EngineInfo | null>((id) => ({ t: "look", id, path }));

export interface Trimmed { value: string; swr: number; before: number }
export const trim = (block: string, prop: string) => {
  const { project, band, focus, settings } = get();
  return ask<Trimmed | null>((id) => ({ t: "trim", id, project, block, prop, band, focus, units: settings.units }));
};
/** The values of a matching part, a coil, or linear loading that give the lowest SWR. */
export const match = (block: string) => {
  const { project, band, focus, settings } = get();
  return ask<Match | null>((id) => ({ t: "match", id, project, block, band, focus, units: settings.units }));
};
export const deck = () => { const { project, band, focus } = get(); return ask<string>((id) => ({ t: "deck", id, project, band, focus })); };

/** Read a band's figures at a second frequency without moving the active chart. */
export async function bandFigures(project: Project, band: string, focus: number) {
  const answer = await ask<Answer | null>((id) => ({ t: "answer", id, q: { project, band, focus, quality: "fine", units: get().settings.units } }));
  return answer?.focus?.figures;
}

/** Puts a dipole on the charts that hangs as high as the top of this antenna and faces the way this antenna radiates best. */
export async function compareWithDipole() {
  const s = get(), dish = s.compiled.aperture, tops = dish ? [dish.at[2]] : s.compiled.strands.flatMap((x) => x.pieces.flatMap((q) => [q.a[2], q.b[2]]));
  const height = Math.max(1, ...tops), bearing = s.answers[s.band]?.focus?.figures.bearing ?? 0;
  let mine: Pinned = { word: "dipole", height, answers: {} };
  set({ pinned: mine });
  for (const band of [s.band, ...s.project.bands.filter((b) => b !== s.band)]) {
    const a = await ask<Answer | null>((id) => ({ t: "answer", id, q: { project: referenceDipole(s.project, band, height, bearing), band, quality: "fine", focus: band === s.band ? s.focus : undefined } })).catch(() => null);
    if (get().pinned !== mine) return; // unpinned, or something else was pinned
    if (get().engine !== s.engine) { set({ pinned: null }); return; } // never mix two engines in one comparison
    if (a) { mine = { ...mine, answers: { ...mine.answers, [band]: a } }; set({ pinned: mine }); }
  }
}
