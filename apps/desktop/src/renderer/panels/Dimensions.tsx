import { useMemo } from "react";
import { lengthScale } from "@app/core";
import { brief } from "../diagram/layout.ts";
import { select, useApp } from "../store.ts";

const WAYS = ["North", "West", "Up"];

/** Where every conductor is, and where a dish and a horn are: from the middle of a dish to its focus, and from the back of a horn to its opening. Each direction has one unit, for both ends of all conductors. Where all of it is zero, it is the unit beside it. */
export function Dimensions() {
  const c = useApp((s) => s.compiled), selected = useApp((s) => s.selected), system = useApp((s) => s.settings.units);
  const shapes = useMemo(() => c.outlines.map((o) => ({ block: o.block, points: c.rails[o.block].points })), [c]);
  const scales = useMemo(() => {
    const all = WAYS.map((_, k) => [...shapes.flatMap((s) => s.points.map((q) => q[k])), ...c.strands.flatMap((s) => s.pieces.flatMap((p) => [p.a[k], p.b[k]]))]), flat = (k: number) => all[k].every((v) => Math.abs(v) < 1e-9);
    return WAYS.map((_, k) => lengthScale(all[k < 2 && flat(k) ? 1 - k : k], system));
  }, [c, shapes, system]);
  if (!c.strands.length && !shapes.length) return <p className="empty">There are no conductors yet.</p>;
  return (
    <div className="scroll coords" tabIndex={0} role="group" aria-label="Dimensions"><table>
      <thead><tr><th rowSpan={2} scope="col">{shapes.length ? "Part" : "Conductor"}</th><th colSpan={3} scope="colgroup">From</th><th colSpan={3} scope="colgroup">To</th></tr>
        <tr>{["From", "To"].flatMap((end) => WAYS.map((way, k) => <th key={end + way} scope="col">{way}{scales[k].unit && <span> {scales[k].unit}</span>}</th>))}</tr></thead>
      <tbody>{[...shapes.map((s) => ({ block: s.block, more: "", a: s.points[0], b: s.points[1] })), ...c.strands.flatMap((s) => s.pieces.map((p) => ({ block: s.block, more: s.copies ? ` (1 of ${s.copies.count})` : "", a: p.a, b: p.b })))].map((p, i) => (
        <tr key={i} className={selected === p.block ? "on" : ""} onClick={() => select(p.block)}><td title={brief(c.names[p.block]) === c.names[p.block] ? undefined : c.names[p.block]}>{brief(c.names[p.block])}{p.more}</td>{[...p.a, ...p.b].map((v, k) => <td key={k}>{scales[k % 3].show(v)}</td>)}</tr>))}</tbody></table></div>
  );
}
