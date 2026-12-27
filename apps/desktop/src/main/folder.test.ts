import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ownFolder, SETTINGS } from "./folder.ts";

let all: string;
beforeEach(() => { all = mkdtempSync(join(tmpdir(), "ab-folder-")); });
afterEach(() => { rmSync(all, { recursive: true, force: true }); });
const put = (folder: string, file: string, text: string) => { mkdirSync(join(all, folder), { recursive: true }); writeFileSync(join(all, folder, file), text); };
const read = (folder: string) => readFileSync(join(all, folder, SETTINGS), "utf8");

describe("the settings folder", () => {
  it("has the name that is usual on each system, and nothing is made for a new user", () => {
    expect(["win32", "darwin", "linux"].map((p) => ownFolder(all, p))).toEqual(["Antenna Builder", "Antenna Builder", "antenna-builder"].map((n) => join(all, n)));
    expect(readdirSync(all)).toEqual([]);
  });

  it.each(["win32", "darwin"])("takes everything along from the earlier folder on %s", (platform) => {
    put("antenna-builder", SETTINGS, "mine"); put("antenna-builder", "other.txt", "x");
    expect(ownFolder(all, platform)).toBe(join(all, "Antenna Builder"));
    expect(readdirSync(all)).toEqual(["Antenna Builder"]); expect(read("Antenna Builder")).toBe("mine"); expect(existsSync(join(all, "Antenna Builder", "other.txt"))).toBe(true);
    put("Antenna Builder", SETTINGS, "newer"); ownFolder(all, platform); expect(read("Antenna Builder")).toBe("newer");
  });

  it("leaves the folder alone on Linux", () => {
    put("antenna-builder", SETTINGS, "mine"); ownFolder(all, "linux"); expect(readdirSync(all)).toEqual(["antenna-builder"]);
  });

  it("copies the settings if the folder can't be moved, and never replaces newer ones", () => {
    put("antenna-builder", SETTINGS, "mine"); put("Antenna Builder", "cache", "x"); // something is there already
    ownFolder(all, "win32"); expect(read("Antenna Builder")).toBe("mine"); expect(read("antenna-builder")).toBe("mine");
    put("Antenna Builder", SETTINGS, "newer"); ownFolder(all, "win32"); expect(read("Antenna Builder")).toBe("newer");
  });
});
