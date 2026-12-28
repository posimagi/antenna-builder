import { describe, expect, it } from "vitest";
import { isNewer, lookForUpdate, replacesItself } from "./updates.ts";

const says = (body: unknown, status = 200) => async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

describe("updates", () => {
  it("compares versions by their numbers", () => {
    for (const [a, b] of [["0.2.0", "0.1.0"], ["v0.10.0", "0.9.0"], ["1.0.0", "0.99.99"], ["0.1.1", "0.1.0"]]) { expect(isNewer(a, b), `${a} after ${b}`).toBe(true); expect(isNewer(b, a), `${b} after ${a}`).toBe(false); }
    expect(isNewer("0.1.0", "v0.1.0")).toBe(false);
    for (const x of ["", "latest", "0.2", "0.2.0-beta.1"]) expect(isNewer(x, "0.1.0"), x).toBe(false);
  });

  it("offers only what is newer than this version", async () => {
    expect(await lookForUpdate(says({ tag_name: "v0.2.0" }), "0.1.7", true)).toEqual({ state: "available", version: "0.2.0", own: true });
    expect(await lookForUpdate(says({ tag_name: "v0.1.0" }), "0.1.7", true)).toEqual({ state: "none" });
  });

  it("tells a failed check from one that finds nothing", async () => {
    expect(await lookForUpdate(says({ message: "Not Found" }, 404), "0.1.0", true)).toEqual({ state: "none" });
    expect(await lookForUpdate(says("", 403), "0.1.0", true)).toEqual({ state: "failed", why: "GitHub answered with error 403." });
    for (const x of ["<html>", { tag_name: null }, { tag_name: "../../x" }, null]) expect(await lookForUpdate(says(x), "0.1.0", true)).toEqual({ state: "failed", why: "GitHub's answer couldn't be read." });
    expect(await lookForUpdate(async () => { throw new Error("net::ERR_INTERNET_DISCONNECTED"); }, "0.1.0", true)).toEqual({ state: "failed", why: "GitHub couldn't be reached." });
  });

  it("knows which kinds of the app can replace themselves", () => {
    expect(replacesItself(true, "win32", {})).toBe(true); expect(replacesItself(true, "linux", { APPIMAGE: "/home/me/a.AppImage" })).toBe(true);
    expect(replacesItself(true, "win32", { PORTABLE_EXECUTABLE_FILE: "D:\\a.exe" })).toBe(false);
    for (const p of ["linux", "darwin"]) expect(replacesItself(true, p, {}), p).toBe(false);
    for (const p of ["win32", "linux", "darwin"]) expect(replacesItself(false, p, { APPIMAGE: "x" }), p).toBe(false);
  });
});
