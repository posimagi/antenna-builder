import { serializeProject } from "@app/core";
import type { LocalFile } from "../../desktop/src/shared/protocol.ts";
import { isUnsaved, useApp } from "../../desktop/src/renderer/store.ts";
import type { BrowserFiles } from "./files.ts";
import type { Preferences } from "./settings.ts";

type Entry = { id: string; name: string; when: number } & ({ handle: FileSystemFileHandle } | { text: string });
type WithPermission = FileSystemFileHandle & { requestPermission?: (mode: { mode: "read" }) => Promise<PermissionState> };

function openDatabase(scope: string) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(scope, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("entries", { keyPath: "id" });
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      // A blocked request can still succeed after its caller has given up.
      request.onsuccess = () => request.result.close();
      reject(new Error("Close other tabs and try again."));
    };
    request.onsuccess = () => resolve(request.result);
  });
}

function warning() {
  useApp.setState({ message: "This browser couldn't keep recent files or drafts. Use File → Save to keep a copy." });
}

/** One draft per open tab. Reopening someone else's draft never takes over its write target. */
export class LocalFiles {
  private scope: string;
  private prefs: Preferences;
  private files: BrowserFiles;
  private db?: Promise<IDBDatabase>;
  private id = "draft-" + crypto.getRandomValues(new Uint32Array(4)).join("-");
  private timer?: number;
  private failed = false;

  constructor(scope: string, prefs: Preferences, files: BrowserFiles) {
    this.scope = scope;
    this.prefs = prefs;
    this.files = files;
  }

  private database() {
    if (this.db) return this.db;
    const pending = this.db = openDatabase(this.scope);
    const forget = () => { if (this.db === pending) this.db = undefined; };
    void pending.then(db => {
      db.onclose = forget;
      db.onversionchange = () => { forget(); db.close(); };
    }, forget);
    return pending;
  }

  private async transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
    const db = await this.database();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction("entries", mode);
      const request = run(tx.objectStore("entries"));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  }

  private async entries(): Promise<Entry[]> {
    const all = await this.transaction("readonly", store => store.getAll());
    return all.sort((a, b) => b.when - a.when);
  }

  async remember(handle: FileSystemFileHandle) {
    if (!this.prefs.allowed()) return;
    try {
      const others = (await this.entries()).filter(entry => "handle" in entry);
      const duplicate = await Promise.all(others.map(entry => handle.isSameEntry(entry.handle).catch(() => false)));
      if (!this.prefs.allowed()) return;
      const recent = others.filter((_, i) => !duplicate[i]).slice(0, 9);
      await this.transaction("readwrite", store => {
        for (const entry of others) if (!recent.includes(entry)) store.delete(entry.id);
        return store.put({ id: crypto.randomUUID(), name: handle.name, when: Date.now(), handle });
      });
    } catch { warning(); }
  }

  list = async (): Promise<LocalFile[]> => {
    const entries = await this.entries();
    return entries.filter(row => row.id !== this.id).map(row => ({
      id: row.id, name: row.name, when: row.when, draft: "text" in row,
      choose: async () => {
        if ("text" in row) return { path: null, text: row.text, recovered: true };
        const handle: WithPermission = row.handle;
        if (handle.requestPermission && await handle.requestPermission({ mode: "read" }) !== "granted") {
          throw new Error("Permission to read this file was denied. Use File → Open… to choose it again.");
        }
        return this.files.select(handle);
      },
      forget: async () => { await this.transaction("readwrite", store => store.delete(row.id)); },
    }));
  };

  clear = async () => { await this.transaction("readwrite", store => store.clear()); };

  private async flush() {
    window.clearTimeout(this.timer);
    this.timer = undefined;
    const s = useApp.getState();
    if (!s.settings.keepLocal || !this.prefs.allowed()) return;
    try {
      const draft: Entry | null = isUnsaved(s) ? { id: this.id, name: s.project.name, when: Date.now(), text: serializeProject(s.project) } : null;
      if (draft) await this.transaction("readwrite", store => store.put(draft));
      else await this.transaction("readwrite", store => store.delete(this.id));
      this.failed = false;
    } catch {
      if (!this.failed) warning();
      this.failed = true;
    }
  }

  watch() {
    useApp.subscribe((s, old) => {
      if (old.project === s.project && old.saved === s.saved && s.settings.keepLocal === old.settings.keepLocal) return;
      window.clearTimeout(this.timer);
      if (!s.settings.keepLocal) {
        this.timer = undefined;
        if (old.settings.keepLocal) {
          void this.transaction("readwrite", store => store.delete(this.id)).catch(() => {
            useApp.setState({ message: "This tab’s draft couldn't be removed. Try Clear all in Recent files and drafts." });
          });
        }
        return;
      }
      if (s.project === s.saved || s.opened !== old.opened) void this.flush();
      else this.timer = window.setTimeout(() => void this.flush(), 350);
    });
    const pending = () => { if (this.timer !== undefined) void this.flush(); };
    document.addEventListener("visibilitychange", () => { if (document.hidden) pending(); });
    window.addEventListener("pagehide", pending);
    window.addEventListener("storage", e => {
      if (e.key === this.prefs.consent || e.key === null) {
        useApp.setState(s => ({ settings: { ...s.settings, keepLocal: this.prefs.allowed() } }));
      }
    });
  }
}
