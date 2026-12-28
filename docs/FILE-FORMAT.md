# Antenna files

The app saves an antenna as a [YAML](https://yaml.org) file with the extension `.yaml`. It is meant to be read, written, and compared by people: every part has a
name, sizes have units, and connections are plain lines. [FILE-PARTS.md](FILE-PARTS.md) lists every part with its settings and terminals.

The examples here are checked by `packages/parts/test/reference.test.ts`.

## A whole antenna

```yaml
format: 2
name: My first dipole
bands: [20m, 17m]
ground: average

parts:
  mast:
    type: mast
    on: ground
    height: 10 m

  dipole:
    type: element
    on: mast at top
    length: 10.4 m
    fed: center
    droop: 30 deg
    diameter: 14 AWG

  coax:
    type: feedline
    cable: RG-8X
    length: 20 m

  radio:
    type: radio
    power: 100 W

connections:
  - coax.antenna.pin to dipole.arm1
  - coax.antenna.shield to dipole.arm2
  - coax.radio to radio.antenna
```

To calculate it without opening the app: `npm run cli -- my-dipole.yaml`.

## The top of the file

| Entry | Meaning | If left out |
|---|---|---|
| `format` | The version of this format, which is 2. The app refuses files with a higher number | read as 2 |
| `name` | The name of the antenna | Untitled antenna |
| `bands` | The bands it is meant for. New parts are sized for the first one | `[20m]` |
| `ground` | What it stands on, such as `average`, `salt water`, or `free space` | `average` |
| `parts` | The parts, by name | must be there |
| `connections` | What is electrically connected to what | nothing |
| `detail` | How finely conductors are divided, if the usual isn't wanted: `{segments: 60, tips: true, feeds: true}` | the usual |
| `layout` | Where blocks were dragged to in the drawing. It never changes a result | arranged by the app |

Ground can also be given by its numbers: `ground: {dielectric: 13, conductivity: 0.005}`, with the conductivity in siemens per meter, from 0.00001 to 10, and
a dielectric constant from 1 to 100.

## Parts

The name of a part has letters, digits, and underscores, and is used wherever another part or a connection refers to it. `name` is a longer one for the screen.
Every part has a `type`. Everything else can be left out and then has its usual value.

### Sizes and other values

- With a unit: `10.2 m`, `35 mm`, `33 ft 6 in`, `33' 6"`, `1/2 in`, `45 deg`, `5 uH`, `100 pF`, `450 ohm`, `1.5 kW`.
- Wire by its gauge, `14 AWG` or `16 SWG`, or by its cross-section, `1.5 mm²`, which stands for the diameter of solid wire of that size.
- As a part of the wavelength on the first band: `0.48 * wavelength`, `1/4 wave`, or `half wave`.
- Without a unit, a number is in meters, degrees, ohms, watts, microhenries, or picofarads, whichever fits the setting. A calculation such as `143 / 14.2` is too.
  A unit behind it counts for all of it: `468 / 14.2 ft`.
- A comma is a decimal point: `10,5 m` is 10.5 m, and `1,250 m` is 1.25 m. Only before `ft`, `W`, `ohm`, and `kHz` does a comma with three digits after it
  mean thousands: `1,500 W` is 1500 W. With both marks, as in `1,234.5 m`, the last one is the decimal point. Between braces, YAML takes a comma for the end of
  a setting, so decimals need a point there.
- Feet and inches as in drawings, `33'-6"`, are 33 feet and 6 inches. With spaces around it, the `-` is a minus: `33' - 6"` is 32.5 feet.
- As a formula: `0.95 * 1/4 wave`, `1.05 * driven.length`, or `min(5 m, 0.5 * mast.height)`. In a formula, a setting of two words is written as one, with a
  capital letter: `driven.bendLength`.
- A `#` starts a comment in YAML, so wire gauges are written `14 AWG` and not `#14`.

### Where a part is

`on` names what holds the part, and where:

| Written as | Meaning |
|---|---|
| `on: ground` | On the ground, at the origin |
| `on: mast at top` | At a named place: `top` and `base` of anything upright, `start`, `center`, and `end` of a boom, `focus` of a dish, and so on |
| `on: boom at 2.6 m` | At a distance from its start or base |
| `on: driven at 25%` | At a part of its length |
| `on: boom at 2.6 m, bonded` | The same, and electrically connected there. Without `bonded`, a part is only held |

`north`, `west`, and `up` move it away from there, with negative values for south, east, and down. `turn` turns an element about its support.

Distances along a horizontal element count from its left end in the drawing. On a mast, that is the west end if its broadside is to the north. On a boom, it is the end that
is on the right when looking along the boom.

Being held by something never connects a part electrically. Only `bonded` and the lines under `connections` do. `bonded` needs a conductor on both sides: a wire,
an element, or a mast or boom with `metal: true`.

### Wires

A wire has an end at each side instead of `on`. `from` and `to` are written like `on`, and `via` lists the bends between them. If a bend also has a distance from
its support, it is written in braces.

```yaml
format: 2
name: An inverted L with a bend in its flat part
bands: [80m]

parts:
  mast: {type: mast, on: ground, height: 12 m}
  tree: {type: tree, on: ground, north: 15 m, height: 10 m}
  shed: {type: building, on: ground, north: 20 m, west: 5 m, height: 4 m}

  vertical:
    type: element
    on: ground
    north: 0.3 m
    length: 12 m
    fed: base
    diameter: 14 AWG

  top:
    type: wire
    from: vertical at top, bonded
    via:
      - {on: tree at top, up: -0.5 m}
    to: shed at top
    diameter: 14 AWG

  radials: {type: radials, on: vertical at base, count: 16, length: 10 m}
  match: {type: L network, across: antenna, inductance: 25.5 uH, capacitance: 105 pF}
  coax: {type: feedline, cable: RG-213, length: 20 m}
  radio: {type: radio}

connections:
  - match.antenna.hot to vertical.base
  - match.antenna.return to radials.hub
  - coax.antenna to match.radio
  - coax.radio to radio.antenna
```

- `to: loop at near`, where `loop` is the wire's own name, closes a loop.
- Without `to`, the far end hangs free, and `set by` says which two values decide where it is: `length+slope`, `length+height`, or `spacing+height`.
- With `to` and `set by: length`, the wire has exactly that length, and the support at its far end moves to fit. `set by: spacing` moves it to that distance.

## Coils

A coil has an inductance, or the size of a winding with one layer. Linear loading is a wire folded along the conductor and back:

```yaml
format: 2
name: Short dipole for 40 m
bands: [40m]

parts:
  mast: {type: mast, on: ground, height: 12 m}
  dipole: {type: element, on: mast at top, length: 13 m, fed: center, diameter: 14 AWG}
  left: {type: coil, on: dipole at 3.2 m, inductance: 10 uH}
  right: {type: coil, on: dipole at 9.8 m, set by: size, turns: 18.5, coil diameter: 50 mm, coil length: 60 mm, coil wire: 14 AWG}
  radio: {type: radio}

connections:
  - radio.antenna.pin to dipole.arm1
  - radio.antenna.shield to dipole.arm2
```

For linear loading, the line would be `left: {type: linear loading, on: dipole at 3.2 m, length: 2 m, spacing: 10 cm}`.

## Connections

Each line joins two terminals: `coax.antenna.pin to dipole.arm1`. A terminal is the name of the part, then the terminal, with a dot between.

| Kind of part | Terminals |
|---|---|
| Fed along its length | `arm1` and `arm2` |
| The ends of an upright element | `base` and `top` |
| The ends of any other element | `end1` and `end2` |
| The ends of a wire | `near` and `far` |
| Radials | `hub` |
| Coax | `antenna.pin` and `antenna.shield` on one side, `radio.pin` and `radio.shield` on the other |
| Ladder line | `antenna.wire1`, `antenna.wire2`, `radio.wire1`, and `radio.wire2` |
| Transformer, L network | `antenna.hot`, `antenna.return`, `radio.pin`, and `radio.shield` |
| Radio | `antenna.pin` and `antenna.shield` |

A whole plug can be named instead of its two sides: `coax.radio to radio.antenna` joins pin to pin and shield to shield. To split a coax, give each side a line of
its own, as in the examples. The names of the first side (`pin`, `hot`, `wire1`, `side1`, and `rod`) are interchangeable, and so are those of the second (`shield`,
`return`, `wire2`, `side2`, and `element`). A crossed connection is two lines as well: `coax.radio.pin to radio.antenna.shield` and
`coax.radio.shield to radio.antenna.pin`.

## JSON inside

Every YAML file can hold JSON, so anything can also be written that way, down to a whole file in JSON. The braces and brackets above are examples. The app itself
writes braces only where a value has parts of its own, such as an end of a wire that stands away from its support.

## What happens to things the app doesn't know

- Other spellings are understood where they can only mean one thing: `RG58` for `RG-58`, `aluminium`, `centre`, `yes`, `Coax.radio` for `coax.radio`, `20 m` for the
  band `20m`, and the words that the app shows, such as `horizontal` for `across`.
- An unknown setting has no effect, and the app says so. It is kept, and written back when the file is saved.
- An unknown cable, soil, band, material, or other choice is replaced by the usual one, and the app says so.
- A connection to a part or a terminal that doesn't exist is left out, and the app says so.
- An unknown type of part, a value of the wrong kind, or a line under `connections` that it can't read stops the file from opening, with a message that names the
  place.
- **Comments are lost when the app saves the file.** Text that should stay belongs in a setting of its own, `note: borrowed from the club`.

Files from versions before 0.0.5, which ended in `.antenna`, can't be opened. The format was never released.
