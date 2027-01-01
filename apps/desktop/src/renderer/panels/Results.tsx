import { web } from "../platform.ts";
import { type ReactNode, useEffect, useState } from "react";
import { azimuthCut, elevationCut, gainAt, REACH, reach } from "@app/analysis/pattern";
import { focusPoint } from "@app/analysis";
import { format } from "@app/core";
import { bandOf, mhz, middleOf, sectionsOf } from "@app/parts";
import { angle, impedance, percent, powerTable, rangeOf, summarize, swrAt } from "../charts/scale.ts";
import { brief } from "../diagram/layout.ts";
import { PolarChart } from "../charts/PolarChart.tsx";
import { Smith } from "../charts/SmithChart.tsx";
import { Swr } from "../charts/SwrChart.tsx";
import { swrText } from "../diagram/Diagram.tsx";
import { lostEngine, showEngines } from "./Engines.tsx";
import { bandFigures, compareWithDipole } from "../solver.ts";
import { openDialog, setBand, setFocus, useApp } from "../store.ts";
import { Tabs } from "./Tabs.tsx";

/** A gain, or "none" where next to nothing goes. */
const db = (n: number, unit = "") => (n <= -60 ? "none" : `${n < -0.05 ? "−" : ""}${Math.abs(n).toFixed(1)}${unit}`);
type Tab = "smith" | "swr" | "pattern" | "power" | "bands";
const Tile = ({ label, value, note, about, good }: { label: string; value: string; note?: string; about: string; good?: boolean }) => {
  const [, number, unit] = /^(.*?)( dBi| dB| up)?$/.exec(value)!;
  return <div className="tile" title={about} role="group" tabIndex={0} aria-label={`${label}: ${value}${note ? `, ${note}` : ""}`}><span>{label}</span><b className={good ? "good" : undefined}>{number}{unit && <i>{unit}</i>}</b>{note && <small>{note}</small>}</div>;
};

/** An SWR below this and a radiated share above this, as they are shown, are green. */
const GOOD = { swr: 1.5, radiated: 60 };

/** How each number is computed. Shown only as tooltips. */
const ABOUT = {
  gain: "The strongest direction, compared with an antenna that radiates equally in all directions. All losses after the radio are counted, the coax included.",
  angle: "The angle above the horizon at which the gain is highest.",
  dx: "Average gain at 2–10° above the horizon, in the direction of the highest gain, when the antenna's main lobe is at 60° or lower.",
  nvis: "Average gain at 76–88° above the horizon, in the direction of the highest gain, when the antenna's main lobe is above 60°.",
  width: "The angle between the directions in which the gain is 3 dB lower.",
  back: "The highest gain, compared with the gain in the opposite direction at the same angle above the horizon.",
  radiated: "Radiated power as a share of the radio's output, added up over all directions.",
  output: "What the radio delivers. It is a setting of the radio.",
  part: "Lost in this part of the feed system, computed from the voltage and current at its terminals.",
  wire: "Lost in the resistance of the antenna's own conductors, computed from the current in every piece of them.",
  ground: "Power absorbed by the ground.",
  step: "Compared with the power that is left at this point.",
  error: "Power that this model can't account for.",
};

const modes = [
  { label: "CW/Digital", sections: ["CW/Digital", "CW"] },
  { label: "Mid-Band", sections: [] },
  { label: "Voice", sections: ["Voice", "SSB"] },
  { label: "FM", sections: ["FM"] },
];

function AllBands({ tuner, onToggle, target, onTarget }: {
  tuner: boolean; onToggle: () => void; target: string; onTarget: (label: string) => void;
}) {
  const bands = useApp((s) => s.project.bands), region = useApp((s) => s.settings.region);
  const rows = bands.map((id) => ({ band: bandOf(id), sections: sectionsOf(bandOf(id), region) }));
  const options = modes.filter((mode) => !mode.sections.length || rows.some(({ sections }) => sections.some((s) => mode.sections.includes(s.label))));
  const selected = options.findIndex((mode) => mode.label === target);
  const index = selected < 0 ? options.findIndex((mode) => mode.label === "Mid-Band") : selected;
  const mode = options[index];
  const limit = tuner ? 10 : 3;
  return <>
    <div className="bands-header">
      <div className="band-target">
        <input type="range" aria-label="Target frequency" aria-valuetext={mode.label} min={0} max={options.length - 1}
          value={index} disabled={options.length === 1} onChange={(e) => onTarget(options[+e.target.value].label)} />
        <div className="target-labels">
          {options.map(({ label }) => <button key={label} className="plain" aria-pressed={label === mode.label} onClick={() => onTarget(label)}>{label}</button>)}
        </div>
      </div>
      <button className="swr-limit" role="switch" aria-label="10:1 SWR limit" aria-checked={tuner} onClick={onToggle}>
        <span>3:1</span><span>10:1</span>
      </button>
    </div>
    <table className="all-bands" aria-label="All Bands">
      <colgroup><col /><col /><col /><col /><col /></colgroup>
      <thead><tr><th>Band</th><th>Lowest SWR</th><th>Gain</th><th>Angle</th><th>Radiated</th></tr></thead>
      <tbody>{rows.map(({ band, sections }) => {
        const section = sections.find((s) => mode.sections.includes(s.label));
        const frequency = focusPoint(band.id, middleOf(section ?? band));
        return <BandRow key={band.id} id={band.id} frequency={frequency} limit={limit} />;
      })}</tbody>
    </table>
  </>;
}

function BandRow({ id, frequency, limit }: { id: string; frequency: number; limit: number }) {
  const project = useApp((s) => s.project), answer = useApp((s) => s.answers[id]);
  const unfit = useApp((s) => s.unfit[id]), active = useApp((s) => s.band === id);
  const ready = answer?.whole && !!answer.focus;
  const current = answer?.focus?.f === frequency ? answer.focus.figures : undefined;
  const [reading, setReading] = useState<{ project: typeof project; frequency: number; figures: typeof current }>();
  const matches = reading?.project === project && reading.frequency === frequency;
  useEffect(() => {
    if (!ready || current || matches) return;
    let cancelled = false;
    void bandFigures(project, id, frequency).catch(() => undefined).then((figures) => {
      if (!cancelled) setReading({ project, frequency, figures });
    });
    return () => { cancelled = true; };
  }, [project, id, frequency, ready, current, matches]);
  const g = current ?? (matches ? reading.figures : undefined);
  const points = answer?.whole ? answer.points : [];
  const sum = summarize(points, limit);
  return <tr className={active ? "on" : ""}>
    <td>
      <button className="link" onClick={() => setBand(id)}>{bandOf(id).label}</button>
      <small title="Target frequency in MHz">{mhz(frequency)}</small>
    </td>
    {unfit && !answer?.focus ? <td colSpan={4} className="muted" title={unfit.why}>{unfit.word[0].toUpperCase() + unfit.word.slice(1)}</td> : <>
      <td>{sum ? <>
        {swrText(sum.best.swr)} ({impedance(sum.best.z)}) at {mhz(sum.best.f)}
        <small>{sum.usable ? `under ${limit}:1 from ${rangeOf(points, sum.best.f, sum.usable)}` : `never under ${limit}:1`}</small>
      </> : <span className="muted">Calculating…</span>}</td>
      {g ? <>
        <td>{db(g.gain, " dBi")}<small title={ABOUT[reach(g)]}>{REACH[reach(g)].label} {db(g[reach(g)])}</small></td>
        <td>{angle(g.elevation)}°</td>
        <td>{percent(g.radiated, "<1%")}</td>
      </> : <td colSpan={3} className="muted">{matches ? "Unavailable" : "Calculating…"}</td>}
    </>}
  </tr>;
}

export function Results({ tools, main }: { tools: ReactNode; /** It is the only pane there is. */ main?: boolean }) {
  const role = main ? "main" : undefined;
  const [picked, setTab] = useState<Tab>("swr"), [table, setTable] = useState(false);
  const [tuner, setTuner] = useState(false), [target, setTarget] = useState("Mid-Band");
  const s = useApp(), tab = picked === "bands" && s.project.bands.length < 2 ? "swr" : picked, answer = s.answers[s.band], focus = answer?.focus;
  const errors = s.compiled.issues.some((i) => i.level === "error");
  const lost = s.engine !== undefined && !s.engine?.ok;
  // What the engine said about the last version stays while the next one is calculated, but not for long.
  const [late, setLate] = useState(false);
  useEffect(() => { setLate(false); const wait = s.busy && setTimeout(() => setLate(true), 500); return () => { if (wait) clearTimeout(wait); }; }, [s.busy, s.project]);
  if (!answer || !focus) {
    const failure = late || errors ? null : s.failure;
    const why = lost ? (web ? "Calculations stopped. Check your connection and try again. You can still edit and save your antenna." : failure?.message ?? lostEngine(s.settings, s.engine?.problem))
      : s.project.blocks.length === 0 ? "Add an antenna and a radio to see results." : errors ? "Fix the problems below the block diagram to see results."
        : s.compiled.issues.some((i) => i.code === "empty") ? "Add an antenna to see results." : s.engine === undefined ? "Connecting to the engine…" : failure ? failure.message : !late && s.compiled.aperture && s.unfit[s.band] ? s.unfit[s.band].why : !late && s.engineIssues.some((i) => i.level === "error" && i.code.startsWith("engine-")) ? s.unfit[s.band]?.why ?? "Calculating…" : "Calculating…";
    return (
      <section className="results" role={role} aria-label="Results"><h2>Results<span className="grow" />{tools}</h2>
        <div className="empty"><p>{why}</p>
          {!lost && failure?.raw && <details><summary>What the engine said</summary><pre>{failure.raw}</pre></details>}
          {lost && !web && <button onClick={showEngines}>Show engines</button>}
          {web && (lost || failure) && <button onClick={() => {
            useApp.setState({ engine: undefined, failure: null });
            window.app.connectSolver();
          }}>Restart calculations</button>}
        </div>
      </section>
    );
  }
  const f = focus.figures, word = s.pinned?.word, pinnedName = word === "dipole" ? `dipole at ${format(s.pinned!.height!, "length", s.settings.units)}` : "this version", pin = s.pinned?.answers[s.band], old = pin?.focus, all = f.beamwidth === null && f.frontToBack < 1.5;
  const { grid } = focus.pattern, free = grid.dTheta * (grid.thetas - 1) > 90, high = f.elevation > 70 && !free, side = high ? 30 : f.elevation, outer = Math.max(f.gain, old?.figures.gain ?? -99), far = reach(f), horn = !!s.compiled.aperture && !s.compiled.aperture.dish, width = (q: typeof f) => (q.beamwidth === null ? "none" : `${+q.beamwidth.toPrecision(3)}°`);
  return (
    <section className={`results ${s.fresh ? "" : "stale"}`} role={role} aria-label="Results" aria-busy={s.busy}>
      <h2>Results at {mhz(focus.f)} MHz {s.busy && <span className="busy">calculating {answer.points.length} of {answer.expected}</span>}
        <span className="grow" />
        {tools}
      </h2>
      <div className="actions-row">
        {s.pinned ? <button className="link" onClick={() => useApp.setState({ pinned: null })}>Unpin {pinnedName}</button>
          : <><button className="link" title="Keep these results on the charts while you change things" onClick={() => useApp.setState({ pinned: { word: "was", answers: s.answers } })}>Pin to compare</button>
            <button className="link" title="Show a dipole as high as the top of this antenna, fed without loss" disabled={!s.fresh || s.engine?.id === "manual"} onClick={() => void compareWithDipole()}>Compare with a dipole</button></>}
        {!s.compiled.aperture && <button className="link" title="How finely conductors are divided for the calculation" onClick={() => openDialog("detail")}>{s.project.detail ? "Calculation detail (changed)" : "Calculation detail"}</button>}
      </div>
      <p className="sr" role="status">{s.fresh && !s.busy ? `Results at ${mhz(focus.f)} megahertz: SWR ${swrText(focus.swr)}, gain ${db(f.gain, " dBi")}.` : ""}</p>
      {web && <small className="touch-hint">Tap a value for details, or a chart for a reading.</small>}
      <div className="tiles">
        <Tile label="SWR" value={focus.swr < 100 ? swrText(focus.swr) : ">100"} good={+focus.swr.toFixed(2) < GOOD.swr} about={`At the radio, for ${format(answer.z0, "resistance")}.`} note={pin ? `${word} ${swrText(swrAt(pin.points, focus.f))}` : undefined} />
        <Tile label="Gain" value={db(f.gain, " dBi")} note={old ? `${word} ${db(old.figures.gain)}` : undefined} about={ABOUT.gain} />
        <Tile label="Best angle" value={f.gain <= -60 ? "none" : `${angle(f.elevation)}° up`} note={old ? `${word} ${angle(old.figures.elevation)}°` : f.gain <= -60 ? undefined : all ? "all around" : `toward ${f.bearing}°`} about={ABOUT.angle} />
        {focus.pattern.peak ? <Tile label="Beamwidth" value={width(f)} note={old ? `${word} ${width(old.figures)}` : undefined} about={ABOUT.width} />
          : <Tile label={REACH[far].label} value={db(f[far], " dBi")} note={old ? `${word} ${db(old.figures[far])}` : undefined} about={ABOUT[far]} />}
        {horn ? <Tile label="Front-to-back" value="–" about="Not computed for a feedhorn without a dish." /> : <Tile label="Front-to-back" value={high || f.frontToBack < 0.05 ? "none" : `${f.frontToBack.toFixed(1)} dB`} note={old ? `${word} ${old.figures.frontToBack < 0.05 ? "none" : old.figures.frontToBack.toFixed(1)}` : undefined} about={ABOUT.back} />}
        <Tile label="Radiated" value={percent(f.radiated, "<1%")} note={old ? `${word} ${percent(old.figures.radiated, "<1%")}` : undefined} good={Math.round(f.radiated * 100) > GOOD.radiated} about={ABOUT.radiated} />
      </div>
      {s.stability && !s.stability.stable && <p className="unstable" role="alert"><b>⚠ This calculation isn't stable.</b> {s.stability.reason}</p>}
      <Tabs label="Results" panel="tab-panel" now={tab} onPick={setTab} all={[["swr", "SWR"], ["smith", "Smith"], ...(s.project.bands.length > 1 ? [["bands", "All Bands"] as const] : []), ["pattern", "Pattern"], ["power", "Power"]]} />
      {s.pinned && <div className="legend">{((tab === "swr" && !table) || tab === "smith" || tab === "pattern") && <><span><i className="now" />Now</span><span><i className="pinned" />{word === "dipole" ? pinnedName[0].toUpperCase() + pinnedName.slice(1) : "Pinned"}</span></>}{!pin && <em>{word === "dipole" ? "No results for the dipole on this band yet." : "The pinned version has no results for this band."}</em>}
        {tab !== "bands" && old && Math.abs(old.f - focus.f) > 1e-6 && <em>{word === "dipole" ? "The dipole's" : "The pinned"} gain and pattern are for {mhz(old.f)} MHz.</em>}</div>}
      <div className={`body ${tab}`} role="tabpanel" id="tab-panel" aria-labelledby={`tab-${tab}`} tabIndex={0}>
        {tab === "swr" && <Swr table={table} onTable={setTable} answer={answer} pinned={pin} word={word} focus={s.focus ?? middleOf(bandOf(s.band))} onFocus={setFocus} />}
        {tab === "smith" && <Smith answer={answer} pinned={pin} focus={s.focus ?? focus.f} onFocus={setFocus} />}
        {tab === "pattern" && <>
          <div className="polar-room"><div className="polars">
            <PolarChart up title={`From the side, toward ${f.bearing}°`} rays={elevationCut(focus.pattern, f.bearing)} pinned={old ? elevationCut(old.pattern, f.bearing) : undefined} outer={outer} word={word} />
            <PolarChart title={`From above, at ${angle(side)}° up`} rays={azimuthCut(focus.pattern, side)} pinned={old ? azimuthCut(old.pattern, side) : undefined} outer={outer} word={word} />
          </div></div>
          <table className="angles" aria-label={`Gain toward ${f.bearing}°, by angle above the horizon`}>
            <thead><tr><th>Angle</th>{[5, 10, 20, 30, 60].map((a) => <th key={a}>{a}°</th>)}</tr></thead>
            <tbody><tr><td>dBi</td>{[5, 10, 20, 30, 60].map((a) => <td key={a}>{db(gainAt(focus.pattern, a, f.bearing))}</td>)}</tr>
              {old && <tr><td>Difference</td>{[5, 10, 20, 30, 60].map((a) => { const d = gainAt(focus.pattern, a, f.bearing) - gainAt(old.pattern, a, f.bearing); return <td key={a}>{d >= 0 ? "+" : "−"}{Math.abs(d).toFixed(1)}</td>; })}</tr>}</tbody></table>
        </>}
        {tab === "bands" && <AllBands tuner={tuner} onToggle={() => setTuner(!tuner)} target={target} onTarget={setTarget} />}
        {tab === "power" && <>
          <table className="losses" aria-label="Where the power goes">
            <tbody>{powerTable(focus.power, focus.losses).map((r, i) => ({ ...r, i, cut: brief(r.label.replace(/ loss$/, ""), 22) })).map(({ i, cut, ...r }) => (
              <tr key={i} className={`from-${r.kind}`} title={cut.endsWith("…") ? `${r.label}. ${ABOUT[r.kind]}` : ABOUT[r.kind]}><th scope="row">{cut.endsWith("…") ? `${cut} loss` : r.label}</th><td className="bar"><i style={{ marginLeft: `${r.bar[0] * 100}%`, width: `${(r.bar[1] - r.bar[0]) * 100}%` }} /></td><td>{r.watts}</td>
                <td title={r.unit === "dB" ? ABOUT.step : undefined}>{r.level}<span>{r.unit}</span></td><td>{r.share}</td></tr>))}</tbody></table>
        </>}
      </div>
    </section>
  );
}
