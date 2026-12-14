/**
 * The page counts in feet and miles per hour when the visitor chooses so
 * (roadmap 5A). The model stays in metres: these tests run every view and every
 * painter of the page with the imperial formatter on settings that are held in
 * metres, and check what they write.
 *
 * 1. Completeness: no text of an imperial page names a metre, a metre a second
 *    or km/h, so no figure is left in the unit it was not converted to.
 * 2. Arithmetic: a length that is shown is the metric length over 0.3048 to the
 *    places the page writes it, in every view that writes the figure the same
 *    way in both systems.
 * 3. Metric stays as it is: the metric formatter writes what the earlier page
 *    wrote (the legacy fixtures say so in each module's own test).
 */
import {
  activeTargetView,
  paintBeam,
  paintDown,
  paintFlat,
  paintForward,
  paintWide,
} from "./activetarget";
import { behindView as beamsBehindView, compareView, footprintView, sideView } from "./beams";
import { behindView } from "./behind";
import { contextView } from "./context";
import { coverageView, paintScreen2d, paintScreenDs } from "./coverage";
import { dataView } from "./datacards";
import { createFormatter } from "./format";
import { settingHelpView } from "./help";
import { lightShadowView } from "./lightshadow";
import { checkSettings, equipment, num, parseSettings, settingsView } from "./settings";
import { paintSideScan, sideScanView, workedExample } from "./sidescan";
import { UI_DEFAULTS } from "./state";
import { combined, livePreset, namesOf, THICKNESS } from "./transducers";
import type { Formatter, RawFields, SavedValue, SectionView, Surface, UiState } from "./types";

// The project's TypeScript does not load the Node types (tsconfig `types`), so
// what this test needs from Node is described here.
declare const __dirname: string;
interface FileSystem {
  readFileSync(path: string, encoding: "utf8"): string;
}
const { readFileSync } = jest.requireActual<FileSystem>("node:fs");

const THEME = { colours: { "--font-data": "monospace", "--font-body": "sans-serif" } };

/** The number fields of the sections' own, as the shell reads them (`LOCAL_NUMBERS` of main.ts). */
const LOCAL_NUMBERS = [
  "frac",
  "fx",
  "fy",
  "fz",
  "lsfx",
  "lsfh",
  "ro",
  "rs",
  "s1",
  "s2",
  "scrT",
  "sr",
  "ssR",
  "tscr",
  "x",
  "y",
  "z",
  "zf",
] as const;

/** The fields of the page as it starts, for the given transducers, with some changed. */
function fieldsOf(over: RawFields = {}, first = "lowrance"): RawFields {
  const p = combined(first, "");
  const l = livePreset("at2");
  const fields: Record<string, SavedValue> = {
    "img-p": first,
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
    ssalign: "inner",
    atw: String(l.w),
    att: String(l.t),
    ssR: "20",
    s1: "20",
    s2: "24",
    ro: "7.1",
    rs: "14.1",
    lsfx: "10",
    lsfh: "1",
    z: "12",
    x: "6",
    zf: "5",
    y: "1",
    fx: "8",
    fz: "5",
    fy: "2",
    sr: "9",
    scrT: "20",
    tscr: "10",
    frac: "50",
  };
  for (const [i, c] of p.cone.entries()) fields[`cone${i}`] = String(c.a);
  for (const [i, c] of p.down.entries()) fields[`down${i}`] = String(c.a);
  for (const [i, c] of p.side.entries()) fields[`side${i}`] = String(c.a);
  return { ...fields, ...over };
}

const uiOf = (over: Partial<UiState> = {}): UiState => ({
  ...UI_DEFAULTS,
  sub: {},
  errOn: { 1: true, 3: true, 5: true, 8: true, 10: true },
  behind: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [String(i), true])),
  ...over,
});

function inputOf(fields: RawFields, fmt: Formatter, over: Partial<UiState> = {}) {
  const first = String(fields["img-p"]);
  const live = String(fields["live-p"]);
  const local: Record<string, number | string> = {};
  for (const id of LOCAL_NUMBERS) {
    const text = fields[id];
    local[id] = num(typeof text === "string" ? text : undefined);
  }
  for (const id of ["ssalign", "img-p", "img-s", "live-p", "at-n"]) {
    const v = fields[id];
    if (typeof v === "string") local[id] = v;
  }
  return {
    settings: parseSettings(fields, combined(first, String(fields["img-s"]))),
    eq: equipment(fields, livePreset(live)),
    ui: uiOf(over),
    names: namesOf(first, live),
    local,
    theme: THEME,
    fmt,
  };
}

/** Every text a view writes: its text, its html without the markup, and its attributes' text. */
function textsOf(view: SectionView): string[] {
  const out: string[] = [];
  for (const patch of Object.values(view)) {
    if (patch.text) out.push(patch.text);
    if (patch.html) out.push(patch.html.replace(/<[^>]*>/g, " "));
    for (const [name, value] of Object.entries(patch.attrs ?? {})) {
      if (name === "aria-label" || name === "title") out.push(value);
    }
  }
  return out;
}

/** A surface that keeps the text drawn on it and draws nothing else. */
function recordingSurface(width: number, height: number): { surface: Surface; texts: string[] } {
  const texts: string[] = [];
  const data = new Uint8ClampedArray(width * height * 4);
  const ctx = new Proxy(
    {},
    {
      get(_t, name) {
        if (name === "fillText") return (t: string) => texts.push(String(t));
        if (name === "measureText") return () => ({ width: 40 });
        if (name === "createImageData") return () => ({ data, width, height });
        if (name === "createLinearGradient" || name === "createRadialGradient") {
          return () => ({ addColorStop: () => undefined });
        }
        return () => undefined;
      },
      set: () => true,
    },
  );
  const surface = {
    width,
    height,
    ctx: ctx as unknown as CanvasRenderingContext2D,
    resize: () => ctx as unknown as CanvasRenderingContext2D,
  } as Surface;
  return { surface, texts };
}

/**
 * What a metre, a kilometre, a metre a second or km/h looks like in a text that
 * should have none, spelled out in either English or short.
 */
const METRIC_TOKEN =
  /(?:\d|\)) ?m(?![\w/])|\bm\/s\b|km\/h|\(m\)|\bmet(?:re|er)s?\b|\bkilomet(?:re|er)s?\b|\bkm\b/i;

/** The settings that make the page write other figures: depths, ranges, transducers. */
const VARIANTS: readonly [string, RawFields, string][] = [
  ["defaults", {}, "lowrance"],
  [
    "shallow",
    { dep: "1.2", zt: "0.2", ssR: "2", s1: "1.5", s2: "3", ro: "1.5", rs: "3", z: "1", zf: "0.8" },
    "lowrance",
  ],
  [
    "deep",
    {
      dep: "60",
      ssr: "120",
      atr: "100",
      ssR: "70",
      s1: "70",
      s2: "80",
      ro: "30",
      rs: "75",
      z: "50",
      zf: "30",
      lsfx: "200",
    },
    "lowrance",
  ],
  [
    "very deep",
    {
      dep: "200",
      ssr: "150",
      atr: "150",
      ssR: "200",
      s1: "200",
      s2: "230",
      ro: "100",
      rs: "230",
      z: "150",
      zf: "100",
    },
    "lowrance",
  ],
  ["mph", { sogu: "mph", sog: "4.6" }, "lowrance"],
  ["humminbird", {}, "hb_xm920"],
  ["garmin", {}, "garmin_ps22"],
];

describe("the imperial page names no metric unit", () => {
  const imperial = createFormatter("en-US", "imperial");

  it.each(VARIANTS)("%s: the views of every section", (_name, over, first) => {
    const input = inputOf(fieldsOf(over, first), imperial);
    const views: [string, SectionView][] = [
      ["settings", settingsView(checkSettings(input.settings, input.eq, imperial.unit))],
      ["context", contextView(input)],
      ["ss", sideScanView(input)],
      ["ss, suspended", sideScanView({ ...input, ui: { ...input.ui, ssMode: "susp" } })],
      ["vs", coverageView(input)],
      ["at", activeTargetView(input)],
      ["ls", lightShadowView(input)],
      ["cmp", compareView(input)],
      ["footprints", footprintView(input)],
      ["side", sideView(input)],
      ["behind", beamsBehindView(input)],
      ["db", behindView(input)],
      ["data", dataView({ local: input.local, fmt: imperial })],
    ];
    for (const [section, view] of views) {
      for (const text of textsOf(view)) {
        expect(`${section}: ${text}`).not.toMatch(METRIC_TOKEN);
      }
    }
  });

  it.each(VARIANTS)("%s: the pictures drawn on the canvases", (_name, over, first) => {
    const input = inputOf(fieldsOf(over, first), imperial);
    const painted: [string, (s: Surface) => void][] = [
      ["sidescan", (s) => paintSideScan(s, input)],
      ["2d", (s) => paintScreen2d(s, input)],
      ["ds", (s) => paintScreenDs(s, input)],
      ["forward", (s) => paintForward(s, input)],
      ["down", (s) => paintDown(s, input)],
      ["flat", (s) => paintFlat(s, input)],
      ["wide", (s) => paintWide(s, input)],
      ["beam F", (s) => paintBeam("F", s, input)],
      ["beam D", (s) => paintBeam("D", s, input)],
      ["beam S", (s) => paintBeam("S", s, input)],
      ["beam W", (s) => paintBeam("W", s, input)],
    ];
    for (const [what, paint] of painted) {
      const { surface, texts } = recordingSurface(340, 200);
      paint(surface);
      for (const text of texts) expect(`${what}: ${text}`).not.toMatch(METRIC_TOKEN);
    }
  });

  it("names feet where the metric page names metres, in the pictures that carry a scale", () => {
    const metric = createFormatter("en-US");
    const fields = fieldsOf({ dep: "20" });
    const inMetres = textsOf(sideScanView(inputOf(fields, metric))).join(" ");
    const inFeet = textsOf(sideScanView(inputOf(fields, imperial))).join(" ");
    expect(inMetres).toMatch(/\d m\b/);
    expect(inFeet).toMatch(/\d ft\b/);
    expect(inFeet).not.toBe(inMetres);
  });

  it("writes the worked example of the error graph in feet and the label of its picture", () => {
    const metric = workedExample(createFormatter("en-US"));
    expect(metric.aria).toBe(
      "Error of both shortcuts versus screen distance for depths 1, 3, 5, 8 and 10 m",
    );
    expect(metric.label).toBe(
      "How to read it: 10 m depth, object 20 m out on the screen (marked with dots)",
    );
    expect(metric.rows).toEqual([
      ["x-axis = screen (slant) distance", "20.0 m"],
      ["Solid: 20.0 − error 2.7", "= 17.3 m"],
      ["Dashed: (20.0 − 10) + error 7.3", "= 17.3 m"],
      ["True horizontal √(20² − 10²)", "= 17.3 m"],
    ]);
    expect(metric.math).toBe(
      "Example, d = 10 m, x = 20 m: true horizontal √(400 − 100) = 17.3 m. Solid error 20 − 17.3 = 2.7 m, dashed error 17.3 − 10 = 7.3 m, and 2.7 + 7.3 = 10 m = d.",
    );
    const ft = workedExample(imperial);
    expect(ft.aria).toBe(
      "Error of both shortcuts versus screen distance for depths 3, 10, 15, 25 and 35 ft",
    );
    expect(ft.label).toBe(
      "How to read it: 35 ft depth, object 70 ft out on the screen (marked with dots)",
    );
    expect(ft.rows).toEqual([
      ["x-axis = screen (slant) distance", "70.0 ft"],
      ["Solid: 70.0 − error 9.4", "= 60.6 ft"],
      ["Dashed: (70.0 − 35) + error 25.6", "= 60.6 ft"],
      ["True horizontal √(70² − 35²)", "= 60.6 ft"],
    ]);
    expect(ft.math).toBe(
      "Example, d = 35 ft, x = 70 ft: true horizontal √(4900 − 1225) = 60.6 ft. Solid error 70 − 60.6 = 9.4 ft, dashed error 60.6 − 35 = 25.6 ft, and 9.4 + 25.6 = 35 ft = d.",
    );
    for (const text of [ft.aria, ft.label, ft.math, ...ft.rows.flat()]) {
      expect(text).not.toMatch(METRIC_TOKEN);
    }
  });

  it("writes the axes and the two marks of the error graph in feet with the page's decimal separator", () => {
    const graph = (locale: string): string[] =>
      [
        ...(
          sideScanView(inputOf(fieldsOf(), createFormatter(locale, "imperial")))["err-svg"]?.html ??
          ""
        ).matchAll(/>([^<]*)<\/text>/g),
      ].map(([, text]) => String(text));
    const en = graph("en-US");
    const sv = graph("sv-SE");
    expect(en.slice(0, 5)).toEqual(["0", "10", "20", "30", "40"]);
    expect(en.slice(-2)).toEqual(["9.4", "25.6"]);
    expect(sv.slice(0, 5)).toEqual(en.slice(0, 5));
    expect(sv.slice(-2)).toEqual(["9,4", "25,6"]);
  });

  it("writes the worked example of the error graph with the page's decimal separator", () => {
    const sv = workedExample(createFormatter("sv-SE"));
    expect(sv.rows).toEqual([
      ["x-axis = screen (slant) distance", "20,0 m"],
      ["Solid: 20,0 − error 2,7", "= 17,3 m"],
      ["Dashed: (20,0 − 10) + error 7,3", "= 17,3 m"],
      ["True horizontal √(20² − 10²)", "= 17,3 m"],
    ]);
    expect(sv.math).toBe(
      "Example, d = 10 m, x = 20 m: true horizontal √(400 − 100) = 17,3 m. Solid error 20 − 17,3 = 2,7 m, dashed error 17,3 − 10 = 7,3 m, and 2,7 + 7,3 = 10 m = d.",
    );
    const ft = workedExample(createFormatter("sv-SE", "imperial"));
    expect(ft.rows[1]).toEqual(["Solid: 70,0 − error 9,4", "= 60,6 ft"]);
    expect(ft.rows[2]).toEqual(["Dashed: (70,0 − 35) + error 25,6", "= 60,6 ft"]);
  });

  it("writes the numbers of the worked example in the digits of a locale that has its own", () => {
    const own = workedExample(createFormatter("ar-EG"));
    const text = [own.aria, own.label, ...own.rows.flat(), own.math].join(" ");
    expect(text).not.toMatch(/[0-9]/);
    expect(own.label).toContain("١٠");
    expect(own.rows[1]?.[0]).toBe("Solid: ٢٠٫٠ − error ٢٫٧");
  });

  it("writes the help pictures of Settings in feet", () => {
    const input = inputOf(fieldsOf(), imperial);
    for (const id of ["dep", "sog", "ssr", "atr", "zt", "dst", "sso", "sst", "atw", "att"]) {
      const view = settingHelpView(
        { settings: input.settings, names: input.names, local: {}, fmt: imperial },
        id,
        "Label",
      );
      for (const text of view ? textsOf(view) : [])
        expect(`${id}: ${text}`).not.toMatch(METRIC_TOKEN);
    }
  });
});

/**
 * The texts of the markup an imperial page shows before the shell has written
 * anything: what the shell rewrites on a switch (the worked example, the
 * options of the speed unit, the lengths of `data-len`) is left out or taken
 * as the shell takes it, and the rest is prose that stays as it is written.
 */
function imperialMarkupTexts(html: string): string[] {
  const body = html
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<style[\s\S]*?<\/style>/g, "")
    .replace(/<option[\s\S]*?<\/option>/g, "")
    .replace(/<(\w+)[^>]*\bid="(?:ex-label|ex-rows|ex-math)"[^>]*>[\s\S]*?<\/\1>/g, "")
    .replace(/<(\w+)[^>]*\bdata-len="[^"]*"[^>]*\bdata-ft="([^"]*)"[^>]*>[\s\S]*?<\/\1>/g, "$2 ft")
    .replace(
      /<(\w+)[^>]*\bdata-len-word="[^"]*"[^>]*\bdata-ft-word="([^"]*)"[^>]*>[\s\S]*?<\/\1>/g,
      "$2",
    );
  return body
    .split(/<[^>]+>/)
    .map((text) => text.trim())
    .filter(Boolean);
}

describe("the markup of the imperial page names no metric unit", () => {
  const texts = imperialMarkupTexts(readFileSync(`${__dirname}/../index.html`, "utf8"));

  it("has no word for a metre or a kilometre in the prose of any section", () => {
    expect(texts.length).toBeGreaterThan(100);
    expect(texts.filter((text) => METRIC_TOKEN.test(text))).toEqual([]);
  });

  it("is read through the net, which names a metre spelled out", () => {
    for (const text of ["a few meters", "5 metres", "2 kilometers", "a km", "10 m", "km/h"]) {
      expect(text).toMatch(METRIC_TOKEN);
    }
    for (const text of ["about 10 feet", "35 ft", "the mid point", "1 mile", "2.3 mph"]) {
      expect(text).not.toMatch(METRIC_TOKEN);
    }
  });
});

describe("the net that finds a metric unit", () => {
  it("catches the metric page, so that an imperial page that passes it is clean", () => {
    const metric = createFormatter("en-US");
    const input = inputOf(fieldsOf(), metric);
    const found = [
      ...textsOf(sideScanView(input)),
      ...textsOf(coverageView(input)),
      ...textsOf(activeTargetView(input)),
      ...textsOf(contextView(input)),
      ...textsOf(compareView(input)),
    ].filter((text) => METRIC_TOKEN.test(text));
    expect(found.length).toBeGreaterThan(20);
    const { surface, texts } = recordingSurface(340, 200);
    paintScreen2d(surface, input);
    expect(texts.some((text) => METRIC_TOKEN.test(text))).toBe(true);
  });
});

describe("the imperial formatter", () => {
  const f = createFormatter("en-US", "imperial");
  const m = createFormatter("en-US");

  it("names its unit and converts at the edge only", () => {
    expect(f.system).toBe("imperial");
    expect(f.unit).toBe("ft");
    expect(m.system).toBe("metric");
    expect(m.unit).toBe("m");
    expect(f.shown(3.048)).toBeCloseTo(10, 12);
    expect(f.metres(10)).toBeCloseTo(3.048, 12);
    expect(m.shown(3.048)).toBe(3.048);
    expect(m.metres(3.048)).toBe(3.048);
  });

  it("writes a length the way fmt writes it, in feet", () => {
    expect(f.len(10)).toBe("32.8");
    expect(f.m(10)).toBe("32.8 ft");
    expect(f.m(0.1)).toBe("0.33 ft");
    expect(f.lenNum(10, 0)).toBe("33");
    expect(f.mNum(10, 0)).toBe("33 ft");
    expect(m.m(10)).toBe("10.0 m");
    expect(m.mNum(10, 0)).toBe("10 m");
    expect(f.m(Number.NaN)).toBe("— ft");
  });

  it("groups a long distance as whole feet and keeps metric as it was", () => {
    expect(f.dist(100)).toBe("328.1 ft");
    expect(f.dist(400)).toBe(`${Math.round(400 / 0.3048).toLocaleString("en-US")} ft`);
    expect(m.dist(999.4)).toBe("999.4 m");
    expect(m.dist(1000)).toBe("1,000 m");
  });
});
