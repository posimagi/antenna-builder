import { describe, expect, it } from "vitest";
import { COMPONENTS, issueFor } from "./report.ts";

const read = (url: string) => { const u = new URL(url); return { at: u.origin + u.pathname, title: u.searchParams.get("title")!, body: u.searchParams.get("body")! }; };

describe("report of an issue", () => {
  it("ends with Other, for everything that doesn't fit", () => expect(COMPONENTS.at(-1)).toBe("Other"));
  it("opens a new issue with everything filled in", () => {
    const r = issueFor({ component: "3D view", text: "  The view is black & blue\nIt says 50% + 1 #2.  ", about: "Version 1.2.3" });
    expect(r.whole).toBe(true);
    expect(read(r.url)).toEqual({ at: "https://github.com/posimagi/antenna-builder/issues/new", title: "3D view: The view is black & blue", body: "The view is black & blue\nIt says 50% + 1 #2.\n\n---\nComponent: 3D view\nVersion 1.2.3" });
  });
  it("cuts a long first line only in the title", () => {
    const text = "word ".repeat(40).trim(), r = read(issueFor({ component: "Other", text, about: "" }).url);
    expect(r.title.length).toBeLessThan(80); expect(r.title.endsWith("…")).toBe(true); expect(r.body.startsWith(text)).toBe(true);
  });
  it("stays within what Windows can open, and leaves a long text for the clipboard", () => {
    for (const text of ["x".repeat(5000), "Ω µ → 😀 ".repeat(300)]) {
      const r = issueFor({ component: "Installing, starting, and updating", text, about: "Version 1.2.3, NEC-5 x13, Windows" });
      expect(r.whole).toBe(false); expect(r.url.length).toBeLessThanOrEqual(2000); expect(r.body).toBe(text.trim());
      expect(read(r.url).body).toContain("clipboard"); expect(read(r.url).body).toContain("Version 1.2.3");
    }
  });
});
