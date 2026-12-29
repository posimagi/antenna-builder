import type { Bridge, OpenedFile } from "../../desktop/src/shared/protocol.ts";

const yaml = [".yaml", ".yml"];
const readable = [...yaml, ".json", ".antenna"];
const limit = 4_000_000;
const types = (extensions: string[]) => [{ description: "Antenna files", accept: { "text/plain": extensions } }];

// The file picker methods are optional even in browsers with FileSystemFileHandle.
export interface Pickers {
  showOpenFilePicker?: (options: { types: ReturnType<typeof types> }) => Promise<FileSystemFileHandle[]>;
  showSaveFilePicker?: (options: { suggestedName: string; types: ReturnType<typeof types> }) => Promise<FileSystemFileHandle>;
}
const named = (error: unknown, name: string) => error instanceof Error && error.name === name;
const suggested = (name: string, ext: string) => (name.replace(/[^\p{L}\p{N} ._()-]/gu, "_").trim().slice(0, 120) || "antenna") + "." + ext;

export async function download(text: string, name: string, extension: string) {
  const link = document.createElement("a");
  link.download = suggested(name, extension);
  link.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
  return link.download;
}

function pickCopy(): Promise<File | null> {
  return new Promise(resolve => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = readable.join(",");
    input.oncancel = () => resolve(null);
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}

type Target = { handle: FileSystemFileHandle; bytes: Uint8Array };

/** A handle belongs to the current document. Identical names can be different files. */
export class BrowserFiles {
  private current?: Target;
  private pickers: Pickers;
  private remember: (handle: FileSystemFileHandle) => void;

  constructor(pickers: Pickers, remember: (handle: FileSystemFileHandle) => void) {
    this.pickers = pickers;
    this.remember = remember;
  }

  open: Bridge["openFile"] = async () => {
    if (this.pickers.showOpenFilePicker) {
      try {
        const [handle] = await this.pickers.showOpenFilePicker({ types: types(readable) });
        return handle ? this.select(handle) : null;
      } catch (error) {
        if (named(error, "AbortError")) return null;
        if (!named(error, "SecurityError")) throw error;
      }
    }
    const file = await pickCopy();
    return file && this.select(file);
  };

  select(source: File | FileSystemFileHandle) {
    return { read: async (): Promise<OpenedFile> => {
      const handle = "getFile" in source ? source : undefined;
      const file = "getFile" in source ? await source.getFile() : source;
      if (file.size > limit) return { problem: "The file is larger than 4 MB." };
      const bytes = new Uint8Array(await file.arrayBuffer());
      const text = new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : "utf-8").decode(bytes);
      const target = handle && /\.ya?ml$/i.test(file.name) ? { handle, bytes } : undefined;
      return { path: target?.handle.name ?? null, text, accept: () => {
        this.current = target;
        if (handle) this.remember(handle);
      } };
    } };
  }

  save: Bridge["saveFile"] = async (path, text, name, replace) => {
    const previous = path === this.current?.handle.name ? this.current : undefined;
    let handle = previous?.handle;
    if (!handle && this.pickers.showSaveFilePicker) {
      try {
        handle = await this.pickers.showSaveFilePicker({ suggestedName: suggested(name, "yaml"), types: types(yaml) });
      } catch (error) {
        if (named(error, "AbortError")) return null;
        if (!named(error, "SecurityError")) throw error;
      }
    }
    if (!handle) return { download: await download(text, name, "yaml") };
    const bytes = new TextEncoder().encode(text);
    if (bytes.length > limit) throw new Error("The antenna is larger than 4 MB.");
    try {
      // Reserve the write before checking, so two tabs can't both see the old contents.
      const options = { mode: "exclusive", keepExistingData: false } as const;
      const stream = await handle.createWritable(options);
      try {
        if (previous && !replace) {
          const file = await handle.getFile();
          const actual = file.size === previous.bytes.length && new Uint8Array(await file.arrayBuffer());
          if (!actual || !actual.every((byte, i) => byte === previous.bytes[i])) {
            await stream.abort();
            return { changed: true };
          }
        }
        await stream.write(bytes);
        await stream.close();
      } catch (error) {
        await stream.abort().catch(() => {});
        throw error;
      }
    } catch (error) {
      if (named(error, "NotAllowedError") || named(error, "NotFoundError")) throw new Error("Access to this file was lost. Use File → Save as… to choose a location.");
      if (named(error, "NoModificationAllowedError")) throw new Error("The file is in use. Try again or use File → Save as…");
      throw error;
    }
    this.current = { handle, bytes };
    this.remember(handle);
    return handle.name;
  };
}
