import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import type { Focus } from "@app/analysis";
import type { Compiled, Vec3 } from "@app/core";
import { facing, format } from "@app/core";
import { standing } from "./posts.ts";
import { web } from "./platform.ts";
import { groundOf } from "@app/parts";
import { logRadius } from "./charts/scale.ts";
import { Guard } from "./panels/Guard.tsx";
import { select, useApp } from "./store.ts";

/** Colors come from the style sheet, so that both themes stay in one place. */
function useColors() {
  const read = () => {
    const s = getComputedStyle(document.documentElement), c = (n: string) => new THREE.Color(s.getPropertyValue(n).trim() || "#888");
    return { support: c("--support"), metal: c("--metal"), quiet: c("--metal-quiet"), hot: c("--metal-hot"), sel: c("--sel"), line: c("--grid"), now: c("--now"), north: c("--muted") };
  };
  const [colors, set] = useState(read);
  useEffect(() => {
    const observer = new MutationObserver(() => set(read()));
    observer.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);
  return colors;
}

interface Group { block: string; ends: number[]; colors: number[]; width: number }

function Lines({ g, onPick }: { g: Group; onPick: () => void }) {
  const size = useThree((s) => s.size), invalidate = useThree((s) => s.invalidate);
  const object = useMemo(() => {
    const geo = new LineSegmentsGeometry(), mat = new LineMaterial({ vertexColors: true, toneMapped: false, transparent: true, linewidth: g.width });
    geo.setPositions(g.ends); geo.setColors(g.colors);
    const o = new LineSegments2(geo, mat);
    o.renderOrder = 1; // on top of the pattern, and in the exact colors of the style sheet, so that they match the scale for the current
    return o;
  }, [g]);
  useEffect(() => { object.material.resolution.set(size.width, size.height); invalidate(); }, [object, size, invalidate]);
  useEffect(() => () => { object.geometry.dispose(); object.material.dispose(); }, [object]);
  return <primitive object={object} onClick={(e: { stopPropagation(): void; delta: number }) => { if (e.delta < 4) { e.stopPropagation(); onPick(); } }} />;
}

/** Copies of a ring, spelled out for drawing. */
function expand(c: Compiled) {
  return c.outlines.flatMap((o) => o.lines.map(([a, b]) => ({ block: o.block, a, b }))).concat(c.strands.flatMap((s) => {
    const n = s.copies?.count ?? 1, o = s.copies?.center ?? [0, 0, 0];
    return Array.from({ length: n }, (_, k) => {
      const t = (2 * Math.PI * k) / n, turn = (v: Vec3): Vec3 => k ? [o[0] + (v[0] - o[0]) * Math.cos(t) - (v[1] - o[1]) * Math.sin(t), o[1] + (v[0] - o[0]) * Math.sin(t) + (v[1] - o[1]) * Math.cos(t), v[2]] : v;
      return s.pieces.map((p) => ({ block: s.block, a: turn(p.a), b: turn(p.b) }));
    }).flat();
  }));
}

/** A pattern with steps of at least 1°, which is as fine as this view can show. Each point has the highest gain around it, so that no narrow beam gets lost. */
function coarser({ grid: g, gain }: Focus["pattern"]): Pick<Focus["pattern"], "grid" | "gain"> {
  const [k, n] = [g.dTheta, g.dPhi].map((d) => Math.max(1, Math.round(1 / d))), half = Math.floor(k / 2), side = Math.floor(n / 2); // around the compass, the steps can be 5° already
  if (k * n < 2 || (g.thetas - 1) % k || (g.phis - 1) % n) return { grid: g, gain };
  const grid = { ...g, thetas: (g.thetas - 1) / k + 1, phis: (g.phis - 1) / n + 1, dTheta: g.dTheta * k, dPhi: g.dPhi * n }, out = new Float32Array(grid.thetas * grid.phis).fill(-999), round = g.phis - 1;
  for (let p = 0; p < grid.phis; p++) for (let t = 0; t < grid.thetas; t++) {
    let most = -999;
    for (let i = -side; i <= side; i++) { const row = ((p * n + i + round) % round) * g.thetas; for (let j = Math.max(0, t * k - half); j <= Math.min(g.thetas - 1, t * k + half); j++) most = Math.max(most, gain[row + j]); }
    out[p * grid.thetas + t] = most;
  }
  return { grid, gain: out };
}

function PatternSurface({ focus, size, at: from, color }: { focus: Focus; size: number; at: Vec3; color: THREE.Color }) {
  const drawn = useMemo(() => coarser(focus.pattern), [focus]);
  const geometry = useMemo(() => {
    const { grid, gain } = drawn, at: number[] = [], index: number[] = [], top = focus.figures.gain;
    for (let p = 0; p < grid.phis; p++) for (let t = 0; t < grid.thetas; t++) {
      const r = size * logRadius(gain[p * grid.thetas + t], top), th = (t * grid.dTheta * Math.PI) / 180, ph = (p * grid.dPhi * Math.PI) / 180;
      at.push(r * Math.sin(th) * Math.cos(ph), r * Math.sin(th) * Math.sin(ph), r * Math.cos(th));
      if (p < grid.phis - 1 && t < grid.thetas - 1) { const i = p * grid.thetas + t, j = i + grid.thetas; index.push(i, i + 1, j, j, i + 1, j + 1); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  }, [drawn, size]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <group position={from}>
      <mesh geometry={geometry} raycast={() => null}><meshLambertMaterial color={color} transparent opacity={0.34} side={THREE.DoubleSide} depthWrite={false} /></mesh>
      <mesh geometry={geometry} raycast={() => null}><meshBasicMaterial color={color} wireframe transparent opacity={0.13 * Math.min(1, drawn.grid.dTheta / 2) ** 1.5} depthWrite={false} /></mesh>
    </group>
  );
}

/** Turns and zooms the 3D view, for its keys and its buttons. */
export const camera: { current: ((key: string) => boolean) | null } = { current: null };

/** Where to look, and from how far, so that all points are in the picture. `below` is the part of its height that the line at the bottom covers. */
function fit(points: Vec3[], center: Vec3, from: THREE.Vector3, eye: THREE.PerspectiveCamera, below: number) {
  const right = new THREE.Vector3(0, 0, 1).cross(from).normalize(), up = from.clone().cross(right), at = new THREE.Vector3();
  const tall = Math.tan((eye.fov * Math.PI) / 360), side = tall * eye.aspect * 0.95, top = tall * 0.95, low = tall * (0.97 - 2 * below);
  let r = -Infinity, l = -Infinity, u = -Infinity, d = -Infinity;
  for (const p of points) {
    at.set(p[0] - center[0], p[1] - center[1], p[2] - center[2]);
    const x = at.dot(right), y = at.dot(up), z = at.dot(from);
    r = Math.max(r, x + side * z); l = Math.max(l, side * z - x); u = Math.max(u, y + top * z); d = Math.max(d, low * z - y);
  }
  const far = Math.max((r + l) / (2 * side), (u + d) / (top + low));
  return { far, target: new THREE.Vector3(...center).addScaledVector(right, (r - l) / 2).addScaledVector(up, (u - top * far + low * far - d) / 2) };
}

/** From where the view looks at first, so that this direction goes to the right. */
const opening = (fx: number, fy: number) => new THREE.Vector3(0.34 * fx + 0.82 * fy, 0.34 * fy - 0.82 * fx, 0.42).normalize();

/** `front` goes to the right at first, as in the drawing. `subject` is the middle of the conductors, and `small` the closest view of them. */
function Rig({ center, radius, subject, small, outline, opened, front: [fx, fy] }: { center: Vec3; radius: number; subject: Vec3; small: number; outline: Vec3[]; opened: number; front: [number, number] }) {
  const { camera: view, gl, invalidate } = useThree(), eye = view as THREE.PerspectiveCamera, controls = useRef<OrbitControls | null>(null), fitted = useRef(0), last = useRef(-1), aimed = useRef(new THREE.Vector3()), [again, setAgain] = useState(0);
  const about = useRef(subject), aspect = useRef(0);
  const lastFit = useRef<{ target: THREE.Vector3; position: THREE.Vector3 } | null>(null);
  const { width, height } = useThree(s => s.size);
  about.current = subject;
  useEffect(() => {
    const c = new OrbitControls(eye, gl.domElement);
    c.addEventListener("change", () => {
      const near = Math.min(fitted.current / 200, eye.position.distanceTo(c.target) / 20);
      if (Math.abs(near / eye.near - 1) > 0.01) { eye.near = near; eye.updateProjectionMatrix(); }
      invalidate();
    });
    c.maxPolarAngle = Math.PI * 0.55;
    c.zoomToCursor = true;
    /** Zooming in ends at what the view turns about. That is as far away as the antenna then, which can be much smaller than its mast. */
    const aim = () => {
      const ahead = c.target.clone().sub(eye.position).normalize(), far = new THREE.Vector3(...about.current).sub(eye.position).dot(ahead);
      if (far > 0) c.target.copy(eye.position).addScaledVector(ahead, far);
    };
    const wheel = (e: WheelEvent) => {
      if (web && (e.ctrlKey || e.metaKey)) e.stopPropagation(); // Leave browser zoom to the browser.
      else aim();
    };
    gl.domElement.addEventListener("wheel", wheel, { capture: true, passive: true });
    controls.current = c;
    fitted.current = 0;
    /** The arrow keys turn the view, plus and minus go closer and back, and 0 starts afresh. */
    camera.current = (key) => {
      if (key === "0") { last.current = -1; setAgain((n) => n + 1); return true; }
      const by = { ArrowLeft: [-10, 0, 1], ArrowRight: [10, 0, 1], ArrowUp: [0, 8, 1], ArrowDown: [0, -8, 1], "+": [0, 0, 0.85], "=": [0, 0, 0.85], "-": [0, 0, 1 / 0.85] }[key];
      if (!by) return false;
      if (by[2] !== 1) aim();
      const from = eye.position.clone().sub(c.target), far = Math.min(c.maxDistance, Math.max(c.minDistance, from.length() * by[2])), turn = Math.atan2(from.y, from.x) + (by[0] * Math.PI) / 180, up = Math.max(-0.14, Math.min(1.55, Math.asin(from.z / from.length()) + (by[1] * Math.PI) / 180));
      if (by[2] < 1) c.target.lerp(new THREE.Vector3(...about.current), 0.3); // the antenna comes to the middle
      eye.position.copy(c.target).add(new THREE.Vector3(Math.cos(up) * Math.cos(turn), Math.cos(up) * Math.sin(turn), Math.sin(up)).multiplyScalar(far));
      c.update(); invalidate();
      return true;
    };
    return () => { camera.current = null; gl.domElement.removeEventListener("wheel", wheel, { capture: true }); c.dispose(); };
  }, [eye, gl, invalidate]);
  useEffect(() => {
    const c = controls.current;
    if (!c || width < 1 || height < 1) return;
    c.minDistance = small;
    // Fit a rotating phone or resized pane until the user moves the camera.
    const previous = lastFit.current;
    const moved = previous && (!previous.target.equals(c.target) || !previous.position.equals(eye.position));
    const resize = !moved && Math.abs(width / height / aspect.current - 1) >= 0.15;
    if (last.current === opened && fitted.current && !resize && radius / fitted.current < 1.15 && radius / fitted.current > 0.6 && aimed.current.distanceTo(new THREE.Vector3(...center)) < radius * 0.3) return;
    aspect.current = width / height;
    const from = last.current === opened && fitted.current ? eye.position.clone().sub(c.target).normalize() : opening(fx, fy);
    fitted.current = radius; last.current = opened; aimed.current.set(...center);
    const { far, target } = fit(outline, center, from, eye, 34 / Math.max(120, gl.domElement.clientHeight));
    c.maxDistance = far * 5; // small, but still there
    c.target.copy(target);
    eye.position.copy(target).addScaledVector(from, far);
    eye.near = radius / 200; eye.far = radius * 60;
    eye.updateProjectionMatrix();
    c.update();
    lastFit.current = { target: c.target.clone(), position: eye.position.clone() };
    invalidate();
  }, [eye, gl, radius, small, outline, opened, center, fx, fy, invalidate, again, width, height]);
  return null;
}

function North({ size, at, color }: { size: number; at: Vec3; color: THREE.Color }) {
  const map = useMemo(() => {
    const c = document.createElement("canvas"); c.width = c.height = 64;
    const x = c.getContext("2d")!; x.font = "600 44px 'Segoe UI', sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = `#${color.getHexString()}`; x.fillText("N", 32, 34);
    return new THREE.CanvasTexture(c);
  }, [color]);
  useEffect(() => () => map.dispose(), [map]);
  return <sprite position={at} scale={size} renderOrder={2}><spriteMaterial map={map} depthWrite={false} depthTest={false} /></sprite>; // easy to read behind the pattern, too
}

/** Size of the pattern, compared with the antenna. */
const PATTERN = 1.1;

export function View3d({ hidden }: { hidden: boolean }) {
  const c = useApp((s) => s.compiled), project = useApp((s) => s.project), selected = useApp((s) => s.selected), focus = useApp((s) => s.answers[s.band]?.focus), fresh = useApp((s) => s.fresh);
  const system = useApp((s) => s.settings.units), opened = useApp((s) => s.opened), colors = useColors(), [surface, setSurface] = useState(true), [antenna, setAntenna] = useState(true);
  const pieces = useMemo(() => expand(c), [c]), free = useApp((s) => groundOf(s.project).kind === "free");

  const posts = useMemo(() => {
    const ends = pieces.flatMap((q) => [q.a, q.b]), middle = [0, 1, 2].map((i) => ends.reduce((n, q) => n + q[i], 0) / (ends.length || 1)) as unknown as Vec3;
    return c.supports.flatMap((s) => standing(project, c, s, middle).map(([a, b]) => ({ block: s.block, a, b })));
  }, [pieces, project, c]);

  const from = c.aperture?.at, front = useMemo(() => facing(project, c), [project, c]), [fx, fy] = front;
  /** `base` is where the pattern starts: on the ground below the antenna, or in the middle of it in free space. That of a dish starts there. */
  const { center, base, radius, subject, small, mark, outline } = useMemo(() => {
    const metal = pieces.flatMap((p) => [p.a, p.b]), pts = [...metal, ...posts.flatMap((s) => [s.a, s.b])];
    if (!pts.length) return { center: [0, 0, 2] as Vec3, base: [0, 0, 0] as Vec3, radius: 6, subject: [0, 0, 2] as Vec3, small: 0.1, mark: [7, 0, 0] as Vec3, outline: [[-6, -6, 0], [7, -6, 0], [-6, 6, 0], [7, 6, 0], [0, 0, 6]] as Vec3[] };
    const around = (all: Vec3[]) => { const ends = [Math.min, Math.max].map((f) => [0, 1, 2].map((i) => all.reduce((n, p) => f(n, p[i]), all[0][i]))); return { lo: ends[0], hi: ends[1] }; };
    const middle = (lo: number[], hi: number[]) => lo.map((l, i) => (l + hi[i]) / 2) as unknown as Vec3, half = (lo: number[], hi: number[]) => Math.hypot(...lo.map((l, i) => hi[i] - l)) / 2;
    const own = around(metal.length ? metal : pts), { lo, hi } = around(pts);
    if (!free) lo[2] = Math.min(lo[2], 0); // the ground below belongs to it, even if nothing stands on it
    const mid = middle(lo, hi), radius = half(lo, hi) || 0.3, size = radius * PATTERN, base: Vec3 = from ?? [mid[0], mid[1], free ? mid[2] : 0];
    // The room that a pattern can take, whatever its shape turns out to be, so that the view stays put when the results come in or when it is hidden.
    const room = (free ? [-90, -50, -12, 12, 50, 90] : [12, 50, 90]).flatMap((up) => Array.from({ length: 16 }, (_, i): Vec3 => {
      const e = (up * Math.PI) / 180, a = (i * Math.PI) / 8;
      return [base[0] + size * Math.cos(e) * Math.cos(a), base[1] + size * Math.cos(e) * Math.sin(a), base[2] + size * Math.sin(e)];
    }));
    // The N for north is always in sight at first: right past the pattern, or farther out where it would be behind it.
    const mark: Vec3 = [base[0] + size * (opening(fx, fy).x < -0.6 ? 2.9 : 1.1), base[1], free ? base[2] : 0];
    return { center: mid, base, radius, subject: middle(own.lo, own.hi), small: Math.max(1e-6, half(own.lo, own.hi) / 50), mark, outline: [...pts, ...room, mark] };
  }, [pieces, posts, free, from, fx, fy]);

  const groups = useMemo(() => {
    const out = new Map<string, Group>(), shapes = new Set(c.outlines.map((o) => o.block)), current = fresh ? focus?.currents : null, most = current ? Math.max(...current.amps) || 1 : 1;
    const add = (block: string, a: ArrayLike<number>, b: ArrayLike<number>, color: THREE.Color, width: number) => {
      const g = out.get(block) ?? { block, ends: [], colors: [], width };
      g.ends.push(a[0], a[1], a[2], b[0], b[1], b[2]);
      g.colors.push(color.r, color.g, color.b, color.r, color.g, color.b);
      out.set(block, g);
    };
    for (const s of posts) add(s.block, s.a, s.b, selected === s.block ? colors.sel : colors.support, selected === s.block ? 4 : 3);
    if (current) {
      const tint = new THREE.Color();
      current.amps.forEach((amps, i) => {
        const block = current.blocks[i], on = selected === block;
        tint.copy(colors.quiet).lerp(colors.hot, Math.sqrt(amps / most));
        add(block, current.ends.subarray(i * 6, i * 6 + 3), current.ends.subarray(i * 6 + 3, i * 6 + 6), tint, on ? 5.5 : 3);
      });
    }
    for (const p of current ? pieces.filter((q) => shapes.has(q.block)) : pieces) add(p.block, p.a, p.b, selected === p.block ? colors.sel : colors.metal, selected === p.block ? 5.5 : 3);
    return [...out.values()];
  }, [posts, pieces, c, focus, fresh, colors, selected]);

  const grid = useMemo(() => { const unit = system === "feet" ? 0.3048 : 1, raw = (radius * 2.6) / 10 / unit, p = 10 ** Math.floor(Math.log10(raw)), step = (raw / p > 5 ? 10 * p : raw / p > 2 ? 5 * p : raw / p > 1 ? 2 * p : p) * unit; return { step, size: step * 10 }; }, [radius, system]);
  const [north, west] = base.map((x) => Math.round(x / grid.step) * grid.step || 0); // below the antenna, with its lines at whole steps
  const lines = useMemo(() => { const g = new THREE.GridHelper(grid.size * 2, 20, colors.line, colors.line); g.rotation.x = Math.PI / 2; g.position.set(north, west, 0); return g; }, [grid, colors, north, west]);
  return (
    <div className="view3d" hidden={hidden}>
      <Guard instead={<p className="empty">The 3D view requires WebGL.</p>}>
        <Canvas frameloop="demand" dpr={[1, 2]} camera={{ fov: 38, up: [0, 0, 1], position: [10, -24, 14] }} onPointerMissed={() => select(null)} role="img" aria-label="Antenna in three dimensions. The arrow keys turn it, and plus and minus zoom." tabIndex={0}
          onKeyDown={(e) => { if (!e.ctrlKey && !e.metaKey && !e.altKey && camera.current?.(e.key)) e.preventDefault(); }}>
          <ambientLight intensity={1.6} /><directionalLight position={[-3, -4, 6]} intensity={1.7} />
          <primitive object={lines} />
          <North size={radius * 0.32} at={mark} color={colors.north} />
          {antenna && groups.map((g) => <Lines key={g.block} g={g} onPick={() => select(g.block)} />)}
          {surface && focus && <PatternSurface focus={focus} size={radius * PATTERN} at={base} color={colors.now} />}
          <Rig center={center} radius={radius} subject={subject} small={small} outline={outline} opened={opened} front={front} />
        </Canvas>
      </Guard>
      <div className="overlay"><span><b>Grid</b> {format(grid.step, "length", system).replace(/\.00 /, " ")}</span>
        {antenna && focus?.currents?.amps.length ? <span className="amps"><b>Current</b> Low <i /> High</span> : null}
        <span className="grow" />
        <div><button disabled={!focus} onClick={() => setSurface(!surface)}>{surface ? "Hide pattern" : "Show pattern"}</button><button onClick={() => setAntenna(!antenna)}>{antenna ? "Hide antenna" : "Show antenna"}</button></div></div>
    </div>
  );
}
