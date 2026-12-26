// Starter assemblies. Ordinary projects, ready to take apart.

import type { Project } from "@app/core";

export interface Starter { id: string; label: string; about: string; project: Project }

const base = { format: 1 as const, site: { soil: "average" } };

export const STARTERS: Starter[] = [
  {
    id: "dipole", label: "Dipole", about: "Half a wave of wire, fed in the middle. The antenna to compare others with.",
    project: {
      ...base, name: "20 m dipole", bands: ["20m"],
      blocks: [
        { id: "mast", type: "mast", height: "10 m", mount: { on: "ground" } },
        { id: "driven", type: "element", length: "10.25 m", fed: true, orientation: "across", diameter: "#14", material: "copper", mount: { on: "mast", at: "top" } },
        { id: "balun", type: "transformer", ratio: "1:1" },
        { id: "coax", type: "feedline", cable: "RG-8X", length: "20 m", outside: "ignore" },
        { id: "radio", type: "transmitter", power: "100 W" },
      ],
      wires: [["driven.a", "balun.a"], ["driven.b", "balun.b"], ["balun.line", "coax.near"], ["coax.far", "radio.out"]],
    },
  },
  {
    id: "inverted-v", label: "Inverted V", about: "One mast, arms sloping down. Easy to put up.",
    project: {
      ...base, name: "40 m inverted V", bands: ["40m"],
      blocks: [
        { id: "mast", type: "mast", height: "12 m", mount: { on: "ground" } },
        { id: "driven", type: "element", length: "20.6 m", fed: true, orientation: "across", droop: "40 deg", diameter: "#14", material: "copper", mount: { on: "mast", at: "top" } },
        { id: "balun", type: "transformer", ratio: "1:1" },
        { id: "coax", type: "feedline", cable: "RG-8X", length: "25 m", outside: "ignore" },
        { id: "radio", type: "transmitter", power: "100 W" },
      ],
      wires: [["driven.a", "balun.a"], ["driven.b", "balun.b"], ["balun.line", "coax.near"], ["coax.far", "radio.out"]],
    },
  },
  {
    id: "vertical", label: "Vertical with radials", about: "Low angles from a small footprint. Change the radial count and watch the loss.",
    project: {
      ...base, name: "40 m vertical", bands: ["40m"],
      blocks: [
        { id: "vertical", type: "element", length: "10.1 m", fed: true, feed: "base", orientation: "upright", diameter: "25 mm", material: "aluminum", mount: { on: "ground" } },
        { id: "radials", type: "radials", count: "16", length: "10 m", placement: "buried", depth: "5 cm", diameter: "#14", mount: { on: "vertical", at: "base" } },
        { id: "coax", type: "feedline", cable: "RG-213", length: "20 m", outside: "ignore" },
        { id: "radio", type: "transmitter", power: "100 W" },
      ],
      wires: [["coax.near.hot", "vertical.base"], ["coax.near.return", "radials.hub"], ["coax.far", "radio.out"]],
    },
  },
  {
    id: "efhw", label: "End-fed half-wave", about: "A wire fed at one end through a 49:1 transformer, with a short counterpoise.",
    project: {
      ...base, name: "40 m end-fed half-wave", bands: ["40m", "20m", "10m"],
      blocks: [
        { id: "near", type: "mast", name: "Near support", height: "8 m", mount: { on: "ground" } },
        { id: "far", type: "anchor", name: "Far support", height: "4 m", mount: { on: "ground", offset: ["20 m", "0 m", "0 m"] } },
        { id: "wire", type: "wire", from: { on: "near", at: "top" }, to: { on: "far", at: "top" }, setBy: "length", length: "19.8 m", diameter: "#14", material: "copper" },
        { id: "counterpoise", type: "counterpoise", length: "2 m", heading: "180 deg", droop: "30 deg", diameter: "#14", mount: { on: "wire", at: "start" } },
        { id: "unun", type: "transformer", ratio: "49:1", loss: "0.5 dB" },
        { id: "coax", type: "feedline", cable: "RG-58", length: "12 m", outside: "ignore" },
        { id: "radio", type: "transmitter", power: "100 W" },
      ],
      wires: [["wire.start", "unun.a"], ["counterpoise.start", "unun.b"], ["unun.line", "coax.near"], ["coax.far", "radio.out"]],
    },
  },
  {
    id: "yagi", label: "Three-element Yagi", about: "A beam with a reflector and a director. Slide the elements and watch the gain.",
    project: {
      ...base, name: "20 m Yagi", bands: ["20m"],
      blocks: [
        { id: "mast", type: "mast", height: "12 m", mount: { on: "ground" } },
        { id: "boom", type: "boom", length: "5.4 m", heading: "0 deg", mount: { on: "mast", at: "top" } },
        { id: "reflector", type: "element", length: "10.52 m", fed: false, orientation: "across", diameter: "25 mm", material: "aluminum", mount: { on: "boom", at: "0 m" } },
        { id: "driven", type: "element", length: "10.27 m", fed: true, orientation: "across", diameter: "25 mm", material: "aluminum", mount: { on: "boom", at: "3.3 m" } },
        { id: "director", type: "element", length: "9.37 m", fed: false, orientation: "across", diameter: "25 mm", material: "aluminum", mount: { on: "boom", at: "5.4 m" } },
        { id: "balun", type: "transformer", ratio: "1:1" },
        { id: "coax", type: "feedline", cable: "RG-213", length: "25 m", outside: "ignore" },
        { id: "radio", type: "transmitter", power: "100 W" },
      ],
      wires: [["driven.a", "balun.a"], ["driven.b", "balun.b"], ["balun.line", "coax.near"], ["coax.far", "radio.out"]],
    },
  },
  {
    id: "fan", label: "Fan dipole", about: "Two dipoles on one feedline, one for each band. Turn or trim either one.",
    project: {
      ...base, name: "40 m and 20 m fan dipole", bands: ["40m", "20m"],
      blocks: [
        { id: "mast", type: "mast", height: "12 m", mount: { on: "ground" } },
        { id: "long", type: "element", name: "40 m dipole", length: "20.4 m", fed: true, orientation: "across", droop: "20 deg", diameter: "#14", material: "copper", mount: { on: "mast", at: "top" } },
        { id: "short", type: "element", name: "20 m dipole", length: "10.6 m", fed: true, orientation: "across", droop: "20 deg", diameter: "#14", material: "copper", mount: { on: "mast", at: "top", turn: "25 deg" } },
        { id: "balun", type: "transformer", ratio: "1:1" },
        { id: "coax", type: "feedline", cable: "RG-213", length: "20 m", outside: "ignore" },
        { id: "radio", type: "transmitter", power: "100 W" },
      ],
      wires: [["long.a", "balun.a"], ["long.b", "balun.b"], ["short.a", "balun.a"], ["short.b", "balun.b"], ["balun.line", "coax.near"], ["coax.far", "radio.out"]],
    },
  },
  {
    id: "off-center", label: "Off-center-fed dipole", about: "Fed a third of the way along through a 4:1 balun, so one wire covers several bands.",
    project: {
      ...base, name: "Off-center-fed dipole", bands: ["40m", "80m", "20m", "10m"],
      blocks: [
        { id: "mast", type: "mast", height: "12 m", mount: { on: "ground" } },
        { id: "driven", type: "element", length: "41.6 m", fed: true, feed: "33%", orientation: "across", droop: "15 deg", diameter: "#14", material: "copper", mount: { on: "mast", at: "top" } },
        { id: "balun", type: "transformer", ratio: "4:1", loss: "0.2 dB" },
        { id: "coax", type: "feedline", cable: "RG-213", length: "15 m", outside: "ignore" },
        { id: "radio", type: "transmitter", power: "100 W" },
      ],
      wires: [["driven.a", "balun.a"], ["driven.b", "balun.b"], ["balun.line", "coax.near"], ["coax.far", "radio.out"]],
    },
  },
  {
    id: "doublet", label: "ZS6BKW doublet", about: "A wire fed through open-wire line of just the right length. Usable on five bands with little or no tuner.",
    project: {
      ...base, name: "ZS6BKW doublet", bands: ["40m", "20m", "17m", "12m", "10m"],
      blocks: [
        { id: "mast", type: "mast", height: "12 m", mount: { on: "ground" } },
        { id: "driven", type: "element", length: "28.4 m", fed: true, orientation: "across", droop: "10 deg", diameter: "#14", material: "copper", mount: { on: "mast", at: "top" } },
        { id: "ladder", type: "feedline", name: "Matching line", cable: "Window line", length: "12.2 m" },
        { id: "balun", type: "transformer", ratio: "1:1", loss: "0.1 dB" },
        { id: "coax", type: "feedline", cable: "RG-213", length: "10 m", outside: "ignore" },
        { id: "radio", type: "transmitter", power: "100 W" },
      ],
      wires: [["ladder.near.hot", "driven.a"], ["ladder.near.return", "driven.b"], ["ladder.far.hot", "balun.a"], ["ladder.far.return", "balun.b"], ["balun.line", "coax.near"], ["coax.far", "radio.out"]],
    },
  },
  {
    id: "delta", label: "Delta loop", about: "A full wave of wire in a triangle, fed at the top. Move the corners and watch it change.",
    project: {
      ...base, name: "40 m delta loop", bands: ["40m"],
      blocks: [
        { id: "apex", type: "mast", name: "Top support", height: "15 m", mount: { on: "ground" } },
        { id: "south", type: "anchor", name: "South corner", height: "3 m", mount: { on: "ground", offset: ["-7.6 m", "0 m", "0 m"] } },
        { id: "north", type: "anchor", name: "North corner", height: "3 m", mount: { on: "ground", offset: ["7.6 m", "0 m", "0 m"] } },
        { id: "side1", type: "wire", name: "First side", from: { on: "apex", at: "top" }, to: { on: "south", at: "top" }, setBy: "supports", diameter: "#14", material: "copper" },
        { id: "bottom", type: "wire", name: "Bottom side", from: { on: "south", at: "top" }, to: { on: "north", at: "top" }, setBy: "supports", diameter: "#14", material: "copper" },
        { id: "side2", type: "wire", name: "Second side", from: { on: "north", at: "top" }, to: { on: "apex", at: "top" }, setBy: "supports", diameter: "#14", material: "copper" },
        { id: "balun", type: "transformer", ratio: "2:1", loss: "0.1 dB" },
        { id: "coax", type: "feedline", cable: "RG-213", length: "20 m", outside: "ignore" },
        { id: "radio", type: "transmitter", power: "100 W" },
      ],
      wires: [["side1.start", "balun.a"], ["side2.end", "balun.b"], ["side1.end", "bottom.start"], ["bottom.end", "side2.start"], ["balun.line", "coax.near"], ["coax.far", "radio.out"]],
    },
  },
  {
    id: "ground-plane", label: "Ground plane", about: "A vertical on a pole with four sloping radials. No buried wire.",
    project: {
      ...base, name: "20 m ground plane", bands: ["20m"],
      blocks: [
        { id: "vertical", type: "element", length: "5.05 m", fed: true, feed: "base", orientation: "upright", diameter: "20 mm", material: "aluminum", mount: { on: "ground", offset: ["0 m", "0 m", "3 m"] } },
        { id: "radials", type: "radials", count: "4", length: "5.05 m", placement: "raised", droop: "35 deg", diameter: "#14", mount: { on: "vertical", at: "base" } },
        { id: "coax", type: "feedline", cable: "RG-213", length: "15 m", outside: "ignore" },
        { id: "radio", type: "transmitter", power: "100 W" },
      ],
      wires: [["coax.near.hot", "vertical.base"], ["coax.near.return", "radials.hub"], ["coax.far", "radio.out"]],
    },
  },
  {
    id: "inverted-l", label: "Inverted L", about: "A vertical wire that turns a corner, for a low band in a small yard.",
    project: {
      ...base, name: "80 m inverted L", bands: ["80m"],
      blocks: [
        { id: "vertical", type: "element", length: "12 m", fed: true, feed: "base", orientation: "upright", diameter: "#14", material: "copper", mount: { on: "ground" } },
        { id: "radials", type: "radials", count: "16", length: "15 m", placement: "buried", depth: "5 cm", diameter: "#14", mount: { on: "vertical", at: "base" } },
        { id: "far", type: "anchor", name: "Far support", height: "12 m", mount: { on: "ground", offset: ["8 m", "0 m", "0 m"] } },
        { id: "top", type: "wire", name: "Top wire", from: { on: "vertical", at: "end" }, to: { on: "far", at: "top" }, setBy: "supports", diameter: "#14", material: "copper" },
        { id: "coax", type: "feedline", cable: "RG-213", length: "20 m", outside: "ignore" },
        { id: "radio", type: "transmitter", power: "100 W" },
      ],
      wires: [["coax.near.hot", "vertical.base"], ["coax.near.return", "radials.hub"], ["top.start", "vertical.end"], ["coax.far", "radio.out"]],
    },
  },
  {
    id: "yagi-2m", label: "Three-element Yagi for 2 m", about: "Small enough to build on a kitchen table. Dimensions in millimeters matter here.",
    project: {
      ...base, name: "2 m Yagi", bands: ["2m"],
      blocks: [
        { id: "mast", type: "mast", height: "6 m", mount: { on: "ground" } },
        { id: "boom", type: "boom", length: "1 m", heading: "0 deg", mount: { on: "mast", at: "top" } },
        { id: "reflector", type: "element", length: "1.03 m", fed: false, orientation: "across", diameter: "6 mm", material: "aluminum", mount: { on: "boom", at: "0 m" } },
        { id: "driven", type: "element", length: "0.95 m", fed: true, orientation: "across", diameter: "6 mm", material: "aluminum", mount: { on: "boom", at: "0.45 m" } },
        { id: "director", type: "element", length: "0.89 m", fed: false, orientation: "across", diameter: "6 mm", material: "aluminum", mount: { on: "boom", at: "1 m" } },
        { id: "coax", type: "feedline", cable: "LMR-400", length: "10 m", outside: "ignore" },
        { id: "radio", type: "transmitter", power: "50 W" },
      ],
      wires: [["coax.near.hot", "driven.a"], ["coax.near.return", "driven.b"], ["coax.far", "radio.out"]],
    },
  },
];
