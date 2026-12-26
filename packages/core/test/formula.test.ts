import { describe, expect, it } from "vitest";
import { awg, evaluate, format, FormulaError, toInput } from "../src/index.ts";

const len = (s: string, ctx = {}) => evaluate(s, "length", ctx);

describe("field values", () => {
  it.each([
    ["10.2 m", 10.2], ["33' 6\"", 10.2108], ["33 ft 6 in", 10.2108], ["33' 6 1/2\"", 10.2235], ["1/2 in", 0.0127], ["1 1/4 in", 0.03175], ["5' 3/8\"", 1.533525],
    ["#14", awg(14)], ["14 AWG", awg(14)], ["25 mm", 0.025], ["10", 10], ["2 m + 10 cm", 2.1], ["2 * (3 m - 1 m)", 4], ["-5 cm", -0.05],
    ["10 M", 10], ["3.5e-3 m", 0.0035], ["max(1 m, 2 ft)", 1], ["(1 + 1) m", 2],
  ])("reads %s", (text, metres) => expect(len(text)).toBeCloseTo(metres, 9));

  it("knows #14 is 1.628 mm", () => expect(awg(14) * 1000).toBeCloseTo(1.628, 3));

  it("reads wavelengths", () => {
    expect(len("0.48 * wavelength", { wavelength: 20 })).toBeCloseTo(9.6);
    expect(len("0.48 wavelength", { wavelength: 20 })).toBeCloseTo(9.6);
    expect(len("1/4 wavelength", { wavelength: 20 })).toBeCloseTo(5);
  });

  it("refers to other parts", () => {
    const lookup = (b: string, p: string) => { expect([b, p]).toEqual(["Driven", "length"]); return { value: 10, dim: { m: 1 } }; };
    expect(len("0.95 * Driven.length", { lookup })).toBeCloseTo(9.5);
  });

  it("reads other kinds", () => {
    expect(evaluate("45", "angle")).toBeCloseTo(Math.PI / 4);
    expect(evaluate("45°", "angle")).toBeCloseTo(Math.PI / 4);
    expect(evaluate("5 kohm", "resistance")).toBe(5000);
    expect(evaluate("50 Ω", "resistance")).toBe(50);
    expect(evaluate("2 µH", "inductance")).toBeCloseTo(2e-6);
    expect(evaluate("100", "power")).toBe(100);
    expect(evaluate("50 pF", "capacitance")).toBeCloseTo(5e-11);
  });

  it.each(["", "abc", "10 bananas", "2 m + 3", "5 m * 5 m", "(2 m", "3 m 4", "1 m / 0"])("explains what is wrong with “%s”", (text) => {
    expect(() => len(text)).toThrow(FormulaError);
  });

  it("shows feet and inches without 12-inch remainders", () => {
    expect(format(0.3048 * 2, "length", "feet")).toBe("2'");
    expect(format(0.3048 * 2 - 0.0001, "length", "feet")).toBe("2'");
    expect(format(10.2108, "length", "feet")).toBe("33' 6\"");
  });

  it("writes values that read back the same", () => {
    for (const system of ["metric", "feet"] as const) for (const v of [0.0016, 0.05, 1.234, 10.1, 160]) expect(len(toInput(v, "length", system))).toBeCloseTo(v, system === "feet" ? 2 : 3);
  });

  it("takes a decimal comma, except between the values of a function", () => {
    expect(len("10,5 m")).toBeCloseTo(10.5, 9);
    expect(len("max(3,5) * 1 m")).toBe(5);
    expect(() => len("1,2,3 m")).toThrow();
  });
  it("keeps enough of an inch for short elements", () => {
    expect(len(toInput(0.3355, "length", "feet"))).toBeCloseTo(0.3355, 3);
    expect(toInput(0.003175, "length", "feet")).toBe('0.125"');
  });
});
