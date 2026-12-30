import { focusPoint, Simulator, type Answer, type SolveRequest } from "@app/analysis";
import { bandOf, sweepOf } from "@app/parts";
import { buildMarker, type Engine, type EngineInfo, isNec5, NEC2_RULES, NEC5_RULES, parseNec4, parseOutput, plan, versionOfNec4, writeDeck, writeNec4 } from "@app/engines/shared";
import type { PlainIssue } from "../../desktop/src/shared/protocol.ts";

export type External = "NEC-5" | "NEC-4.2";
export interface Imported { answer: Answer; info: EngineInfo; issues: PlainIssue[] }

export function exchange(kind: External, request: SolveRequest) {
  const q = { ...request, quality: "fine" as const }, five = kind === "NEC-5";
  const marker = "AB-" + [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  const focus = focusPoint(q.band, q.focus);
  const points = [focus, ...sweepOf(bandOf(q.band)).filter(f => f !== focus)].map(f => ({ f, pattern: f === focus ? "full" as const : false as const }));
  const info: EngineInfo = { id: "manual", path: kind, name: kind, version: "pasted", ok: true, notes: [], rules: five ? NEC5_RULES : NEC2_RULES };
  let text = "";
  const engine: Engine = {
    id: info.id, rules: info.rules, capabilities: { buriedWires: true, sourceAt: five ? "segment-end" : "segment-center", maxSegments: 6000 },
    detect: async () => info, review: () => [], describe: ({ mesh }) => five ? writeDeck(mesh, points) : writeNec4(mesh, points, 3),
    async run({ mesh }, send) {
      const results = five ? parseOutput(text, mesh, points) : parseNec4(text, mesh, plan(mesh), points);
      if (results.some(r => !r.y.every(Number.isFinite) || (r.grid && (!r.fields?.every(Number.isFinite) || !r.currents?.every(Number.isFinite)))))
        throw new Error("The report has missing or invalid data. Paste the complete text output.");
      results.forEach(send);
      return { runs: 1, seconds: 0 };
    },
  };
  const { m, issues, c } = new Simulator(engine).prepare(q.project, q.band, "fine", q.units);
  if (c.aperture) throw new Error("The app calculates dishes and feedhorns directly.");
  if (!m) throw new Error(issues.find(i => i.level === "error")?.message ?? "Add an antenna and a radio first.");
  const deck = engine.describe({ mesh: m, frequencies: points.map(p => p.f), patterns: [focus] }).replace(/^CE [^\r\n]+/, "CE " + marker);
  const ports = m.ports.length;
  async function read(report: string): Promise<Imported> {
    if (report.length > 32 * 1024 * 1024) throw new Error("The report is over 32 MB. Reduce the model detail or use the desktop app.");
    if (five ? !isNec5(report) : versionOfNec4(report) !== "4.2") throw new Error("Expected a complete " + kind + " text report.");
    if (!report.slice(0, 8192).includes(marker)) throw new Error("This report belongs to a different run. Copy the input from this window and run it again.");
    if (five && Number(buildMarker(report)?.slice(1) ?? 0) < 13) throw new Error("Use NEC-5 x13 or newer for this calculation.");
    if (/\b(?:fatal|aborted|singular matrix|faulty input|nan|infinity)\b/i.test(report)) throw new Error("The engine reported a problem. Check its output.");
    if (five && !/\bRUN TIME\s*=\s*[0-9.]+/i.test(report.slice(-2000))) throw new Error("Paste the complete report, including the run time.");
    // Five significant digits in the printed MHz column, even for off-grid frequencies.
    const frequencies = [...report.matchAll(/\bFREQUENCY\s*=\s*([0-9.+ED-]+)\s*MHZ/gi)].map(m => Number(m[1].replace(/d/i,"E")));
    if (frequencies.length !== points.length || frequencies.some((f,i) => !Number.isFinite(f) || Math.abs(f - points[i].f) > 0.501 * 10 ** (Math.floor(Math.log10(points[i].f)) - 4)))
      throw new Error("The report doesn't match the requested frequencies. Paste the complete output for this band.");
    if ((report.match(/ANTENNA INPUT PARAMETERS/gi)?.length ?? 0) !== points.length * ports ||
        (report.match(/RADIATION PATTERNS/gi)?.length ?? 0) !== ports)
      throw new Error("Missing or extra tables. Paste the complete output for this run.");
    text = report;
    let completed: Imported | undefined;
    try {
      await new Simulator(engine).solve(q, u => {
        if (u.done && u.answer?.focus && u.answer.points.length === points.length) {
          completed = { info, answer: u.answer, issues: u.issues.map(i => ({ ...i, fixes: undefined })) };
        }
      }, new AbortController().signal);
    } finally { text = ""; }
    if (!completed) throw new Error("The report didn't give a complete answer for this antenna.");
    return completed;
  }
  return { deck, read };
}
