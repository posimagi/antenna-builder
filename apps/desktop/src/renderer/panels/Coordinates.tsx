import { useMemo } from "react";
import { lengthScale } from "@app/core";
import { brief } from "../diagram/layout.ts";
import { select, useApp } from "../store.ts";

const WAYS = ["North", "West", "Up"];

/** Where every conductor is, in place of the 3D view. Each direction has one unit, for both ends of all conductors. Where all of it is zero, it is the unit beside it. */
export function Coordinates() {
  const c = useApp((s) => s.compiled), selected = useApp((s) => s.selected), system = useApp((s) => s.settings.units);
  const scales = useMemo(() => {
    const all = WAYS.map((_, k) => c.strands.flatMap((s) => s.pieces.flatMap((p) => [p.a[k], p.b[k]]))), flat = (k: number) => all[k].every((v) => Math.abs(v) < 1e-9);
    return WAYS.map((_, k) => lengthScale(all[k < 2 && flat(k) ? 1 - k : k], system));
  }, [c, system]);
  if (!c.strands.length) return <p className="empty">There are no conductors yet.</p>;
  return (
    <div className="scroll coords" tabIndex={0} role="group" aria-label="Computed coordinates"><table>
      <thead><tr><th rowSpan={2} scope="col">Conductor</th><th colSpan={3} scope="colgroup">From</th><th colSpan={3} scope="colgroup">To</th></tr>
        <tr>{["From", "To"].flatMap((end) => WAYS.map((way, k) => <th key={end + way} scope="col">{way}{scales[k].unit && <span> {scales[k].unit}</span>}</th>))}</tr></thead>
      <tbody>{c.strands.flatMap((s, i) => s.pieces.map((p, j) => (
        <tr key={`${i}.${j}`} className={selected === s.block ? "on" : ""} onClick={() => select(s.block)}><td title={brief(c.names[s.block]) === c.names[s.block] ? undefined : c.names[s.block]}>{brief(c.names[s.block])}{s.copies ? ` (1 of ${s.copies.count})` : ""}</td>{[...p.a, ...p.b].map((v, k) => <td key={k}>{scales[k % 3].show(v)}</td>)}</tr>)))}</tbody></table></div>
  );
}
