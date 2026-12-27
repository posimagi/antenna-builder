import { edit, select, useApp } from "../store.ts";
import { type Issue, liftRadialsFix } from "@app/core";

const WORD = { error: "Problem", warn: "Check", info: "Note" };

export function Checks() {
  const own = useApp((s) => s.compiled.issues), engine = useApp((s) => s.engineIssues), engineInfo = useApp((s) => s.engine), message = useApp((s) => s.message), blocks = useApp((s) => s.project.blocks), units = useApp((s) => s.settings.units), empty = !blocks.length;
  // The solver repeats our own checks. Only what the engine adds is new.
  const extra: Issue[] = engine.filter((i) => i.code.startsWith("engine-")).map((i) => {
    const wet = (i.code === "engine-buried" || i.code === "engine-lying") && blocks.find((b) => b.id === i.block)?.type === "radials";
    return { ...i, fixes: wet ? [liftRadialsFix(i.block!, units)] : [] };
  });
  const issues = empty ? [] : [...own, ...extra];
  const old = engineInfo?.ok ? engineInfo.problem : undefined;
  return (
    <section className="checks" aria-label="Checks" aria-live="polite">
      {message && <div className="check error"><b>Problem</b><span>{message}</span><button onClick={() => useApp.setState({ message: null })}>Dismiss</button></div>}
      {old && <div className="check warn"><b>Check</b><span>{old}</span></div>}
      {issues.map((i, n) => (
        <div key={`${i.code}${i.block}${n}`} className={`check ${i.level}`}>
          <b>{WORD[i.level]}</b>
          {i.block ? <button className="text" onClick={() => select(i.block!)}>{i.message}</button> : <span>{i.message}</span>}
          {i.fixes.map((f) => <button key={f.label} onClick={() => edit(f.apply)}>{f.label}</button>)}
        </div>
      ))}
      {!issues.length && !message && !old && <div className="check ok"><span>{empty ? "Nothing to check yet." : "Every part is mounted and every terminal is connected."}</span></div>}
    </section>
  );
}
