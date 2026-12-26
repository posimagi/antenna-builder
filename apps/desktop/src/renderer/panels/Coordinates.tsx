import { format } from "@app/core";
import { select, useApp } from "../store.ts";

/** The coordinates that nobody had to type. */
export function Coordinates() {
  const c = useApp((s) => s.compiled), selected = useApp((s) => s.selected), system = useApp((s) => s.settings.units), f = (v: number) => format(Math.abs(v) < 5e-4 ? 0 : v, "length", system);
  if (!c.strands.length) return null;
  return (
    <details className="table coords"><summary>Coordinates the app worked out</summary>
      <div className="scroll"><table><thead><tr><th>Conductor</th><th>North</th><th>West</th><th>Up</th><th>to north</th><th>West</th><th>Up</th></tr></thead>
        <tbody>{c.strands.flatMap((s, i) => s.pieces.map((p, j) => (
          <tr key={`${i}.${j}`} className={selected === s.block ? "on" : ""} onClick={() => select(s.block)}><td>{c.names[s.block]}{s.copies ? ` (1 of ${s.copies.count})` : ""}</td>{[...p.a, ...p.b].map((v, k) => <td key={k}>{f(v)}</td>)}</tr>)))}</tbody></table></div>
    </details>
  );
}
