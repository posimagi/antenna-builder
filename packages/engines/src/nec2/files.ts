// NEC-2 comes with the app: nec2c by Neoklis Kyriazis (5B4AZ), compiled to WebAssembly by the project nec2c-wasm. It is free software under the same
// license as this app. The archive in vendor/ is what that project published, with the source code, so no build depends on npm keeping it.
//
// Don't move to 0.1.2, 0.1.3, or 0.1.4. They hold nec2c 1.3.2, where a `return` is missing in `fbar` in somnec.c. Over real soil, that spoils what
// segments more than about a wavelength apart do to each other, so wires longer than that come out completely wrong if they hang low. See
// research/scripts/nec2_far.ts. npm calls 0.1.1 outdated because of a comment line in the input that could be too long. The app's has 18 characters.

export const NEC2_VERSION = "1.3.1";
/** The files that make up the program. No others are ever run. */
export const NEC2_FILES = [
  { name: "nec2c.mjs", sha256: "0861fd5411c09afcc5cd53f212c02d7594b6430ee34cffb7c162d53fbe216ceb" },
  { name: "nec2c.wasm", sha256: "dc41a068da62253f830a8818d24b24f8e428f1185387b2509d14af3929970959" },
];

/** Does this path stand for NEC-2? Everything else in the list of engines is a program of the user's own. */
export const isNec2 = (path: string) => /nec2c\.wasm$/i.test(path);
