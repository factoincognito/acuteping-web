/**
 * Every expected value below is what the earlier page's own lines return
 * (legacy/src/p2.js lines 8 to 10, 13, 19, 21 to 23, 274 and 468), run in Node
 * with the locale named in the test.
 */
import {
  axisNumber,
  createFormatter,
  deg,
  degList,
  dl,
  lengthAsIs,
  lineStyle,
  niceRange,
  niceRangeSS,
  RANGE_STEPS,
  RANGE_STEPS_SS,
  rad,
  spansApart,
  textWidth,
  thinStep,
} from "./format";

const NBSP = " ";
const MINUS = "−";
const DASH = "—";
const INFINITY = "∞";

describe("createFormatter, en-US", () => {
  const f = createFormatter("en-US");

  it.each([
    [0, "0.00"],
    [0.004, "0.00"],
    [0.005, "0.01"],
    [0.5, "0.50"],
    [0.994, "0.99"],
    [0.995, "1.00"],
    [0.999, "1.00"],
    [1, "1.0"],
    [1.04, "1.0"],
    [1.05, "1.1"],
    [1.25, "1.3"],
    [1.35, "1.4"],
    [9.95, "10.0"],
    [10, "10.0"],
    [12.34, "12.3"],
    [999.95, "1000.0"],
    [1234.5, "1234.5"],
    [1234567.89, "1234567.9"],
    [-0, "0.00"],
    [-0.004, "0.00"],
    [-0.0049, "0.00"],
    [-0.005, "-0.01"],
    [-0.5, "-0.50"],
    [-1.25, "-1.3"],
    [-12.34, "-12.3"],
  ])("fmt(%p) is %p: two decimals under 1, one from 1, no minus before a zero", (v, expected) => {
    expect(f.fmt(v)).toBe(expected);
  });

  it.each([NaN, Infinity, -Infinity])("fmt(%p) is a dash", (v) => {
    expect(f.fmt(v)).toBe(DASH);
  });

  it.each([
    [0, 0, "0"],
    [0.5, 0, "1"],
    [1.5, 0, "2"],
    [2.5, 0, "3"],
    [-0.5, 0, "-1"],
    [-0.4, 0, "0"],
    [-0, 0, "0"],
    [-0.04, 1, "0.0"],
    [-0.05, 1, "-0.1"],
    [-0.004, 2, "0.00"],
    [19.5, 0, "20"],
    [60.5, 0, "61"],
    [1234567.891, 0, "1234568"],
    [0, 1, "0.0"],
    [0.05, 1, "0.1"],
    [0.25, 1, "0.3"],
    [12.34, 1, "12.3"],
    [1234.56, 1, "1234.6"],
    [-3.25, 1, "-3.3"],
    [0, 2, "0.00"],
    [0.005, 2, "0.01"],
    [0.125, 2, "0.13"],
    [12.345, 2, "12.35"],
    [1234.5, 2, "1234.50"],
    [1.23456, 3, "1.235"],
    [NaN, 0, DASH],
    [NaN, 1, DASH],
    [Infinity, 0, INFINITY],
  ])("num(%p, %p) is %p: that many decimals, no minus before a zero", (n, digits, expected) => {
    expect(f.num(n, digits)).toBe(expected);
  });

  it.each([
    [0, "0.00 m"],
    [0.5, "0.50 m"],
    [12.34, "12.3 m"],
    [999.94, "999.9 m"],
    [999.949, "999.9 m"],
    [999.95, "1,000 m"],
    [999.99, "1,000 m"],
    [1000, "1,000 m"],
    [1000.4, "1,000 m"],
    [1234.5, "1,235 m"],
    [12345.6, "12,346 m"],
    [1e6, "1,000,000 m"],
    [-5, "-5.0 m"],
    [-2000, "-2000.0 m"],
    [-0.004, "0.00 m"],
    [-0, "0.00 m"],
    [NaN, `${DASH} m`],
    [Infinity, `${INFINITY} m`],
  ])("dist(%p) is %p: as fmt under 999.95 m, a grouped whole number from there", (v, expected) => {
    expect(f.dist(v)).toBe(expected);
  });

  it.each([
    [[], ""],
    [[{ a: 20 }], "20°"],
    [[{ a: 20 }, { a: 60 }], "20° / 60°"],
    [[{ a: 19.5 }, { a: 60.5 }, { a: 119.4 }], "20° / 61° / 119°"],
    [[{ a: 86, f: "455 kHz" }, { a: 55 }], "86° / 55°"],
    [[{ a: NaN }, { a: 36 }], `${DASH}° / 36°`],
    [[{ a: 85 }, { a: NaN }], `85° / ${DASH}°`],
    [[{ a: -0.4 }, { a: 20 }], "0° / 20°"],
    [[{ a: -0.4 }, { a: -5 }], "0° / -5°"],
  ])("degList(%j) is %p", (list, expected) => {
    expect(degList(f, list)).toBe(expected);
  });
});

describe("createFormatter, sv-SE (comma decimals)", () => {
  const f = createFormatter("sv-SE");

  it.each([
    [0, "0,00"],
    [0.005, "0,01"],
    [0.5, "0,50"],
    [0.995, "1,00"],
    [1, "1,0"],
    [1.25, "1,3"],
    [12.34, "12,3"],
    [999.95, "1000,0"],
    [1234567.89, "1234567,9"],
    [-0.004, "0,00"],
    [-0, "0,00"],
    [-0.5, `${MINUS}0,50`],
    [-12.34, `${MINUS}12,3`],
    [NaN, DASH],
  ])("fmt(%p) is %p", (v, expected) => {
    expect(f.fmt(v)).toBe(expected);
  });

  it.each([
    [2.5, 0, "3"],
    [-0.5, 0, `${MINUS}1`],
    [-0.4, 0, "0"],
    [1234567.891, 0, "1234568"],
    [12.34, 1, "12,3"],
    [-3.25, 1, `${MINUS}3,3`],
    [12.345, 2, "12,35"],
    [1234.5, 2, "1234,50"],
    [NaN, 1, DASH],
    [Infinity, 0, INFINITY],
  ])("num(%p, %p) is %p", (n, digits, expected) => {
    expect(f.num(n, digits)).toBe(expected);
  });

  it.each([
    [0.5, "0,50 m"],
    [12.34, "12,3 m"],
    [999.949, "999,9 m"],
    [999.95, `1${NBSP}000 m`],
    [999.99, `1${NBSP}000 m`],
    [1000, `1${NBSP}000 m`],
    [1234.5, `1${NBSP}235 m`],
    [12345.6, `12${NBSP}346 m`],
    [1e6, `1${NBSP}000${NBSP}000 m`],
    [-5, `${MINUS}5,0 m`],
    [-2000, `${MINUS}2000,0 m`],
    [NaN, `${DASH} m`],
    [Infinity, `${INFINITY} m`],
  ])("dist(%p) is %p: the locale's grouping from 1000 m", (v, expected) => {
    expect(f.dist(v)).toBe(expected);
  });

  it("degList has no decimals to localise", () => {
    expect(degList(f, [{ a: 19.5 }, { a: 60.5 }, { a: 119.4 }])).toBe("20° / 61° / 119°");
  });

  it("degList writes a dash for an angle without a number and no minus before a zero", () => {
    expect(degList(f, [{ a: NaN }, { a: -0.4 }, { a: -5 }])).toBe(`${DASH}° / 0° / ${MINUS}5°`);
  });
});

describe("createFormatter, feet: dist keeps one form around the limit of the shown unit", () => {
  const f = createFormatter("en-US", "imperial");

  it.each([
    [999.94, "999.9 ft"],
    [999.96, "1,000 ft"],
    [999.99, "1,000 ft"],
    [1000, "1,000 ft"],
    [NaN, `${DASH} ft`],
  ])("dist of %p ft is %p", (feet, expected) => {
    expect(f.dist(f.metres(feet))).toBe(expected);
  });
});

describe("lengthAsIs: a range or a distance written as it is (decision of 2026-12-02 and of 2026-12-04)", () => {
  const metric = createFormatter("en-US");
  const swedish = createFormatter("sv-SE");
  const imperial = createFormatter("en-US", "imperial");

  it.each([
    ["a whole length keeps no decimal", 12, "12 m"],
    ["12.5 m was written 13 m", 12.5, "12.5 m"],
    ["0.4 m was written 0 m", 0.4, "0.40 m"],
    ["1.25 m", 1.25, "1.3 m"],
    ["a length whole at the page's precision is whole", 29.96, "30 m"],
    ["30.06 m", 30.06, "30.1 m"],
    ["12,000 m", 12000, "12000 m"],
    ["0.004 m is not a whole 0", 0.004, "0.00 m"],
    ["zero is a whole 0", 0, "0 m"],
  ])("%s", (_what, metres, expected) => {
    expect(lengthAsIs(metric, metres)).toBe(expected);
  });

  it("writes the comma of sv-SE", () => {
    expect(lengthAsIs(swedish, 12.5)).toBe("12,5 m");
    expect(lengthAsIs(swedish, 0.4)).toBe("0,40 m");
    expect(lengthAsIs(swedish, 12)).toBe("12 m");
  });

  it("writes feet as they are: 30 m is 98.4 ft, 30.48 m is a whole 100 ft", () => {
    expect(lengthAsIs(imperial, 30)).toBe("98.4 ft");
    expect(lengthAsIs(imperial, 30.48)).toBe("100 ft");
    expect(lengthAsIs(imperial, 0.1)).toBe("0.33 ft");
  });

  it("writes a number that is none, or not finite, as the formatter writes it to no decimal", () => {
    expect(lengthAsIs(metric, Number.NaN)).toBe(metric.mNum(Number.NaN, 0));
    expect(lengthAsIs(metric, Number.POSITIVE_INFINITY)).toBe(
      metric.mNum(Number.POSITIVE_INFINITY, 0),
    );
  });
});

describe("createFormatter, the locale it is given", () => {
  it("two formatters of different locales do not share anything", () => {
    const en = createFormatter("en-US");
    const sv = createFormatter("sv-SE");
    expect([en.fmt(1.5), sv.fmt(1.5), en.fmt(1.5)]).toEqual(["1.5", "1,5", "1.5"]);
    expect([en.dist(1500), sv.dist(1500)]).toEqual(["1,500 m", `1${NBSP}500 m`]);
  });

  it("undefined gives the default locale's formatting, as the page asks for", () => {
    const f = createFormatter(undefined);
    const own = new Intl.NumberFormat(undefined, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
      useGrouping: false,
    });
    expect(f.fmt(1234.56)).toBe(own.format(1234.56));
    expect(f.dist(1234.56)).toBe(`${(1235).toLocaleString()} m`);
  });
});

describe("axisNumber: a number on the axis of a graph", () => {
  // Not the earlier page's lines, which write the axes with toFixed and Math.round
  // (the decision of 2026-12-02 gives the page's own formatter and the true values).
  const en = createFormatter("en-US");
  const sv = createFormatter("sv-SE");

  it.each([
    [0, 0.5, "0.0", "0,0"],
    [0.5, 0.5, "0.5", "0,5"],
    [1.5, 0.5, "1.5", "1,5"],
    [2, 0.1, "2.0", "2,0"],
    [0, 2.5, "0", "0"],
    [2.5, 2.5, "2.5", "2,5"],
    [5, 2.5, "5", "5"],
    [7.5, 2.5, "7.5", "7,5"],
    [12.5, 2.5, "12.5", "12,5"],
    [10, 5, "10", "10"],
    [3.5999999999999996, 1.2, "3.6", "3,6"],
    [6.000000000000001, 1.2, "6", "6"],
    [30, 20, "30", "30"],
  ])("%d on an axis of steps of %d is written %s (en-US) and %s (sv-SE)", (value, step, a, b) => {
    expect(axisNumber(en, value, step)).toBe(a);
    expect(axisNumber(sv, value, step)).toBe(b);
  });

  it("writes the digits of a locale that has its own", () => {
    const ar = createFormatter("ar-EG");
    expect(axisNumber(ar, 2.5, 2.5)).toBe("٢٫٥");
    expect(axisNumber(ar, 10, 5)).toBe("١٠");
    expect(axisNumber(ar, 0.5, 0.5)).toBe("٠٫٥");
  });

  it("writes a value that is no number as the page writes it", () => {
    expect(axisNumber(en, Number.NaN, 5)).toBe(DASH);
    expect(axisNumber(en, Number.NaN, 0.5)).toBe(DASH);
  });
});

describe("rad and deg", () => {
  it.each([
    [0, 0],
    [1, 0.017453292519943295],
    [30, 0.5235987755982988],
    [45, 0.7853981633974483],
    [90, 1.5707963267948966],
    [180, Math.PI],
    [360, 6.283185307179586],
    [-30, -0.5235987755982988],
    [20.5, 0.3577924966588375],
    // Multiplying by pi/180 instead would end these two one bit higher.
    [86, 1.5009831567151233],
    [3, 0.05235987755982988],
  ])("rad(%p) is %p, to the last bit", (a, expected) => {
    expect(rad(a)).toBe(expected);
  });

  it.each([
    [0, 0],
    [1, 57.29577951308232],
    [Math.PI, 180],
    [1.5707963267948966, 90],
    [0.35, 20.05352282957881],
    [-0.5, -28.64788975654116],
    // Multiplying by 180/pi instead would end these three one bit off.
    [0.1, 5.729577951308232],
    [0.2, 11.459155902616464],
    [1.1, 63.02535746439057],
  ])("deg(%p) is %p, to the last bit", (r, expected) => {
    expect(deg(r)).toBe(expected);
  });
});

describe("niceRangeSS: the side range the picture is drawn to", () => {
  it("has the steps of the earlier page", () => {
    expect(RANGE_STEPS_SS).toEqual([10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 120, 150]);
  });

  it.each([
    [0, 10],
    [1, 10],
    [10, 10],
    [10.1, 15],
    [15, 15],
    [26, 30],
    [45, 50],
    [100.5, 120],
    [120.5, 150],
    [150, 150],
    [150.1, 200],
    [200, 200],
    [201, 250],
    [1000, 1000],
    [-5, 10],
    [Infinity, Infinity],
  ])("niceRangeSS(%p) is %p: the first step that holds it, then whole fifties", (v, expected) => {
    expect(niceRangeSS(v)).toBe(expected);
  });

  it("gives NaN for NaN", () => {
    expect(niceRangeSS(NaN)).toBeNaN();
  });
});

describe("niceRange: the range the other pictures are drawn to", () => {
  it("has the steps of the earlier page", () => {
    expect(RANGE_STEPS).toEqual([5, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 150]);
  });

  it.each([
    [0, 5],
    [4, 5],
    [5, 5],
    [5.1, 10],
    [12, 15],
    [31, 40],
    [61, 80],
    [100, 100],
    [100.1, 150],
    [150, 150],
    [150.1, 200],
    [260, 300],
    [-5, 5],
    [Infinity, Infinity],
  ])("niceRange(%p) is %p: the first step that holds it, then whole fifties", (v, expected) => {
    expect(niceRange(v)).toBe(expected);
  });

  it("gives NaN for NaN", () => {
    expect(niceRange(NaN)).toBeNaN();
  });
});

describe("lineStyle: the border style for a dash pattern", () => {
  it.each([
    [undefined, "solid"],
    [null, "solid"],
    ["", "solid"],
    ["2 3", "dotted"],
    ["10 3 2 3", "double"],
    ["6 4", "dashed"],
    ["4 4", "dashed"],
  ])("lineStyle(%p) is %p", (dash, expected) => {
    expect(lineStyle(dash)).toBe(expected);
  });
});

describe("dl: the rows of a result list", () => {
  it("is empty for no rows", () => {
    expect(dl([])).toBe("");
  });

  it("writes one div with a term and a value for each row, markup in a value kept", () => {
    expect(dl([["A", "1"]])).toBe("<div><dt>A</dt><dd>1</dd></div>");
    expect(
      dl([
        ["Depth", "10.0 m"],
        ["Range", "<b>30.0</b> m"],
      ]),
    ).toBe(
      "<div><dt>Depth</dt><dd>10.0 m</dd></div><div><dt>Range</dt><dd><b>30.0</b> m</dd></div>",
    );
  });
});

describe("textWidth: the width of a text in the page's figures", () => {
  it.each([
    [0, 11, 0],
    [1, 10, 6.04],
    [5, 11, 33.22],
    [20, 11, 132.88],
  ])("%p characters at a font size of %p are %p wide", (chars, size, width) => {
    expect(textWidth(chars, size)).toBeCloseTo(width, 10);
  });
});

describe("spansApart: whether the labels of a row stay clear of each other", () => {
  it("is true for no label, one label, and labels with room between them", () => {
    expect(spansApart([])).toBe(true);
    expect(spansApart([[0, 10]])).toBe(true);
    expect(
      spansApart([
        [0, 10],
        [10.5, 20],
        [30, 40],
      ]),
    ).toBe(true);
  });

  it("is true for labels that touch, which is the least distance: the end value", () => {
    expect(
      spansApart([
        [0, 10],
        [10, 20],
      ]),
    ).toBe(true);
    expect(
      spansApart([
        [0, 14],
        [14, 28],
        [28, 42],
      ]),
    ).toBe(true);
  });

  it("is false once a label reaches into the next, by any amount a sum can tell", () => {
    expect(
      spansApart([
        [0, 10],
        [9.99, 20],
      ]),
    ).toBe(false);
    expect(
      spansApart([
        [0, 10],
        [10, 20],
        [19, 30],
      ]),
    ).toBe(false);
    expect(
      spansApart([
        [0, 20],
        [5, 8],
      ]),
    ).toBe(false);
  });

  it("takes labels that touch by a sum's rounding as touching", () => {
    expect(
      spansApart([
        [0, 0.1 + 0.2],
        [0.3, 1],
      ]),
    ).toBe(true);
  });

  it("reads a row that runs the other way, as the labels of a column that is counted upwards", () => {
    expect(
      spansApart([
        [80, 95],
        [65, 80],
        [50, 65],
      ]),
    ).toBe(true);
    expect(
      spansApart([
        [80, 95],
        [66, 81],
      ]),
    ).toBe(false);
  });

  it("reads only the label next to a label: the order of a row is the order it stands in", () => {
    expect(
      spansApart([
        [0, 10],
        [20, 30],
        [0, 5],
      ]),
    ).toBe(true);
  });
});

describe("thinStep: the step of a scale whose labels do not overlap", () => {
  /** Labels `size` wide, a mark every `step`, `per` along the scale to each unit of the step. */
  const apartAt =
    (size: number, per: number, count = 20) =>
    (step: number) =>
      spansApart(
        Array.from({ length: count }, (_, i): [number, number] => [
          i * step * per,
          i * step * per + size,
        ]),
      );

  it("keeps the step of a scale whose labels are apart", () => {
    expect(thinStep(5, () => true)).toBe(5);
    expect(thinStep(20, apartAt(14, 1))).toBe(20);
    expect(thinStep(0.5, apartAt(11, 28))).toBe(0.5);
  });

  it("keeps the step where the labels just touch, and thins it where they just overlap", () => {
    expect(thinStep(25, apartAt(14, 14 / 25))).toBe(25);
    expect(thinStep(25, apartAt(14, 13.99 / 25))).toBe(50);
  });

  it.each([
    [25, 14, 0.5, 50],
    [25, 14, 0.2, 100],
    [25, 14, 0.04, 500],
    [20, 15, 0.7, 100],
    [20, 11, 0.01, 2000],
    [20, 11, 0.0044, 2500],
    [5, 15, 2, 10],
    [5, 15, 0.5, 50],
    [10, 33, 1, 50],
    [100, 30, 0.2, 200],
    [2.5, 11, 0.5, 25],
    [0.5, 11, 5, 2.5],
    [0.5, 11, 3, 5],
  ])(
    "thins a step of %p, labels %p wide, %p along to each unit, to %p",
    (base, size, per, step) => {
      expect(thinStep(base, apartAt(size, per))).toBe(step);
    },
  );

  it("chooses a nice step that is a whole multiple of the scale's own, so that each mark that stays is one it had", () => {
    for (const base of [0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100]) {
      for (const per of [3, 0.3, 0.03, 0.003, 0.0003]) {
        const step = thinStep(base, apartAt(30, per));
        const times = step / base;
        expect(Math.abs(times - Math.round(times))).toBeLessThan(1e-9);
        expect(apartAt(30, per)(step)).toBe(true);
        expect(`${step}`).toMatch(/^((1|2|25|5)0*|2\.5)$/);
      }
    }
  });

  it("takes the least step that does", () => {
    const asked: number[] = [];
    thinStep(20, (step) => {
      asked.push(step);
      return step >= 500;
    });
    expect(asked).toEqual([20, 100, 200, 500]);
  });

  it("gives up with the last step it tried where no step makes the labels apart", () => {
    expect(thinStep(20, () => false)).toBe(5e9);
  });
});
