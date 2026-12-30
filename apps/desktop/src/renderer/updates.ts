import { isUnsaved, saveProject, useApp } from "./store.ts";
import { web } from "./platform.ts";
import type { UpdateCheck } from "../shared/protocol.ts";

/** What is known about a newer release. `share` is how much of it has arrived, from 0 to 1. */
export type Update = UpdateCheck | { state: "checking" } | { state: "loading"; version: string; share: number } | { state: "ready"; version: string };

const put = (update: Update | null) => useApp.setState({ update });

/** `quiet`: the user didn't ask, so only a newer release is worth telling. */
export async function checkUpdates(quiet = false): Promise<void> {
  const now = useApp.getState().update?.state;
  if (now === "checking" || now === "loading" || now === "ready") return;
  if (!quiet) put({ state: "checking" });
  const r = await window.app.checkUpdates().catch((e: Error): UpdateCheck => ({ state: "failed", why: e.message }));
  // A site can roll back a deployment while the tab is open.
  if (!quiet || r.state === "available" || (web && now === "available" && r.state === "none")) put(r);
}

let listening = false;
export async function getUpdate(): Promise<void> {
  const now = useApp.getState().update;
  if (now?.state !== "available") return;
  if (web) {
    if (isUnsaved(useApp.getState()) && !(await saveProject())) return;
    if (!isUnsaved(useApp.getState())) await window.app.getUpdate();
    return;
  }
  const { version } = now;
  if (!listening) window.app.onUpdate((share) => { const u = useApp.getState().update; if (u?.state === "loading") put({ ...u, share }); });
  listening = true;
  put({ state: "loading", version, share: 0 });
  try { await window.app.getUpdate(); put({ state: "ready", version }); } catch { put({ state: "failed", why: `Version ${version} couldn't be downloaded.` }); }
}
