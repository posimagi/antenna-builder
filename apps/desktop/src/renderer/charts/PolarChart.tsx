import { useRef, useState } from "react";
import type { Pinned } from "../store.ts";
import { angle, logRadius, RINGS } from "./scale.ts";

/** 0 to 90 is ahead, 90 to 180 is behind, and past those is below the horizon (free space only). */
export const skyward = (a: number) => { const e = a > 90 ? 180 - a : a; return `${angle(Math.abs(e))}° ${e < 0 ? "below" : "up"}${a > 90 ? ", behind" : ""}`; };

const dBi = (gain: number) => (gain <= -60 ? "nothing" : `${gain < 0 ? "−" : ""}${Math.abs(gain).toFixed(1)}`);
export interface Ray { angle: number; gain: number }
const S = 260, C = S / 2, R0 = 104;

/**
 * A slice through the pattern. `up` draws half a circle with the horizon at the bottom, right side forward;
 * otherwise a full circle with north on top, clockwise.
 */
export function PolarChart({ title, rays, pinned, outer, up, word }: { title: string; rays: Ray[]; pinned?: Ray[]; outer: number; up?: boolean; word?: Pinned["word"] }) {
  const svg = useRef<SVGSVGElement>(null), [hover, setHover] = useState<number | null>(null);
  const full = up && rays[0].angle < 0, cy = up && !full ? 150 : C, height = up && !full ? 178 : S;
  const spot = (r: Ray) => {
    const a = ((up ? r.angle : 90 - r.angle) * Math.PI) / 180, k = R0 * logRadius(r.gain, outer);
    return [C + k * Math.cos(a), cy - k * Math.sin(a)];
  };
  const path = (p: Ray[]) => `${p.map((r, i) => `${i ? "L" : "M"}${spot(r).map((n) => n.toFixed(1)).join(" ")}`).join("")}${up && !full ? "" : "Z"}`;
  const near = (list: Ray[], angle: number) => list.reduce((b, r) => { const d = (q: Ray) => { const x = Math.abs(q.angle - angle) % 360; return Math.min(x, 360 - x); }; return d(r) < d(b) ? r : b; }, list[0]);
  const move = (e: React.PointerEvent) => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
    const a = (Math.atan2(cy - p.y, p.x - C) * 180) / Math.PI;
    setHover(up ? (full ? a : Math.min(180, Math.max(0, a < -90 ? 180 : a))) : (90 - a + 360) % 360);
  };
  const now = hover === null ? null : near(rays, hover), then = hover !== null && pinned ? near(pinned, hover) : null;
  const marks: [number, string][] = up ? [[0, "0°"], [30, "30°"], [60, "60°"], [90, "90°"], [120, "60°"], [150, "30°"], [180, "0°"]] : [[0, "N"], [90, "E"], [180, "S"], [270, "W"]];
  return (
    <figure className={`polar ${Math.abs(rays[1].angle - rays[0].angle) < 1 ? "fine" : ""}`}>
      <figcaption>{title}</figcaption>
      <svg ref={svg} viewBox={`0 0 ${S} ${height}`} role="img" aria-label={title} onPointerDown={move} onPointerMove={move} onPointerLeave={e => { if (e.pointerType === "mouse") setHover(null); }}>
        {RINGS.map((d) => { const k = R0 * logRadius(outer + d, outer); return up && !full ? <path key={d} className="grid" d={`M${C - k} ${cy}A${k} ${k} 0 0 1 ${C + k} ${cy}`} /> : <circle key={d} className="grid" cx={C} cy={cy} r={k} />; })}
        {(up ? [30, 60, 90, 120, 150, 180] : [45, 90, 135, 180]).map((a) => { const t = (a * Math.PI) / 180; return <line key={a} className="grid" x1={C + R0 * Math.cos(t)} y1={cy - R0 * Math.sin(t)} x2={up && !full && a !== 180 ? C : C - R0 * Math.cos(t)} y2={up && !full && a !== 180 ? cy : cy + R0 * Math.sin(t)} />; })}
        {marks.map(([a, l]) => { const t = ((up ? a : 90 - a) * Math.PI) / 180; return <text key={a} className="tick" x={C + (R0 + 13) * Math.cos(t)} y={cy - (R0 + 12) * Math.sin(t) + 4} textAnchor="middle">{l}</text>; })}
        {[-3, -10, -20].map((d) => <text key={d} className="ring" x={C + 3} y={cy - R0 * logRadius(outer + d, outer) - 2}>−{-d}</text>)}
        {pinned && <path className="series pinned" d={path(pinned)} />}
        <path className="series now wash" d={path(rays)} />
        {now && <circle className="dot now" cx={spot(now)[0]} cy={spot(now)[1]} r={5} />}
      </svg>
      <p className="readout" aria-live="off">{now ? <><b>{dBi(now.gain)}{now.gain > -60 && " dBi"}</b> at {up ? skyward(now.angle) : `${angle(now.angle % 360)}°`}{then && `, ${word === "dipole" ? "dipole" : "pinned"} ${dBi(then.gain)}`}</> : <>Outer ring {dBi(outer)} dBi</>}</p>
    </figure>
  );
}
