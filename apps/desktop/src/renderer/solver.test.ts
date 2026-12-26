import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { updateBlock } from "@app/core";
import { STARTERS } from "@app/parts";
import type { FromSolver, ToSolver } from "../shared/protocol.ts";
import { beginGesture, edit, endGesture, load, setBand, useApp } from "./store.ts";

// The solver process is played by the test, which answers whatever it is sent.
type Solve = Extract<ToSolver, { t: "solve" }>;
const sent: ToSolver[] = [], rules = { density: 30, tips: 1 / 32, feeds: 1 / 8, shortest: 1, reach: 1.5 };
const port = { postMessage: (m: ToSolver) => { sent.push(m); }, onmessage: null as ((e: { data: FromSolver }) => void) | null };
const say = (m: FromSolver) => port.onmessage!({ data: m });
const solves = (ch: "main" | "back") => sent.filter((m): m is Solve => m.t === "solve" && m.ch === ch);
const last = (ch: "main" | "back") => solves(ch)[solves(ch).length - 1];
const answer = (band: string) => ({ band, quality: "fine", points: [], expected: 21, z0: 50, focus: { f: 7.15, figures: { bearing: 0 } }, segments: 1, engineSeconds: 0 }) as never;
const finish = (m: Solve) => say({ t: "update", ch: m.ch, id: m.id, issues: [], answer: answer(m.q.band), done: true });

describe("asking the solver", async () => {
  let connect: ((e: unknown) => void) | undefined;
  vi.stubGlobal("window", { addEventListener: (_: string, f: (e: unknown) => void) => { connect = f; }, app: { connectSolver: () => {} } });
  const { compareWithDipole, startSolver } = await import("./solver.ts");
  startSolver();

  beforeEach(() => {
    sent.length = 0;
    connect!({ source: window, data: "solver-port", ports: [port] });
    load(structuredClone(STARTERS.find((s) => s.id === "efhw")!.project), null);
    say({ t: "engine", info: { id: "nec5", name: "NEC-5", path: "x", version: "x13", ok: true, rules, notes: [] } });
  });
  afterEach(() => { endGesture(); });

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
  it("rates the answer once everything is done, and again if that was cut short", async () => {
    const rating = { level: "good", reason: "" } as const, checks = () => sent.filter((m) => m.t === "confidence") as { id: number }[];
    finish(last("main")); finish(last("back")); expect(checks()).toHaveLength(0);
    finish(last("back")); expect(checks()).toHaveLength(1);
    beginGesture(true); endGesture(); say({ t: "reply", id: checks()[0].id, value: null }); // picked up and put down again
    await Promise.resolve(); await Promise.resolve();
    while (!useApp.getState().fresh || useApp.getState().busy) finish(last("main"));
    expect(checks()).toHaveLength(2);
    say({ t: "reply", id: checks()[1].id, value: rating }); await Promise.resolve(); await Promise.resolve();
    expect(useApp.getState().confidence).toEqual(rating);
    edit((p) => updateBlock(p, "near", { height: "9 m" })); expect(useApp.getState().confidence).toBeNull();
  });
  it("compares with a dipole on every band, and drops it if the engine changes on the way", async () => {
    const asks = () => sent.filter((m) => m.t === "answer") as { id: number; q: { band: string } }[], tick = () => new Promise((go) => setTimeout(go, 0));
    finish(last("main")); void compareWithDipole(); await tick();
    expect(useApp.getState().pinned).toMatchObject({ word: "dipole", answers: {} });
    say({ t: "reply", id: asks()[0].id, value: answer("40m") }); await tick();
    expect(Object.keys(useApp.getState().pinned!.answers)).toEqual(["40m"]); expect(asks()[1].q.band).toBe("20m");
    say({ t: "engine", info: { id: "nec5", name: "NEC-5", path: "other", version: "x14", ok: true, rules, notes: [] } });
    say({ t: "reply", id: asks()[1].id, value: answer("20m") }); await tick();
    expect(useApp.getState().pinned).toBeNull(); expect(asks()).toHaveLength(2);
  });
  it("keeps answers when switching bands", () => {
    finish(last("main")); finish(last("back"));
    setBand("20m"); expect(useApp.getState().fresh).toBe(true);
  });
});
