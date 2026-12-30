import type { Mesh } from "@app/core";
import { type Nec2Point, plan, writeNec2 } from "../nec2/deck.ts";

// NEC-4.2 uses ground 3, earlier versions use 2. Expand rings and use Fortran exponents.
export const writeNec4 = (m: Mesh, points: Nec2Point[], soil: number) =>
  writeNec2(m, plan(m), points, { rings: false, soil, width: 80 }).toUpperCase();
