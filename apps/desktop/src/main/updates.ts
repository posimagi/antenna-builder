import type { UpdateCheck } from "../shared/protocol.ts";

/** GitHub leaves out drafts and pre-releases here. The versions between two builds are pre-releases, so only those with a build are offered. */
const LATEST = "https://api.github.com/repos/posimagi/antenna-builder/releases/latest";

/** The numbers of a version such as "v0.2.0". */
const parts = (version: string) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number) ?? null;

/** Whether `a` came out after `b`. */
export function isNewer(a: string, b: string): boolean {
  const [x, y] = [parts(a), parts(b)];
  if (!x || !y) return false;
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}

/**
 * Whether this app can replace itself. The installed one on Windows and the AppImage on Linux can. The portable version for Windows, a .deb package,
 * an app for the Mac without a signature, and one built from source can't.
 */
export const replacesItself = (packaged: boolean, platform: string, env: Record<string, string | undefined>) =>
  packaged && (platform === "win32" ? !env.PORTABLE_EXECUTABLE_FILE : platform === "linux" && !!env.APPIMAGE);

export async function lookForUpdate(get: (url: string, options: RequestInit) => Promise<Response>, version: string, own: boolean): Promise<UpdateCheck> {
  let r: Response;
  try { r = await get(LATEST, { headers: { accept: "application/vnd.github+json" }, cache: "no-store", signal: AbortSignal.timeout(15_000) }); } catch { return { state: "failed", why: "GitHub couldn't be reached." }; }
  if (r.status === 404) return { state: "none" }; // nothing has been released
  const tag = r.ok ? ((await r.json().catch(() => null)) as { tag_name?: unknown } | null)?.tag_name : null;
  if (typeof tag !== "string" || !parts(tag)) return { state: "failed", why: r.ok ? "GitHub's answer couldn't be read." : `GitHub answered with error ${r.status}.` };
  return isNewer(tag, version) ? { state: "available", version: tag.replace(/^v/, ""), own } : { state: "none" };
}
