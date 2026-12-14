/**
 * While a section shows its message for a wrong setting or a wrong value, its
 * results show dashes and its pictures are empty, so that nothing the section
 * wrote for good values stands next to the message (docs/SPEC.md 2.4).
 *
 * Each section is run through the page as a visitor makes it: a good state, a
 * wrong one, and the good one again. The views are written to a model of the
 * page that keeps, for each element, what the shell's `apply` would have left
 * (`text`, `html`, `hidden` and the attributes), so a value that a view does
 * not write is a value that stays.
 */
import {
  KEYS as AT_KEYS,
  activeTargetView,
  BEAM_MODES,
  beamModes,
  beamView,
  paintBeam,
  paintDown,
  paintFlat,
  paintForward,
  paintWide,
} from "./activetarget";
import { KEYS as CMP_KEYS, compareView, paintScene } from "./beams";
import { KEYS as COV_KEYS, coverageView, paintScreen2d, paintScreenDs } from "./coverage";
import { blankView, createFormatter, NO_VALUE } from "./format";
import { KEYS as LS_KEYS, lightShadowView } from "./lightshadow";
import { equipment, num, parseSettings, type SourceStates } from "./settings";
import { paintSideScan, KEYS as SS_KEYS, sideScanView } from "./sidescan";
import { UI_DEFAULTS } from "./state";
import { combined, livePreset, namesOf, THICKNESS } from "./transducers";
import type { Ctx2D, RawFields, SavedValue, SectionView, Surface } from "./types";

// The project's TypeScript does not load the Node types (tsconfig `types`), so
// what this test needs from Node is described here.
declare const __dirname: string;
interface FileSystem {
  readFileSync(path: string, encoding: "utf8"): string;
}
const { readFileSync } = jest.requireActual<FileSystem>("node:fs");

// ---------------------------------------------------------------------------
// The page as a model, and the input of every section
// ---------------------------------------------------------------------------

/** What the page holds of one element. */
interface Held {
  text?: string;
  html?: string;
  hidden?: boolean;
  attrs?: Record<string, string>;
}

/** The page: the elements the views wrote, as `apply` of the shell leaves them. */
class Page {
  readonly held = new Map<string, Held>();

  apply(view: SectionView): void {
    for (const [id, patch] of Object.entries(view)) {
      const now = this.held.get(id) ?? {};
      if (patch.attrs) now.attrs = { ...now.attrs, ...patch.attrs };
      if (patch.html !== undefined) now.html = patch.html;
      if (patch.text !== undefined) now.text = patch.text;
      if (patch.hidden !== undefined) now.hidden = patch.hidden;
      this.held.set(id, now);
    }
  }

  of(id: string): Held {
    return this.held.get(id) ?? {};
  }

  /** What the page holds, as plain data to compare. */
  snapshot(): Record<string, Held> {
    return JSON.parse(JSON.stringify(Object.fromEntries(this.held))) as Record<string, Held>;
  }
}

/** The fields of the page as it starts (the same as the tests of the sections use). */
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
    ssalign: "inner",
    atw: String(l.w),
    att: String(l.t),
    // SideScan: the reading in the water column or on the bottom, and the shadow tools
    ssR: "20",
    s1: "12",
    s2: "24",
    ro: "7.1",
    rs: "14.1",
    // 2D and DownScan: the target, the fish and the screen time
    z: "8",
    x: "2",
    zf: "6",
    y: "0",
    scrT: "20",
    // Light and shadow: the fish
    lsfx: "",
    lsfh: "",
    // ActiveTarget: the fish and the screen distance
    fx: "15",
    fz: "5",
    fy: "1.5",
    sr: "20",
  };
  for (const [i, c] of p.cone.entries()) fields[`cone${i}`] = String(c.a);
  for (const [i, c] of p.down.entries()) fields[`down${i}`] = String(c.a);
  for (const [i, c] of p.side.entries()) fields[`side${i}`] = String(c.a);
  return { ...fields, ...over };
}

const NUMBERS = [
  "ssR",
  "s1",
  "s2",
  "ro",
  "rs",
  "z",
  "x",
  "zf",
  "y",
  "scrT",
  "lsfx",
  "lsfh",
  "fx",
  "fz",
  "fy",
  "sr",
];

/** What every view and painter of the sections tested here get, for the fields of a page. */
function inputOf(over: RawFields = {}) {
  const fields = fieldsOf(over);
  const local: Record<string, number | string> = { ssalign: "inner", "img-p": "lowrance" };
  for (const id of NUMBERS) {
    const text = fields[id];
    local[id] = num(typeof text === "string" ? text : undefined);
  }
  local["img-s"] = "";
  return {
    settings: parseSettings(fields, combined("lowrance", "")),
    eq: equipment(fields, livePreset("at2")),
    ui: { ...UI_DEFAULTS, sub: {} },
    names: namesOf("lowrance", "at2"),
    local,
    theme: { colours: { "--font-data": "monospace", "--s4": "#c00" } as Record<string, string> },
    fmt: createFormatter("en-US"),
  };
}

/** The `viewBox` the markup of the page gives a picture. */
function markupBox(id: string): string | undefined {
  const markup = readFileSync(`${__dirname}/../index.html`, "utf8");
  return new RegExp(`<svg[^>]*id="${id}"[^>]*viewBox="([^"]*)"`).exec(markup)?.[1];
}

/** The message of a view, as the page shows it. */
const messageOf = (page: Page, id: string): string =>
  page.of(id).hidden ? "" : (page.of(id).text ?? "");

// ---------------------------------------------------------------------------
// The helper
// ---------------------------------------------------------------------------

describe("blankView", () => {
  it("writes a dash for a result, no text for a heading, no content for a picture, no message and a hidden block", () => {
    expect(
      blankView({
        dash: ["r"],
        clear: ["h"],
        empty: ["t"],
        quiet: ["m"],
        hide: ["b"],
        boxes: { p: "0 0 340 200" },
      }),
    ).toEqual({
      r: { text: NO_VALUE },
      h: { text: "" },
      t: { html: "" },
      m: { text: "", hidden: true },
      b: { hidden: true },
      p: { html: "", attrs: { viewBox: "0 0 340 200" } },
    });
  });

  it("writes nothing for an empty list", () => {
    expect(blankView({})).toEqual({});
  });
});

// ---------------------------------------------------------------------------
// SideScan: the reading
// ---------------------------------------------------------------------------

describe("SideScan, the reading of a screen distance", () => {
  const READING = ["out-label", "out-x", "out-note", "compare", "c1", "c2", "sketch"];
  const view = (over: RawFields = {}) => sideScanView(inputOf(over));

  it.each([
    ["a blank field", { ssR: "" }],
    ["a text", { ssR: "abc" }],
    ["a negative distance", { ssR: "-1" }],
  ])(
    "%s after a reading in the water column: the heading is gone and every result is a dash",
    (_what, wrong) => {
      const page = new Page();
      page.apply(view({ ssR: "9.9" }));
      expect(page.of("out-label").text).toBe("Target is inside the water column band");
      page.apply(view(wrong));
      expect(messageOf(page, "ssR-err")).toBe(
        "Enter the distance you read on the screen, 0 m or more.",
      );
      expect(page.of("out-label").text).toBe("");
      expect(page.of("out-x").text).toBe(NO_VALUE);
      expect(page.of("c1").text).toBe(NO_VALUE);
      expect(page.of("c2").text).toBe(NO_VALUE);
      expect(page.of("out-note").hidden).toBe(true);
      expect(page.of("compare").hidden).toBe(true);
      expect(page.of("sketch").html).toBe("");
    },
  );

  it("a wrong distance after a reading on the bottom: the two readings of the list are dashes", () => {
    const page = new Page();
    page.apply(view({ ssR: "20" }));
    expect(page.of("c1").text).toBe("20.0 m (2.7 too far)");
    page.apply(view({ ssR: "-1" }));
    expect(READING.map((id) => page.of(id).text ?? page.of(id).html)).toEqual([
      "",
      NO_VALUE,
      undefined,
      undefined,
      NO_VALUE,
      NO_VALUE,
      "",
    ]);
  });

  it("recovery: the corrected distance writes the heading and the results again", () => {
    for (const good of [{ ssR: "9.9" }, { ssR: "20" }]) {
      const page = new Page();
      page.apply(view(good));
      const first = page.snapshot();
      page.apply(view({ ssR: "-1" }));
      page.apply(view(good));
      // The two readings of the list are not written for a target in the water column, where the list is hidden.
      const { c1, c2, ...now } = page.snapshot();
      const { c1: _c1, c2: _c2, ...before } = first;
      expect(now).toEqual(before);
      if (good.ssR === "20") expect({ c1, c2 }).toEqual({ c1: first.c1, c2: first.c2 });
    }
  });
});

// ---------------------------------------------------------------------------
// SideScan: a depth that fails
// ---------------------------------------------------------------------------

describe("SideScan, a depth that fails", () => {
  const NO_DATA_SOURCES: SourceStates = { depth: "nodata", sog: "settings" };
  const view = (over: RawFields = {}, ssMode = "bottom", sources?: SourceStates) =>
    sideScanView({
      ...inputOf(over),
      ui: { ...UI_DEFAULTS, ssMode },
      ...(sources ? { sources } : {}),
    });

  /** The results the section writes as a dash, the headings and captions it writes as no text, the blocks it hides. */
  const DASHES = ["out-x", "c1", "c2", "b-h", "b-x", "s-d", "s-a", "s-x"];
  const NO_TEXT = ["out-label", "sim-cap"];
  const HIDDEN = ["out-note", "compare", "b-res", "s-res", "sim-vals"];
  const NO_MESSAGE = ["ssR-err", "b-err", "s-err"];
  const NO_CONTENT = ["sketch", "ssb-back", "ssb-top", "ssb-res"];
  const WRONG: [string, RawFields, string, SourceStates | undefined][] = [
    ["a depth of 0", { dep: "0" }, "Fix the depth in Settings.", undefined],
    ["a blank depth", { dep: "" }, "Fix the depth in Settings.", undefined],
    ["a depth that is a text", { dep: "abc" }, "Fix the depth in Settings.", undefined],
    ["a negative depth", { dep: "-3" }, "Fix the depth in Settings.", undefined],
    ["a depth over the limit", { dep: "12001" }, "Fix the depth in Settings.", undefined],
    ["a depth from a provider that has no data", { dep: "" }, "No data", NO_DATA_SOURCES],
  ];
  const MODES = ["bottom", "susp"];

  it.each(
    WRONG.flatMap(([what, wrong, message, sources]) =>
      MODES.map((mode): [string, string, RawFields, string, SourceStates | undefined] => [
        what,
        mode,
        wrong,
        message,
        sources,
      ]),
    ),
  )(
    "%s, tool %s, after a good depth: the message shows and the reading, the shadow tools, the screen and the beam show nothing from it",
    (_what, mode, wrong, message, sources) => {
      const page = new Page();
      page.apply(view({}, mode));
      // what the good depth wrote: values, text, results and pictures
      expect(page.of("out-x").text).toBe("17.3 m");
      expect(page.of("b-h").text).toBe("7.0 m");
      expect(page.of("s-d").text).toBe("5.0 m");
      expect(page.of("sim-cap").text).not.toBe("");
      expect(page.of("sim-vals").hidden).toBe(false);
      expect(page.of("sketch").html).not.toBe("");
      expect(page.of("ssb-top").html).not.toBe("");
      page.apply(view(wrong, mode, sources));
      expect(messageOf(page, "ss-serr")).toBe(message);
      for (const id of DASHES) expect([id, page.of(id).text]).toEqual([id, NO_VALUE]);
      for (const id of NO_TEXT) expect([id, page.of(id).text]).toEqual([id, ""]);
      for (const id of HIDDEN) expect([id, page.of(id).hidden]).toEqual([id, true]);
      for (const id of NO_MESSAGE) expect([id, messageOf(page, id)]).toEqual([id, ""]);
      for (const id of NO_CONTENT) expect([id, page.of(id).html]).toEqual([id, ""]);
      expect(page.of("ssb-back").attrs).toEqual({ viewBox: markupBox("ssb-back") });
      expect(markupBox("ssb-back")).toBe("0 0 340 200");
    },
  );

  it("a message of the reading or of a shadow tool is gone while the depth fails, and is back when it is right", () => {
    const page = new Page();
    page.apply(view({ ssR: "-1", s1: "5", ro: "0" }));
    expect(messageOf(page, "ssR-err")).not.toBe("");
    expect(messageOf(page, "b-err")).not.toBe("");
    expect(messageOf(page, "s-err")).not.toBe("");
    page.apply(view({ dep: "0", ssR: "-1", s1: "5", ro: "0" }));
    for (const id of NO_MESSAGE) expect([id, messageOf(page, id)]).toEqual([id, ""]);
    page.apply(view({ ssR: "-1", s1: "5", ro: "0" }));
    for (const id of NO_MESSAGE) expect([id, messageOf(page, id)]).not.toEqual([id, ""]);
  });

  it("the view writes every element of KEYS while the depth fails, and no other", () => {
    for (const [, wrong, , sources] of WRONG) {
      expect(Object.keys(view(wrong, "bottom", sources)).sort()).toEqual([...SS_KEYS].sort());
    }
  });

  it.each(WRONG)(
    "recovery after %s: the corrected depth writes the reading, the shadow tools, the screen and the beam again, as before",
    (_what, wrong, _message, sources) => {
      for (const mode of MODES) {
        const page = new Page();
        page.apply(view({}, mode));
        const first = page.snapshot();
        page.apply(view(wrong, mode, sources));
        page.apply(view({}, mode));
        expect(page.snapshot()).toEqual(first);
        expect(messageOf(page, "ss-serr")).toBe("");
      }
    },
  );

  it("the simulated screen is cleared while the depth fails, and drawn again when it is right", () => {
    for (const wrong of [{ dep: "0" }, { dep: "" }, { dep: "-3" }, { dep: "12001" }]) {
      const cleared = recordingSurface();
      paintSideScan(cleared.surface, inputOf(wrong));
      expect(cleared.calls).toEqual(["clearRect"]);
    }
    const right = recordingSurface();
    paintSideScan(right.surface, inputOf());
    expect(right.calls).toContain("putImageData");
    expect(right.calls).not.toContain("clearRect");
  });

  it("the reading, the shadow tools and the screen are written as usual while the range or the angles fail", () => {
    const fails: RawFields[] = [{ ssr: "0" }, { side0: "0" }];
    for (const wrong of fails) {
      const page = new Page();
      page.apply(view(wrong));
      expect(messageOf(page, "ss-serr")).not.toBe("");
      expect(page.of("out-x").text).toBe("17.3 m");
      expect(page.of("b-h").text).toBe("7.0 m");
      expect(page.of("s-d").text).toBe("5.0 m");
      expect(page.of("sim-cap").text).not.toBe("");
      expect(page.of("sim-vals").hidden).toBe(false);
      expect(page.of("sketch").html).not.toBe("");
      const paint = recordingSurface();
      paintSideScan(paint.surface, inputOf(wrong));
      expect(paint.calls).toContain("putImageData");
    }
  });
});

// ---------------------------------------------------------------------------
// ActiveTarget: a depth that fails
// ---------------------------------------------------------------------------

describe("ActiveTarget, a setting that fails", () => {
  const NO_DATA_SOURCES: SourceStates = { depth: "nodata", sog: "settings" };
  const COLOURS = {
    "--surface": "#ffffff",
    "--muted": "#56645f",
    "--water": "#2f6f86",
    "--fg": "#14201e",
    "--accent": "#9a5a00",
    "--c2d": "#2a78d6",
    "--font-body": "sans-serif",
    "--font-data": "monospace",
  };
  const input = (over: RawFields = {}) => ({ ...inputOf(over), theme: { colours: COLOURS } });
  const view = (over: RawFields = {}, sources?: SourceStates) =>
    activeTargetView({ ...input(over), ...(sources ? { sources } : {}) });
  /** The line under each beam, which the shell writes a moment after the section. */
  const lines = (over: RawFields = {}): SectionView =>
    Object.assign({}, ...BEAM_MODES.map((mode) => beamView(mode, 240, input(over))));
  /** What the section and the lines under its beams write, applied to the model of the page. */
  const write = (page: Page, over: RawFields = {}, sources?: SourceStates): void => {
    page.apply(view(over, sources));
    page.apply(lines(over));
  };

  /** The results the section writes as a dash, the lines it writes as no text, the messages it hides, the pictures it empties. */
  const DASHES = [
    "edge-err",
    "f-in",
    "f-x",
    "f-z",
    "dn-in",
    "dn-y",
    "dn-z",
    "sc-b1",
    "sc-b2",
    "sc-z",
    "sc-x",
    "sc-f",
    "sc-fw",
  ];
  const NO_TEXT = ["bvF-t", "bvD-t", "bvS-t", "bvW-t"];
  const NO_MESSAGE = ["pos-err", "sc-err"];
  const NO_CONTENT = ["slice-table", "slice-svg"];
  const WRONG: [string, RawFields, string, SourceStates | undefined][] = [
    ["a depth of 0", { dep: "0" }, "Fix the depth in Settings.", undefined],
    ["a blank depth", { dep: "" }, "Fix the depth in Settings.", undefined],
    ["a depth that is a text", { dep: "abc" }, "Fix the depth in Settings.", undefined],
    ["a negative depth", { dep: "-3" }, "Fix the depth in Settings.", undefined],
    ["a depth over the limit", { dep: "12001" }, "Fix the depth in Settings.", undefined],
    ["a depth from a provider that has no data", { dep: "" }, "No data", NO_DATA_SOURCES],
    // the live sonar's own checks, which empty the section as the depth does (the decision of 2026-12-08)
    ["a range of 0", { atr: "0" }, "Fix the live sonar range in Settings.", undefined],
    [
      "a transducer above the surface",
      { zt: "-1" },
      "Fix the transducer depth in Settings.",
      undefined,
    ],
    ["a fan of 0°", { atw: "0" }, "Fix the ActiveTarget 2 angles in Settings.", undefined],
    [
      "a mount angle of 91°",
      { atfa: "91" },
      "Fix the ActiveTarget 2 mount angles in Settings.",
      undefined,
    ],
  ];

  it.each(WRONG)(
    "%s, after a good setting: the message shows and nothing from the good setting stands beside it",
    (_what, wrong, message, sources) => {
      const page = new Page();
      write(page);
      // what the good depth wrote: the table, the picture, the results and the lines under the beams
      expect(page.of("slice-table").html).not.toBe("");
      expect(page.of("slice-svg").html).not.toBe("");
      expect(page.of("edge-err").text).toBe("drawn 1.2% too far out");
      expect(page.of("sc-b1").text).toBe("20.6 m on screen");
      expect(page.of("sc-b2").text).toBe("52.4 m on screen");
      for (const id of [...DASHES, ...NO_TEXT])
        expect([id, page.of(id).text]).not.toEqual([id, ""]);
      write(page, wrong, sources);
      expect(messageOf(page, "at-serr")).toBe(message);
      // the elements that still hold what the good depth wrote
      const stale = [
        ...DASHES.filter((id) => page.of(id).text !== NO_VALUE),
        ...NO_TEXT.filter((id) => page.of(id).text !== ""),
        ...NO_MESSAGE.filter((id) => messageOf(page, id) !== ""),
        ...NO_CONTENT.filter((id) => page.of(id).html !== ""),
      ];
      expect(stale).toEqual([]);
    },
  );

  it("a message of the fish or of the screen distance is gone while the depth fails, and is back when it is right", () => {
    const page = new Page();
    write(page, { fx: "-1", sr: "0" });
    expect(messageOf(page, "pos-err")).not.toBe("");
    expect(messageOf(page, "sc-err")).not.toBe("");
    write(page, { dep: "0", fx: "-1", sr: "0" });
    for (const id of NO_MESSAGE) expect([id, messageOf(page, id)]).toEqual([id, ""]);
    write(page, { fx: "-1", sr: "0" });
    for (const id of NO_MESSAGE) expect([id, messageOf(page, id)]).not.toEqual([id, ""]);
  });

  it("the view and the lines write every element of KEYS while a setting fails, and no other", () => {
    for (const [, wrong, , sources] of WRONG) {
      const written = [...Object.keys(view(wrong, sources)), ...Object.keys(lines(wrong))];
      expect(written.sort()).toEqual([...AT_KEYS].sort());
    }
  });

  it.each(WRONG)(
    "recovery after %s: the corrected setting writes the whole section again, as before",
    (_what, wrong, _message, sources) => {
      const page = new Page();
      write(page);
      const first = page.snapshot();
      write(page, wrong, sources);
      write(page);
      expect(page.snapshot()).toEqual(first);
      expect(messageOf(page, "at-serr")).toBe("");
    },
  );

  it("the four screens and the four beams are cleared while a setting fails, and drawn again when it is right", () => {
    const painters: [string, (surface: Surface, over: RawFields) => void][] = [
      ["Forward screen", (surface, over) => paintForward(surface, input(over))],
      ["Down screen", (surface, over) => paintDown(surface, input(over))],
      ["flat screen", (surface, over) => paintFlat(surface, input(over))],
      ["wide screen", (surface, over) => paintWide(surface, input(over))],
      ...BEAM_MODES.map((mode): [string, (surface: Surface, over: RawFields) => void] => [
        `beam ${mode}`,
        (surface, over) => paintBeam(mode, surface, input(over)),
      ]),
    ];
    for (const [name, paint] of painters) {
      for (const [, wrong] of WRONG) {
        const cleared = recordingSurface(120, 90);
        paint(cleared.surface, wrong);
        expect([name, cleared.calls]).toEqual([name, ["clearRect"]]);
      }
      const right = recordingSurface(120, 90);
      paint(right.surface, {});
      expect([name, right.calls]).toEqual([name, expect.arrayContaining(["putImageData"])]);
      expect(right.calls).not.toContain("clearRect");
    }
  });

  it("the wide screen and the wide beam are left alone without a second transducer, as before", () => {
    const one = { "at-n": "1" };
    expect(beamModes(input(one).eq)).toEqual(["F", "D", "S"]);
    const screen = recordingSurface(120, 90);
    paintWide(screen.surface, input({ ...one, dep: "0" }));
    const beam = recordingSurface(120, 90);
    paintBeam("W", beam.surface, input({ ...one, dep: "0" }));
    expect([screen.calls, beam.calls]).toEqual([[], []]);
    expect(beamView("W", 240, input({ ...one, dep: "0" }))).toEqual({});
  });

  it("the section is written as usual while the fish or the screen distance fails", () => {
    const fails: RawFields[] = [{ fx: "-1" }, { sr: "0" }];
    for (const wrong of fails) {
      const page = new Page();
      write(page, wrong);
      expect(messageOf(page, "at-serr")).toBe("");
      expect(page.of("edge-err").text).toBe("drawn 1.2% too far out");
      expect(page.of("sc-b1").text).toBe("20.6 m on screen");
      expect(page.of("slice-table").html).not.toBe("");
      expect(page.of("bvS-t").text).not.toBe("");
    }
  });
});

// ---------------------------------------------------------------------------
// 2D and DownScan
// ---------------------------------------------------------------------------

/** A surface that logs the methods called on its context; an image is a block of zero bytes. */
function recordingSurface(width = 360, height = 230): { surface: Surface; calls: string[] } {
  const calls: string[] = [];
  const ctx = new Proxy({} as Ctx2D, {
    set: () => true,
    get(_target, property) {
      const name = String(property);
      return (...args: unknown[]) => {
        calls.push(name);
        if (name === "createImageData") {
          return {
            width: args[0],
            height: args[1],
            data: new Uint8ClampedArray(4 * Number(args[0]) * Number(args[1])),
          };
        }
        if (name === "measureText") return { width: 10 };
        return undefined;
      };
    },
  });
  return { surface: { width, height, ctx, resize: () => ctx }, calls };
}

describe("2D and DownScan, a target that is wrong", () => {
  const RESULTS = ["o-shown", "o-err", "o-ang", "o-in2d", "o-inds", "o-max2d", "o-maxds"];
  const view = (over: RawFields = {}) => coverageView(inputOf(over));

  it.each([
    ["a depth of 0", { z: "0" }],
    ["a blank depth", { z: "" }],
    ["a negative side distance", { x: "-1" }],
    ["a side distance that is a text", { x: "abc" }],
  ])("%s: all seven results are dashes and the message shows", (_what, wrong) => {
    const page = new Page();
    page.apply(view());
    expect(page.of("o-err").text).toBe("0.25 m (3.1%)");
    page.apply(view(wrong));
    expect(messageOf(page, "off-err")).not.toBe("");
    expect(RESULTS.map((id) => page.of(id).text)).toEqual(RESULTS.map(() => NO_VALUE));
  });

  it("recovery: the corrected target writes the seven results again", () => {
    const page = new Page();
    page.apply(view());
    const first = page.snapshot();
    page.apply(view({ z: "0" }));
    page.apply(view());
    expect(page.snapshot()).toEqual(first);
    expect(messageOf(page, "off-err")).toBe("");
  });
});

describe("2D and DownScan, a fish that is wrong", () => {
  const NO_DATA_SPEED: SourceStates = { depth: "settings", sog: "nodata" };
  const view = (over: RawFields = {}, sources?: SourceStates) =>
    coverageView({ ...inputOf(over), ...(sources ? { sources } : {}) });

  /** The five results of the fish: four of the 2D screen and one of down imaging. */
  const RESULTS = ["a-top", "a-end", "a-h", "a-len", "ds-len"];
  const WRONG: [string, RawFields, string, SourceStates | undefined][] = [
    ["a fish depth of 0", { zf: "0" }, "Enter a fish depth greater than 0 m.", undefined],
    ["a blank fish depth", { zf: "" }, "Enter a fish depth greater than 0 m.", undefined],
    [
      "a fish depth that is a text",
      { zf: "abc" },
      "Enter a fish depth greater than 0 m.",
      undefined,
    ],
    [
      "a fish on the bottom",
      { zf: "10" },
      "The fish has to be above the bottom (10.0 m).",
      undefined,
    ],
    [
      "a fish below the bottom",
      { zf: "12" },
      "The fish has to be above the bottom (10.0 m).",
      undefined,
    ],
    ["a negative side distance", { y: "-1" }, "Enter a side distance of 0 m or more.", undefined],
    ["a blank side distance", { y: "" }, "Enter a side distance of 0 m or more.", undefined],
    [
      "a side distance over the limit",
      { y: "12001" },
      "Enter a side distance of 12,000 m or less.",
      undefined,
    ],
    ["a speed of 0", { sog: "0" }, "Enter a speed in Settings.", undefined],
    ["a blank speed", { sog: "" }, "Enter a speed in Settings.", undefined],
    ["a speed over the limit", { sog: "250" }, "Enter a speed in Settings.", undefined],
    ["a speed from a provider that has no data", { sog: "" }, "No data", NO_DATA_SPEED],
  ];

  it.each(WRONG)(
    "%s, after a good fish: the message shows and the five results are dashes in a hidden block",
    (_what, wrong, message, sources) => {
      const page = new Page();
      page.apply(view());
      // what the good fish wrote
      expect(page.of("a-top").text).toBe("6.0 m");
      expect(page.of("a-len").text).not.toBe(NO_VALUE);
      expect(page.of("ds-len").text).not.toBe(NO_VALUE);
      expect(page.of("arch-res").hidden).toBe(false);
      page.apply(view(wrong, sources));
      expect(messageOf(page, "arch-err")).toBe(message);
      expect(page.of("arch-res").hidden).toBe(true);
      for (const id of RESULTS) expect([id, page.of(id).text]).toEqual([id, NO_VALUE]);
    },
  );

  it("writes the message, the block and the five results while the fish is wrong, and nothing else of the fish", () => {
    for (const [, wrong, , sources] of WRONG) {
      const wrote = Object.keys(view(wrong, sources)).filter((id) =>
        ["arch-err", "arch-res", ...RESULTS].includes(id),
      );
      expect(wrote.sort()).toEqual(["arch-err", "arch-res", ...RESULTS].sort());
    }
  });

  it.each(WRONG)(
    "%s: of the whole section only the fish's message, its block and its five results change",
    (_what, wrong, _message, sources) => {
      const page = new Page();
      page.apply(view());
      const good = page.snapshot();
      page.apply(view(wrong, sources));
      const now = page.snapshot();
      const changed = Object.keys(now).filter(
        (id) => JSON.stringify(now[id]) !== JSON.stringify(good[id]),
      );
      expect(changed.sort()).toEqual([
        "a-end",
        "a-h",
        "a-len",
        "a-top",
        "arch-err",
        "arch-res",
        "ds-len",
      ]);
    },
  );

  it.each(WRONG)(
    "recovery after %s: the corrected fish writes the five results and shows the block again, as before",
    (_what, wrong, _message, sources) => {
      const page = new Page();
      page.apply(view());
      const first = page.snapshot();
      page.apply(view(wrong, sources));
      page.apply(view());
      expect(page.snapshot()).toEqual(first);
      expect(messageOf(page, "arch-err")).toBe("");
      expect(page.of("arch-res").hidden).toBe(false);
    },
  );

  it("the results of a fish that is wrong are blank whichever sonar is ticked, and the rows of a sonar that is off are the page's to hide", () => {
    const setups: RawFields[] = [
      { "eq-2d": false },
      { "eq-ds": false },
      { "eq-2d": false, "eq-ds": false },
    ];
    for (const eq of setups) {
      const page = new Page();
      page.apply(view(eq));
      page.apply(view({ ...eq, zf: "0" }));
      for (const id of RESULTS) expect([id, page.of(id).text]).toEqual([id, NO_VALUE]);
    }
  });

  it("a wrong target or a wrong screen time leaves the fish's results as they are", () => {
    const page = new Page();
    page.apply(view());
    const first = page.of("a-len");
    page.apply(view({ z: "0" }));
    page.apply(view({ scrT: "0" }));
    expect(page.of("a-len")).toEqual(first);
    expect(page.of("arch-res").hidden).toBe(false);
  });

  it("the two screens are drawn without the fish while it is wrong, and are not cleared", () => {
    for (const paint of [paintScreen2d, paintScreenDs]) {
      const wrong = recordingSurface();
      paint(wrong.surface, inputOf({ zf: "0" }));
      expect(wrong.calls).toContain("putImageData");
      expect(wrong.calls).not.toContain("clearRect");
    }
  });

  it("a wrong setting still stops the section as before: the fish's block stays hidden and its message gone", () => {
    const page = new Page();
    page.apply(view({ zf: "0" }));
    page.apply(view({ dep: "0", zf: "0" }));
    expect(messageOf(page, "arch-err")).toBe("");
    expect(page.of("arch-res").hidden).toBe(true);
    for (const id of RESULTS) expect(page.of(id).text).toBe(NO_VALUE);
  });
});

describe("2D and DownScan, a setting that is wrong", () => {
  const view = (over: RawFields = {}) => coverageView(inputOf(over));
  const OTHERS = COV_KEYS.filter((key) => key !== "vs-serr");

  it.each([
    ["a depth of 0", { dep: "0" }, "Fix the depth in Settings."],
    ["a 2D angle of 0", { cone0: "0" }, "Fix the 2D angles in Settings."],
    ["a down fan of 150", { down0: "150" }, "Fix the DownScan angles in Settings."],
  ])(
    "%s: the message shows, every other element is a dash, empty or hidden",
    (_what, wrong, message) => {
      const page = new Page();
      page.apply(view());
      page.apply(view(wrong));
      expect(messageOf(page, "vs-serr")).toBe(message);
      const left = OTHERS.filter((key) => {
        const held = page.of(key);
        return !(
          held.text === NO_VALUE ||
          held.text === "" ||
          held.html === "" ||
          held.hidden === true
        );
      });
      expect(left).toEqual([]);
      // the elements of the target and the fish show no message of their own
      expect(messageOf(page, "off-err")).toBe("");
      expect(messageOf(page, "arch-err")).toBe("");
      expect(page.of("arch-res").hidden).toBe(true);
    },
  );

  it("the two pictures have no content and the viewBox of the markup", () => {
    const page = new Page();
    page.apply(view());
    expect(page.of("cov-svg").attrs?.viewBox).not.toBe(markupBox("cov-svg"));
    page.apply(view({ dep: "0" }));
    expect(page.of("cov-svg")).toEqual({ html: "", attrs: { viewBox: markupBox("cov-svg") } });
    expect(markupBox("cov-svg")).toBe("0 0 320 200");
    expect(page.of("cov-graph").html).toBe("");
    expect(page.of("off-graph").html).toBe("");
  });

  it("recovery: the corrected setting writes every element again, as before", () => {
    const page = new Page();
    page.apply(view());
    const first = page.snapshot();
    page.apply(view({ dep: "0" }));
    page.apply(view());
    expect(page.snapshot()).toEqual(first);
  });

  it("the two screens are cleared while a setting is wrong, and drawn again when it is right", () => {
    for (const paint of [paintScreen2d, paintScreenDs]) {
      const wrong = recordingSurface();
      paint(wrong.surface, inputOf({ dep: "0" }));
      expect(wrong.calls).toEqual(["clearRect"]);
      const right = recordingSurface();
      paint(right.surface, inputOf());
      expect(right.calls).toContain("putImageData");
      expect(right.calls).not.toContain("clearRect");
    }
  });
});

// ---------------------------------------------------------------------------
// Light and shadow
// ---------------------------------------------------------------------------

describe("Light and shadow, a depth that fails", () => {
  const view = (over: RawFields = {}) =>
    lightShadowView({ ...inputOf(over), ui: { lsB: "flat", lsA: "low" } });

  it.each([
    ["0", { dep: "0" }],
    ["a text", { dep: "abc" }],
    ["negative", { dep: "-3" }],
  ])(
    "a depth of %s: the message shows, the picture, legend, strip and results are empty",
    (_what, wrong) => {
      const page = new Page();
      page.apply(view());
      expect(page.of("ls-res").html).not.toBe("");
      page.apply(view(wrong));
      expect(messageOf(page, "ls-err")).toBe("Fix the depth in Settings.");
      for (const id of ["ls-svg", "ls-leg", "ls-scr", "ls-res"]) expect(page.of(id).html).toBe("");
      expect(page.of("ls-svg").attrs).toEqual({ viewBox: markupBox("ls-svg") });
    },
  );

  it("the view writes every element of KEYS while the depth fails, and no other", () => {
    expect(Object.keys(view({ dep: "0" })).sort()).toEqual([...LS_KEYS].sort());
  });

  it("recovery: the corrected depth writes the picture, legend, strip and results again", () => {
    const page = new Page();
    page.apply(view());
    const first = page.snapshot();
    page.apply(view({ dep: "0" }));
    page.apply(view());
    expect(page.snapshot()).toEqual(first);
  });
});

describe("Light and shadow, a fish that is wrong", () => {
  const view = (over: RawFields = {}, ui: { lsB: string; lsA: string } = FLAT_LOW) =>
    lightShadowView({ ...inputOf({ lsfx: "12", lsfh: "3", ...over }), ui });
  const FLAT_LOW = { lsB: "flat", lsA: "low" };
  const DISTANCE = "Enter a fish distance from 0 to 50.0 m (5 × the depth).";
  const HEIGHT = "Enter a height of 0 m or more.";
  const SURFACE = "That puts the fish above the surface; lower the height.";
  const WRONG: [string, RawFields, string][] = [
    ["a blank distance", { lsfx: "" }, DISTANCE],
    ["a distance that is a text", { lsfx: "abc" }, DISTANCE],
    ["a negative distance", { lsfx: "-1" }, DISTANCE],
    ["a distance over 5 times the depth", { lsfx: "51" }, DISTANCE],
    ["a blank height", { lsfh: "" }, HEIGHT],
    ["a height that is a text", { lsfh: "x" }, HEIGHT],
    ["a negative height", { lsfh: "-1" }, HEIGHT],
    ["a height that puts the fish above the surface", { lsfh: "9.9" }, SURFACE],
  ];

  /** What only a fish writes: its ellipse and the edges of its shadow, its echo and shadow on the strip, its rows. */
  const FISH_MARKS = [
    ["ls-svg", "<ellipse"],
    ["ls-svg", 'stroke-dasharray="2 3"'],
    ["ls-scr", ">fish<"],
    ["ls-scr", ">fish shadow<"],
    ["ls-res", "Fish echo on the screen"],
    ["ls-res", "Its shadow on the bottom"],
    ["ls-res", "Shadow on the screen"],
  ] as const;

  it("a good fish writes what only a fish writes, so the rows below test something", () => {
    const page = new Page();
    page.apply(view());
    for (const [id, mark] of FISH_MARKS)
      expect([id, page.of(id).html]).toEqual([id, expect.stringContaining(mark)]);
  });

  it.each(WRONG)(
    "%s, after a good fish: the message shows and nothing of the good fish stands",
    (_what, wrong, message) => {
      const page = new Page();
      page.apply(view());
      page.apply(view(wrong));
      expect(messageOf(page, "ls-err")).toBe(message);
      for (const [id, mark] of FISH_MARKS)
        expect([id, page.of(id).html]).toEqual([id, expect.not.stringContaining(mark)]);
    },
  );

  it.each(WRONG)(
    "%s: the section holds exactly what it holds for that fish with no good fish before it",
    (_what, wrong) => {
      for (const ui of [FLAT_LOW, { lsB: "rock", lsA: "steep" }, { lsB: "drop", lsA: "low" }]) {
        const after = new Page();
        after.apply(view({}, ui));
        after.apply(view(wrong, ui));
        const fresh = new Page();
        fresh.apply(view(wrong, ui));
        expect(after.snapshot()).toEqual(fresh.snapshot());
      }
    },
  );

  it("the view writes every element of KEYS while the fish is wrong, and no other", () => {
    for (const [, wrong] of WRONG)
      expect(Object.keys(view(wrong)).sort()).toEqual([...LS_KEYS].sort());
  });

  it.each(WRONG)(
    "recovery after %s: the corrected fish writes the picture, legend, strip and results again",
    (_what, wrong) => {
      const page = new Page();
      page.apply(view());
      const first = page.snapshot();
      page.apply(view(wrong));
      page.apply(view());
      expect(page.snapshot()).toEqual(first);
      expect(messageOf(page, "ls-err")).toBe("");
    },
  );

  it("a depth that fails still empties everything, whatever the fish", () => {
    for (const fish of [{}, ...WRONG.map(([, wrong]) => wrong)]) {
      const page = new Page();
      page.apply(view());
      page.apply(view({ dep: "0", ...fish }));
      expect(messageOf(page, "ls-err")).toBe("Fix the depth in Settings.");
      for (const id of ["ls-svg", "ls-leg", "ls-scr", "ls-res"]) expect(page.of(id).html).toBe("");
    }
  });
});

// ---------------------------------------------------------------------------
// All beams compared
// ---------------------------------------------------------------------------

describe("All beams compared, a setting that is wrong", () => {
  const view = (over: RawFields = {}) => compareView({ ...inputOf(over), ui: { behind: {} } });
  const ticked = (over: RawFields = {}) =>
    compareView({ ...inputOf(over), ui: { behind: { "2d": true, ds: true } } });
  const OTHERS = CMP_KEYS.filter((key) => key !== "cmp-serr");

  it.each([
    ["the depth", { dep: "0" }, "Fix the depth in Settings."],
    ["a side fan angle", { side0: "200" }, "Fix the SideScan settings in Settings."],
    ["a 2D angle", { cone0: "130" }, "Fix the 2D angles in Settings."],
    ["a down angle", { down0: "160" }, "Fix the DownScan angles in Settings."],
    ["the live width", { atw: "0" }, "Fix the ActiveTarget 2 settings in Settings."],
  ])("%s: the message shows and the three views are empty", (_what, wrong, message) => {
    const page = new Page();
    page.apply(ticked());
    for (const id of OTHERS) expect(page.of(id).html).not.toBe("");
    page.apply(view(wrong));
    expect(messageOf(page, "cmp-serr")).toBe(message);
    for (const id of OTHERS) expect(page.of(id).html).toBe("");
    expect(page.of("ssb-all").attrs).toEqual({ viewBox: markupBox("ssb-all") });
    expect(page.of("side-svg").attrs).toEqual({ viewBox: markupBox("side-svg") });
    expect([markupBox("ssb-all"), markupBox("side-svg")]).toEqual(["0 0 340 200", "0 0 340 200"]);
  });

  it("writes the message and the six elements, and no other, while a setting is wrong", () => {
    expect(Object.keys(view({ dep: "0" })).sort()).toEqual([...CMP_KEYS].sort());
  });

  it("recovery: the corrected setting writes the three views again", () => {
    const page = new Page();
    page.apply(ticked());
    const first = page.snapshot();
    page.apply(view({ dep: "0" }));
    page.apply(ticked());
    expect(page.snapshot()).toEqual(first);
  });

  it("the 3D view is cleared when there is no scene", () => {
    const { surface, calls } = recordingSurface();
    paintScene(surface, null, {
      scene3d: { yaw: 0, pitch: 0, zoom: 1, zx: 1 },
      theme: { colours: {} },
      fmt: createFormatter("en-US"),
    });
    expect(calls).toEqual(["clearRect"]);
  });
});
