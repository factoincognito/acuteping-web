import {
  forgetAge,
  isValid,
  type ProviderRow,
  plainDecimal,
  rawCopy,
  resolve,
  SOURCE_FIELD,
  STALE_MS,
  sourceOf,
  take,
} from "./datapoints";
import { MAX_LENGTH, MAX_SPEED_KN, MIN_LENGTH, speedFromMs } from "./settings";
import type { Bindings, HeldMap, Reading, Resolved } from "./types";

// The live data points (docs/design/live-data-providers.md 2, 3.2, 3.3, 3.6, 3.10).

const SETTINGS: Bindings = { depth: "settings", sog: "settings" };
const BOTH: Bindings = { depth: "p", sog: "p" };
const CONNECTED: ReadonlySet<string> = new Set(["p"]);
const NONE: ReadonlySet<string> = new Set();
const reading = (value: number, receivedAt = 1000): Reading => ({ value, receivedAt });
/** Metres a second in a speed of `kn` knots (1 kn = 1852 / 3600 m/s). */
const knots = (kn: number): number => (kn * 1852) / 3600;

describe("isValid", () => {
  test("a depth is finite, above 0 and at most the length limit of a typed value", () => {
    expect(isValid("depth", 4.2)).toBe(true);
    expect(isValid("depth", MAX_LENGTH)).toBe(true);
    expect(isValid("depth", MAX_LENGTH + 0.001)).toBe(false);
    expect(isValid("depth", 0)).toBe(false);
    expect(isValid("depth", MIN_LENGTH)).toBe(true);
    expect(isValid("depth", MIN_LENGTH / 2)).toBe(false);
    expect(isValid("depth", 5e-324)).toBe(false);
    expect(isValid("depth", -1)).toBe(false);
    expect(isValid("depth", Number.NaN)).toBe(false);
    expect(isValid("depth", Number.POSITIVE_INFINITY)).toBe(false);
  });

  test("a speed is finite, 0 or more and within the speed limit of a typed value", () => {
    expect(isValid("sog", 0)).toBe(true);
    expect(isValid("sog", 2.6)).toBe(true);
    expect(isValid("sog", knots(MAX_SPEED_KN))).toBe(true);
    expect(isValid("sog", knots(MAX_SPEED_KN) + 0.01)).toBe(false);
    expect(isValid("sog", -0.1)).toBe(false);
    expect(isValid("sog", Number.NaN)).toBe(false);
    expect(isValid("sog", Number.POSITIVE_INFINITY)).toBe(false);
  });
});

describe("take", () => {
  test("keeps an accepted reading of the bound provider", () => {
    const held = take(BOTH, {}, "p", "depth", reading(4.2));
    expect(held.depth).toEqual({ providerId: "p", accepted: reading(4.2) });
  });

  test("ignores a reading of a provider that is not the bound one", () => {
    expect(take(BOTH, {}, "other", "depth", reading(4.2))).toEqual({});
    expect(take(SETTINGS, {}, "p", "depth", reading(4.2))).toEqual({});
  });

  test("drops a reading that cannot be accepted and leaves the held state as it was", () => {
    const held = take(BOTH, {}, "p", "depth", reading(4.2));
    expect(take(BOTH, held, "p", "depth", reading(0))).toBe(held);
    expect(take(BOTH, held, "p", "depth", reading(Number.NaN))).toBe(held);
    expect(take(BOTH, held, "p", "sog", reading(-1))).toBe(held);
    expect(take(BOTH, {}, "p", "depth", reading(-3))).toEqual({});
  });

  test("accepts a speed of 0, and a depth and a speed exactly at their limits", () => {
    expect(take(BOTH, {}, "p", "sog", reading(0)).sog?.accepted?.value).toBe(0);
    expect(take(BOTH, {}, "p", "depth", reading(MAX_LENGTH)).depth?.accepted?.value).toBe(
      MAX_LENGTH,
    );
    expect(take(BOTH, {}, "p", "depth", reading(MAX_LENGTH + 0.5))).toEqual({});
    const top = knots(MAX_SPEED_KN);
    expect(take(BOTH, {}, "p", "sog", reading(top)).sog?.accepted?.value).toBe(top);
    expect(take(BOTH, {}, "p", "sog", reading(top + 0.5))).toEqual({});
  });

  test("an accepted reading clears an unknown age", () => {
    const held = forgetAge(take(BOTH, {}, "p", "depth", reading(4.2, 10)));
    expect(held.depth?.ageUnknown).toBe(true);
    const again = take(BOTH, held, "p", "depth", reading(4.3, 20));
    expect(again.depth).toEqual({ providerId: "p", accepted: reading(4.3, 20) });
  });

  test("does not change the map it was given", () => {
    const held: HeldMap = {};
    take(BOTH, held, "p", "depth", reading(4.2));
    expect(held).toEqual({});
  });
});

describe("resolve", () => {
  const limit = STALE_MS.depth;
  const fresh = take(BOTH, {}, "p", "depth", reading(4.2, 1000));

  test("a source of settings is settings, with or without a held reading", () => {
    expect(resolve(SETTINGS, fresh, CONNECTED, 1100).depth).toEqual({ state: "settings" });
    expect(resolve(SETTINGS, {}, NONE, 0).sog).toEqual({ state: "settings" });
  });

  test("a connected provider with a fresh reading is live, with the age in milliseconds", () => {
    expect(resolve(BOTH, fresh, CONNECTED, 1250).depth).toEqual({
      state: "live",
      value: 4.2,
      ageMs: 250,
    });
  });

  test("is live up to and including the limit, and no data one millisecond over it", () => {
    expect(resolve(BOTH, fresh, CONNECTED, 1000 + limit).depth.state).toBe("live");
    expect(resolve(BOTH, fresh, CONNECTED, 1000 + limit + 1).depth).toEqual({
      state: "nodata",
      last: reading(4.2, 1000),
      ageMs: limit + 1,
    });
  });

  test("a connected provider with no accepted reading is no data with nothing else", () => {
    expect(resolve(BOTH, {}, CONNECTED, 5)).toEqual({
      depth: { state: "nodata" },
      sog: { state: "nodata" },
    });
  });

  test("a provider that is not connected is no data, with the last reading and its age", () => {
    expect(resolve(BOTH, fresh, NONE, 1300).depth).toEqual({
      state: "nodata",
      last: reading(4.2, 1000),
      ageMs: 300,
    });
    expect(resolve(BOTH, {}, NONE, 1300).depth).toEqual({ state: "nodata" });
  });

  test("a held reading of another provider is no reading", () => {
    const other = take({ depth: "q", sog: "q" }, {}, "q", "depth", reading(4.2, 1000));
    expect(resolve(BOTH, other, CONNECTED, 1100).depth).toEqual({ state: "nodata" });
  });

  test("a reading dropped after an accepted one leaves the data point live on the earlier one", () => {
    const held = take(BOTH, fresh, "p", "depth", reading(0, 1500));
    expect(resolve(BOTH, held, CONNECTED, 1600).depth).toEqual({
      state: "live",
      value: 4.2,
      ageMs: 600,
    });
    expect(resolve(BOTH, held, CONNECTED, 1000 + limit + 1).depth.state).toBe("nodata");
  });

  test("an age below 0 or not a number is not known: no data with the last reading and no age", () => {
    const back = resolve(BOTH, fresh, CONNECTED, 900).depth;
    expect(back).toEqual({ state: "nodata", last: reading(4.2, 1000) });
    const nan = take(BOTH, {}, "p", "depth", { value: 4.2, receivedAt: Number.NaN });
    expect(resolve(BOTH, nan, CONNECTED, 1000).depth).toEqual({
      state: "nodata",
      last: { value: 4.2, receivedAt: Number.NaN },
    });
    expect(resolve(BOTH, fresh, CONNECTED, Number.NaN).depth).toEqual({
      state: "nodata",
      last: reading(4.2, 1000),
    });
  });

  test("each data point is bound on its own", () => {
    const b: Bindings = { depth: "p", sog: "settings" };
    const held = take(b, {}, "p", "depth", reading(4.2, 1000));
    const resolved = resolve(b, held, CONNECTED, 1100);
    expect(resolved.depth.state).toBe("live");
    expect(resolved.sog).toEqual({ state: "settings" });
  });

  test("each data point can come from a different provider", () => {
    const b: Bindings = { depth: "p", sog: "q" };
    let held = take(b, {}, "p", "depth", reading(4.2, 1000));
    held = take(b, held, "q", "sog", reading(2.6, 1000));
    held = take(b, held, "q", "depth", reading(9, 1000));
    held = take(b, held, "p", "sog", reading(9, 1000));
    const both: ReadonlySet<string> = new Set(["p", "q"]);
    expect(resolve(b, held, both, 1100)).toEqual({
      depth: { state: "live", value: 4.2, ageMs: 100 },
      sog: { state: "live", value: 2.6, ageMs: 100 },
    });
    const onlyQ: ReadonlySet<string> = new Set(["q"]);
    expect(resolve(b, held, onlyQ, 1100).depth.state).toBe("nodata");
    expect(resolve(b, held, onlyQ, 1100).sog.state).toBe("live");
  });

  test("last is the last accepted reading, after a dropped one and past the limit", () => {
    let held = take(BOTH, {}, "p", "depth", reading(4.2, 1000));
    held = take(BOTH, held, "p", "depth", reading(4.4, 2000));
    held = take(BOTH, held, "p", "depth", reading(0, 3000));
    const late = 2000 + limit + 500;
    expect(resolve(BOTH, held, CONNECTED, late).depth).toEqual({
      state: "nodata",
      last: reading(4.4, 2000),
      ageMs: limit + 500,
    });
  });

  test("the last reading is the last accepted one, and no data never carries a value to read", () => {
    const states = [
      resolve(BOTH, {}, CONNECTED, 0).depth,
      resolve(BOTH, fresh, NONE, 5000).depth,
      resolve(BOTH, fresh, CONNECTED, 1000 + limit + 1).depth,
    ];
    for (const s of states) expect(s).not.toHaveProperty("value");
  });
});

describe("forgetAge", () => {
  test("marks the age of every held reading unknown and keeps the reading", () => {
    const held = take(
      BOTH,
      take(BOTH, {}, "p", "depth", reading(4.2, 10)),
      "p",
      "sog",
      reading(2, 10),
    );
    const forgotten = forgetAge(held);
    expect(forgotten.depth).toEqual({
      providerId: "p",
      accepted: reading(4.2, 10),
      ageUnknown: true,
    });
    expect(forgotten.sog?.ageUnknown).toBe(true);
    expect(held.depth?.ageUnknown).toBeUndefined();
  });

  test("a reading with an unknown age is no data with the last reading, until the next one", () => {
    const held = forgetAge(take(BOTH, {}, "p", "depth", reading(4.2, 10)));
    expect(resolve(BOTH, held, CONNECTED, 20).depth).toEqual({
      state: "nodata",
      last: reading(4.2, 10),
    });
    const next = take(BOTH, held, "p", "depth", reading(4.4, 30));
    expect(resolve(BOTH, next, CONNECTED, 40).depth).toEqual({
      state: "live",
      value: 4.4,
      ageMs: 10,
    });
  });

  test("holds nothing, gives nothing", () => {
    expect(forgetAge({})).toEqual({});
  });
});

describe("plainDecimal", () => {
  test("writes a number as plain decimal text with no exponent", () => {
    expect(plainDecimal(1e-7)).toBe("0.0000001");
    expect(plainDecimal(1.5e-9)).toBe("0.0000000015");
    expect(plainDecimal(1e21)).toBe("1000000000000000000000");
    expect(plainDecimal(1.25e22)).toBe("12500000000000000000000");
    expect(plainDecimal(4.2)).toBe("4.2");
    expect(plainDecimal(0)).toBe("0");
    expect(plainDecimal(12000)).toBe("12000");
  });

  test("the text is read back as the same number", () => {
    for (const x of [1e-7, 2.5e-12, 5.4321, 1e21, 123456.789, 0.1 + 0.2]) {
      expect(Number(plainDecimal(x))).toBe(x);
      expect(plainDecimal(x)).not.toMatch(/e/i);
    }
  });
});

describe("rawCopy", () => {
  const raw = { dep: "7.5", sog: "3", sogu: "kn", other: "x" };
  const live = (value: number): Resolved => ({ state: "live", value, ageMs: 10 });
  const typed: Resolved = { state: "settings" };
  const nodata: Resolved = { state: "nodata", last: reading(9.9), ageMs: 99999 };

  test("a typed data point keeps the typed text, the other fields stay as they are", () => {
    expect(rawCopy(raw, { depth: typed, sog: typed }, "kn")).toEqual(raw);
  });

  test("a live depth is written in metres, unrounded", () => {
    expect(rawCopy(raw, { depth: live(4.123456789), sog: typed }, "kn").dep).toBe("4.123456789");
  });

  test("a live speed is written in the unit of the select, unrounded", () => {
    const ms = 2.6;
    expect(rawCopy(raw, { depth: typed, sog: live(ms) }, "kn").sog).toBe(
      plainDecimal(speedFromMs(ms, "kn")),
    );
    expect(rawCopy(raw, { depth: typed, sog: live(ms) }, "kmh").sog).toBe(
      plainDecimal(speedFromMs(ms, "kmh")),
    );
    expect(rawCopy(raw, { depth: typed, sog: live(ms) }, "mph").sog).toBe(
      plainDecimal(speedFromMs(ms, "mph")),
    );
  });

  test("no data leaves the field empty although a typed value exists, and never the old value", () => {
    const copy = rawCopy(raw, { depth: nodata, sog: nodata }, "kn");
    expect(copy.dep).toBe("");
    expect(copy.sog).toBe("");
    expect(JSON.stringify(copy)).not.toContain("9.9");
  });

  test("a live value that is very small is written as plain decimal text", () => {
    expect(rawCopy(raw, { depth: live(1e-7), sog: typed }, "kn").dep).toBe("0.0000001");
  });

  test("the page's own fields are not changed", () => {
    const before = { ...raw };
    rawCopy(raw, { depth: live(4), sog: nodata }, "kn");
    expect(raw).toEqual(before);
  });
});

describe("the saved sources", () => {
  const rows: readonly ProviderRow[] = [
    { id: "sk", label: "Signal K", provides: ["depth", "sog"] },
  ];

  test("the fields are depth-src and sog-src", () => {
    expect(SOURCE_FIELD).toEqual({ depth: "depth-src", sog: "sog-src" });
  });

  test("a saved id that a provider has, and that provides the data point, is kept", () => {
    expect(sourceOf("sk", "depth", rows)).toBe("sk");
    expect(sourceOf("settings", "depth", rows)).toBe("settings");
  });

  test("an empty, unknown, non-string or wrong-kind source reads as settings", () => {
    expect(sourceOf("", "depth", rows)).toBe("settings");
    expect(sourceOf("nope", "depth", rows)).toBe("settings");
    expect(sourceOf(undefined, "sog", rows)).toBe("settings");
    expect(sourceOf(7, "sog", rows)).toBe("settings");
    expect(sourceOf("sk", "depth", [{ id: "sk", label: "x", provides: ["sog"] }])).toBe("settings");
    expect(sourceOf("__proto__", "depth", rows)).toBe("settings");
    expect(sourceOf("sk", "depth", [])).toBe("settings");
  });
});
