# NEC-2 for this app

`nec2c-wasm-0.1.1.tgz` is nec2c 1.3.1, the C version of NEC-2 by Neoklis Kyriazis (5B4AZ), compiled to WebAssembly. It is free software under the
GPL, version 3 or later, like this app. The file is exactly what the project [nec2-js](https://github.com/charlieh0tel/nec2-js) published on npm as
`nec2c-wasm` 0.1.1. It holds the source code, the script that builds the program from it, and the licenses. `npm install` unpacks it, and the build of
the app copies the program into the app's folder.

It is kept here because npm marks this version as outdated, and the project could take it away. Don't replace it with a newer one without running
`research/scripts/nec2_far.ts`: versions 0.1.2 to 0.1.4 hold nec2c 1.3.2, which is wrong for long wires near the ground. The reasons are in
`docs/research/nec2-trial.md`.

SHA-512, as npm gives it: `zsz6nDmYm6VfyhXoTY+WJjtxi388XJIEwyxG82/dyrpAJ5Bm19yLOm+f9SDsQeKirCeyeq/6eG3hIupW+qaESw==`
