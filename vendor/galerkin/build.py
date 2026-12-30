"""Rebuild with Python 3.11+, tar, Rust, and wasm32-unknown-unknown."""
from pathlib import Path
import gzip, os, shutil, subprocess, tempfile, tomllib

here = Path(__file__).resolve().parent
with tempfile.TemporaryDirectory() as temp:
    work = Path(temp)
    subprocess.run(["tar", "-xzf", here/"source.tar.gz", "-C", work], check=True)
    root = work/"galerkin"
    path = root/"src/model.rs"
    text = path.read_text()
    # A crossing belongs to the physical node. Summing over its star basis
    # counted the same crossing more than once depending on wire order.
    # Use lim R->0 (exp(-jk_air R) - exp(-jk_ground R))/(4 pi R).
    # Host timing isn't available on this target. JS measures wall time.
    edits = [
        ("let jx: C = u.iter().zip(&jump).map(|(a, b)| b * *a).sum();",
         "let jx = scale * C::new(0., 1.) * (k_ground - k_air) / (4. * PI);"),
        ("use std::time::Instant;", ""),
        ("let t0 = Instant::now();", ""),
        ("let t1 = Instant::now();", ""),
        ("(t1 - t0).as_secs_f64() * 1e3", "0."),
        ("t1.elapsed().as_secs_f64() * 1e3", "0."),
    ]
    for old, new in edits:
        assert text.count(old) == 1, old
        text = text.replace(old, new)
    path.write_text(text)
    # The last geometric knot is exactly 'near'. Recomputing lo * (near / lo)
    # can give one ulp less than hi, creating two nearly coincident spline knots.
    path = root/"src/sommerfeld.rs"
    text = path.read_text()
    old = "v.push(lo * (near / lo).powf(i as f64 / n as f64));"
    assert text.count(old) == 1
    path.write_text(text.replace(old, "v.push(if i == n { near } else { lo * (near / lo).powf(i as f64 / n as f64) });"))
    shutil.copyfile(here/"bridge.rs", root/"src/bridge.rs")
    with (root/"src/lib.rs").open("a") as f:
        f.write("\nmod bridge;\n")
    manifest = root/"Cargo.toml"
    manifest.write_text(manifest.read_text().split("[dev-dependencies]")[0])
    with manifest.open("a") as f:
        f.write('\n[lib]\ncrate-type = ["cdylib"]\n[profile.release]\nlto = true\nstrip = true\n')
    shutil.copyfile(here/"Cargo.lock", root/"Cargo.lock")
    subprocess.run(["cargo","build","--locked","--release","--target","wasm32-unknown-unknown","--target-dir",work/"target"],
                   cwd=root, check=True)
    shutil.copyfile(work/"target/wasm32-unknown-unknown/release/galerkin.wasm",here/"galerkin.wasm")
    cargo = Path(os.environ.get("CARGO_HOME",Path.home()/".cargo"))
    with (here/"THIRD-PARTY-NOTICES.md").open("w") as out:
        for p in tomllib.loads((root/"Cargo.lock").read_text())["package"]:
            if p["name"] == "galerkin": continue
            name = p["name"]+"-"+p["version"]
            dep = next((cargo/"registry/src").glob("*/"+name))
            file = dep/("LICENSE.txt" if p["name"]=="libm" else "LICENSE-MIT")
            print("## "+name+"\n\n"+'\n'.join(line.rstrip() for line in file.read_text().strip().splitlines())+"\n",file=out)
        sysroot = Path(subprocess.check_output(["rustc","--print","sysroot"], text=True).strip())
        rust = sysroot/"share/doc/rust"
        license = (rust/"licenses/MIT.txt").read_text().replace("<year> <copyright holders>", "The Rust Project Developers")
        print("## Rust standard library\n\n"+license.strip(), file=out)
        print("\nAdditional notices are in COPYRIGHT-library.html.gz.", file=out)
        (here/"COPYRIGHT-library.html.gz").write_bytes(gzip.compress((rust/"COPYRIGHT-library.html").read_bytes(), mtime=0))
