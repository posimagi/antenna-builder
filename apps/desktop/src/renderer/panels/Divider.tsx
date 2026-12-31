import { useEffect, useRef, useState } from "react";
import type { Panes } from "../../shared/protocol.ts";
import { changeSettings, pageScale, useApp } from "../store.ts";

/** What a divider makes larger, what gets smaller for it, how small both can be, and whether it is moved sideways. `way` is -1 if the pane is after the divider. */
interface Rule { label: string; grows: string; shrinks: string; least: number; rest: number; sideways: boolean; way: 1 | -1 }
const RULES: Record<keyof Panes, Rule> = {
  left: { label: "Width of the parts and settings", grows: ".left", shrinks: ".blocks,.view,.results", least: 260, rest: 360, sideways: true, way: 1 },
  right: { label: "Width of the 3D view and results", grows: ".results", shrinks: ".blocks", least: 320, rest: 360, sideways: true, way: -1 },
  parts: { label: "Height of the parts", grows: ".palette", shrinks: ".inspector", least: 120, rest: 160, sideways: false, way: 1 },
  view: { label: "Height of the 3D view", grows: ".view", shrinks: ".results", least: 150, rest: 250, sideways: false, way: 1 },
  checks: { label: "Height of the issues", grows: ".checks", shrinks: ".blocks,.view,.results", least: 46, rest: 360, sideways: false, way: -1 },
};
const STEP = 16;

/** The sizes as styles. They are shares of the window, so they follow when it changes, and each pane keeps a least size. */
export const sizesOf = (panes: Panes = {}) => Object.fromEntries((Object.keys(RULES) as (keyof Panes)[]).flatMap((k): [string, string][] => {
  const v = panes[k];
  return typeof v !== "number" || !(v > 0 && v < 1) ? [] : [[`--${k}`, track(k, v)], ...(k === "checks" ? [["--checks-most", "none"] as [string, string]] : [])];
}));
const track = (k: keyof Panes, share: number) => `minmax(${RULES[k].least}px, ${(share * 100).toFixed(2)}%)`;

/** The gap between two panes, which can be dragged, or moved with the arrow keys. A double click brings the default size back. */
export function Divider({ name }: { name: keyof Panes }) {
  const rule = RULES[name], ref = useRef<HTMLDivElement>(null), from = useRef<{ at: number; size: number; most: number; share: number; rest: Panes } | null>(null), [now, setNow] = useState(0);
  const measure = () => {
    const box = ref.current!.closest<HTMLElement>(".left,.app")!, app = box.closest<HTMLElement>(".app")!, css = getComputedStyle(box), side = (e: Element) => {
      const r = e.getBoundingClientRect();
      return (rule.sideways ? r.width : r.height) / pageScale();
    };
    const visible = (selector: string) => [...app.querySelectorAll<HTMLElement>(selector)].find((e) => e.offsetWidth > 0), grows = visible(rule.grows)!, shrinks = visible(rule.shrinks)!;
    const total = rule.sideways ? box.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) : box.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom);
    return { app, grows, total, size: side(grows), most: side(grows) + Math.max(0, side(shrinks) - rule.rest) };
  };
  useEffect(() => {
    const o = new ResizeObserver(() => { if (ref.current?.offsetWidth) { const m = measure(); setNow(Math.round((100 * m.size) / m.total)); } });
    o.observe(measure().grows);
    return () => o.disconnect();
  }, []);
  /** The right column keeps its width when the left one changes. By default it is a share of what is left. */
  const others = (): Panes => {
    const own = useApp.getState().settings.panes ?? {}, r = name === "left" && own.right === undefined && !useApp.getState().big ? document.querySelector(RULES.right.grows)!.getBoundingClientRect().width / pageScale() / measure().total : null;
    return r ? { ...own, right: +r.toFixed(4) } : own;
  };
  /** Shows a size right away. It is saved when the divider is let go. */
  const show = (size: number, most: number, rest: Panes) => {
    const { app, total } = measure(), share = Math.min(Math.max(size, rule.least), Math.max(most, rule.least)) / total;
    for (const [k, v] of Object.entries(sizesOf({ ...rest, [name]: share }))) app.style.setProperty(k, v);
    return share;
  };
  const keep = (share?: number, all = useApp.getState().settings.panes ?? {}) => { const { [name]: _, ...rest } = all; return changeSettings({ panes: share === undefined ? rest : { ...rest, [name]: +share.toFixed(4) } }); };
  const undo = () => { const { app } = measure(), old = sizesOf(useApp.getState().settings.panes) as Record<string, string>; for (const k of ["--checks-most", ...Object.keys(RULES).map((x) => `--${x}`)]) if (old[k]) app.style.setProperty(k, old[k]); else app.style.removeProperty(k); };
  return (
    <div ref={ref} className={`divider for-${name} ${rule.sideways ? "sideways" : ""}`} role="separator" tabIndex={0} aria-orientation={rule.sideways ? "vertical" : "horizontal"} aria-label={rule.label} aria-valuenow={now} aria-valuemin={0} aria-valuemax={100}
      title="Drag to resize. Double-click for the default size."
      onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); const { size, most } = measure(); from.current = { at: rule.sideways ? e.clientX : e.clientY, size, most, share: 0, rest: others() }; }}
      onPointerMove={(e) => { const f = from.current; if (f) { const by = ((rule.sideways ? e.clientX : e.clientY) - f.at) * rule.way / pageScale(); if (f.share || Math.abs(by) > 2) f.share = show(f.size + by, f.most, f.rest); } }}
      onPointerUp={() => { const f = from.current; from.current = null; if (f?.share) void keep(f.share, f.rest); }}
      onPointerCancel={() => { from.current = null; undo(); }}
      onDoubleClick={() => { undo(); void keep(); }}
      onKeyDown={(e) => {
        const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!by || rule.sideways !== /Left|Right/.test(e.key)) return;
        e.preventDefault(); e.stopPropagation();
        const { size, most } = measure(), rest = others(); void keep(show(size + by * rule.way * STEP, most, rest), rest);
      }} />
  );
}
