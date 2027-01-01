import { useState, type PointerEvent } from "react";
import type { Answer, SweepPoint } from "@app/analysis";
import { mhz } from "@app/parts";
import { swrText } from "../diagram/Diagram.tsx";
import { closestTo, impedance } from "./scale.ts";

const radius = 100;
const divisions = [0.2, 0.5, 1, 2, 5];

// Γ = (z − 1)/(z + 1) for normalized impedance z. SVG y increases downwards.
function position(point: SweepPoint, z0: number) {
  const r = point.z.re / z0, x = point.z.im / z0;
  const denominator = (r + 1) ** 2 + x ** 2;
  return {
    x: radius * (1 - 2 * (r + 1) / denominator),
    y: -radius * 2 * x / denominator,
  };
}

function Grid() {
  return <g aria-hidden="true">
    <circle className="grid" r={radius} />
    <line className="grid" x1={-radius} x2={radius} />
    {divisions.map((r) => <g key={r}>
      <circle className="grid" cx={radius * r / (1 + r)} r={radius / (1 + r)} />
      <text className="tick" x={radius * (r - 1) / (r + 1)} y={-4}>{r}</text>
    </g>)}
    {divisions.map((x) => {
      const angle = 2 * Math.atan(1 / x);
      const endX = radius * Math.cos(angle), endY = radius * Math.sin(angle);
      const arc = radius / x;
      return [-1, 1].map((sign) => <g key={sign}>
        <path className="grid" d={`M${radius} 0 A${arc} ${arc} 0 0 ${sign > 0 ? 1 : 0} ${endX} ${-sign * endY}`} />
        <text className="tick" x={endX * 1.13} y={-sign * endY * 1.13} dy=".35em">{sign < 0 ? "−" : "+"}j{x}</text>
      </g>);
    })}
  </g>;
}

function trace(answer: Answer) {
  return answer.points.map((point) => {
    const { x, y } = position(point, answer.z0);
    return `${x},${y}`;
  }).join(" ");
}

export function Smith({ answer, pinned, focus, onFocus }: { answer: Answer; pinned?: Answer; focus: number; onFocus: (f: number) => void }) {
  const [hover, setHover] = useState<number | null>(null);
  const { points, z0 } = answer;
  const selected = closestTo(points, focus);
  const shown = closestTo(points, hover ?? focus);
  const reading = `${mhz(shown.f)} MHz · ${impedance(shown.z)} Ω · SWR ${swrText(shown.swr)}`;

  function nearest(event: PointerEvent<SVGSVGElement>) {
    const cursor = new DOMPoint(event.clientX, event.clientY).matrixTransform(event.currentTarget.getScreenCTM()!.inverse());
    const distance = (point: SweepPoint) => {
      const { x, y } = position(point, z0);
      return (x - cursor.x) ** 2 + (y - cursor.y) ** 2;
    };
    return points.reduce((best, point) => distance(point) < distance(best) ? point : best, selected);
  }

  return <figure className="chart">
    <figcaption><span>{reading}</span> Z₀ {z0} Ω</figcaption>
    <svg viewBox="-128 -124 256 248" role="slider" tabIndex={0}
      aria-label="Smith chart. Arrow keys move the frequency."
      aria-valuemin={points[0].f} aria-valuemax={points[points.length - 1].f}
      aria-valuenow={shown.f} aria-valuetext={reading}
      onPointerMove={(event) => { if (event.pointerType === "mouse") setHover(nearest(event).f); }}
      onPointerLeave={() => setHover(null)}
      onPointerDown={(event) => { setHover(null); onFocus(nearest(event).f); }}
      onKeyDown={(event) => {
        const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
        if (!step) return;
        event.preventDefault();
        setHover(null);
        const next = points[points.indexOf(selected) + step];
        if (next) onFocus(next.f);
      }}>
      <Grid />
      {pinned && <polyline className="series pinned" points={trace(pinned)} />}
      <polyline className="series now" points={trace(answer)} />
      {shown !== selected && <circle className="cross" fill="none" cx={position(selected, z0).x} cy={position(selected, z0).y} r={4} />}
      <circle className="dot now" cx={position(shown, z0).x} cy={position(shown, z0).y} r={4} />
    </svg>
  </figure>;
}
