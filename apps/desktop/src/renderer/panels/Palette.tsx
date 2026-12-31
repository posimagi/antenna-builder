import { useRef, useState } from "react";
import { type Part, PARTS } from "@app/parts";
import { dropZone, insertPart, useEsc } from "../diagram/Diagram.tsx";
import { openDialog, pageScale, showDrawing } from "../store.ts";

/** Two columns of about the same height, so that the list fits above the settings without scrolling. */
const COLUMNS = [["Supports", "Antenna"], ["On the antenna", "Feedline", "Shack"]] as const;

export function Palette() {
  const [ghost, setGhost] = useState<{ part: Part; x: number; y: number } | null>(null), from = useRef<{ part: Part; x: number; y: number; moved: boolean } | null>(null), dragged = useRef(false);
  useEsc(!!ghost, () => { from.current = null; setGhost(null); dropZone.find?.(-1, -1, "mast"); });
  const kind = (g: Part["group"]) => ({ Supports: "support", Antenna: "metal", "On the antenna": "elec", Feedline: "elec", Shack: "elec" })[g];
  return (
    <section className="palette" aria-label="Parts">
      <h2>Parts<span className="grow" /><button className="link" onClick={() => openDialog("add")}>Quick add <kbd>/</kbd></button></h2>
      <div className="groups">{COLUMNS.map((groups, i) => <div key={i}>{groups.map((g) => (
        <div key={g}><h3>{g}</h3>
          {PARTS.filter((p) => p.group === g).map((p) => (
            <button key={p.id} className={`part ${kind(g)}`} title={`${p.about}. Click to add, or drag it into place.`}
              onPointerDown={(e) => { if (e.button === 0) { dragged.current = false; e.currentTarget.setPointerCapture(e.pointerId); from.current = { part: p, x: e.clientX, y: e.clientY, moved: false }; } }}
              onPointerMove={(e) => {
                const f = from.current;
                if (!f) return;
                if (!(e.buttons & 1)) { from.current = null; setGhost(null); return; }
                if (!f.moved && Math.hypot(e.clientX - f.x, e.clientY - f.y) < 5) return;
                f.moved = dragged.current = true;
                showDrawing();
                dropZone.find?.(e.clientX, e.clientY, p.id);
                const scale = pageScale();
                setGhost({ part: p, x: e.clientX / scale, y: e.clientY / scale });
              }}
              onPointerUp={(e) => {
                const f = from.current;
                from.current = null; setGhost(null);
                if (!f?.moved) return; // the click event follows
                const drop = dropZone.find?.(e.clientX, e.clientY, p.id);
                dropZone.find?.(-1, -1, p.id);
                if (drop) insertPart(p.id, drop.target, drop.between);
              }}
              onPointerCancel={() => { from.current = null; setGhost(null); }}
              onClick={() => { if (dragged.current) dragged.current = false; /* letting go of a drag also counts as a click */ else insertPart(p.id); }}>{p.label}</button>
          ))}
        </div>
      ))}</div>)}</div>
      {ghost && <div className={`ghost ${kind(ghost.part.group)}`} style={{ left: ghost.x + 10, top: ghost.y + 8 }}>{ghost.part.label}</div>}
    </section>
  );
}
