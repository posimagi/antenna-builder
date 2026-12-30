// Imported only by calculation workers. Neither engine has filesystem or network access.
import type { Mesh, MeshWire, Vec3 } from "@app/core";
import { boomLoads } from "./cards.ts";
import type { FrequencyResult } from "./types.ts";
import type { WireReply, WireTask } from "./wire.ts";
import "../../../vendor/sommerwire/engine.js";

function expand(m: Mesh) {
  const { copies = 0, sector = 0 } = m.symmetry ?? {};
  const wires: (MeshWire & { original: number })[] = [], starts: number[] = [];
  function add(i: number, k = 0) {
    const w = m.wires[i], a = k ? (2 * Math.PI * k) / copies : 0;
    const turn = ([x,y,z]: Vec3): Vec3 => [x*Math.cos(a)-y*Math.sin(a), x*Math.sin(a)+y*Math.cos(a), z];
    if (!k) starts[i] = wires.length;
    wires.push({ ...w, original: i, a: turn(w.a), b: turn(w.b) });
  }
  for (let k = 0; k < copies; k++) for (let i = 0; i < sector; i++) add(i,k);
  for (let i = sector; i < m.wires.length; i++) add(i);
  return { wires, ports: m.ports.map(p => ({ wire: starts[p.wire], end: p.end })) };
}

interface Wasm {
  memory: WebAssembly.Memory;
  reserve(n: number): number;
  run(): number;
  length(): number;
}

function galerkin({ mesh, f, grid, sweep }: WireTask, wasm: Wasm): FrequencyResult {
  const { wires, ports } = expand(mesh), n = ports.length, g = mesh.ground;
  const data = [f, g.kind === "real" ? g.er : g.kind === "perfect" ? -1 : 0, g.kind === "real" ? g.sigma : 0,
    grid?.thetas ?? 0, grid?.phis ?? 0, grid?.dTheta ?? 0, grid?.dPhi ?? 0, n, +sweep];
  const ends: number[][] = [];
  let count = 0;
  for (const w of wires) {
    const split = !!w.boom?.length;
    ends.push([count, count + (split ? w.segments - 1 : 0)]);
    count += split ? w.segments : 1;
  }
  for (const { wire, end } of ports) data.push(ends[wire][end], end ? (wires[wire].boom?.length ? 1 : wires[wire].segments) : 0, end ? -1 : 1);
  for (const w of wires) {
    const loads = boomLoads(w);
    const at = (j: number) => j === w.segments ? w.b : w.a.map((x,i) => x + (w.b[i] - x) * j / w.segments);
    const step = loads.length ? 1 : w.segments;
    for (let j = 0; j < w.segments; j += step) data.push(...at(j), ...at(j+step), w.radius, step, w.insulation?.thickness ?? 0,
      w.insulation?.er ?? 1, w.conductivity ?? 0, loads.find(x => x.segment === j + 1)?.henriesPerMetre ?? 0);
  }
  const ptr = wasm.reserve(data.length);
  new Float64Array(wasm.memory.buffer, ptr, data.length).set(data);
  const address = wasm.run();
  const values = new Float64Array(wasm.memory.buffer, address, wasm.length());
  if (values[0] !== 0) throw new Error(new TextDecoder().decode(Uint8Array.from(values.subarray(1))));
  let k = 1 + 2*n*n;
  const y = values.slice(1, k), result: FrequencyResult = { f, ports: n, y };
  if (grid) {
    const a = mesh.segments * 2, b = grid.thetas * grid.phis * 4;
    result.grid = grid;
    result.currents = new Float32Array(n*a);
    result.fields = new Float32Array(n*b);
    for (let i = 0; i < n; i++) {
      result.currents.set(values.subarray(k, k+a), i*a); k += a;
      result.fields.set(values.subarray(k, k+b), i*b); k += b;
    }
  }
  if (k !== values.length) throw new Error("Galerkin divided a wire at the soil boundary. Split the wire there before trying again.");
  return result;
}

interface Solution {
  sources: { Ir: number; Ii: number }[];
  segCur: { re: number; im: number }[];
  mesh: { segs: { wire: number; p0: Vec3; p1: Vec3 }[] };
  mirrorMix: boolean;
  warnings: string[];
}
interface Sommerwire {
  solve(model: object, f: number): Solution;
  makePattern(solution: Solution, model: object): { ring(el: number, az: number[], put: (j: number, gain: { tot: number }) => void): void };
}

function sommerwire({ mesh, f, grid }: WireTask): FrequencyResult {
  const { MM } = globalThis as unknown as { MM: Sommerwire };
  const { wires, ports } = expand(mesh), { wire, end } = ports[0], g = mesh.ground;
  const cover = wires.find(w => w.insulation)?.insulation;
  const density = wires.find(w => w.autoDensity)?.autoDensity ?? 40;
  const model = {
    conductivities: wires.map(w => w.conductivity ?? Infinity), seg: { dm1: density * 10, dm2: density, sc: 2, ec: 1 },
    ground: g.kind === "real" ? { type: 2, height: 0, eps: g.er, sigma: g.sigma, nf: "sommerfeld" } : { type: g.kind === "free" ? 0 : 1 },
    wires: wires.map(({ a, b, radius, segments, autoDensity }) => ({ x1:a[0], y1:a[1], z1:a[2], x2:b[0], y2:b[1], z2:b[2], r:radius, seg:autoDensity ? -1 : segments })),
    sources: [{ pos: "w" + (wire + 1) + (end ? "e" : "b") }],
    ins: cover && { t: cover.thickness*1000, er: cover.er, wires: wires.flatMap((w,i) => w.insulation ? [i] : []) },
  };
  const solved = MM.solve(model, f);
  if (solved.mirrorMix) throw new Error("Sommerwire would replace the soil with perfect ground. Add an explicit ground system.");
  if (!solved.sources.length) throw new Error("Sommerwire couldn't place the feedpoint on this conductor.");
  const warning = solved.warnings.find(s => /^(To stay within|Not joined:|Joined only by chance|Wire ends close together|Wires crossing without)/i.test(s));
  if (warning) throw new Error(warning);
  const { Ir, Ii } = solved.sources[0], y = new Float64Array([Ir, Ii]);
  if (!grid) return { f, y, ports: 1 };
  const power = new Float32Array(grid.thetas * grid.phis), pattern = MM.makePattern(solved, model);
  const az = Array.from({ length: grid.phis }, (_, i) => i * grid.dPhi);
  for (let i = 0; i < grid.thetas; i++) pattern.ring(90 - i*grid.dTheta, az, (j,v) => { power[j*grid.thetas+i] = v.tot; });
  const samples = Float64Array.from(solved.mesh.segs.flatMap(s => [wires[s.wire].original, ...s.p0, ...s.p1]));
  const currents = Float32Array.from(solved.segCur.flatMap(i => [i.re, i.im]));
  return { f, y, ports: 1, grid, power, currents, samples };
}

export function wireRuntime(bytes: BufferSource) {
  let wasm: Wasm | undefined;
  return (task: WireTask): WireReply => {
    try {
      if (task.id === "galerkin" && !wasm) wasm = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports as unknown as Wasm;
      const result = task.id === "galerkin" ? galerkin(task, wasm!) : sommerwire(task);
      if ([result.y, result.currents, result.power, result.fields].some(v => v && !v.every(Number.isFinite)) ||
          !Array.from({ length: result.ports }, (_, i) => result.y[2*i*(result.ports+1)]).every(r => r > 0))
        throw new Error("The engine returned an invalid result. Check the wire positions and calculation detail.");
      return { result };
    } catch (e) {
      wasm = undefined;
      return { error: e instanceof Error ? e.message : String(e) };
    }
  };
}
