import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Loss, Side as SideReading } from "@app/analysis";
import { areasOf, type BlockType, cableAt, canConnect, connect, endIds, format, isPost, isUpright, isWired, mateOf, type Project, references, SPECS, terminalsAt, toInput, updateBlock } from "@app/core";
import { addPart, type Between, duplicatePart, mountOn, type PartId, partOf, removePart } from "@app/parts";
import { someWatts } from "../charts/scale.ts";
import { web } from "../platform.ts";
import { beginGesture, edit, endGesture, mostZoom, pageScale, select, selectLine, units, useApp } from "../store.ts";
import { type Bar, BOX, brief, curve, type End, layout, PAIR, type Pin, type Plug, pointOf, project as nearest, type Pt, type Scene, type Side, tapered } from "./layout.ts";

/** While something is being dragged, Esc puts it back, and other keys do nothing. */
export function useEsc(dragging: boolean, cancel: () => void) {
  const last = useRef(cancel);
  last.current = cancel;
  useEffect(() => {
    if (!dragging) return;
    const on = (e: KeyboardEvent) => { if (e.altKey) return; e.preventDefault(); e.stopPropagation(); if (e.key === "Escape") last.current(); };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, [dragging]);
}

type Drag =
  | { t: "slide"; id: string; on: string; grab: Pt; from: Pt; moved: boolean }
  | { t: "box"; id: string; grab: Pt; from: Pt; moved: boolean; loose: boolean; top: number }
  | { t: "link"; from: End & { ref: string }; to: Pt }
  | { t: "pan"; /** On screen. */ from: Pt; /** What was in the middle. */ mid: Pt; moved: boolean };

const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
export interface PartDrop { on: string; at: string }
/** Lets the parts list ask what is under the pointer while a part is dragged over the diagram. */
/** `between` is what stands to the left and to the right of that point, for a part that goes on the ground. */
export const dropZone: { find: ((x: number, y: number, part: PartId) => { target: PartDrop | null; between: Between } | null) | null } = { find: null };

/** A round step for sliding: about a hundredth of the length of what it slides on. */
export const niceStep = (length: number, system: "metric" | "feet") => {
  if (system === "feet") { const inch = 0.0254; return length > 6 ? inch * 3 : length > 1.5 ? inch : inch / 8; }
  const raw = length / 100, p = 10 ** Math.floor(Math.log10(raw));
  return raw / p >= 5 ? p * 5 : raw / p >= 2 ? p * 2 : p;
};

const ON_RIGHT = "This direction is to the right in the drawing, and in the 3D view when it opens.";

const snap = (metres: number, length: number) => {
  const s = niceStep(length, units()), v = Math.min(length, Math.max(0, Math.round(metres / s) * s));
  return toInput(length - v < s / 2 ? length : v, "length", units());
};

/** Readings from the last answer, shown on the blocks themselves. */
function useReadings() {
  const answer = useApp((s) => s.answers[s.band]), project = useApp((s) => s.project);
  return useMemo(() => {
    const out: Record<string, string[]> = {}, f = answer?.focus;
    if (!f) return out;
    for (const b of project.blocks) {
      const r = f.parts[b.id], text = r && someWatts(r.lost, f.power), lost = text ? [`${text} lost`] : [];
      if (!r) continue;
      else if (b.type === "load") { const u = r.volts ?? 0; out[b.id] = [[u < 1000 ? `${+u.toPrecision(2)} V` : `${(u / 1000).toFixed(1)} kV`, ...lost].join(", ")]; }
      else if (lost.length) out[b.id] = lost;
    }
    return out;
  }, [answer, project]);
}
/** The SWR at each connector of the feed system, where something is connected. `toward` is what it faces, which is not its name if the part is the other way around. */
function useSides() {
  const answer = useApp((s) => s.answers[s.band]), project = useApp((s) => s.project), turned = useApp((s) => s.compiled.turned);
  return useMemo(() => (id: string, side: Side): { text: string; about: string; toward: Side } | null => {
    const f = answer?.focus, r = f && (typeOf(project, id) === "radio" ? { z: f.z, swr: f.swr, z0: answer.z0, line: false } : f.parts[id]?.sides?.[side]);
    const toward = !turned.includes(id) ? side : side === "antenna" ? "radio" : "antenna";
    return r && isWired(project, `${id}.${side}`) ? { text: `SWR ${sideText(r.swr)}`, about: sideAbout(project, id, toward, r), toward } : null;
  }, [answer, project, turned]);
}
/** Power that goes there, all together: `null` until there is an answer, or if it is next to nothing. */
const useWatts = (goes: (l: Loss) => boolean) => useApp((s) => { const f = s.answers[s.band]?.focus, w = f?.losses.filter(goes).reduce((t, l) => t + l.watts, 0) ?? 0; return f ? someWatts(w, f.power) : null; });
export const swrText = (s: number) => (s >= 100 || !Number.isFinite(s) ? "over 100" : s.toFixed(s < 10 ? 2 : 0));
/** The same, short enough for the side of a block. */
const sideText = (s: number) => (s >= 100 || !Number.isFinite(s) ? ">100" : swrText(s));

/** The size of the pane, until it is measured. */
const UNKNOWN = { w: 660, h: 660 };

export function Diagram() {
  const project = useApp((s) => s.project), compiled = useApp((s) => s.compiled), selected = useApp((s) => s.selected), line = useApp((s) => s.line);
  const system = useApp((s) => s.settings.units), fresh = useApp((s) => s.fresh), readings = useReadings(), sideOf = useSides();
  const areas = useMemo(() => areasOf(project), [project]);
  const soil = useWatts((l) => l.kind === "ground"), wire = useWatts((l) => l.kind === "wire"), sky = useWatts((l) => l.kind === "radiated"), feed = useWatts((l) => l.kind === "part" && areas.get(l.block!) === "feedline");
  const [pane, setPane] = useState(UNKNOWN), kept = useRef(pane), [live, setLive] = useState<Drag | null>(null);
  /** While a part is dragged, nothing else moves, also when something appears below the drawing and takes some of its room. */
  const frozen = live?.t === "slide" || (live?.t === "box" && live.moved && !live.loose), room = frozen ? kept.current : pane;
  useLayoutEffect(() => { if (!frozen) kept.current = pane; });
  const dragging = useApp((s) => s.dragging), still = useRef<Pick<Scene, "fronts" | "heights"> | null>(null); // what stays as it is while a part is dragged
  const scene = useMemo<Scene>(() => layout(project, compiled, { show: (v) => format(v, "length", system), readings, room, ...(dragging ? still.current : {}) }), [project, compiled, system, readings, room, dragging]);
  useEffect(() => { still.current = { fronts: scene.fronts, heights: scene.heights }; }, [scene]);
  const svg = useRef<SVGSVGElement>(null), drag = useRef<Drag | null>(null);
  const [glow, setGlow] = useState<string | null>(null); // the one part that would take what is dragged
  const at = (e: { clientX: number; clientY: number }): Pt => {
    const m = svg.current!.getScreenCTM()!.inverse(), p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return { x: p.x, y: p.y };
  };

  useEffect(() => {
    const o = new ResizeObserver(([e]) => { const { width: w, height: h } = e.contentRect; if (w > 50 && h > 50) setPane({ w: Math.round(w), h: Math.round(h) }); });
    o.observe(svg.current!);
    return () => o.disconnect();
  }, []);

  // ---------- zoom ----------
  const stored = useApp((s) => s.view), share = Math.min(room.w / scene.width, room.h / scene.height), most = mostZoom(share);
  /** Zoomed in, the scale and the top left corner stay when the drawing or its pane changes, such as after a box was dropped or when a problem appears below. */
  const last = useRef<{ share: number; w: number; h: number; x: number; y: number } | null>(null), was = last.current;
  const held = !!was && stored.zoom > 1 && live?.t !== "box" && (was.share !== share || was.w !== scene.width || was.h !== scene.height), zoom = held ? clamp((stored.zoom * was.share) / share, 1, most) : stored.zoom;
  const seen = { w: room.w / share / zoom, h: room.h / share / zoom }, view = held ? { zoom, x: (was.x + seen.w / 2) / scene.width, y: (was.y + seen.h / 2) / scene.height } : stored;
  useEffect(() => { useApp.setState((s) => ({ most, middle: scene.low / scene.height / 2, ...(s.view.zoom > most ? { view: { ...s.view, zoom: most } } : {}) })); }, [most, scene.low, scene.height]);
  /** The middle of what is seen, never so far out that there is an empty edge. */
  const middle = (x: number, y: number): Pt => ({ x: seen.w >= scene.width ? scene.width / 2 : clamp(x * scene.width, seen.w / 2, scene.width - seen.w / 2), y: seen.h >= scene.height ? scene.height / 2 : clamp(y * scene.height, seen.h / 2, scene.height - seen.h / 2) });
  const mid = middle(view.x, view.y), goTo = (q: Pt, zoom = view.zoom) => useApp.setState({ view: { zoom, x: q.x / scene.width, y: q.y / scene.height } });
  useLayoutEffect(() => { if (live?.t !== "box" && room !== UNKNOWN) last.current = { share, w: scene.width, h: scene.height, x: mid.x - seen.w / 2, y: mid.y - seen.h / 2 }; if (held) useApp.setState({ view }); });
  /** The part of the drawing on screen. It stays the same while a part is dragged. If the scale changed with each move, the part would run away from the mouse. */
  const box = view.zoom > 1 ? `${mid.x - seen.w / 2} ${mid.y - seen.h / 2} ${seen.w} ${seen.h}` : `0 0 ${scene.width} ${scene.height}`, frame = useRef(box);
  const framed = () => {
    if (pane.w === room.w && pane.h === room.h) return frame.current;
    const [x, y, w, h] = frame.current.split(" ").map(Number), k = Math.min(room.w / w, room.h / h); // less of it is seen, at the same scale and place
    return `${x + (w - room.w / k) / 2} ${y + (h - room.h / k) / 2} ${pane.w / k} ${pane.h / k}`;
  };
  const wheel = useRef<(e: WheelEvent) => void>(() => {});
  wheel.current = (e) => {
    if (web || (!e.ctrlKey && !e.metaKey)) return; // The browser owns modified wheel events on the web.
    e.preventDefault();
    if (drag.current?.t === "pan" || drag.current?.t === "box") return;
    const p = at(e), zoom = clamp(view.zoom * Math.exp(clamp(-(e.deltaMode ? e.deltaY * 33 : e.deltaY) * 0.01, -0.22, 0.22)), 1, most), k = view.zoom / zoom;
    if (zoom !== view.zoom) goTo({ x: p.x + (mid.x - p.x) * k, y: p.y + (mid.y - p.y) * k }, zoom); // what is under the pointer stays there
  };
  useEffect(() => { const el = svg.current!, on = (e: WheelEvent) => wheel.current(e); el.addEventListener("wheel", on, { passive: false }); return () => el.removeEventListener("wheel", on); }, []);
  /** Brings a part into sight, if it isn't. One that was just clicked is, even if its middle isn't, and has to stay under the pointer. */
  const pressed = useRef(false), reveal = (el: Element | null) => {
    if (!el || view.zoom <= 1 || pressed.current) return;
    const r = el.getBoundingClientRect(), s = svg.current!.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (x < s.left || x > s.right || y < s.top || y > s.bottom) goTo(at({ clientX: x, clientY: y }));
  };
  const show = useRef(reveal);
  show.current = reveal;
  useEffect(() => { if (selected && !drag.current) show.current(svg.current!.querySelector(`[data-block="${CSS.escape(selected)}"]`)); }, [selected]);

  /** The rail under a point that takes this kind of part. */
  const railAt = (p: Pt, type: string, not?: string): PartDrop | null => {
    const accepts: readonly string[] = SPECS[type as BlockType]?.mountsOn ?? [];
    let best: { on: string; at: string; away: number; share: number } | null = null;
    for (const b of scene.bars) {
      if (b.block === not || !accepts.includes(typeOf(project, b.block))) continue;
      if (type === "radials" && typeOf(project, b.block) === "element" && !isUpright(project.blocks.find((x) => x.id === b.block)!)) continue; // they would touch it
      const hit = nearest(b, p);
      if (typeOf(project, b.block) === "dish") hit.away = Math.max(0, Math.min(hit.away, nearest({ ...b, pts: b.drawn! }, p).away) - 20); // anywhere on it, also where the mast is behind it
      if (hit.away < 30 && (!best || hit.away < best.away)) best = { on: b.block, at: snap(hit.metres, b.length), away: hit.away, share: hit.metres / (b.length || 1) };
    }
    for (const b of scene.boxes) if (accepts.includes("feedline") && project.blocks.find((x) => x.id === b.block)?.type === "feedline" && p.x > b.x && p.x < b.x + b.w && p.y > b.y - 10 && p.y < b.y + b.h + 20) return { on: b.block, at: toInput(0.3, "length", units()) };
    return best && { on: best.on, at: tidy(best) };
  };
  /** What is dropped close to a named place belongs there, and stays there when the support changes. */
  const tidy = (d: PartDrop & { share: number }): string => {
    const type = typeOf(project, d.on);
    if (isPost(type)) return d.share > 0.92 ? "top" : d.at;
    if (type === "boom" || type === "feedline") return d.at;
    if (type === "dish") return "focus";
    const [first, last] = endIds(project.blocks.find((x) => x.id === d.on)!);
    return d.share < 0.05 ? first : d.share > 0.95 ? last : d.at;
  };

  useEffect(() => {
    dropZone.find = (x, y, part) => {
      const r = svg.current?.getBoundingClientRect();
      if (!r || x < r.left || x > r.right || y < r.top || y > r.bottom) { setGlow(null); return null; }
      const p = at({ clientX: x, clientY: y }), target = railAt(p, partOf(part).type), left = scene.posts.filter((q) => q.x <= p.x).at(-1)?.block, right = scene.posts.find((q) => q.x > p.x)?.block;
      setGlow(target && target.on);
      return { target, between: { ...(left ? { left } : {}), ...(right ? { right } : {}) } };
    };
    return () => { dropZone.find = null; };
  });

  // ---------- drawing lines ----------
  const link = live?.t === "link" ? live : null, from = link?.from.ref;
  /** Everything that a line could go to: single terminals from a single terminal, and whole connectors from a whole one, which also goes to single points such as the end of a wire. */
  const ends = useMemo(() => {
    const whole = scene.plugs.some((q) => q.ref === from), list = [...(whole ? scene.plugs : []), ...scene.pins.filter((q) => !whole || !mateOf(q.ref))].filter((q) => q.ref !== from);
    return from === undefined ? [] : list.map((q) => ({ q, fits: canConnect(project, from, q.ref) }));
  }, [from, project, scene]);
  /** The closest one, if the line can go there. */
  const landing = (p: Pt): string | null => {
    const away = (q: Pin | Plug) => ("left" in q ? Math.hypot(Math.max(q.left - p.x, 0, p.x - q.left - q.w), Math.max(q.top - p.y, 0, p.y - q.top - q.h)) : Math.hypot(q.x - p.x, q.y - p.y));
    const near = ends.map((x) => ({ ...x, away: away(x.q) })).sort((x, y) => x.away - y.away)[0];
    return near && near.fits && near.away < 26 ? near.q.ref : null;
  };
  const target = link && landing(link.to), possible = useMemo(() => new Set(ends.flatMap((x) => (x.fits ? [x.q.ref, ...terminalsAt(project, x.q.ref)] : []))), [ends, project]);
  /** How a terminal or connector looks while a line is being drawn. A connector goes with its terminals. */
  const look = (ref: string) => { const all = terminalsAt(project, ref), mine = (r: string | null | undefined) => !!r && (r === ref || terminalsAt(project, r).includes(ref)); return !link ? "" : mine(target) ? "target" : !mine(from) && !all.some((r) => possible.has(r) || r === from) ? "dim" : ""; };

  /** How far from its place on its support a part was taken. A dish or a slanted element reaches past the end of it, and still moves with the mouse. */
  const grabbed = (host: Bar, id: string, p: Pt): Pt => { const q = pointOf(host, compiled.along[id] ?? 0); return { x: p.x - q.x, y: p.y - q.y }; };
  const start = (e: React.PointerEvent, d: Drag, id?: string) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (id) { select(id); (e.currentTarget as SVGElement).focus({ preventScroll: true }); }
    svg.current!.setPointerCapture(e.pointerId);
    drag.current = d; frame.current = box;
    setLive(d);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (!(e.buttons & 1)) { cancel(); return; } // the button was let go while another program had the mouse
    if (d.t === "pan") {
      const s = view.zoom * share * pageScale(), x = e.clientX - d.from.x, y = e.clientY - d.from.y;
      if (d.moved || Math.hypot(x, y) > 3) { d.moved = true; goTo({ x: d.mid.x - x / s, y: d.mid.y - y / s }); }
      return;
    }
    const r = svg.current!.getBoundingClientRect(), p = at(d.t === "box" && !d.loose ? { clientX: clamp(e.clientX, r.left, r.right), clientY: clamp(e.clientY, r.top, r.bottom) } : e); // a box stays in sight
    if (d.t === "link") { drag.current = { ...d, to: p }; setLive(drag.current); return; }
    if (!d.moved && Math.hypot(p.x - d.from.x, p.y - d.from.y) < 4) return;
    if (!d.moved) { d.moved = true; if (d.t === "slide" || !d.loose) beginGesture(d.t === "slide"); }
    if (d.t === "slide") {
      const host = scene.bars.find((b) => b.block === d.on);
      if (host) edit((q) => setAt(q, d.id, snap(nearest(host, { x: p.x - d.grab.x, y: p.y - d.grab.y }).metres, host.length)));
    } else if (d.loose) {
      drag.current = { ...d, from: p };
      setLive(drag.current);
      setGlow(railAt(p, typeOf(project, d.id), d.id)?.on ?? null);
    } else edit((q) => ({ ...q, canvas: { ...q.canvas, [d.id]: [Math.max(0, Math.round((p.x - d.grab.x) / 8) * 8), Math.max(0, Math.round((p.y - d.grab.y - d.top) / 8) * 8)] } }));
  };
  const finish = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setLive(null); setGlow(null);
    if (!d) return;
    if (d.t === "pan") { if (d.moved) goTo(mid); else select(null); return; }
    const p = at(e);
    if (d.t === "link") { const to = landing(p); if (to) edit((q) => connect(q, d.from.ref, to)); return; }
    if (d.t === "box" && d.loose && d.moved) {
      const target = railAt(p, typeOf(project, d.id), d.id);
      if (target) edit((q) => mountOn(q, d.id, target.on, target.at));
      return;
    }
    if (d.moved) endGesture();
  };
  useEsc(!!live, () => {
    const d = drag.current;
    drag.current = null;
    setLive(null); setGlow(null);
    if (d?.t === "pan") goTo(d.mid); else if (d?.t === "slide" || (d?.t === "box" && !d.loose)) endGesture(false);
  });
  const cancel = () => { if (drag.current && drag.current.t !== "link" && drag.current.t !== "pan") endGesture(); drag.current = null; setLive(null); setGlow(null); };

  const nudge = (e: React.KeyboardEvent, id: string, on?: string) => {
    if (/^(Delete|Backspace)$/.test(e.key) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d")) { select(id); return; } // the menu's shortcut follows, for the part in focus instead of the one selected before
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (selected === id) document.querySelector<HTMLElement>(".fields .field :is(input,select)")?.focus(); else select(id); // a second time goes to its settings
      return;
    }
    const host = on && scene.bars.find((b) => b.block === on), upright = host && Math.abs(host.pts[0].x - host.pts[1].x) < 1;
    const right = host && host.pts[0].x > host.pts[1].x ? -1 : 1, way = { ArrowRight: right, ArrowUp: 1, ArrowLeft: -right, ArrowDown: -1 }[e.key];
    if (!way || !host || (upright ? !/Up|Down/.test(e.key) : !/Left|Right/.test(e.key)) || !canSlide(project, id)) return;
    e.preventDefault();
    const step = niceStep(host.length, units()) * (e.shiftKey ? 5 : 1), now = compiled.along[id] ?? 0;
    edit((q) => setAt(q, id, toInput(Math.min(host.length, Math.max(0, now + way * step)), "length", units())));
    select(id);
  };

  const ghost = live?.t === "box" && live.loose && live.moved ? live : null;
  const on = (id: string) => selected === id;
  return (
    <svg ref={svg} className={`diagram ${fresh ? "" : "stale"} ${view.zoom > 1 ? "zoomed" : ""}`} viewBox={frozen ? framed() : box} preserveAspectRatio="xMidYMid meet" role="group" aria-label="Block diagram"
      onPointerDownCapture={() => { pressed.current = true; setTimeout(() => { pressed.current = false; }); }} onPointerMove={move} onPointerUp={finish} onPointerCancel={cancel} onFocus={(e) => { if (e.target.matches(":focus-visible")) reveal(e.target); }}
      onPointerDown={(e) => { if (e.button === 0) { if (view.zoom > 1) start(e, { t: "pan", from: { x: e.clientX, y: e.clientY }, mid, moved: false }); else select(null); } }}>
      {scene.zones.map((z, i) => (
        <g key={z.id} className="zone">{i > 0 && <line x1={8} x2={scene.width - 8} y1={z.top} y2={z.top} />}<text x={14} y={z.top + 20}>{z.label}</text>{z.id === "antenna" && sky && <text className="reading" x={scene.width - 14} y={z.top + 20} textAnchor="end">{sky} radiated{wire && <tspan x={scene.width - 14} dy={15}>{wire} resistive loss</tspan>}</text>}</g>
      ))}
      <line className="soil" x1={8} x2={scene.width - 8} y1={scene.ground} y2={scene.ground} />
      <text className="way" x={scene.way.x} y={scene.way.y} textAnchor="end"><title>{ON_RIGHT}</title>{scene.way.text}</text>
      {soil && <text className="reading" x={scene.soil.x} y={scene.soil.y} textAnchor="end">{soil} ground loss</text>}
      {feed && <text className="reading" x={scene.feed.x} y={scene.feed.y} textAnchor="end">{feed} feedline loss</text>}
      {project.blocks.length === 0 && <text className="hint" x={scene.width / 2} y={scene.ground - 70} textAnchor="middle">Click a part to add it, or drag it here.</text>}
      {scene.fans.map((f) => (
        <g key={f.block} className={`fan ${on(f.block) ? "sel" : ""}`} data-block={f.block} tabIndex={0} role="button" aria-label={`${f.title}, ${f.sub}`} onKeyDown={(e) => nudge(e, f.block)} onPointerDown={(e) => { e.stopPropagation(); select(f.block); }}>
          {f.spread.map((q, i) => <line key={i} x1={f.at.x} y1={f.at.y} x2={q.x} y2={q.y} />)}
          <text x={f.label.x} y={f.label.y} textAnchor={f.anchor}>{brief(f.title) !== f.title && <title>{f.title}</title>}<tspan>{brief(f.title)}</tspan><tspan className="small" x={f.label.x} dy={15}>{f.sub}</tspan></text>
        </g>
      ))}
      {scene.bars.map((b) => {
        const path = (pts: Pt[]) => pts.map((q, i) => `${i ? "L" : "M"}${q.x} ${q.y}`).join(""), d = path(b.drawn ?? b.pts), limbs = (b.limbs ?? []).map(path).join(""), slides = b.on && canSlide(project, b.block);
        return (
          <g key={b.block} className={`bar ${b.kind} ${on(b.block) ? "sel" : ""} ${glow === b.block ? "glow" : ""} ${slides ? "slides" : ""}`} data-block={b.block}
            tabIndex={0} role={slides ? "slider" : "button"} aria-label={`${b.title}, ${b.sub}`} {...(slides ? { "aria-valuenow": +(compiled.along[b.block] ?? 0).toFixed(3), "aria-valuetext": format(compiled.along[b.block] ?? 0, "length", system) } : {})}
            onKeyDown={(e) => nudge(e, b.block, b.on)}
            onPointerDown={(e) => {
              const host = slides && scene.bars.find((q) => q.block === b.on), p = at(e);
              if (host) start(e, { t: "slide", id: b.block, on: host.block, grab: grabbed(host, b.block, p), from: p, moved: false }, b.block);
              else { e.stopPropagation(); select(b.block); }
            }}>
            <path className="hit" d={d + limbs} strokeWidth={Math.max(28, b.width)} />
            {limbs && <path className="edge" d={limbs} strokeWidth={b.kind === "metal" ? 2 : 5} />}
            {b.near ? <path className="edge solid" d={tapered(b)} /> : <path className="edge" d={d} strokeWidth={b.width} />}
            {b.near ? b.hollow && <path className="core solid" d={tapered(b, 5)} /> : (b.kind === "support" || b.hollow) && <path className="core" d={d} strokeWidth={b.width - (b.hollow ? 9 : 4)} />}
            {b.ticks?.map((q, i) => <line key={i} className="tick" x1={q.x} x2={q.x} y1={q.y - 4} y2={q.y + 4} />)}
            {b.at && b.kind === "metal" && <rect className="grip" x={b.at.x - 12} y={b.at.y - 10} width={24} height={20} rx={5} />}
            {b.title && <text x={b.label.x} y={b.label.y} textAnchor={b.anchor}>{brief(b.title) !== b.title && <title>{b.title}</title>}<tspan>{brief(b.title)}</tspan><tspan className="small" x={b.label.x} dy={15}>{b.sub}</tspan></text>}
          </g>
        );
      })}
      {scene.lines.map((l) => {
        const d = curve(l.a, l.b);
        return (
          <g key={l.index} className={`wire ${l.look} ${l.metal ? "metal" : "elec"} ${line === l.index ? "sel" : ""}`} onPointerDown={(e) => { e.stopPropagation(); selectLine(l.index); }}>
            <path className="hit" d={d} strokeWidth={16} />{l.over && <path className="gap" d={d} />}<path className="edge" d={d} />{l.look !== "wire" && <path className="core" d={d} />}
          </g>
        );
      })}
      {scene.tray !== null && <text className="small over" x={20} y={scene.tray}>Not mounted yet, so left out of the results</text>}
      {scene.boxes.map((b) => {
        const marks = (["antenna", "radio"] as const).flatMap((side) => { const at = b.sides?.[side], m = at && sideOf(b.block, side); return m ? [{ side, ...at, ...m }] : []; }), t = b.text ?? { x: b.x + 16, y: b.y + 23, w: b.w - 26 };
        const chip = !!b.chip, onto = chip ? project.blocks.find((q) => q.id === b.block)?.mount?.on : undefined;
        return (
          <g key={b.block} className={`box ${b.kind} ${on(b.block) ? "sel" : ""} ${b.loose ? "loose" : ""} ${chip ? "chip" : ""} ${glow === b.block ? "glow" : ""}`} data-block={b.block} tabIndex={0} role="button"
            aria-label={[b.title, b.sub, ...(b.readings ?? []), ...marks.map((m) => `${m.text} toward the ${m.toward}`)].filter(Boolean).join(", ")} onKeyDown={(e) => nudge(e, b.block, onto)}
            transform={ghost?.id === b.block ? `translate(${ghost.from.x - b.x - ghost.grab.x} ${ghost.from.y - b.y - ghost.grab.y})` : undefined}
            onPointerDown={(e) => {
              const p = at(e), host = onto && scene.bars.find((q) => q.block === onto);
              if (host && canSlide(project, b.block)) start(e, { t: "slide", id: b.block, on: host.block, grab: grabbed(host, b.block, p), from: p, moved: false }, b.block);
              else if (chip) { e.stopPropagation(); select(b.block); }
              else start(e, { t: "box", id: b.block, grab: { x: p.x - b.x, y: p.y - b.y }, from: p, moved: false, loose: !!b.loose, top: b.top }, b.block);
            }}>
            {b.note && <rect className="hit" x={b.x - 3} y={b.y - 3} width={b.w + 6} height={b.h + 6} />}
            {b.note?.lead && <line className="lead" x1={b.note.lead[0].x} y1={b.note.lead[0].y} x2={b.note.lead[1].x} y2={b.note.lead[1].y} />}
            <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={b.note ? 3 : chip ? 5 : 8} />
            {b.note ? <text className="over" x={b.note.x} y={b.note.y} textAnchor={b.note.anchor}>{brief(b.sub, 22) !== b.sub && <title>{b.sub}</title>}<tspan className="small">{brief(b.sub, 22)}</tspan>{b.readings?.[0] && <tspan className="reading" dx={6}>{b.readings[0]}</tspan>}</text>
              : chip ? <text className="small" x={b.x + b.w / 2} y={b.y + b.h - 10} textAnchor="middle">{b.sub.length > b.w / 6.2 ? `${b.sub.slice(0, Math.floor(b.w / 6.2) - 1)}…` : b.sub}</text> : (
              <text x={t.x} y={t.y}>{(short(b.title, t.w, true) !== b.title || short(b.sub, t.w) !== b.sub) && <title>{b.title}, {b.sub}</title>}
                <tspan className="strong">{short(b.title, t.w, true)}</tspan><tspan className="small" x={t.x} dy={17}>{short(b.sub, t.w)}</tspan>
                {b.readings?.map((r) => <tspan key={r} className="reading" x={t.x} dy={BOX.line}>{r}</tspan>)}</text>
            )}
            {marks.map((m) => <text key={m.side} className="reading side" data-side={m.side} x={m.x} y={m.y} textAnchor="middle" transform={m.turned ? `rotate(-90 ${m.x} ${m.y})` : undefined}><title>{m.about}</title>{m.text}</text>)}
          </g>
        );
      })}
      {link && <path className="wire-draft" d={curve(link.from, { ...link.to, dx: 0, dy: 0 })} />}
      {scene.plugs.map((q) => (
        <g key={q.ref} className={`plug ${q.kind} ${look(q.ref)}`} data-plug={q.ref} onPointerDown={(e) => start(e, { t: "link", from: q, to: { x: q.x, y: q.y } })}>
          <title>{q.label}. Drag from between the two terminals to connect both.</title>
          <rect className="hit" x={q.left + Math.min(0, q.dx * 9)} y={q.top + Math.min(0, q.dy * 9)} width={q.w + Math.abs(q.dx * 9)} height={q.h + Math.abs(q.dy * 9)} /><rect x={q.left} y={q.top} width={q.w} height={q.h} rx={PAIR.r} />
        </g>
      ))}
      {scene.pins.map((q) => (
        <g key={q.ref} className={`pin ${q.kind} ${q.open ? "open" : ""} ${q.wired ? "" : "bare"} ${look(q.ref)}`} data-pin={q.ref} onPointerDown={(e) => start(e, { t: "link", from: q, to: { x: q.x, y: q.y } })}>
          <title>{q.label}{q.open ? " (open)" : ""}. Drag to another terminal to connect.</title>
          <circle className="hit" cx={q.x} cy={q.y} r={q.hit ?? (q.tag ? 9 : 13)} /><circle cx={q.x} cy={q.y} r={q.open ? 6.5 : q.wired || q.required ? 5 : 4} />
          {q.tag && <text x={q.tag.x} y={q.tag.y} textAnchor={q.tag.anchor}>{q.tag.text}</text>}
        </g>
      ))}
    </svg>
  );
}

/** What an SWR in the drawing is for. There can be several lines, each with an impedance of its own. */
function sideAbout(p: Project, id: string, toward: Side, r: SideReading): string {
  const type = typeOf(p, id), at = `SWR at the end toward the ${toward}`, ohms = `${+r.z0.toFixed(1)} Ω`;
  if (type === "radio") return `SWR at the radio, for its ${ohms}.`;
  if (type === "feedline") return `${at}, for the ${ohms} of this line. It is lower toward the radio if the line has loss.`;
  return `${at}, for the ${ohms} ${r.line ? "of the line that is connected there" : "that the radio is made for"}${!r.line && type === "transformer" && toward === "antenna" ? ", as seen through the transformer" : ""}.`;
}
const pen = document.createElement("canvas").getContext("2d")!, cuts = new Map<string, string>();
/** A text cut to a width in pixels, if it is longer. */
function short(s: string, room: number, strong = false): string {
  const key = `${room}|${strong}|${s}`, known = cuts.get(key);
  if (known !== undefined) return known;
  pen.font = `${strong ? "600 13px" : "11.5px"} ${getComputedStyle(document.body).fontFamily}`;
  let out = s;
  for (let n = s.length; pen.measureText(out).width > room && n > 1;) out = `${s.slice(0, --n).trimEnd()}…`;
  if (cuts.size > 500) cuts.clear();
  cuts.set(key, out);
  return out;
}
const typeOf = (p: Project, id: string): string => p.blocks.find((x) => x.id === id)?.type ?? "";
/** A position given by a formula is left for the settings panel, so that dragging never throws a formula away. */
const canSlide = (p: Project, id: string) => { const m = p.blocks.find((x) => x.id === id)?.mount; return !!m && typeOf(p, m.on) !== "dish" && !references(m.at ?? "").length; };
const setAt = (p: Project, id: string, at: string) => { const b = p.blocks.find((x) => x.id === id); return b?.mount && b.mount.at !== at ? updateBlock(p, id, { mount: { ...b.mount, at } }) : p; };

export function deleteSelection() {
  const { selected, line, project, settings } = useApp.getState();
  if (selected) edit((p) => removePart(p, selected, settings.units), { selected: null });
  else if (line !== null && project.wires[line]) { const both = cableAt(project, line); edit((p) => ({ ...p, wires: p.wires.filter((_, i) => !both.includes(i)) }), { line: null }); }
  requestAnimationFrame(() => { if (document.activeElement === document.body) document.querySelector("main")?.focus({ preventScroll: true }); }); // what had the focus is gone
}

/** A copy beside the original, unmounted parts included. Lines aren't copied. */
export function duplicateSelection() {
  const { selected, project } = useApp.getState();
  const b = project.blocks.find((x) => x.id === selected);
  if (!b || b.type === "radio") return; // there can only be one
  const r = duplicatePart(project, selected!, units()), here = document.activeElement;
  edit(() => r.project, { selected: r.id });
  if (!here || here.matches("body,main") || here.closest("svg.diagram")) focusSelected();
}

/** Takes the keyboard to the selected part, as soon as it is drawn. Enter then goes on to its settings. */
export const focusSelected = () => requestAnimationFrame(() => document.querySelector<HTMLElement>(`svg.diagram [tabindex][data-block="${CSS.escape(useApp.getState().selected ?? "")}"]`)?.focus({ preventScroll: true }));

export function insertPart(part: PartId, target?: PartDrop | null, between?: Between) {
  const radio = part === "radio" && useApp.getState().project.blocks.find((b) => b.type === "radio");
  if (radio) { select(radio.id); useApp.setState({ dialog: null }); return; } // there can only be one
  const r = addPart(useApp.getState().project, part, { units: units(), ...(target ? { target } : {}), ...(between ? { between } : {}) });
  edit(() => r.project, { selected: r.id, dialog: null });
}
