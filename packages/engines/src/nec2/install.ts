// Fetches NEC-2 for people who have no engine yet: nec2c by Neoklis Kyriazis (5B4AZ), compiled to WebAssembly by the project nec2c-wasm.
// It is free software under the same license as this app. Exactly one version is accepted, the one that the app was tested with.
//
// Don't move to 0.1.2, 0.1.3, or 0.1.4. They hold nec2c 1.3.2, where a `return` is missing in `fbar` in somnec.c. Over real soil, that spoils what
// segments more than about a wavelength apart do to each other, so wires longer than that come out completely wrong if they hang low. See
// research/scripts/nec2_far.ts. npm calls 0.1.1 outdated because of a comment line in the input that could be too long. The app's has 18 characters.

import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { EngineError } from "../types.ts";

const PACKAGE = "nec2c-wasm-0.1.1";
export const NEC2_VERSION = "1.3.1";
export const NEC2_URL = `https://registry.npmjs.org/nec2c-wasm/-/${PACKAGE}.tgz`;
/** As published in the registry. */
const SHA512 = "zsz6nDmYm6VfyhXoTY+WJjtxi388XJIEwyxG82/dyrpAJ5Bm19yLOm+f9SDsQeKirCeyeq/6eG3hIupW+qaESw==";
export const NEC2_FILES = [
  { name: "nec2c.mjs", sha256: "0861fd5411c09afcc5cd53f212c02d7594b6430ee34cffb7c162d53fbe216ceb" },
  { name: "nec2c.wasm", sha256: "dc41a068da62253f830a8818d24b24f8e428f1185387b2509d14af3929970959" },
];
/** The program of the build with that mistake, which this app installed at first. */
export const NEC2_WRONG = "4c548ab830983c95a135a69858b5c355d562126e3c9a177ff1660928a553dc71";
const MOST = 10_000_000;
const KEEP = ["prebuilts/nec2c.mjs", "prebuilts/nec2c.wasm", "LICENSE", "THIRD-PARTY-NOTICES.md", "README.md"];

/** What a path in the list of engines stands for. */
export const isNec2 = (path: string) => /nec2c\.wasm$/i.test(path);

async function complete(folder: string): Promise<boolean> {
  const same = await Promise.all(NEC2_FILES.map(async ({ name, sha256 }) => {
    const bytes = await readFile(join(folder, name)).catch(() => null);
    return !!bytes && createHash("sha256").update(bytes).digest("hex") === sha256;
  }));
  return same.every(Boolean);
}

/** The files of a tar archive that are wanted, without the folder that they are all in. */
function unpack(tar: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  for (let at = 0; at + 512 <= tar.length && tar[at];) {
    const name = tar.toString("utf8", at, at + 100).replace(/\0.*$/s, "").replace(/^package\//, ""), size = parseInt(tar.toString("latin1", at + 124, at + 136), 8) || 0;
    if (KEEP.includes(name)) out.set(basename(name), tar.subarray(at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

/** The whole answer, unless it is far bigger than the archive, which holds less than 2 MB. */
async function read(r: Response): Promise<Buffer> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const x of r.body as unknown as AsyncIterable<Uint8Array>) { // leaving the loop ends the download
    if ((size += x.length) > MOST) throw new Error("The answer is far too big.");
    parts.push(x);
  }
  return Buffer.concat(parts);
}

/** Puts NEC-2 into a folder of its own inside this one, and gives the path of the program. `get` fetches an address. */
export async function installNec2(inside: string, get: (url: string) => Promise<Response>): Promise<string> {
  const folder = join(inside, PACKAGE), program = join(folder, "nec2c.wasm");
  if (await complete(folder)) return program;
  let archive: Buffer;
  try {
    const r = await get(NEC2_URL);
    if (!r.ok) throw new Error(`The server answered with ${r.status}.`);
    archive = await read(r);
  } catch (e) { throw new EngineError("NEC-2 couldn't be fetched. Check the internet connection, and try again.", String(e)); }
  if (createHash("sha512").update(archive).digest("base64") !== SHA512) throw new EngineError("What arrived isn't the version of NEC-2 that this app was tested with, so it wasn't installed.");
  const files = unpack(gunzipSync(archive));
  if (files.size !== KEEP.length) throw new EngineError("The archive with NEC-2 is incomplete, so it wasn't installed.");
  await mkdir(inside, { recursive: true });
  const temp = await mkdtemp(join(inside, "new-"));
  try {
    for (const [name, bytes] of files) await writeFile(join(temp, name), bytes);
    await writeFile(join(temp, `${PACKAGE}.tgz`), archive); // everything as published, with the source code
    await rm(join(inside, PACKAGE), { recursive: true, force: true }); // an incomplete one
    await rename(temp, folder);
    await rm(join(inside, "nec2c-wasm-0.1.4"), { recursive: true, force: true }).catch(() => {}); // the build with the mistake
  } catch (e) {
    await rm(temp, { recursive: true, force: true }).catch(() => {});
    throw new EngineError("NEC-2 was fetched, but couldn't be saved on this computer.", String(e));
  }
  return program;
}
