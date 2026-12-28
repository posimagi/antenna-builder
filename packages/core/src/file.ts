// Antenna files: YAML that a person can read and write. docs/FILE-FORMAT.md describes them.
// Parts are listed by name, connections are lines such as `coax.antenna.pin to driven.arm1`, and anything without a simple form is JSON.

import { Document, isMap, isScalar, parseDocument, YAMLMap, type YAMLSeq } from "yaml";
import { cableAt, plugAt } from "./edits.ts";
import { type Block, type BlockType, type Mount, type Project, ProjectFileError, ProjectSchema, SOIL_LIMITS } from "./project.ts";
import { feedPlace, meantBy, parseTerminal, placeFrom, plainWord, propSpec, SPECS, type Terminal, terminalsOf, wireSetBy } from "./specs.ts";

export const FILE_FORMAT = 2;

/** What files call each part. Some names stand for a type together with its kind. */
export const FILE_TYPES: [name: string, type: BlockType, kind?: string][] = [
  ["mast", "mast"], ["tree", "tree"], ["building", "building"], ["anchor point", "anchor"], ["boom", "boom"], ["element", "element"], ["wire", "wire"], ["radials", "radials"], ["counterpoise", "counterpoise"], ["dish", "dish"], ["feedhorn", "horn"],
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
const list = (all: string[]) => (all.length < 3 ? all.join(" and ") : `${all.slice(0, -1).join(", ")}, and ${all.at(-1)}`);
/** The name of a part as the file has it, also where it is written in capitals somewhere else. */
const idIn = (blocks: readonly { id: string }[], name: string): string => {
  if (blocks.some((b) => b.id === name)) return name;
  const same = blocks.filter((b) => b.id.toLowerCase() === name.toLowerCase());
  return same.length === 1 ? same[0].id : /^ground$/i.test(name) ? "ground" : name;
};
/**
 * The terminal that a file means, or both of a plug, or why there is none. Any usual name for the first or second side of a plug will do, and so does
 * the name of a part that has only one plug.
 */
function toTerminals(p: Project, text: string): Terminal[] | string {
  const t = parseTerminal(text.trim()), named = t?.block ?? text.trim(), b = p.blocks.find((x) => x.id === idIn(p.blocks, named));
  if (!b) return `There is no part called “${named}” in this file`;
  const all = terminalsOf(b, p), plugs = [...new Set(all.flatMap((x) => x.spec.plug?.id ?? []))], want = t?.terminal.toLowerCase() ?? (plugs.length === 1 ? plugs[0].toLowerCase() : "");
  const exact = all.find((x) => x.spec.id.toLowerCase() === want || x.spec.name?.toLowerCase() === want);
  if (exact) return [exact];
  const [plug, side] = want.split("."), at = SIDES.findIndex((names) => names.includes(side)), mine = all.filter((x) => x.spec.plug?.id.toLowerCase() === plug);
  if (mine.length === 2 && (at >= 0 || side === undefined)) return side === undefined ? mine : [mine[at]];
  return `“${b.id}” has ${all.length ? `the terminals ${list(all.map((x) => x.spec.name ?? x.spec.id))}` : "no terminals"}`;
}
const nameOf = (p: Project, ref: string) => {
  const b = p.blocks.find((x) => ref.startsWith(`${x.id}.`)), t = b && terminalsOf(b, p).find((x) => x.ref === ref);
  return t?.spec.name ? `${b!.id}.${t.spec.name}` : ref;
};

// ---------- reading ----------

function fail(message: string): never { throw new ProjectFileError(message); }
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const asText = (v: unknown, where: string): string => (typeof v === "string" || typeof v === "number" ? String(v) : fail(`“${where}” should be a single value.`));
const value = (v: unknown) => (typeof v === "number" ? String(v) : typeof v === "string" ? v.replace(/^(\d+)\s*AWG$/i, "#$1") : v);

/** `boom at 3.3 m`, or `mast at top, bonded`, with room for more as `{on: mast, up: 1 m}`. */
function readMount(v: unknown, where: string): Mount {
  const o = isRecord(v) ? v : { on: v }, m = /^\s*([^\s,]+)(?:\s+at\s+(.+?))?(\s*,\s*bonded)?\s*$/.exec(asText(o.on, `${where}.on`)) ?? fail(`“${where}” should be a part and a place on it, such as mast at top.`);
  const away = ["north", "west", "up"].map((k) => (o[k] === undefined ? null : asText(o[k], `${where}.${k}`)));
  return {
    on: m[1], ...(m[2] ?? o.at ? { at: placeFrom(m[2] ?? asText(o.at, `${where}.at`)) } : {}),
    ...(away.some((x) => x !== null) ? { offset: away.map((x) => x ?? "0 m") as [string, string, string] } : {}),
    ...(o.turn === undefined ? {} : { turn: asText(o.turn, `${where}.turn`) }), ...(m[3] || yes(o.bonded) === true ? { bonded: true } : {}),
  };
}
const PLACING = ["on", "at", "north", "west", "up", "turn", "bonded"];
/** For people. The app only keeps it. */
const REMARKS = ["note", "notes", "comment", "comments", "remark", "remarks"];
/** “yes” is a word in YAML 1.2, but meant as true. */
const yes = (v: unknown): unknown => (typeof v !== "string" ? v : /^\s*(yes|true|on)\s*$/i.test(v) ? true : /^\s*(no|false|off)\s*$/i.test(v) ? false : v);

/** What a file says that has no effect, in words. */
type Say = (note: string) => void;

function readPart(id: string, v: unknown, say: Say): Block {
  const where = `parts.${id}`, given = isRecord(v) ? v : fail(`“${where}” should list the settings of a part, starting with its type.`);
  const o = Object.fromEntries(Object.entries(given).map(([k, x]) => [["type", "name", "from", "to", "via", "fed", ...PLACING].find((w) => w === k.trim().toLowerCase()) ?? k, x]));
  const wanted = (typeof o.type === "string" || typeof o.type === "number" ? String(o.type) : "").replace(/^\s*tie point\s*$/i, "anchor point"), known = FILE_TYPES.find(([name]) => plainWord(name) === plainWord(wanted)) ?? fail(`“${where}” has ${wanted ? `the type “${wanted}”, which isn't known here` : "no type"}. Types are ${FILE_TYPES.map(([n]) => n).join(", ")}.`);
  const [, type, kind] = known, b: Record<string, unknown> = { id, type, ...(kind !== undefined && kind !== kindDefault(type) ? { kind } : {}) };
  if (type !== "wire" && o.on !== undefined) b.mount = readMount({ ...Object.fromEntries(PLACING.filter((k) => k in o).map((k) => [k, o[k]])), ...(isRecord(o.on) ? o.on : {}) }, where);
  for (const [key, x] of Object.entries(o)) {
    const k = SPECS[type].props.find((s) => plainWord(s.key) === plainWord(key))?.key ?? joined(key);
    if (x === null && /^\d/.test(key)) fail(`“${where}” has “${key}” without a name. Between braces, a comma separates settings, so decimals need a point there.`);
    if (x === null) fail(`“${where}.${key}” is empty. Give it a value, or leave the line out. A # starts a comment here, so wire gauges are written like 14 AWG.`);
    if (key === "type" || (type !== "wire" && PLACING.includes(key))) continue;
    if (key === "name") b.name = typeof x === "boolean" ? String(x) : asText(x, `${where}.name`);
    else if (type === "wire" && (k === "from" || k === "to")) b[k] = readMount(x, `${where}.${k}`);
    else if (type === "wire" && k === "via") b.via = (Array.isArray(x) ? x : [x]).map((m, i) => readMount(m, `${where}.via ${i + 1}`));
    else if (k === "fed" && propSpec(b as Block, "fed")) { const fed = yes(x); Object.assign(b, typeof fed === "boolean" ? { fed } : { fed: true, feed: placeFrom(asText(x, `${where}.fed`)) }); }
    else if (k !== "id") {
      const s = propSpec(b as Block, k), typed = value(x), set = typeof typed === "string" ? typed : "";
      if (!s && !REMARKS.includes(k)) say(`This file sets “${key.trim()}” of ${id}, which isn't known here. It has no effect.`);
      b[k] = s?.kind === "flag" ? (typeof yes(x) === "boolean" ? yes(x) : x) : s?.kind === "place" && set ? placeFrom(set) : (s?.choices && set && meantBy(set, s.choices)) || typed;
    }
  }
  if (type === "wire" && typeof b.setBy === "string") {
    const free = { ...b, to: undefined } as unknown as Block, now = wireSetBy(b as Block), meant = meantBy(b.setBy, now) ?? meantBy(b.setBy, [...wireSetBy(free), ...wireSetBy({ ...free, to: { on: "" } })]);
    if (!meant) say(`This file sets “set by” of ${id} to “${b.setBy}”, which isn't known here. “${now[0][1]}” is used instead.`);
    b.setBy = meant ?? now[0][0];
  }
  return b as Block;
}

function readGround(v: unknown): Project["site"] {
  if (v === undefined || v === null) return { soil: "average" };
  if (!isRecord(v)) return { soil: asText(v, "ground").trim().toLowerCase().replace(/\s+/g, "-") };
  const n = (k: string, { min, max }: { min: number; max: number }) => { const x = v[k] === null ? NaN : Number(v[k]); return x >= min && x <= max ? x : fail(`“ground.${k}” should be a number from ${min} to ${max}.`); };
  return { soil: "custom", er: n("dielectric", SOIL_LIMITS.er), sigma: n("conductivity", SOIL_LIMITS.sigma) };
}

/** How finely conductors are divided. It changes the results, so what can't be used isn't dropped in silence. */
function readDetail(v: unknown, say: Say): Record<string, unknown> | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  if (!isRecord(v)) return fail("“detail” should look like {segments: 60, tips: true, feeds: true}.");
  const out = Object.fromEntries(Object.entries(v).map(([k, x]) => [k.trim().toLowerCase(), x]));
  for (const k of Object.keys(out)) if (!["segments", "tips", "feeds"].includes(k)) say(`This file sets “${k}” of detail, which isn't known here. It has no effect.`);
  return out;
}

function readLines(p: Project, v: unknown, say: Say): [string, string][] {
  const out: [string, string][] = [];
  for (const line of Array.isArray(v) ? v : v !== undefined && v !== null && v !== "" ? fail("“connections” should be a list, with lines such as - coax.radio to radio.antenna.") : []) {
    const ends = typeof line === "string" ? line.split(/\s+to\s+/) : Array.isArray(line) ? line.map(String) : [];
    if (ends.length !== 2) fail(`Can't read the connection “${typeof line === "string" ? line : JSON.stringify(line)}”. It should look like coax.antenna.pin to driven.arm1.`);
    const [a, b] = ends.map((x) => toTerminals(p, x)), wrong = [a, b].find((x) => typeof x === "string"), left = `The connection “${ends.join(" to ")}” is left out.`;
    if (wrong) say(`${left} ${wrong}.`);
    else if (a.length !== b.length) say(`${left} “${ends[a.length > b.length ? 0 : 1].trim()}” has two terminals, and “${ends[a.length > b.length ? 1 : 0].trim()}” is one.`);
    else (a as Terminal[]).forEach((x, i) => { const y = (b as Terminal[])[i].ref; if (!out.some((l) => l.includes(x.ref) && l.includes(y))) out.push([x.ref, y]); });
  }
  return out;
}

/** What the schema finds, in words. Its own sentences end with a period, and those of the library don't. */
function inWords({ code, message }: { code: string; message: string }, where: string): string {
  if (message.endsWith(".")) return `This file has a problem at “${where}”: ${message}`;
  if (where === "bands") return "“bands” should name at least one band, such as 20m.";
  if (where === "detail.segments") return "“detail.segments” should be a whole number from 10 to 200.";
  if (where.startsWith("detail.")) return `“${where}” should be true or false.`;
  if (where.startsWith("layout.")) return `“${where.split(".", 2).join(".")}” should be two numbers.`;
  return code === "too_big" ? `“${where}” is too long.` : `This file has a problem at “${where}”.`;
}

/** What a file has at the top. */
const TOP = ["format", "name", "bands", "ground", "parts", "connections", "detail", "layout"];

/** `say` gets a sentence for everything that has no effect, because it is misspelled, or from a newer version. */
export function parseProject(text: string, say: Say = () => {}): Project {
  const doc = parseDocument(text, { prettyErrors: true });
  const [wrong] = doc.errors, line = wrong?.linePos?.[0].line;
  if (wrong?.code === "TAB_AS_INDENT") fail(`Line ${line} is indented with a tab. Use spaces.`); // nobody can see that by looking at it
  if (wrong?.code === "DUPLICATE_KEY") fail(`Line ${line} repeats “${/^[^:\n]*/.exec(text.slice(wrong.pos[0]))![0].trim()}”.`);
  if (wrong) fail(`This isn't an antenna file, or it is damaged.${line ? ` Line ${line} can't be read.` : ""}`);
  const all: unknown = doc.toJS(), v = isRecord(all) ? Object.fromEntries(Object.entries(all).map(([k, x]) => [TOP.find((t) => t === k.trim().toLowerCase()) ?? k, x])) : all;
  if (!isRecord(v) || (!("parts" in v) && !("blocks" in v))) return fail("This isn't an antenna file: it has no list of parts.");
  if ("blocks" in v) return fail("This file was made by an early version of the app, before the file format was settled. It can't be opened anymore.");
  if (Number(v.format) > FILE_FORMAT) return fail("This file was made by a newer version of the app.");
  if (v.parts !== null && !isRecord(v.parts)) return fail("“parts” should list parts by name.");
  if (isRecord(v.bands) || typeof v.bands === "boolean") return fail(inWords({ code: "", message: "" }, "bands"));
  if (isRecord(v.name) || Array.isArray(v.name)) return fail("“name” should be a single value.");
  if (v.layout !== undefined && v.layout !== null && v.layout !== "" && !isRecord(v.layout)) say("“layout” isn't a list of places in the drawing. It has no effect.");
  for (const k of Object.keys(v)) if (!TOP.includes(k)) say(`This file has an entry called “${k}”, which isn't known here. It has no effect.`);
  // Also `20 m, 40 m` and `40`
  const names = (x: unknown) => (Array.isArray(x) ? x.map((y) => String(y).trim()) : typeof x === "string" ? x.replace(/(\d)\s+(?=(?:[cm]?m|met(?:er|re)s?)\b)/gi, "$1").split(/[,\s]+/).filter(Boolean) : typeof x === "number" ? [String(x)] : undefined);
  const detail = readDetail(v.detail, say);
  const draft = {
    ...(String(v.name ?? "").trim() ? { name: String(v.name) } : {}), blocks: Object.entries(v.parts ?? {}).map(([id, x]) => readPart(id, x, say)), wires: [], site: readGround(v.ground),
    ...(names(v.bands) ? { bands: names(v.bands) } : {}), ...(detail ? { detail } : {}), ...(isRecord(v.layout) ? { canvas: v.layout } : {}),
  };
  const r = ProjectSchema.safeParse(draft);
  if (!r.success) {
    const { code, message, path } = r.error.issues[0], [a, b, ...rest] = path, id = a === "blocks" && typeof b === "number" ? draft.blocks[b]?.id : undefined;
    return fail(inWords({ code, message }, (id ? ["parts", id, ...rest] : a === "canvas" ? ["layout", ...path.slice(1)] : path).join(".") || "the top level"));
  }
  const on = <M extends Mount | undefined>(m: M): M => (m ? { ...m, on: idIn(r.data.blocks, m.on) } : m);
  const p = { ...r.data, blocks: r.data.blocks.map((b): Block => ({ ...b, ...(b.mount ? { mount: on(b.mount) } : {}), ...(b.from ? { from: on(b.from) } : {}), ...(b.via ? { via: b.via.map(on) } : {}), ...(b.to ? { to: on(b.to) } : {}) })) };
  return { ...p, wires: readLines(p, v.connections, say) };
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
