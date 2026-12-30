// The licenses of everything by others that is in the app, for the window that shows them. Built from what ended up in the files, so it is never
// out of date. A package without a license text stops the build, because most licenses ask that the text comes along.
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;
/** Packages under the MIT license that leave its text out. The names are from their projects on GitHub, or from the package if there is none. */
const LEFT_OUT = { "@react-three/fiber": "Copyright (c) 2019-2025 Poimandres", "lazy-val": "Copyright (c) Vladimir Krivosheev" };

async function licenseOf(folder) {
  const { name, version, license, repository, homepage } = JSON.parse(await readFile(join(folder, "package.json"), "utf8"));
  // A package can have notices for what it contains in turn. They come first, because they say what the rest is about.
  const files = (await readdir(folder)).filter((x) => /^(licen[sc]e|copying|third-party-notices)(\.|$)/i.test(x)).sort((a, b) => +/^third/i.test(b) - +/^third/i.test(a));
  const texts = await Promise.all(files.map((x) => readFile(join(folder, x), "utf8")));
  if (!texts.length && license === "MIT" && LEFT_OUT[name]) texts.push(`MIT License\n\n${LEFT_OUT[name]}\n\n${MIT}`);
  if (!texts.length || typeof license !== "string") throw new Error(`${name} comes without a license, or without its text. See licenses.mjs.`);
  const url = /^(?:git\+)?https?:\/\/([^#]+?)(?:\.git)?(?:#.*)?$/.exec(homepage ?? repository?.url ?? repository ?? "")?.[1];
  return { name, version, license, ...(url ? { url: `https://${url}` } : {}), text: texts.join("\n\n\n").replace(/\r/g, "").trim() };
}

/** `modules` are the paths of all files that were built in, and `more` the folders of packages that are in the app in another way. */
export async function licenses(modules, more) {
  const vendor = join(import.meta.dirname, "../../vendor");
  for (const [file, hash] of Object.entries({
    "galerkin/galerkin.wasm": "d802b59246576eaf6097b83c57b605347e70b972b64c21b65ae86ec789f98414",
    "sommerwire/engine.js": "d8261ff28c49c84edbc77757c26e4c94ff51b037dd4f85f47579f4f15bfe54e1",
  })) {
    if (createHash("sha256").update(await readFile(join(vendor, file))).digest("hex") !== hash)
      throw new Error("Unexpected engine file " + file);
  }
  const folders = modules.flatMap((id) => /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(id.replaceAll("\\", "/"))?.[1] ?? []); // the last such folder in the path
  return (await Promise.all([...new Set([...folders, ...more, join(vendor, "galerkin"), join(vendor, "sommerwire")])].map(licenseOf))).sort((a, b) => a.name.replace("@", "").localeCompare(b.name.replace("@", "")));
}
