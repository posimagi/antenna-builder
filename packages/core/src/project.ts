// The project file: blocks, what each is mounted on, and the lines between terminals. No coordinates, and segments only where the user
// wants other than the usual.

import { z } from "zod";

export const BLOCK_TYPES = [
  "mast", "anchor", "boom", "element", "wire", "radials", "counterpoise", "load", "transformer", "feedline", "choke", "transmitter",
] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

/** Values are kept as typed: `5.4 m`, `33' 6"`, `1.05 * driven.length`. Files may hold plain numbers, read as metres. */
const Value = z.union([z.string().max(200), z.number()]).transform(String);

const MountSchema = z.object({
  on: z.string(),
  at: Value.optional(),
  /** North, west, and up, from the mounting point. */
  offset: z.tuple([Value, Value, Value]).optional(),
  turn: Value.optional(),
});
export type Mount = z.infer<typeof MountSchema>;

const Id = z.string().regex(/^[A-Za-z_]\w*$/, "Ids are letters, digits, and underscores.").refine((s) => s !== "ground");

const BlockSchema = z.looseObject({
  id: Id,
  type: z.enum(BLOCK_TYPES),
  name: z.string().max(80).optional(),
  mount: MountSchema.optional(),
  from: MountSchema.optional(),
  to: MountSchema.optional(),
});
export type Block = z.infer<typeof BlockSchema>;

/** Relative permittivity and conductivity (S/m), when none of the named soils fits. */
const SiteSchema = z.object({ soil: z.string().default("average"), er: z.number().min(1).optional(), sigma: z.number().min(0).optional() });

/** How finely conductors are divided, where the usual isn't wanted. See `Detail` in mesh.ts. */
const DetailSchema = z.object({ segments: z.number().int().min(10).max(200).optional(), tips: z.boolean().optional(), feeds: z.boolean().optional() });

const ProjectSchema = z.object({
  format: z.literal(1),
  name: z.string().max(200).default("Untitled antenna"),
  blocks: z.array(BlockSchema).max(2000),
  wires: z.array(z.tuple([z.string(), z.string()])).default([]),
  site: SiteSchema.default({ soil: "average" }),
  bands: z.array(z.string()).min(1).default(["20m"]),
  detail: DetailSchema.optional(),
  /** Where feed blocks sit in the diagram. Tidying only: it never affects results. */
  canvas: z.record(z.string(), z.tuple([z.number(), z.number()])).optional(),
}).superRefine((p, ctx) => {
  const seen = new Set<string>();
  for (const b of p.blocks) {
    if (seen.has(b.id)) ctx.addIssue({ code: "custom", message: `Two blocks share the id “${b.id}”.` });
    seen.add(b.id);
  }
});
export type Project = z.infer<typeof ProjectSchema>;

export class ProjectFileError extends Error {}

export function parseProject(text: string): Project {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new ProjectFileError("This isn't an antenna project file, or it is damaged."); }
  const r = ProjectSchema.safeParse(data);
  if (r.success) return r.data;
  const format = (data as { format?: unknown } | null)?.format;
  if (typeof format === "number" && format > 1) throw new ProjectFileError("This file was made by a newer version of the app.");
  const first = r.error.issues[0];
  throw new ProjectFileError(`This project file has a problem at “${first.path.join(".") || "the top level"}”: ${first.message}`);
}

export const serializeProject = (p: Project) => `${JSON.stringify(p, null, 2)}\n`;

export const emptyProject = (): Project => ({
  format: 1, name: "Untitled antenna", blocks: [], wires: [], site: { soil: "average" }, bands: ["20m"],
});

export const findBlock = (p: Project, id: string) => p.blocks.find((b) => b.id === id);
