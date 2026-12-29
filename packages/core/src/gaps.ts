// Connections that are missing. Each one is said once, with the two parts that it would join, and comes with a button that makes it. Where it isn't
// clear what was meant, every open connector speaks for itself, and offers what it could go to.

import { connect, updateBlock } from "./edits.ts";
import { feedFix, type Fix, plugFix, radioFix, setPropsFix } from "./fixes.ts";
import type { Block, Project } from "./project.ts";
import { endIds, isBonded, isDriven, isLoop, plugOf, SPECS, type Terminal, terminalsOf } from "./specs.ts";
import type { UnitSystem } from "./units.ts";
import { leadsTo, linesTo, mateOf, sharesReturn, TWO_SIDED } from "./wiring.ts";

/** What has to be known about the model. */
export interface Wiring {
  p: Project;
  units?: UnitSystem;
  /** Parts that are left out. */
  left: ReadonlySet<string>;
  name(id: string): string;
  hasLine(ref: string): boolean;
  /** Whether a conductor ends electrically at this terminal. */
  reaches(ref: string): boolean;
  /** Whether conductors end in the same place at these two. */
  together(a: string, b: string): boolean;
  /** The two terminals of a part that face the antenna. */
  antennaSide(b: Block): [string, string];
  heightOf(id: string): number | undefined;
  /** For the return current: a terminal that is there already, or parts to add. */
  returnFor(hot: string, open: string, b: Block): { to?: string; fixes: Fix[] };
  /** What radials or a counterpoise could be connected to. */
  returnOf(open: string, b: Block): Fix[];
}
export interface Gap { code: "no-radio" | "open-terminal"; level: "error" | "warn"; message: string; block?: string; terminal?: string; fixes: Fix[] }

/** A connector, a feedpoint, or an end that needs a line. */
interface Open {
  b: Block;
  /** What a line goes to: `coax.antenna`, `dipole.feedpoint`, or `vertical.base`. */
  ref: string;
  all: string[];
  open: string[];
  /** Whether it waits for something from the direction of the radio. Otherwise, it waits for something from the antenna. */
  up: boolean;
  /** It can be offered, but says nothing itself: a cable without any connection, or a conductor that isn't fed. */
  quiet?: "loose" | "idle";
  /** What has to change first, for a conductor that isn't fed yet. */
  first?: (p: Project) => Project;
}

const isReturn = (b: Block) => b.type === "radials" || b.type === "counterpoise", isTwoSided = (b: Block) => TWO_SIDED.includes(b.type);
/** Where a part has its place between the antenna and the radio. */
const stage = (b: Block) => (b.type === "radio" ? 4 : b.type === "tuner" && b.place !== "remote" ? 3 : b.type === "feedline" ? 2 : isTwoSided(b) ? 1 : 0);
const capital = (t: string) => t[0].toUpperCase() + t.slice(1);

/** `covered` are the terminals that one of the gaps speaks for. */
export function gaps(w: Wiring): { found: Gap[]; covered: Set<string> } {
  const { p, name } = w, found: Gap[] = [], covered = new Set<string>(), radios = p.blocks.filter((b) => b.type === "radio");
  const block = (ref: string) => p.blocks.find((b) => b.id === ref.split(".")[0])!, terminal = (ref: string): Terminal | undefined => terminalsOf(block(ref), p).find((t) => t.ref === ref);
  const free = (ref: string) => !w.hasLine(ref) && !isBonded(block(ref), p, ref.slice(ref.indexOf(".") + 1));
  const say = (c: Open, message: string, fixes: Fix[], also: (string | undefined)[] = [], level: Gap["level"] = "error") => {
    found.push({ code: "open-terminal", level, message, block: c.b.id, terminal: c.open[0], fixes: fixes.filter((f) => f.apply(p) !== p) }); // a line that would be a short circuit isn't drawn
    for (const t of [...c.open, ...also]) if (t) covered.add(t);
  };
  /** “the pin”, “arm 1”, or “the return terminal”. */
  const side = (ref: string) => { const t = terminal(ref)!.spec.short; return /\d$/.test(t) ? t : t === "hot" || t === "return" ? `the ${t} terminal` : `the ${t}`; };
  const of = (ref: string) => `${capital(side(ref))} of ${name(block(ref).id)}`;

  /** Whether a part leads to the antenna rather than to the radio on the side away from this connector. Without either, its name decides. */
  const leadsUp = (b: Block, plug: string): boolean => {
    const far = leadsTo(p, b, plug === "radio" ? "antenna" : "radio");
    return !far.some((x) => x.type === "radio") && (plug === "radio" || far.some((x) => x.type === "gamma" || ["conductor", "aperture"].includes(SPECS[x.type].family)));
  };

  const all = p.blocks.filter((b) => !w.left.has(b.id) && !(b.type === "radio" && radios.length > 1)).flatMap((b): Open[] => {
    const terms = terminalsOf(b, p).filter((t) => t.spec.required), loose = isTwoSided(b) && !terms.some((t) => w.hasLine(t.ref)), [live, back] = isTwoSided(b) ? w.antennaSide(b) : [];
    if (b.type === "stub" && !terms.some((t) => w.hasLine(t.ref))) return []; // left out, which has been said
    return [...new Set(terms.map((t) => t.spec.plug?.id ?? t.spec.id))].flatMap((id) => {
      const mine = terms.filter((t) => (t.spec.plug?.id ?? t.spec.id) === id).map((t) => t.ref);
      // The shield of a coax can be connected at its other end, and so can the common side of a tuner or a network.
      const open = mine.filter((t) => free(t) && !(t === back && (b.type !== "transformer" || sharesReturn(b)) && w.hasLine(live!) && w.reaches(t)));
      return open.length ? [{ b, ref: `${b.id}.${id}`, all: mine, open, up: b.type !== "radio" && (!isTwoSided(b) || (loose ? id === "radio" : leadsUp(b, id))), ...(loose ? { quiet: "loose" as const } : {}) }] : [];
    });
  });

  /** Ends without a line in the same place as what is connected here. Those that are meant to be fed come first. */
  const endsAt = (held: string) => p.blocks.filter((b) => (b.type === "element" || b.type === "wire") && !w.left.has(b.id)).flatMap((b) => terminalsOf(b, p)).filter((t) => !t.spec.plug && free(t.ref) && w.together(held, t.ref))
    .sort((x, y) => Number(y.spec.required) - Number(x.spec.required)).map((t) => t.ref);
  const line = (a: string, b: string): Fix[] => (connect(p, a, b) === p ? [] : [{ label: "Connect it", apply: (q) => connect(q, a, b) }]);

  // One side of a connector, while its other side is connected. Cables speak first, and then what they go to.
  const rank = (c: Open) => (!isTwoSided(c.b) ? 2 : c.ref.endsWith(".antenna") ? 0 : 1);
  for (const c of all.filter((x) => x.all.length === 2 && x.open.length === 1).sort((x, y) => rank(x) - rank(y))) {
    const [open] = c.open, held = c.all.find((t) => t !== open)!, [live, back] = isTwoSided(c.b) ? w.antennaSide(c.b) : [];
    if (covered.has(open)) continue;
    const mates = linesTo(p, held).flatMap((t) => { const m = mateOf(t)?.other; return m && terminal(m) ? [m] : []; }).sort((x, y) => Number(block(x).type === "stub") - Number(block(y).type === "stub"));
    const to = mates.find((t) => !w.hasLine(t)) ?? mates[0];
    if (to) { say(c, `${of(open)} isn't connected to ${name(block(to).id)}, only ${side(held)}.`, line(open, to), w.hasLine(to) ? [] : [to]); continue; }
    if (open === back) { const { to: idle, fixes } = w.returnFor(live!, open, c.b); say(c, `${of(open)} is open${c.b.type === "feedline" ? " at the antenna" : ""}. The return current has no path.`, fixes, [idle]); continue; }
    const end = open === live ? endsAt(held)[0] : undefined, label = terminal(open)!.spec.plug!.label.toLowerCase();
    const where = label.endsWith(" end") ? ` at the ${label}` : label.endsWith(" side") ? ` on the ${label}` : "";
    say(c, `${of(open)} isn't connected${end ? ` to ${name(block(end).id)}` : where}.`, end ? line(open, end) : [], [end]);
  }

  // Whole connectors, feedpoints, and ends. What waits on one side of a gap goes with what waits on the other side.
  const whole = all.filter((c) => c.open.length === c.all.length && !isReturn(c.b) && c.b.type !== "stub" && !c.open.some((t) => covered.has(t)));
  for (const b of p.blocks) { // conductors that nothing is connected to
    if (w.left.has(b.id) || isDriven(b, p) || !["element", "wire"].includes(b.type) || terminalsOf(b, p).some((t) => !free(t.ref)) || [b.from, b.to].some((m) => m?.bonded)) continue;
    if (b.type === "element" && p.blocks.filter((x) => x.type === "element").length > 1) continue; // which of several is to be fed isn't clear
    const fed = b.type === "wire" ? p : updateBlock(p, b.id, { fed: true }), ref = plugOf(fed.blocks.find((x) => x.id === b.id)!, fed, "feedpoint") ? `${b.id}.feedpoint` : `${b.id}.${endIds(b)[0]}`;
    whole.push({ b, ref, all: [ref], open: [ref], up: true, quiet: "idle", ...(b.type === "wire" ? {} : { first: (q) => updateBlock(q, b.id, { fed: true }) }) });
  }
  /** Where the return current of a single end goes: radials or a counterpoise that wait there, or the other end of a loop. */
  const backAt = (c: Open) => (plugOf(c.b, p, "feedpoint") || c.b.type === "gamma" || isTwoSided(c.b) ? undefined : all.find((x) => isReturn(x.b) && !covered.has(x.ref) && w.together(c.ref, x.ref))?.ref ?? (isLoop(c.b) ? `${c.b.id}.far` : undefined));
  const feed = (c: Open) => feedFix(`Feed ${name(c.b.id)} through coax`, c.ref, { back: backAt(c), height: w.heightOf(c.b.id), units: w.units, first: c.first });
  const join = (from: Open, to: Open, label: string) => (from.b.type === "radio" && stage(to.b) < 2 ? feed(to) : plugFix(label, from.ref, to.ref, { back: backAt(to), first: to.first }));

  const waiting = whole.filter((c) => !c.quiet), [up, down] = [waiting.filter((c) => c.up), waiting.filter((c) => !c.up)];
  if (!radios.length) {
    const first = (["feed", "conductor"] as const).flatMap((f) => [...up, ...whole.filter((c) => c.up && c.quiet)].filter((c) => (f === "feed") === isTwoSided(c.b)))[0];
    found.push({ code: "no-radio", level: "error", message: "There is no radio yet, so there is nothing to feed the antenna.", fixes: !first ? [] : stage(first.b) < 2 ? [feed(first)] : [radioFix(`Connect a radio to ${name(first.b.id)}`, first.ref)] });
    for (const c of up) if (c === first || isTwoSided(c.b)) covered.add(c.ref);
  } else if (up.length === 1 && down.length === 1 && !whole.some((c) => c.quiet === "loose")) {
    say(down[0], `${name(down[0].b.id)} isn't connected to ${name(up[0].b.id)}.`, [join(down[0], up[0], "Connect them")], [...up[0].open, backAt(up[0])]);
    covered.add(up[0].ref); covered.add(down[0].ref);
  }
  /** How well two of them go together: the nearer in the usual order, the better, and last what would be the wrong way around or isn't meant to be fed. */
  const apart = (x: Open, y: Open) => { const d = stage((x.up ? y : x).b) - stage((x.up ? x : y).b); return (d < 0 ? 10 - d : d) + (x.quiet === "idle" || y.quiet === "idle" ? 20 : 0); };
  /** For a feedpoint while the radio feeds something else: what feeds another one in the same place, or doing without. */
  const without = (c: Open): Fix[] => {
    if (c.b.type !== "element" && c.b.type !== "wire") return [];
    const near = p.blocks.find((x) => isTwoSided(x) && w.hasLine(w.antennaSide(x)[0]) && w.together(c.open[0], w.antennaSide(x)[0]));
    return [near ? plugFix(`Connect to ${name(near.id)}`, w.antennaSide(near)[0].replace(/\.pin$/, ""), c.ref) : setPropsFix(c.b.type === "wire" ? "Remove its feedpoint" : "Make it parasitic", c.b.id, { fed: false })];
  };
  for (const c of waiting) {
    if (covered.has(c.ref) || c.open.every((t) => covered.has(t))) continue;
    const spec = terminal(c.open[0])!.spec, label = (spec.plug?.label ?? spec.label).toLowerCase(), others = whole.filter((x) => x.b !== c.b && x.up !== c.up).sort((x, y) => apart(c, x) - apart(c, y)), fits = others.filter((x) => apart(c, x) === apart(c, others[0])).slice(0, 2);
    const fixes = fits.length ? fits.map((x) => (c.up ? join(x, c, `Connect to ${name(x.b.id)}`) : join(c, x, `Connect to ${name(x.b.id)}`))) : c.up ? without(c) : [];
    if (c.b.type === "horn" && !fits.length) { say(c, `${name(c.b.id)} isn't connected, so it does nothing.`, [], [], "warn"); continue; } // a second one, for another band
    say(c, c.b.type === "radio" ? "Nothing is connected to the radio." : `${name(c.b.id)}: nothing is connected to ${/\d$/.test(label) ? "" : "the "}${label}.`, fixes, fits[0]?.quiet === "idle" ? [fits[0].ref, backAt(fits[0])] : []);
  }
  for (const c of all) if (isReturn(c.b) && !covered.has(c.ref)) say(c, `${name(c.b.id)} ${c.b.type === "radials" ? "are" : "is"}n't connected to anything.`, w.returnOf(c.ref, c.b), [], "warn");
  return { found, covered };
}
