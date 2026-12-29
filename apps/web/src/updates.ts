import type { Bridge, UpdateCheck } from "../../desktop/src/shared/protocol.ts";
import { useApp } from "../../desktop/src/renderer/store.ts";
import { checkUpdates } from "../../desktop/src/renderer/updates.ts";

const running = document.querySelector<HTMLMetaElement>('meta[name="antenna-builder"]')!.content;
let last = 0, next = "";
let checking: Promise<UpdateCheck> | null = null;

export const licenses: Bridge["licenses"] = async () => {
  const response = await fetch("./assets/licenses-" + running + ".json");
  if (!response.ok) throw new Error("Try again when connected.");
  return response.json();
};

async function latest(): Promise<UpdateCheck> {
  last = Date.now();
  try {
    const response = await fetch("./version.json?check=" + last, {
      cache: "no-store", signal: AbortSignal.timeout(10_000), redirect: "error",
    });
    if (!response.ok) throw new Error();
    const { id, version } = await response.json();
    if (typeof id !== "string" || !/^[0-9a-f]{16}$/.test(id) || typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error();
    next = id;
    return id === running ? { state: "none" } : { state: "available", version, own: false };
  } catch {
    return { state: "failed", why: "This site couldn't be checked for updates. Try again when connected." };
  }
}

export const check = () => checking ??= latest().finally(() => { checking = null; });

/** Revisit the current URL with a new cache key. No URL is taken from the server. */
export async function reload() {
  if (!next || next === running) return;
  const url = new URL(location.href);
  url.searchParams.set("build", next);
  location.replace(url.href);
}

export function watchForUpdates() {
  const checkWhenBack = () => {
    if (!document.hidden && useApp.getState().settings.autoUpdate && Date.now() - last > 5 * 60_000) void checkUpdates(true);
  };
  document.addEventListener("visibilitychange", checkWhenBack);
  window.addEventListener("online", checkWhenBack);
}
