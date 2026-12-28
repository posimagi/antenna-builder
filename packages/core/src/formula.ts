// Field values: numbers with units (`33' 6"`, `#14`, `1/2 in`) and formulas (`0.95 * Driven.length`).

import { awg, bareUnit, DIMS, type Dim, FEET as FEET_LONG, findUnit, INCH, type Kind, longUnit, sameDim, swg, type UnitSystem, wireOf } from "./units.ts";

export interface Quantity { value: number; dim: Dim }

export type Node =
  | { t: "num"; value: number; dim: Dim }
  | { t: "wave" }
  | { t: "ref"; block: string; prop: string }
  | { t: "neg"; x: Node }
  | { t: "bin"; op: "+" | "-" | "*" | "/"; a: Node; b: Node }
  | { t: "fn"; name: string; args: Node[] };

export interface FormulaContext {
  /** Free-space wavelength in metres, for `0.48 * wavelength`. */
  wavelength?: number;
  lookup?: (block: string, prop: string) => Quantity;
  /** What a value of this field looks like, for messages. */
  example?: string;
}

export class FormulaError extends Error {}
class UndefinedError extends FormulaError {
  word: string;
  constructor(word: string) { super(`“${word}” isn't defined. Enter a value, such as 10.2 m, or a formula, such as 0.95 * Driven.length.`); this.word = word; }
}

/** The same things in other letters: quotes and dashes from a word processor, fractions such as ½, two ' for inches, and a quarter wave or a 1/4-wave. */
const plain = (text: string) => text.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]|''/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/\u00f7/g, "/")
  .replace(/[\u00bc-\u00be\u2150-\u215e]/g, (c) => ` ${c.normalize("NFKD")}`).replace(/\u2044/g, "/")
  .replace(/\b(half|quarter)(?:\s+an?\s+|[\s-]+)(?=wave)/gi, (_, w: string) => (/^h/i.test(w) ? "1/2 " : "1/4 ")).replace(/(\d)-(?=wave)/gi, "$1 ").trim();
const NUM = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?/;
/** 1,234.5 and 1.234,5 can only be meant one way: the last mark is the decimal point. */
const BOTH = /^[1-9]\d{0,2}(?:(?:,\d{3})+\.|(?:\.\d{3})+,)\d+(?![\d.,])/;
const single = (s: string) => { const at = Math.max(s.lastIndexOf(","), s.lastIndexOf(".")); return `${s.slice(0, at).replace(/[.,]/g, "")}.${s.slice(at + 1)}`; };
/** 1,000 ft, 1,500 W, and 14,250 kHz are thousands. In meters, a comma stands for the decimal point. */
const THOUSANDS = /^[1-9]\d{0,2}(?:,\d{3})+(?=\s*(?:'|′|(?:ft|foot|feet|W|watts?|ohms?|kHz)\b|[\u03a9\u2126]))/i;
const WORD = /^[A-Za-z_\u00b5\u03bc\u03a9\u2126\u03bb][\w\u00b5\u03bc\u03a9\u2126]*/;
/** 1/2 in, 1 1/2 in, and 1-1/2 in, which can't be a subtraction. */
const FRACTION_UNIT = /^(?:(\d+)(?:\s+|-))?(\d+)\s*\/\s*(\d+)\s*("|″|'|′|\u03bb|in\b|inch\b|inches\b|ft\b|mm\b|cm\b|m\b|waves?\b|wavelengths?\b|wl\b|lambda\b)(?:\.(?!\w))?/i;
const FEET = /^\s*(?:'|′|(?:ft|foot|feet)(?![a-z_])\.?)/i;
const INCHES = /^\s*(?:"|″|(?:in|inch|inches)\b\.?)/i;
const SQUARE = /^(?:mm(?:\s*²|\s*\^\s*2|2)|sq\.?\s*mm|square\s+mm)(?![\w.])/i;
const FUNCTIONS: Record<string, (...x: number[]) => number> = {
  sqrt: Math.sqrt, abs: Math.abs, min: Math.min, max: Math.max, sin: Math.sin, cos: Math.cos, tan: Math.tan,
};
const isWave = (w: string) => /^(waves?|wavelengths?|wl|lambda|\u03bb)$/i.test(w);
const isPlain = (n: Node): boolean => (n.t === "num" ? !Object.keys(n.dim).length : n.t === "neg" ? isPlain(n.x) : n.t === "bin" ? isPlain(n.a) && isPlain(n.b) : n.t === "fn" && n.args.every(isPlain));

const british = (gauge: number): Node => {
  const value = swg(gauge);
  if (value === undefined) throw new FormulaError("SWG sizes go from 1 to 30.");
  return { t: "num", value, dim: DIMS.length };
};

class Parser {
  private s: string;
  private inside = 0; // function calls, where a comma separates values
  constructor(text: string) { this.s = plain(text); }

  parse(): Node {
    if (!this.s) throw new FormulaError("Enter a value.");
    const n = this.sum();
    this.skip();
    if (this.s) throw new FormulaError(`Can't read “${this.s}”.`);
    return n;
  }
  private skip() { this.s = this.s.replace(/^\s+/, ""); }
  private take(ch: string) {
    this.skip();
    if (!this.s.startsWith(ch)) return false;
    this.s = this.s.slice(ch.length);
    return true;
  }
  private match(re: RegExp) {
    this.skip();
    const m = re.exec(this.s);
    if (m) this.s = this.s.slice(m[0].length);
    return m;
  }
  private sum(): Node {
    let a = this.product();
    for (;;) {
      if (this.take("+")) a = { t: "bin", op: "+", a, b: this.product() };
      else if (this.take("-") || this.take("−")) a = { t: "bin", op: "-", a, b: this.product() };
      else return a;
    }
  }
  private product(): Node {
    let a = this.unary();
    for (;;) {
      if (this.take("*") || this.take("×")) a = { t: "bin", op: "*", a, b: this.unary() };
      else if (this.take("/")) {
        this.skip();
        const typed = /^[\d.]/.test(this.s), b = this.unary(true);
        // 468 / 14.2 ft means that many feet. A number divided by a length would be of no use.
        a = typed && isPlain(a) && b.t === "bin" && b.op === "*" && isPlain(b.a) && !isPlain(b.b) ? { t: "bin", op: "*", a: { t: "bin", op: "/", a, b: b.a }, b: b.b } : { t: "bin", op: "/", a, b };
      } else return a;
    }
  }
  private unary(divisor = false): Node {
    if (this.take("-") || this.take("−")) return { t: "neg", x: this.unary() };
    if (this.take("+")) return this.unary();
    return this.primary(divisor);
  }
  private primary(divisor: boolean): Node {
    if (this.take("(")) {
      const n = this.sum();
      if (!this.take(")")) throw new FormulaError("A bracket isn't closed.");
      return this.withUnit(n);
    }
    const gauge = this.match(/^(?:#|AWG\s*#?)\s*(\d+)(?![\w.])/i);
    if (gauge) return this.match(/^SWG\b/i) ? british(+gauge[1]) : { t: "num", value: awg(+gauge[1]), dim: DIMS.length };
    const other = this.match(/^SWG\s*#?\s*(\d+)(?![\w.])/i);
    if (other) return british(+other[1]);
    const fraction = divisor ? null : this.match(FRACTION_UNIT); // the 14/2 in 468/14/2 ft isn't one
    if (fraction) {
      const amount = +(fraction[1] ?? 0) + +fraction[2] / +fraction[3];
      if (isWave(fraction[4])) return { t: "bin", op: "*", a: { t: "num", value: amount, dim: {} }, b: { t: "wave" } };
      const u = findUnit(fraction[4])!;
      return { t: "num", value: amount * u.value, dim: u.dim };
    }
    const mixed = divisor ? null : this.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)/); // 33 1/2
    if (mixed) return { t: "num", value: +mixed[1] + +mixed[2] / +mixed[3], dim: {} };
    const both = this.inside ? null : this.match(BOTH);
    if (both) return this.number(+single(both[0]));
    const thousands = this.inside ? null : this.match(THOUSANDS);
    if (thousands) return this.number(+thousands[0].replaceAll(",", ""));
    const comma = this.inside ? null : this.match(/^(\d+),(\d+)(?![\d.,])/); // 10,5 m
    if (comma) return this.number(+`${comma[1]}.${comma[2]}`);
    const num = this.match(NUM);
    if (num) return this.number(+num[0]);
    const word = this.match(/^(?:\u03bb|[A-Za-z_]\w*)/);
    if (word) return this.word(word[0]);
    throw new FormulaError(this.s ? `Can't read “${this.s}”.` : "Something is missing at the end.");
  }
  private number(value: number): Node {
    if (this.match(/^(?:AWG|ga|gauge)\b/i)) return { t: "num", value: awg(value), dim: DIMS.length };
    if (this.match(/^SWG\b/i)) return british(value);
    if (this.match(SQUARE)) return { t: "num", value: wireOf(value), dim: DIMS.length };
    if (this.match(FEET)) {
      // 33' 6", 33 ft 6 in, 33' 6 1/2", 33'-6-1/2" as in drawings (a minus has spaces around it), and 33'6
      const f = /^(?:\s*|-)(?:(\d+)(?:\s+|-))?(\d+)\s*\/\s*(\d+)/.exec(this.s);
      const n = f ?? /^(?:\s*|-)(\d+(?:\.\d*)?|\.\d+)/.exec(this.s), rest = n && this.s.slice(n[0].length);
      if (n && (INCHES.test(rest!) || /^\s*(?:\)|$)/.test(rest!))) {
        this.s = rest!.replace(INCHES, "");
        return { t: "num", value: value * FEET_LONG + (f ? +(f[1] ?? 0) + +f[2] / +f[3] : +n[1]) * INCH, dim: DIMS.length };
      }
      return { t: "bin", op: "*", a: { t: "num", value, dim: {} }, b: { t: "num", value: FEET_LONG, dim: DIMS.length } };
    }
    return this.withUnit({ t: "num", value, dim: {} });
  }
  private withUnit(n: Node): Node {
    const mark = this.match(/^["″'′°º]/);
    const u = mark ? findUnit(mark[0]) : undefined;
    if (u) return { t: "bin", op: "*", a: n, b: { t: "num", ...u } };
    this.skip();
    const w = WORD.exec(this.s);
    const after = w && this.s.slice(w[0].length);
    if (!w || /^(?:\.[A-Za-z_]|\()/.test(after!)) return n;
    const rest = after!.replace(/^\./, ""); // 10 in.
    if (isWave(w[0])) { this.s = rest; return { t: "bin", op: "*", a: n, b: { t: "wave" } }; }
    const found = findUnit(w[0]);
    if (!found) throw new FormulaError(`Unknown unit “${w[0]}”.`);
    this.s = rest;
    return { t: "bin", op: "*", a: n, b: { t: "num", ...found } };
  }
  private word(name: string): Node {
    if (this.s.startsWith(".")) {
      this.s = this.s.slice(1);
      const prop = this.match(/^[A-Za-z_]\w*/);
      if (!prop) throw new FormulaError(`Which value of ${name}? For example ${name}.length.`);
      return { t: "ref", block: name, prop: prop[0] };
    }
    if (isWave(name)) return { t: "wave" };
    if (name.toLowerCase() === "pi") return { t: "num", value: Math.PI, dim: {} };
    if (FUNCTIONS[name.toLowerCase()] && this.take("(")) {
      this.inside++;
      const args = [this.sum()];
      while (this.take(",")) args.push(this.sum());
      this.inside--;
      if (!this.take(")")) throw new FormulaError("A bracket isn't closed.");
      return { t: "fn", name: name.toLowerCase(), args };
    }
    throw new UndefinedError(name);
  }
}

const cache = new Map<string, Node | FormulaError>();

export function parseFormula(text: string): Node {
  let hit = cache.get(text);
  if (!hit) {
    try { hit = new Parser(text).parse(); } catch (e) {
      if (!(e instanceof FormulaError)) throw e;
      hit = e;
    }
    if (cache.size > 5000) cache.clear();
    cache.set(text, hit);
  }
  if (hit instanceof FormulaError) throw hit;
  return hit;
}

const combine = (a: Dim, b: Dim, sign: 1 | -1): Dim => {
  const out: Record<string, number> = { ...a };
  for (const [k, v] of Object.entries(b)) { out[k] = (out[k] ?? 0) + sign * v; if (!out[k]) delete out[k]; }
  return out;
};

export function evaluateNode(n: Node, ctx: FormulaContext): Quantity {
  switch (n.t) {
    case "num": return { value: n.value, dim: n.dim };
    case "wave":
      if (!ctx.wavelength) throw new FormulaError("Pick a band first, so that the wavelength is known.");
      return { value: ctx.wavelength, dim: DIMS.length };
    case "ref":
      if (!ctx.lookup) throw new FormulaError("Formulas can't refer to other parts here.");
      return ctx.lookup(n.block, n.prop);
    case "neg": { const x = evaluateNode(n.x, ctx); return { value: -x.value, dim: x.dim }; }
    case "fn": {
      const args = n.args.map((a) => evaluateNode(a, ctx));
      const keep = n.name === "min" || n.name === "max" || n.name === "abs";
      if (keep && args.some((a) => !sameDim(a.dim, args[0].dim))) throw new FormulaError("Those values have different units.");
      return { value: FUNCTIONS[n.name](...args.map((a) => a.value)), dim: keep ? args[0].dim : {} };
    }
    case "bin": {
      const a = evaluateNode(n.a, ctx), b = evaluateNode(n.b, ctx);
      if (n.op === "*") return { value: a.value * b.value, dim: combine(a.dim, b.dim, 1) };
      if (n.op === "/") return { value: a.value / b.value, dim: combine(a.dim, b.dim, -1) };
      if (!sameDim(a.dim, b.dim)) throw new FormulaError("Adding needs matching units. Add a unit to each part, such as 2 m + 10 cm.");
      return { value: n.op === "+" ? a.value + b.value : a.value - b.value, dim: a.dim };
    }
  }
}

/** What a value looks like, where it isn't a length. */
const EXAMPLES: Partial<Record<Kind, string>> = { angle: "45°", number: "16", resistance: "50 Ω", power: "100 W", loss: "0.2 dB", inductance: "2.2 µH", capacitance: "100 pF", frequency: "14.2 MHz" };

/** Evaluate a field. A plain number takes the field's usual unit (metres for a length). */
export function evaluate(text: string, kind: Kind, ctx: FormulaContext = {}): number {
  let q: Quantity;
  try { q = evaluateNode(parseFormula(longUnit(text, kind)), ctx); } catch (e) {
    const like = ctx.example ?? EXAMPLES[kind];
    if (!(e instanceof UndefinedError) || !like) throw e;
    throw new FormulaError(`“${e.word}” isn't defined. Enter a value, such as ${like}.`);
  }
  if (!Number.isFinite(q.value)) throw new FormulaError("The result is NaN.");
  if (sameDim(q.dim, DIMS[kind])) return q.value;
  if (sameDim(q.dim, {})) return q.value * bareUnit(kind, "metric").value;
  const want: Partial<Record<Kind, string>> = { length: "a length", angle: "an angle", power: "a power in watts", number: "a plain number", resistance: "a value in ohms" };
  throw new FormulaError(`This needs ${want[kind] ?? `a value in ${bareUnit(kind, "metric").suffix.trim()}`}.`);
}

/**
 * What is typed into a field, as it is stored. A number without a unit gets the one that people see in the field, and so does a calculation such as
 * 468 / 14.2, so that a file never depends on a setting.
 */
export function withUnit(text: string, kind: Kind, system: UnitSystem): string {
  let t = longUnit(text, kind).trim().replace(BOTH, single);
  // 1,500 W and 1,000 ft are thousands. In meters and most other units, a comma stands for the decimal point.
  const thousands = kind === "power" || kind === "resistance" || (kind === "length" && system === "feet");
  if (thousands && !/[a-z]\s*\(/i.test(t)) t = t.replace(/(?<![\d.,])[1-9]\d{0,2}(?:,\d{3})+(?![\d,])/g, (x) => x.replaceAll(",", ""));
  const { suffix } = bareUnit(kind, system);
  if (!suffix) return t;
  if (/^[-−]?(\d+([.,]\d*)?|\.\d+)(e[-+]?\d+)?$/i.test(t)) return t + suffix;
  try { return sameDim(evaluateNode(parseFormula(t), {}).dim, {}) ? `(${t})${suffix}` : t; } catch { return t; } // it has a unit, or can't be read
}

/** Names of the blocks a formula refers to. */
export function references(text: string): string[] {
  const out: string[] = [];
  const walk = (n: Node) => {
    if (n.t === "ref") out.push(n.block);
    else if (n.t === "neg") walk(n.x);
    else if (n.t === "fn") n.args.forEach(walk);
    else if (n.t === "bin") { walk(n.a); walk(n.b); }
  };
  try { walk(parseFormula(text)); } catch { /* reported where the field is evaluated */ }
  return out;
}
