// Reads NEC-5 output. Its exit code says nothing, so a run succeeded only if every expected table is here.

import type { Mesh } from "@app/core";
import { EngineError, type FrequencyResult } from "../types.ts";
import { gridFor } from "../cards.ts";
import { type DeckPoint, sourceAt } from "./deck.ts";

const NUMBER = /[-+]?\d*\.\d+(?:[EeDd]?[-+]\d+)?/g; // columns can touch, so never split on spaces

const MESSAGES: [RegExp, string][] = [
  [/no basis function/i, "A feedpoint is at the open end of a conductor, where no current can flow."],
  [/singular matrix/i, "Two conductors lie on top of each other, so the engine can't solve the model."],
  [/wire length is zero/i, "One of the wires has no length."],
  [/no segment has a tag/i, "A feedpoint refers to a wire that isn't in the model."],
  [/faulty input command/i, "The engine didn't understand its input. This is a bug in the app."],
  [/exceeds? storage|too many|allocat\w+ (?:error|fail)/i, "The model is too big for the engine."],
];

/** Turn the engine's own words into something useful. */
export function explain(text: string, stdout = ""): EngineError {
  const all = `${text}\n${stdout}`;
  const lines = all.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const said = lines.filter((l) => /ERROR|FAULTY|singular|not allowed|not found|exceed/i.test(l));
  const known = MESSAGES.find(([re]) => re.test(all));
  return new EngineError(known?.[1] ?? "The engine stopped without giving a result.", (said.length ? said : lines.slice(-3)).join("\n"));
}

export const buildMarker = (text: string): string | null => /^\s*(x\d+)\s*$/m.exec(text.slice(0, 400))?.[1] ?? null;
export const isNec5 = (text: string) => /NUMERICAL ELECTROMAGNETICS CODE \(NEC-5\)/.test(text.slice(0, 2000));

export function parseOutput(text: string, m: Mesh, points: DeckPoint[], stdout = ""): FrequencyResult[] {
  const lines = text.split("\n"), ports = m.ports.length;
  const signs = m.ports.map((p) => sourceAt(m, p).sign);
  const out: FrequencyResult[] = points.map((p) => {
    const grid = gridFor(m.ground, p.pattern === "rough");
    return {
      f: p.f, ports, y: new Float64Array(ports * ports * 2),
      ...(p.pattern ? { grid, rough: p.pattern === "rough", fields: new Float32Array(ports * grid.thetas * grid.phis * 4), currents: new Float32Array(ports * m.segments * 2) } : {}),
    };
  });
  let at = -1, fields = 0, currents = 0; // tables seen, counted across frequencies
  const total = points.length * ports;
  const numbers = (l: string) => { const r = l.match(NUMBER); return r ? r.map(Number) : []; };
  const fail = () => explain(text, stdout);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.includes("- - -")) continue;
    if (line.includes("ANTENNA INPUT PARAMETERS")) {
      at++;
      if (at >= total) throw fail();
      const r = out[Math.floor(at / ports)], col = at % ports;
      let row = 0;
      for (i++; i < lines.length && row < ports; i++) {
        if (lines[i].includes("- - -")) throw fail();
        if (!/^\s*\d+\s+\d+/.test(lines[i])) continue;
        const v = numbers(lines[i]);
        if (v.length < 9) continue;
        const k = (row * ports + col) * 2;
        r.y[k] = v[2] * signs[row];
        r.y[k + 1] = v[3] * signs[row];
        if (!Number.isFinite(r.y[k]) || !Number.isFinite(r.y[k + 1])) throw fail();
        row++;
      }
      if (row < ports) throw fail();
      i--;
    } else if (line.includes("Wire Currents") && at >= 0) {
      const r = out[Math.floor(at / ports)];
      if (!r.currents) continue;
      const base = (at % ports) * m.segments * 2;
      let seg = 0;
      for (i++; i < lines.length && seg < m.segments; i++) {
        if (lines[i].includes("- - - P")) break;
        if (!/^\s*\d+\s+\d+\s+[-\d.]/.test(lines[i])) continue;
        const v = numbers(lines[i]);
        if (v.length < 8) continue;
        r.currents[base + seg * 2] = v[4];
        r.currents[base + seg * 2 + 1] = v[5];
        seg++;
      }
      if (seg === m.segments) currents++;
      i--;
    } else if (line.includes("RADIATION PATTERNS")) {
      const r = out[Math.floor(at / ports)];
      if (!r?.fields || !r.grid) continue;
      const directions = r.grid.thetas * r.grid.phis;
      let k = (at % ports) * directions * 4, d = 0;
      for (i++; i < lines.length && d < directions; i++) {
        const v = lines[i].match(NUMBER);
        if (!v || v.length < 9) { if (d) break; continue; }
        const j = v.length - 4, tm = +v[j], tp = (+v[j + 1] * Math.PI) / 180, pm = +v[j + 2], pp = (+v[j + 3] * Math.PI) / 180;
        r.fields[k++] = tm * Math.cos(tp); r.fields[k++] = tm * Math.sin(tp);
        r.fields[k++] = pm * Math.cos(pp); r.fields[k++] = pm * Math.sin(pp);
        d++;
      }
      if (d < directions) throw fail();
      fields++;
      i--;
    }
  }
  const wanted = points.filter((p) => p.pattern).length * ports;
  if (at + 1 !== total || fields !== wanted) throw fail();
  if (currents !== wanted) for (const r of out) delete r.currents; // nice to have, never worth failing for
  return out;
}
