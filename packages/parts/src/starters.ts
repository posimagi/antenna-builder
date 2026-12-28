// Starter assemblies. Ordinary antenna files, ready to take apart. They also show what the format looks like (docs/FILE-FORMAT.md).

import { parseProject, type Project } from "@app/core";

export interface Starter { id: string; label: string; /** The lowest frequency that it makes sense for, in MHz. */ from?: number; /** The starter it stands in for, on bands closer to its own. */ like?: string; readonly project: Project }

/** Read the first time it is asked for. */
function starter(id: string, label: string, text: string, like?: string, { from, ground = "average" }: { from?: number; ground?: string } = {}): Starter {
  let read: Project | null = null;
  return { id, label, ...(like ? { like } : {}), ...(from ? { from } : {}), get project() { return (read ??= parseProject(`format: 2\nground: ${ground}\n${text}`)); } };
}

/** A mast, and a dipole of some kind fed through a balun and coax. */
const hung = (o: { name: string; bands: string; mast: string; element: string; balun?: string; cable: string; length: string }) => `
name: ${o.name}
bands: [${o.bands}]
parts:
  mast: {type: mast, on: ground, height: ${o.mast}}
  driven: {type: element, on: mast at top, fed: center, orientation: across, diameter: 14 AWG, material: copper, ${o.element}}
  balun: {type: transformer, ratio: ${o.balun ?? "1:1"}}
  coax: {type: feedline, cable: ${o.cable}, length: ${o.length}}
  radio: {type: radio, power: 100 W}
connections:
  - balun.antenna.hot to driven.arm1
  - balun.antenna.return to driven.arm2
  - coax.antenna to balun.radio
  - coax.radio to radio.antenna
`;

export const STARTERS: Starter[] = [
  starter("dipole", "Dipole",
    hung({ name: "20m dipole", bands: "20m", mast: "10 m", element: "length: 10.25 m", cable: "RG-8X", length: "20 m" })),
  starter("inverted-v", "Inverted V",
    hung({ name: "40m inverted V", bands: "40m", mast: "12 m", element: "length: 20.6 m, droop: 40 deg", cable: "RG-8X", length: "25 m" })),
  starter("vertical", "Vertical with radials", `
name: 40m vertical
bands: [40m]
parts:
  vertical: {type: element, on: ground, orientation: upright, length: 10.1 m, fed: base, diameter: 25 mm, material: aluminum}
  radials: {type: radials, on: vertical at base, count: 16, length: 10 m, placement: buried, depth: 5 cm, diameter: 14 AWG}
  coax: {type: feedline, cable: RG-213, length: 20 m}
  radio: {type: radio, power: 100 W}
connections:
  - coax.antenna.pin to vertical.base
  - coax.antenna.shield to radials.hub
  - coax.radio to radio.antenna
`),
  starter("efhw", "End-fed half-wave", `
name: 40m end-fed half-wave
bands: [40m, 20m, 10m]
parts:
  near: {type: mast, name: Near support, on: ground, height: 8 m}
  far: {type: anchor point, name: Far support, on: ground, north: 20 m, height: 4 m}
  wire: {type: wire, from: near at top, to: far at top, set by: length, length: 19.8 m, diameter: 14 AWG, material: copper}
  counterpoise: {type: counterpoise, on: wire at near, length: 2 m, heading: 180 deg, droop: 30 deg, diameter: 14 AWG}
  unun: {type: transformer, ratio: 49:1, loss: 0.5 dB}
  coax: {type: feedline, cable: RG-58, length: 12 m}
  radio: {type: radio, power: 100 W}
connections:
  - unun.antenna.hot to wire.near
  - unun.antenna.return to counterpoise.near
  - coax.antenna to unun.radio
  - coax.radio to radio.antenna
`),
  starter("yagi", "Three-element Yagi", `
name: 20m Yagi
bands: [20m]
parts:
  mast: {type: mast, on: ground, height: 12 m}
  boom: {type: boom, on: mast at top, length: 5.4 m, heading: 0 deg}
  reflector: {type: element, on: boom at 0 m, orientation: across, length: 10.52 m, diameter: 25 mm, material: aluminum}
  driven: {type: element, on: boom at 3.3 m, orientation: across, length: 10.27 m, fed: center, diameter: 25 mm, material: aluminum}
  director: {type: element, on: boom at 5.4 m, orientation: across, length: 9.37 m, diameter: 25 mm, material: aluminum}
  balun: {type: transformer, ratio: 1:1}
  coax: {type: feedline, cable: RG-213, length: 25 m}
  radio: {type: radio, power: 100 W}
connections:
  - balun.antenna.hot to driven.arm1
  - balun.antenna.return to driven.arm2
  - coax.antenna to balun.radio
  - coax.radio to radio.antenna
`),
  starter("gamma-yagi", "Gamma-matched Yagi", `
name: 20m Yagi with a gamma match
bands: [20m]
parts:
  mast: {type: mast, on: ground, height: 12 m}
  boom: {type: boom, on: mast at top, length: 5.4 m, heading: 0 deg, metal: true, diameter: 50 mm}
  reflector: {type: element, on: "boom at 0 m, bonded", orientation: across, length: 10.53 m, diameter: 25 mm, material: aluminum}
  driven: {type: element, on: "boom at 2.4 m, bonded", orientation: across, length: 9.91 m, diameter: 25 mm, material: aluminum}
  director: {type: element, on: "boom at 5.4 m, bonded", orientation: across, length: 9.38 m, diameter: 25 mm, material: aluminum}
  gamma: {type: gamma match, on: driven at center, length: 1.16 m, spacing: 100 mm, diameter: 10 mm, series: 75 pF, side: below}
  coax: {type: feedline, cable: RG-213, length: 25 m}
  radio: {type: radio, power: 100 W}
connections:
  - coax.antenna.pin to gamma.radio.rod
  - coax.antenna.shield to gamma.radio.element
  - coax.radio to radio.antenna
`),
  starter("hairpin-yagi", "Hairpin-matched Yagi", `
name: 20m Yagi with a hairpin match
bands: [20m]
parts:
  mast: {type: mast, on: ground, height: 12 m}
  boom: {type: boom, on: mast at top, length: 5.4 m, heading: 0 deg}
  reflector: {type: element, on: boom at 0 m, orientation: across, length: 10.52 m, diameter: 25 mm, material: aluminum}
  driven: {type: element, on: boom at 2.4 m, orientation: across, length: 9.87 m, fed: center, diameter: 25 mm, material: aluminum}
  director: {type: element, on: boom at 5.4 m, orientation: across, length: 9.37 m, diameter: 25 mm, material: aluminum}
  hairpin: {type: hairpin, length: 0.51 m, spacing: 50 mm, diameter: 6 mm}
  balun: {type: transformer, ratio: 1:1}
  coax: {type: feedline, cable: RG-213, length: 25 m}
  radio: {type: radio, power: 100 W}
connections:
  - balun.antenna.hot to driven.arm1
  - balun.antenna.return to driven.arm2
  - hairpin.across.side1 to driven.arm1
  - hairpin.across.side2 to driven.arm2
  - coax.antenna to balun.radio
  - coax.radio to radio.antenna
`),
  starter("fan", "Fan dipole", `
name: 40m and 20m fan dipole
bands: [40m, 20m]
parts:
  mast: {type: mast, on: ground, height: 12 m}
  long: {type: element, name: 40m dipole, on: mast at top, orientation: across, length: 20.4 m, fed: center, droop: 20 deg, diameter: 14 AWG, material: copper}
  short: {type: element, name: 20m dipole, on: mast at top, turn: 25 deg, orientation: across, length: 10.6 m, fed: center, droop: 20 deg, diameter: 14 AWG, material: copper}
  balun: {type: transformer, ratio: 1:1}
  coax: {type: feedline, cable: RG-213, length: 20 m}
  radio: {type: radio, power: 100 W}
connections:
  - balun.antenna.hot to long.arm1
  - balun.antenna.return to long.arm2
  - balun.antenna.hot to short.arm1
  - balun.antenna.return to short.arm2
  - coax.antenna to balun.radio
  - coax.radio to radio.antenna
`),
  starter("folded", "Folded dipole",
    hung({ name: "40m folded dipole", bands: "40m", mast: "12 m", element: "length: 20.3 m, folded: true, fold spacing: 100 mm", balun: "4:1", cable: "RG-213", length: "20 m" })),
  starter("off-center", "Off-center-fed dipole",
    hung({ name: "Off-center-fed dipole", bands: "40m, 80m, 20m, 10m", mast: "12 m", element: "length: 41.6 m, droop: 15 deg", balun: "4:1, loss: 0.2 dB", cable: "RG-213", length: "15 m" }).replace("fed: center", "fed: 33%")),
  starter("doublet", "ZS6BKW doublet", `
name: ZS6BKW doublet
bands: [40m, 20m, 17m, 12m, 10m]
parts:
  mast: {type: mast, on: ground, height: 12 m}
  driven: {type: element, on: mast at top, orientation: across, length: 28.4 m, fed: center, droop: 10 deg, diameter: 14 AWG, material: copper}
  ladder: {type: feedline, name: Matching line, cable: Window line, length: 12.2 m}
  balun: {type: transformer, ratio: 1:1, loss: 0.1 dB}
  coax: {type: feedline, cable: RG-213, length: 10 m}
  radio: {type: radio, power: 100 W}
connections:
  - ladder.antenna.wire1 to driven.arm1
  - ladder.antenna.wire2 to driven.arm2
  - balun.antenna to ladder.radio
  - coax.antenna to balun.radio
  - coax.radio to radio.antenna
`),
  starter("remote-tuner", "Wire with a remote tuner", `
name: Wire with a remote tuner
bands: [40m, 80m, 30m, 20m, 15m]
parts:
  near: {type: mast, name: Near support, on: ground, height: 3 m}
  far: {type: anchor point, name: Far support, on: ground, north: 24 m, height: 10 m}
  wire: {type: wire, from: near at top, to: far at top, set by: supports, diameter: 14 AWG, material: copper}
  radials: {type: radials, on: near at top, count: 4, length: 8 m, placement: raised, droop: 15 deg, diameter: 14 AWG}
  tuner: {type: tuner, place: remote}
  coax: {type: feedline, cable: RG-213, length: 25 m}
  radio: {type: radio, power: 100 W}
connections:
  - tuner.antenna.hot to wire.near
  - tuner.antenna.return to radials.hub
  - coax.antenna to tuner.radio
  - coax.radio to radio.antenna
`),
  starter("delta", "Delta loop", `
name: 40m delta loop
bands: [40m]
parts:
  apex: {type: mast, name: Top support, on: ground, height: 15 m}
  south: {type: anchor point, name: South corner, on: ground, north: -7.6 m, height: 3 m}
  north: {type: anchor point, name: North corner, on: ground, north: 7.6 m, height: 3 m}
  loop: {type: wire, name: Loop, from: apex at top, via: [south at top, north at top], to: loop at near, diameter: 14 AWG, material: copper}
  balun: {type: transformer, ratio: 2:1, loss: 0.1 dB}
  coax: {type: feedline, cable: RG-213, length: 20 m}
  radio: {type: radio, power: 100 W}
connections:
  - balun.antenna.hot to loop.near
  - balun.antenna.return to loop.far
  - coax.antenna to balun.radio
  - coax.radio to radio.antenna
`),
  starter("moxon", "Moxon beam", `
name: 10m Moxon
bands: [10m]
parts:
  mast: {type: mast, on: ground, height: 10 m}
  boom: {type: boom, on: mast at top, length: 1.4 m, heading: 0 deg}
  reflector: {type: element, on: boom at 0 m, orientation: across, length: 5.28 m, bend: forward, bend length: 0.72 m, diameter: 12 AWG, material: copper}
  driven: {type: element, on: boom at 1.4 m, orientation: across, length: 4.98 m, fed: center, bend: back, bend length: 0.57 m, diameter: 12 AWG, material: copper}
  balun: {type: transformer, ratio: 1:1}
  coax: {type: feedline, cable: RG-213, length: 15 m}
  radio: {type: radio, power: 100 W}
connections:
  - balun.antenna.hot to driven.arm1
  - balun.antenna.return to driven.arm2
  - coax.antenna to balun.radio
  - coax.radio to radio.antenna
`),
  starter("ground-plane", "Ground plane", `
name: 20m ground plane
bands: [20m]
parts:
  vertical: {type: element, on: ground, up: 3 m, orientation: upright, length: 5.05 m, fed: base, diameter: 20 mm, material: aluminum}
  radials: {type: radials, on: vertical at base, count: 4, length: 5.05 m, placement: raised, droop: 35 deg, diameter: 14 AWG}
  coax: {type: feedline, cable: RG-213, length: 15 m}
  radio: {type: radio, power: 100 W}
connections:
  - coax.antenna.pin to vertical.base
  - coax.antenna.shield to radials.hub
  - coax.radio to radio.antenna
`),
  starter("inverted-l", "Inverted L", `
name: 80m inverted L
bands: [80m]
parts:
  vertical: {type: element, on: ground, orientation: upright, length: 12 m, fed: base, diameter: 14 AWG, material: copper}
  radials: {type: radials, on: vertical at base, count: 16, length: 15 m, placement: buried, depth: 5 cm, diameter: 14 AWG}
  far: {type: anchor point, name: Far support, on: ground, north: 8 m, height: 12 m}
  top: {type: wire, name: Top wire, from: "vertical at top, bonded", to: far at top, diameter: 14 AWG, material: copper}
  coax: {type: feedline, cable: RG-213, length: 20 m}
  radio: {type: radio, power: 100 W}
connections:
  - coax.antenna.pin to vertical.base
  - coax.antenna.shield to radials.hub
  - coax.radio to radio.antenna
`),
  starter("tee-top", "T vertical", `
name: 80m T vertical
bands: [80m]
parts:
  west: {type: mast, name: West support, on: ground, west: 8 m, height: 12 m}
  east: {type: anchor point, name: East support, on: ground, west: -8 m, height: 12 m}
  vertical: {type: element, on: ground, orientation: upright, length: 12 m, fed: base, diameter: 14 AWG, material: copper}
  top: {type: wire, name: Top wire, from: west at top, via: ["vertical at top, bonded"], to: east at top, diameter: 14 AWG, material: copper}
  radials: {type: radials, on: vertical at base, count: 16, length: 15 m, placement: buried, depth: 5 cm, diameter: 14 AWG}
  match: {type: L network, kind: lowpass, across: antenna, inductance: 8.2 uH, capacitance: 413 pF}
  coax: {type: feedline, cable: RG-213, length: 20 m}
  radio: {type: radio, power: 100 W}
connections:
  - match.antenna.hot to vertical.base
  - match.antenna.return to radials.hub
  - coax.antenna to match.radio
  - coax.radio to radio.antenna
`),
  starter("shunt-tower", "Shunt-fed tower", `
name: 80m shunt-fed tower
bands: [80m]
parts:
  tower: {type: mast, name: Tower, on: ground, height: 18 m, metal: true, diameter: 250 mm}
  radials: {type: radials, on: "tower at base, bonded", count: 16, length: 15 m, placement: buried, depth: 5 cm, diameter: 14 AWG}
  gamma: {type: gamma match, on: tower at 0.5 m, length: 6.2 m, spacing: 0.5 m, diameter: 12 AWG, series: 150 pF}
  coax: {type: feedline, cable: RG-213, length: 25 m}
  radio: {type: radio, power: 100 W}
connections:
  - coax.antenna.pin to gamma.radio.rod
  - coax.antenna.shield to gamma.radio.element
  - coax.radio to radio.antenna
`),
  starter("yagi-2m", "Three-element Yagi for 2 m", `
name: 2m Yagi
bands: [2m]
parts:
  mast: {type: mast, on: ground, height: 6 m}
  boom: {type: boom, on: mast at top, length: 1 m, heading: 0 deg}
  reflector: {type: element, on: boom at 0 m, orientation: across, length: 1.03 m, diameter: 6 mm, material: aluminum}
  driven: {type: element, on: boom at 0.45 m, orientation: across, length: 0.95 m, fed: center, diameter: 6 mm, material: aluminum}
  director: {type: element, on: boom at 1 m, orientation: across, length: 0.89 m, diameter: 6 mm, material: aluminum}
  coax: {type: feedline, cable: LMR-400, length: 10 m}
  radio: {type: radio, power: 50 W}
connections:
  - coax.antenna.pin to driven.arm1
  - coax.antenna.shield to driven.arm2
  - coax.radio to radio.antenna
`, "yagi"),
  // Scaled down from 20 m, the tubes of these two would be much thinner than anyone uses.
  starter("gamma-yagi-2m", "Gamma-matched Yagi for 2 m", `
name: 2m Yagi with a gamma match
bands: [2m]
parts:
  mast: {type: mast, on: ground, height: 6 m}
  boom: {type: boom, on: mast at top, length: 0.52 m, heading: 0 deg, metal: true, diameter: 20 mm}
  reflector: {type: element, on: "boom at 0 m, bonded", orientation: across, length: 1.027 m, diameter: 6 mm, material: aluminum}
  driven: {type: element, on: "boom at 0.23 m, bonded", orientation: across, length: 0.958 m, diameter: 6 mm, material: aluminum}
  director: {type: element, on: "boom at 0.52 m, bonded", orientation: across, length: 0.901 m, diameter: 6 mm, material: aluminum}
  gamma: {type: gamma match, on: driven at center, length: 122 mm, spacing: 20 mm, diameter: 4 mm, series: 8.2 pF, side: below}
  coax: {type: feedline, cable: LMR-400, length: 10 m}
  radio: {type: radio, power: 50 W}
connections:
  - coax.antenna.pin to gamma.radio.rod
  - coax.antenna.shield to gamma.radio.element
  - coax.radio to radio.antenna
`, "gamma-yagi"),
  starter("gamma-yagi-70cm", "Gamma-matched Yagi for 70 cm", `
name: 70cm Yagi with a gamma match
bands: [70cm]
parts:
  mast: {type: mast, on: ground, height: 6 m}
  boom: {type: boom, on: mast at top, length: 0.17 m, heading: 0 deg, metal: true, diameter: 15 mm}
  reflector: {type: element, on: "boom at 0 m, bonded", orientation: across, length: 0.351 m, diameter: 4 mm, material: aluminum}
  driven: {type: element, on: "boom at 75 mm, bonded", orientation: across, length: 0.327 m, diameter: 4 mm, material: aluminum}
  director: {type: element, on: "boom at 0.17 m, bonded", orientation: across, length: 0.297 m, diameter: 4 mm, material: aluminum}
  gamma: {type: gamma match, on: driven at center, length: 38.6 mm, spacing: 15 mm, diameter: 3 mm, series: 3.3 pF, side: below}
  coax: {type: feedline, cable: LMR-400, length: 10 m}
  radio: {type: radio, power: 50 W}
connections:
  - coax.antenna.pin to gamma.radio.rod
  - coax.antenna.shield to gamma.radio.element
  - coax.radio to radio.antenna
`, "gamma-yagi"),
  starter("hairpin-yagi-2m", "Hairpin-matched Yagi for 2 m", `
name: 2m Yagi with a hairpin match
bands: [2m]
parts:
  mast: {type: mast, on: ground, height: 6 m}
  boom: {type: boom, on: mast at top, length: 0.52 m, heading: 0 deg}
  reflector: {type: element, on: boom at 0 m, orientation: across, length: 1.02 m, diameter: 6 mm, material: aluminum}
  driven: {type: element, on: boom at 0.23 m, orientation: across, length: 0.945 m, fed: center, diameter: 6 mm, material: aluminum}
  director: {type: element, on: boom at 0.52 m, orientation: across, length: 0.894 m, diameter: 6 mm, material: aluminum}
  hairpin: {type: hairpin, length: 51.6 mm, spacing: 20 mm, diameter: 3 mm}
  balun: {type: transformer, ratio: 1:1}
  coax: {type: feedline, cable: LMR-400, length: 10 m}
  radio: {type: radio, power: 50 W}
connections:
  - balun.antenna.hot to driven.arm1
  - balun.antenna.return to driven.arm2
  - hairpin.across.side1 to driven.arm1
  - hairpin.across.side2 to driven.arm2
  - coax.antenna to balun.radio
  - coax.radio to radio.antenna
`, "hairpin-yagi"),
  starter("hairpin-yagi-70cm", "Hairpin-matched Yagi for 70 cm", `
name: 70cm Yagi with a hairpin match
bands: [70cm]
parts:
  mast: {type: mast, on: ground, height: 6 m}
  boom: {type: boom, on: mast at top, length: 0.17 m, heading: 0 deg}
  reflector: {type: element, on: boom at 0 m, orientation: across, length: 0.345 m, diameter: 4 mm, material: aluminum}
  driven: {type: element, on: boom at 75 mm, orientation: across, length: 0.311 m, fed: center, diameter: 4 mm, material: aluminum}
  director: {type: element, on: boom at 0.17 m, orientation: across, length: 0.29 m, diameter: 4 mm, material: aluminum}
  hairpin: {type: hairpin, length: 19.2 mm, spacing: 12 mm, diameter: 2 mm}
  balun: {type: transformer, ratio: 1:1}
  coax: {type: feedline, cable: LMR-400, length: 10 m}
  radio: {type: radio, power: 50 W}
connections:
  - balun.antenna.hot to driven.arm1
  - balun.antenna.return to driven.arm2
  - hairpin.across.side1 to driven.arm1
  - hairpin.across.side2 to driven.arm2
  - coax.antenna to balun.radio
  - coax.radio to radio.antenna
`, "hairpin-yagi"),
  // In free space, so that the gain is that of the dish. Pointed at the horizon over soil, the reflection from the ground would add up to 6 dB.
  starter("dish", "Dish with feedhorn", `
name: 23cm dish
bands: [23cm]
parts:
  mast: {type: mast, on: ground, height: 3 m}
  dish: {type: dish, on: mast at top, diameter: 3 m, error: 2 mm}
  horn: {type: feedhorn, on: dish at focus, diameter: 179 mm}
  coax: {type: feedline, cable: LMR-600, length: 10 m}
  radio: {type: radio, power: 100 W}
connections:
  - coax.antenna to horn.feedpoint
  - coax.radio to radio.antenna
`, undefined, { from: 400, ground: "free space" }),
];
