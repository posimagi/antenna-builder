import { useEffect, useId, useRef, useState } from "react";
import {
  bareUnit, type Block, cableAt, canConnect, compile, conducts, connect, endIds, format, isDriven, isLoop, isUpright, type Kind, type Mount, plugOf, type Project, propSpec, type PropSpec, propText,
  setByOf, shownTerminals, SPECS, type Terminal, terminalsOf, tiesOf, toInput, updateBlock, wireInputs, wireSetBy,
} from "@app/core";
import { bandOf, CABLES, cableOf, designMHz, frequencyIn, groundOf, middleOf, sectionsOf } from "@app/parts";
import { mhz } from "../charts/scale.ts";
import { deleteSelection, duplicateSelection, niceStep, swrText } from "../diagram/Diagram.tsx";
import { match, trim } from "../solver.ts";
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
    <div className={`field${options.some(([, l]) => l.length > 15) ? " wide" : ""}`}><label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onPick(e.target.value)}>{!options.some(([v]) => v === value) && <option value={value}>{value || "–"}</option>}{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      {help && <p className="help">{help}</p>}
    </div>
  );
}

/** Places with a name on something that carries other parts. */
const placesOn = (host: Block): string[] => (host.type === "mast" || host.type === "anchor" ? ["top", "base"] : host.type === "feedline" ? [] : host.type === "boom" ? ["start", "center", "end"] : [endIds(host)[0], "center", endIds(host)[1]]);

function Prop({ b, s }: { b: Block; s: PropSpec }) {
  const values = useApp((st) => st.compiled.values), set = (v: unknown) => edit((p) => updateBlock(p, b.id, { [s.key]: v }));
  if (s.kind === "flag") return <Choice label={s.label} value={propText(b, s.key)} options={s.choices!} onPick={(v) => set(v === "true")} help={s.help} />;
  if (s.kind === "choice") {
    if (s.key === "setBy") return <Choice label={s.label} value={setByOf(b)} options={wireSetBy(b)} onPick={(v) => edit((p) => freeze(p, b, v, values))} />;
    if (s.key === "cable") return <Choice label={s.label} value={propText(b, s.key)} options={CABLES.map((c) => [c.id, c.label])} onPick={(v) => edit((p) => updateBlock(p, b.id, { cable: v, ...(cableOf(v).coax || b.type !== "feedline" ? {} : { outside: "ignore" }) }))} />;
    if (s.key === "outside" && !cableOf(propText(b, "cable")).coax) return null;
    const value = s.key === "orientation" ? (isUpright(b) ? "upright" : "across") : propText(b, s.key);
    // An upright element is fed at its base, unless a boom holds it in the middle.
    const middle = s.key === "orientation" && b.fed === true && !b.feed, onBoom = (p: Project) => p.blocks.find((x) => x.id === b.mount?.on)?.type === "boom";
    return <Choice label={s.label} value={value} options={s.choices ?? []} onPick={(v) => edit((p) => updateBlock(p, b.id, { [s.key]: v, ...(middle && v === "upright" && onBoom(p) ? { feed: "center" } : {}) }))} help={s.help} />;
  }
  const v = values[`${b.id}.${s.key}`];
  if (b.type === "wire" && ["length", "spacing", "endHeight", "slope"].includes(s.key) && !wireInputs(b).includes(s.key)) {
    if (b.via?.length && s.key !== "length") return null; // it doesn't run straight, so the others say little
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

/** What holds a part at one of its ends, or at a bend: `mount`, `from`, `to`, or `via0` and up. */
const mountAt = (b: Block, key: string): Mount | undefined => tiesOf(b).find((t) => t.key === key)?.mount;
function putMount(p: Project, id: string, key: string, m: Mount | undefined, more: Record<string, unknown> = {}): Project {
  const i = /^via(\d+)$/.exec(key)?.[1], b = p.blocks.find((x) => x.id === id)!;
  if (i === undefined) return updateBlock(p, id, { [key]: m, ...more });
  const via = (b.via ?? []).flatMap((x, k) => (k !== Number(i) ? [x] : m ? [m] : []));
  return updateBlock(p, id, { via: via.length ? via : undefined, ...more });
}

function MountFields({ b, which, label }: { b: Block; which: string; label: string }) {
  const project = useApp((s) => s.project), names = useApp((s) => s.compiled.names), along = useApp((s) => s.compiled.along[b.id]);
  const m = mountAt(b, which), spec = SPECS[b.type], hosts = project.blocks.filter((x) => x.id !== b.id && spec.mountsOn.includes(x.type));
  const host = project.blocks.find((x) => x.id === m?.on), ground = m?.on === "ground", loop = which === "to" && isLoop(b), wire = b.type === "wire";
  const pick = (on: string) => edit((p) => {
    if (!on) return putMount(p, b.id, which, undefined, wire && which === "to" ? { setBy: undefined } : {});
    const to = p.blocks.find((x) => x.id === on), at = !to ? undefined : on === b.id ? "near" : to.type === "mast" || to.type === "anchor" ? "top" : to.type === "feedline" ? "0.3 m" : to.type === "boom" ? "center" : endIds(to)[0];
    // A wire tied to a conductor, or radials on a metal mast, are usually meant to be connected to it. A loop is fed at its start or closed there.
    const bonded = on === b.id ? b.fed === true : !!to && conducts(to) && (wire || b.type === "radials" || b.type === "counterpoise") && to.type !== "boom";
    return putMount(p, b.id, which, { on, ...(at ? { at } : {}), ...(bonded ? { bonded } : {}) }, wire && which === "to" ? { setBy: "supports" } : {});
  });
  const change = (patch: Partial<Mount>) => (p: Project) => { const q = p.blocks.find((x) => x.id === b.id)!; return putMount(p, b.id, which, JSON.parse(JSON.stringify({ ...mountAt(q, which), ...patch })) as Mount); };
  const offset = (i: number, t: string) => { const o = [...(m?.offset ?? ["0 m", "0 m", "0 m"])] as [string, string, string]; o[i] = t || "0 m"; return change({ offset: o }); };
  const bad = (p: Project) => { const c = compile(p, { ground: groundOf(p), designMHz: designMHz(p) }).issues.find((i) => i.code === "bad-value" && i.block === b.id && (i.prop === which || i.prop === "turn")); return c ? c.message.slice(c.message.indexOf(": ") + 2) : null; };
  const turns = which === "mount" && b.type === "element" && !!host && !isUpright(b), canBond = !!host && !loop && conducts(host) && conducts(b);
  const options: [string, string][] = [["", which === "to" ? "Nothing (free end)" : which.startsWith("via") ? "Remove this bend" : "Nothing yet"], ...(spec.mountsOn.includes("ground") ? [["ground", "The ground"] as [string, string]] : []),
    ...(which === "to" && ((b.via?.length ?? 0) > 1 || loop) ? [[b.id, "Its own start (a closed loop)"] as [string, string]] : []), ...hosts.map((h): [string, string] => [h.id, names[h.id] ?? h.id])];
  return (
    <>
      <Choice label={label} value={m?.on ?? ""} onPick={pick} options={options} />
      {host && !loop && <Field label={host.type === "feedline" ? "Distance from antenna end" : "Position on it"} kind="place" value={m?.at ?? ""} computed={which === "mount" ? along : undefined} places={placesOn(host)} put={(p, t) => change({ at: t || undefined })(p)} check={bad} />}
      {canBond && <Choice label="Electrically" value={String(m?.bonded === true)} options={[["true", "Connected to it"], ["false", "Insulated from it"]]} onPick={(v) => edit(change({ bonded: v === "true" ? true : undefined }))} />}
      {loop && <Choice label="At the start" value={String(m?.bonded === true)} options={[["false", "Open, as a feedpoint"], ["true", "Joined"]]} onPick={(v) => edit(change({ bonded: v === "true" ? true : undefined }))} />}
      {turns && <Field label={host!.type === "boom" ? "Rolled by" : "Broadside toward"} kind="angle" value={m?.turn ?? "0 deg"} put={(p, t) => change({ turn: t || undefined })(p)} check={bad} help={host!.type === "boom" ? "90° makes it vertical." : "Compass bearing: 0° is north, 90° is east."} />}
      {ground && (b.type === "element" ? ["North", "West", "Height of base"] : wire ? ["North", "West", "Height"] : ["North", "West"]).map((l, i) => (
        <Field key={l} label={l} kind="length" value={m?.offset?.[i] ?? "0 m"} put={(p, t) => offset(i, t)(p)} check={bad} />))}
    </>
  );
}

/** Corners of a wire, each at a support or on another conductor. */
function Bends({ b }: { b: Block }) {
  const add = () => edit((p) => {
    const used = new Set(tiesOf(b).map((t) => t.mount.on)), next = p.blocks.find((x) => (x.type === "mast" || x.type === "anchor") && !used.has(x.id));
    // Halfway along the last stretch, where it changes nothing until it is moved.
    const [y, z] = useApp.getState().compiled.rails[b.id]?.points.slice(-2) ?? [[0, 0, 5], [10, 0, 5]], middle = [0, 1, 2].map((i) => toInput((y[i] + z[i]) / 2, "length", units())) as [string, string, string];
    return updateBlock(p, b.id, { via: [...(b.via ?? []), next ? { on: next.id, at: "top" } : { on: "ground", offset: middle }] });
  });
  return <>{(b.via ?? []).map((_, i) => <MountFields key={i} b={b} which={`via${i}`} label={`Bend ${i + 1}, at`} />)}
    <div className="actions"><button onClick={add} disabled={(b.via?.length ?? 0) >= 40}>Add a bend</button></div></>;
}

/** Every connector with its two terminals, and every single terminal, with what each is connected to. */
function Connections({ b }: { b: Block }) {
  const project = useApp((s) => s.project), names = useApp((s) => s.compiled.names), terms = shownTerminals(b, project);
  if (!terms.length) return null;
  const named = (q: Block) => names[q.id] ?? q.id, find = (ref: string) => { const q = project.blocks.find((x) => ref.startsWith(`${x.id}.`)); return { q, t: q && terminalsOf(q, project).find((x) => x.ref === ref) }; };
  const label = (ref: string) => { const { q, t } = find(ref); return q && t ? `${named(q)}, ${t.spec.label.toLowerCase()}` : ref; };
  const plugLabel = (ref: string) => { const { q, t } = find(`${ref}.pin`), arm = find(ref.replace(/feedpoint$/, "arm1")), s = t ?? arm.t, on = q ?? arm.q; return on && s ? `${named(on)}, ${s.spec.plug!.label.toLowerCase()}` : ref; };
  const others = project.blocks.filter((q) => q.id !== b.id), plugsOf = (q: Block) => [...new Set(terminalsOf(q, project).flatMap((t) => t.spec.plug?.id ?? []))].filter((id) => plugOf(q, project, id)).map((id) => `${q.id}.${id}`);
  const linesAt = (ref: string) => project.wires.flatMap((w, i) => (w.includes(ref) ? [{ i, to: w[0] === ref ? w[1] : w[0] }] : []));
  const cut = (lines: number[]) => edit((p) => ({ ...p, wires: p.wires.filter((_, i) => !lines.includes(i)) }));
  const pick = (from: string, about: string, options: [string, string][], word = "Connect to…") => (
    <select aria-label={`Connect ${about} to`} value="" onChange={(e) => { const to = e.target.value; edit((p) => connect(p, from, to)); }}><option value="">{word}</option>{options.map(([ref, l]) => <option key={ref} value={ref}>{l}</option>)}</select>
  );
  const singles = (ref: string): [string, string][] => others.flatMap((q) => shownTerminals(q, project)).filter((t) => canConnect(project, ref, t.ref)).map((t) => [t.ref, label(t.ref)]);
  const row = (t: Terminal) => {
    const mine = linesAt(t.ref);
    return (
      <div key={t.ref} className="terminal"><span>{t.spec.plug ? t.spec.short : t.spec.label}{t.spec.required && !mine.length && <em> open</em>}</span>
        <ul>{mine.map(({ i, to }) => <li key={i}>{label(to)}<button aria-label={`Disconnect ${label(to)}`} title="Disconnect" onClick={() => cut([i])}>×</button></li>)}
          <li>{pick(t.ref, t.spec.label, singles(t.ref))}</li></ul>
      </div>
    );
  };
  return (
    <div className="connections"><h3>Connections</h3>
      {plugsOf(b).map((ref) => {
        const mine = plugOf(b, project, ref.slice(b.id.length + 1))!, first = linesAt(mine[0])[0], both = first ? cableAt(project, first.i) : [], whole = both.length === 2 && mine.every((t) => linesAt(t).length === 1);
        const open = mine.every((t) => !linesAt(t).length), title = terms.find((t) => t.ref === mine[0])!.spec.plug!.label;
        return (
          <div key={ref} className="plug-group"><h4>{title}{open && <em> open</em>}</h4>
            {whole ? <div className="terminal"><span>{terms.filter((t) => mine.includes(t.ref)).map((t) => t.spec.short).join(" and ")}</span><ul><li>{plugLabel(first.to.slice(0, first.to.lastIndexOf(".")))}<button aria-label={`Disconnect ${title}`} title="Disconnect both" onClick={() => cut(both)}>×</button></li></ul></div>
              : <>{open && <div className="terminal"><span>both</span><ul><li>{pick(ref, title, others.flatMap(plugsOf).map((r) => [r, plugLabel(r)]), "Connect both to…")}</li></ul></div>}{terms.filter((t) => mine.includes(t.ref)).map(row)}</>}
          </div>
        );
      })}
      {terms.filter((t) => !t.spec.plug).map(row)}
    </div>
  );
}

/** Which frequency to trim or match for. It is the marked frequency of the results, so the numbers shown always belong to it. */
function Target({ f, word, onBad }: { f: number; word: string; onBad: (bad: boolean) => void }) {
  const band = bandOf(useApp((s) => s.band)), region = useApp((s) => s.settings.region), [draft, setDraft] = useState<string | null>(null), [wrong, setWrong] = useState(false), id = useId();
  const mark = (bad: boolean) => { setWrong(bad); onBad(bad); };
  const pick = (to: number) => { setDraft(null); mark(false); if (Math.abs(to - f) > 1e-6) setFocus(to); };
  const take = () => {
    if (draft === null) return;
    const typed = frequencyIn(band, draft);
    if (typed === null) mark(true); else pick(typed);
  };
  const quick = [...sectionsOf(band, region).map((s) => ({ label: s.label, f: middleOf(s), about: `The middle of the ${s.label} section, ${mhz(s.from)} to ${mhz(s.to)} MHz` })), { label: "Mid-band", f: middleOf(band), about: `The middle of the ${band.label} band` }].sort((a, b) => a.f - b.f);
  return <>
    <div className="field"><label htmlFor={id}>{word} for, in MHz</label>
      <input id={id} value={draft ?? mhz(f)} inputMode="decimal" autoComplete="off" spellCheck={false} aria-invalid={wrong} aria-describedby={wrong ? `${id}h` : undefined}
        onChange={(e) => { setDraft(e.target.value); if (wrong) mark(false); }} onBlur={take}
        onKeyDown={(e) => { if (e.key === "Enter") take(); if (e.key === "Escape") { setDraft(null); mark(false); e.stopPropagation(); } }} />
      {wrong && <p id={`${id}h`} className="wrong">The {band.label} band goes from {mhz(band.from)} to {mhz(band.to)} MHz. Other bands are at the top of the window.</p>}
    </div>
    <div className="quick" role="group" aria-label={`Frequencies to ${word.toLowerCase()} for`}>{quick.map((q) => <button key={q.label} title={q.about} aria-pressed={Math.abs(q.f - f) < 1e-5} onClick={() => pick(q.f)}>{q.label}<small>{mhz(q.f)}</small></button>)}</div>
  </>;
}

interface Found { changes: { block: string; props: Record<string, string> }[]; swr: number; before: number }

/** A button that looks for better values, and says what it changed. */
function Finder({ word, button, already, find }: { word: string; button: (f: string) => string; already: string; find: () => Promise<Found | null> }) {
  const [state, setState] = useState<string | null>(null), [bad, setBad] = useState(false), ready = useApp((s) => s.engine?.ok && s.compiled.ok), project = useApp((s) => s.project);
  const f = useApp((s) => s.focus ?? middleOf(bandOf(s.band)));
  const about = useRef<{ project: Project; f: number } | null>(null); // the message holds for this version of the project, at this frequency
  useEffect(() => { if (about.current?.project !== project || about.current.f !== f) setState((t) => (t === "Working…" ? t : null)); }, [project, f]);
  const run = async () => {
    setState("Working…");
    const now = () => { const s = useApp.getState(); return { project: s.project, f: s.focus ?? middleOf(bandOf(s.band)) }; }, at = now(), names = useApp.getState().compiled.names;
    try {
      const r = await find(), then = now();
      if (then.project !== at.project || then.f !== at.f) { setState(null); return; }
      about.current = at;
      if (!r) { setState("Nothing nearby gives an answer."); return; }
      const news = r.changes.map((c) => ({ ...c, b: at.project.blocks.find((x) => x.id === c.block)! })).map((c) => ({ ...c, props: Object.entries(c.props).filter(([k, v]) => propText(c.b, k) !== v) })).filter((c) => c.props.length);
      if (!news.length || r.swr >= r.before - 0.005) { setState(`${already}: SWR ${swrText(r.before)} at ${mhz(at.f)} MHz.`); return; }
      edit((p) => r.changes.reduce((q, c) => updateBlock(q, c.block, c.props), p));
      about.current = now();
      const alone = news.length === 1 && news[0].props.length === 1;
      const said = alone ? news[0].props[0][1] : news.map((c) => `${news.length > 1 ? `${names[c.block] ?? c.block}: ` : ""}${c.props.map(([k, v]) => { const s = propSpec(c.b, k)!; return `${s.label.toLowerCase()} ${s.choices?.find(([id]) => id === v)?.[1].toLowerCase() ?? v}`; }).join(", ")}`).join(". ");
      setState(`Set to ${said}. SWR ${swrText(r.swr)} at ${mhz(at.f)} MHz, was ${swrText(r.before)}.${r.swr > 1.5 ? " It can't get closer than this." : ""}`);
    } catch (e) { setState(e instanceof Error ? e.message : String(e)); }
  };
  return <div className="trim"><Target f={f} word={word} onBad={setBad} />
    <button className="go" disabled={!ready || bad || state === "Working…"} onClick={() => void run()}>{button(mhz(f))}</button>{state && <p className="help" role="status">{state}</p>}</div>;
}

function Trim({ b }: { b: Block }) {
  const project = useApp((s) => s.project);
  const feeds = b.type === "element" ? isDriven(b, project) : b.type === "wire" && wireInputs(b).includes("length") && project.wires.some((w) => w.some((t) => t.startsWith(`${b.id}.`)));
  if (!feeds) return null;
  return <Finder word="Trim" button={(f) => `Trim length for lowest SWR at ${f} MHz`} already="The length is already the best nearby"
    find={async () => { const r = await trim(b.id, "length"); return r && { changes: [{ block: b.id, props: { length: r.value } }], swr: r.swr, before: r.before }; }} />;
}

/** Gamma matches, hairpins, stubs, and L networks have values that only a search can find. */
function MatchIt({ b }: { b: Block }) {
  const project = useApp((s) => s.project);
  if (!["gamma", "stub", "network"].includes(b.type) || !project.wires.some((w) => w.some((t) => t.startsWith(`${b.id}.`)))) return null;
  return <Finder word="Match" button={(f) => `Match it at ${f} MHz`} already="It is already as good as it gets" find={() => match(b.id)} />;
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
        <MatchIt b={b} />
        {b.type === "wire" ? <><h3>Tied to</h3><MountFields b={b} which="from" label="Near end" /><Bends b={b} /><MountFields b={b} which="to" label="Far end" /></>
          : spec.mountsOn.length > 0 && b.type !== "transformer" && <><h3>Mounted</h3><MountFields b={b} which="mount" label="On" /></>}
        <Connections b={b} />
        {place && <p className="help">{spec.family === "feed" ? "Connected at" : "Placed at"} {format(place[2], "length", system)} above ground, {format(Math.hypot(place[0], place[1]), "length", system)} from the center. In formulas, call it <code>{b.id}</code>.</p>}
        <div className="actions">{b.type !== "radio" && <button onClick={duplicateSelection}>Duplicate</button>}<button className="danger" onClick={deleteSelection}>Remove</button></div>
      </div>
    </section>
  );
}
