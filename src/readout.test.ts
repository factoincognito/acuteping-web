import { createFormatter } from "./format";
import {
  type ConnectionView,
  connectionText,
  REFUSED_MESSAGE,
  type ReadoutView,
  readout,
  readoutPatches,
  speedText,
} from "./readout";
import { NO_DATA } from "./settings";
import type { ConnectionState, DataPointId, HeldMap, Resolved } from "./types";

// The readout of a provider-sourced field (docs/design/live-data-providers.md 1, drawing B to D,
// and 3.2, 3.3, 3.9, 3.10): the texts only; the shell puts them in the page.

const M = createFormatter("en", "metric");
const FT = createFormatter("en", "imperial");
const SV = createFormatter("sv-SE", "metric");
const LABEL = "Signal K";
/** Metres a second in `kn` knots (1 kn = 1852 / 3600 m/s). */
const knots = (kn: number): number => (kn * 1852) / 3600;

const live = (value: number, ageMs: number): Resolved => ({ state: "live", value, ageMs });
const nodata = (last?: number, ageMs?: number): Resolved => ({
  state: "nodata",
  ...(last === undefined ? {} : { last: { value: last, receivedAt: 0 } }),
  ...(ageMs === undefined ? {} : { ageMs }),
});
const input = (
  id: DataPointId,
  resolved: Resolved,
  over: { connected?: boolean; sogu?: string; fmt?: ReturnType<typeof createFormatter> } = {},
) => ({
  id,
  resolved,
  label: LABEL,
  connected: over.connected ?? true,
  sogu: over.sogu ?? "kn",
  fmt: over.fmt ?? M,
});
/** The readout of a provider-sourced state: it is never null for `live` and `nodata`. */
const view = (
  id: DataPointId,
  resolved: Resolved,
  over: { connected?: boolean; sogu?: string; fmt?: ReturnType<typeof createFormatter> } = {},
): ReadoutView => {
  const shown = readout(input(id, resolved, over));
  if (shown === null) throw new Error("a provider-sourced state has a readout");
  return shown;
};

describe("speedText", () => {
  test("below 1 in the unit three decimals, from 1 up a tenth with the trailing zero", () => {
    expect(speedText(0.02, "kn")).toBe("0.039 kn"); // 0.02 m/s is 0.0389 kn
    expect(speedText(3.6, "kn")).toBe("7.0 kn");
    expect(speedText(knots(1), "kn")).toBe("1.0 kn");
    expect(speedText(knots(0.9994), "kn")).toBe("0.999 kn");
  });

  test("a speed that three decimals would round up to 1.000 reads 1.0, a tenth as from 1 up (3.3)", () => {
    expect(speedText(knots(0.9995), "kn")).toBe("1.0 kn");
    expect(speedText(knots(0.9996), "kn")).toBe("1.0 kn");
    expect(speedText(knots(0.99999), "kn")).toBe("1.0 kn");
    expect(speedText(0.9996 / 3.6, "km/h")).toBe("1.0 km/h");
    expect(speedText(0.9996 / 2.2369362920544, "mph")).toBe("1.0 mph");
    expect(speedText(knots(0.9996), "kn", SV)).toBe("1,0 kn");
    // The speeds around it keep their rule.
    expect(speedText(knots(0.9994), "kn")).toBe("0.999 kn");
    expect(speedText(knots(1.04), "kn")).toBe("1.0 kn");
  });

  test("a non-zero speed that three decimals would show as 0.000 reads < 0.001, never 0", () => {
    expect(speedText(0.0001, "kn")).toBe("< 0.001 kn");
    expect(speedText(knots(0.0004), "kn")).toBe("< 0.001 kn");
    expect(speedText(knots(0.0005), "kn")).toBe("0.001 kn");
  });

  test("exactly 0 reads as 0 in the unit", () => {
    expect(speedText(0, "kn")).toBe("0 kn");
    expect(speedText(0, "km/h")).toBe("0 km/h");
  });

  test("the unit of sogu, and the locale of the formatter", () => {
    expect(speedText(1, "km/h")).toBe("3.6 km/h");
    expect(speedText(1, "mph")).toBe("2.2 mph");
    expect(speedText(0.02, "kn", SV)).toBe("0,039 kn");
    expect(speedText(0.0001, "kn", SV)).toBe("< 0,001 kn");
  });
});

describe("readout of a live reading (drawing B and D)", () => {
  test("the depth in the page's unit, then the provider and the whole seconds", () => {
    expect(view("depth", live(4.2, 1000))).toEqual({
      state: "live",
      value: "4.2 m",
      note: "Signal K · 1 s ago",
      old: null,
    });
  });

  test("the age is in whole seconds rounded down: 0 s at 0 ms and 999 ms, 1 s at 1000 ms", () => {
    expect(view("depth", live(4.2, 0)).note).toBe("Signal K · 0 s ago");
    expect(view("depth", live(4.2, 999)).note).toBe("Signal K · 0 s ago");
    expect(view("depth", live(4.2, 1000)).note).toBe("Signal K · 1 s ago");
    expect(view("depth", live(4.2, 4999)).note).toBe("Signal K · 4 s ago");
  });

  test("the imperial page shows feet, and a depth under 1 two decimals", () => {
    expect(view("depth", live(3, 0), { fmt: FT }).value).toBe("9.8 ft");
    expect(view("depth", live(0.5, 0)).value).toBe("0.50 m");
  });

  test("the speed in the unit sogu shows", () => {
    expect(view("sog", live(3.6, 2000), { sogu: "kn" })).toEqual({
      state: "live",
      value: "7.0 kn",
      note: "Signal K · 2 s ago",
      old: null,
    });
    expect(view("sog", live(1, 0), { sogu: "km/h" }).value).toBe("3.6 km/h");
  });

  test("a live speed of exactly 0 is shown as 0 in the unit (drawing D)", () => {
    expect(view("sog", live(0, 1000)).value).toBe("0 kn");
  });

  test("the locale of the formatter sets the decimal sign", () => {
    expect(view("depth", live(4.2, 0), { fmt: SV }).value).toBe("4,2 m");
  });
});

describe("readout of a field with no data (drawing C)", () => {
  test("never reached: only No data, and the provider's name, connected or not", () => {
    expect(view("depth", nodata())).toEqual({
      state: "nodata",
      value: NO_DATA,
      note: "Signal K",
      old: null,
    });
    expect(view("depth", nodata(), { connected: false }).note).toBe("Signal K · not connected");
    expect(view("sog", nodata(), { connected: false }).note).toBe("Signal K · not connected");
  });

  test("too old and connected: a second line with the old value and the seconds, the name alone", () => {
    expect(view("depth", nodata(4.2, 12_000))).toEqual({
      state: "nodata",
      value: NO_DATA,
      note: "Signal K",
      old: { value: "4.2 m", age: "12 s ago" },
    });
  });

  test("not connected with a reading held: the name with not connected and the old line", () => {
    expect(view("sog", nodata(knots(2.6), 40_000), { connected: false })).toEqual({
      state: "nodata",
      value: NO_DATA,
      note: "Signal K · not connected",
      old: { value: "2.6 kn", age: "40 s ago" },
    });
  });

  test("the age unknown (3.10): the old value with no seconds", () => {
    expect(view("depth", nodata(4.2))).toEqual({
      state: "nodata",
      value: NO_DATA,
      note: "Signal K",
      old: { value: "4.2 m", age: "" },
    });
  });

  test("the old age is whole seconds rounded down", () => {
    expect(view("depth", nodata(4.2, 5001)).old?.age).toBe("5 s ago");
    expect(view("depth", nodata(4.2, 5999)).old?.age).toBe("5 s ago");
  });

  test("the old value follows the same rounding rules as a live one", () => {
    expect(view("sog", nodata(0.02, 6000)).old?.value).toBe("0.039 kn");
    expect(view("sog", nodata(0.0001, 6000)).old?.value).toBe("< 0.001 kn");
    expect(view("sog", nodata(3.6, 6000)).old?.value).toBe("7.0 kn");
    expect(view("sog", nodata(0, 6000)).old?.value).toBe("0 kn");
    expect(view("depth", nodata(3, 6000), { fmt: FT }).old?.value).toBe("9.8 ft");
  });

  test("a No-data state never shows its old value as the value", () => {
    const v = view("depth", nodata(4.2, 99_000));
    expect(v.value).toBe(NO_DATA);
    expect(v.note).not.toContain("4.2");
  });
});

describe("readout of a typed field", () => {
  test("a typed field has no readout: the state settings gives nothing to show", () => {
    expect(readout(input("depth", { state: "settings" }))).toBeNull();
  });
});

describe("readoutPatches: what the shell writes in the page for one field", () => {
  const live4 = view("depth", live(4.2, 1500));
  const aged = view("depth", nodata(4.2, 12000), { connected: false });
  const unknownAge = view("depth", nodata(4.2));
  const never = view("depth", nodata(), { connected: false });

  test("a typed field: the box is off and nothing of it is shown", () => {
    const patches = readoutPatches("dep", null);
    expect(patches["dep-stepper"]?.attrs).toEqual({ "data-sourced": "0", "data-ro": "" });
    expect(patches["dep-ro-old"]?.hidden).toBe(true);
    expect(patches["dep-ro-value"]?.text).toBe("");
    expect(patches["dep-ro-note"]?.text).toBe("");
  });

  test("a live reading: the value, and the provider with its age on the right; no second line", () => {
    const patches = readoutPatches("dep", live4);
    expect(patches["dep-stepper"]?.attrs).toEqual({ "data-sourced": "1", "data-ro": "live" });
    expect(patches["dep-ro-value"]?.text).toBe("4.2 m");
    expect(patches["dep-ro-note"]?.text).toBe("Signal K · 1 s ago");
    expect(patches["dep-ro-old"]?.hidden).toBe(true);
  });

  test("no data once a reading has come: the second line says last, the value and the age", () => {
    const patches = readoutPatches("dep", aged);
    expect(patches["dep-stepper"]?.attrs).toEqual({ "data-sourced": "1", "data-ro": "nodata" });
    expect(patches["dep-ro-value"]?.text).toBe("No data");
    expect(patches["dep-ro-note"]?.text).toBe("Signal K · not connected");
    expect(patches["dep-ro-old"]?.hidden).toBe(false);
    expect(patches["dep-ro-old-value"]?.text).toBe("4.2 m");
    expect(patches["dep-ro-old-age"]?.text).toBe(", 12 s ago");
  });

  test("when the age is unknown the line has no seconds and no comma", () => {
    const patches = readoutPatches("dep", unknownAge);
    expect(patches["dep-ro-old"]?.hidden).toBe(false);
    expect(patches["dep-ro-old-value"]?.text).toBe("4.2 m");
    expect(patches["dep-ro-old-age"]?.text).toBe("");
  });

  test("no data before any reading: no second line", () => {
    const patches = readoutPatches("dep", never);
    expect(patches["dep-ro-value"]?.text).toBe("No data");
    expect(patches["dep-ro-old"]?.hidden).toBe(true);
    expect(patches["dep-ro-old-value"]?.text).toBe("");
    expect(patches["dep-ro-old-age"]?.text).toBe("");
  });

  test("every element is named by the prefix: the Quick Boat card has its own", () => {
    const names = Object.keys(readoutPatches("hero-dep", live4)).sort();
    expect(names).toEqual(
      [
        "hero-dep-ro-note",
        "hero-dep-ro-old",
        "hero-dep-ro-old-age",
        "hero-dep-ro-old-value",
        "hero-dep-ro-value",
        "hero-dep-stepper",
      ].sort(),
    );
  });
});

// The text of the "Live data" group (docs/design/live-data-providers.md 1, drawing E, and 3.5, 3.10, 3.12).
describe("connectionText", () => {
  const NONE: Readonly<Record<DataPointId, Resolved>> = {
    depth: { state: "nodata" },
    sog: { state: "nodata" },
  };
  const view = (state: ConnectionState, over: Partial<ConnectionView> = {}): ConnectionView => ({
    state,
    bound: ["depth", "sog"],
    resolved: NONE,
    held: {},
    now: 100_000,
    ...over,
  });
  const text = (state: ConnectionState, over: Partial<ConnectionView> = {}): string =>
    connectionText(view(state, over));

  test("no address, and an address with nothing bound, read Not connected", () => {
    expect(text("no-address")).toBe("Not connected");
  });

  test("an address the page cannot use shows the message it was given, and nothing else", () => {
    expect(text("rejected", { message: "Enter an address that starts with ws://." })).toBe(
      "Enter an address that starts with ws://.",
    );
    expect(text("rejected")).not.toBe("");
  });

  test("connecting reads Connecting… with the character U+2026", () => {
    expect(text("connecting")).toBe("Connecting\u2026");
  });

  test("a refusal names both causes, the unreachable server and the certificate that does not match", () => {
    expect(text("refused")).toBe(REFUSED_MESSAGE);
    expect(REFUSED_MESSAGE).toBe(
      "Could not connect. The server is unreachable, or its certificate does not match the address.",
    );
  });

  test("connected with no reading held says no data has been received", () => {
    expect(text("connected-no-data")).toBe("Connected, no data received");
  });

  test("connected, no reading accepted for the limit: the whole seconds since the latest accepted reading", () => {
    const held: HeldMap = {
      depth: { providerId: "signalk", accepted: { value: 4.2, receivedAt: 88_500 } },
      sog: { providerId: "signalk", accepted: { value: 2, receivedAt: 91_000 } },
    };
    // 100 000 - 91 000 = 9 s for the speed, the later of the two; 11.5 s for the depth.
    expect(text("connected-no-data", { held })).toBe("Connected, no reading for 9 s");
  });

  test("the silent seconds are rounded down, and a reading of an unknown age gives no seconds", () => {
    const held: HeldMap = {
      depth: { providerId: "signalk", accepted: { value: 4.2, receivedAt: 87_001 } },
    };
    expect(text("connected-no-data", { held, bound: ["depth"] })).toBe(
      "Connected, no reading for 12 s",
    );
    const unknown: HeldMap = {
      depth: {
        providerId: "signalk",
        accepted: { value: 4.2, receivedAt: 87_001 },
        ageUnknown: true,
      },
    };
    expect(text("connected-no-data", { held: unknown, bound: ["depth"] })).toBe(
      "Connected, no data received",
    );
  });

  test("only the data points bound to the provider count for the silent seconds", () => {
    const held: HeldMap = {
      depth: { providerId: "signalk", accepted: { value: 4.2, receivedAt: 99_000 } },
      sog: { providerId: "signalk", accepted: { value: 2, receivedAt: 70_000 } },
    };
    expect(text("connected-no-data", { held, bound: ["sog"] })).toBe(
      "Connected, no reading for 30 s",
    );
  });

  test("connected lists the age of each live data point bound to the provider, depth first", () => {
    const resolved = {
      depth: { state: "live", value: 4.2, ageMs: 1999 },
      sog: { state: "live", value: 2, ageMs: 0 },
    } as const;
    expect(text("connected", { resolved })).toBe("Connected, depth 1 s ago, speed 0 s ago");
    expect(text("connected", { resolved, bound: ["sog"] })).toBe("Connected, speed 0 s ago");
    expect(text("connected", { resolved, bound: ["depth"] })).toBe("Connected, depth 1 s ago");
  });

  test("a bound data point that is not live is left out of the list", () => {
    const resolved = {
      depth: { state: "live", value: 4.2, ageMs: 3000 },
      sog: { state: "nodata" },
    } as const;
    expect(text("connected", { resolved })).toBe("Connected, depth 3 s ago");
  });

  test("closed gives the seconds to the next attempt, rounded up, never below 0", () => {
    expect(text("closed", { nextInMs: 4200 })).toBe("Closed, next attempt in 5 s");
    expect(text("closed", { nextInMs: 1000 })).toBe("Closed, next attempt in 1 s");
    expect(text("closed", { nextInMs: 0 })).toBe("Closed, next attempt in 0 s");
    expect(text("closed", { nextInMs: -300 })).toBe("Closed, next attempt in 0 s");
    expect(text("closed")).toBe("Closed");
  });

  test("an age that is negative or not a number reads 0 s, never a negative or NaN", () => {
    const resolved = {
      depth: { state: "live", value: 4.2, ageMs: -50 },
      sog: { state: "live", value: 2, ageMs: Number.NaN },
    } as const;
    expect(text("connected", { resolved })).toBe("Connected, depth 0 s ago, speed 0 s ago");
    expect(text("closed", { nextInMs: Number.NaN })).toBe("Closed");
  });

  test("the address as entered is never part of a text, so it cannot be read as markup", () => {
    for (const s of [
      "no-address",
      "connecting",
      "connected",
      "connected-no-data",
      "refused",
      "closed",
    ] as const) {
      expect(text(s)).not.toMatch(/[<>&]/);
    }
  });
});
