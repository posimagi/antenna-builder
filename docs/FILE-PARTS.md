# Parts, settings, and terminals in antenna files

Written by `packages/parts/test/reference.test.ts` from the code. Don't edit it by hand. [FILE-FORMAT.md](FILE-FORMAT.md) explains how files work.

A setting that is left out has its usual value. One that has no effect in some situation, such as the depth of radials that aren't buried, is ignored there.

## mast

Sets the height of what it carries.

Can be on: `ground`.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `height` | Height | length | `10 m` |
| `metal` | Made of | `false`: wood or fiberglass (invisible to radio)<br>`true`: metal (included) | `false` |
| `diameter` | Diameter | length | `50 mm` |

No terminals.

## anchor point

A tree, stake, or roof edge to tie a wire to. It isn't part of the simulation.

Can be on: `ground`.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `height` | Height | length | `6 m` |

No terminals.

## boom

Sets the spacing of the elements on it. Drag them along it.

Can be on: a mast, an anchor point.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `length` | Length | length | `5.4 m` |
| `heading` | Points toward | angle | `0 deg` |
| `attach` | Held at | place | `center` |
| `metal` | Made of | `false`: wood or fiberglass (invisible to radio)<br>`true`: metal (included) | `false` |
| `diameter` | Diameter | length | `50 mm` |

No terminals.

## element

A rod or wire that radiates.

Can be on: a boom, a mast, `ground`, an anchor point.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `length` | Length | length | `0.48 * wavelength` |
| `fed` | Role | `true`, or the place of the feedpoint | not fed |
| `orientation` | Direction | `across`: horizontal<br>`upright`: vertical | `upright` on the ground, otherwise `across` |
| `droop` | Arms droop by | angle | `0 deg` |
| `bend` | Ends | `none`: straight<br>`down`: bent down<br>`up`: bent up<br>`forward`: bent forward<br>`back`: bent back | `none` |
| `bend length` | Length of each bent end | length | `0.07 * wavelength` |
| `folded` | Conductors | `false`: one<br>`true`: two (folded dipole) | `false` |
| `fold spacing` | Distance between the two | length | `50 mm` |
| `fold diameter` | Diameter of the second one | length | the same |
| `diameter` | Diameter | length | `25 mm` |
| `material` | Material | `copper`<br>`aluminum`<br>`steel`: galvanized steel<br>`stainless`: stainless steel<br>`perfect`: lossless | `copper` |
| `insulation` | Insulation | `none`: bare<br>`thin`: thin (0.4 mm)<br>`pvc`: house wire (0.8 mm) | `none` |
| `taper` | Tube sections | text | none |
| `segments` | Segments | number | automatic |

Terminals:

- Lying, fed along its length: `arm1`, `arm2`, `end1`, `end2`
- Lying, otherwise: `end1`, `end2`
- Standing: `base`, `top`
- Standing, fed along its length: `arm1`, `arm2`, `base`, `top`

## wire

A wire between two supports, or from one support to a point you describe.

Its ends are given by `from` and `to`, and bends between them by `via`. See FILE-FORMAT.md.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `set by` | Set by | With `to`: `supports`: where its supports are<br>`length`: wire length (moves the far support)<br>`spacing`: support spacing (moves the far support)<br>Without: `length+slope`: length and slope<br>`length+height`: length and far end height<br>`spacing+height`: ground distance and far end height | the first one |
| `length` | Length | length | `20 m` |
| `spacing` | Distance over ground | length | `20 m` |
| `end height` | Height of far end | length | `2 m` |
| `slope` | Slopes down by | angle | `30 deg` |
| `heading` | Runs toward | angle | `0 deg` |
| `fed` | Feedpoint | `true`, or the place of the feedpoint | not fed |
| `diameter` | Wire size | length | `14 AWG` |
| `material` | Material | `copper`<br>`aluminum`<br>`steel`: galvanized steel<br>`stainless`: stainless steel<br>`perfect`: lossless | `copper` |
| `insulation` | Insulation | `none`: bare<br>`thin`: thin (0.4 mm)<br>`pvc`: house wire (0.8 mm) | `none` |
| `segments` | Segments | number | automatic |

Terminals:

- Fed along its length: `arm1`, `arm2`, `near`, `far`
- Otherwise: `near`, `far`

## radials

A set of equal wires spread around the base of a vertical.

Can be on: an element, `ground`, a mast, a wire.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `count` | How many | number | `16` |
| `length` | Length of each | length | `0.25 * wavelength` |
| `placement` | Placement | `buried`<br>`surface`: on the ground<br>`raised` | `buried` |
| `depth` | Depth | length | `5 cm` |
| `droop` | Droop by | angle | `0 deg` |
| `diameter` | Wire size | length | `14 AWG` |
| `material` | Material | `copper`<br>`aluminum`<br>`steel`: galvanized steel<br>`stainless`: stainless steel<br>`perfect`: lossless | `copper` |
| `insulation` | Insulation | `none`: bare<br>`thin`: thin (0.4 mm)<br>`pvc`: house wire (0.8 mm) | `none` |
| `segments` | Segments | number | automatic |

Terminals: `hub`

## counterpoise

A short wire that gives the return current somewhere to go.

Can be on: a wire, an element, a mast, an anchor point.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `length` | Length | length | `0.05 * wavelength` |
| `heading` | Runs toward | angle | `180 deg` |
| `droop` | Slopes down by | angle | `30 deg` |
| `diameter` | Wire size | length | `14 AWG` |
| `material` | Material | `copper`<br>`aluminum`<br>`steel`: galvanized steel<br>`stainless`: stainless steel<br>`perfect`: lossless | `copper` |
| `insulation` | Insulation | `none`: bare<br>`thin`: thin (0.4 mm)<br>`pvc`: house wire (0.8 mm) | `none` |
| `segments` | Segments | number | automatic |

Terminals: `near`

## coil, trap, capacitor, resistor

A coil, capacitor, resistor, or trap in series with the conductor it sits on.

Can be on: an element, a wire, a counterpoise.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `inductance` | Inductance | inductance | `10 uH` |
| `q` | Coil Q | number | `200` |
| `capacitance` | Capacitance | capacitance | `50 pF` |
| `resistance` | Resistance | resistance | `450 ohm` |

No terminals.

## gamma match, omega match, T match

A rod beside a conductor that isn't cut at its feedpoint. The coax goes to the rod, and its shield to the conductor.

Can be on: an element, a mast, a wire.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `length` | Rod length | length | `0.05 * wavelength` |
| `spacing` | Distance between centers | length | `0.006 * wavelength` |
| `diameter` | Rod diameter | length | `10 mm` |
| `series` | Series capacitor | capacitance | none |
| `shunt` | Second capacitor | capacitance | none |
| `side` | Rod runs | `above`: above it<br>`below`: below it<br>`front`: in front of it<br>`behind`: behind it | `above` |
| `heading` | Stands off toward | angle | `0 deg` |

Terminals:

- gamma match: `radio.rod`, `radio.element`
- omega match: `radio.rod`, `radio.element`
- T match: `radio.rod1`, `radio.rod2`

## hairpin, shunt coil, shunt capacitor, shorted stub, open stub

Something across a feedpoint: a hairpin, a coil, a capacitor, or a short piece of cable. It is solved as a circuit.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `length` | Length | length | `0.03 * wavelength` |
| `spacing` | Distance between centers | length | `50 mm` |
| `diameter` | Diameter | length | `6 mm` |
| `cable` | Type | a cable from the list below | `RG-213` |
| `inductance` | Inductance | inductance | `1 uH` |
| `q` | Coil Q | number | `200` |
| `capacitance` | Capacitance | capacitance | `100 pF` |

Terminals: `across.side1`, `across.side2`

## L network

A coil and a capacitor that match almost anything at one frequency. It is solved as a circuit.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `kind` | Kind | `lowpass`: coil in series, capacitor across<br>`highpass`: capacitor in series, coil across | `lowpass` |
| `across` | The part across is at | `antenna`: the antenna side (for a high impedance)<br>`line`: the line side (for a low impedance) | `antenna` |
| `inductance` | Inductance | inductance | `1 uH` |
| `q` | Coil Q | number | `200` |
| `capacitance` | Capacitance | capacitance | `100 pF` |

Terminals: `antenna.hot`, `antenna.return`, `radio.pin`, `radio.shield`

## tuner

It finds the best match by itself at every frequency, as far as its coil and capacitor go. In the shack, it makes the radio happy but doesn't change the SWR on the feedline.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `place` | Where | `shack`: in the shack<br>`remote`: remote, at the antenna | `shack` |
| `inductance` | Largest inductance | inductance | `20 uH` |
| `capacitance` | Largest capacitance | capacitance | `2000 pF` |
| `q` | Coil Q | number | `150` |

Terminals:

- In the shack: `antenna.pin`, `antenna.shield`, `radio.pin`, `radio.shield`
- Remote: `antenna.hot`, `antenna.return`, `radio.pin`, `radio.shield`

## transformer

A balun or unun. It is solved as a circuit, so changing it needs no new simulation.

Can be on: an element, a wire, a mast, a boom, an anchor point.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `ratio` | Ratio | `1:1`<br>`2:1`<br>`4:1`<br>`6:1`<br>`9:1`<br>`49:1`<br>`64:1` | `1:1` |
| `loss` | Loss into a matched load | dB | `0 dB` |

Terminals: `antenna.hot`, `antenna.return`, `radio.pin`, `radio.shield`

## feedline

The inside is a circuit with loss. The outside of a coax shield is a wire that can radiate.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `cable` | Type | a cable from the list below | `RG-213` |
| `length` | Length | length | `20 m` |
| `outside` | Outside of the shield | `ignore`<br>`include`: include as a wire | `ignore` |

Terminals:

- Coax: `antenna.pin`, `antenna.shield`, `radio.pin`, `radio.shield`
- Ladder line: `antenna.wire1`, `antenna.wire2`, `radio.wire1`, `radio.wire2`

## choke

Stops current on the outside of the coax. Slide it to see what changes.

Can be on: a feedline.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `impedance` | Choking impedance | resistance | `5 kohm` |

No terminals.

## radio

Where the power goes in. SWR is measured here. An amplifier needs no part of its own: set its power here.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `power` | Power | power | `100 W` |
| `impedance` | Reference impedance | resistance | `50 ohm` |

Terminals: `antenna.pin`, `antenna.shield`

## Cables

| Name | Kind | Impedance | Velocity factor |
|---|---|---|---|
| `RG-174` | coax | 50 Ω | 0.66 |
| `RG-316` | coax | 50 Ω | 0.695 |
| `RG-58` | coax | 50 Ω | 0.66 |
| `RG-8X` | coax | 50 Ω | 0.8 |
| `LMR-240` | coax | 50 Ω | 0.84 |
| `RG-213` | coax | 50 Ω | 0.66 |
| `LMR-400` | coax | 50 Ω | 0.85 |
| `LMR-600` | coax | 50 Ω | 0.87 |
| `RG-6` | coax | 75 Ω | 0.82 |
| `Window line` | two equal wires | 400 Ω | 0.9 |
| `TV ribbon line` | two equal wires | 300 Ω | 0.82 |
| `Open-wire line` | two equal wires | 600 Ω | 0.95 |
| `Lossless 50 ohm` | coax | 50 Ω | 1 |

## Grounds

| Name | Dielectric constant | Conductivity, S/m | |
|---|---|---|---|
| `salt water` | 81 | 5 | At the shore or on a boat |
| `fresh water` | 80 | 0.001 | Lakes and rivers |
| `very good` | 20 | 0.03 | Rich, damp farmland |
| `average` | 13 | 0.005 | Pasture, gardens, most suburbs |
| `poor` | 10 | 0.002 | Rocky, sandy, or hilly |
| `very poor` | 5 | 0.001 | Cities, dry sand, mountains |
| `perfect` |  |  | A textbook mirror. Real ground is worse |
| `free space` |  |  | No ground at all |

## Bands

With the widest edges that apply anywhere.

| Name | MHz | Where |
|---|---|---|
| `2200m` | 0.1357 to 0.1378 |  |
| `630m` | 0.472 to 0.479 |  |
| `160m` | 1.8 to 2 |  |
| `80m` | 3.5 to 4 |  |
| `60m` | 5.3305 to 5.4065 |  |
| `40m` | 7 to 7.3 |  |
| `30m` | 10.1 to 10.15 |  |
| `20m` | 14 to 14.35 |  |
| `17m` | 18.068 to 18.168 |  |
| `15m` | 21 to 21.45 |  |
| `12m` | 24.89 to 24.99 |  |
| `10m` | 28 to 29.7 |  |
| `8m` | 40 to 40.7 | some countries, such as Ireland |
| `6m` | 50 to 54 |  |
| `5m` | 58 to 60.1 | some countries |
| `4m` | 70 to 70.5 | parts of Region 1 |
| `2m` | 144 to 148 |  |
| `1.25m` | 220 to 225 | Region 2 |
| `70cm` | 420 to 450 |  |
| `33cm` | 902 to 928 | Region 2 |
| `23cm` | 1240 to 1300 |  |
| `13cm` | 2300 to 2450 |  |
| `9cm` | 3300 to 3500 | Regions 2 and 3, and parts of Region 1 |
| `5cm` | 5650 to 5925 |  |
| `3cm` | 10000 to 10500 |  |
| `1.2cm` | 24000 to 24250 |  |
| `6mm` | 47000 to 47200 |  |
| `4mm` | 76000 to 81500 |  |
| `2.5mm` | 122250 to 123000 |  |
| `2mm` | 134000 to 141000 |  |
| `1mm` | 241000 to 250000 |  |
