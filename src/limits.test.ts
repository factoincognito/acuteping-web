/**
 * The limits of the page (docs/SPEC.md 2.2 and 3.1; decision of 2026-12-02): a
 * depth and a range up to 12,000 m, in the fields of Settings and in the
 * section fields that reach a depth or a range, and a speed up to 200 kn.
 * Above a limit the field has its message and the pictures that loop on it
 * draw nothing; at the limit every picture is drawn with finite numbers and a
 * known number of marks. Below a depth or range of 1 micrometre (decision of
 * 2026-12-06) the field has its message and nothing is drawn or thrown; the last
 * part is Light and shadow at the depths that were once too small for its scale.
 */

import {
  activeTargetView,
  beamView,
  paintBeam,
  paintDown,
  paintFlat,
  paintForward,
  paintWide,
} from "./activetarget";
import {
  buildScene,
  compareView,
  footprintView,
  behindView as sideBehindView,
  sideView,
} from "./beams";
import { behindView } from "./behind";
import { coverageView, paintScreen2d, paintScreenDs } from "./coverage";
import { createFormatter } from "./format";
import { lightShadowView } from "./lightshadow";
import {
  checkSettings,
  equipment,
  lengthLimit,
  lengthMinimum,
  MIN_LENGTH,
  num,
  parseSettings,
  speedLimit,
} from "./settings";
import { paintSideScan, sideScanView } from "./sidescan";
import { UI_DEFAULTS } from "./state";
import { combined, livePreset, namesOf, THICKNESS } from "./transducers";
import type {
  Ctx2D,
  Equipment,
  RawFields,
  SavedValue,
  SectionView,
  Settings,
  Surface,
  UiState,
  UnitSystem,
} from "./types";

// ---------------------------------------------------------------------------
// What a test gives the modules
// ---------------------------------------------------------------------------

/** The section fields of the page, and the values the page starts with (a valid set for each). */
const LOCAL_START: Readonly<Record<string, string>> = {
  fx: "5",
  fy: "0",
  fz: "5",
  lsfx: "10",
  lsfh: "1",
  ro: "10",
  rs: "20",
  s1: "12",
  s2: "15",
  scrT: "20",
  sr: "20",
  ssR: "20",
  tscr: "10",
  frac: "50",
  x: "2",
  y: "0",
  z: "8",
  zf: "6",
};

/** The fields of Settings as the page starts, for the default transducers. */
function fieldsOf(over: RawFields = {}): RawFields {
  const p = combined("lowrance", "");
  const l = livePreset("at2");
  const fields: Record<string, SavedValue> = {
    "img-p": "lowrance",
    "img-s": "",
    "live-p": "at2",
    "eq-ss": true,
    "eq-ds": true,
    "eq-2d": true,
    "eq-at": true,
    "at-n": "2",
    atsb: "20",
    atfa: "45",
    dep: "10",
    sog: "2",
    sogu: "kn",
    ssr: "40",
    atr: "30",
    zt: "0.5",
    dst: String(THICKNESS.dst),
    sso: String(p.edge),
    sst: String(THICKNESS.sst),
    atw: String(l.w),
    att: String(l.t),
  };
  for (const [i, c] of p.cone.entries()) fields[`cone${i}`] = String(c.a);
  for (const [i, c] of p.down.entries()) fields[`down${i}`] = String(c.a);
  for (const [i, c] of p.side.entries()) fields[`side${i}`] = String(c.a);
  return { ...fields, ...over };
}

/** The settings and the equipment of a page with the given fields. */
const settingsOf = (over: RawFields): Settings =>
  parseSettings(fieldsOf(over), combined("lowrance", ""));
const equipmentOf = (over: RawFields): Equipment => equipment(fieldsOf(over), livePreset("at2"));

/** The messages of Settings that are not empty, as "key=message", in the unit given. */
function said(over: RawFields, unit = "m"): string {
  const m = checkSettings(settingsOf(over), equipmentOf(over), unit);
  return Object.entries(m)
    .filter(([, text]) => text !== "")
    .map(([key, text]) => `${key}=${text}`)
    .join(" | ");
}

/** What every view and painter is given, for the page with these fields (Settings and the section fields) in metres. */
function pageOf(
  over: RawFields = {},
  local: Readonly<Record<string, string>> = {},
  system: UnitSystem = "metric",
  uiOver: Partial<UiState> = {},
) {
  const fields = fieldsOf(over);
  const values = { ...LOCAL_START, ...local };
  const numbers: Record<string, number | string> = { ssalign: "inner", "img-p": "lowrance" };
  for (const [id, text] of Object.entries(values)) numbers[id] = num(text);
  return {
    settings: parseSettings(fields, combined("lowrance", "")),
    eq: equipment(fields, livePreset("at2")),
    ui: { ...UI_DEFAULTS, sub: {}, ...uiOver },
    names: namesOf("lowrance", "at2"),
    local: numbers,
    theme: { colours: { "--font-data": "monospace" } },
    fmt: createFormatter("en-US", system),
  };
}

type Page = ReturnType<typeof pageOf>;

/** A canvas that counts the calls made on its context, by name, and never draws anything. */
function countingSurface(): { surface: Surface; counts: Record<string, number> } {
  const counts: Record<string, number> = {};
  const set: Record<string, unknown> = { font: "10px sans-serif" };
  const ctx = new Proxy({} as Ctx2D, {
    set(_target, property, value) {
      set[String(property)] = value;
      return true;
    },
    get(_target, property) {
      const name = String(property);
      if (name in set) return set[name];
      return (...args: unknown[]) => {
        counts[name] = (counts[name] ?? 0) + 1;
        if (name === "createImageData") {
          return {
            width: args[0],
            height: args[1],
            data: new Uint8ClampedArray(Number(args[0]) * Number(args[1]) * 4),
          };
        }
        if (name === "measureText") return { width: 50 };
        return undefined;
      };
    },
  });
  return { surface: { width: 72, height: 230, ctx, resize: () => ctx }, counts };
}

/** The calls of a painter on a canvas, by name. */
function drawn(paint: (surface: Surface) => void): Record<string, number> {
  const { surface, counts } = countingSurface();
  paint(surface);
  return counts;
}

/** What a view writes, as one text. */
const written = (view: SectionView): string => JSON.stringify(view);

/** How many times `needle` is in `text`. */
const times = (text: string, needle: string): number => text.split(needle).length - 1;

/**
 * The plain decimal of a number written with an exponent, such as "1e9" or
 * "2.5e-323". A field takes plain decimals only, so a test that wants a huge or
 * a tiny number types its digits.
 */
function plain(exponent: string): string {
  const [mantissa = "", power = "0"] = exponent.split("e");
  const sign = mantissa.startsWith("-") ? "-" : "";
  const [whole = "", fraction = ""] = mantissa.replace("-", "").split(".");
  const digits = whole + fraction;
  const point = whole.length + Number(power);
  if (point <= 0) return `${sign}0.${"0".repeat(-point)}${digits}`;
  if (point >= digits.length) return `${sign}${digits}${"0".repeat(point - digits.length)}`;
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}

/** Whether a text holds a number that is not finite. */
const hasNoNumber = (text: string): boolean => /Infinity|NaN/.test(text);

/** The text of one element of a view. */
function textOf(view: SectionView, id: string): string {
  const patch = view[id];
  return patch && "text" in patch && typeof patch.text === "string" ? patch.text : "(not written)";
}

// ---------------------------------------------------------------------------
// The messages of Settings
// ---------------------------------------------------------------------------

describe("Settings: a depth and a range up to 12,000 m", () => {
  const DEPTH = "dep=Enter a depth of 12,000 m or less.";
  const RANGE = (key: string): string => `${key}=Enter a range of 12,000 m or less.`;
  // The field, what it tests, the value typed, the message after it (empty: none).
  const rows: [string, string, RawFields, string][] = [
    ["dep", "the limit", { dep: "12000" }, ""],
    [
      "dep",
      "the limit, as an exponent, is no number",
      { dep: "1.2e4" },
      "dep=Enter a depth greater than 0 m.",
    ],
    [
      "dep",
      "an exponent is no number even when it is small",
      { dep: "1e1" },
      "dep=Enter a depth greater than 0 m.",
    ],
    ["dep", "a huge plain number", { dep: plain("1e9") }, DEPTH],
    ["dep", "just over the limit", { dep: "12000.001" }, DEPTH],
    ["dep", "a million", { dep: "1000000" }, DEPTH],
    ["dep", "1e9", { dep: plain("1e9") }, DEPTH],
    ["dep", "1e154, where a square overflows", { dep: plain("1e154") }, DEPTH],
    ["dep", "1.3e308", { dep: plain("1.3e308") }, DEPTH],
    ["dep", "1e309, which is no number", { dep: "1e309" }, "dep=Enter a depth greater than 0 m."],
    ["dep", "0 keeps its message", { dep: "0" }, "dep=Enter a depth greater than 0 m."],
    ["ssr", "the limit", { ssr: "12000" }, ""],
    ["ssr", "just over the limit", { ssr: "12000.001" }, RANGE("ssr")],
    ["ssr", "1e9", { ssr: plain("1e9") }, RANGE("ssr")],
    ["ssr", "1.3e308", { ssr: plain("1.3e308") }, RANGE("ssr")],
    ["ssr", "1e9, side imaging not ticked", { ssr: plain("1e9"), "eq-ss": false }, ""],
    ["ssr", "0 keeps its message", { ssr: "0" }, "ssr=Enter a range greater than 0 m."],
    ["atr", "the limit", { atr: "12000" }, ""],
    ["atr", "just over the limit", { atr: "12000.001" }, RANGE("atr")],
    ["atr", "1e9", { atr: plain("1e9") }, RANGE("atr")],
    ["atr", "1.3e308", { atr: plain("1.3e308") }, RANGE("atr")],
    ["atr", "1e9, live sonar not ticked", { atr: plain("1e9"), "eq-at": false }, ""],
    ["atr", "-1 keeps its message", { atr: "-1" }, "atr=Enter a range greater than 0 m."],
    ["zt", "the limit", { zt: "12000" }, ""],
    ["zt", "just over the limit", { zt: "12000.001" }, "zt=Enter 12,000 m or less."],
    ["zt", "1e9", { zt: plain("1e9") }, "zt=Enter 12,000 m or less."],
    ["zt", "1e9, live sonar not ticked", { zt: plain("1e9"), "eq-at": false }, ""],
    ["zt", "-1 keeps its message", { zt: "-1" }, "zt=Enter 0 m or more."],
  ];

  it.each(rows)("%s: %s", (_key, _what, over, expected) => {
    expect(said(over)).toBe(expected);
  });

  it("names the limit in feet on the imperial page, and takes the feet that are the limit", () => {
    // 39,370 ft is 11,999.976 m, which is within the limit; 39,371 ft is 12,000.28 m.
    const feet = (ft: number): string => String(ft * 0.3048);
    expect(said({ dep: feet(39370) }, "ft")).toBe("");
    expect(said({ dep: feet(39371) }, "ft")).toBe("dep=Enter a depth of 39,370 ft or less.");
    expect(said({ ssr: feet(39371) }, "ft")).toBe("ssr=Enter a range of 39,370 ft or less.");
    expect(said({ atr: feet(39371) }, "ft")).toBe("atr=Enter a range of 39,370 ft or less.");
    expect(said({ zt: feet(39371) }, "ft")).toBe("zt=Enter 39,370 ft or less.");
    expect(said({ dep: "0" }, "ft")).toBe("dep=Enter a depth greater than 0 ft.");
  });

  it("words the limit in the unit of the page", () => {
    expect(lengthLimit("m")).toBe("12,000 m");
    expect(lengthLimit("ft")).toBe("39,370 ft");
  });
});

describe("Settings: a depth and a range from 1 micrometre", () => {
  const DEPTH = "dep=Enter a depth of 0.000001 m or more.";
  const RANGE = (key: string): string => `${key}=Enter a range of 0.000001 m or more.`;
  // The field, what it tests, the value typed, the message after it (empty: none).
  const rows: [string, string, RawFields, string][] = [
    ["dep", "the minimum", { dep: "0.000001" }, ""],
    ["dep", "just under the minimum", { dep: "0.0000009" }, DEPTH],
    ["dep", "a nanometre", { dep: plain("1e-9") }, DEPTH],
    ["dep", "1e-300", { dep: plain("1e-300") }, DEPTH],
    ["dep", "1e-320, a number the machine can hardly hold", { dep: plain("1e-320") }, DEPTH],
    ["dep", "5e-324, the smallest number there is", { dep: plain("5e-324") }, DEPTH],
    ["dep", "0 keeps its message", { dep: "0" }, "dep=Enter a depth greater than 0 m."],
    ["dep", "-1 keeps its message", { dep: "-1" }, "dep=Enter a depth greater than 0 m."],
    ["ssr", "the minimum", { ssr: "0.000001" }, ""],
    ["ssr", "just under the minimum", { ssr: "0.0000009" }, RANGE("ssr")],
    ["ssr", "1e-320", { ssr: plain("1e-320") }, RANGE("ssr")],
    ["ssr", "5e-324", { ssr: plain("5e-324") }, RANGE("ssr")],
    ["ssr", "5e-324, side imaging not ticked", { ssr: plain("5e-324"), "eq-ss": false }, ""],
    ["ssr", "0 keeps its message", { ssr: "0" }, "ssr=Enter a range greater than 0 m."],
    ["atr", "the minimum", { atr: "0.000001" }, ""],
    ["atr", "just under the minimum", { atr: "0.0000009" }, RANGE("atr")],
    ["atr", "1e-320", { atr: plain("1e-320") }, RANGE("atr")],
    ["atr", "5e-324", { atr: plain("5e-324") }, RANGE("atr")],
    ["atr", "5e-324, live sonar not ticked", { atr: plain("5e-324"), "eq-at": false }, ""],
    ["atr", "-1 keeps its message", { atr: "-1" }, "atr=Enter a range greater than 0 m."],
    // The transducer's depth may be 0, so it has no minimum.
    ["zt", "0 stays accepted", { zt: "0" }, ""],
    ["zt", "5e-324 stays accepted", { zt: plain("5e-324") }, ""],
  ];

  it.each(rows)("%s: %s", (_key, _what, over, expected) => {
    expect(said(over)).toBe(expected);
  });

  it("names the minimum in feet on the imperial page, and takes the feet that are the minimum", () => {
    // 0.0000033 ft is 1.00584e-6 m, which is within the minimum; 0.0000032 ft is 9.75e-7 m.
    const feet = (ft: string): string => plain(String(Number(ft) * 0.3048));
    expect(said({ dep: feet("0.0000033") }, "ft")).toBe("");
    expect(said({ dep: feet("0.0000032") }, "ft")).toBe(
      "dep=Enter a depth of 0.0000033 ft or more.",
    );
    expect(said({ ssr: feet("0.0000032") }, "ft")).toBe(
      "ssr=Enter a range of 0.0000033 ft or more.",
    );
    expect(said({ atr: feet("0.0000032") }, "ft")).toBe(
      "atr=Enter a range of 0.0000033 ft or more.",
    );
  });

  it("words the minimum in the unit of the page", () => {
    expect(MIN_LENGTH).toBe(0.000001);
    expect(lengthMinimum("m")).toBe("0.000001 m");
    expect(lengthMinimum("ft")).toBe("0.0000033 ft");
  });
});

describe("Settings: a speed up to 200 kn, in whichever unit is chosen", () => {
  // The speed typed, its unit, the message after it.
  const rows: [string, string, string, string][] = [
    ["the limit in knots", "200", "kn", ""],
    ["just over the limit in knots", "200.001", "kn", "sog=Enter a speed of 200 kn or less."],
    ["1e308 knots", plain("1e308"), "kn", "sog=Enter a speed of 200 kn or less."],
    ["200 kn as km/h", "370.4", "kmh", ""],
    ["just over 200 kn as km/h", "370.5", "kmh", "sog=Enter a speed of 370.4 km/h or less."],
    ["1e308 km/h", plain("1e308"), "kmh", "sog=Enter a speed of 370.4 km/h or less."],
    ["200 kn as mph, to the hundredth", "230.15", "mph", ""],
    ["just over 200 kn as mph", "230.16", "mph", "sog=Enter a speed of 230.1 mph or less."],
    ["1e308 mph", plain("1e308"), "mph", "sog=Enter a speed of 230.1 mph or less."],
    ["0 keeps its message", "0", "kn", "sog=Enter a speed greater than 0."],
    ["blank keeps its message", "", "kmh", "sog=Enter a speed greater than 0."],
  ];

  it.each(rows)("%s", (_what, sog, sogu, expected) => {
    expect(said({ sog, sogu })).toBe(expected);
  });

  it("words the limit in each unit", () => {
    expect(speedLimit("kn")).toBe("200 kn");
    expect(speedLimit("kmh")).toBe("370.4 km/h");
    expect(speedLimit("mph")).toBe("230.1 mph");
  });
});

// ---------------------------------------------------------------------------
// The section fields
// ---------------------------------------------------------------------------

describe("the section fields that reach a depth or a range", () => {
  const view = (page: Page): SectionView => sideScanView(page);

  it("SideScan: a shadow end over the limit has its message, draws nothing and keeps the page finite", () => {
    for (const s2 of ["12000.001", plain("1e9"), plain("1.3e308")]) {
      const page = pageOf({}, { s2 });
      const v = view(page);
      expect(textOf(v, "b-err")).toBe("The shadow end must be 12,000 m or less.");
      expect(textOf(v, "sim-cap")).toMatch(
        /^Fix the shadow values above to place the object\. Range /,
      );
      expect(hasNoNumber(written(v))).toBe(false);
      expect(drawn((s) => paintSideScan(s, page)).fillText).toBeLessThan(40);
    }
  });

  it("SideScan: a shadow start over the limit is refused by the same message", () => {
    const v = view(pageOf({}, { s1: plain("1e9"), s2: plain("2e9") }));
    expect(textOf(v, "b-err")).toBe("The shadow end must be 12,000 m or less.");
  });

  it("SideScan: a shadow end of 12,000 m is accepted and the screen is drawn with its marks", () => {
    const page = pageOf({}, { s1: "12", s2: "12000" });
    const v = view(page);
    expect(textOf(v, "b-err")).toBe("");
    expect(hasNoNumber(written(v))).toBe(false);
    const counts = drawn((s) => paintSideScan(s, page));
    expect(counts.fillText).toBe(1202);
  });

  it("SideScan: where a suspended object's shadow is drawn, over the limit, has its message and draws nothing", () => {
    for (const rs of ["12000.001", plain("1e9"), plain("1.3e308")]) {
      const page = pageOf({}, { ro: "10", rs }, "metric", { ssMode: "susp" });
      const v = view(page);
      expect(textOf(v, "s-err")).toBe("The shadow must be drawn at 12,000 m or less.");
      expect(textOf(v, "sim-cap")).toMatch(/^Fix the shadow values above to place the object\./);
      expect(hasNoNumber(written(v))).toBe(false);
      expect(drawn((s) => paintSideScan(s, page)).fillText).toBeLessThan(40);
    }
  });

  it("SideScan: a shadow at 12,000 m is accepted and drawn", () => {
    const page = pageOf({}, { ro: "10", rs: "12000" }, "metric", { ssMode: "susp" });
    expect(textOf(view(page), "s-err")).toBe("");
    expect(drawn((s) => paintSideScan(s, page)).fillText).toBe(1206);
  });

  it("SideScan: a reading over the limit has its message and no sketch, a reading of 12,000 m is accepted", () => {
    for (const ssR of ["12000.001", plain("1e9"), plain("1.3e308")]) {
      const v = view(pageOf({}, { ssR }));
      expect(textOf(v, "ssR-err")).toBe(
        "Enter the distance you read on the screen, 12,000 m or less.",
      );
      expect(hasNoNumber(written(v))).toBe(false);
    }
    const ok = view(pageOf({ dep: "10" }, { ssR: "12000" }));
    expect(textOf(ok, "ssR-err")).toBe("");
    expect(hasNoNumber(written(ok))).toBe(false);
  });

  it("SideScan: the messages name the limit in feet on the imperial page", () => {
    const page = pageOf(
      {},
      { s2: plain("1e9"), ssR: plain("1e9"), ro: "10", rs: plain("1e9") },
      "imperial",
      {
        ssMode: "susp",
      },
    );
    const v = view(page);
    expect(textOf(v, "b-err")).toBe("The shadow end must be 39,370 ft or less.");
    expect(textOf(v, "s-err")).toBe("The shadow must be drawn at 39,370 ft or less.");
    expect(textOf(v, "ssR-err")).toBe(
      "Enter the distance you read on the screen, 39,370 ft or less.",
    );
  });

  it("2D and DownScan: a target depth, a target side distance and a fish side distance over the limit have their messages", () => {
    for (const value of ["12000.001", plain("1e9"), plain("1.3e308")]) {
      const z = coverageView(pageOf({}, { z: value }));
      // A target below the bottom is refused with the bottom's depth (the water here is 10 m):
      // it names the limit that decides, which is nearer than 12,000 m.
      expect(textOf(z, "off-err")).toBe("The target has to be at or above the bottom (10.0 m).");
      expect(textOf(z, "o-shown")).toBe("—");
      const x = coverageView(pageOf({}, { x: value }));
      expect(textOf(x, "off-err")).toBe("Enter a side distance of 12,000 m or less.");
      const y = coverageView(pageOf({}, { y: value }));
      expect(textOf(y, "arch-err")).toBe("Enter a side distance of 12,000 m or less.");
      expect(hasNoNumber(written(z) + written(x) + written(y))).toBe(false);
    }
  });

  it("2D and DownScan: the same fields at 12,000 m are accepted", () => {
    const v = coverageView(
      pageOf({ dep: "12000" }, { z: "12000", x: "12000", zf: "6", y: "12000" }),
    );
    expect(textOf(v, "off-err")).toBe("");
    expect(textOf(v, "arch-err")).toBe("");
  });

  it("2D and DownScan: a speed over the limit is a fault of the fish, as a speed of 0 is", () => {
    const v = coverageView(pageOf({ sog: plain("1e308") }));
    expect(textOf(v, "arch-err")).toBe("Enter a speed in Settings.");
    expect(hasNoNumber(written(v))).toBe(false);
    expect(textOf(coverageView(pageOf({ sog: "200" })), "arch-err")).toBe("");
  });

  it("ActiveTarget: a fish ahead, a fish to the side and a screen distance over the range have the messages of the range", () => {
    for (const value of ["12000.001", plain("1e9"), plain("1e300"), plain("1.3e308")]) {
      const range = "The fish has to be within the range (30.0 m) of the transducer.";
      const ahead = activeTargetView(pageOf({}, { fx: value }));
      expect(textOf(ahead, "pos-err")).toBe(range);
      expect(textOf(ahead, "f-x")).toBe("—");
      const side = activeTargetView(pageOf({}, { fy: value }));
      expect(textOf(side, "pos-err")).toBe(range);
      const screen = activeTargetView(pageOf({}, { sr: value }));
      expect(textOf(screen, "sc-err")).toBe(
        "Enter a screen distance of 30.0 m or less (the range).",
      );
      expect(textOf(screen, "sc-z")).toBe("—");
      expect(written(ahead).length).toBeLessThan(5000);
    }
  });

  it("ActiveTarget: a fish and a screen distance within a range of 12,000 m are accepted", () => {
    const page = pageOf(
      { dep: "12000", zt: "0.5", atr: "12000" },
      { fx: "6000", fz: "6000", fy: "6000", sr: "12000" },
    );
    const v = activeTargetView(page);
    expect(textOf(v, "pos-err")).toBe("");
    expect(textOf(v, "sc-err")).toBe("");
    expect(hasNoNumber(written(v))).toBe(false);
  });

  it("ActiveTarget: a fish ahead of 12,000 m is beyond the range, which is at most 12,000 m", () => {
    const page = pageOf({ dep: "12000", zt: "0.5", atr: "12000" }, { fx: "12000", fz: "6000" });
    expect(textOf(activeTargetView(page), "pos-err")).toBe(
      "The fish has to be within the range (12000.0 m) of the transducer.",
    );
  });
});

// ---------------------------------------------------------------------------
// Above the limit nothing is drawn; at the limit everything is, finite
// ---------------------------------------------------------------------------

/** Every view and painter of the page, by name, with what it wrote or the calls it made. */
function everything(page: Page): Record<string, string | Record<string, number>> {
  const out: Record<string, string | Record<string, number>> = {};
  out.sideScanView = written(sideScanView(page));
  out.paintSideScan = drawn((s) => paintSideScan(s, page));
  out.coverageView = written(coverageView(page));
  out.paintScreen2d = drawn((s) => paintScreen2d(s, page));
  out.paintScreenDs = drawn((s) => paintScreenDs(s, page));
  const at = activeTargetView(page);
  out.activeTargetView = written(at);
  if (!textOf(at, "at-serr")) {
    out.paintForward = drawn((s) => paintForward(s, page));
    out.paintDown = drawn((s) => paintDown(s, page));
    out.paintFlat = drawn((s) => paintFlat(s, page));
    out.paintWide = drawn((s) => paintWide(s, page));
    for (const mode of ["F", "D", "S", "W"] as const) {
      const input = { settings: page.settings, eq: page.eq, theme: page.theme, fmt: page.fmt };
      out[`paintBeam${mode}`] = drawn((s) => paintBeam(mode, s, input));
      out[`beamView${mode}`] = written(beamView(mode, 72, input));
    }
  }
  const compare = compareView({ ...page, ui: { behind: {} } });
  out.compareView = written(compare);
  if (!textOf(compare, "cmp-serr")) {
    out.behindOfBeams = written(sideBehindView(page));
    out.footprintView = written(footprintView(page));
    out.sideView = written(sideView(page));
    out.scene = JSON.stringify(buildScene(page));
  }
  out.behindView = written(behindView(page));
  out.lightShadowView = written(lightShadowView(page));
  return out;
}

/** The depth, the two ranges and the transducer's depth all at the limit. */
const AT_LIMIT: RawFields = { dep: "12000", ssr: "12000", atr: "12000", zt: "12000" };

describe("at the limit every picture is drawn, with numbers that are finite", () => {
  it.each(["metric", "imperial"] as const)("the %s page", (system) => {
    const all = everything(pageOf(AT_LIMIT, {}, system));
    for (const [name, what] of Object.entries(all)) {
      expect(`${name}: ${hasNoNumber(JSON.stringify(what))}`).toBe(`${name}: false`);
    }
    expect(Object.keys(all)).toEqual(
      expect.arrayContaining(["footprintView", "scene", "paintBeamF", "lightShadowView"]),
    );
  });

  // The widest angles Settings accepts (under 120, 150 and 91 degrees), which make the widest pictures.
  const WIDEST: RawFields = {
    ...AT_LIMIT,
    cone0: "119.9",
    cone1: "119.9",
    down0: "149.9",
    down1: "149.9",
    side0: "90",
    side1: "90",
    sso: "0",
    atw: "180",
  };

  // What the largest case writes: the angles, the system, then the labels of the SideScan screen, the labels
  // and the lines of the axes of the coverage graph, the labels of the 2D screen, and the rings of the footprints.
  // The labels of the coverage graph of the widest angles are two more than they were (decision of
  // 2026-12-02): both edges are beyond the graph of a target off to the side, and are named in words.
  const marks: [string, UnitSystem, RawFields, Record<string, number>][] = [
    [
      "default angles",
      "metric",
      AT_LIMIT,
      {
        sideScanScreenLabels: 2401,
        coverageAxisLabels: 42,
        coverageAxisLines: 29,
        screen2dLabels: 9,
        footprintRings: 104,
      },
    ],
    [
      "widest angles",
      "metric",
      WIDEST,
      {
        sideScanScreenLabels: 2401,
        coverageAxisLabels: 47,
        coverageAxisLines: 32,
        screen2dLabels: 9,
        footprintRings: 104,
      },
    ],
    [
      "default angles",
      "imperial",
      AT_LIMIT,
      {
        sideScanScreenLabels: 1971,
        coverageAxisLabels: 43,
        coverageAxisLines: 32,
        screen2dLabels: 11,
        footprintRings: 137,
      },
    ],
    [
      "widest angles",
      "imperial",
      WIDEST,
      {
        sideScanScreenLabels: 1971,
        coverageAxisLabels: 40,
        coverageAxisLines: 27,
        screen2dLabels: 11,
        footprintRings: 137,
      },
    ],
  ];

  it.each(marks)(
    "the number of marks and labels written, %s, %s page",
    (_angles, system, over, expected) => {
      const all = everything(pageOf(over, {}, system));
      const covered = String(all.coverageView);
      const counted = {
        sideScanScreenLabels: (all.paintSideScan as Record<string, number>).fillText ?? 0,
        coverageAxisLabels: times(covered, "<text"),
        coverageAxisLines: times(covered, "<line"),
        screen2dLabels: (all.paintScreen2d as Record<string, number>).fillText ?? 0,
        footprintRings: times(String(all.footprintView), "<circle"),
      };
      expect(counted).toEqual(expected);
    },
  );
});

describe("above the limit the pictures that loop on the depth or the range are not drawn", () => {
  const huge = ["1e9", "1.3e308"];

  it.each(huge)(
    "a depth of %s: every section writes its message and no picture is drawn",
    (dep) => {
      const page = pageOf({ dep: plain(dep) });
      expect(textOf(sideScanView(page), "ss-serr")).toBe("Fix the depth in Settings.");
      expect(textOf(coverageView(page), "vs-serr")).toBe("Fix the depth in Settings.");
      expect(textOf(activeTargetView(page), "at-serr")).toBe("Fix the depth in Settings.");
      expect(textOf(compareView({ ...page, ui: { behind: {} } }), "cmp-serr")).toBe(
        "Fix the depth in Settings.",
      );
      expect(textOf(lightShadowView(page), "ls-err")).toBe("Fix the depth in Settings.");
      // The three screens, the four screens of the live sonar and its four beams are cleared, and nothing else is drawn.
      expect(drawn((s) => paintSideScan(s, page))).toEqual({ clearRect: 1 });
      expect(drawn((s) => paintScreen2d(s, page))).toEqual({ clearRect: 1 });
      expect(drawn((s) => paintScreenDs(s, page))).toEqual({ clearRect: 1 });
      expect(drawn((s) => paintForward(s, page))).toEqual({ clearRect: 1 });
      expect(drawn((s) => paintDown(s, page))).toEqual({ clearRect: 1 });
      expect(drawn((s) => paintFlat(s, page))).toEqual({ clearRect: 1 });
      expect(drawn((s) => paintWide(s, page))).toEqual({ clearRect: 1 });
      const beams = { settings: page.settings, eq: page.eq, theme: page.theme, fmt: page.fmt };
      for (const mode of ["F", "D", "S", "W"] as const) {
        expect(drawn((s) => paintBeam(mode, s, beams))).toEqual({ clearRect: 1 });
      }
    },
  );

  it.each(huge)(
    "a side imaging range of %s: the section stops the beam and the comparison stops",
    (ssr) => {
      const page = pageOf({ ssr });
      expect(textOf(sideScanView(page), "ss-serr")).toBe("Fix the SideScan range in Settings.");
      expect(textOf(compareView({ ...page, ui: { behind: {} } }), "cmp-serr")).toMatch(
        /^Fix the .* settings in Settings\.$/,
      );
      expect(written(sideScanView(page))).not.toContain("Infinity");
    },
  );

  it.each(huge)("a live sonar range of %s: the section and the comparison stop", (atr) => {
    const page = pageOf({ atr });
    expect(textOf(activeTargetView(page), "at-serr")).toBe("Fix the live sonar range in Settings.");
    expect(textOf(compareView({ ...page, ui: { behind: {} } }), "cmp-serr")).toMatch(/^Fix the/);
  });

  it.each(huge)("a transducer depth of %s: the section stops", (zt) => {
    const page = pageOf({ zt });
    expect(textOf(activeTargetView(page), "at-serr")).toBe("Fix the transducer depth in Settings.");
  });

  it.each(huge)(
    "a speed of %s kn: the answer behind the boat is the message, not an infinity",
    (sog) => {
      const v = behindView(pageOf({ sog }));
      expect(textOf(v, "db-err")).toBe("Enter a speed in Settings.");
      expect(textOf(v, "db-out")).toBe("—");
      expect(written(v)).not.toContain("∞");
    },
  );
});

describe("below the minimum the pictures are not drawn and nothing throws", () => {
  // The number as a name, and as the plain decimal a field takes.
  const tiny: [string, string][] = [
    ["0.0000009", "0.0000009"],
    ["1e-9", plain("1e-9")],
    ["1e-320", plain("1e-320")],
    ["5e-324", plain("5e-324")],
  ];

  it.each(tiny)(
    "a depth of %s: every section writes its message and no picture is drawn",
    (dep) => {
      const page = pageOf({ dep });
      expect(textOf(sideScanView(page), "ss-serr")).toBe("Fix the depth in Settings.");
      expect(textOf(coverageView(page), "vs-serr")).toBe("Fix the depth in Settings.");
      expect(textOf(activeTargetView(page), "at-serr")).toBe("Fix the depth in Settings.");
      expect(textOf(compareView({ ...page, ui: { behind: {} } }), "cmp-serr")).toBe(
        "Fix the depth in Settings.",
      );
      expect(textOf(lightShadowView(page), "ls-err")).toBe("Fix the depth in Settings.");
      const all = everything(page);
      for (const [name, what] of Object.entries(all)) {
        expect(`${name}: ${hasNoNumber(JSON.stringify(what))}`).toBe(`${name}: false`);
      }
      expect(drawn((s) => paintSideScan(s, page))).toEqual({ clearRect: 1 });
    },
  );

  it.each(tiny)("a side imaging range of %s: the section and the comparison stop", (_name, ssr) => {
    const page = pageOf({ ssr });
    expect(textOf(sideScanView(page), "ss-serr")).toBe("Fix the SideScan range in Settings.");
    expect(written(sideScanView(page))).not.toMatch(/Infinity|NaN/);
    expect(textOf(compareView({ ...page, ui: { behind: {} } }), "cmp-serr")).toMatch(/^Fix the/);
    const all = everything(page);
    for (const [name, what] of Object.entries(all)) {
      expect(`${name}: ${hasNoNumber(JSON.stringify(what))}`).toBe(`${name}: false`);
    }
  });

  it.each(tiny)(
    "a live sonar range of %s: the section stops and no painter throws",
    (_name, atr) => {
      const page = pageOf({ atr });
      expect(textOf(activeTargetView(page), "at-serr")).toBe(
        "Fix the live sonar range in Settings.",
      );
      expect(textOf(compareView({ ...page, ui: { behind: {} } }), "cmp-serr")).toMatch(/^Fix the/);
      const all = everything(page);
      for (const [name, what] of Object.entries(all)) {
        expect(`${name}: ${hasNoNumber(JSON.stringify(what))}`).toBe(`${name}: false`);
      }
    },
  );

  it.each(["metric", "imperial"] as const)(
    "at the minimum, in the depth and both ranges at once, every picture is drawn finite on the %s page",
    (system) => {
      const all = everything(
        pageOf({ dep: "0.000001", ssr: "0.000001", atr: "0.000001" }, {}, system),
      );
      for (const [name, what] of Object.entries(all)) {
        expect(`${name}: ${hasNoNumber(JSON.stringify(what))}`).toBe(`${name}: false`);
      }
      expect(Object.keys(all)).toEqual(expect.arrayContaining(["lightShadowView", "scene"]));
    },
  );
});

describe("an angle under 0.1 degrees is refused and nothing is drawn or thrown", () => {
  // Each angle field that must be over 0, the check that holds it, and a name for the field.
  const angleFields: [string, string, string][] = [
    ["cone0", "a2d", "a cone angle"],
    ["down0", "ads", "a down imaging angle"],
    ["dst", "ads", "the down imaging thickness"],
    ["side0", "ass", "a side imaging fan"],
    ["sst", "ass", "the side imaging thickness"],
    ["atw", "aat", "the live sonar width"],
    ["att", "aat", "the live sonar thickness"],
  ];
  const tinyAngles: [string, string][] = [
    ["0.0999", "0.0999"],
    ["1e-10", plain("1e-10")],
    ["1e-320", plain("1e-320")],
    ["5e-324", plain("5e-324")],
  ];
  const cases = angleFields.flatMap(([field, check, name]) =>
    tinyAngles.map(([label, value]): [string, string, string, string, string] => [
      name,
      field,
      check,
      label,
      value,
    ]),
  );

  it.each(cases)(
    "%s (%s) of %s: the check refuses it and no picture holds a bad number",
    (_name, field, check, _label, value) => {
      expect(said({ [field]: value })).toContain(`${check}=`);
      const all = everything(pageOf({ [field]: value }));
      for (const [view, what] of Object.entries(all)) {
        expect(`${view}: ${hasNoNumber(JSON.stringify(what))}`).toBe(`${view}: false`);
      }
    },
  );

  it.each(angleFields)(
    "%s (%s), %s, at 0.1 degrees: no message and every picture is finite",
    (field, _check, _name) => {
      expect(said({ [field]: "0.1" })).toBe("");
      const all = everything(pageOf({ [field]: "0.1" }));
      for (const [view, what] of Object.entries(all)) {
        expect(`${view}: ${hasNoNumber(JSON.stringify(what))}`).toBe(`${view}: false`);
      }
    },
  );

  it.each(["0", "0.00001"])(
    "the upper edge of side imaging and the mount angles keep their least value 0: %s is taken",
    (edge) => {
      expect(said({ sso: edge })).toBe("");
      expect(said({ atsb: "0", atfa: "0" })).toBe("");
    },
  );
});

// ---------------------------------------------------------------------------
// A depth under the minimum, once so small that its scale overflowed
// ---------------------------------------------------------------------------

describe("Light and shadow: a depth under the minimum is refused, whatever the bottom, the beam or the system", () => {
  const box = (page: Page): string => {
    const patch = lightShadowView(page)["ls-svg"];
    return patch?.attrs?.viewBox ?? "(none)";
  };

  const BOTTOMS = ["flat", "up", "down", "drop", "wave", "rock"];
  const BEAMS = ["low", "steep"];
  const SYSTEMS: UnitSystem[] = ["metric", "imperial"];
  // Before the minimum existed these depths drew a picture whose scale overflowed or rounded to 0 (the viewBox of
  // a `drop` bottom whose step divided 0 by 0). Since 2026-12-06 they are refused before any scale is worked out.
  const DENORMALS = [
    "5e-324",
    "1e-323",
    "1.5e-323",
    "2e-323",
    "2.5e-323",
    "3e-323",
    "5e-323",
    "1e-322",
    "1e-321",
    "1e-320",
    "1e-310",
    "1e-9",
  ];

  const everyBottom = (): [string, UnitSystem, string, string][] =>
    BOTTOMS.flatMap((lsB) =>
      BEAMS.flatMap((lsA) =>
        SYSTEMS.map((system): [string, UnitSystem, string, string] => [
          `${lsB}/${lsA}/${system}`,
          system,
          lsB,
          lsA,
        ]),
      ),
    );

  it.each(DENORMALS)(
    "a depth of %s gives the message, the viewBox of any refused depth and no number that is not finite",
    (dep) => {
      for (const [combo, system, lsB, lsA] of everyBottom()) {
        const page = pageOf({ dep: plain(dep) }, {}, system, { lsB, lsA });
        const view = lightShadowView(page);
        expect(`${combo}: ${textOf(view, "ls-err")}`).toBe(`${combo}: Fix the depth in Settings.`);
        expect(`${combo}: ${box(page)}`).toBe(`${combo}: 0 0 340 220`);
        expect(`${combo}: ${hasNoNumber(written(view))}`).toBe(`${combo}: false`);
      }
    },
  );

  it("a depth of 1 micrometre, the minimum, draws a picture whose viewBox is finite on any bottom", () => {
    for (const [combo, system, lsB, lsA] of everyBottom()) {
      const page = pageOf({ dep: "0.000001" }, {}, system, { lsB, lsA });
      expect(`${combo}: ${box(page)}`).toMatch(/: 0 0 340 \d+$/);
      expect(`${combo}: ${hasNoNumber(written(lightShadowView(page)))}`).toBe(`${combo}: false`);
    }
  });
});
