import { useEffect, useId, useMemo, useRef, useState } from "react";
import { dishBeam, fitHorn, hornBeam, waveOf } from "@app/analysis/aperture";
import {
  type Block, blockNames, cableAt, canConnect, canMatch, chokeFor, chokeImpedance, chokeSpec, coilBySize, coilFor, compile, conducts, connect, endIds, evaluate, feedPlace, format, INCH, isDriven, isLoop, isPost, isUpright, type Kind, type Mount, placeFrom, placeName, plainUnits, plugOf, prettyUnits, type Project, propSpec, type PropSpec,
  propText, setByOf, shownTerminals, SPECS, swapSides, type Terminal, terminalsOf, tiesOf, toInput, turnsFor, updateBlock, usualPlace, wireInputs, wireSetBy, withUnit,
} from "@app/core";
import { bandFor, bandOf, CABLES, cableOf, choose, designMHz, freeEnd, frequencyIn, groundOf, hornIssues, mhz, middleOf, sectionsOf } from "@app/parts";
import { shown } from "../commands.ts";
import { web } from "../platform.ts";
import { deleteSelection, duplicateSelection, niceStep, swrText } from "../diagram/Diagram.tsx";
import { match, trim } from "../solver.ts";
import { beginGesture, edit, endGesture, setBand, setFocus, units, useApp } from "../store.ts";

/** What is wrong with a project after a change to one field, if that field is to blame. */
function complaint(p: Project, block: string, ...props: string[]): string | null {
  const c = compile(p, { ground: groundOf(p), designMHz: designMHz(p), units: units() });
  const i = c.issues.find((x) => x.code === "bad-value" && x.block === block && props.includes(x.prop ?? ""));
  return i ? i.message.slice(i.message.indexOf(": ") + 2) : null;
}

/** Goes from the settings of a part back to the part in the drawing. */
function leave(e: React.KeyboardEvent, id: string) {
  const part = document.querySelector<SVGElement>(`.diagram [data-block="${CSS.escape(id)}"][tabindex]`);
  if (!part) return;
  e.stopPropagation();
  part.focus();
}

/**
 * A text field that applies what is typed after a short pause, as long as it makes sense. What doesn't stays in the field with
 * an explanation, and never reaches the project.
 */
function Field({ label, value, kind, help, computed, step, put, check, places, empty }: {
  label: string; value: string; kind: Kind | "place" | "text"; help?: string; computed?: number; step?: number; places?: string[]; empty?: string;
  put: (p: Project, text: string) => Project; check: (p: Project) => string | null;
}) {
  const [draft, setDraft] = useState<string | null>(null), [error, setError] = useState<string | null>(null), timer = useRef(0), id = useId();
  const system = useApp((s) => s.settings.units), text = draft ?? (kind === "text" ? value : (kind === "place" ? placeName(value) : undefined) ?? prettyUnits(value));
  const real: Kind = kind === "place" ? "length" : kind === "text" ? "number" : kind;
  const apply = (t: string) => {
    clearTimeout(timer.current);
    const full = kind === "text" ? t : withUnit(plainUnits(kind === "place" ? placeFrom(t) : t), real, units());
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
  const shows = kind !== "place" && kind !== "text" && computed !== undefined && !plain ? format(computed, real, system).replace(/^-/, "−") : null;
  const input = (
      <input id={id} value={text} placeholder={empty} title={help} data-draft={draft === null ? undefined : ""} spellCheck={false} autoComplete="off" aria-invalid={!!error} aria-describedby={error ? `${id}h` : undefined}
        onChange={(e) => { const t = e.target.value; setDraft(t); clearTimeout(timer.current); timer.current = window.setTimeout(() => latest.current(t), 350); }}
        onBlur={() => { if (draft !== null && apply(draft)) setDraft(null); endGesture(); }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && draft !== null && apply(draft)) { setDraft(null); endGesture(); }
          if (e.key === "Escape" && (draft !== null || useApp.getState().gesture)) { clearTimeout(timer.current); setDraft(null); setError(null); endGesture(false); e.stopPropagation(); }
          if ((e.key === "ArrowUp" || e.key === "ArrowDown") && computed !== undefined && step && !places) {
            e.preventDefault();
            const v = Math.round(computed / step + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1)) * step;
            if (apply(toInput(v, real, system))) setDraft(null);
          }
        }} />
  );
  return (
    <div className={`field${kind === "text" ? " roomy" : ""}`}>
      <label htmlFor={id} title={help}>{label}</label>
      {places?.length ? <span className="combo">{input}<select aria-label={`Usual places for ${label.toLowerCase()}`} value={places.includes(value) ? value : ""}
        onChange={(e) => { if (apply(e.target.value)) setDraft(null); endGesture(); }}>{!places.includes(value) && <option value="" hidden />}{places.map((p) => <option key={p} value={p}>{placeName(p) ?? p}</option>)}</select></span> : input}
      {shows && !error && !(value === "" && shows === empty) && <span className="comes-to">= {shows}</span>}
      {error && <p id={`${id}h`} role="alert" className="wrong">{error}</p>}
    </div>
  );
}

/** For the mouse, its tooltip is on its name only. On the list itself, it would come back after a choice and cover what is below. */
function Choice({ label, value, options, onPick, help }: { label: string; value: string; options: [string, string][]; onPick: (v: string) => void; help?: string }) {
  const id = useId();
  return (
    <div className="field"><label htmlFor={id} title={help}>{label}</label>
      <select id={id} value={value} aria-description={help} onChange={(e) => onPick(e.target.value)}>{!options.some(([v]) => v === value) && <option value={value}>{value || "–"}</option>}{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
    </div>
  );
}

/** A value that follows from others, and can't be typed. */
function Computed({ label, value, from }: { label: string; value: string; from: string }) {
  const id = useId();
  return <div className="field"><label htmlFor={id} title={from}>{label}</label><output id={id} title={from} aria-live="off">{value.replace(/^-/, "−")}</output></div>;
}

/** Places with a name on something that carries other parts. */
const placesOn = (host: Block): string[] => (isPost(host.type) ? ["top", "base"] : host.type === "feedline" ? [] : host.type === "boom" ? ["start", "center", "end"] : host.type === "dish" ? ["focus"]
  : [endIds(host)[0], "center", ...(host.via ?? []).map((_, i) => `bend ${i + 1}`), endIds(host)[1]]);
/** The usual ones for a setting of a part itself. A third of the way is where an off-center-fed dipole has its feedpoint. */
const placesFor = (b: Block): string[] => (b.type === "boom" ? ["start", "center", "end"] : b.type === "wire" ? ["center", "33%"] : isUpright(b) ? ["base", "center", "33%"] : ["center", "33%", "end1", "end2"]);

/** What the turns of a choke amount to, at the frequency that is shown. */
function Choking({ b, label }: { b: Block; label: string }) {
  const values = useApp((s) => s.compiled.values), band = useApp((s) => s.band), f = useApp((s) => s.focus) ?? middleOf(bandOf(band));
  const spec = chokeSpec(b, (key) => values[`${b.id}.${key}`] ?? NaN), z = spec && chokeImpedance(spec, f), size = z ? Math.hypot(z.re, z.im) : NaN, ohms = (v: number) => format(+v.toPrecision(2), "resistance");
  return <Computed label={label} value={z && Number.isFinite(size) ? `${ohms(size)} at ${format(f, "frequency")}` : "–"}
    from={`Computed from ${spec?.kind === "winding" ? "the turns and the size of the coil" : "the core, the ferrite, and the turns"}. ${z && Number.isFinite(size) ? `${ohms(z.re)} of it is resistance. ` : ""}Measured chokes are mostly within a third of this.`} />;
}

function Prop({ b, s }: { b: Block; s: PropSpec }) {
  const values = useApp((st) => st.compiled.values), set = (v: unknown) => edit((p) => updateBlock(p, b.id, { [s.key]: v }));
  if (s.kind === "flag") return <Choice label={s.label} value={propText(b, s.key)} options={s.choices!} onPick={(v) => edit((p) => choose(p, b.id, s.key, v === "true", units()))} help={s.help} />;
  if (s.kind === "choice") {
    if (s.key === "setBy" && b.type === "choke") return <Choice label={s.label} value={propText(b, s.key)} options={s.choices!} help={s.help}
      onPick={(v) => edit((p) => { const c = chokeFor(p.bands.map((id) => middleOf(bandOf(id)))); return updateBlock(p, b.id, { setBy: v, ...(v === "core" && b.turns === undefined ? { core: c.core, ferrite: c.ferrite, turns: String(c.turns), cores: String(c.cores) } : {}) }); })} />;
    if (s.key === "setBy" && b.type !== "wire") return <Choice label={s.label} value={propText(b, s.key)} options={s.choices!} onPick={(v) => edit((p) => rewind(p, b, v, values[`${b.id}.inductance`]))} help={s.help} />;
    if (s.key === "setBy") return <Choice label={s.label} value={setByOf(b)} options={wireSetBy(b)} onPick={(v) => edit((p) => freeze(p, b, v, values))} help={s.help} />;
    if (s.key === "cable") return <Choice label={s.label} value={propText(b, s.key)} options={CABLES.map((c) => [c.id, c.label])} onPick={(v) => edit((p) => updateBlock(p, b.id, { cable: v, ...(cableOf(v).coax || b.type !== "feedline" ? {} : { outside: "ignore" }) }))} />;
    if (s.key === "outside" && !cableOf(propText(b, "cable")).coax) return null;
    const value = s.key === "orientation" ? (isUpright(b) ? "upright" : "across") : propText(b, s.key);
    return <Choice label={s.label} value={value} options={s.choices ?? []} onPick={set} help={s.help} />;
  }
  const v = values[`${b.id}.${s.key}`];
  if (b.type === "wire" && ["length", "spacing", "endHeight", "slope"].includes(s.key) && !wireInputs(b).includes(s.key)) {
    if (b.via?.length && s.key !== "length") return null; // it doesn't run straight, so the others say little
    return <Computed label={s.label} value={format(v ?? NaN, s.kind as Kind, units())} from="Computed from the other values" />;
  }
  if (s.key === "impedance" && b.type === "choke" && propText(b, "setBy") !== "impedance") return <Choking b={b} label={s.label} />;
  if (s.key === "inductance" && coilBySize(b)) return <Computed label={s.label} value={v === undefined ? "–" : format(v, "inductance")} from="Computed from the turns and the size, for one layer." />;
  // What it is unless someone changes it, in the units of the person who reads it.
  const usual = b[s.key] === undefined && s.kind === "length" && v !== undefined && units() === "feet" && /^[\d.]+ (mm|cm|m)$/.test(propText(b, s.key)) ? toInput(v, "length", "feet") : propText(b, s.key);
  const step = s.whole ? 1 : s.kind === "length" && v ? niceStep(v, units()) : s.kind === "angle" ? Math.PI / 180 : undefined;
  const place = s.kind === "place";
  return <Field label={s.label} kind={s.kind as Kind | "place" | "text"} value={place && s.key === "feed" ? feedPlace(b) : usual} help={s.help} empty={typeof s.empty === "function" ? s.empty(b) : s.empty} computed={v} step={step}
    places={place ? placesFor(b) : undefined} put={(p, t) => updateBlock(p, b.id, { [s.key]: t || undefined })} check={(p) => complaint(p, b.id, s.key)} />;
}

/** Changing which values are fixed keeps the shape: what was computed becomes what is typed. */
function freeze(p: Project, b: Block, setBy: string, values: Record<string, number>): Project {
  const next = { ...b, setBy }, patch: Record<string, unknown> = { setBy };
  const kinds: Record<string, Kind> = { length: "length", spacing: "length", endHeight: "length", slope: "angle" };
  for (const k of wireInputs(next)) if (!wireInputs(b).includes(k) && Number.isFinite(values[`${b.id}.${k}`])) patch[k] = toInput(values[`${b.id}.${k}`], kinds[k], units());
  return updateBlock(p, b.id, patch);
}

/** A length in inches, to a quarter of one, or an eighth or a sixteenth if it is short. */
const inInches = (v: number) => { const n = v / INCH, parts = n > 1 ? 4 : n > 0.3 ? 8 : 16; return toInput((Math.max(1, Math.round(n * parts)) / parts) * INCH, "length", "feet"); };
/** The same coil, given by its inductance or by a size that someone could wind. */
function rewind(p: Project, b: Block, setBy: string, l = 1e-6): Project {
  if (setBy !== "size") return updateBlock(p, b.id, { setBy: undefined, inductance: toInput(+l.toPrecision(3), "inductance") });
  const c = coilFor(l), show = (v: number) => (units() === "feet" ? inInches(v) : `${+(v * 1000).toPrecision(3)} mm`), coilDiameter = show(c.diameter), coilLength = show(+c.length.toPrecision(2)), size = { diameter: evaluate(coilDiameter, "length"), length: evaluate(coilLength, "length"), wire: c.wire };
  return updateBlock(p, b.id, { setBy, turns: String(+turnsFor(l, size).toPrecision(3)), coilDiameter, coilLength, coilWire: c.gauge });
}

/** What holds a part at one of its ends, or at a bend: `mount`, `from`, `to`, or `via0` and up. */
const mountAt = (b: Block, key: string): Mount | undefined => tiesOf(b).find((t) => t.key === key)?.mount;
function putMount(p: Project, id: string, key: string, m: Mount | undefined, more: Record<string, unknown> = {}): Project {
  const i = /^via(\d+)$/.exec(key)?.[1], b = p.blocks.find((x) => x.id === id)!;
  if (i === undefined) return updateBlock(p, id, { [key]: m, ...more });
  const via = (b.via ?? []).flatMap((x, k) => (k !== Number(i) ? [x] : m ? [m] : []));
  return updateBlock(p, id, { via: via.length ? via : undefined, ...more });
}

/** Settings about how a part is held, shown with the support instead of further up. */
const MOUNTING = ["crosses", "gap"];

function MountFields({ b, which, label }: { b: Block; which: string; label: string }) {
  const project = useApp((s) => s.project), names = useApp((s) => s.compiled.names), along = useApp((s) => s.compiled.along[b.id]), place = useApp((s) => s.compiled.places[b.id]), shorter = useApp((s) => s.compiled.shorter[b.id]);
  const m = mountAt(b, which), spec = SPECS[b.type], hosts = project.blocks.filter((x) => x.id !== b.id && spec.mountsOn.includes(x.type));
  const host = project.blocks.find((x) => x.id === m?.on), ground = m?.on === "ground", loop = which === "to" && isLoop(b), wire = b.type === "wire";
  const pick = (on: string) => edit((p) => {
    if (!on) return wire && which === "to" ? freeEnd(p, b.id, units()) : putMount(p, b.id, which, undefined);
    const to = p.blocks.find((x) => x.id === on), at = !to ? undefined : on === b.id ? "near" : isPost(to.type) ? "top" : to.type === "feedline" ? (units() === "feet" ? "1 ft" : "0.3 m") : to.type === "boom" ? "center" : to.type === "dish" ? "focus" : endIds(to)[0];
    // A wire tied to a conductor, or radials on a metal mast, are usually meant to be connected to it. A loop is fed at its start or closed there.
    const bonded = on === b.id ? b.fed === true : !!to && conducts(to) && (wire || b.type === "radials" || b.type === "counterpoise") && to.type !== "boom";
    return putMount(p, b.id, which, { on, ...(at ? { at } : {}), ...(bonded ? { bonded } : {}) }, wire && which === "to" ? { setBy: "supports" } : {});
  });
  const change = (patch: Partial<Mount>) => (p: Project) => { const q = p.blocks.find((x) => x.id === b.id)!; return putMount(p, b.id, which, JSON.parse(JSON.stringify({ ...mountAt(q, which), ...patch })) as Mount); };
  const zero = toInput(0, "length", units()), offset = (i: number, t: string) => { const o = [...(m?.offset ?? [zero, zero, zero])] as [string, string, string]; o[i] = t || zero; return change({ offset: o }); };
  const bad = (p: Project) => complaint(p, b.id, which, "turn");
  const turns = which === "mount" && b.type === "element" && !!host && !isUpright(b), canBond = !!host && !loop && conducts(host) && conducts(b);
  const standing = ground && spec.mountsOn.length === 1; // a mast can't be anywhere else
  const options: [string, string][] = [["", which === "to" ? "Nothing (free end)" : which.startsWith("via") ? "Remove this bend" : "Nothing yet"], ...(spec.mountsOn.includes("ground") ? [["ground", "The ground"] as [string, string]] : []),
    ...(which === "to" && ((b.via?.length ?? 0) > 1 || loop) ? [[b.id, "Its start (loop)"] as [string, string]] : []), ...hosts.map((h): [string, string] => [h.id, names[h.id] ?? h.id])];
  return (
    <>
      {!standing && <Choice label={label} value={m?.on ?? ""} onPick={pick} options={options} />}
      {host && !loop && host.type !== "dish" && <Field label={host.type === "feedline" ? "Distance" : "Position on it"} help={host.type === "feedline" ? "Along the coax, from its antenna end." : "A place such as its center, a distance along it, or a percentage."} kind="place" value={m?.at ?? (host.type === "feedline" ? "" : usualPlace(host))} computed={which === "mount" ? along : undefined} places={placesOn(host)} put={(p, t) => change({ at: t || undefined })(p)} check={bad} />}
      {canBond && <Choice label="Electrically" value={String(m?.bonded === true)} options={[["true", "Connected to it"], ["false", "Insulated from it"]]} onPick={(v) => edit(change({ bonded: v === "true" ? true : undefined }))} />}
      {which === "mount" && spec.props.filter((s) => MOUNTING.includes(s.key) && s.when!(b, project)).map((s) => <Prop key={s.key} b={b} s={s} />)}
      {which === "mount" && shorter !== undefined && <Computed label="Boom effect" value={`${format(+shorter.toPrecision(2), "length", units())} shorter`} from="How much shorter the element acts on this boom. Computed from both diameters and the mounting." />}
      {loop && <Choice label="At the start" value={String(m?.bonded === true)} options={[["false", "Open (feedpoint)"], ["true", "Joined"]]} onPick={(v) => edit(change({ bonded: v === "true" ? true : undefined }))} />}
      {turns && <Field label={host!.type === "boom" ? "Rolled by" : "Broadside toward"} kind="angle" value={m?.turn ?? "0 deg"} put={(p, t) => change({ turn: t || undefined })(p)} check={bad} help={host!.type === "boom" ? "Turns it about the boom. 90° makes it vertical." : "Compass bearing: 0° is north, 90° is east."} />}
      {ground && (b.type === "element" ? ["North", "West", isUpright(b) ? "Height of base" : "Height"] : wire ? ["North", "West", "Height"] : ["North", "West"]).map((l, i) => (
        <Field key={l} label={l} help={["How far north it is. Negative numbers are to the south.", "How far west it is. Negative numbers are to the east."][i]} kind="length" value={m?.offset?.[i] ?? zero} put={(p, t) => offset(i, t)(p)} check={bad} />))}
      {which === "mount" && host && place && <Computed label="Height" value={format(place[2], "length", units())} from="Above the ground, computed from what it is mounted on" />}
    </>
  );
}

/** Corners of a wire, each at a support or on another conductor. */
function Bends({ b }: { b: Block }) {
  const add = () => edit((p) => {
    const used = new Set(tiesOf(b).map((t) => t.mount.on)), next = p.blocks.find((x) => isPost(x.type) && !used.has(x.id));
    // Halfway along the last stretch, where it changes nothing until it is moved.
    const [y, z] = useApp.getState().compiled.rails[b.id]?.points.slice(-2) ?? [[0, 0, 5], [10, 0, 5]], middle = [0, 1, 2].map((i) => toInput((y[i] + z[i]) / 2, "length", units())) as [string, string, string];
    return updateBlock(p, b.id, { via: [...(b.via ?? []), next ? { on: next.id, at: "top" } : { on: "ground", offset: middle }] });
  });
  return <>{(b.via ?? []).map((_, i) => <MountFields key={i} b={b} which={`via${i}`} label={`Bend ${i + 1}, at`} />)}
    <div className="actions"><button onClick={add} disabled={(b.via?.length ?? 0) >= 40}>Add a bend</button></div></>;
}

/** What people call a terminal, such as “Balun, hot, antenna side”, and a whole connector, such as “Balun, antenna side”. */
function terminalNames(project: Project, names: Record<string, string>) {
  const named = (q: Block) => names[q.id] ?? q.id, find = (ref: string) => { const q = project.blocks.find((x) => ref.startsWith(`${x.id}.`)); return { q, t: q && terminalsOf(q, project).find((x) => x.ref === ref) }; };
  return {
    label: (ref: string) => { const { q, t } = find(ref); return q && t ? `${named(q)}, ${t.spec.label.toLowerCase().replace(/ (\d)$/, "\u00a0$1")}` : ref; }, // the number of an arm stays beside it
    plugLabel: (ref: string) => { const { q, t } = find(`${ref}.pin`), arm = find(ref.replace(/feedpoint$/, "arm1")), s = t ?? arm.t, on = q ?? arm.q; return on && s ? `${named(on)}, ${s.spec.plug!.label.toLowerCase()}` : ref; },
  };
}
const capital = (t: string) => t[0].toUpperCase() + t.slice(1);

/** Every connector with its two terminals, and every single terminal, with what each is connected to. */
function Connections({ b }: { b: Block }) {
  const project = useApp((s) => s.project), names = useApp((s) => s.compiled.names), terms = shownTerminals(b, project), { label, plugLabel } = terminalNames(project, names);
  if (!terms.length) return null;
  const others = project.blocks.filter((q) => q.id !== b.id), plugsOf = (q: Block) => [...new Set(terminalsOf(q, project).flatMap((t) => t.spec.plug?.id ?? []))].filter((id) => plugOf(q, project, id)).map((id) => `${q.id}.${id}`);
  const linesAt = (ref: string) => project.wires.flatMap((w, i) => (w.includes(ref) ? [{ i, to: w[0] === ref ? w[1] : w[0] }] : []));
  const cut = (lines: number[]) => edit((p) => ({ ...p, wires: p.wires.filter((_, i) => !lines.includes(i)) }));
  const pick = (from: string, about: string, options: [string, string][], word = "Connect to…") => (
    <select aria-label={`Connect ${about} to`} value="" disabled={!options.length} onChange={(e) => { const to = e.target.value; edit((p) => connect(p, from, to)); }}><option value="">{options.length ? word : "Nothing to connect to"}</option>{options.map(([ref, l]) => <option key={ref} value={ref}>{l}</option>)}</select>
  );
  const singles = (ref: string): [string, string][] => others.flatMap((q) => shownTerminals(q, project)).filter((t) => canConnect(project, ref, t.ref)).map((t) => [t.ref, label(t.ref)]);
  /** `quiet` when the whole connector already says that it is open. */
  const row = (t: Terminal, quiet = false) => {
    const mine = linesAt(t.ref);
    return (
      <div key={t.ref} className="terminal"><span>{t.spec.plug ? capital(t.spec.short) : t.spec.label}{t.spec.required && !mine.length && !quiet && <em> open</em>}</span>
        <ul>{mine.map(({ i, to }) => <li key={i}>{label(to)}<button aria-label={`Disconnect ${label(to)}`} title="Disconnect" onClick={() => cut([i])}>×</button></li>)}
          <li>{pick(t.ref, t.spec.label, singles(t.ref))}</li></ul>
      </div>
    );
  };
  return (
    <div className="connections"><h3>Connections</h3>
      {plugsOf(b).map((ref) => {
        const mine = plugOf(b, project, ref.slice(b.id.length + 1))!, first = linesAt(mine[0])[0], both = first ? cableAt(project, first.i) : [], whole = both.length === 2 && mine.every((t) => linesAt(t).length === 1);
        const open = mine.every((t) => !linesAt(t).length), title = terms.find((t) => t.ref === mine[0])!.spec.plug!.label, two = terms.filter((t) => mine.includes(t.ref)).map((t) => t.spec.short).join(" and ");
        return (
          <div key={ref} className="plug-group"><h4>{title}{open ? <em> open</em> : <button className="link" aria-label={`Swap ${two} of ${title}`} title={`Swap what ${two} are connected to`} onClick={() => edit((p) => swapSides(p, ref))}>Swap</button>}</h4>
            {whole ? <div className="terminal"><span>{capital(two)}</span><ul><li>{plugLabel(first.to.slice(0, first.to.lastIndexOf(".")))}<button aria-label={`Disconnect ${title}`} title="Disconnect both" onClick={() => cut(both)}>×</button></li></ul></div>
              : <>{open && <div className="terminal"><span>Both</span><ul><li>{pick(ref, title, others.flatMap(plugsOf).filter((r) => canConnect(project, ref, r)).map((r) => [r, plugLabel(r)]), "Connect both to…")}</li></ul></div>}{terms.filter((t) => mine.includes(t.ref)).map((t) => row(t, open))}</>}
          </div>
        );
      })}
      {terms.filter((t) => !t.spec.plug).map((t) => row(t))}
    </div>
  );
}

/**
 * Which frequency to trim or match a part for: the marked one of the results. For one of several dipoles on other bands than the one shown, it is the
 * middle of its own band, and that band is selected as soon as it is used. So the numbers shown always belong to it.
 */
function useTarget(b: Block) {
  const [typed, setTyped] = useState<string | null>(null); // the band of a typed frequency, for as long as it is selected
  const band = useApp((s) => (typed === s.band ? s.band : bandFor(s.project, b.id, s.compiled.values, s.band)));
  const f = useApp((s) => (s.band === band ? s.focus : undefined) ?? middleOf(bandOf(band)));
  const go = (to: string, at: number) => { setTyped(to); setBand(to); if (Math.abs(at - (useApp.getState().focus ?? middleOf(bandOf(to)))) > 1e-6) setFocus(at); };
  return { band, f, go };
}

/** The frequency as a field, and buttons for the middle of the band and of its sections. */
function Target({ at: { band: own, f, go }, word, onBad }: { at: ReturnType<typeof useTarget>; word: string; onBad: (bad: boolean) => void }) {
  const band = bandOf(own), bands = useApp((s) => s.project.bands), region = useApp((s) => s.settings.region), [draft, setDraft] = useState<string | null>(null), [wrong, setWrong] = useState(false), id = useId();
  const mark = (bad: boolean) => { setWrong(bad); onBad(bad); };
  const pick = (to: string, at: number) => { setDraft(null); mark(false); go(to, at); };
  const take = () => {
    if (draft === null) return;
    const to = [own, ...bands].find((x) => frequencyIn(bandOf(x), draft) !== null);
    if (to) pick(to, frequencyIn(bandOf(to), draft)!); else mark(true);
  };
  const quick = [...sectionsOf(band, region).map((s) => ({ label: s.label, f: middleOf(s), about: `The middle of the ${s.label.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())} section, ${mhz(s.from)} to ${mhz(s.to)} MHz` })), { label: "Mid-band", f: middleOf(band), about: `The middle of the ${band.label} band` }].sort((a, b) => a.f - b.f);
  return <>
    <div className="field"><label htmlFor={id}>{word} for</label>
      <input id={id} value={draft ?? `${mhz(f)} MHz`} data-draft={draft === null ? undefined : ""} autoComplete="off" spellCheck={false} aria-invalid={wrong} aria-describedby={wrong ? `${id}h` : undefined}
        onChange={(e) => { setDraft(e.target.value); if (wrong) mark(false); }} onBlur={take}
        onKeyDown={(e) => { if (e.key === "Enter") take(); if (e.key === "Escape" && draft !== null) { setDraft(null); mark(false); e.stopPropagation(); } }} />
      {wrong && <p id={`${id}h`} role="alert" className="wrong">The {band.label} band goes from {mhz(band.from)} to {mhz(band.to)} MHz. Other bands are at the top of the window.</p>}
    </div>
    <div className="quick" role="group" aria-label={`Frequencies to ${word.toLowerCase()} for`}>{quick.map((q) => <button key={q.label} title={q.about} aria-pressed={Math.abs(q.f - f) < 1e-5} onClick={() => pick(own, q.f)}>{q.label}<small>{mhz(q.f)}</small></button>)}</div>
  </>;
}

interface Found { changes: { block: string; props: Record<string, string> }[]; swr: number; before: number; resonant?: boolean }

/** A button that looks for better values, and says what it changed. */
function Finder({ b, word, button, already, find }: { b: Block; word: string; button: (f: string) => string; already: string; find: () => Promise<Found | null> }) {
  const [state, setState] = useState<string | null>(null), [bad, setBad] = useState(false), project = useApp((s) => s.project);
  const unavailable = web ? "Calculations aren't running." : "This needs an engine. Choose one at the top of the window.";
  const missing = useApp((s) => (s.engine?.id === "manual" ? "Choose a built-in engine to calculate changes." : !s.engine?.ok ? unavailable : !s.compiled.ok ? "First fix the problems below the block diagram." : null));
  const target = useTarget(b), f = target.f;
  const about = useRef<{ project: Project; f: number } | null>(null); // the message holds for this version of the project, at this frequency
  useEffect(() => { if (about.current?.project !== project || about.current.f !== f) setState((t) => (t === "Working…" ? t : null)); }, [project, f]);
  const run = async () => {
    setState("Working…");
    target.go(target.band, f);
    const now = () => { const s = useApp.getState(); return { project: s.project, f: s.focus ?? middleOf(bandOf(s.band)) }; }, at = now(), names = useApp.getState().compiled.names;
    try {
      const r = await find(), then = now();
      if (then.project !== at.project || then.f !== at.f) { setState(null); return; }
      about.current = at;
      if (!r) { setState("No solution found."); return; }
      const news = r.changes.map((c) => ({ ...c, b: at.project.blocks.find((x) => x.id === c.block)! })).map((c) => ({ ...c, props: Object.entries(c.props).filter(([k, v]) => propText(c.b, k) !== v) })).filter((c) => c.props.length);
      if (!news.length || (!r.resonant && r.swr >= r.before - 0.005)) { setState(r.resonant ? `Already resonant at ${mhz(at.f)} MHz.` : `${already}: SWR ${swrText(r.before)} at ${mhz(at.f)} MHz.`); return; }
      edit((p) => r.changes.reduce((q, c) => updateBlock(q, c.block, c.props), p));
      about.current = now();
      const same = news.every((c) => JSON.stringify(c.props) === JSON.stringify(news[0].props)), alone = same && news[0].props.length === 1; // coils on both sides of an element
      const said = alone ? `${news[0].props[0][1]}${news[0].props[0][0] === "turns" ? " turns" : ""}` : news.map((c) => `${news.length > 1 ? `${names[c.block] ?? c.block}: ` : ""}${c.props.map(([k, v]) => { const s = propSpec(c.b, k)!; return `${s.label.toLowerCase()} ${s.choices?.find(([id]) => id === v)?.[1].toLowerCase() ?? v}`; }).join(", ")}`).join(". ");
      if (r.resonant) { setState(`${news.length > 1 ? "Both set" : "Set"} to ${prettyUnits(said)}. Resonant at ${mhz(at.f)} MHz.`); return; }
      setState(`${alone && news.length > 1 ? "Both set" : "Set"} to ${prettyUnits(said)}. SWR ${swrText(r.swr)} at ${mhz(at.f)} MHz, was ${swrText(r.before)}.`);
    } catch (e) { setState(e instanceof Error ? e.message : String(e)); }
  };
  return <div className="trim"><Target at={target} word={word} onBad={setBad} />
    <button disabled={!!missing || bad || state === "Working…"} onClick={() => void run()}>{button(mhz(f))}</button><p className="help" role="status">{missing ?? state}</p></div>;
}

function Trim({ b }: { b: Block }) {
  const project = useApp((s) => s.project);
  const feeds = b.type === "element" ? isDriven(b, project) : b.type === "wire" && wireInputs(b).includes("length") && project.wires.some((w) => w.some((t) => t.startsWith(`${b.id}.`)));
  if (!feeds) return null;
  return <Finder b={b} word="Trim" button={(f) => `Trim length for lowest SWR at ${f} MHz`} already="Already at the lowest SWR"
    find={async () => { const r = await trim(b.id, "length"); return r && { changes: [{ block: b.id, props: { length: r.value } }], swr: r.swr, before: r.before }; }} />;
}

/** Coils, capacitors, traps, and linear loading that make the antenna resonant. */
function Tune({ b }: { b: Block }) {
  const project = useApp((s) => s.project), kind = propText(b, "kind");
  if (!canMatch(project, b)) return null;
  const what = kind === "linear" ? "length" : kind !== "coil" ? "capacitance" : coilBySize(b) ? "turns" : "inductance";
  return <Finder b={b} word="Tune" button={(f) => `Find ${what} for ${f} MHz`} already="Already at the lowest SWR" find={() => match(b.id)} />;
}

/** Matching parts have values that only a search can find. */
function MatchIt({ b }: { b: Block }) {
  const project = useApp((s) => s.project);
  if (b.type === "load") return <Tune b={b} />;
  if (!["gamma", "stub", "network", "transformer"].includes(b.type) || !project.wires.some((w) => w.some((t) => t.startsWith(`${b.id}.`)))) return null;
  return <Finder b={b} word="Match" button={(f) => `Match it at ${f} MHz`} already="Already at the lowest SWR" find={() => match(b.id)} />;
}

/** What a dish and its feed do by themselves, at the marked frequency, and the best size of the feed. */
function Aperture({ b }: { b: Block }) {
  const compiled = useApp((s) => s.compiled), band = useApp((s) => s.band), f = useApp((s) => s.focus) ?? middleOf(bandOf(band)), [done, setDone] = useState<{ compiled: typeof compiled | null; text: string } | null>(null);
  const a = compiled.aperture, mine = !!a && (a.horn === b.id || a.dish === b.id), wave = waveOf(f);
  const figures = useMemo(() => (!a || !mine || hornIssues(compiled, band).some((i) => i.level === "error") ? null : { horn: hornBeam(a.feed, wave), dish: a.reflector && dishBeam(a.reflector, a.feed, wave) }), [a, mine, compiled, band, wave]);
  useEffect(() => { setDone((d) => (d && !d.compiled ? { ...d, compiled } : d?.compiled === compiled ? d : null)); }, [compiled]); // it holds for this version only
  if (!a || !mine || !figures) return null;
  const share = (v: number) => `${(v * 100).toFixed(0)}%`, dBi = (v: number) => `${(10 * Math.log10(v)).toFixed(1)} dBi`, { dish, horn } = figures, at = `at ${mhz(f)} MHz`;
  const fit = () => {
    const best = fitHorn(a.reflector!, a.feed, wave), show = (v: number) => toInput(+v.toPrecision(3), "length", units()), set: Record<string, string> = {};
    if (best.kind === "known") set.beam = toInput(+best.beam.toPrecision(3), "angle");
    else { if (best.kind === "round") set.diameter = show(best.diameter); else { set.width = show(best.width); set.height = show(best.height); } set.flare = show(best.flare); }
    const now = dishBeam(a.reflector!, best, wave).efficiency;
    if (now < dish!.efficiency + 0.002) { setDone({ compiled, text: `Already the best size: efficiency ${share(dish!.efficiency)} ${at}.` }); return; }
    setDone({ compiled: null, text: `Efficiency ${share(now)} ${at}, was ${share(dish!.efficiency)}.` });
    edit((p) => updateBlock(p, b.id, set));
  };
  if (b.type === "horn") return <>
    <Computed label="Its own gain" value={dBi(horn.gain)} from={`Of the feedhorn by itself, without a dish, ${at}. Computed from the size of its opening.`} />
    {dish && <div className="trim"><button onClick={fit}>Fit to the dish at {mhz(f)} MHz</button><p className="help" role="status">{done?.text}</p></div>}
  </>;
  return dish ? <>
    <Computed label="Efficiency" value={share(dish.efficiency)} from={`Gain compared to an ideal dish of this diameter, ${at}. ${share(dish.spill)} of the power misses the dish. Struts and losses in the feedhorn aren't included.`} />
    <Computed label="Edge taper" value={`${dish.taper.toFixed(1)} dB`} from={`How much weaker the field of the feedhorn is at the edge of the dish than in its middle, ${at}.`} />
  </> : null;
}

/** A selected line between two terminals, or a cable between two connectors. */
function Line({ index }: { index: number }) {
  const project = useApp((s) => s.project), names = useApp((s) => s.compiled.names), ends = project.wires[index];
  if (!ends) return null;
  const { label, plugLabel } = terminalNames(project, names), whole = cableAt(project, index).length === 2;
  return <div className="fields">{ends.map((ref, i) => <Computed key={i} label={i ? "To" : "From"} value={whole ? plugLabel(ref.slice(0, ref.lastIndexOf("."))) : label(ref)} from="A connection, modeled without length." />)}</div>;
}

export function Inspector() {
  const b = useApp((s) => s.project.blocks.find((x) => x.id === s.selected)), names = useApp((s) => s.compiled.names), line = useApp((s) => s.line);
  const drop = <button className="link danger" title={`Delete (${shown("Delete")})`} onClick={deleteSelection}>Delete</button>;
  if (!b) {
    return <section className="inspector" aria-label={line === null ? "Selected part" : "Selected line"}><h2>{line === null ? "Selected part" : <>Selected line<span className="grow" />{drop}</>}</h2>
      {line === null ? <div className="empty"><p>Select a part to see its settings.</p></div> : <Line index={line} />}</section>;
  }
  const { project, compiled } = useApp.getState(), spec = SPECS[b.type], name = names[b.id] ?? b.id;
  /** What it is, for a part whose own name may not say so. */
  const what = b.name ? blockNames({ ...project, blocks: project.blocks.map((x) => (x.id === b.id ? { ...x, name: undefined } : x)) }, compiled.along, compiled.rails)[b.id] : undefined;
  return (
    <section className="inspector" aria-label="Selected part" key={b.id} onKeyDown={(e) => { if (e.key === "Escape") leave(e, b.id); }}>
      <h2>Selected part<span className="grow" /><button className="link" title={`Duplicate (${shown("Ctrl+D")})`} disabled={b.type === "radio"} onClick={duplicateSelection}>Duplicate</button>{drop}</h2>
      <div className="fields">
        <input className="name" aria-label="Name" title={`${spec.about} In formulas, it is called ${b.id}.`} maxLength={80} value={b.name ?? ""} placeholder={name} onBlur={() => endGesture()}
          onChange={(e) => { const t = e.target.value; beginGesture(false); edit((p) => updateBlock(p, b.id, { name: t.trim() ? t : undefined })); }}
          onKeyDown={(e) => { if (e.key === "Enter") endGesture(); if (e.key === "Escape" && useApp.getState().gesture) { endGesture(false); e.stopPropagation(); } }} />
        {what && what !== b.name && <p className="about">{what}</p>}
        {spec.props.filter((s) => !MOUNTING.includes(s.key) && (!s.when || s.when(b, project))).map((s) => <div key={s.key}><Prop b={b} s={s} />{s.key === "length" && <Trim b={b} />}</div>)}
        <MatchIt b={b} />
        <Aperture b={b} />
        {b.type === "wire" ? <><h3>Tied to</h3><MountFields b={b} which="from" label="Near end" /><Bends b={b} /><MountFields b={b} which="to" label="Far end" /></>
          : spec.mountsOn.length > 0 && b.type !== "transformer" && <><h3>Mounting</h3><MountFields b={b} which="mount" label="Mounted on" /></>}
        <Connections b={b} />
      </div>
    </section>
  );
}
