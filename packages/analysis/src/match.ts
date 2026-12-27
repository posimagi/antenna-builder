// "Match it": finds the values of a gamma match, hairpin, stub, L network, or transformer that give the lowest SWR at one frequency, and those of a
// coil, capacitor, or linear loading that make an antenna resonant. Capacitors, coils, and stubs only change the circuit, so they are tried by the
// thousand. A rod, folded wires, or an element change the antenna, and every length of those is a run of the engine.

import { type Block, type CircuitPart, coilBySize, compile, type Compiled, isDriven, LIGHT, type Port, type Project, plugOf, propText, SPECS, toInput, turnsFor, type UnitSystem, updateBlock } from "@app/core";
import { designMHz, groundOf } from "@app/parts";
import { loadImpedance, reflection, solveFeed } from "./circuit.ts";
import { cabs, type Cx } from "./complex.ts";
import { matchingL } from "./lnet.ts";

/** `resonant` says that the values make the part's own conductor resonate, whatever that does to the SWR. */
export interface Match { changes: { block: string; props: Record<string, string> }[]; swr: number; before: number; resonant?: boolean }
/** What the feed system needs to know about the antenna at one frequency. */
export interface Look { parts: CircuitPart[]; ports: Port[]; y: Float64Array }
type Peek = (p: Project) => Promise<Look | null>;

/** One value of the circuit that may change, with the range worth trying. */
interface Knob { prop: string; kind: "length" | "inductance" | "capacitance"; from: number; to: number }

/** Reactances worth trying, in ohms. */
const LEAST = 0.5, MOST = 10000;

function knobsOf(b: Block, f: number): Knob[] {
  const w = 2 * Math.PI * f * 1e6, c: [number, number] = [1 / (w * MOST), 1 / (w * LEAST)], l: [number, number] = [LEAST / w, MOST / w], lam = LIGHT / f;
  const cap = (prop: string): Knob => ({ prop, kind: "capacitance", from: c[0], to: c[1] }), coil: Knob = { prop: "inductance", kind: "inductance", from: l[0], to: l[1] };
  if (b.type === "gamma") return propText(b, "kind") === "omega" ? [cap("series"), cap("shunt")] : [cap("series")];
  if (b.type === "network") return [coil, cap("capacitance")];
  if (b.type === "load") return b.kind === "linear" ? [] : [propText(b, "kind") === "capacitor" ? cap("capacitance") : coil];
  switch (propText(b, "kind")) {
    case "coil": return [coil];
    case "capacitor": return [cap("capacitance")];
    default: return [{ prop: "length", kind: "length", from: lam * 0.002, to: lam * (propText(b, "kind") === "hairpin" ? 0.15 : 0.45) }];
  }
}

function setKnob(parts: CircuitPart[], blocks: string[], prop: string, v: number): CircuitPart[] {
  return parts.map((p) => {
    if (p.kind !== "load" || !blocks.includes(p.block) || p.prop !== prop) return p;
    const load = p.load.kind === "coil" ? { ...p.load, l: v } : p.load.kind === "capacitor" ? { ...p.load, c: v } : p.load.kind === "stub" ? { ...p.load, length: v } : p.load;
    return { ...p, load };
  });
}

/** How much comes back from the antenna, from 0 to 1, with these values in the circuit. */
function score(look: Look, blocks: string[], knobs: Knob[], logs: number[], f: number): number {
  const parts = knobs.reduce((all, k, i) => setKnob(all, blocks, k.prop, Math.exp(Math.min(Math.log(k.to), Math.max(Math.log(k.from), logs[i])))), look.parts);
  const s = solveFeed(parts, look.ports, look.y, f), z0 = parts.find((p) => p.kind === "source")?.z0 ?? 50;
  return s ? cabs(reflection(s.z, z0)) : 1;
}

/** Looks around a point in steps that shrink. Slow, but nothing can trip it up, and each try takes microseconds. */
function settle(fn: (x: number[]) => number, x0: number[], step: number): { x: number[]; low: number } {
  let x = x0, low = fn(x0);
  for (let s = step, n = 0; s > 1e-5 && n < 400; n++) {
    const tries = x.flatMap((_, i) => [s, -s].map((d) => x.map((v, j) => (j === i ? v + d : v))));
    if (x.length === 2) for (const [a, b] of [[s, s], [s, -s], [-s, s], [-s, -s]]) tries.push([x[0] + a, x[1] + b]);
    let best = low, at = x;
    for (const t of tries) { const v = fn(t); if (v < best) { best = v; at = t; } }
    if (at === x) s /= 2; else { x = at; low = best; }
  }
  return { x, low };
}

/** The best values of the circuit for an antenna as it is. */
function inner(look: Look, blocks: string[], knobs: Knob[], f: number, seeds: number[][] = [], fn = (x: number[]) => score(look, blocks, knobs, x, f)): { values: number[]; low: number } {
  if (!knobs.length) return { values: [], low: fn([]) };
  const n = knobs.length === 1 ? 60 : 18;
  const marks = knobs.map((k) => Array.from({ length: n }, (_, i) => Math.log(k.from) + ((Math.log(k.to) - Math.log(k.from)) * i) / (n - 1)));
  const grid = marks.length === 1 ? marks[0].map((a) => [a]) : marks[0].flatMap((a) => marks[1].map((b) => [a, b]));
  const start = [...seeds, ...grid].map((x) => ({ x, v: fn(x) })).sort((a, b) => a.v - b.v).slice(0, 3), step = (Math.log(knobs[0].to) - Math.log(knobs[0].from)) / n / 2;
  const { x, low } = start.map((s) => settle(fn, s.x, step)).reduce((a, b) => (b.low < a.low ? b : a));
  return { values: x.map((v, i) => Math.min(knobs[i].to, Math.max(knobs[i].from, Math.exp(v)))), low };
}

/** What an L network sees toward the antenna, with everything on its other side taken away. */
function seenBy(look: Look, block: string, f: number): Cx | null {
  const mine = look.parts.filter((p) => p.kind === "load" && p.block === block) as Extract<CircuitPart, { kind: "load" }>[], source = look.parts.find((p) => p.kind === "source");
  if (!mine.length || !source) return null;
  const rest = look.parts.filter((p) => !(p.kind === "load" && p.block === block) && p.kind !== "source");
  return solveFeed([...rest, { ...source, hot: mine[0].turned ? mine[0].q : mine[0].p, ret: mine[1].q }], look.ports, look.y, f)?.z ?? null;
}

/**
 * How far a coil or a capacitor is from making the conductor that it sits on resonate, from 0 to 1. At resonance, its reactance and that of the
 * antenna, seen from its place, cancel. For a conductor without a feedpoint, such as a reflector.
 */
function offResonance(look: Look, blocks: string[], prop: string, v: number, f: number): number {
  const parts = setKnob(look.parts, blocks, prop, v), mine = parts.find((p) => p.kind === "load" && p.block === blocks[0]), source = parts.find((p) => p.kind === "source");
  if (mine?.kind !== "load" || source?.kind !== "source") return 1;
  const rest: CircuitPart[] = parts.flatMap((p): CircuitPart[] => (p === mine ? [] : p === source ? [{ kind: "load", block: p.block, p: p.hot, q: p.ret, load: { kind: "resistor", r: p.z0 } }] : [p]));
  const s = solveFeed([...rest, { ...source, hot: mine.p, ret: mine.q }], look.ports, look.y, f), x = s ? Math.abs(s.z.im + loadImpedance(mine.load, f).im) : Infinity;
  return Number.isFinite(x) ? x / (x + 50) : 1;
}

/** The same part on the other side of the center, with the same values. The two belong together, so both change. */
function twinsOf(p: Project, b: Block, c: Compiled): string[] {
  const along = c.along[b.id], length = c.rails[b.mount?.on ?? ""]?.length ?? 0, keys = SPECS[b.type].props.filter((s) => s.kind !== "place" && (!s.when || s.when(b, p))).map((s) => s.key);
  return p.blocks.filter((x) => x.id !== b.id && x.type === b.type && x.mount?.on === b.mount?.on && Math.abs(c.along[x.id] + along - length) < length * 0.01
    && keys.every((k) => propText(x, k) === propText(b, k))).map((x) => x.id);
}

const HOLD: Record<string, string> = { capacitance: "100 pF", inductance: "1 uH", length: "0.1 m" };

export async function match(project: Project, block: string, f: number, units: UnitSystem | undefined, peek: Peek): Promise<Match | null> {
  const b = project.blocks.find((x) => x.id === block);
  if (!b || !["gamma", "stub", "network", "load", "transformer"].includes(b.type)) return null;
  const swrAt = async (p: Project) => { const l = await peek(p); if (!l) return Infinity; const s = solveFeed(l.parts, l.ports, l.y, f); return s ? s.swr : Infinity; };
  const before = await swrAt(project), compiled = compile(project, { ground: groundOf(project), designMHz: designMHz(project) }), { values } = compiled;
  if (b.type === "transformer") {
    let best = { ratio: propText(b, "ratio"), swr: before };
    for (const [ratio] of SPECS.transformer.props.find((s) => s.key === "ratio")!.choices!) { const swr = await swrAt(updateBlock(project, block, { ratio })); if (swr < best.swr) best = { ratio, swr }; }
    return Number.isFinite(best.swr) ? { changes: best.swr < before ? [{ block, props: { ratio: best.ratio } }] : [], swr: best.swr, before } : null;
  }
  const twins = b.type === "load" ? twinsOf(project, b, compiled) : [], all = [block, ...twins], both = (p: Project, props: Record<string, string>) => all.reduce((q, id) => updateBlock(q, id, props), p);
  if (b.type === "load" && propText(b, "kind") === "trap") {
    // A trap has its own resonance, whatever it sits on.
    const c = 1 / ((2 * Math.PI * f * 1e6) ** 2 * values[`${block}.inductance`]), props = { capacitance: toInput(+c.toPrecision(3), "capacitance") };
    return Number.isFinite(c) ? { changes: all.map((id) => ({ block: id, props })), swr: await swrAt(both(project, props)), before, resonant: true } : null;
  }
  const knobs = knobsOf(b, f), size = coilBySize(b) && { diameter: values[`${block}.coilDiameter`], length: values[`${block}.coilLength`], wire: values[`${block}.coilWire`] };
  // Values that are empty so far need a part in the circuit before they can be tried.
  const ready = updateBlock(project, block, Object.fromEntries(knobs.filter((k) => !propText(b, k.prop)).map((k) => [k.prop, HOLD[k.kind]])));
  const finish = async (p: Project, props: Record<string, string>, host?: { block: string; props: Record<string, string> }): Promise<Match> => {
    const swr = await swrAt(both(host ? updateBlock(p, host.block, host.props) : p, props));
    return swr < before ? { changes: [...(host ? [host] : []), ...all.map((id) => ({ block: id, props }))], swr, before } : { changes: [], swr: before, before };
  };
  const written = (found: number[]) => Object.fromEntries(knobs.map((k, i) => k.prop === "inductance" && size ? ["turns", String(+turnsFor(found[i], size).toPrecision(3))] : [k.prop, toInput(k.kind === "length" ? found[i] : +found[i].toPrecision(3), k.kind, units)]));

  if (b.type === "network") {
    const look = await peek(ready), z = look && seenBy(look, block, f), z0 = look?.parts.find((p) => p.kind === "source")?.z0 ?? 50, q = values[`${block}.q`] || 200;
    if (!look || !z) return null;
    let best: { p: Project; found: number[]; low: number } | null = null;
    for (const kind of ["lowpass", "highpass"]) for (const across of ["antenna", "line"]) {
      const p = updateBlock(ready, block, { kind, across }), mine = await peek(p);
      if (!mine) continue;
      const facing = mine.parts.some((x) => x.block === block && x.kind === "load" && x.turned) ? (across === "antenna" ? "line" : "antenna") : across; // one that is the other way around
      const seeds = matchingL(z, z0, q, f).filter((n) => n.kind === kind && n.across === facing).map((n) => [Math.log(n.l), Math.log(n.c)]);
      const r = inner(mine, all, knobs, f, seeds);
      if (!best || r.low < best.low - 0.005) best = { p, found: r.values, low: r.low }; // a coil in series also stops harmonics, so it wins a tie
    }
    if (!best) return null;
    const { kind, across } = best.p.blocks.find((x) => x.id === block)!;
    return finish(best.p, { kind: String(kind), across: String(across), ...written(best.found) });
  }

  // A reflector or a director isn't fed, so its coil has nothing to do with the SWR. It is made resonant instead.
  const carrier = b.type === "load" && project.blocks.find((x) => x.id === b.mount?.on);
  if (carrier && carrier.type === "element" && !isDriven(carrier, project) && b.kind !== "linear" && !project.wires.some((w) => w.some((t) => t.startsWith(`${carrier.id}.`)))) {
    const look = await peek(ready);
    if (!look) return null;
    const r = inner(look, all, knobs, f, [], ([x]) => offResonance(look, all, knobs[0].prop, Math.exp(x), f));
    if (r.low > 0.05) return null;
    const props = written(r.values);
    return { changes: all.map((id) => ({ block: id, props })), swr: await swrAt(both(project, props)), before, resonant: true };
  }

  // The length that needs the engine: the rod itself, or the element that a hairpin or stub sits on.
  const own = b.type === "gamma" || b.kind === "linear", host = own ? b : b.type === "load" ? undefined : project.blocks.find((x) => x.type === "element" && plugOf(x, project, "feedpoint") && plugOf(x, project, "feedpoint")!.every((t) => project.wires.some((w) => w.includes(t) && w.some((r) => r.startsWith(`${block}.`)))));
  const start = host && values[`${host.id}.length`];
  const tryAt = async (scale: number) => {
    const props = { length: `${start! * scale} m` }, p = host && start ? (own ? both(ready, props) : updateBlock(ready, host.id, props)) : ready, look = await peek(p);
    return look ? { scale, ...inner(look, all, knobs, f) } : { scale, values: [] as number[], low: Infinity };
  };
  let best = await tryAt(1);
  if (host && start) {
    let marks = own ? [0.3, 0.42, 0.58, 0.76, 1.3, 1.7, 2.2, 3] : [0.88, 0.91, 0.94, 0.97, 1.03, 1.06], gap = own ? 0.3 : 0.03;
    for (let round = 0; round < 4 && best.low > 0.01; round++) {
      for (const r of await Promise.all(marks.map(tryAt))) if (r.low < best.low) best = r;
      gap /= round ? 3 : 1.6;
      marks = [-2, -1, 1, 2].map((k) => best.scale * (1 + (k * gap) / 2));
    }
  }
  if (!Number.isFinite(best.low)) return null;
  if (!host || !start) return finish(ready, written(best.values));
  const length = { length: toInput(start * best.scale, "length", units) };
  // Settle the circuit once more for the length as it is written down.
  const p = own ? both(ready, length) : updateBlock(ready, host.id, length), look = await peek(p), last = look ? inner(look, all, knobs, f).values : best.values;
  return own ? finish(ready, { ...length, ...written(last) }) : finish(ready, written(last), { block: host.id, props: length });
}
