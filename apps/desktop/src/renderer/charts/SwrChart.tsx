import { useEffect, useRef, useState } from "react";
import type { Answer, SweepPoint } from "@app/analysis";
import { bandOf, mhz } from "@app/parts";
import { swrText } from "../diagram/Diagram.tsx";
import type { Pinned } from "../store.ts";
import { bandTicks, rangeOf, summarize, swrAt, swrTicks, swrTop } from "./scale.ts";
import { useWhole } from "./useWhole.ts";

const W = 420, TALL = 218, L = 34, R = 12, T = 14, B = 30;

interface Shown { answer: Answer; pinned?: Answer; word?: Pinned["word"]; focus: number; onFocus: (f: number) => void }
const untunedOf = (a: Answer) => a.points.filter((p) => p.untuned !== undefined).map((p) => ({ ...p, swr: p.untuned! }));
const closestTo = (points: SweepPoint[], f: number) => points.reduce((b, p) => (Math.abs(p.f - f) < Math.abs(b.f - f) ? p : b), points[0]);

/** The SWR across a band as a chart, or as a table in its place. */
export function Swr({ table, onTable, ...shown }: Shown & { table: boolean; onTable: (on: boolean) => void }) {
  const { answer } = shown, band = bandOf(answer.band), { whole } = useWhole(answer), s = whole && summarize(whole.points), all = !!s?.usable && s.usable[0] <= band.from + 1e-6 && s.usable[1] >= band.to - 1e-6;
  /** With a tuner, every frequency has the same SWR, and none of them is the lowest. */
  const same = all && whole!.points.every((p) => swrText(p.swr) === swrText(s.best.swr));
  return (
    <figure className="chart">
      <figcaption><span>
        {s && (same ? <>SWR {swrText(s.best.swr)} across the whole band.</> : s.usable
          ? <>Lowest {swrText(s.best.swr)} at {mhz(s.best.f)} MHz. Under 2:1 from {rangeOf(whole!.points, s.best.f, s.usable)}{all ? ", the whole band." : "."}</>
          : <>Lowest {swrText(s.best.swr)} at {mhz(s.best.f)} MHz, so nowhere under 2:1 in this band.</>)}{!table && untunedOf(answer).length > 0 && " The dashed line is the SWR on the antenna side of the tuner."}
      </span><button className="swap" onClick={() => onTable(!table)}>{table ? "SWR chart" : "SWR table"}</button></figcaption>
      {table ? <SwrTable {...shown} /> : <SwrChart {...shown} />}
    </figure>
  );
}

function SwrTable({ answer, pinned, word, focus, onFocus }: Shown) {
  const tuned = untunedOf(answer).length > 0, now = closestTo(answer.points, focus);
  return (
    <div className="room scroll" tabIndex={0} role="group" aria-label="SWR table"><table aria-label="SWR across the band"><thead><tr><th scope="col">MHz</th><th scope="col">SWR</th>{tuned && <th scope="col">Antenna side of tuner</th>}<th scope="col">R (Ω)</th><th scope="col">X (Ω)</th>{pinned && <th scope="col">{word === "dipole" ? "SWR of the dipole" : "Pinned SWR"}</th>}</tr></thead>
      <tbody>{answer.points.map((p) => <tr key={p.f} className={p === now ? "on" : ""} onClick={() => onFocus(p.f)}><td><button className="plain" aria-pressed={p === now}>{mhz(p.f)}</button></td><td>{swrText(p.swr)}</td>{tuned && <td>{swrText(p.untuned ?? NaN)}</td>}<td>{signed(p.z.re)}</td><td>{signed(p.z.im)}</td>{pinned && <td>{swrText(swrAt(pinned.points, p.f))}</td>}</tr>)}</tbody></table></div>
  );
}
const signed = (n: number) => n.toFixed(1).replace(/^-(?!0\.0$)/, "−").replace("-", "");

function SwrChart({ answer, pinned, word, focus, onFocus }: Shown) {
  const svg = useRef<SVGSVGElement>(null), room = useRef<HTMLDivElement>(null), [hover, setHover] = useState<number | null>(null), [H, setH] = useState(TALL);
  const [touched, setTouched] = useState(false);
  // As tall as there is room for, up to its usual shape, so that nobody has to scroll to see the frequencies.
  useEffect(() => {
    const o = new ResizeObserver(([e]) => { const { width, height } = e.contentRect; if (width > 50) setH(Math.round(Math.max(110, Math.min(TALL, (W * height) / width)))); });
    o.observe(room.current!);
    return () => o.disconnect();
  }, []);
  const band = bandOf(answer.band), values = [...answer.points, ...(pinned?.points ?? [])].flatMap((p) => (p.untuned === undefined ? [p.swr] : [p.swr, p.untuned])), top = swrTop(values), over = values.some((s) => s > top);
  const x = (f: number) => L + ((f - band.from) / (band.to - band.from)) * (W - L - R), y = (s: number) => T + (1 - (Math.min(s, top) - 1) / (top - 1)) * (H - T - B);
  const path = (p: SweepPoint[]) => p.map((q, i) => `${i ? "L" : "M"}${x(q.f).toFixed(1)} ${y(q.swr).toFixed(1)}`).join("");
  const closest = (f: number) => closestTo(answer.points, f);
  const at = (e: React.PointerEvent) => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
    return closest(band.from + ((p.x - L) / (W - L - R)) * (band.to - band.from)).f;
  };
  const shown = closest(hover ?? focus), other = pinned && swrAt(pinned.points, shown.f);
  const untuned = untunedOf(answer);
  const step = (d: 1 | -1) => { const i = answer.points.indexOf(closest(focus)); const p = answer.points[i + d]; if (p) onFocus(p.f); };
  const tipLeft = x(shown.f) > W - 150;
  /** Where "2:1" is clear of the curves: at one of the ends of its line, or on the way between them, above or below it. */
  const curves = [answer.points, untuned, pinned?.points ?? []].map((p) => p.slice(1).flatMap((q, i) => [0, 0.25, 0.5, 0.75, 1].map((k) => [x(p[i].f + (q.f - p[i].f) * k), y(p[i].swr + (q.swr - p[i].swr) * k)]))).flat();
  const limit = [-5, 14].flatMap((dy) => [W - R, L + 26, (W + L) / 2 + 60, (W + L) / 2 - 40].map((right) => ({ right, base: y(2) + dy }))).find((t) => !curves.some(([a, b]) => a > t.right - 26 && a < t.right + 5 && b > t.base - 13 && b < t.base + 4)) ?? { right: W - R, base: y(2) - 5 };
  return (
    <div className="room" ref={room}><svg ref={svg} viewBox={`0 0 ${W} ${H}`} role="slider" tabIndex={0} aria-label="SWR across the band. Arrow keys move the frequency." aria-valuemin={band.from} aria-valuemax={band.to} aria-valuenow={shown.f} aria-valuetext={`SWR ${swrText(shown.swr)} at ${mhz(shown.f)} MHz`}
      onPointerMove={e => { if (e.pointerType === "mouse") { setTouched(false); setHover(at(e)); } }}
      onPointerLeave={() => setHover(null)}
      onPointerDown={e => {
        const touch = e.pointerType !== "mouse";
        const f = at(e);
        setTouched(touch);
        setHover(touch ? null : f);
        onFocus(f);
      }}
      onKeyDown={(e) => { setTouched(false); if (e.key === "ArrowLeft") { step(-1); e.preventDefault(); } if (e.key === "ArrowRight") { step(1); e.preventDefault(); } }}>
      {swrTicks(top).map((t) => <g key={t}><line className="grid" x1={L} x2={W - R} y1={y(t)} y2={y(t)} /><text className="tick" x={L - 7} y={y(t) + 4} textAnchor="end">{t}{over && t === top ? "+" : ""}</text></g>)}
      {bandTicks(band.from, band.to).map(({ f, text }) => <g key={text}><line className="grid" x1={x(f)} x2={x(f)} y1={H - B} y2={H - B + 5} /><text className="tick" x={Math.min(x(f), W - 3.2 * text.length)} y={H - 11} textAnchor="middle">{text}</text></g>)}
      <line className="limit" x1={L} x2={W - R} y1={y(2)} y2={y(2)} /><text className="tick" x={limit.right} y={limit.base} textAnchor="end">2:1</text>
      {pinned && <path className="series pinned" d={path(pinned.points)} />}
      {untuned.length > 0 && <path className="series untuned" d={path(untuned)} />}
      <path className="series now" d={path(answer.points)} />
      <line className="cross" x1={x(focus)} x2={x(focus)} y1={T} y2={H - B} />
      {hover !== null && <line className="cross faint" x1={x(shown.f)} x2={x(shown.f)} y1={T} y2={H - B} />}
      <circle className="dot now" cx={x(shown.f)} cy={y(shown.swr)} r={5} />
      {(hover !== null || touched) && (
        <g className="tip" transform={`translate(${tipLeft ? x(shown.f) - 146 : x(shown.f) + 10} ${T + 2})`}>
          <rect width={136} height={other ? 66 : 50} rx={5} />
          <text x={9} y={17}><tspan className="strong">{swrText(shown.swr)}</tspan><tspan className="small"> SWR at {mhz(shown.f)}</tspan></text>
          <text x={9} y={35} className="small">{shown.z.re.toFixed(1)} {shown.z.im < 0 ? "−" : "+"} j{Math.abs(shown.z.im).toFixed(1)} Ω</text>
          {other && <text x={9} y={53} className="small">{word === "dipole" ? "Dipole" : "Pinned"}: {swrText(other)}</text>}
        </g>
      )}
    </svg></div>
  );
}
