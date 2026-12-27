// Antenna files: YAML that a person can read and write. docs/FILE-FORMAT.md describes them.
// Parts are listed by name, connections are lines such as `coax.antenna.pin to driven.arm1`, and anything without a simple form is JSON.

import { Document, isMap, isScalar, parseDocument, YAMLMap, type YAMLSeq } from "yaml";
import { cableAt, plugAt } from "./edits.ts";
import { type Block, type BlockType, type Mount, type Project, ProjectFileError, ProjectSchema, SOIL_LIMITS } from "./project.ts";
import { feedPlace, parseTerminal, propSpec, SPECS, terminalsOf } from "./specs.ts";

export const FILE_FORMAT = 2;

/** What files call each part. Some names stand for a type together with its kind. */
export const FILE_TYPES: [name: string, type: BlockType, kind?: string][] = [
  ["mast", "mast"], ["tree", "tree"], ["building", "building"], ["anchor point", "anchor"], ["boom", "boom"], ["element", "element"], ["wire", "wire"], ["radials", "radials"], ["counterpoise", "counterpoise"],
  ["coil", "load", "coil"], ["linear loading", "load", "linear"], ["trap", "load", "trap"], ["capacitor", "load", "capacitor"], ["resistor", "load", "resistor"],
  ["gamma match", "gamma", "gamma"], ["omega match", "gamma", "omega"], ["T match", "gamma", "tee"],
  ["hairpin", "stub", "hairpin"], ["shunt coil", "stub", "coil"], ["shunt capacitor", "stub", "capacitor"], ["shorted stub", "stub", "shorted"], ["open stub", "stub", "open"],
  ["L network", "network"], ["tuner", "tuner"], ["transformer", "transformer"], ["feedline", "feedline"], ["choke", "choke"], ["radio", "radio"],
];
const kindDefault = (type: BlockType) => String(SPECS[type].props.find((s) => s.key === "kind")?.default ?? "");
const typeName = (b: Block) => {
  const own = FILE_TYPES.filter(([, t]) => t === b.type);
  return (own.find(([, , kind]) => kind !== undefined && kind === (b.kind ?? kindDefault(b.type))) ?? own[0])[0];
};

/** `foldSpacing` is `fold spacing` in a file. */
export const spaced = (key: string) => key.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`);
const joined = (key: string) => key.trim().replace(/[ _-]+([A-Za-z])/g, (_, c: string) => c.toUpperCase());

const SIDES: [first: string[], second: string[]] = [["pin", "hot", "wire1", "side1", "rod", "rod1"], ["shield", "return", "wire2", "side2", "element", "rod2"]];
/** The terminal that a file means. Any usual name for the first or second side of a plug will do. */
function toRef(p: Project, text: string): string {
  const t = parseTerminal(text.trim()), b = t && p.blocks.find((x) => x.id === t.block);
  if (!t || !b) return text.trim();
  const all = terminalsOf(b, p), exact = all.find((x) => x.spec.id === t.terminal || x.spec.name === t.terminal);
  if (exact) return exact.ref;
  const [plug, side] = t.terminal.split("."), at = SIDES.findIndex((names) => names.includes(side)), mine = all.filter((x) => x.spec.plug?.id === plug);
  return at >= 0 && mine.length === 2 ? mine[at].ref : text.trim();
}
const nameOf = (p: Project, ref: string) => {
  const b = p.blocks.find((x) => ref.startsWith(`${x.id}.`)), t = b && terminalsOf(b, p).find((x) => x.ref === ref);
  return t?.spec.name ? `${b!.id}.${t.spec.name}` : ref;
};

// ---------- reading ----------

function fail(message: string): never { throw new ProjectFileError(message); }
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const asText = (v: unknown, where: string): string => (typeof v === "string" || typeof v === "number" ? String(v) : fail(`“${where}” should be a value such as 10.2 m.`));
const value = (v: unknown) => (typeof v === "number" ? String(v) : typeof v === "string" ? v.replace(/^(\d+)\s*AWG$/i, "#$1") : v);

/** `boom at 3.3 m`, or `mast at top, bonded`, with room for more as `{on: mast, up: 1 m}`. */
function readMount(v: unknown, where: string): Mount {
  const o = isRecord(v) ? v : { on: v }, m = /^\s*([^\s,]+)(?:\s+at\s+(.+?))?(\s*,\s*bonded)?\s*$/.exec(asText(o.on, `${where}.on`)) ?? fail(`“${where}” should be a part and a place on it, such as mast at top.`);
  const away = ["north", "west", "up"].map((k) => (o[k] === undefined ? null : asText(o[k], `${where}.${k}`)));
  return {
    on: m[1], ...(m[2] ?? o.at ? { at: m[2] ?? asText(o.at, `${where}.at`) } : {}),
    ...(away.some((x) => x !== null) ? { offset: away.map((x) => x ?? "0 m") as [string, string, string] } : {}),
    ...(o.turn === undefined ? {} : { turn: asText(o.turn, `${where}.turn`) }), ...(m[3] || o.bonded === true ? { bonded: true } : {}),
  };
}
const PLACING = ["on", "at", "north", "west", "up", "turn", "bonded"];

function readPart(id: string, v: unknown): Block {
  const where = `parts.${id}`, o = isRecord(v) ? v : fail(`“${where}” should list the settings of a part, starting with its type.`);
  const wanted = String(o.type ?? "").replace(/^\s*tie point\s*$/i, "anchor point"), known = FILE_TYPES.find(([name]) => name.toLowerCase() === wanted.trim().toLowerCase()) ?? fail(`“${where}” has ${wanted ? `the type “${wanted}”, which isn't known here` : "no type"}. Types are ${FILE_TYPES.map(([n]) => n).join(", ")}.`);
  const [, type, kind] = known, b: Record<string, unknown> = { id, type, ...(kind !== undefined && kind !== kindDefault(type) ? { kind } : {}) };
  if (type !== "wire" && o.on !== undefined) b.mount = readMount({ ...Object.fromEntries(PLACING.filter((k) => k in o).map((k) => [k, o[k]])), ...(isRecord(o.on) ? o.on : {}) }, where);
  for (const [key, x] of Object.entries(o)) {
    const k = joined(key);
    if (x === null) fail(`“${where}.${key}” is empty. Give it a value, or leave the line out. A # starts a comment here, so wire gauges are written like 14 AWG.`);
    if (key === "type" || (type !== "wire" && PLACING.includes(key))) continue;
    if (type === "wire" && (k === "from" || k === "to")) b[k] = readMount(x, `${where}.${k}`);
    else if (type === "wire" && k === "via") b.via = (Array.isArray(x) ? x : [x]).map((m, i) => readMount(m, `${where}.via ${i + 1}`));
    else if (k === "fed" && propSpec(b as Block, "fed")) Object.assign(b, typeof x === "boolean" ? { fed: x } : { fed: true, feed: asText(x, `${where}.fed`) });
    else if (k !== "id") b[k] = value(x);
  }
  return b as Block;
}

function readGround(v: unknown): Project["site"] {
  if (v === undefined || v === null) return { soil: "average" };
  if (!isRecord(v)) return { soil: asText(v, "ground").trim().toLowerCase().replace(/\s+/g, "-") };
  const n = (k: string, { min, max }: { min: number; max: number }) => { const x = v[k] === null ? NaN : Number(v[k]); return x >= min && x <= max ? x : fail(`“ground.${k}” should be a number from ${min} to ${max}.`); };
  return { soil: "custom", er: n("dielectric", SOIL_LIMITS.er), sigma: n("conductivity", SOIL_LIMITS.sigma) };
}

function readLines(p: Project, v: unknown): [string, string][] {
  const out: [string, string][] = [];
  for (const line of Array.isArray(v) ? v : v ? fail("“connections” should be a list, with lines such as - coax.radio to radio.antenna.") : []) {
    const ends = typeof line === "string" ? line.split(/\s+to\s+/) : Array.isArray(line) ? line.map(String) : [];
    if (ends.length !== 2) fail(`Can't read the connection “${typeof line === "string" ? line : JSON.stringify(line)}”. It should look like coax.antenna.pin to driven.arm1.`);
    const [a, b] = ends.map((x) => toRef(p, x)), both = [a, b].map((ref) => { const t = parseTerminal(ref), q = p.blocks.find((x) => x.id === t?.block); return q ? terminalsOf(q, p).filter((x) => x.spec.plug?.id === t!.terminal).map((x) => x.ref) : []; });
    if (both.every((x) => x.length === 2)) out.push([both[0][0], both[1][0]], [both[0][1], both[1][1]]);
    else out.push([a, b]);
  }
  return out;
}

export function parseProject(text: string): Project {
  const doc = parseDocument(text, { prettyErrors: true });
  if (doc.errors.length) fail(`This isn't an antenna file, or it is damaged.${doc.errors[0].linePos ? ` Line ${doc.errors[0].linePos[0].line} can't be read.` : ""}`);
  const v: unknown = doc.toJS();
  if (!isRecord(v) || (!("parts" in v) && !("blocks" in v))) return fail("This isn't an antenna file: it has no list of parts.");
  if ("blocks" in v) return fail("This file was made by an early version of the app, before the file format was settled. It can't be opened anymore.");
  if (Number(v.format) > FILE_FORMAT) return fail("This file was made by a newer version of the app.");
  if (v.parts !== null && !isRecord(v.parts)) return fail("“parts” should list parts by name.");
  const list = (x: unknown) => (Array.isArray(x) ? x.map(String) : typeof x === "string" ? x.split(/[,\s]+/).filter(Boolean) : undefined);
  const draft = {
    ...(String(v.name ?? "").trim() ? { name: String(v.name) } : {}), blocks: Object.entries(v.parts ?? {}).map(([id, x]) => readPart(id, x)), wires: [], site: readGround(v.ground),
    ...(list(v.bands) ? { bands: list(v.bands) } : {}), ...(isRecord(v.detail) ? { detail: v.detail } : {}), ...(isRecord(v.layout) ? { canvas: v.layout } : {}),
  };
  const r = ProjectSchema.safeParse(draft);
  if (!r.success) {
    const { path, message } = r.error.issues[0], [a, b, ...rest] = path, id = a === "blocks" && typeof b === "number" ? draft.blocks[b]?.id : undefined;
    return fail(`This file has a problem at “${(id ? ["parts", id, ...rest] : path).join(".") || "the top level"}”: ${message}`);
  }
  return { ...r.data, wires: readLines(r.data, v.connections) };
}

// ---------- writing ----------

const numeric = (v: unknown) => (typeof v === "string" && /^-?(0|[1-9]\d*)(\.\d+)?$/.test(v) && String(Number(v)) === v ? Number(v) : typeof v === "string" ? v.replace(/^#(\d+)$/, "$1 AWG") : v);
const nothing = (t: string) => /^-?0(\.0+)?\s*(m|ft|'|deg)?$/.test(t.trim());

function placing(m: Mount): Record<string, unknown> {
  const away = Object.fromEntries((m.offset ?? []).map((x, i) => [["north", "west", "up"][i], x]).filter(([, x]) => !nothing(x)));
  return { on: `${m.on}${m.at ? ` at ${m.at}` : ""}${m.bonded ? ", bonded" : ""}`, ...away, ...(m.turn && !nothing(m.turn) ? { turn: numeric(m.turn) } : {}) };
}
const mountText = (m: Mount) => { const o = placing(m); return Object.keys(o).length > 1 ? o : o.on; };

function writePart(b: Block): Record<string, unknown> {
  const { id: _id, type: _type, kind, name, mount, from, via, to, fed, feed: _feed, ...rest } = b, named = FILE_TYPES.some(([, t, k]) => t === b.type && k !== undefined);
  const out: Record<string, unknown> = { type: typeName(b), ...(name ? { name } : {}), ...(mount ? placing(mount) : {}), ...(from ? { from: mountText(from) } : {}), ...(via?.length ? { via: via.map(mountText) } : {}), ...(to ? { to: mountText(to) } : {}) };
  if (kind !== undefined && !named) out.kind = kind;
  const put = (key: string, v: unknown) => { if (v !== undefined && v !== "" && v !== null) out[spaced(key)] = numeric(v); };
  for (const s of SPECS[b.type].props) {
    if (s.key === "fed") { if (fed === true) out.fed = feedPlace(b); } else if (s.key in rest) put(s.key, rest[s.key]);
  }
  for (const [k, v] of Object.entries(rest)) if (!SPECS[b.type].props.some((s) => s.key === k)) put(k, v);
  return out;
}

/** One line for each connection, and one for both sides when a whole plug goes into another. */
const writeLines = (p: Project): string[] => p.wires.flatMap(([a, b], i) => {
  const both = cableAt(p, i);
  return both.length < 2 ? [`${nameOf(p, a)} to ${nameOf(p, b)}`] : both[0] === i ? [`${plugAt(p, a)!.ref} to ${plugAt(p, b)!.ref}`] : [];
});

const ABOUT = " Made with Antenna Builder. Sizes take units: 10.2 m, 33 ft 6 in, 14 AWG, 5 uH.\n A connection joins two terminals. Naming a whole plug, such as coax.radio, joins its pin and its shield.";

export function serializeProject(p: Project): string {
  const custom = p.site.soil === "custom";
  const doc = new Document({
    format: FILE_FORMAT, name: p.name, bands: p.bands,
    ground: custom ? { dielectric: p.site.er ?? 13, conductivity: p.site.sigma ?? 0.005 } : p.site.soil.replaceAll("-", " "),
    parts: Object.fromEntries(p.blocks.map((b) => [b.id, writePart(b)])), connections: writeLines(p),
    ...(p.detail && Object.keys(p.detail).length ? { detail: p.detail } : {}), ...(p.canvas && Object.keys(p.canvas).length ? { layout: p.canvas } : {}),
  });
  doc.commentBefore = ABOUT;
  const root = doc.contents as unknown as YAMLMap;
  const flow = (n: unknown) => { if (n && typeof n === "object" && "items" in n) (n as YAMLSeq).flow = true; };
  for (const pair of root.items) {
    const key = isScalar(pair.key) ? pair.key : null;
    if (key && ["parts", "connections", "detail", "layout"].includes(String(key.value))) key.spaceBefore = true;
    if (key && ["bands", "layout", "ground", "detail"].includes(String(key.value))) flow(pair.value);
    if (key?.value !== "parts" || !isMap(pair.value)) continue;
    pair.value.items.forEach((part, i) => {
      if (i && isScalar(part.key)) part.key.spaceBefore = true;
      if (isMap(part.value)) for (const setting of part.value.items) if (!(isScalar(setting.key) && setting.key.value === "via")) flow(setting.value);
      if (isMap(part.value)) for (const setting of part.value.items) if (setting.value && typeof setting.value === "object" && "items" in setting.value) for (const x of (setting.value as YAMLSeq).items) flow(x);
    });
  }
  return doc.toString({ lineWidth: 0, flowCollectionPadding: false });
}
