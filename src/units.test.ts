import {
  DEFAULT_SYSTEM,
  isSpeedUnit,
  lengthUnit,
  METRES_PER_FOOT,
  MS_PER_MPH,
  roundShown,
  speedChoices,
  speedUnitFor,
  stepShown,
  systemOf,
  toMetres,
  toShown,
} from "./units";

describe("systemOf", () => {
  it("is metric for everything but the word imperial, and never reads a locale", () => {
    expect(DEFAULT_SYSTEM).toBe("metric");
    expect(systemOf(undefined)).toBe("metric");
    expect(systemOf(null)).toBe("metric");
    expect(systemOf("")).toBe("metric");
    expect(systemOf("metric")).toBe("metric");
    expect(systemOf("Imperial")).toBe("metric");
    expect(systemOf("imperial")).toBe("imperial");
  });
});

describe("the constants", () => {
  it("are the international foot and mile", () => {
    expect(METRES_PER_FOOT).toBe(0.3048);
    expect(MS_PER_MPH).toBe(0.44704);
    // 1 mph is exactly 1760 yd * 3 ft * 0.3048 m in 3600 s.
    expect(MS_PER_MPH).toBeCloseTo((5280 * 0.3048) / 3600, 12);
  });
});

describe("lengths", () => {
  it("name the unit of each system", () => {
    expect(lengthUnit("metric")).toBe("m");
    expect(lengthUnit("imperial")).toBe("ft");
  });

  it("leave a metric value bit for bit as it is", () => {
    for (const v of [0, 0.1, 0.5, 1 / 3, 9.95, 10, 1234.5678]) {
      expect(toShown("metric", v)).toBe(v);
      expect(toMetres("metric", v)).toBe(v);
    }
  });

  it.each([
    [0, 0],
    [1, 3.280839895013123],
    [10, 32.808398950131235],
    [2.7432, 9],
  ])("turn %p m into %p ft", (m, ft) => {
    expect(toShown("imperial", m)).toBeCloseTo(ft, 9);
  });

  it("turn 9 ft, the rod of the dock test, into exactly 2.7432 m", () => {
    expect(toMetres("imperial", 9)).toBeCloseTo(2.7432, 12);
  });

  it("go and come back to within rounding error for every metre value of the page", () => {
    for (let i = 0; i <= 3000; i++) {
      const m = i / 10;
      expect(toMetres("imperial", toShown("imperial", m))).toBeCloseTo(m, 9);
    }
  });
});

describe("roundShown", () => {
  it("rounds feet to a tenth and metres to a hundredth", () => {
    expect(roundShown("imperial", 32.808398)).toBe(32.8);
    expect(roundShown("imperial", 32.85)).toBe(32.9);
    expect(roundShown("metric", 9.99744)).toBe(10);
    expect(roundShown("metric", 10.0279)).toBe(10.03);
  });

  it("brings a metre value that was shown in feet back to the metres it was, to a hundredth, for a whole step of the page", () => {
    // 32.8 ft is 9.99744 m, which is 10 m to a hundredth: the round trip a reload makes.
    for (let i = 0; i <= 2000; i++) {
      const m = i / 10;
      const ft = roundShown("imperial", toShown("imperial", m));
      const back = roundShown("metric", toMetres("imperial", ft));
      // Half of a tenth of a foot is 0.01524 m, and the metre value is rounded to 0.005 m on top.
      expect(Math.abs(back - m)).toBeLessThanOrEqual(0.0203);
    }
  });
});

describe("stepShown", () => {
  it("is the metric step for metric and a whole or half foot step for imperial", () => {
    for (const s of [0.1, 0.5, 1, 5]) expect(stepShown("metric", s)).toBe(s);
    expect(stepShown("imperial", 0.1)).toBe(0.5);
    expect(stepShown("imperial", 0.5)).toBe(1);
    expect(stepShown("imperial", 1)).toBe(2);
    expect(stepShown("imperial", 5)).toBe(10);
  });

  it("rounds any other step to a whole number of feet, never to nothing", () => {
    expect(stepShown("imperial", 2)).toBe(7);
    expect(stepShown("imperial", 0.01)).toBe(1);
  });
});

describe("speedChoices", () => {
  it("offer km/h and knots in metric, mph and knots in imperial", () => {
    expect(speedChoices("metric")).toEqual(["kmh", "kn"]);
    expect(speedChoices("imperial")).toEqual(["mph", "kn"]);
  });
});

describe("isSpeedUnit", () => {
  it("knows km/h, knots and miles per hour by the values of the select, and nothing else", () => {
    for (const unit of ["kmh", "kn", "mph"]) expect(isSpeedUnit(unit)).toBe(true);
    for (const other of ["", "km/h", "furlongs", "KN", "ms"])
      expect(isSpeedUnit(other)).toBe(false);
  });
});

describe("speedUnitFor", () => {
  it("selects mph on the imperial page, whatever unit the speed was in", () => {
    for (const was of ["kmh", "kn", "mph", "", "furlongs"]) {
      expect(speedUnitFor("imperial", was)).toBe("mph");
    }
  });

  it("selects knots on the metric page for mph, keeps km/h and knots, and takes knots for anything else", () => {
    expect(speedUnitFor("metric", "mph")).toBe("kn");
    expect(speedUnitFor("metric", "kmh")).toBe("kmh");
    expect(speedUnitFor("metric", "kn")).toBe("kn");
    expect(speedUnitFor("metric", "")).toBe("kn");
    expect(speedUnitFor("metric", "furlongs")).toBe("kn");
  });
});
