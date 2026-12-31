// A project: blocks, what each is mounted on, and the lines between terminals. No coordinates, and segments only where the user wants other
// than the usual. How it looks on disk is in file.ts.

import { z } from "zod";

// The renderer forbids dynamic JavaScript. Skip Zod's probe for runtime code generation there.
if (typeof window !== "undefined") z.config({ jitless: true });

export const BLOCK_TYPES = [
  "mast", "tree", "building", "anchor", "boom", "element", "wire", "radials", "counterpoise", "dish", "horn", "load", "gamma", "stub", "network", "tuner", "transformer", "feedline", "choke", "radio",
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
  /** Electrically connected to what it is on. Without this, it is only held there. */
  bonded: z.boolean().optional(),
});
export type Mount = z.infer<typeof MountSchema>;

const Id = z.string().regex(/^[A-Za-z_]\w*$/, "Names of parts are letters, digits, and underscores.").refine((s) => s !== "ground" && !(s in {}), "This name can't be used for a part.");

const BlockSchema = z.looseObject({
  id: Id,
  type: z.enum(BLOCK_TYPES),
  name: z.string().max(80).optional(),
  mount: MountSchema.optional(),
  from: MountSchema.optional(),
  /** Bends of a wire, in order. `to` may name the wire itself, which closes a loop. */
  via: z.array(MountSchema).max(100).optional(),
  to: MountSchema.optional(),
});
export type Block = z.infer<typeof BlockSchema>;

/** What a soil of one's own can have. Without any conductivity, it could be the same as air, and the engines can't calculate that. */
export const SOIL_LIMITS = { er: { min: 1, max: 100 }, sigma: { min: 0.00001, max: 10 } };
/** Relative permittivity and conductivity (S/m), when none of the named soils fits. */
const SiteSchema = z.object({ soil: z.string().default("average"), er: z.number().min(SOIL_LIMITS.er.min).max(SOIL_LIMITS.er.max).optional(), sigma: z.number().min(SOIL_LIMITS.sigma.min).max(SOIL_LIMITS.sigma.max).optional() });

/** How finely conductors are divided, where the usual isn't wanted. See `Detail` in mesh.ts. */
const DetailSchema = z.object({ segments: z.number().int().min(10).max(200).optional(), tips: z.boolean().optional(), feeds: z.boolean().optional() });

/** The name of an antenna that has none of its own. */
export const UNTITLED = "Untitled antenna";

export const ProjectSchema = z.object({
  name: z.string().max(200).default(UNTITLED),
  blocks: z.array(BlockSchema).max(2000),
  /** Pairs of terminals, such as `coax.antenna.pin` and `driven.arm1`. */
  wires: z.array(z.tuple([z.string(), z.string()])).default([]),
  site: SiteSchema.default({ soil: "average" }),
  bands: z.array(z.string()).min(1).default(["20m"]),
  detail: DetailSchema.optional(),
  /** Where feed blocks sit in the diagram. Tidying only: it never affects results. */
  canvas: z.record(z.string(), z.tuple([z.number(), z.number()])).optional(),
}).superRefine((p, ctx) => {
  const seen = new Set<string>();
  for (const b of p.blocks) {
    if (seen.has(b.id)) ctx.addIssue({ code: "custom", message: `Two parts share the name “${b.id}”.` });
    seen.add(b.id);
  }
});
export type Project = z.infer<typeof ProjectSchema>;

export class ProjectFileError extends Error {}

export const emptyProject = (): Project => ({
  name: UNTITLED, blocks: [], wires: [], site: { soil: "average" }, bands: ["20m"],
});

export const findBlock = (p: Project, id: string) => p.blocks.find((b) => b.id === id);
