# Included engines

The desktop and web builds check the two beta engine files against the SHA-256 hashes in [licenses.mjs](../apps/desktop/licenses.mjs). **Help → About** includes attribution and license texts. The build uses these local files. You only need Rust to rebuild the Galerkin module.

## Galerkin

[wireant v0.13.1, galerkin crate 0.1.0](https://github.com/tanganyika/wireant/tree/633e2ebf0f3be9bc489b8fa9a63036ae70f0b5c2/galerkin) by tanganyika, used under the [MIT option](galerkin/LICENSE). The source archive contains the crate's source, manifest, and upstream licenses at that commit. [Cargo.lock](galerkin/Cargo.lock) pins the dependencies. The [dependency notices](galerkin/THIRD-PARTY-NOTICES.md) and compressed Rust standard library notices ship with the app.

[build.py](galerkin/build.py) applies the local changes to a temporary copy. It uses the analytic limit of the difference between the air and soil kernels at a crossing so that the junction term is independent of wire order. It also uses the exact final geometric grid point in the transmitted field table to avoid two nearly coincident interpolation points. These changes are experimental. Timing moves to JavaScript. [bridge.rs](galerkin/bridge.rs) provides a single-threaded WebAssembly interface with separate caches for exact frequencies and sweep interpolation. Each calculation worker owns an instance.

To rebuild, use Python 3.11 or newer, tar, and Rust with the standard library notices. The checked-in build used Rust 1.101.0 on Linux.

```sh
rustup target add wasm32-unknown-unknown
python3 vendor/galerkin/build.py
sha256sum vendor/galerkin/galerkin.wasm
```

Different compiler versions can produce different binaries. Verify the source, tests, and notices before changing the expected digest.

## Sommerwire

[Sommerwire at fc3ab6f](https://github.com/KoenVdH/sommerwire/tree/fc3ab6f44aba4322fc9a97e696c1244d5912d758) by Koen Van den Heuvel, ON9PK, and contributors, under the [MIT license](sommerwire/LICENSE). [engine.js](sommerwire/engine.js) is the solver source. The skin resistance calculation accepts a conductivity per wire so a model can include different metals. The original material setting remains the default if the array is absent.

## NEC-2

`nec2c-wasm-0.1.1.tgz` is nec2c 1.3.1, the C version of NEC-2 by Neoklis Kyriazis (5B4AZ), compiled to WebAssembly. It is free software under the
GPL, version 3 or later, like this app. The file is exactly what the project [nec2-js](https://github.com/charlieh0tel/nec2-js) published on npm as
`nec2c-wasm` 0.1.1. It holds the source code, the script that builds the program from it, and the licenses. `npm install` unpacks it, and the build of
the app copies the program into the app's folder.

It is kept here because npm marks this version as outdated, and the project could take it away. Don't replace it with a newer one
without comparing the results: versions 0.1.2 to 0.1.4 hold nec2c 1.3.2, which is wrong for wires that are longer than about a wavelength and near the
ground.

SHA-512, as npm gives it: `zsz6nDmYm6VfyhXoTY+WJjtxi388XJIEwyxG82/dyrpAJ5Bm19yLOm+f9SDsQeKirCeyeq/6eG3hIupW+qaESw==`
