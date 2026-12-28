import { describe, expect, it } from "vitest";
import { awg, evaluate, format, FormulaError, lengthScale, placeFrom, placeName, plainUnits, prettyUnits, toInput, withUnit } from "../src/index.ts";

const len = (s: string, ctx = {}) => evaluate(s, "length", ctx);

describe("field values", () => {
  it("names places as people do, and stores the short names", () => {
    for (const [stored, shown] of [["center", "Center"], ["near", "Near end"], ["end1", "End 1"], ["bend 2", "Bend 2"]]) { expect(placeName(stored)).toBe(shown); expect(placeFrom(shown)).toBe(stored); expect(placeFrom(` ${shown.toUpperCase()}`)).toBe(stored); }
    expect(placeFrom("NEAR")).toBe("near");
    for (const other of ["3 m", "33%", "0.5 * boom.length", "constructor"]) { expect(placeName(other)).toBeUndefined(); expect(placeFrom(other)).toBe(other); }
  });

  it("shows units as people write them, and stores them in plain letters", () => {
    for (const [stored, shown] of [["45 deg", "45°"], ["-2.5 deg", "-2.5°"], ["10 uH", "10 µH"], ["5 kohm", "5 kΩ"], ["450 ohm", "450 Ω"], ["10 deg + 5 deg", "10° + 5°"], ["2 * coil.inductance + 1 uH", "2 * coil.inductance + 1 µH"], ["10.2 m", "10.2 m"], ["#14", "#14"], ["33' 6\"", "33' 6\""]]) {
      expect(prettyUnits(stored)).toBe(shown); expect(plainUnits(shown)).toBe(stored);
    }
    for (const [typed, stored] of [["45 °", "45 deg"], ["10µH", "10uH"], ["10 μH", "10 uH"], ["5kΩ", "5 kohm"], ["50Ω", "50 ohm"], ["(10 + 5)°", "(10 + 5) deg"]]) expect(plainUnits(typed)).toBe(stored);
    expect(evaluate(plainUnits("5kΩ"), "resistance")).toBeCloseTo(5000); expect(evaluate(plainUnits("(10 + 35)°"), "angle")).toBeCloseTo(Math.PI / 4);
  });

  it.each([
    ["10.2 m", 10.2], ["33' 6\"", 10.2108], ["33 ft 6 in", 10.2108], ["33' 6 1/2\"", 10.2235], ["1/2 in", 0.0127], ["1 1/4 in", 0.03175], ["5' 3/8\"", 1.533525],
    ["#14", awg(14)], ["14 AWG", awg(14)], ["25 mm", 0.025], ["10", 10], ["2 m + 10 cm", 2.1], ["2 * (3 m - 1 m)", 4], ["-5 cm", -0.05],
    ["10 M", 10], ["3.5e-3 m", 0.0035], ["max(1 m, 2 ft)", 1], ["(1 + 1) m", 2],
  ])("reads %s", (text, metres) => expect(len(text)).toBeCloseTo(metres, 9));

  const ft = 0.3048, inch = 0.0254;
  it.each([
    // Quotes, fractions, and dashes as they come out of web pages and word processors.
    ["33’ 6”", 33.5 * ft], ["33′ 6″", 33.5 * ft], ["33' 6''", 33.5 * ft], ["33' 6½\"", 33 * ft + 6.5 * inch], ["½\"", 0.5 * inch], ["10½ m", 10.5], ["10⅜ in", 10.375 * inch], ["1⁄2 in", 0.5 * inch], ["3 m – 1 m", 2], ["6 ÷ 2 m", 3],
    // Feet and inches in other forms. A hyphen without spaces isn't a minus there.
    ["33'6", 33.5 * ft], ["33 ft 6", 33.5 * ft], ["33'-6\"", 33.5 * ft], ["33'-6 1/2\"", 33 * ft + 6.5 * inch], ["33' 6-1/2\"", 33 * ft + 6.5 * inch], ["1-1/2\"", 1.5 * inch], ["33' - 6\"", 32.5 * ft], ["33 ft. 6 in.", 33.5 * ft], ["1/2 in.", 0.5 * inch], ["10 in.", 10 * inch],
    // A unit after a quotient belongs to all of it.
    ["468/14.2 ft", (468 / 14.2) * ft], ["468 / 14.2 / 2 ft", 234 / 14.2 * ft], ["468/14/2 ft", 234 / 14 * ft], ["0.95 * 468/14.2 ft", 0.95 * 468 / 14.2 * ft], ["468/14.2' - 2 in", (468 / 14.2) * ft - 2 * inch], ["143 / 7.1 m", 143 / 7.1], ["468 ft / 14.2", 468 / 14.2 * ft], ["10 m * 6 ft / 3 ft", 20],
    // Commas before three digits.
    ["1,000 ft", 1000 * ft], ["1,000'", 1000 * ft], ["1,250 m", 1.25], ["1,000 mm", 0.001], ["1,234.5 m", 1234.5], ["1.234,5 m", 1234.5], ["1,234.5 ft", 1234.5 * ft], ["max(1,234.5) * 1 m", 234.5], ["2 * 1,234.5 m", 2469],
    ["14 ga", awg(14)], ["14 gauge", awg(14)], ["AWG 14", awg(14)], ["AWG #14", awg(14)], ["12 millimeters", 0.012], ["2 yards", 1.8288],
    ["33ft6in", 33.5 * ft], ["33 FT 6 IN", 33.5 * ft], ["33ft6", 33.5 * ft],
    // Wire by the British gauge, and by its cross-section.
    ["14 SWG", 0.08 * inch], ["SWG 16", 0.064 * inch], ["#14 SWG", 0.08 * inch], ["1.5 mm²", 0.001381977], ["2,5mm2", 0.001784124], ["4 sq mm", 0.002256758], ["2.5 mm^2", 0.001784124],
  ])("reads %s as well", (text, metres) => expect(len(text)).toBeCloseTo(metres, 9));
  it("reads λ, and takes nothing else for a unit or a gauge", () => {
    for (const t of ["λ/2", "0,5λ", "0.5 * λ", "1/2 λ", "λ * 1/2", "1/2 wave", "half wave", "Half-wavelength", "half a wavelength", "1/2-wave", "2 * quarter wave", "wave / 2"]) expect(len(t, { wavelength: 20 }), t).toBeCloseTo(10);
    expect(len("5/8 wave", { wavelength: 20 })).toBeCloseTo(12.5); expect(len("0.95 * 1/4 wave - 5 cm", { wavelength: 20 })).toBeCloseTo(4.7);
    const lookup = (b: string, p: string) => { expect(p).toBe("length"); return { value: b === "AWG14" ? 3 : 4, dim: { m: 1 } }; };
    expect(len("AWG14.length", { lookup })).toBe(3); expect(len("100 / 50 * m2.length", { lookup })).toBe(8);
    expect(evaluate("10 m / 4 m", "number")).toBe(2.5); expect(evaluate("45º", "angle")).toBeCloseTo(Math.PI / 4); expect(evaluate("90/2 degrees", "angle")).toBeCloseTo(Math.PI / 4); expect(evaluate("1,500 watts", "power")).toBe(1500);
    for (const t of ["1/(2 m)", "3 m 4", "33' 6' ", "1/2/3\" 4", "5 mm 2", "40 SWG", "14.5 SWG"]) expect(() => len(t), t).toThrow(FormulaError);
    expect(() => len("eight")).toThrow(/such as 10\.2 m, or a formula/); expect(() => evaluate("eight", "number")).toThrow("“eight” isn't defined. Enter a value, such as 16."); expect(() => evaluate("a lot", "power")).toThrow(/such as 100 W\.$/);
  });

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

  it("gives numbers and calculations the unit of the field that they are typed in", () => {
    const feet = (t: string) => withUnit(t, "length", "feet"), meters = (t: string) => withUnit(t, "length", "metric");
    expect(feet(" 33 ")).toBe("33 ft"); expect(feet("1e3")).toBe("1e3 ft"); expect(feet("10,5")).toBe("10,5 ft"); expect(meters("10,5")).toBe("10,5 m"); expect(meters("-2.5")).toBe("-2.5 m");
    for (const [text, value] of [["468 / 14.2", 32.958], ["10 + 5", 15], ["1/2", 0.5], ["2 * (3 + 4)", 14], ["sqrt(16)", 4], ["max(1,200)", 200]] as const) { expect(len(feet(text)) / 0.3048, text).toBeCloseTo(value, 2); expect(len(meters(text)), text).toBeCloseTo(value, 2); }
    for (const t of ["33' 6\"", "10.2 m", "#14", "wavelength / 4", "0.95 * Driven.length", "50%", "center", "abc", "", "2 m + 3"]) { expect(feet(t)).toBe(t); expect(meters(t)).toBe(t); }
    // A comma before three digits: thousands of watts, ohms, and feet, but a decimal one in meters and megahertz.
    expect(withUnit("1,500", "power", "metric")).toBe("1500 W"); expect(withUnit("1,500 W", "power", "metric")).toBe("1500 W"); expect(withUnit("0,500", "power", "metric")).toBe("0,500 W"); expect(withUnit("2,450", "resistance", "feet")).toBe("2450 ohm");
    expect(feet("1,000 ft")).toBe("1000 ft"); expect(feet("1,000,000")).toBe("1000000 ft"); expect(feet("1,5")).toBe("1,5 ft"); expect(meters("1,250")).toBe("1,250 m"); expect(len(meters("1,250"))).toBe(1.25); expect(meters("1,234.5")).toBe("1234.5 m"); expect(feet("1.234,5")).toBe("1234.5 ft"); expect(withUnit("14,200", "frequency", "feet")).toBe("14,200 MHz");
    expect(withUnit("5", "number", "feet")).toBe("5"); expect(withUnit("90 / 2", "angle", "feet")).toBe("(90 / 2) deg");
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
  it("keeps enough digits of the sizes and values on the highest bands", () => {
    for (const system of ["metric", "feet"] as const) for (const v of [6.21e-7, 1.383e-5, 3.952e-4, 0.00124]) { expect(len(toInput(v, "length", system)) / v, `${v}`).toBeCloseTo(1, 2); expect(format(v, "length", system)).toMatch(/[1-9]/); }
    expect(toInput(6.21e-7, "length")).toBe("0.000621 mm"); expect(format(6.21e-7, "length")).toBe("0.00062 mm"); expect(toInput(3.75e-10, "inductance")).toBe("0.000375 uH"); expect(format(3.75e-10, "inductance")).toBe("0.38 nH");
    expect(toInput(1.06e-13, "capacitance")).toBe("0.106 pF"); expect(format(4.7e-9, "inductance")).toBe("4.7 nH"); expect(format(4.7e-8, "inductance")).toBe("47 nH");
  });
});

describe("units as people shorten them", () => {
  it("are understood in fields where they can only mean one thing", () => {
    for (const [typed, kind, value] of [["100p", "capacitance", 1e-10], ["1 n", "capacitance", 1e-9], ["0.001 µF", "capacitance", 1e-9], ["10u", "inductance", 1e-5], ["2.2 μ", "inductance", 2.2e-6], ["1k", "resistance", 1000], ["50R", "resistance", 50], ["1.5k", "power", 1500], ["3 yds", "length", 2.7432]] as const) {
      expect(evaluate(typed, kind) / value, typed).toBeCloseTo(1, 9); expect(evaluate(withUnit(plainUnits(typed), kind, "metric"), kind) / value, typed).toBeCloseTo(1, 9);
    }
    expect(withUnit("100p", "capacitance", "metric")).toBe("100 pF"); for (const [typed, kind] of [["10 k", "length"], ["10 m", "inductance"], ["10 q", "resistance"]] as const) expect(() => evaluate(typed, kind)).toThrow();
  });
});

describe("one unit for a column of lengths", () => {
  const all = (values: number[], system: "metric" | "feet" = "metric") => { const s = lengthScale(values, system); return [s.unit, ...values.map(s.show)]; };
  it("follows the largest value", () => {
    expect(all([-5.3, 0, 5.3])).toEqual(["m", "\u22125.30", "0.00", "5.30"]);
    expect(all([-0.165, 0, 0.165, 0.002])).toEqual(["cm", "\u221216.5", "0.0", "16.5", "0.2"]);
    expect(all([-0.0072, 0.0072])).toEqual(["mm", "\u22127.20", "7.20"]);
    expect(all([-0.000475, 0, 0.0005])).toEqual(["mm", "\u22120.475", "0.000", "0.500"]);
    expect(all([0, 0])).toEqual(["m", "0.00", "0.00"]); expect(all([])).toEqual(["m"]);
  });
  it("has as many decimals as it takes to tell values apart", () => {
    expect(all([6, 6])).toEqual(["m", "6.00", "6.00"]);
    expect(all([6, 6.001])).toEqual(["m", "6.000", "6.001"]);
    expect(all([0.0008, 10])).toEqual(["m", "0.0008", "10.0000"]);
    expect(all([6, 6.00002])).toEqual(["m", "6.00000", "6.00002"]);
    expect(all([0, 10, 10.00002])).toEqual(["m", "0.0000", "10.0000", "10.0000"]); // they are the same for any purpose
    expect(all([-1e-17, 5])).toEqual(["m", "0.00", "5.00"]);
  });
  it("writes feet and inches, or only inches", () => {
    expect(all([0, 12, -0.02], "feet")).toEqual(["", "0' 0.0\"", "39' 4.4\"", "\u22120' 0.8\""]);
    expect(all([0.3047999, 0.6], "feet")).toEqual(["", "1' 0.0\"", "1' 11.6\""]); // never 12 inches
    expect(all([-0.000475, 0.0005], "feet")).toEqual(["", "\u22120.0187\"", "0.0197\""]);
  });
});
