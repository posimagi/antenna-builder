import { describe, expect, it } from "vitest";
import { placeOf, usual } from "./bounds.ts";

const main = { x: 0, y: 0, width: 1920, height: 1040 }, left = { x: -2560, y: 0, width: 2560, height: 1400 };

describe("the window", () => {
  it("is large on the first launch, but fits the screen", () => {
    expect(usual(main)).toEqual({ width: 1760, height: 988 });
    expect(usual(left)).toEqual({ width: 1760, height: 1080 });
    expect(usual({ x: 0, y: 0, width: 1536, height: 816 })).toEqual({ width: 1459, height: 775 });
    expect(usual({ x: 0, y: 0, width: 800, height: 600 })).toEqual({ width: 1000, height: 640 });
  });
  it("comes back as it was left", () => {
    expect(placeOf({ width: 1200, height: 700, x: 50, y: 60 }, [main], main)).toEqual({ width: 1200, height: 700, x: 50, y: 60 });
    expect(placeOf({ width: 1200, height: 700, x: -2000, y: 60, maximized: true }, [main, left], main)).toEqual({ width: 1200, height: 700, x: -2000, y: 60, maximized: true });
  });
  it("comes back into sight when its screen is gone, and ignores what isn't a size", () => {
    expect(placeOf({ width: 1200, height: 700, x: -2000, y: 60 }, [main], main)).toEqual({ width: 1200, height: 700 });
    expect(placeOf({ width: 1200, height: 700, x: 100, y: 1030 }, [main], main)).toEqual({ width: 1200, height: 700 });
    expect(placeOf({ width: 10, height: 10 }, [main], main)).toEqual({ width: 1000, height: 640 });
    for (const bad of [undefined, null, "large", {}, { width: "1200", height: 700 }, { width: NaN, height: 1 }]) expect(placeOf(bad, [main], main)).toEqual(usual(main));
  });
});
