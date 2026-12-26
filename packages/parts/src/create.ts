// Adding a part the way a person would: it lands somewhere sensible, at a workable size, connected to the obvious thing.

import {
  addBlock, addLine, type Block, type BlockType, compile, evaluate, FormulaError, isUpright, isWired, LIGHT, type Mount, type NewBlock, type Project, propText,
  removeLine, terminalsOf, toInput, type UnitSystem, updateBlock,
} from "@app/core";
import { bandOf, designMHz, groundOf, middleOf } from "./catalog.ts";

export type PartId = "mast" | "anchor" | "boom" | "driven" | "parasitic" | "vertical" | "wire" | "radials" | "counterpoise"
  | "coil" | "trap" | "resistor" | "transformer" | "feedline" | "choke" | "transmitter";

export interface Part { id: PartId; type: BlockType; label: string; group: "Supports" | "Conductors" | "On a conductor" | "Feed system"; about: string }

export const PARTS: Part[] = [
  { id: "mast", type: "mast", label: "Mast", group: "Supports", about: "Sets the height of what it carries" },
  { id: "boom", type: "boom", label: "Boom", group: "Supports", about: "Carries elements and sets their spacing" },
  { id: "anchor", type: "anchor", label: "Tie point", group: "Supports", about: "A tree, stake, or roof edge" },
  { id: "driven", type: "element", label: "Driven element", group: "Conductors", about: "Connected to the feedline" },
  { id: "parasitic", type: "element", label: "Parasitic element", group: "Conductors", about: "A reflector or director" },
  { id: "vertical", type: "element", label: "Vertical", group: "Conductors", about: "Stands on the ground or a mast" },
  { id: "wire", type: "wire", label: "Wire", group: "Conductors", about: "Runs between two supports, or slopes down from one" },
  { id: "radials", type: "radials", label: "Radials", group: "Conductors", about: "Buried, on the ground, or raised" },
  { id: "counterpoise", type: "counterpoise", label: "Counterpoise", group: "Conductors", about: "A short return wire" },
  { id: "coil", type: "load", label: "Coil", group: "On a conductor", about: "Makes a short wire act longer" },
  { id: "trap", type: "load", label: "Trap", group: "On a conductor", about: "Cuts off the rest of the wire on one band" },
  { id: "resistor", type: "load", label: "Resistor", group: "On a conductor", about: "A termination" },
  { id: "transformer", type: "transformer", label: "Transformer or balun", group: "Feed system", about: "Changes impedance: 1:1, 4:1, 49:1" },
  { id: "feedline", type: "feedline", label: "Feedline", group: "Feed system", about: "Coax or ladder line, with its loss" },
  { id: "choke", type: "choke", label: "Choke", group: "Feed system", about: "Stops current on the outside of coax" },
  { id: "transmitter", type: "transmitter", label: "Transmitter", group: "Feed system", about: "Where the power goes in" },
];
export const partOf = (id: PartId) => PARTS.find((p) => p.id === id)!;

export interface AddOptions {
  /** Dropped on this rail, at this place. */
  target?: { on: string; at: string };
  units?: UnitSystem;
}

const supports = (p: Project) => p.blocks.filter((b) => b.type === "mast" || b.type === "anchor");

/** Distances along a boom that are taken, and the middle of the biggest gap. */
function freeSpot(p: Project, boom: Block, length: number, along: Record<string, number>): number {
  const at = p.blocks.filter((b) => b.mount?.on === boom.id).map((b) => along[b.id] ?? 0).sort((a, b) => a - b);
  if (!at.length) return length * 0.45;
  const gaps: [number, number][] = at.slice(1).map((x, i) => [x - at[i], (x + at[i]) / 2]);
  gaps.push([(at[0] - 0) * 1.9, 0], [(length - at[at.length - 1]) * 1.9, length]); // the ends count for more: a gap there is wasted boom
  return gaps.reduce((best, g) => (g[0] > best[0] ? g : best))[1];
}

export function addPart(p: Project, part: PartId, o: AddOptions = {}): { project: Project; id: string } {
  const lam = LIGHT / designMHz(p);
  /** A share of a wavelength, rounded the way a person would write it down. */
  const L = (k: number) => { const v = lam * k, step = v > 2 ? 0.05 : v > 0.2 ? 0.005 : 0.001; return toInput(Math.round(v / step) * step, "length", o.units); };
  const c = compile(p, { ground: groundOf(p), designMHz: designMHz(p) });
  const target: Mount | undefined = o.target && { on: o.target.on, at: o.target.at };
  const targetBlock = p.blocks.find((b) => b.id === o.target?.on);
  const put = (b: NewBlock) => addBlock(p, b);
  const wired = (r: { project: Project; id: string }) => ({ project: autoConnect(r.project, r.id), id: r.id });
  const small = lam < 6; // VHF and up: thinner tubes, shorter everything

  switch (part) {
    case "mast": case "anchor": {
      const far = supports(p).reduce((m, b) => Math.max(m, c.places[b.id]?.[0] ?? 0), -Infinity);
      const x = Number.isFinite(far) ? far + lam / 2 : 0;
      return put({
        type: part, height: toInput(part === "mast" ? 10 : 6, "length", o.units),
        mount: { on: "ground", ...(x ? { offset: [toInput(x, "length", o.units), "0 m", "0 m"] } : {}) },
      });
    }
    case "boom": {
      const free = supports(p).find((b) => !p.blocks.some((x) => x.mount?.on === b.id));
      const mount = target && targetBlock?.type !== "boom" ? target : free && { on: free.id, at: "top" };
      return put({ type: "boom", length: L(0.25), heading: "0 deg", ...(mount ? { mount } : {}) });
    }
    case "driven": case "parasitic": {
      const boom = targetBlock ? (targetBlock.type === "boom" ? targetBlock : undefined) : p.blocks.find((b) => b.type === "boom" && c.rails[b.id]);
      const mast = supports(p).find((b) => !p.blocks.some((x) => x.mount?.on === b.id));
      let mount = target, spot = 0;
      if (!mount && boom) {
        spot = freeSpot(p, boom, c.values[`${boom.id}.length`], c.along);
        const length = c.values[`${boom.id}.length`], step = length > 1 ? 0.05 : 0.005;
        mount = { on: boom.id, at: spot >= length ? "end" : spot <= 0 ? "start" : toInput(Math.round(spot / step) * step, "length", o.units) };
      } else if (!mount && mast) mount = { on: mast.id, at: "top" };
      else if (mount && boom) spot = c.rails[boom.id] ? parseAt(mount.at, c.values[`${boom.id}.length`]) : 0;
      const driven = p.blocks.find((b) => b.type === "element" && b.fed === true && b.mount?.on === mount?.on);
      const lead = driven && c.values[`${driven.id}.length`];
      const length = part === "driven" || !driven || !lead ? L(0.475) : toInput(lead * (spot < (c.along[driven.id] ?? 0) ? 1.05 : 0.94), "length", o.units);
      return wired(put({
        type: "element", length, fed: part === "driven", orientation: "across", diameter: boom ? (small ? "6 mm" : "25 mm") : "#14",
        material: boom ? "aluminum" : "copper", ...(part === "driven" ? { id: p.blocks.some((b) => b.id === "driven") ? undefined : "driven" } : {}), ...(mount ? { mount } : {}),
      }));
    }
    case "vertical": return wired(put({
      type: "element", length: L(0.24), fed: true, feed: "base", orientation: "upright", diameter: small ? "3 mm" : "25 mm", material: "aluminum",
      mount: target && targetBlock?.type !== "wire" ? target : { on: "ground" },
    }));
    case "wire": {
      const [a, b] = supports(p).filter((s) => c.rails[s.id]);
      const from = target ?? (a && { on: a.id, at: "top" });
      const other = [a, b].find((s) => s && s.id !== from?.on);
      return wired(put({
        type: "wire", ...(from ? { from } : {}), ...(other ? { to: { on: other.id, at: "top" }, setBy: "supports" } : { setBy: "length+slope", slope: "30 deg" }),
        length: L(0.475), diameter: "#14",
      }));
    }
    case "radials": {
      const base = targetBlock?.type === "element" ? targetBlock : p.blocks.find((b) => b.type === "element" && isUpright(b) && !p.blocks.some((r) => r.type === "radials" && r.mount?.on === b.id));
      const high = base ? (c.places[base.id]?.[2] ?? 0) > 0.05 : false;
      return wired(put({
        type: "radials", count: high ? "4" : "16", length: L(0.24), placement: high ? "raised" : "buried", diameter: "#14",
        mount: base ? { on: base.id, at: "base" } : { on: "ground" },
      }));
    }
    case "counterpoise": {
      const w = targetBlock?.type === "wire" ? targetBlock : p.blocks.find((b) => b.type === "wire" && c.rails[b.id]);
      const mount = target ?? (w && { on: w.id, at: "start" });
      return wired(put({ type: "counterpoise", length: L(0.05), heading: "180 deg", droop: "30 deg", diameter: "#14", ...(mount ? { mount } : {}) }));
    }
    case "coil": case "trap": case "resistor": {
      const host = targetBlock ?? p.blocks.find((b) => (b.type === "wire" || b.type === "element") && c.rails[b.id]);
      const mount = target ?? (host && { on: host.id, at: "25%" });
      const f = designMHz(p), l = 5e-6;
      return put({
        type: "load", kind: part, ...(mount ? { mount } : {}),
        ...(part === "trap" ? { inductance: "5 uH", capacitance: toInput(1 / ((2 * Math.PI * f * 1e6) ** 2 * l), "capacitance") } : {}),
      });
    }
    case "transformer": {
      const endFed = !p.blocks.some((b) => terminalsOf(b, p).some((t) => t.spec.id === "a"));
      return wired(put({ type: "transformer", ratio: endFed && p.blocks.some((b) => b.type === "wire") ? "49:1" : "1:1" }));
    }
    case "feedline": return wired(put({ type: "feedline", cable: "RG-213", length: toInput(20, "length", o.units), outside: "ignore" }));
    case "choke": {
      const line = targetBlock?.type === "feedline" ? targetBlock : p.blocks.find((b) => b.type === "feedline");
      return put({ type: "choke", impedance: "5 kohm", ...(line ? { mount: { on: line.id, at: target?.at ?? toInput(0.3, "length", o.units) } } : {}) });
    }
    case "transmitter": return wired(put({ type: "transmitter", power: "100 W", impedance: "50 ohm" }));
  }
}

/**
 * A half-wave dipole over the same ground, to compare with. It is fed without any loss and faces the given way. It doesn't take over the
 * project's segment settings, because a reference shouldn't get worse when the antenna is tried with fewer segments.
 */
export function referenceDipole(p: Project, band: string, height: number, bearing: number): Project {
  const length = (0.475 * LIGHT) / middleOf(bandOf(band));
  return {
    format: 1, name: "Dipole", site: p.site, bands: [band],
    blocks: [
      { id: "mast", type: "mast", height: `${height.toFixed(3)} m`, mount: { on: "ground" } },
      { id: "dipole", type: "element", fed: true, orientation: "across", length: `${length.toFixed(4)} m`, diameter: "#14", mount: { on: "mast", at: "top", turn: `${bearing} deg` } },
      { id: "radio", type: "transmitter", power: propText(p.blocks.find((b) => b.type === "transmitter") ?? { id: "x", type: "transmitter" }, "power") },
    ],
    wires: [["radio.out.hot", "dipole.a"], ["radio.out.return", "dipole.b"]],
  };
}

/** A copy that lands beside the original, not on top of it. It isn't connected to anything. */
export function duplicatePart(p: Project, id: string, units?: UnitSystem): { project: Project; id: string } {
  const { id: _, name, ...rest } = structuredClone(p.blocks.find((x) => x.id === id)!);
  const c = compile(p, { ground: groundOf(p), designMHz: designMHz(p) }), lam = LIGHT / designMHz(p);
  const copy: NewBlock = { ...rest, ...(name ? { name: `${name.slice(0, 75)} copy` } : {}) };
  const show = (m: number, step = 0.05) => toInput(Math.round(m / step) * step, "length", units);
  const turned = toInput(((c.values[`${id}.heading`] ?? 0) + Math.PI / 2) % (2 * Math.PI), "angle");
  const on = p.blocks.find((x) => x.id === rest.mount?.on), length = on ? c.values[`${on.id}.${on.type === "mast" || on.type === "anchor" ? "height" : "length"}`] ?? 1 : 0;
  const taken = p.blocks.filter((x) => x.mount?.on === on?.id && x.type === rest.type).map((x) => c.along[x.id] ?? 0);

  if (rest.type === "wire") {
    const { to: _to, setBy: _setBy, ...free } = copy;
    return addBlock(p, { // the same wire, running off to the side
      ...free, setBy: "length+height", heading: turned, length: toInput(c.values[`${id}.length`] ?? lam / 2, "length", units),
      endHeight: toInput(c.values[`${id}.endHeight`] ?? 2, "length", units),
    });
  }
  if (rest.type === "counterpoise") return addBlock(p, { ...copy, heading: turned });
  if (rest.type === "radials") { const { mount: _mount, ...loose } = copy; return addBlock(p, loose); }
  if (!rest.mount) return addBlock(p, copy);
  if (rest.mount.on === "ground") {
    const [x, y] = c.places[id] ?? [0, 0], step = lam / (rest.type === "element" ? 4 : 2), up = rest.mount.offset?.[2] ?? "0 m";
    let north = x + step;
    while (p.blocks.some((b) => b.mount?.on === "ground" && c.places[b.id] && Math.hypot(c.places[b.id][0] - north, c.places[b.id][1] - y) < 0.1)) north += step;
    return addBlock(p, { ...copy, mount: { ...rest.mount, offset: [show(north), toInput(y, "length", units), up] } });
  }
  if (!on) return addBlock(p, copy);
  if (rest.type === "element" && rest.fed === true && !isUpright(rest as Block) && on.type !== "boom") { // a fan: same height, another direction
    const there = p.blocks.filter((x) => x.type === "element" && x.mount?.on === on.id && Math.abs((c.along[x.id] ?? 0) - (c.along[id] ?? 0)) < 0.01).length;
    let turn = 0;
    try { turn = evaluate(String(rest.mount.turn ?? "0"), "angle"); } catch { /* a formula: start from zero */ }
    return addBlock(p, { ...copy, mount: { ...rest.mount, turn: toInput(turn + (there * Math.PI) / 6, "angle") } });
  }
  let at: number;
  if (on.type === "boom") at = freeSpot(p, on, length, c.along);
  else if (rest.type === "load") { // coils and traps come in pairs, one on each side
    const mirror = length - (c.along[id] ?? 0);
    at = taken.some((d) => Math.abs(d - mirror) < 0.03) ? largestGap(taken, length) : mirror;
  } else at = largestGap(taken, length);
  return addBlock(p, { ...copy, mount: { ...rest.mount, at: show(at, length > 1 ? 0.05 : 0.005) } });
}

const largestGap = (taken: number[], length: number) => {
  const marks = [0, ...taken, length].sort((a, b) => a - b);
  let best = 0;
  for (let i = 1; i < marks.length; i++) if (marks[i] - marks[i - 1] > marks[best + 1] - marks[best] + 1e-9) best = i - 1;
  return (marks[best] + marks[best + 1]) / 2;
};

/** A place on something, in metres. Formulas are left to the compiler: this only decides a default size. */
const parseAt = (at: string | undefined, length: number) => {
  if (at === "start") return 0;
  if (at === "end") return length;
  if (at?.trim().endsWith("%")) return (parseFloat(at) / 100) * length;
  try { return evaluate(at ?? "", "length", { lookup: () => { throw new FormulaError(""); }, wavelength: 0 }); } catch { return length / 2; }
};

/** Join a new part to terminals that are open and clearly meant for it. Anything ambiguous is left for the user. */
export function autoConnect(p: Project, id: string): Project {
  const b = p.blocks.find((x) => x.id === id)!;
  const open = (type: BlockType, terminal: string) => p.blocks.find((x) =>
    x.type === type && x.id !== id && terminalsOf(x, p).some((t) => t.spec.id === terminal) && !isWired(p, `${x.id}.${terminal}`));
  const centerFed = p.blocks.find((x) => x.id !== id && (x.type === "element" || x.type === "wire") && terminalsOf(x, p).some((t) => t.spec.id === "a") && !isWired(p, `${x.id}.a`) && !isWired(p, `${x.id}.b`));
  const ends = (x: Block) => isWired(p, `${x.id}.start`) || isWired(p, `${x.id}.end`) || isWired(p, `${x.id}.a`);
  const endFed = open("element", "base") ?? p.blocks.find((x) => x.type === "wire" && x.fed !== true && x.from && !ends(x));
  const endTerminal = endFed && `${endFed.id}.${endFed.type === "element" ? "base" : "start"}`;
  const returnWire = open("radials", "hub") ?? open("counterpoise", "start");
  const returnTerminal = returnWire && `${returnWire.id}.${returnWire.type === "radials" ? "hub" : "start"}`;
  /** Hot and return sides of a feed block, joined to whatever is waiting to be fed. */
  const feed = (q: Project, hot: string, ret: string) => {
    if (centerFed) return addLine(addLine(q, hot, `${centerFed.id}.a`), ret, `${centerFed.id}.b`);
    let out = endTerminal ? addLine(q, hot, endTerminal) : q;
    if (endTerminal && returnTerminal) out = addLine(out, ret, returnTerminal);
    return out;
  };

  switch (b.type) {
    case "feedline": {
      const xf = open("transformer", "line"), tx = open("transmitter", "out");
      let q = xf ? addLine(p, `${id}.near`, `${xf.id}.line`) : feed(p, `${id}.near.hot`, `${id}.near.return`);
      if (tx) q = addLine(q, `${id}.far`, `${tx.id}.out`);
      return q;
    }
    case "transmitter": {
      const line = open("feedline", "far");
      return line ? addLine(p, `${line.id}.far`, `${id}.out`) : p;
    }
    case "transformer": {
      const loose = open("feedline", "near");
      if (loose || !p.blocks.some((x) => x.type === "feedline")) {
        const q = feed(p, `${id}.a`, `${id}.b`);
        return loose ? addLine(q, `${id}.line`, `${loose.id}.near`) : q;
      }
      // Splice it in between a feedline and the antenna it already feeds.
      const line = p.blocks.find((x) => x.type === "feedline" && p.wires.some((w) => w.some((t) => t.startsWith(`${x.id}.near.`))))
        ?? p.blocks.find((x) => x.type === "feedline" && !p.wires.some((w) => w.some((t) => t === `${x.id}.near`)));
      if (!line) return p;
      let q = p;
      for (const [x, y] of p.wires) {
        const [mine, other] = x.startsWith(`${line.id}.near.`) ? [x, y] : [y, x];
        if (!mine.startsWith(`${line.id}.near.`)) continue;
        q = addLine(removeLine(q, x, y), `${id}.${mine.endsWith(".hot") ? "a" : "b"}`, other);
      }
      return addLine(q, `${id}.line`, `${line.id}.near`);
    }
    case "radials": case "counterpoise": {
      const mine = `${id}.${b.type === "radials" ? "hub" : "start"}`;
      const xf = p.blocks.find((x) => x.type === "transformer" && isWired(p, `${x.id}.a`) && !isWired(p, `${x.id}.b`));
      if (xf) return addLine(p, mine, `${xf.id}.b`);
      const line = p.blocks.find((x) => x.type === "feedline" && isWired(p, `${x.id}.near.hot`) && !isWired(p, `${x.id}.near.return`) && !p.wires.some((w) => w.includes(`${x.id}.near`)));
      return line ? addLine(p, mine, `${line.id}.near.return`) : p;
    }
    case "element": case "wire": {
      const meets = joinEnds(p, id);
      if (meets !== p) return meets;
      const has = (t: string) => terminalsOf(b, p).some((x) => x.spec.id === t);
      const xf = p.blocks.find((x) => x.type === "transformer" && !isWired(p, `${x.id}.a`)), line = open("feedline", "near");
      const to = xf ? [`${xf.id}.a`, `${xf.id}.b`] : line ? [`${line.id}.near.hot`, `${line.id}.near.return`] : null;
      if (!to) return p;
      if (has("a")) return addLine(addLine(p, to[0], `${id}.a`), to[1], `${id}.b`);
      if (has("base")) return addLine(p, to[0], `${id}.base`);
      return b.type === "wire" && b.from ? addLine(p, to[0], `${id}.start`) : p;
    }
    default: return p;
  }
}

/** A wire tied to the end of another conductor continues it, so the two are connected. Sharing a support isn't enough. */
function joinEnds(p: Project, id: string): Project {
  const b = p.blocks.find((x) => x.id === id);
  if (b?.type !== "wire") return p;
  let next = p;
  for (const [mount, mine] of [[b.from, `${id}.start`], [b.to, `${id}.end`]] as const) {
    const host = p.blocks.find((x) => x.id === mount?.on);
    if (!host || (host.type !== "element" && host.type !== "wire") || isWired(p, mine)) continue;
    const c = compile(next, { ground: groundOf(p), designMHz: designMHz(p) });
    const fix = c.issues.find((i) => i.code === "not-joined" && i.terminal === mine)?.fixes[0];
    const joined = fix?.apply(next), line = joined?.wires[joined.wires.length - 1];
    if (joined && line?.some((t) => t.startsWith(`${host.id}.`))) next = joined;
  }
  return next;
}

/** Mount a part on a rail at a place, or tie a wire's near end there. */
export function mountOn(p: Project, id: string, on: string, at: string): Project {
  const b = p.blocks.find((x) => x.id === id);
  if (!b || on === id) return p;
  if (b.type === "wire") return joinEnds(updateBlock(p, id, b.from && !b.to && b.from.on !== on ? { to: { on, at }, setBy: "supports" } : { from: { on, at } }), id);
  return updateBlock(p, id, { mount: { ...b.mount, on, at } });
}
