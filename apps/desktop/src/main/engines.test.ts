import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { WIRES } from "@app/engines/shared";
import { included, withNec2 } from "./engines.ts";

const dist = join("folder", "app", "dist"), own = included(dist), nec5 = { path: "C:\\NEC5\\NEC5CL_x13.exe", name: "NEC-5", version: "x13" };

describe("the list of engines", () => {
  it("has NEC-2 in it on the first launch, and nothing is chosen yet", () => expect(withNec2({ engines: [] }, own)).toEqual({ engines: [own, ...WIRES] }));
  it("replaces a NEC-2 that an earlier version of the app fetched, or that was somewhere else before an update", () => {
    const old = { path: "C:\\Users\\someone\\AppData\\Roaming\\antenna-builder\\engines\\nec2c-wasm-0.1.4\\nec2c.wasm", name: "NEC-2", version: "(nec2c 1.3.2)" };
    expect(withNec2({ engines: [nec5, old], engine: old.path }, own)).toEqual({ engines: [own, ...WIRES, nec5], engine: own.path });
    expect(withNec2(withNec2({ engines: [old], engine: old.path }, own), own)).toEqual({ engines: [own, ...WIRES], engine: own.path });
  });
  it("leaves the engine alone that was used last", () => expect({ engine: nec5.path, ...withNec2({ engines: [nec5], engine: nec5.path }, own) }).toEqual({ engines: [own, ...WIRES, nec5], engine: nec5.path }));
  it("finds NEC-2 beside the archive of a package, where threads can read it", () => {
    expect(own.path).toBe(join(dist, "nec2", "nec2c.wasm"));
    expect(included(join("resources", "app.asar", "dist")).path).toBe(join("resources", "app.asar.unpacked", "dist", "nec2", "nec2c.wasm"));
  });
});
