// Where the app keeps its settings, in the way that is usual on each system.

import { copyFileSync, existsSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { APP_NAME } from "../shared/name.ts";

export const SETTINGS = "settings.local.json";
/** Folders have the app's name on Windows and macOS, and lowercase names without spaces on Linux. */
const LOWERCASE = "antenna-builder";

/** The app's folder below `all`. Up to version 0.0.52, it was in lowercase everywhere, so that one moves here, with everything in it. */
export function ownFolder(all: string, platform: string = process.platform): string {
  const old = join(all, LOWERCASE);
  if (platform !== "win32" && platform !== "darwin") return old;
  const own = join(all, APP_NAME);
  if (!existsSync(join(own, SETTINGS)) && existsSync(join(old, SETTINGS))) {
    try { renameSync(old, own); } catch { // an older version of the app is open, or the new folder already has something in it
      try { mkdirSync(own, { recursive: true }); copyFileSync(join(old, SETTINGS), join(own, SETTINGS)); } catch { /* the app starts with the usual settings */ }
    }
  }
  return own;
}
