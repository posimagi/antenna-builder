// Reads the output of nec2c. A run succeeded only if every expected table is here.

import type { Mesh } from "@app/core";
import { gridFor } from "../cards.ts";
import { EngineError, type FrequencyResult } from "../types.ts";
import type { Nec2Point, Plan } from "./deck.ts";

const NUMBER = /[-+]?\d*\.\d+(?:[Ee][-+]\d+)?/g;
const NEXT = / (ANTENNA INPUT PARAMETERS|CURRENTS AND LOCATION|POWER BUDGET|RADIATION PATTERNS|FREQUENCY) -/;
const MESSAGES: [RegExp, string][] = [
  [/GEOMETRY DATA ERROR|GEOMETRY DATA CARD ERROR/i, "One of the wires has a size that the engine can't use."],
  [/SEGMENT.*(?:INTERSECT|COINCIDE)|singular/i, "Two conductors lie on top of each other, so the engine can't solve the model."],
  [/memory|allocat/i, "The model is too big for the engine."],
];

export function explainNec2(text: string, said = ""): EngineError {
  const all = `${text}\n${said}`, lines = all.split(/\r?\n/).map((s) => s.trim()).filter(Boolean), raw = lines.filter((l) => /ERROR|ABORT|FAULTY|CANNOT/i.test(l));
  return new EngineError(MESSAGES.find(([re]) => re.test(all))?.[1] ?? "The engine stopped without giving a result.", (raw.length ? raw : lines.slice(-3)).join("\n"));
}

export function parseNec2(text: string, m: Mesh, p: Plan, points: Nec2Point[], said = ""): FrequencyResult[] {
  const lines = text.split("\n"), ports = p.sources.length, fail = () => explainNec2(text, said);
  const out = points.map(({ f, pattern }): FrequencyResult => {
    const grid = gridFor(m.ground, pattern === "rough");
    return { f, ports, y: new Float64Array(ports * ports * 2), ...(pattern ? { grid, rough: pattern === "rough", fields: new Float32Array(ports * grid.thetas * grid.phis * 4), currents: new Float32Array(ports * m.segments * 2) } : {}) };
  });
  let i = 0;
  const heading = (words: string) => { while (i < lines.length && !lines[i].includes(words)) i++; if (i++ >= lines.length) throw fail(); };
  /** Reads rows with at least this many numbers, and skips everything else. */
  const rows = (count: number, least: number, use: (v: number[], row: number) => void) => {
    for (let row = 0; row < count; i++) {
      if (i >= lines.length || NEXT.test(lines[i])) throw fail();
      const v = lines[i].match(NUMBER);
      if (v && v.length >= least) use(v.map(Number), row++);
    }
  };
  for (const r of out) for (let col = 0; col < ports; col++) {
    heading(" ANTENNA INPUT PARAMETERS ");
    rows(ports, 9, (v, row) => {
      const at = (row * ports + col) * 2, { sign } = p.sources[row];
      r.y[at] = v[2] * sign; r.y[at + 1] = v[3] * sign;
      if (!Number.isFinite(r.y[at] + r.y[at + 1])) throw fail();
    });
    if (!r.fields || !r.currents || !r.grid) continue;
    heading(" CURRENTS AND LOCATION ");
    const base = col * m.segments * 2, { currents, fields } = r; // wires laid across a feedpoint come last, and are left out
    rows(m.segments, 8, (v, s) => { currents[base + s * 2] = v[4]; currents[base + s * 2 + 1] = v[5]; });
    heading(" RADIATION PATTERNS ");
    const count = r.grid.thetas * r.grid.phis;
    rows(count, 9, (v, d) => {
      const [tm, tp, pm, pp] = v.slice(-4), k = (col * count + d) * 4, rad = Math.PI / 180;
      fields[k] = tm * Math.cos(tp * rad); fields[k + 1] = tm * Math.sin(tp * rad); fields[k + 2] = pm * Math.cos(pp * rad); fields[k + 3] = pm * Math.sin(pp * rad);
    });
  }
  return out;
}
