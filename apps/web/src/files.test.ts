import { describe, expect, it, vi } from "vitest";
import { BrowserFiles } from "./files.ts";

function onDisk(name = "dipole.yaml", text = "original") {
  const disk = { text, denied: false, full: false, held: false };
  const handle = {
    name, kind: "file",
    async getFile() { return new File([disk.text], name); },
    async createWritable(options: { mode: string }) {
      expect(options.mode).toBe("exclusive");
      if (disk.denied) throw new DOMException("No permission", "NotAllowedError");
      if (disk.held) throw new DOMException("Busy", "NoModificationAllowedError");
      disk.held = true;
      let next = "";
      return {
        async write(bytes: Uint8Array) { next = new TextDecoder().decode(bytes); },
        async close() { if (disk.full) throw new Error("Out of space"); disk.text = next; disk.held = false; },
        async abort() { disk.held = false; },
      };
    },
  } as unknown as FileSystemFileHandle;
  return { disk, handle };
}

async function open(files: BrowserFiles, handle: FileSystemFileHandle) {
  const f = await files.select(handle).read();
  if ("problem" in f) throw new Error(f.problem);
  f.accept?.();
  return f;
}

describe("browser files", () => {
  it("holds on to the last accepted file when a second file of the same name fails to open", async () => {
    const remember = vi.fn(), files = new BrowserFiles({}, remember);
    const one = onDisk(), two = onDisk();
    const f = await open(files, one.handle);
    await files.select(two.handle).read();
    expect(remember).toHaveBeenCalledTimes(1);
    expect(await files.save(f.path, "antenna Ω", "new name")).toBe(one.handle.name);
    expect(one.disk.text).toBe("antenna Ω");
    expect(two.disk.text).toBe("original");
  });

  it("catches changes of the same length, including a write from another tab, and releases the lock", async () => {
    const { disk, handle } = onDisk(), a = new BrowserFiles({}, vi.fn()), b = new BrowserFiles({}, vi.fn());
    await open(a, handle);
    await open(b, handle);
    await a.save(handle.name, "external", "dipole");
    expect(await b.save(handle.name, "second", "dipole")).toEqual({ changed: true });
    expect(disk.text).toBe("external");
    expect(disk.held).toBe(false);
    await b.save(handle.name, "second", "dipole", true);
    expect(disk.text).toBe("second");
    expect(await b.save(handle.name, "next", "dipole")).toBe(handle.name);
  });

  it("leaves the original target intact on cancellation, permission loss or failure while closing", async () => {
    const original = onDisk(), other = onDisk("other.yaml"), cancel = () => { throw new DOMException("Canceled", "AbortError"); };
    const files = new BrowserFiles({ showOpenFilePicker: cancel, showSaveFilePicker: vi.fn().mockImplementationOnce(cancel).mockResolvedValue(other.handle) }, vi.fn());
    const { path } = await open(files, original.handle);
    expect(await files.open()).toBeNull();
    expect(await files.save(null, "first", "dipole")).toBeNull();
    other.disk.full = true;
    await expect(files.save(null, "first", "dipole")).rejects.toThrow("Out of space");
    expect(other.disk.held).toBe(false);
    original.disk.denied = true;
    await expect(files.save(path, "first", "dipole")).rejects.toThrow("Save as");
    original.disk.denied = false;
    await files.save(path, "last", "dipole");
    expect(original.disk.text).toBe("last");
    expect(other.disk.text).toBe("original");
  });

  it("reads copies and older formats without overwriting them, and refuses oversized files", async () => {
    const files = new BrowserFiles({}, vi.fn());
    const copy = new File([new Uint8Array([255, 254, 65, 0])], "test.yaml");
    expect(await files.select(copy).read()).toMatchObject({ path: null, text: "A" });
    expect((await open(files, onDisk("old.json").handle)).path).toBeNull();
    const big = new File([new Uint8Array(4_000_001)], "big.yaml");
    expect(await files.select(big).read()).toHaveProperty("problem");
  });
});
