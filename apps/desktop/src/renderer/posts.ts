// What a tree and a building look like. That is only drawn: the simulation knows nothing about them but the height of what they hold.

import type { Compiled, Project, Vec3 } from "@app/core";

/** The heights at which a tree has a branch: wherever something hangs on it, or at the top. */
export function branches(p: Project, c: Pick<Compiled, "ties" | "places">, id: string, top: number): number[] {
  const held = [...c.ties.filter((t) => t.on === id).map((t) => t.at[2]), ...p.blocks.flatMap((b) => (b.mount?.on === id && c.places[b.id] ? [c.places[b.id][2]] : []))];
  const apart = held.sort((a, b) => a - b).filter((h, i, all) => !i || h - all[i - 1] > top / 1000);
  return apart.length ? apart : [top];
}

/** The lines of a support in the 3D view. The trunk of a tree and the roof of a building are on the side that faces away from the antenna, whose center is `middle`. */
export function standing(p: Project, c: Pick<Compiled, "ties" | "places">, s: { block: string; a: Vec3; b: Vec3 }, middle: Vec3): [Vec3, Vec3][] {
  const type = p.blocks.find((b) => b.id === s.block)?.type, { a: foot, b: top } = s, tall = top[2] - foot[2];
  if (type !== "tree" && type !== "building") return [[foot, top]];
  const [x, y] = [foot[0] - middle[0], foot[1] - middle[1]], n = Math.hypot(x, y), [ux, uy] = n > tall / 50 ? [x / n, y / n] : [-1, 0];
  const beside = (out: number, h: number): Vec3 => [foot[0] + ux * out * tall, foot[1] + uy * out * tall, h];
  if (type === "building") return [[foot, top], [top, beside(0.3, top[2] + 0.3 * tall)]];
  return [[beside(0.1, foot[2]), beside(0.1, top[2] + 0.04 * tall)], ...branches(p, c, s.block, top[2]).map((h): [Vec3, Vec3] => [beside(0.1, Math.max(foot[2], h - 0.03 * tall)), beside(0, h)])];
}
