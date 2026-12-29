# Parts, settings, and terminals in antenna files

Written by `packages/parts/test/reference.test.ts` from the code. Don't edit it by hand. [FILE-FORMAT.md](FILE-FORMAT.md) explains how files work.

A setting that is left out has its usual value. One that has no effect in some situation, such as the depth of radials that aren't buried, is ignored there.

## mast

Sets the height of what it carries.

Can be on: `ground`.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `height` | Height | length | `10 m` |
| `metal` | Made of. Only conductive materials contribute to the calculation. | `false`: wood or fiberglass<br>`true`: metal | `false` |
| `diameter` | Diameter. A wire gauge such as 14 AWG, or a diameter such as 25 mm or 1/2 in. | length | `50 mm` |

No terminals.

## tree

Holds things at the end of a branch. It isn't part of the simulation.

Can be on: `ground`.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `height` | Height | length | `10 m` |

No terminals.

## building

Holds things at the edge of its roof. It isn't part of the simulation.

Can be on: `ground`.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `height` | Height. The edge of the roof. | length | `6 m` |

No terminals.

## anchor point

A stake, or another fixed point. It isn't part of the simulation.

Can be on: `ground`.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `height` | Height | length | `6 m` |

No terminals.

## boom

Sets the spacing of the elements on it.

Can be on: a mast, a tree, a building, an anchor point.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `length` | Length | length | `5.4 m` |
| `heading` | Points toward. Compass bearing: 0° is north, 90° is east. | angle | `0 deg` |
| `attach` | Held at. The point of the boom that sits on the mast. | place | `center` |
| `metal` | Made of. Only conductive materials contribute to the calculation. | `false`: wood or fiberglass<br>`true`: metal | `false` |
| `diameter` | Diameter. For a square boom, enter 1.18 times its side. | length | `50 mm` |
| `wall` | Wall. How thick the metal is. It matters for insulated elements that go through the boom. | length | 5% of the diameter |

No terminals.

## element

A rod or wire that radiates.

Can be on: a boom, a mast, `ground`, a tree, a building, an anchor point.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `length` | Length | length | `0.48 * wavelength` |
| `fed` | Role. A driven element is connected to the feedline. A parasitic one is a reflector or a director. | `true`, or the place of the feedpoint | not fed |
| `orientation` | Direction | `across`: horizontal<br>`upright`: vertical | `upright` on the ground, otherwise `across` |
| `droop` | Arms droop by. 0° is straight. 45° makes an inverted V. | angle | `0 deg` |
| `bend` | Ends. Bent ends make an element shorter from side to side, as in a Moxon. | `none`: straight<br>`down`: bent down<br>`up`: bent up<br>`forward`: bent forward<br>`back`: bent back | `none` |
| `bend length` | Bent length. Of each bent end. It is part of the length above, not extra. | length | `0.07 * wavelength` |
| `folded` | Conductors. Two make a folded dipole, with about four times the impedance. | `false`: one<br>`true`: two (folded) | `false` |
| `fold spacing` | Spacing. Between the centers of the two conductors, in air. The plastic of ribbon line makes a difference that isn't included. | length | `50 mm` |
| `fold diameter` | Second diameter. A thicker second conductor raises the impedance, a thinner one lowers it. | length | the same |
| `diameter` | Diameter. A wire gauge such as 14 AWG, or a diameter such as 25 mm or 1/2 in. | length | `25 mm` |
| `crosses` | Crosses it. A metal boom makes an element act shorter, most of all one that goes through and is connected. | `through`: through the middle<br>`top`: on top | `through` |
| `gap` | Gap to it. From the metal of the boom to the element. 0 if they touch. | length | `0 mm` |
| `material` | Material | `copper`<br>`aluminum`<br>`steel`: galvanized steel<br>`stainless`: stainless steel<br>`perfect`: lossless | `copper` |
| `insulation` | Insulation. Adds a few percent of electrical length. Thin is 0.4 mm of plastic, and house wire has 0.8 mm. The effect is an estimate. | `none`: bare<br>`thin`<br>`pvc`: house wire | `none` |
| `taper` | Tube sections. From the center outward: diameter x length, such as 25 mm x 1.8 m, 19 mm x 1.7 m, 12 mm. The last one runs to the tip. | text | one diameter |
| `segments` | Segments. Number of equal pieces for the calculation. Leave empty for automatic. | number | automatic |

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
| `set by` | Defined by. The values that you give. The others are computed from them, and a support at the far end moves to fit. | With `to`: `supports`: its supports<br>`length`: its length<br>`spacing`: ground distance<br>Without: `length+slope`: length and slope<br>`length+height`: length and height<br>`spacing+height`: distance and height | the first one |
| `length` | Length | length | `20 m` |
| `spacing` | Ground distance | length | `20 m` |
| `end height` | Height of far end | length | `2 m` |
| `slope` | Slopes down by | angle | `30 deg` |
| `heading` | Runs toward. Compass bearing: 0° is north, 90° is east. | angle | `0 deg` |
| `fed` | Feedpoint. At an end, the feedline is connected to that end. Along the wire, a feedpoint splits it in two. | `true`, or the place of the feedpoint | not fed |
| `diameter` | Wire size. A wire gauge such as 14 AWG, or a diameter such as 25 mm or 1/2 in. | length | `14 AWG` |
| `material` | Material | `copper`<br>`aluminum`<br>`steel`: galvanized steel<br>`stainless`: stainless steel<br>`perfect`: lossless | `copper` |
| `insulation` | Insulation. Adds a few percent of electrical length. Thin is 0.4 mm of plastic, and house wire has 0.8 mm. The effect is an estimate. | `none`: bare<br>`thin`<br>`pvc`: house wire | `none` |
| `segments` | Segments. Number of equal pieces for the calculation. Leave empty for automatic. | number | automatic |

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
| `diameter` | Wire size. A wire gauge such as 14 AWG, or a diameter such as 25 mm or 1/2 in. | length | `14 AWG` |
| `material` | Material | `copper`<br>`aluminum`<br>`steel`: galvanized steel<br>`stainless`: stainless steel<br>`perfect`: lossless | `copper` |
| `insulation` | Insulation. Adds a few percent of electrical length. Thin is 0.4 mm of plastic, and house wire has 0.8 mm. The effect is an estimate. | `none`: bare<br>`thin`<br>`pvc`: house wire | `none` |
| `segments` | Segments. Number of equal pieces for the calculation. Leave empty for automatic. | number | automatic |

Terminals: `hub`

## counterpoise

A short return wire for an end-fed antenna.

Can be on: a wire, an element, a mast, a tree, a building, an anchor point.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `length` | Length | length | `0.05 * wavelength` |
| `heading` | Runs toward. Compass bearing: 0° is north, 90° is east. | angle | `180 deg` |
| `droop` | Slopes down by | angle | `30 deg` |
| `diameter` | Wire size. A wire gauge such as 14 AWG, or a diameter such as 25 mm or 1/2 in. | length | `14 AWG` |
| `material` | Material | `copper`<br>`aluminum`<br>`steel`: galvanized steel<br>`stainless`: stainless steel<br>`perfect`: lossless | `copper` |
| `insulation` | Insulation. Adds a few percent of electrical length. Thin is 0.4 mm of plastic, and house wire has 0.8 mm. The effect is an estimate. | `none`: bare<br>`thin`<br>`pvc`: house wire | `none` |
| `segments` | Segments. Number of equal pieces for the calculation. Leave empty for automatic. | number | automatic |

Terminals: `near`

## dish

A parabolic reflector, with a feedhorn at its focus.

Can be on: a mast, a tree, a building, an anchor point.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `kind` | Kind. The feed of an offset dish is below the beam, where it has no shadow. Most satellite dishes are offset. | `prime`: prime focus<br>`offset` | `prime` |
| `diameter` | Diameter. Across. An offset dish is a little taller than that. | length | `60 cm` |
| `focal` | f/D. Focal length divided by diameter. For an offset dish, that of a round one that its feed sees under the same angle: 0.6 to 0.8 for most. | number | 0.4, or 0.65 for an offset dish |
| `heading` | Points toward. Compass bearing: 0° is north, 90° is east. | angle | `0 deg` |
| `tilt` | Points up by. 0° is the horizon, 90° is straight up. | angle | `0 deg` |
| `error` | Surface error. Average distance from the ideal shape (RMS). | length | `0.5 mm` |

No terminals.

## feedhorn

An open waveguide or a horn, in front of a dish or by itself.

Can be on: a dish, a mast, a tree, a building, an anchor point.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `kind` | Kind. Beamwidth is for horns with rings, steps, or a septum. | `round`<br>`rect`: rectangular<br>`known`: defined by its beamwidth | `round` |
| `diameter` | Diameter. Of the opening, inside. | length | `0.76 * wavelength` |
| `width` | H-plane width. Of the opening, inside, across the electric field. This is the wide side of the waveguide. | length | `0.76 * wavelength` |
| `height` | E-plane width. Of the opening, inside, along the electric field. This is the narrow side of the waveguide. | length | `0.34 * wavelength` |
| `flare` | Flare length. From where the waveguide begins to widen to the opening. 0 for an open pipe. | length | `0 mm` |
| `beam` | 10 dB beamwidth. The full angle between the directions where it is 10 dB down. | angle | `120 deg` |
| `polarization` | Polarization | `horizontal`<br>`vertical`<br>`circular` | `horizontal` |
| `heading` | Points toward. Compass bearing: 0° is north, 90° is east. | angle | `0 deg` |
| `tilt` | Points up by. 0° is the horizon, 90° is straight up. | angle | `0 deg` |
| `swr` | SWR. At its connector, as measured or from a data sheet. It isn't computed. | number | `1.2` |

Terminals: `feedpoint.pin`, `feedpoint.shield`

## coil, linear loading, trap, capacitor, resistor

A coil, linear loading, a trap, a capacitor, or a resistor in series with the conductor it sits on.

Can be on: an element, a wire, a counterpoise.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `set by` | Coil defined by | `inductance`<br>`size`: turns and size | `inductance` |
| `inductance` | Inductance | inductance | `10 uH` |
| `turns` | Turns. Can be a fraction, such as 18.5. | number | `10` |
| `coil diameter` | Coil diameter. From the center of the wire on one side to that on the other. | length | `50 mm` |
| `coil length` | Coil length. The number of turns times the distance between the centers of two neighboring turns. | length | `35 mm` |
| `coil wire` | Coil wire. A wire gauge such as 14 AWG, or a diameter such as 2 mm. | length | `14 AWG` |
| `q` | Coil Q | number | `200` |
| `capacitance` | Capacitance | capacitance | `50 pF` |
| `resistance` | Resistance | resistance | `450 ohm` |
| `length` | Folded length. From the gap in the conductor to the fold. The wire goes there and back. | length | `0.05 * wavelength` |
| `runs` | Folded toward | `in`: the feedpoint<br>`out`: the tip | `in` |
| `spacing` | Spacing. Between the centers of the conductor and of both wires, which are equally far apart. | length | `0.003 * wavelength` |
| `diameter` | Wire size. A wire gauge such as 14 AWG, or a diameter such as 25 mm or 1/2 in. | length | `12 AWG` |
| `side` | Runs | `above`: above it<br>`below`: below it<br>`front`: in front of it<br>`behind`: behind it | `above` |
| `heading` | Stands off toward. Compass bearing: 0° is north, 90° is east. | angle | `0 deg` |

No terminals.

## gamma match, omega match, T match

A rod beside a conductor that isn't cut at its feedpoint. The coax goes to the rod, and its shield to the conductor.

Can be on: an element, a mast, a wire.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `length` | Rod length. From the feedpoint to the strap. A longer rod gives a higher impedance. | length | `0.05 * wavelength` |
| `spacing` | Spacing. From the center of the rod to the center of what it runs along. | length | `0.006 * wavelength` |
| `diameter` | Rod diameter. A wire gauge such as 14 AWG, or a diameter such as 25 mm or 1/2 in. | length | `10 mm` |
| `series` | Series capacitor. It cancels the inductance of the rod. A T has one of this size on each side. | capacitance | none |
| `shunt` | Second capacitor. From the start of the rod to the conductor. It does what a longer rod would. | capacitance | none |
| `side` | Rod runs | `above`: above it<br>`below`: below it<br>`front`: in front of it<br>`behind`: behind it | `above` |
| `heading` | Stands off toward. Compass bearing: 0° is north, 90° is east. | angle | `0 deg` |

Terminals:

- gamma match: `radio.rod`, `radio.element`
- omega match: `radio.rod`, `radio.element`
- T match: `radio.rod1`, `radio.rod2`

## hairpin, shunt coil, shunt capacitor, shorted stub, open stub

A hairpin, coil, capacitor, or short piece of cable across a feedpoint. It is calculated as a circuit, so it doesn't radiate.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `length` | Length | length | `0.03 * wavelength` |
| `spacing` | Spacing. Between the centers of its two sides. | length | `50 mm` |
| `diameter` | Diameter. A wire gauge such as 14 AWG, or a diameter such as 25 mm or 1/2 in. | length | `6 mm` |
| `cable` | Type | a cable from the list below | `RG-213` |
| `set by` | Coil defined by | `inductance`<br>`size`: turns and size | `inductance` |
| `inductance` | Inductance | inductance | `1 uH` |
| `turns` | Turns. Can be a fraction, such as 18.5. | number | `10` |
| `coil diameter` | Coil diameter. From the center of the wire on one side to that on the other. | length | `50 mm` |
| `coil length` | Coil length. The number of turns times the distance between the centers of two neighboring turns. | length | `35 mm` |
| `coil wire` | Coil wire. A wire gauge such as 14 AWG, or a diameter such as 2 mm. | length | `14 AWG` |
| `q` | Coil Q | number | `200` |
| `capacitance` | Capacitance | capacitance | `100 pF` |

Terminals: `across.side1`, `across.side2`

## L network

A coil and a capacitor that match an antenna at one frequency.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `kind` | Kind. Low-pass has the coil in series and the capacitor across. High-pass has the capacitor in series and the coil across. | `lowpass`: low-pass<br>`highpass`: high-pass | `lowpass` |
| `across` | Part across is on. On the antenna side for a high impedance, and on the radio side for a low one. | `antenna`: antenna side<br>`line`: radio side | `antenna` |
| `set by` | Coil defined by | `inductance`<br>`size`: turns and size | `inductance` |
| `inductance` | Inductance | inductance | `1 uH` |
| `turns` | Turns. Can be a fraction, such as 18.5. | number | `10` |
| `coil diameter` | Coil diameter. From the center of the wire on one side to that on the other. | length | `50 mm` |
| `coil length` | Coil length. The number of turns times the distance between the centers of two neighboring turns. | length | `35 mm` |
| `coil wire` | Coil wire. A wire gauge such as 14 AWG, or a diameter such as 2 mm. | length | `14 AWG` |
| `q` | Coil Q | number | `200` |
| `capacitance` | Capacitance | capacitance | `100 pF` |

Terminals: `antenna.hot`, `antenna.return`, `radio.pin`, `radio.shield`

## tuner

Finds the lowest SWR at every frequency, within the range of its coil and capacitor.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `place` | Where. Where it is drawn. The connections decide what it does. | `shack`: in the shack<br>`remote`: at the antenna | `shack` |
| `inductance` | Largest inductance | inductance | `20 uH` |
| `capacitance` | Largest capacitance | capacitance | `2000 pF` |
| `q` | Coil Q | number | `150` |

Terminals:

- In the shack: `antenna.pin`, `antenna.shield`, `radio.pin`, `radio.shield`
- Remote: `antenna.hot`, `antenna.return`, `radio.pin`, `radio.shield`

## transformer

A balun or unun, which changes the impedance by its ratio.

Can be on: an element, a wire, a mast, a boom, a tree, a building, an anchor point.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `ratio` | Ratio | `1:1`<br>`2:1`<br>`4:1`<br>`6:1`<br>`9:1`<br>`49:1`<br>`64:1` | `1:1` |
| `kind` | Type. An unun connects the coax shield to the antenna's return. A balun keeps them apart. From 9:1 up, it is an unun unless set otherwise. | `balun`<br>`unun` | `balun` |
| `loss` | Loss. Into a matched load. | dB | `0 dB` |

Terminals: `antenna.hot`, `antenna.return`, `radio.pin`, `radio.shield`

## feedline

Coax or ladder line, with its loss.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `cable` | Type | a cable from the list below | `RG-213` |
| `length` | Length | length | `20 m` |
| `outside` | Outside of shield. The outside of a coax shield can carry current and radiate. Included, it is a wire straight down from the feedpoint. | `ignore`: ignored<br>`include`: included | `ignore` |

Terminals:

- Coax: `antenna.pin`, `antenna.shield`, `radio.pin`, `radio.shield`
- Ladder line: `antenna.wire1`, `antenna.wire2`, `radio.wire1`, `radio.wire2`

## choke

Stops current on the outside of coax.

Can be on: a feedline.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `set by` | Defined by | `impedance`<br>`core`: ferrite core<br>`air`: air core | `impedance` |
| `impedance` | Impedance. For current on the outside of the coax. | resistance | `5 kohm` |
| `core` | Core | `FT240`: FT240, 61 mm<br>`FT140`: FT140, 36 mm<br>`bead`: bead, 26 × 29 mm | `FT240` |
| `ferrite` | Ferrite | `31`: type 31<br>`43`: type 43<br>`52`: type 52<br>`61`: type 61 | `31` |
| `cores` | Number of cores. Side by side, with every turn through all of them. | number | `1` |
| `turns` | Turns. On a core, how many times the coax goes through the hole. | number | `12` |
| `coil diameter` | Coil diameter. From the center of the coax on one side to that on the other. | length | `120 mm` |
| `coil length` | Coil length. The number of turns times the distance between the centers of two neighboring turns. | length | `108 mm` |

No terminals.

## radio

The transmitter. SWR is measured here.

| Setting | What it is | Values | Usual value |
|---|---|---|---|
| `power` | Power. With an amplifier, this is what comes out of it. | power | `100 W` |
| `impedance` | Impedance. SWR is 1 at this impedance. | resistance | `50 ohm` |

Terminals: `antenna.pin`, `antenna.shield`

## Cables

| Name | Kind | Impedance | Velocity factor | Up to | Loss in 100 m at 14 MHz | at 144 MHz |
|---|---|---|---|---|---|---|
| `RG-174` | coax | 50 Ω | 0.66 | 62 GHz | 11.77 dB | 33.20 dB |
| `RG-316` | coax | 50 Ω | 0.7 | 65 GHz | 10.64 dB | 32.54 dB |
| `RG-58` | coax | 50 Ω | 0.66 | 33 GHz | 4.11 dB | 14.75 dB |
| `RG-8X` | coax | 50 Ω | 0.82 | 25 GHz | 3.61 dB | 12.30 dB |
| `LMR-240` | coax | 50 Ω | 0.84 | 31 GHz | 2.99 dB | 9.69 dB |
| `RG-213` | coax | 50 Ω | 0.66 | 13 GHz | 2.11 dB | 7.66 dB |
| `Ecoflex 10` | coax | 50 Ω | 0.85 | 6 GHz | 1.44 dB | 4.84 dB |
| `LMR-400` | coax | 50 Ω | 0.85 | 16.2 GHz | 1.51 dB | 4.94 dB |
| `LMR-600` | coax | 50 Ω | 0.87 | 10.3 GHz | 0.94 dB | 3.10 dB |
| `LDF4-50A` | coax | 50 Ω | 0.88 | 8.8 GHz | 0.80 dB | 2.61 dB |
| `LDF5-50A` | coax | 50 Ω | 0.89 | 5 GHz | 0.43 dB | 1.44 dB |
| `0.141 semi-rigid` | coax | 50 Ω | 0.7 | 36 GHz | 4.29 dB | 14.09 dB |
| `0.086 semi-rigid` | coax | 50 Ω | 0.7 | 60 GHz | 7.25 dB | 23.53 dB |
| `RG-6` | coax | 75 Ω | 0.83 | 28 GHz | 2.86 dB | 8.25 dB |
| `Window line` | two equal wires | 400 Ω | 0.9 |  | 0.32 dB | 1.02 dB |
| `TV ribbon line` | two equal wires | 300 Ω | 0.82 |  | 1.11 dB | 3.64 dB |
| `Open-wire line` | two equal wires | 600 Ω | 0.95 |  | 0.12 dB | 0.39 dB |
| `Lossless 50 ohm` | coax | 50 Ω | 1 |  | 0.00 dB | 0.00 dB |

## Grounds

| Name | Dielectric constant | Conductivity, S/m | |
|---|---|---|---|
| `salt water` | 81 | 5 | At the shore or on a boat |
| `fresh water` | 80 | 0.001 | Lakes and rivers |
| `very good` | 20 | 0.03 | Rich, damp farmland |
| `average` | 13 | 0.005 | Pasture, gardens, most suburbs |
| `poor` | 10 | 0.002 | Rocky, sandy, or hilly |
| `very poor` | 5 | 0.001 | Cities, dry sand, mountains |
| `perfect` |  |  | A perfect conductor |
| `free space` |  |  | No ground |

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
