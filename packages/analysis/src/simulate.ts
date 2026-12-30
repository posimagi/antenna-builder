// Project in, answers out. Keeps what the engine already worked out, so that only changes to conductors cost a run.

import { compile, type Compiled, dist, format, type Instead, type Issue, mesh, type Mesh, type Project, type Quality, toInput, type UnitSystem, updateBlock, type Vec3, withDetail } from "@app/core";
import { Cancelled, type Currents, type Engine, type FrequencyResult, type Job, ohmsPerMeter } from "@app/engines/shared";
import { bandOf, cableIssues, designMHz, groundOf, hornIssues, middleOf, sweepOf } from "@app/parts";
import { type FeedSolution, type PartReading, reflection, solveFeed } from "./circuit.ts";
import type { Cx } from "./complex.ts";
import { type Look, type Match, match } from "./match.ts";
import { calculate, noMesh } from "./sky.ts";
import { combine, figures, type Pattern, type PatternFigures } from "./pattern.ts";

export interface SolveRequest {
  project: Project;
  band: string;
  /** Coarse and few points while dragging, everything once things settle. */
  quality: Quality;
  /** The frequency that pattern, currents, and losses are shown for. It is added to the sweep if it isn't one of its points. */
  focus?: number;
  units?: UnitSystem;
}

/** `untuned` is the SWR on the antenna side of the tuner, if there is one. */
export interface SweepPoint { f: number; z: Cx; swr: number; untuned?: number }
/** `wire` is the resistance of the antenna's own conductors. `error` is power that nothing in the model can have taken. */
export interface Loss { kind: "radiated" | "part" | "wire" | "ground" | "error"; block: string | null; label: string; watts: number }
export interface Focus {
  f: number;
  z: Cx;
  swr: number;
  pattern: Pattern;
  figures: PatternFigures;
  losses: Loss[];
  power: number;
  parts: Record<string, PartReading>;
  /** Straight bits of conductor with the current in each: six coordinates, and amps RMS. */
  currents: Currents | null;
}
export interface Answer {
  band: string;
  quality: Quality;
  points: SweepPoint[];
  expected: number;
  /** Every frequency that was asked for has been calculated. Until then, nobody knows the lowest SWR of the band, or where it is under 2:1. While a part is dragged, only every fourth one is asked for, so that these numbers move along, and letting go brings the exact ones. */
  whole: boolean;
  z0: number;
  focus: Focus | null;
  segments: number;
  engineSeconds: number;
}
export interface Update { issues: Issue[]; answer: Answer | null; done: boolean }

const NO_ANSWER: Issue = { level: "error", code: "engine-no-answer", message: "Unsolvable. Check for a short or an open circuit.", fixes: [] };
/** Lines that lead nowhere, far too much cable, or an antenna far too short. Without this, the only sign would be a radiated share of 0%. */
function noPower(f: Focus, p: Project, c: Compiled): Issue {
  const most = f.losses.reduce((a, l) => (l.kind === "part" && l.watts > a.watts ? l : a), { block: null as string | null, watts: 0 }).block, line = p.blocks.find((b) => b.id === most && b.type === "feedline");
  const swr = line ? Math.max(0, ...Object.values(f.parts[line.id]?.sides ?? {}).map((s) => s.swr)) : 0; // highest at the end toward the antenna
  const why = line ? `${c.names[line.id] ?? line.id} absorbs it${swr >= 10 ? `, because the SWR at its antenna end is ${swr >= 100 ? "over 100" : Math.round(swr)}` : ""}.` : "It is lost in the feed system.";
  return { level: "warn", code: "engine-no-power", message: `Almost no power reaches the antenna. ${why}`, ...(most ? { block: most } : {}), fixes: [] };
}
/** More lost there than the radio gives means that power comes out of the antenna. The stability check says so. */
const starved = (f: NonNullable<Answer["focus"]>) => { const lost = f.losses.reduce((sum, l) => sum + (l.kind === "part" ? l.watts : 0), 0) / f.power; return lost > 0.99 && lost < 1.001; };

type Known = Map<number, FrequencyResult>;
/** Never trades a better pattern for a worse one, or for none. */
function keep(known: Known, r: FrequencyResult) { const old = known.get(r.f); if (!(old?.fields ?? old?.power) || ((r.fields ?? r.power) && !r.rough)) known.set(r.f, r); }
interface Flight { frequencies: number[]; patterns: number[]; /** Its pattern stays a rough one. */ rough: boolean; stop: AbortController; listeners: Set<(f: number) => void>; done: Promise<void> }
const KEEP = 80; // antennas
const LIGHT = 299.792458;
/** How thick a conductor can be, in wavelengths. Above `most`, over 10% more power leaves than goes in. Up to `poor`, it's within 3%. */
const THICK = { poor: 0.08, most: 0.15 };

/** Whether the answer still depends on how finely the conductors are divided. It says nothing about whether the model is like the real antenna. */
export interface Stability { stable: boolean; reason: string }
interface Outcome { swr: number; gamma: Cx; /** reflection at the radio */ figures: PatternFigures; surplus: number }

/**
 * `surplus` is power radiated, or lost in coils and the like, over power that reached the antenna. More than 1 is impossible, so it shows an error in the
 * calculation. `sum` is the same without soil, and with the wire's own loss, so it has to be 1. The gain is off by as much. `own`: `half` leaves out the numbers
 * of segments that parts have of their own.
 */
export function judge(fine: Outcome, half: Outcome, own = false, sum = 1): Stability {
  const how = `Calculating with half the ${own ? "usual " : ""}detail`;
  const match = Math.hypot(fine.gamma.re - half.gamma.re, fine.gamma.im - half.gamma.im), gain = Math.abs(fine.figures.gain - half.figures.gain);
  // Half the detail changes the reflection by about 2.4 times the real error of the answer shown (1.5 to 9.7 times).
  const off = 10 * Math.log10(Math.max(sum, 1e-3)), adds = Math.abs(off) < 0.4, stable = match < 0.1 && gain < 0.4 && fine.surplus < 1.03 && adds;
  const show = (s: number) => (s < 10 ? s.toFixed(2) : "over 10");
  if (fine.surplus === Infinity) return { stable, reason: "The calculation shows power coming out of the antenna into the feed system, which is impossible. Check for parts that are very close together or very thick." };
  if (fine.surplus >= 1.03) return { stable, reason: `The calculation shows ${Math.round((fine.surplus - 1) * 100)}% more power leaving the antenna than reaching it. Check for parts that are very close together or very thick${own ? ", or that have too few segments" : ""}.` };
  if (!adds) return { stable, reason: off > 0 ? `The calculation shows ${Math.round((sum - 1) * 100)}% more power leaving the antenna than reaching it, so the gain is about ${off.toFixed(1)} dB too high.` : `The calculation loses ${Math.round((1 - sum) * 100)}% of the power that reaches the antenna, so the gain is about ${(-off).toFixed(1)} dB too low.` };
  const same = match < 0.02 && show(fine.swr) === show(half.swr) && gain < 0.05;
  return {
    stable, reason: same ? `${how} gives the same answer.`
      : `${how} gives ${show(half.swr) === show(fine.swr) ? "the same SWR" : `SWR ${show(half.swr)} instead of ${show(fine.swr)}`}, and ${gain < 0.05 ? "the same gain" : `${gain.toFixed(1)} dB ${half.figures.gain > fine.figures.gain ? "more" : "less"} gain`}.${stable ? "" : own ? " The number of segments set for a part may be too low." : ""}`,
  };
}

/** The frequency asked for, or the middle of the band. Sweep points are used as they are, so that what is known about them counts. */
export const focusPoint = (band: string, focus?: number) => {
  const b = bandOf(band), want = focus && focus >= b.from - 1e-6 && focus <= b.to + 1e-6 ? focus : middleOf(b);
  return sweepOf(b).find((f) => Math.abs(f - want) < 1e-5) ?? +want.toPrecision(9);
};
const withFocus = (sweep: number[], focus: number) => (sweep.includes(focus) ? sweep : [...sweep, focus].sort((a, b) => a - b));

export class Simulator {
  private known = new Map<string, Known>();
  engine: Engine;
  constructor(engine: Engine) { this.engine = engine; }

  prepare(project: Project, band: string, quality: Quality, units?: UnitSystem): { c: Compiled; m: Mesh | null; issues: Issue[]; key: string } {
    const ground = groundOf(project), c = compile(project, { ground, designMHz: designMHz(project), units });
    if (!c.ok || !c.ports.length) return { c, m: null, issues: c.issues, key: "" };
    if (c.aperture) {
      const issues = [...c.issues, ...cableIssues(c, band), ...hornIssues(c, band, units)], { horn: _, dish: __, ...shape } = c.aperture;
      return { c, m: issues.some((i) => i.level === "error") ? null : noMesh(ground), issues, key: JSON.stringify([ground, shape]) };
    }
    const m = mesh(c, ground, bandOf(band).to, quality, withDetail(this.engine.rules, project.detail));
    const issues = [...c.issues, ...this.engine.review(c, m, ground, middleOf(bandOf(band)), units), ...[this.unfit(project, band, c, m, units) ?? []].flat(), ...cableIssues(c, band)];
    const key = JSON.stringify([m.ground, m.symmetry, m.ports, m.wires.map((w) => ({ ...w, strand: 0, block: "" }))]); // everything but what a wire is called
    return { c, m: issues.some((i) => i.level === "error") ? null : m, issues, key };
  }

  /**
   * What is wrong with this band only: the antenna is too large for the engine there, or a conductor is too thick for the short waves. Says so, and
   * looks for what would work: other bands, or fewer segments.
   */
  private unfit(project: Project, band: string, c: Compiled, m: Mesh, units?: UnitSystem): Issue | null {
    const most = this.engine.capabilities.maxSegments, ground = groundOf(project), label = bandOf(band).label, n = (v: number) => v.toLocaleString("en-US"), short = (b: string) => LIGHT / bandOf(b).to;
    const thick = c.strands.flatMap((s) => s.pieces.map((q) => ({ block: s.block, d: 2 * q.radius }))).reduce((a, b) => (b.d > a.d ? b : a), { block: "", d: 0 }), share = thick.d / short(band), is = (id: string) => `${c.names[id] ?? id} ${project.blocks.find((b) => b.id === id)?.type === "radials" ? "are" : "is"}`;
    if (m.segments <= most && share <= THICK.poor) return null;
    const size = `${is(thick.block)} ${units === "feet" || thick.d >= 0.1 ? format(thick.d, "length", units) : `${+(thick.d * 1000).toPrecision(2)} mm`} thick, and that is ${Math.round(share * 100)}% of a wavelength on ${label}`;
    if (m.segments <= most && share <= THICK.most) return { level: "warn", code: "engine-thick-here", message: `${size}. Results are less exact there.`, block: thick.block, fixes: [] };
    const fits = (p: Project, b: string) => { const q = p === project ? c : compile(p, { ground, designMHz: designMHz(p) }); return thick.d / short(b) <= THICK.most && mesh(q, ground, bandOf(b).to, "fine", withDetail(this.engine.rules, p.detail)).segments <= most; };
    const instead: Instead = { band, bands: project.bands.filter((b) => b !== band && fits(project, b)) }, now = project.detail?.segments ?? this.engine.rules.density;
    const others = instead.bands.map((b) => bandOf(b).label), rest = others.length > 1 ? (others.length < project.bands.length - 1 ? ` ${others.length} other bands still work.` : " The other bands still work.") : others.length ? ` ${others[0]} still works.` : "";
    if (share > THICK.most) return { level: "error", code: "engine-too-thick", message: `${size}. The engine can only handle up to ${THICK.most * 100}%.${rest}`, block: thick.block, instead, fixes: [] };
    if (project.blocks.some((b) => b.segments) && fits({ ...project, blocks: project.blocks.map((b) => ({ ...b, segments: "" })) }, band)) instead.usual = true;
    // Fewer segments make every band less exact, so that is only offered if nothing else helps, or if someone asked for more than usual.
    else if (!instead.bands.length || now > this.engine.rules.density) { const d = [60, 40, 30, 20, 15].find((x) => x < now && x >= this.engine.rules.density / 2 && fits({ ...project, detail: { ...project.detail, segments: x } }, band)); if (d) instead.segments = d; }
    const long = new Map<string, number>();
    for (const s of c.strands) if (!s.copies) long.set(s.block, (long.get(s.block) ?? 0) + s.pieces.reduce((sum, q) => sum + dist(q.a, q.b), 0));
    const [block, metres] = [...long].sort((a, b) => b[1] - a[1])[0] ?? ["", 0], halves = (2 * metres) / short(band);
    const why = halves >= 20 ? `${is(block)} about ${n(+halves.toPrecision(2))} half waves long there. That takes ${n(m.segments)} segments` : `It takes ${n(m.segments)} segments`;
    return { level: "error", code: "engine-too-big", message: `This antenna is too large to calculate on ${label}. ${why}, and the engine can handle ${n(most)}.${rest}`, instead, fixes: [] };
  }

  /** Runs the engine, or computes a dish or a horn without it. */
  private async work(c: Compiled, job: Job, each: (r: FrequencyResult) => void, signal: AbortSignal): Promise<void> {
    if (!c.aperture) { await this.engine.run(job, each, signal); return; }
    calculate(c.aperture, job.mesh.ground, job.frequencies, job.patterns, job.rough === "only", each);
  }

  private recall(key: string): Known {
    const k = this.known.get(key) ?? new Map();
    this.known.delete(key);
    this.known.set(key, k); // most recent last
    if (this.known.size > KEEP) for (const old of this.known.keys()) if (!this.flights.has(old)) { this.known.delete(old); break; } // never one that is still being calculated
    return k;
  }

  /**
   * Answers with what is already known at once, then again as the engine delivers. Requests for the same conductors share one
   * engine run, so changing the coax during a sweep doesn't start the sweep over. A run nobody waits for any more is stopped.
   */
  async solve(q: SolveRequest, emit: (u: Update) => void, signal: AbortSignal): Promise<void> {
    const { c, m, issues, key } = this.prepare(q.project, q.band, q.quality, q.units);
    if (!m) { emit({ issues, answer: null, done: true }); return; }
    const known = this.recall(key), focus = focusPoint(q.band, q.focus), all = withFocus(sweepOf(bandOf(q.band)), focus);
    const wanted = q.quality === "fine" ? all : all.filter((f, i) => i % 4 === 0 || f === focus);
    const enough = (k?: FrequencyResult) => !!(k?.fields ?? k?.power) && (q.quality === "coarse" || !k.rough);
    const have = (f: number) => (f === focus ? enough(known.get(f)) : known.has(f));
    const t0 = performance.now();
    const say = (done: boolean) => {
      const answer = assemble(c, m, known, wanted, focus, q, done, done ? (performance.now() - t0) / 1000 : 0);
      const first = !done ? [] : !answer.focus ? [NO_ANSWER] : starved(answer.focus) ? [noPower(answer.focus, q.project, c)] : [];
      const doubts = (done && answer.focus?.currents && this.engine.doubts?.(c, answer.focus.currents, m.ground, focus)) || [];
      emit({ issues: [...first, ...issues, ...doubts], answer, done });
    };
    if (wanted.every(have)) { say(true); return; }
    if (known.size) say(false); else emit({ issues, answer: null, done: false }); // what there is to say about the antenna doesn't wait for the engine

    const flights = this.flights.get(key) ?? [];
    this.flights.set(key, flights);
    const coming = (f: number) => flights.some((x) => !x.stop.signal.aborted && (f === focus ? x.patterns.includes(f) && (q.quality === "coarse" || !x.rough) : x.frequencies.includes(f)));
    const missing = wanted.filter((f) => !have(f) && !coming(f)).sort((a, b) => +(b === focus) - +(a === focus));
    if (missing.length) {
      const flight: Flight = { frequencies: missing, patterns: missing.includes(focus) ? [focus] : [], rough: q.quality === "coarse", stop: new AbortController(), listeners: new Set(), done: Promise.resolve() };
      flight.done = this.work(c, { mesh: m, ...flight, rough: q.quality === "coarse" ? "only" : "first" }, (r) => {
        keep(known, r);
        for (const l of flight.listeners) l(r.f);
      }, flight.stop.signal).then(() => {}).finally(() => { flights.splice(flights.indexOf(flight), 1); if (!flights.length) this.flights.delete(key); });
      flights.push(flight);
    }

    // Results arrive in bursts. Passing on every one would only make the interface redraw more often.
    let last = 0;
    const heard = (f: number) => {
      const now = performance.now();
      if (f === focus || now - last > 60) { last = now; say(false); }
    };
    // One that was stopped stays in the list until it has ended, and waiting for it would mean being stopped along with it.
    const mine = flights.filter((x) => !x.stop.signal.aborted && x.frequencies.some((f) => wanted.includes(f)));
    mine.forEach((x) => x.listeners.add(heard));
    let cancel = () => {};
    try {
      await Promise.race([
        Promise.all(mine.map((x) => x.done)),
        new Promise((_, reject) => { cancel = () => reject(new Cancelled()); if (signal.aborted) cancel(); else signal.addEventListener("abort", cancel, { once: true }); }),
      ]);
    } finally {
      signal.removeEventListener("abort", cancel);
      for (const x of mine) { x.listeners.delete(heard); if (!x.listeners.size) x.stop.abort(); x.done.catch(() => {}); }
    }
    say(true);
  }
  private flights = new Map<string, Flight[]>();

  /** One frequency only, for searches. */
  private async peek(project: Project, band: string, f: number, signal: AbortSignal): Promise<Look | null> {
    const { c, m, key } = this.prepare(project, band, "fine");
    if (!m) return null;
    const known = this.recall(key);
    if (!known.has(f)) await this.work(c, { mesh: m, frequencies: [f], patterns: [] }, (r) => keep(known, r), signal);
    const r = known.get(f);
    return r ? { parts: c.parts, ports: c.ports, y: r.y } : null;
  }

  /** Find the values of a gamma match, hairpin, stub, or L network that give the lowest SWR at a frequency. */
  match(project: Project, block: string, band: string, focus: number | undefined, signal: AbortSignal, units?: UnitSystem): Promise<Match | null> {
    const f = focusPoint(band, focus);
    return match(project, block, f, units, (p) => this.peek(p, band, f, signal));
  }
  private async impedance(project: Project, band: string, f: number, signal: AbortSignal): Promise<FeedSolution | null> {
    const l = await this.peek(project, band, f, signal);
    return l && solveFeed(l.parts, l.ports, l.y, f);
  }

  /** Find the length of one part that gives the lowest SWR at a frequency. Only that length changes. */
  async trim(project: Project, block: string, prop: string, band: string, focus: number | undefined, signal: AbortSignal, units?: UnitSystem): Promise<{ value: string; swr: number; before: number } | null> {
    const start = compile(project, { ground: groundOf(project), designMHz: designMHz(project) }).values[`${block}.${prop}`], f = focusPoint(band, focus);
    if (!start) return null;
    const score = async (v: number) => {
      const s = await this.impedance(updateBlock(project, block, { [prop]: `${v} m` }), band, f, signal);
      return s ? s.swr : Infinity;
    };
    const before = await score(start);
    let best = { v: start, swr: before }, span = 0.12;
    for (let round = 0, further = 6; round < 4; round++) {
      const middle = best.v, steps = [-1, -0.75, -0.5, -0.25, 0.25, 0.5, 0.75, 1].map((k) => middle * (1 + k * span));
      const swr = await Promise.all(steps.map(score));
      swr.forEach((s, i) => { if (s < best.swr) best = { v: steps[i], swr: s }; });
      if (Math.abs(best.v / middle - 1) > span * 0.99 && further-- > 0) round--; else span /= 4; // the best so far is at the edge, so it goes on from there
    }
    if (!Number.isFinite(best.swr)) return null;
    // Report what the rounded length gives, since that is what goes into the project.
    const value = toInput(best.v, "length", units);
    const s = await this.impedance(updateBlock(project, block, { [prop]: value }), band, f, signal);
    return s && s.swr <= before ? { value, swr: s.swr, before } : { value: toInput(start, "length", units), swr: before, before };
  }

  /** Everything for one band, without the steps in between. */
  async answer(q: SolveRequest, signal: AbortSignal): Promise<Answer | null> {
    let last: Answer | null = null;
    await this.solve(q, (u) => { last = u.answer; }, signal);
    return last;
  }

  /** How far to trust the numbers: does half the detail give the same answer, and does the power add up? */
  async stability(project: Project, band: string, focus: number | undefined, signal: AbortSignal): Promise<Stability | null> {
    if (this.prepare(project, band, "coarse").c.aperture) return null; // nothing there is divided
    // A part with a number of segments of its own would be compared with nearly the same thing: one segment can't be halved.
    const own = project.blocks.some((b) => b.segments), usual = own ? { ...project, blocks: project.blocks.map((b) => ({ ...b, segments: "" })) } : project;
    const at = async (project: Project, quality: Quality) => {
      const { c, m, key } = this.prepare(project, band, quality), f = focusPoint(band, focus);
      if (!m) return null;
      const known = this.recall(key), have = known.get(f);
      if (!(have?.fields ?? have?.power) || have.rough) {
        await this.engine.run({ mesh: m, frequencies: [f], patterns: [f] }, (r) => known.set(r.f, r), signal);
      }
      const r = known.get(f), s = r && solveFeed(c.parts, c.ports, r.y, f), pattern = s && combine(r, s.ports, s.powerIn);
      if (!s || !pattern) return null;
      const z0 = c.parts.find((p) => p.kind === "source")?.z0 ?? 50, fig = figures(pattern);
      return { swr: s.swr, gamma: reflection(s.z, z0), figures: fig, surplus: balance(c, s, fig) };
    };
    const fine = await at(project, "fine"), half = fine && await at(usual, "coarse");
    if (fine && !half && fine.surplus < 1.03) return { stable: false, reason: `Calculating with half the ${own ? "usual " : ""}detail gives no result.` };
    return fine ? judge(fine, half ?? fine, own, this.engine.leaks ? await this.sum(project, band, focusPoint(band, focus), signal) : 1) : null;
  }

  /** What comes out of the antenna for each watt that goes in, with the same segments but without soil, or over perfect ground if something stands on it. */
  private async sum(project: Project, band: string, f: number, signal: AbortSignal): Promise<number> {
    const { c, m } = this.prepare(project, band, "fine");
    if (!m || m.ground.kind !== "real" || m.touchesSoil) return 1;
    const mesh: Mesh = { ...m, ground: { kind: m.wires.some((w) => Math.min(w.a[2], w.b[2]) < 1e-6) ? "perfect" : "free" } };
    let r: FrequencyResult | undefined;
    await this.engine.run({ mesh, frequencies: [f], patterns: [f] }, (x) => { r = x; }, signal);
    const s = r && solveFeed(c.parts, c.ports, r.y, f), pattern = s && combine(r!, s.ports, s.powerIn);
    return s && pattern ? balance(c, s, figures(pattern), currentsOf(mesh, r!, s.ports, f)?.lost) : 1;
  }

  deck(project: Project, band: string, focus?: number): string {
    const { c, m, issues } = this.prepare(project, band, "fine");
    if (c.aperture) throw new Error("A feedhorn isn't calculated by an engine, so there is no input for one.");
    if (!m) throw new Error(issues.find((i) => i.level === "error")?.message ?? "The model has a problem.");
    const f = focusPoint(band, focus);
    return this.engine.describe({ mesh: m, frequencies: [f], patterns: [f] });
  }
}

export { Cancelled };

function assemble(c: Compiled, m: Mesh, known: Known, wanted: number[], focus: number, q: SolveRequest, whole: boolean, engineSeconds: number): Answer {
  const points: SweepPoint[] = [], source = c.parts.find((p) => p.kind === "source");
  let at: { s: FeedSolution; r: FrequencyResult } | null = null;
  for (const f of wanted) {
    const r = known.get(f), s = r && solveFeed(c.parts, c.ports, r.y, f);
    if (!r || !s) continue;
    points.push({ f, z: s.z, swr: s.swr, ...(s.untuned === undefined ? {} : { untuned: s.untuned }) });
    if (f === focus) at = { s, r };
  }
  const pattern = at && combine(at.r, at.s.ports, at.s.powerIn), currents = at && currentsOf(m, at.r, at.s.ports, focus);
  return {
    band: q.band, quality: q.quality, points, expected: wanted.length, whole, z0: source?.z0 ?? 50, segments: currents?.amps.length ?? m.segments, engineSeconds,
    focus: at && pattern ? {
      f: focus, z: at.s.z, swr: at.s.swr, pattern, parts: at.s.parts, power: at.s.powerIn,
      ...powerOf(c, at.s, figures(pattern), c.aperture ? 0 : currents?.lost ?? null, m.ground.kind === "real"),
      currents: currents && { ends: currents.ends, amps: currents.amps, blocks: currents.blocks },
    } : null,
  };
}

/**
 * Where the power goes. The parts of the feed system come first, from the radio outward, then the ground, and then the conductors. Everything but the
 * ground is computed one by one. Over real ground, what is left warms the soil. The rows always add up to the power from the radio.
 * Next to nothing is left out, unless it is a share of what is left at the antenna: after a coax that takes 99 W, 0.05 W can be 0.2 dB.
 */
function powerOf(c: Compiled, s: FeedSolution, f: PatternFigures, wire: number | null, soil: boolean): { figures: PatternFigures; losses: Loss[] } {
  const parts = Object.entries(s.parts).filter(([, r]) => r.lost > 0).map(([block, r]): Loss => ({ kind: "part", block, label: `${c.names[block] ?? block} loss`, watts: r.lost }));
  const sky = Math.max(0, Math.min(f.radiated * s.powerIn, s.powerAntenna - (wire ?? 0))), rest = s.powerIn - sky - (wire ?? 0) - parts.reduce((t, l) => t + l.watts, 0);
  const nth = (l: Loss) => { const i = c.outward.indexOf(l.block!); return i < 0 ? c.outward.length : i; }; // coils and the like are on the antenna, after everything else
  const losses: Loss[] = [
    ...parts.sort((a, b) => nth(a) - nth(b) || b.watts - a.watts),
    { kind: "ground", block: null, label: wire === null ? "Ground and resistive loss" : "Ground loss", watts: soil ? rest : 0 },
    { kind: "wire", block: null, label: "Resistive loss", watts: wire ?? 0 },
    { kind: "error", block: null, label: "Not accounted for", watts: soil ? 0 : rest },
  ];
  return { figures: { ...f, radiated: sky / s.powerIn }, losses: [...losses.filter((l) => l.watts > s.powerIn * 5e-4 || (l.kind !== "error" && l.watts > sky * 0.01)), { kind: "radiated", block: null, label: "Radiated", watts: sky }] };
}

/** Power that leaves the antenna, or is lost in its coils and in its wire, for each watt that reaches it. Infinite if it gives off power without getting any. */
export function balance(c: Compiled, s: FeedSolution, f: PatternFigures, wire = 0): number {
  const loads = Object.entries(s.parts).reduce((t, [block, r]) => t + (c.outward.includes(block) ? 0 : r.lost), 0), into = s.powerAntenna + loads;
  if (into < -1e-3 * s.powerIn) return Infinity;
  return into > 1e-6 * s.powerIn ? (f.radiated * s.powerIn + wire + loads) / into : 1;
}

/** The current in each segment, and the power lost in the resistance of all of them. */
export function currentsOf(m: Mesh, r: FrequencyResult, volts: Cx[], f: number) {
  if (!r.currents) return null;
  const n = r.samples ? r.samples.length / 7 : m.segments, ends = new Float32Array(n * 6), amps = new Float32Array(n), ohms = new Float64Array(n), blocks: string[] = Array.from({ length: n }, () => "");
  let k = 0;
  const put = (w: Mesh["wires"][number], turn: number) => {
    const cos = Math.cos(turn), sin = Math.sin(turn);
    const back = (v: Vec3): Vec3 => [v[0] * cos - v[1] * sin - m.shift[0], v[0] * sin + v[1] * cos - m.shift[1], v[2]];
    const a = back(w.a), b = back(w.b), each = w.conductivity ? (ohmsPerMeter(w.radius, w.conductivity, f) * dist(w.a, w.b)) / w.segments : 0;
    for (let s = 0; s < w.segments; s++, k++) {
      for (let j = 0; j < 3; j++) {
        ends[k * 6 + j] = a[j] + ((b[j] - a[j]) * s) / w.segments;
        ends[k * 6 + 3 + j] = a[j] + ((b[j] - a[j]) * (s + 1)) / w.segments;
      }
      blocks[k] = w.block; ohms[k] = each;
    }
  };
  // Same order as the engine: every copy of the ring in turn, then the rest.
  if (r.samples) {
    const a = r.samples;
    for (let j = 0; j < a.length; j += 7) {
      put({ ...m.wires[a[j]], a: [a[j+1], a[j+2], a[j+3]], b: [a[j+4], a[j+5], a[j+6]], segments: 1 }, 0);
    }
  } else {
    const sector = m.symmetry?.sector ?? 0;
    for (let c = 0; c < (m.symmetry?.copies ?? 0); c++) for (let i = 0; i < sector; i++) put(m.wires[i], (2 * Math.PI * c) / m.symmetry!.copies);
    for (let i = sector; i < m.wires.length; i++) put(m.wires[i], 0);
  }
  let lost = 0;
  for (let s = 0; s < n; s++) {
    let re = 0, im = 0;
    for (let p = 0; p < r.ports; p++) {
      const j = (p * n + s) * 2;
      re += volts[p].re * r.currents[j] - volts[p].im * r.currents[j + 1];
      im += volts[p].re * r.currents[j + 1] + volts[p].im * r.currents[j];
    }
    amps[s] = Math.hypot(re, im) / Math.SQRT2;
    lost += amps[s] ** 2 * ohms[s];
  }
  return { ends, amps, blocks, lost };
}
