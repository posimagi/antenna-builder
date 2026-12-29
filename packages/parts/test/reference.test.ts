// docs/FILE-PARTS.md lists every part with its settings and terminals. It is written by this test, so that it always says what the code does.
// After a change:  npx vitest run packages/parts/test/reference -u

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Block, type BlockType, compile, emptyProject, FILE_TYPES, isUpright, parseProject, type PropSpec, SPECS, spaced, terminalsOf, wireSetBy } from "@app/core";
import { BANDS, cableLoss, CABLES, designMHz, groundOf, settle, SOILS } from "../src/index.ts";

const block = (type: BlockType, props: object = {}): Block => ({ id: "x", type, ...props });
const names = (b: Block) => terminalsOf(b, { ...emptyProject(), blocks: [b] }).map((t) => `\`${t.spec.name ?? t.spec.id}\``).join(", ");
const cell = (text: string) => text.replaceAll("|", "\\|");
/** In a file, a # after a space starts a comment. */
const forFiles = (text: string) => text.replace(/#(\d+)/g, "$1 AWG");
const list = (choices: [string, string][]) => choices.map(([id, label]) => (id === label.toLowerCase() || id === label ? `\`${id}\`` : `\`${id}\`: ${/^[A-Z]{2}/.test(label) ? label : label.toLowerCase()}`)).join("<br>");

const UNITS: Partial<Record<PropSpec["kind"], string>> = {
  length: "length", angle: "angle", number: "number", resistance: "resistance", power: "power", loss: "dB", inductance: "inductance", capacitance: "capacitance", place: "place", text: "text",
};
function values(b: Block, s: PropSpec): string {
  if (s.key === "fed") return "`true`, or the place of the feedpoint";
  if (s.key === "setBy" && b.type === "wire") return `With \`to\`: ${list(wireSetBy({ ...b, to: { on: "mast" } }))}<br>Without: ${list(wireSetBy(b))}`;
  if (s.key === "orientation") return list(s.choices!);
  if (s.key === "cable") return "a cable from the list below";
  return s.choices ? list(s.choices) : UNITS[s.kind]!;
}
function usual(s: PropSpec): string {
  if (s.key === "fed") return "not fed";
  if (s.key === "setBy" && !s.default) return "the first one";
  if (s.key === "orientation") return "`upright` on the ground, otherwise `across`";
  return s.default === "" ? (typeof s.empty === "function" ? "0.4, or 0.65 for an offset dish" : s.empty) ?? "none" : `\`${forFiles(String(s.default))}\``;
}

/** What each part can be connected by, in every form that has terminals of its own. */
function terminals(b: Block): string[] {
  const forms: [string, Block][] = b.type === "element"
    ? [["Lying, fed along its length", { ...b, orientation: "across", fed: true }], ["Lying, otherwise", { ...b, orientation: "across" }], ["Standing", { ...b, orientation: "upright" }], ["Standing, fed along its length", { ...b, orientation: "upright", fed: true, feed: "40%" }]]
    : b.type === "wire" ? [["Fed along its length", { ...b, fed: true }], ["Otherwise", b]]
    : b.type === "feedline" ? [["Coax", b], ["Ladder line", { ...b, cable: CABLES.find((c) => !c.coax)!.id }]]
    : b.type === "tuner" ? [["In the shack", b], ["Remote", { ...b, place: "remote" }]] : [["", b]];
  return forms.map(([label, x]) => [label, names(x)]).filter(([, t]) => t).map(([label, t]) => (label ? `- ${label}: ${t}` : t));
}

function reference(): string {
  const out = [
    "# Parts, settings, and terminals in antenna files", "",
    "Written by `packages/parts/test/reference.test.ts` from the code. Don't edit it by hand. [FILE-FORMAT.md](FILE-FORMAT.md) explains how files work.", "",
    "A setting that is left out has its usual value. One that has no effect in some situation, such as the depth of radials that aren't buried, is ignored there.", "",
  ];
  const seen = new Set<BlockType>();
  for (const [, type] of FILE_TYPES) {
    if (seen.has(type)) continue;
    seen.add(type);
    const mine = FILE_TYPES.filter(([, t]) => t === type), spec = SPECS[type];
    out.push(`## ${mine.map(([n]) => n).join(", ")}`, "", spec.about, "");
    if (type === "wire") out.push("Its ends are given by `from` and `to`, and bends between them by `via`. See FILE-FORMAT.md.", "");
    else if (spec.mountsOn.length) out.push(`Can be on: ${spec.mountsOn.map((t) => (t === "ground" ? "`ground`" : FILE_TYPES.filter(([, x]) => x === t).map(([n]) => `a ${n}`.replace(/^a (?=[aeiou])/, "an ").replace(/^a radials$/, "radials")).join(", "))).join(", ")}.`, "");
    const kinds = mine.some(([, , k]) => k !== undefined), rows = spec.props.filter((s) => !(s.key === "kind" && kinds) && s.key !== "feed");
    if (rows.length) out.push("| Setting | What it is | Values | Usual value |", "|---|---|---|---|", ...rows.map((s) => `| \`${spaced(s.key)}\` | ${cell(s.help ? `${s.label}. ${forFiles(s.help)}` : s.label)} | ${cell(values(block(type), s))} | ${cell(usual(s))} |`), "");
    const own = mine.length > 1 && type === "gamma" ? mine.map(([n, , kind]) => `- ${n}: ${names(block(type, { kind }))}`) : terminals(block(type));
    out.push(own.length ? `Terminals${own.length > 1 ? ":\n\n" : ": "}${own.join("\n")}` : "No terminals.", "");
  }
  out.push(
    "## Cables", "", "| Name | Kind | Impedance | Velocity factor | Up to | Loss in 100 m at 14 MHz | at 144 MHz |", "|---|---|---|---|---|---|---|", ...CABLES.map((c) => `| \`${c.id}\` | ${c.coax ? "coax" : "two equal wires"} | ${c.z0} Ω | ${c.vf} | ${c.top ? `${c.top} GHz` : ""} | ${[14, 144].map((f) => `${cableLoss(c, 100, f).toFixed(2)} dB`).join(" | ")} |`), "",
    "## Grounds", "", "| Name | Dielectric constant | Conductivity, S/m | |", "|---|---|---|---|", ...SOILS.map((s) => `| \`${s.id.replaceAll("-", " ")}\` | ${s.ground.kind === "real" ? `${s.ground.er} | ${s.ground.sigma}` : " | "} | ${s.about} |`), "",
    "## Bands", "", "With the widest edges that apply anywhere.", "", "| Name | MHz | Where |", "|---|---|---|", ...BANDS.map((b) => `| \`${b.id}\` | ${b.from} to ${b.to} | ${b.where ?? ""} |`), "",
  );
  return out.join("\n");
}

describe("the documentation of antenna files", () => {
  it("lists what the code knows", async () => { await expect(reference()).toMatchFileSnapshot("../../../docs/FILE-PARTS.md"); });
  it("has examples that work", () => {
    const text = readFileSync(new URL("../../../docs/FILE-FORMAT.md", import.meta.url), "utf8"), whole = [...text.matchAll(/```yaml\r?\n([\s\S]*?)```/g)].map((m) => m[1]).filter((x) => /^parts:/m.test(x));
    expect(whole).toHaveLength(3);
    for (const x of whole) {
      const { project, notes } = settle(parseProject(x)), c = compile(project, { ground: groundOf(project), designMHz: designMHz(project) });
      expect(notes, x).toEqual([]);
      expect(c.issues.filter((i) => i.level !== "info"), x).toEqual([]);
      expect(project.blocks.every((b) => b.type !== "element" || !b.mount || b.mount.on !== "ground" || isUpright(b))).toBe(true);
    }
  });
});
