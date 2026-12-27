// Reads the output of NEC-4. Its tables have the headings and columns of NEC-2's, but it isn't known how exactly, so this looks for words and numbers only.

import type { Mesh } from "@app/core";
import { gridFor } from "../cards.ts";
import type { Plan } from "../nec2/deck.ts";
import type { Point } from "../program.ts";
import { EngineError, type FrequencyResult } from "../types.ts";

const NUMBER = /[-+]?\d*\.\d+(?:[EeDd]?[-+]\d+)?/g; // columns can touch, so never split on spaces
const TABLES = /ANTENNA INPUT PARAMETERS|CURRENTS AND LOCATION|POWER BUDGET|RADIATION PATTERNS|ANTENNA ENVIRONMENT/i;
const MESSAGES: [RegExp, string][] = [
  [/singular/i, "Two conductors lie on top of each other, so the engine can't solve the model."],
  [/exceeds?\b.*(?:storage|dimension|limit)|too many|allocat\w+ (?:error|fail)|insufficient (?:virtual )?memory/i, "The model is too big for this version of the engine."],
  [/geometry data (?:card )?error/i, "One of the wires has a size that the engine can't use."],
  [/faulty (?:data|input)/i, "The engine didn't understand its input. This is a bug in the app."],
];

/** The version from the title of the output, such as `4.2`. Empty if the title names none, and null if this is something else. */
export function versionOfNec4(text: string): string | null {
  const title = /NUMERICAL ELECTROMAGNETICS CODE[^\n]*/i.exec(text.slice(0, 5000))?.[0] ?? "", [, main, sub = ""] = /NEC\s*-?\s*(\d)(\.\d+)?/i.exec(title) ?? [];
  return !title || (main && main !== "4") ? null : main && sub ? main + sub : "";
}

const number = (s: string) => +s.replace(/[Dd]/, "E").replace(/(\d)([-+]\d+)$/, "$1E$2");
export interface Z { re: number; im: number }
/** The first impedance in the output. */
export function impedanceIn(text: string): Z | null {
  const from = text.search(/ANTENNA INPUT PARAMETERS/i), row = from < 0 ? null : text.slice(from).split("\n").map((l) => l.match(NUMBER)).find((v) => v && v.length >= 9);
  return row ? { re: number(row[4]), im: number(row[5]) } : null;
}

export function explainNec4(text: string, said = ""): EngineError {
  const all = `${text}\n${said}`, lines = all.split(/\r?\n/).map((s) => s.trim()).filter(Boolean), raw = lines.filter((l) => /ERROR|FAULTY|SINGULAR|EXCEED|ABORT|CANNOT|NOT FOUND/i.test(l));
  return new EngineError(MESSAGES.find(([re]) => re.test(all))?.[1] ?? "The engine stopped without giving a result.", (raw.length ? raw : lines.slice(-3)).join("\n"));
}

export function parseNec4(text: string, m: Mesh, p: Plan, points: Point[], said = ""): FrequencyResult[] {
  const lines = text.split("\n"), ports = p.sources.length, fail = () => explainNec4(text, said);
  let i = 0;
  const heading = (words: RegExp) => { while (i < lines.length && !words.test(lines[i])) i++; return i++ < lines.length; };
  /** Reads rows with at least this many numbers, skips everything else, and says whether all were there. */
  const rows = (count: number, least: number, use: (v: number[], row: number) => void) => {
    for (let row = 0; row < count; i++) {
      if (i >= lines.length || TABLES.test(lines[i])) return false;
      const v = lines[i].match(NUMBER)?.map(number);
      if (v && v.length >= least) use(v, row++);
    }
    return true;
  };
  return points.map(({ f, pattern }): FrequencyResult => {
    const grid = gridFor(m, f, pattern === "rough"), r: FrequencyResult = { f, ports, y: new Float64Array(ports * ports * 2) };
    const fields = new Float32Array(pattern ? ports * grid.thetas * grid.phis * 4 : 0), currents = new Float32Array(pattern ? ports * m.segments * 2 : 0), count = grid.thetas * grid.phis;
    let all = true;
    for (let col = 0; col < ports; col++) {
      if (!heading(/ANTENNA INPUT PARAMETERS/i)) throw fail();
      // Tag, segment, voltage, current, impedance, admittance, and power, and only the first two are whole numbers.
      if (!rows(ports, 9, (v, row) => {
        const at = (row * ports + col) * 2, { sign } = p.sources[row];
        r.y[at] = v[2] * sign; r.y[at + 1] = v[3] * sign;
      }) || !r.y.every(Number.isFinite)) throw fail();
      if (!pattern) continue;
      // Currents are nice to have, and never worth failing for. Wires laid across a feedpoint come last, and are left out.
      const from = i, base = col * m.segments * 2;
      if (!heading(/CURRENTS AND LOCATION/i) || !rows(m.segments, 8, (v, s) => { const k = v.length - 4; currents[base + s * 2] = v[k]; currents[base + s * 2 + 1] = v[k + 1]; })) { all = false; i = from; }
      if (!heading(/RADIATION PATTERNS/i)) throw fail();
      if (!rows(count, 9, (v, d) => {
        const [tm, tp, pm, pp] = v.slice(-4), k = (col * count + d) * 4, rad = Math.PI / 180;
        fields[k] = tm * Math.cos(tp * rad); fields[k + 1] = tm * Math.sin(tp * rad); fields[k + 2] = pm * Math.cos(pp * rad); fields[k + 3] = pm * Math.sin(pp * rad);
      })) throw fail();
    }
    return pattern ? { ...r, grid, rough: pattern === "rough", fields, ...(all ? { currents } : {}) } : r;
  });
}
