import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { updateBlock } from "@app/core";
import { STARTERS } from "@app/parts";
import type { FromSolver, ToSolver } from "../shared/protocol.ts";
import { beginGesture, edit, endGesture, load, redo, setBand, setFocus, undo, useApp } from "./store.ts";

// The solver process is played by the test, which answers whatever it is sent.
type Solve = Extract<ToSolver, { t: "solve" }>;
const sent: ToSolver[] = [], rules = { density: 30, tips: 1 / 32, feeds: 1 / 8, ends: 1 / 8, loads: null, shortest: 1, reach: 1.5, joins: 1e-4 };
const port = { postMessage: (m: ToSolver) => { sent.push(m); }, onmessage: null as ((e: { data: FromSolver }) => void) | null };
const say = (m: FromSolver) => port.onmessage!({ data: m });
const solves = (ch: "main" | "back") => sent.filter((m): m is Solve => m.t === "solve" && m.ch === ch);
const last = (ch: "main" | "back") => solves(ch)[solves(ch).length - 1];
const answer = (band: string, quality = "fine") => ({ band, quality, points: [], expected: 21, whole: true, z0: 50, focus: { f: 7.15, figures: { bearing: 0 } }, segments: 1, engineSeconds: 0 }) as never;
const there = (path: string, ok = true): FromSolver => ({ t: "engine", path, info: { id: "nec5", name: "NEC-5", path, version: "x13", ok, rules, notes: [] } });
const finish = (m: Solve) => say({ t: "update", ch: m.ch, id: m.id, issues: [], answer: answer(m.q.band, m.q.quality), done: true });

describe("asking the solver", async () => {
  let connect: ((e: unknown) => void) | undefined;
  vi.stubGlobal("window", { addEventListener: (_: string, f: (e: unknown) => void) => { connect = f; }, app: { connectSolver: () => {} } });
  const { compareWithDipole, connect: useEngine, startSolver, disconnectSolver, deck } = await import("./solver.ts");
  startSolver();

  beforeEach(() => {
    sent.length = 0;
    connect!({ source: window, data: "solver-port", ports: [port] });
    load(structuredClone(STARTERS.find((s) => s.id === "efhw")!.project), null);
    useEngine("x"); say(there("x"));
  });
  afterEach(() => { endGesture(); });

  it("rejects pending questions when the solver stops", async () => {
    const pending = deck();
    disconnectSolver();
    await expect(pending).rejects.toThrow("interrupted");
    await expect(deck()).rejects.toThrow("Nothing can be calculated");
  });

  it("does the band on screen first, then the others one at a time", () => {
    expect(last("main").q.band).toBe("40m"); expect(solves("back")).toHaveLength(0);
    finish(last("main")); expect(last("back").q.band).toBe("20m");
    finish(last("back")); expect(last("back").q.band).toBe("10m");
    finish(last("back")); expect(solves("back")).toHaveLength(2);
    expect(Object.keys(useApp.getState().answers).sort()).toEqual(["10m", "20m", "40m"]);
  });
  it("doesn't ask again and again for a band that fails", () => {
    finish(last("main"));
    for (let i = 0; i < 20 && solves("back").length < 15; i++) { const m = last("back"); say({ t: "failed", ch: "back", id: m.id, message: "no", raw: "" }); }
    expect(solves("back")).toHaveLength(2);
    edit((p) => updateBlock(p, "near", { height: "9 m" })); finish(last("main"));
    expect(solves("back")).toHaveLength(3); // a change is a reason to try again
  });
  it("says why a band has no results, until something changes", () => {
    const unfit = () => useApp.getState().unfit;
    finish(last("main")); say({ t: "failed", ch: "back", id: last("back").id, message: "It stopped.", raw: "" });
    expect(unfit()).toEqual({ "20m": { word: "failed", why: "It stopped." } });
    say({ t: "update", ch: "back", id: last("back").id, issues: [{ level: "error", code: "engine-no-answer", message: "Unsolvable." }], answer: { ...(answer("10m") as object), focus: null } as never, done: true });
    expect(unfit()["10m"]).toEqual({ word: "unsolvable", why: "Unsolvable." });
    edit((p) => updateBlock(p, "near", { height: "9 m" })); expect(unfit()).toEqual({});
    say({ t: "update", ch: "main", id: last("main").id, issues: [{ level: "error", code: "small-dish", message: "Too small." }], answer: null, done: true });
    expect(Object.values(unfit())).toEqual([{ word: "too small", why: "Too small." }]);
    edit((p) => updateBlock(p, "near", { height: "8 m" }));
    say({ t: "update", ch: "main", id: last("main").id, issues: [{ level: "error", code: "big-aperture", message: "Too wide." }], answer: null, done: true });
    expect(Object.values(unfit())).toEqual([{ word: "too large", why: "Too wide." }]);
    edit((p) => updateBlock(p, "near", { height: "7 m" }));
    say({ t: "update", ch: "main", id: last("main").id, issues: [{ level: "error", code: "engine-buried", message: "In the soil." }], answer: null, done: true });
    expect(Object.values(unfit())).toEqual([{ word: "no result", why: "In the soil." }]);
  });
  it("passes on what there is to say about an antenna before the first result", () => {
    const m = last("main"), note = { level: "info", code: "engine-slow", message: "This is a big model." } as const;
    say({ t: "update", ch: "main", id: m.id, issues: [note], answer: null, done: false });
    expect(useApp.getState()).toMatchObject({ engineIssues: [note], busy: true, fresh: false, answers: {} }); expect(solves("back")).toHaveLength(0);
    finish(m); expect(useApp.getState()).toMatchObject({ busy: false, fresh: true });
  });
  it("ignores answers to questions that have been replaced", () => {
    const old = last("main");
    edit((p) => updateBlock(p, "near", { height: "9 m" }));
    finish(old); expect(useApp.getState().fresh).toBe(false);
    finish(last("main")); expect(useApp.getState().fresh).toBe(true);
  });
  it("lets each quick answer finish while dragging, then asks for a fine one", () => {
    finish(last("main")); const before = solves("main").length;
    beginGesture(true);
    for (let h = 1; h < 6; h++) edit((p) => updateBlock(p, "near", { height: `${8 + h / 10} m` }));
    expect(solves("main")).toHaveLength(before + 1);
    finish(last("main")); expect(solves("main")).toHaveLength(before + 2);
    expect(last("main").q).toMatchObject({ quality: "coarse", project: useApp.getState().project });
    endGesture(); finish(last("main"));
    expect(last("main").q.quality).toBe("fine");
  });
  it("takes a quick answer as out of date once the mouse is up, until the fine one is there", () => {
    finish(last("main")); const now = () => useApp.getState();
    beginGesture(true); edit((p) => updateBlock(p, "near", { height: "9 m" })); finish(last("main")); finish(last("main")); // the first is from before the edit
    expect(now()).toMatchObject({ fresh: true, answers: { "40m": { quality: "coarse" } } });
    endGesture(); expect(now()).toMatchObject({ fresh: false, busy: true });
    finish(last("main")); expect(now()).toMatchObject({ fresh: true, answers: { "40m": { quality: "fine" } } });
    say(there("x", false)); beginGesture(true); endGesture(); expect(now().fresh).toBe(true); // without an engine, nothing better would come
  });
  it("rates the answer once everything is done, and again if that was cut short", async () => {
    const rating = { stable: true, reason: "" }, checks = () => sent.filter((m) => m.t === "stability") as { id: number }[];
    finish(last("main")); finish(last("back")); expect(checks()).toHaveLength(0);
    finish(last("back")); expect(checks()).toHaveLength(1);
    beginGesture(true); endGesture(); while (!useApp.getState().fresh || useApp.getState().busy) finish(last("main")); // picked up and put down again
    expect(checks()).toHaveLength(1);
    say({ t: "reply", id: checks()[0].id, stopped: true }); await Promise.resolve(); await Promise.resolve(); // this can come before the results or after them
    expect(checks()).toHaveLength(2);
    say({ t: "reply", id: checks()[1].id, value: rating }); await Promise.resolve(); await Promise.resolve();
    expect(useApp.getState().stability).toEqual(rating);
    edit((p) => updateBlock(p, "near", { height: "9 m" })); expect(useApp.getState().stability).toBeNull();
  });
  it("asks for everything again when a change is undone, even at once", async () => {
    const rating = { stable: false, reason: "" }, checks = () => sent.filter((m) => m.t === "stability") as { id: number }[], tick = async () => { await Promise.resolve(); await Promise.resolve(); };
    const all = async () => { finish(last("main")); finish(last("back")); finish(last("back")); say({ t: "reply", id: checks().at(-1)!.id, value: rating }); await tick(); };
    const there = () => { const s = useApp.getState(); return [Object.keys(s.answers).length, s.stability]; }, higher = () => edit((p) => updateBlock(p, "near", { height: "9 m" }));
    await all(); expect(there()).toEqual([3, rating]);
    for (const [what, change] of [["undo", () => { higher(); undo(); }], ["undo and redo", () => { higher(); undo(); redo(); undo(); }], ["a drag that is taken back", () => { beginGesture(true); higher(); endGesture(false); }]] as const) {
      change(); expect(there(), what).toEqual([1, null]); await all(); expect(there(), what).toEqual([3, rating]);
    }
    setBand("20m"); setBand("40m"); expect(useApp.getState().stability).toBeNull(); finish(last("main")); // looked at another band for a moment
    say({ t: "reply", id: checks().at(-1)!.id, value: rating }); await tick(); expect(there()).toEqual([3, rating]);
    setFocus(7.1); finish(last("main")); say({ t: "reply", id: checks().at(-1)!.id, value: rating }); await tick(); expect(there()).toEqual([3, rating]);
    setFocus(7.1); expect(there()).toEqual([3, rating]); // the frequency that is already selected
  });
  it("compares with a dipole on every band, and drops it if the engine changes on the way", async () => {
    const asks = () => sent.filter((m) => m.t === "answer") as { id: number; q: { band: string } }[], tick = () => new Promise((go) => setTimeout(go, 0));
    finish(last("main")); void compareWithDipole(); await tick();
    expect(useApp.getState().pinned).toMatchObject({ word: "dipole", answers: {} });
    say({ t: "reply", id: asks()[0].id, value: answer("40m") }); await tick();
    expect(Object.keys(useApp.getState().pinned!.answers)).toEqual(["40m"]); expect(asks()[1].q.band).toBe("20m");
    useEngine("other"); say(there("other"));
    say({ t: "reply", id: asks()[1].id, value: answer("20m") }); await tick();
    expect(useApp.getState().pinned).toBeNull(); expect(asks()).toHaveLength(2);
    for (const [word, stays] of [["dipole", false], ["was", true]] as const) {
      useApp.setState({ pinned: { word, answers: {} } });
      useEngine("other"); expect(useApp.getState().pinned, "the same engine again").not.toBeNull();
      useEngine(`${word} two`); expect(useApp.getState().pinned !== null, word).toBe(stays); useEngine("other");
    }
  });
  it("works everything out again with another engine, and ignores one that was chosen before", () => {
    for (let i = 0; i < 3; i++) finish(i ? last("back") : last("main"));
    const n = solves("main").length;
    useEngine("a"); useEngine("b"); expect(useApp.getState().engine).toBeUndefined();
    say(there("a")); expect(useApp.getState().engine).toBeUndefined(); expect(solves("main")).toHaveLength(n);
    say(there("b")); expect(useApp.getState().engine?.path).toBe("b"); expect(solves("main")).toHaveLength(n + 1);
    expect(useApp.getState()).toMatchObject({ fresh: false }); expect(Object.keys(useApp.getState().answers)).toEqual(["40m"]); // the others would be from the old one
    finish(last("main")); finish(last("back")); expect(last("back").q.band).toBe("10m");
  });
  it("keeps what is on screen when the engine is lost, and asks nothing until it is back", () => {
    finish(last("main"));
    say(there("x", false)); expect(useApp.getState()).toMatchObject({ fresh: true, busy: false }); expect(useApp.getState().answers["40m"]).toBeTruthy();
    const n = sent.length;
    edit((p) => updateBlock(p, "near", { height: "9 m" })); expect(sent).toHaveLength(n); expect(useApp.getState()).toMatchObject({ fresh: false, busy: false, answers: {} }); // no old numbers beside a changed antenna
    say(there("x")); expect(last("main").q.project).toBe(useApp.getState().project);
  });
  it("takes old results away when the new version can't be solved, and says why", () => {
    for (let i = 0; i < 3; i++) finish(i ? last("back") : last("main"));
    edit((p) => updateBlock(p, "near", { height: "9 m" }));
    const why = { level: "error" as const, code: "engine-no-answer", message: "Unsolvable. Check for a short or an open circuit." };
    say({ t: "update", ch: "main", id: last("main").id, issues: [why], answer: { ...(answer("40m") as object), focus: null } as never, done: true });
    expect(useApp.getState()).toMatchObject({ busy: false, fresh: false, engineIssues: [why] }); expect(useApp.getState().answers["40m"]).toBeUndefined();
    expect(last("back").q.band).toBe("20m"); // the other bands may be fine
  });
  it("keeps answers when switching bands", () => {
    finish(last("main")); finish(last("back"));
    setBand("20m"); expect(useApp.getState().fresh).toBe(true);
  });
  it("keeps the answers of the other bands when a band without one is left again", () => {
    const known = () => Object.keys(useApp.getState().answers).sort();
    finish(last("main")); finish(last("back")); // 40 m and 20 m
    setBand("10m"); setBand("20m"); expect(known()).toEqual(["20m", "40m"]); // before 10 m was done
    finish(last("main")); expect(last("back").q.band).toBe("10m"); finish(last("back")); expect(known()).toEqual(["10m", "20m", "40m"]);
    // One that has none, because its conductors are too thick there
    edit((p) => updateBlock(p, "near", { height: "9 m" })); finish(last("main")); finish(last("back")); setBand("10m"); // 20 m and 40 m
    say({ t: "update", ch: "main", id: last("main").id, issues: [{ level: "error", code: "engine-too-thick", message: "Too thick.", instead: { band: "10m", bands: ["20m", "40m"] } }], answer: null, done: true });
    setBand("40m"); expect(known()).toEqual(["20m", "40m"]);
    // One where the engine failed
    setBand("10m"); say({ t: "failed", ch: "main", id: last("main").id, message: "It stopped.", raw: "" }); expect(known()).toEqual(["20m", "40m"]);
    // An answer from before a change goes
    setBand("20m"); finish(last("main")); edit((p) => updateBlock(p, "near", { height: "8 m" })); expect(known()).toEqual(["20m"]); setBand("40m"); expect(known()).toEqual([]);
  });
});
