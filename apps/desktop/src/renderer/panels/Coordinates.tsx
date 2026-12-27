import { format } from "@app/core";
import { select, useApp } from "../store.ts";

/** The coordinates that nobody had to type. Shown in place of the 3D view. */
export function Coordinates() {
  const c = useApp((s) => s.compiled), selected = useApp((s) => s.selected), system = useApp((s) => s.settings.units), f = (v: number) => format(Math.abs(v) < 5e-4 ? 0 : v, "length", system);
  if (!c.strands.length) return <p className="empty">There are no conductors yet.</p>;
  return (
    <div className="scroll coords" tabIndex={0} role="group" aria-label="Computed coordinates"><table>
      <thead><tr><th rowSpan={2} scope="col">Conductor</th><th colSpan={3} scope="colgroup">From</th><th colSpan={3} scope="colgroup">To</th></tr>
        <tr>{["From", "To"].flatMap((end) => ["North", "West", "Up"].map((way) => <th key={end + way} scope="col">{way}</th>))}</tr></thead>
      <tbody>{c.strands.flatMap((s, i) => s.pieces.map((p, j) => (
        <tr key={`${i}.${j}`} className={selected === s.block ? "on" : ""} onClick={() => select(s.block)}><td>{c.names[s.block]}{s.copies ? ` (1 of ${s.copies.count})` : ""}</td>{[...p.a, ...p.b].map((v, k) => <td key={k}>{f(v)}</td>)}</tr>)))}</tbody></table></div>
  );
}
