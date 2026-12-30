// Single-threaded WebAssembly. One instance per worker. Exchange numeric arrays
// with JavaScript, retaining only a bounded cache of ground integrals across jobs.
use crate::{Conductor, Error, Ground, Insulation, Model, RealGround, TableCache, Wire};
use num_complex::Complex64 as C;
use std::cell::RefCell;

thread_local! {
    static DATA: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) };
    static EXACT: TableCache = TableCache::default();
    static SWEEP: TableCache = TableCache::default();
}

#[unsafe(no_mangle)]
pub extern "C" fn reserve(len: usize) -> *mut f64 {
    DATA.with_borrow_mut(|v| { v.resize(len, 0.); v.as_mut_ptr() })
}

#[unsafe(no_mangle)]
pub extern "C" fn length() -> usize {
    DATA.with_borrow(|v| v.len())
}

#[unsafe(no_mangle)]
pub extern "C" fn run() -> *const f64 {
    DATA.with_borrow_mut(|v| {
        // Errors start with -1 followed by UTF-8 bytes. Success starts with 0.
        *v = calculate(v).unwrap_or_else(|e| {
            let mut out = vec![-1.];
            out.extend(e.0.bytes().map(f64::from));
            out
        });
        v.as_ptr()
    })
}

fn calculate(input: &[f64]) -> Result<Vec<f64>, Error> {
    let freq = input[0] * 1e6;
    let ground = match input[1] {
        -1. => Ground::Perfect,
        0. => Ground::Free,
        eps_r => Ground::Real(RealGround { eps_r, sigma: input[2] }),
    };
    let (nt, np) = (input[3] as usize, input[4] as usize);
    let (dt, dp) = (input[5].to_radians(), input[6].to_radians());
    let n = input[7] as usize;
    let ports = &input[9..9 + 3 * n];
    let mut wires = Vec::new();
    for w in input[9 + 3 * n..].chunks_exact(12) {
        let mut wire = Wire::new([w[0],w[1],w[2]], [w[3],w[4],w[5]], w[6], w[7] as usize);
        if w[8] > 0. {
            wire.insulation = Some(Insulation { thickness: w[8], eps_r: w[9] });
        }
        if w[10] > 0. { wire.conductor = Conductor::Lossy { sigma: w[10], mu_r: 1. }; }
        wire.series_l_per_m = w[11];
        wires.push(wire);
    }
    let mut model = Model::new(wires, ground);
    model.end_caps = false;
    // An interpolated table from a previous sweep must never change a selected frequency.
    if input[8] > 0. {
        model.tables = SWEEP.with(Clone::clone);
        model.tables.prepare(&model, &[freq])?;
    } else {
        model.tables = EXACT.with(Clone::clone);
    }
    let mut out = vec![0.; 1 + 2*n*n];
    for col in 0..n {
        model.sources.clear();
        for (i, p) in ports.chunks_exact(3).enumerate() {
            model.add_source(p[0] as usize, p[1] as usize, C::new(if i == col { p[2] } else { 0. }, 0.));
        }
        let solution = model.solve(freq)?;
        for (row, current) in solution.source_currents().iter().enumerate() {
            let y = current * ports[3*row + 2];
            let k = 1 + 2*(n*row + col);
            out[k] = y.re;
            out[k+1] = y.im;
        }
        if nt == 0 { continue; }
        for (_, _, i) in solution.segment_currents() { out.extend([i.re,i.im]); }
        for phi in 0..np {
            for theta in 0..nt {
                let (a,b) = solution.far_field(theta as f64 * dt, phi as f64 * dp);
                out.extend([a.re,a.im,b.re,b.im]);
            }
        }
    }
    Ok(out)
}
