import { type Issue, liftRadialsFix, type Project } from "@app/core";
import { bandOf, cableIssues, hornIssues } from "@app/parts";
import { edit, select, setBand, useApp } from "../store.ts";

const WORD = { error: "Problem", warn: "Check", info: "Note" };

export function Checks() {
  const compiled = useApp((s) => s.compiled), current = useApp((s) => s.band), engine = useApp((s) => s.engineIssues), engineInfo = useApp((s) => s.engine), message = useApp((s) => s.message), project = useApp((s) => s.project), blocks = project.blocks, units = useApp((s) => s.settings.units), empty = !blocks.length;
  // The solver repeats our own checks. Only what the engine adds is new.
  const extra: Issue[] = engine.filter((i) => i.code.startsWith("engine-")).map((i) => {
    const wet = (i.code === "engine-buried" || i.code === "engine-lying") && blocks.find((b) => b.id === i.block)?.type === "radials";
    const { band, segments, usual } = i.instead ?? { band: "" };
    return { ...i, fixes: [
      ...(wet ? [liftRadialsFix(i.block!, project, units)] : []),
      ...(usual ? [{ label: "Use the usual number of segments", apply: (p: Project) => ({ ...p, blocks: p.blocks.map((b) => (b.segments ? { ...b, segments: "" } : b)) }) }] : []),
      ...(segments ? [{ label: `Use ${segments} segments per half wavelength`, apply: (p: Project) => ({ ...p, detail: { ...p.detail, segments } }) }] : []),
      ...(band && project.bands.length > 1 ? [{ label: `Remove ${bandOf(band).label}`, apply: (p: Project) => ({ ...p, bands: p.bands.filter((b) => b !== band) }) }] : []),
    ] };
  });
  const issues = empty ? [] : [...compiled.issues, ...cableIssues(compiled, current), ...hornIssues(compiled, current, units), ...extra];
  const old = engineInfo?.ok ? engineInfo.problem : undefined;
  return (
    <section className="checks" aria-label="Checks" aria-live="polite">
      {message && <div className={`check ${typeof message === "string" ? "error" : "warn"}`}><b>{typeof message === "string" ? WORD.error : WORD.warn}</b><span>{typeof message === "string" ? message : message.check}</span><button onClick={() => useApp.setState({ message: null })}>Dismiss</button></div>}
      {old && <div className="check warn"><b>Check</b><span>{old}</span></div>}
      {issues.map((i, n) => (
        <div key={`${i.code}${i.block}${n}`} className={`check ${i.level}`}>
          <b>{WORD[i.level]}</b>
          {i.block ? <button className="text" onClick={() => select(i.block!)}>{i.message}</button> : <span>{i.message}</span>}
          {i.instead?.bands[0] && <button onClick={() => setBand(i.instead!.bands[0])}>Show {bandOf(i.instead.bands[0]).label}</button>}
          {i.fixes.map((f) => <button key={f.label} onClick={() => edit(f.apply)}>{f.label}</button>)}
        </div>
      ))}
      {!issues.length && !message && !old && <div className="check ok"><span>{empty ? "No parts yet." : "No issues found."}</span></div>}
    </section>
  );
}
