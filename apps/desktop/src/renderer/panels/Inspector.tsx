import { useEffect, useId, useRef, useState } from "react";
import {
  addLine, bareUnit, type Block, canConnect, compile, connect, format, type Kind, type Mount, type Project, type PropSpec, propText, removeLine,
  setByOf, shownTerminals, SPECS, terminalsOf, toInput, updateBlock, wireInputs, wireSetBy,
} from "@app/core";
import { bandOf, CABLES, cableOf, designMHz, frequencyIn, groundOf, middleOf, sectionsOf } from "@app/parts";
import { mhz } from "../charts/scale.ts";
import { deleteSelection, duplicateSelection, niceStep, swrText } from "../diagram/Diagram.tsx";
import { trim } from "../solver.ts";
import { beginGesture, edit, endGesture, setFocus, units, useApp } from "../store.ts";

/** What is wrong with a project after a change to one field, if that field is to blame. */
function complaint(p: Project, block: string, prop: string): string | null {
  const c = compile(p, { ground: groundOf(p), designMHz: designMHz(p), units: units() });
  const i = c.issues.find((x) => x.code === "bad-value" && x.block === block && x.prop === prop);
  return i ? i.message.slice(i.message.indexOf(": ") + 2) : null;
}

/** A plain number gets the unit people see in the field, so that a file never depends on a setting. */
const withUnit = (text: string, kind: Kind) => (/^\s*-?(\d+\.?\d*|\.\d+)\s*$/.test(text) ? text.trim() + bareUnit(kind, units()).suffix : text.trim());

/**
 * A text field that applies what is typed after a short pause, as long as it makes sense. What doesn't stays in the field with
 * an explanation, and never reaches the project.
 */
function Field({ label, value, kind, help, computed, step, put, check, places, empty }: {
  label: string; value: string; kind: Kind | "place" | "text"; help?: string; computed?: number; step?: number; places?: string[]; empty?: string;
  put: (p: Project, text: string) => Project; check: (p: Project) => string | null;
}) {
  const [draft, setDraft] = useState<string | null>(null), [error, setError] = useState<string | null>(null), timer = useRef(0), id = useId();
  const system = useApp((s) => s.settings.units), text = draft ?? value;
  const real: Kind = kind === "place" ? "length" : kind === "text" ? "number" : kind;
  const apply = (t: string) => {
    clearTimeout(timer.current);
    const full = kind === "text" ? t : withUnit(t, real);
    if (full === value) { setError(null); return true; }
    const next = put(useApp.getState().project, full), bad = check(next);
    setError(bad);
    if (bad) return false;
    beginGesture(false);
    edit(() => next);
    return true;
  };
  const latest = useRef(apply);
  latest.current = apply;
  useEffect(() => () => clearTimeout(timer.current), []);
  // Anything written in the other system of units, or as a formula, also shows what it comes to.
  const own = system === "metric" ? /^\s*-?[\d.]+\s*(mm|cm|m)\s*$/ : /^\s*-?[\d.\s/'"-]+(ft|in|'|")[\d.\s/'"-]*(in|")?\s*$/;
  const plain = /^\s*-?[\d.]+\s*[^\d\s*+/()-]*\s*$/.test(value) && real !== "length" ? true : own.test(value);
  const shows = kind !== "place" && kind !== "text" && computed !== undefined && !plain ? format(computed, real, system) : null;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} value={text} placeholder={empty} spellCheck={false} autoComplete="off" aria-invalid={!!error} aria-describedby={error || help ? `${id}h` : undefined} list={places ? `${id}l` : undefined}
        onChange={(e) => { const t = e.target.value; setDraft(t); clearTimeout(timer.current); timer.current = window.setTimeout(() => latest.current(t), 350); }}
        onBlur={() => { if (draft !== null && apply(draft)) setDraft(null); endGesture(); }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && draft !== null && apply(draft)) { setDraft(null); endGesture(); }
          if (e.key === "Escape") { clearTimeout(timer.current); setDraft(null); setError(null); endGesture(false); e.stopPropagation(); }
          if ((e.key === "ArrowUp" || e.key === "ArrowDown") && computed !== undefined && step && !places) {
            e.preventDefault();
            const v = Math.round(computed / step + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1)) * step;
            if (apply(toInput(v, real, system))) setDraft(null);
          }
        }} />
      {places && <datalist id={`${id}l`}>{places.map((p) => <option key={p} value={p} />)}</datalist>}
      {shows && !error && <span className="comes-to">= {shows}</span>}
      {error ? <p id={`${id}h`} className="wrong">{error}</p> : help ? <p id={`${id}h`} className="help">{help}</p> : null}
    </div>
  );
}

function Choice({ label, value, options, onPick, help }: { label: string; value: string; options: [string, string][]; onPick: (v: string) => void; help?: string }) {
  const id = useId();
  return (
    <div className="field"><label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onPick(e.target.value)}>{!options.some(([v]) => v === value) && <option value={value}>{value || "–"}</option>}{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      {help && <p className="help">{help}</p>}
    </div>
  );
}

const PLACES: Record<string, string[]> = { mast: ["top", "base"], anchor: ["top", "base"], boom: ["start", "center", "end"], element: ["start", "center", "end", "base"], wire: ["start", "center", "end"], feedline: [] };

function Prop({ b, s }: { b: Block; s: PropSpec }) {
  const values = useApp((st) => st.compiled.values), set = (v: unknown) => edit((p) => updateBlock(p, b.id, { [s.key]: v }));
  if (s.kind === "flag") return <Choice label={s.label} value={propText(b, s.key)} options={s.choices!} onPick={(v) => set(v === "true")} help={s.help} />;
  if (s.kind === "choice") {
    if (s.key === "setBy") return <Choice label={s.label} value={setByOf(b)} options={wireSetBy(b)} onPick={(v) => edit((p) => freeze(p, b, v, values))} />;
    if (s.key === "cable") return <Choice label={s.label} value={propText(b, s.key)} options={CABLES.map((c) => [c.id, c.label])} onPick={(v) => edit((p) => updateBlock(p, b.id, { cable: v, ...(cableOf(v).coax ? {} : { outside: "ignore" }) }))} />;
    if (s.key === "outside" && !cableOf(propText(b, "cable")).coax) return null;
    const value = s.key === "orientation" && !b.orientation ? (b.mount && b.mount.on !== "ground" ? "across" : "upright") : propText(b, s.key);
    return <Choice label={s.label} value={value} options={s.choices ?? []} onPick={set} help={s.help} />;
  }
  const v = values[`${b.id}.${s.key}`];
  if (b.type === "wire" && ["length", "spacing", "endHeight", "slope"].includes(s.key) && !wireInputs(b).includes(s.key)) {
    return <div className="field"><label>{s.label}</label><output title="Worked out from the other values">{format(v ?? NaN, s.kind as Kind, units())}, worked out</output></div>;
  }
  const step = s.whole ? 1 : s.kind === "length" && v ? niceStep(v, units()) : s.kind === "angle" ? Math.PI / 180 : undefined;
  const place = s.kind === "place";
  return <Field label={s.label} kind={s.kind as Kind | "place" | "text"} value={propText(b, s.key) || (place && s.key === "feed" ? (b.type === "element" && b.orientation === "upright" ? "base" : "center") : "")} help={s.help} empty={s.empty} computed={v} step={step}
    places={place ? ["center", ...(b.type === "element" ? ["base"] : []), "33%"] : undefined} put={(p, t) => updateBlock(p, b.id, { [s.key]: t || undefined })} check={(p) => complaint(p, b.id, s.key)} />;
}

/** Changing which values are fixed keeps the shape: what was worked out becomes what is typed. */
function freeze(p: Project, b: Block, setBy: string, values: Record<string, number>): Project {
  const next = { ...b, setBy }, patch: Record<string, unknown> = { setBy };
  const kinds: Record<string, Kind> = { length: "length", spacing: "length", endHeight: "length", slope: "angle" };
  for (const k of wireInputs(next)) if (!wireInputs(b).includes(k) && Number.isFinite(values[`${b.id}.${k}`])) patch[k] = toInput(values[`${b.id}.${k}`], kinds[k], units());
  return updateBlock(p, b.id, patch);
}

function MountFields({ b, which, label }: { b: Block; which: "mount" | "from" | "to"; label: string }) {
  const project = useApp((s) => s.project), names = useApp((s) => s.compiled.names), along = useApp((s) => s.compiled.along[b.id]);
  const m = b[which] as Mount | undefined, spec = SPECS[b.type], hosts = project.blocks.filter((x) => x.id !== b.id && spec.mountsOn.includes(x.type));
  const host = project.blocks.find((x) => x.id === m?.on), ground = m?.on === "ground";
  const pick = (on: string) => edit((p) => {
    if (!on) return updateBlock(p, b.id, { [which]: undefined, ...(b.type === "wire" && which === "to" ? { setBy: undefined } : {}) });
    const kind = p.blocks.find((x) => x.id === on)?.type;
    const at = kind === "mast" || kind === "anchor" ? "top" : kind === "feedline" ? "0.3 m" : kind === "boom" ? "center" : "start";
    return updateBlock(p, b.id, { [which]: on === "ground" ? { on } : { on, at }, ...(b.type === "wire" && which === "to" ? { setBy: "supports" } : {}) });
  });
  const change = (patch: Partial<Mount>) => (p: Project) => { const q = p.blocks.find((x) => x.id === b.id)!; return updateBlock(p, b.id, { [which]: { ...(q[which] as Mount), ...patch } }); };
  const offset = (i: number, t: string) => { const o = [...(m?.offset ?? ["0 m", "0 m", "0 m"])] as [string, string, string]; o[i] = t || "0 m"; return change({ offset: o }); };
  const bad = (p: Project) => { const c = compile(p, { ground: groundOf(p), designMHz: designMHz(p) }).issues.find((i) => i.code === "bad-value" && i.block === b.id && (i.prop === which || i.prop === "turn")); return c ? c.message.slice(c.message.indexOf(": ") + 2) : null; };
  const turns = which === "mount" && b.type === "element" && !!host && !(b.orientation === "upright");
  return (
    <>
      <Choice label={label} value={m?.on ?? ""} onPick={pick} options={[["", which === "to" ? "Nothing (free end)" : "Nothing yet"], ...(spec.mountsOn.includes("ground") ? [["ground", "The ground"] as [string, string]] : []), ...hosts.map((h): [string, string] => [h.id, names[h.id] ?? h.id])]} />
      {host && <Field label={host.type === "feedline" ? "Distance from antenna end" : "Position on it"} kind="place" value={m?.at ?? ""} computed={which === "mount" ? along : undefined} places={PLACES[host.type] ?? []} put={(p, t) => change({ at: t || undefined })(p)} check={bad} />}
      {turns && <Field label={host!.type === "boom" ? "Rolled by" : "Broadside toward"} kind="angle" value={m?.turn ?? "0 deg"} put={(p, t) => change({ turn: t || undefined })(p)} check={bad} help={host!.type === "boom" ? "90° makes it vertical." : "Compass bearing: 0° is north, 90° is east."} />}
      {ground && which === "mount" && (b.type === "element" ? ["North", "West", "Height of base"] : ["North", "West"]).map((l, i) => (
        <Field key={l} label={l} kind="length" value={m?.offset?.[i] ?? "0 m"} put={(p, t) => offset(i, t)(p)} check={bad} />))}
    </>
  );
}

function Connections({ b }: { b: Block }) {
  const project = useApp((s) => s.project), names = useApp((s) => s.compiled.names), terms = shownTerminals(b, project);
  if (!terms.length) return null;
  const label = (ref: string) => {
    const [id, t, side] = ref.split("."), q = project.blocks.find((x) => x.id === id), s = q && terminalsOf(q, project).find((x) => x.spec.id === t)?.spec;
    return `${names[id] ?? id}, ${s?.label.toLowerCase() ?? t}${side ? ` (${side === "hot" ? "center" : "shield"})` : ""}`;
  };
  const others = project.blocks.flatMap((q) => (q.id === b.id ? [] : shownTerminals(q, project)));
  return (
    <div className="connections"><h4>Connections</h4>
      {terms.map((t) => {
        const mine = project.wires.filter((w) => w.some((r) => r === t.ref || r.startsWith(`${t.ref}.`)));
        return (
          <div key={t.ref} className="terminal"><span>{t.spec.label}{t.spec.required && !mine.length && <em> open</em>}</span>
            <ul>{mine.map((w) => { const own = w[0].startsWith(`${b.id}.`) ? 0 : 1; return <li key={w.join()}>{w[own].split(".")[2] === "return" ? "shield to " : ""}{label(w[1 - own])}<button aria-label={`Disconnect ${label(w[1 - own])}`} title="Disconnect" onClick={() => edit((p) => removeLine(p, w[0], w[1]))}>×</button></li>; })}
              <li><select aria-label={`Connect ${t.spec.label} to`} value="" onChange={(e) => { const to = e.target.value; edit((p) => (to.endsWith("!") ? addLine(p, t.ref, to.slice(0, -1)) : connect(p, t.ref, to))); }}>
                <option value="">Connect to…</option>{others.filter((o) => canConnect(project, t.ref, o.ref)).map((o) => <option key={o.ref} value={o.ref}>{label(o.ref)}</option>)}</select></li></ul>
          </div>);
      })}
    </div>
  );
}

/** Which frequency to trim for. It is the marked frequency of the results, so the numbers shown always belong to it. */
function Target({ f, onBad }: { f: number; onBad: (bad: boolean) => void }) {
  const band = bandOf(useApp((s) => s.band)), [draft, setDraft] = useState<string | null>(null), [wrong, setWrong] = useState(false), id = useId();
  const mark = (bad: boolean) => { setWrong(bad); onBad(bad); };
  const pick = (to: number) => { setDraft(null); mark(false); if (Math.abs(to - f) > 1e-6) setFocus(to); };
  const take = () => {
    if (draft === null) return;
    const typed = frequencyIn(band, draft);
    if (typed === null) mark(true); else pick(typed);
  };
  const quick = [...sectionsOf(band).map((s) => ({ label: s.label, f: middleOf(s), about: `The middle of the ${s.label} section, ${mhz(s.from)} to ${mhz(s.to)} MHz` })), { label: "Mid-band", f: middleOf(band), about: `The middle of the ${band.label} band` }].sort((a, b) => a.f - b.f);
  return <>
    <div className="field"><label htmlFor={id}>Trim for, in MHz</label>
      <input id={id} value={draft ?? mhz(f)} inputMode="decimal" autoComplete="off" spellCheck={false} aria-invalid={wrong} aria-describedby={wrong ? `${id}h` : undefined}
        onChange={(e) => { setDraft(e.target.value); if (wrong) mark(false); }} onBlur={take}
        onKeyDown={(e) => { if (e.key === "Enter") take(); if (e.key === "Escape") { setDraft(null); mark(false); e.stopPropagation(); } }} />
      {wrong && <p id={`${id}h`} className="wrong">The {band.label} band goes from {mhz(band.from)} to {mhz(band.to)} MHz. Other bands are at the top of the window.</p>}
    </div>
    <div className="quick" role="group" aria-label="Frequencies to trim for">{quick.map((q) => <button key={q.label} title={q.about} aria-pressed={Math.abs(q.f - f) < 1e-5} onClick={() => pick(q.f)}>{q.label}<small>{mhz(q.f)}</small></button>)}</div>
  </>;
}

function Trim({ b }: { b: Block }) {
  const [state, setState] = useState<string | null>(null), [bad, setBad] = useState(false), ready = useApp((s) => s.engine?.ok && s.compiled.ok), project = useApp((s) => s.project);
  const f = useApp((s) => s.focus ?? middleOf(bandOf(s.band)));
  const about = useRef<{ project: Project; f: number } | null>(null); // the message holds for this version of the project, at this frequency
  useEffect(() => { if (about.current?.project !== project || about.current.f !== f) setState((t) => (t === "Working…" ? t : null)); }, [project, f]);
  const feeds = b.type === "element" ? b.fed === true : b.type === "wire" && wireInputs(b).includes("length") && project.wires.some((w) => w.some((t) => t.startsWith(`${b.id}.`)));
  if (!feeds) return null;
  const run = async () => {
    setState("Working…");
    const now = () => { const s = useApp.getState(); return { project: s.project, f: s.focus ?? middleOf(bandOf(s.band)) }; }, at = now();
    try {
      const r = await trim(b.id, "length"), then = now();
      if (then.project !== at.project || then.f !== at.f) { setState(null); return; }
      about.current = at;
      if (!r) setState("No length nearby gives an answer.");
      else if (r.value === propText(b, "length") || r.swr >= r.before - 0.005) setState(`The length is already the best nearby: SWR ${swrText(r.before)} at ${mhz(at.f)} MHz.`);
      else { edit((p) => updateBlock(p, b.id, { length: r.value })); about.current = now(); setState(`Set to ${r.value}: SWR ${swrText(r.swr)} at ${mhz(at.f)} MHz, was ${swrText(r.before)}.`); }
    } catch (e) { setState(e instanceof Error ? e.message : String(e)); }
  };
  return <div className="trim"><Target f={f} onBad={setBad} />
    <button className="go" disabled={!ready || bad || state === "Working…"} onClick={() => void run()}>Trim length for lowest SWR at {mhz(f)} MHz</button>{state && <p className="help" role="status">{state}</p>}</div>;
}

export function Inspector() {
  const b = useApp((s) => s.project.blocks.find((x) => x.id === s.selected)), names = useApp((s) => s.compiled.names), place = useApp((s) => (s.selected ? s.compiled.places[s.selected] : undefined)), line = useApp((s) => s.line), system = useApp((s) => s.settings.units);
  if (!b) {
    return <section className="inspector" aria-label="Settings"><h2>Selected part</h2><div className="empty">
      {line !== null ? <><p>A line joins two terminals. It has no length and doesn't radiate.</p><button onClick={deleteSelection}>Remove line</button></> : <p>Select a part to see its settings.</p>}</div></section>;
  }
  const project = useApp.getState().project, spec = SPECS[b.type], name = names[b.id] ?? b.id;
  return (
    <section className="inspector" aria-label="Settings" key={b.id}>
      <h2>Selected part</h2>
      <div className="fields">
        <input className="name" aria-label="Name" maxLength={80} value={b.name ?? ""} placeholder={name} onFocus={() => beginGesture(false)} onBlur={() => endGesture()} onChange={(e) => edit((p) => updateBlock(p, b.id, { name: e.target.value || undefined }))} />
        <p className="about">{spec.about}</p>
        {spec.props.filter((s) => !s.when || s.when(b, project)).map((s) => <div key={s.key}><Prop b={b} s={s} />{s.key === "length" && <Trim b={b} />}</div>)}
        {b.type === "wire" ? <><h4>Tied to</h4><MountFields b={b} which="from" label="Near end" /><MountFields b={b} which="to" label="Far end" /></>
          : spec.mountsOn.length > 0 && b.type !== "transformer" && <><h4>Mounted</h4><MountFields b={b} which="mount" label="On" /></>}
        <Connections b={b} />
        {place && <p className="help">{spec.family === "feed" ? "Connected at" : "Placed at"} {format(place[2], "length", system)} above ground, {format(Math.hypot(place[0], place[1]), "length", system)} from the center. In formulas, call it <code>{b.id}</code>.</p>}
        <div className="actions">{b.type !== "transmitter" && <button onClick={duplicateSelection}>Duplicate</button>}<button className="danger" onClick={deleteSelection}>Remove</button></div>
      </div>
    </section>
  );
}
