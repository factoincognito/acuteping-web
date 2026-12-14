/**
 * SideScan against the earlier page (legacy/src/p2.js, lines 297 to 500 and
 * 518 to 585), in two ways. The expected values of the first part were printed
 * by those lines themselves, run unchanged in Node against a stand-in for the
 * page's elements and for the canvas, once in en-US and once in sv-SE. The
 * second part compares what the view writes and what the painter draws with
 * what the earlier page wrote and drew when it was recorded in a browser
 * (`fixtures/legacy/`), in every scenario of the set.
 */
import { createFormatter } from "./format";
import { equipment, num, parseSettings } from "./settings";
import {
  CANVAS,
  dashAt,
  ERR_DEPTHS,
  KEYS,
  paintSideScan,
  relDash,
  relSolid,
  sideScanView,
  solidAt,
} from "./sidescan";
import { UI_DEFAULTS } from "./state";
import { combined, livePreset, namesOf, primary, secondary, THICKNESS } from "./transducers";
import type {
  Cone,
  Ctx2D,
  ElementPatch,
  Preset,
  RawFields,
  SavedValue,
  SectionView,
  Surface,
  UiState,
} from "./types";

// ---------------------------------------------------------------------------
// What a test gives the module and how it reads what comes back
// ---------------------------------------------------------------------------

/** FNV-1a, 32 bit, over bytes, as eight hex digits (the digest of fixtures/README.md). */
function fnv1aOf(bytes: Iterable<number>): string {
  let h = 0x811c9dc5;
  for (const byte of bytes) h = Math.imul(h ^ byte, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
}

/** The digest of a text: of its UTF-8 bytes. */
const fnv1a = (text: string): string => fnv1aOf(new TextEncoder().encode(text));

/** The font of the page's figures, as the page's style gives it. */
const FONT_DATA = "'JetBrains Mono', ui-monospace, 'SFMono-Regular', Menlo, monospace";

/** The custom properties the first part resolves. */
const THEME: Readonly<Record<string, string>> = { "--font-data": FONT_DATA };

/**
 * The fields of the page as it starts, for the given transducers, with some
 * changed: each angle field holds its preset's angle (legacy lines 209 to 220).
 */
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
  };
  for (const [i, c] of p.cone.entries()) fields[`cone${i}`] = String(c.a);
  for (const [i, c] of p.down.entries()) fields[`down${i}`] = String(c.a);
  for (const [i, c] of p.side.entries()) fields[`side${i}`] = String(c.a);
  return { ...fields, ...over };
}

/** The saved view state as the page starts with it, with some of it changed. */
const uiOf = (over: Partial<UiState> = {}): UiState => ({ ...UI_DEFAULTS, sub: {}, ...over });

/** The number fields of the section's own, which the shell reads as `num()` does. */
const LOCAL_NUMBERS = ["ssR", "s1", "s2", "ro", "rs"] as const;

/**
 * The combination of two transducers as the earlier page made it, taken from
 * the combination the page makes now (the one difference of the decision of
 * 2026-12-02): a frequency both have is listed once, with the first one's
 * figures and no mark, and the second one's row for it (one of the last rows of the list) is left out. The
 * recording holds the earlier lists, and the saved choices of a frequency
 * count their rows.
 */
function earlierCombination(first: string, second: string): Preset {
  const p = combined(first, second);
  const [a, b] = [primary(first), secondary(first, second)];
  if (b === null) return p;
  const unmarked = (c: Cone, short: string): string => c.f.replace(` (${short})`, "");
  const key = (c: Cone, short: string): string =>
    `${c.n || ""}|${unmarked(c, short).replace(/ CHIRP$/, "")}`;
  const list = (rows: readonly Cone[]): Cone[] => {
    const shared = new Set(
      rows.filter((c) => !c.sec && c.f.endsWith(` (${a.short})`)).map((c) => key(c, a.short)),
    );
    return rows
      .filter((c) => !(c.sec && shared.has(key(c, b.short))))
      .map((c) => (c.sec || !shared.has(key(c, a.short)) ? c : { ...c, f: unmarked(c, a.short) }));
  };
  return { ...p, cone: list(p.cone), down: list(p.down), side: list(p.side) };
}

/**
 * What the view and the painter get for a page with the given fields and view
 * state. `earlier`: the transducers are those of the earlier page's lists (a
 * recorded scenario).
 */
function inputOf(
  fields: RawFields,
  ui: UiState,
  locale: string,
  theme: Readonly<Record<string, string>> = THEME,
  earlier = false,
) {
  const first = String(fields["img-p"]);
  const live = String(fields["live-p"]);
  const local: Record<string, number | string> = {};
  for (const id of LOCAL_NUMBERS) {
    const text = fields[id];
    local[id] = num(typeof text === "string" ? text : undefined);
  }
  if (typeof fields.ssalign === "string") local.ssalign = fields.ssalign;
  return {
    settings: parseSettings(
      fields,
      (earlier ? earlierCombination : combined)(first, String(fields["img-s"])),
    ),
    eq: equipment(fields, livePreset(live)),
    ui,
    names: namesOf(first, live),
    local,
    theme: { colours: theme },
    fmt: createFormatter(locale),
  };
}

/** The view of the page as it starts, with some fields and some of the view state changed. */
const viewOf = (
  over: RawFields = {},
  ui: Partial<UiState> = {},
  locale = "en-US",
  first = "lowrance",
): SectionView => sideScanView(inputOf(fieldsOf(over, first), uiOf(ui), locale));

/** A result list as "term=value" for each row, when the html is nothing else. */
function rows(html: string): string[] | undefined {
  const found = [...html.matchAll(/<div><dt>([^<]*)<\/dt><dd>([^<]*)<\/dd><\/div>/g)];
  if (found.length === 0 || found.map(([row]) => row).join("") !== html) return undefined;
  return found.map(([, term, value]) => `${term}=${value}`);
}

/** The texts a picture shows, in the order they stand in its html. */
const textsOf = (html: string): string[] =>
  [...html.matchAll(/>([^<]*)<\/text>/g)].map(([, text]) => String(text));

/** From this length an html is told as its digest and length, with the texts it shows. */
const LONG = 160;

/**
 * What was written to one element, as one line: `t:` its text, `r:` the rows
 * of a result list, `h:` any other html (a long one as its digest and length,
 * and after `x:` the texts it shows), whether it is hidden, and its attributes.
 */
function told(p: ElementPatch): string {
  const parts: string[] = [];
  if (p.text !== undefined) parts.push(`t:${p.text}`);
  if (p.html !== undefined) {
    const list = rows(p.html);
    if (list) parts.push(`r:${list.join("|")}`);
    else if (p.html.length > LONG) {
      parts.push(`h:${fnv1a(p.html)}:${p.html.length} x:${textsOf(p.html).join("|")}`);
    } else parts.push(`h:${p.html}`);
  }
  if (p.hidden !== undefined) parts.push(p.hidden ? "[hidden]" : "[shown]");
  if (p.attrs !== undefined) {
    const attrs = Object.entries(p.attrs).sort(([a], [b]) => (a < b ? -1 : 1));
    parts.push(`{${attrs.map(([name, value]) => `${name}=${value}`).join(",")}}`);
  }
  return parts.join(" ");
}

/** What stands for an element the view does not write. */
const NOT = "(not written)";

/** What the view writes to each of some elements, as `told` tells it. */
const toldOf = (view: SectionView, keys: readonly string[]): string[] =>
  keys.map((key) => {
    const patch = view[key];
    return patch ? told(patch) : NOT;
  });

/** The digest of everything a view writes, in one fixed order. */
function digestOf(view: SectionView): string {
  const ordered = Object.keys(view)
    .sort()
    .map((key) => [key, Object.entries(view[key] ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))]);
  return fnv1a(JSON.stringify(ordered));
}

/** One entry of a canvas log (fixtures/README.md). */
type Entry = unknown[];

/** A value as a canvas log holds it. */
function encode(v: unknown): unknown {
  if (typeof v === "number") {
    if (Number.isFinite(v)) return Object.is(v, -0) ? { $: "-0" } : v;
    return { $: String(v) };
  }
  if (Array.isArray(v)) return v.map(encode);
  if (isImage(v)) return { $: "ImageData", w: v.width, h: v.height, fnv1a: fnv1aOf(v.data) };
  return v;
}

/** The pixels a painter asks for and puts back. */
interface Image {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

function isImage(v: unknown): v is Image {
  return typeof v === "object" && v !== null && "data" in v && v.data instanceof Uint8ClampedArray;
}

/** What a canvas answers when a text is measured: the font it measured in, and the width. */
interface Measured {
  font: string;
  width: number;
}

/**
 * A canvas that keeps a log of what is done to its context, as the recorder of
 * the fixtures does, and answers `measureText` with what `measure` gives for
 * the text and the font set at that moment.
 */
function recordingSurface(
  width: number,
  height: number,
  measure: (text: string, font: string) => Measured,
): { surface: Surface; log: Entry[] } {
  const log: Entry[] = [];
  const set: Record<string, unknown> = { font: "10px sans-serif" };
  const ctx = new Proxy({} as Ctx2D, {
    set(_target, property, value) {
      set[String(property)] = value;
      log.push([`=${String(property)}`, encode(value)]);
      return true;
    },
    get(_target, property) {
      const name = String(property);
      if (name in set) return set[name];
      return (...args: unknown[]) => {
        const entry: Entry = [name, ...args.map(encode)];
        log.push(entry);
        if (name === "createImageData") {
          const w = Number(args[0]);
          const h = Number(args[1]);
          const made: Image = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
          entry.push(encode(made));
          return made;
        }
        if (name === "measureText") {
          const measured = measure(String(args[0]), String(set.font));
          entry.push(measured);
          return { width: measured.width };
        }
        return undefined;
      };
    },
  });
  const surface: Surface = {
    width,
    height,
    ctx,
    resize: () => {
      throw new Error("the simulated screen is never resized");
    },
  };
  return { surface, log };
}

/** The size of the canvas `sim` in the page's markup. */
const SIM_WIDTH = 360;
const SIM_HEIGHT = 400;

/**
 * The height of the stand-in canvas: a tenth of the page's, at its full width.
 * The earlier lines were run on a stand-in of this size too. Every pixel costs
 * some twenty reads of `Math`, which are slow where Jest runs a test, so only
 * the pictures that are compared with the browser's are drawn at full height.
 */
const STAND_IN_HEIGHT = 40;

/** The width the stand-in canvas gives each character of a text it measures. */
const CHAR_WIDTH = 7.224609375;

/** How the stand-in canvas measures a text. */
const standInMeasure = (text: string, font: string): Measured => ({
  font,
  width: text.length * CHAR_WIDTH,
});

/** What the painter draws for an input, on the stand-in canvas. */
function drawn(input: ReturnType<typeof inputOf>, height = STAND_IN_HEIGHT): Entry[] {
  const { surface, log } = recordingSurface(SIM_WIDTH, height, standInMeasure);
  paintSideScan(surface, input);
  return log;
}

/** A log as its number of entries and its digest. */
const logSum = (log: Entry[]): string => `${log.length}:${fnv1a(JSON.stringify(log))}`;

/** The texts a log writes, each with where it stands. */
const logTexts = (log: Entry[]): string[] =>
  log.filter((entry) => entry[0] === "fillText").map((entry) => entry.slice(1).join("@"));

// ---------------------------------------------------------------------------
// The first part: against the earlier lines run in Node
// ---------------------------------------------------------------------------

/** A message element without a message. */
const NO_ERR = "t: [hidden]";

describe("what the module names", () => {
  it("lists the elements the view writes and the canvas the painter draws", () => {
    expect(KEYS).toEqual([
      "bottom-tool",
      "susp-tool",
      "err-svg",
      "rel-svg",
      "rel-tab",
      "ss-serr",
      "ssR-err",
      "out-label",
      "out-x",
      "out-note",
      "compare",
      "c1",
      "c2",
      "sketch",
      "b-err",
      "b-res",
      "b-h",
      "b-x",
      "s-err",
      "s-res",
      "s-d",
      "s-a",
      "s-x",
      "sim-vals",
      "sim-cap",
      "ssb-back",
      "ssb-top",
      "ssb-res",
    ]);
    expect(new Set(KEYS).size).toBe(KEYS.length);
    expect(CANVAS).toBe("sim");
  });

  it("has the depths of the two error graphs (line 433)", () => {
    expect(ERR_DEPTHS).toEqual([1, 3, 5, 8, 10]);
  });
});

describe("the page as it starts", () => {
  const SECTION = ["bottom-tool", "susp-tool", "ss-serr"];

  it("writes all 28 elements", () => {
    const view = viewOf();
    expect(Object.keys(view).sort()).toEqual([...KEYS].sort());
    expect(toldOf(view, SECTION)).toEqual(["[shown]", "[hidden]", NO_ERR]);
    expect(digestOf(view)).toBe("5d08f898");
  });

  it("writes the same in sv-SE with decimal commas", () => {
    const view = viewOf({}, {}, "sv-SE");
    expect(Object.keys(view).sort()).toEqual([...KEYS].sort());
    expect(digestOf(view)).toBe("68164060");
  });

  it("writes the sketch of a target on the bottom, tag for tag (lines 298 to 323)", () => {
    expect(viewOf().sketch).toEqual({
      html: '<line x1="8" y1="14" x2="312" y2="14" stroke="var(--water)" stroke-width="1.2"/><rect x="8" y="146" width="304" height="6" fill="var(--ground)" opacity="0.6"/><line x1="8" y1="146" x2="312" y2="146" stroke="var(--muted)" stroke-width="1.2"/><line x1="24" y1="24" x2="24" y2="146" stroke="var(--muted)" stroke-width="1" stroke-dasharray="3 3"/><text x="30" y="88" font-family="var(--font-data)" font-size="11" fill="var(--muted)">H 10.0</text><line x1="24" y1="22" x2="238.7743001385408" y2="146" stroke="var(--accent)" stroke-width="2"/><line x1="24" y1="156" x2="238.7743001385408" y2="156" stroke="var(--fg)" stroke-width="1"/><circle cx="238.7743001385408" cy="146" r="4.5" fill="var(--accent)" stroke="var(--surface)" stroke-width="2"/><text x="131.3871500692704" y="170" text-anchor="middle" font-family="var(--font-data)" font-size="11" fill="var(--fg)">horizontal 17.3 m</text><text x="137.3871500692704" y="78" font-family="var(--font-data)" font-size="11" fill="var(--accent)">screen 20.0 m</text><circle cx="24" cy="22" r="4" fill="var(--fg)"/>',
    });
  });

  it("writes the sketch of a target in the water column, tag for tag", () => {
    expect(viewOf({ ssR: "9.9" }).sketch).toEqual({
      html: '<line x1="8" y1="14" x2="312" y2="14" stroke="var(--water)" stroke-width="1.2"/><rect x="8" y="146" width="304" height="6" fill="var(--ground)" opacity="0.6"/><line x1="8" y1="146" x2="312" y2="146" stroke="var(--muted)" stroke-width="1.2"/><line x1="24" y1="24" x2="24" y2="146" stroke="var(--muted)" stroke-width="1" stroke-dasharray="3 3"/><text x="30" y="88" font-family="var(--font-data)" font-size="11" fill="var(--muted)">H 10.0</text><path d="M 146.76 22 A 122.76 122.76 0 0 1 24 144.76" fill="none" stroke="var(--accent)" stroke-width="2" stroke-dasharray="5 4"/><text x="154.76" y="111.932" font-family="var(--font-data)" font-size="11" fill="var(--accent)">could be anywhere on this arc</text><circle cx="24" cy="22" r="4" fill="var(--fg)"/>',
    });
  });
});

describe("the reading of a screen distance (ssReading and drawSketch, lines 298 to 340)", () => {
  const READING = ["ssR-err", "out-label", "out-x", "out-note", "compare", "c1", "c2", "sketch"];
  const ON_BOTTOM = "t:Horizontal distance to target on the bottom";
  const IN_WATER = "t:Target is inside the water column band";
  const NOTE =
    't:It is closer than the bottom, so on a flat bottom it is off the bottom. Its depth and position can only be found from its shadow. Use "Suspended object" below. [shown]';
  const NO_READING = [
    "t:Enter the distance you read on the screen, 0 m or more. [shown]",
    "t:",
    "t:—",
    "[hidden]",
    "[hidden]",
    "t:—",
    "t:—",
    "h:",
  ];

  // what is tested, the fields changed, the locale, the eight elements, the digest of the whole view
  const cases: [string, RawFields, string, string[], string][] = [
    [
      "a target on the bottom",
      {},
      "en-US",
      [
        NO_ERR,
        ON_BOTTOM,
        "t:17.3 m",
        "[hidden]",
        "[shown]",
        "t:20.0 m (2.7 too far)",
        "t:10.0 m (7.3 too short)",
        "h:3d3a8280:1054 x:H 10.0|horizontal 17.3 m|screen 20.0 m",
      ],
      "5d08f898",
    ],
    [
      "the depth itself: the point under the boat",
      { ssR: "10" },
      "en-US",
      [
        NO_ERR,
        ON_BOTTOM,
        "t:0.00 m",
        "[hidden]",
        "[shown]",
        "t:10.0 m (10.0 too far)",
        "t:0.00 m (0.00 too short)",
        "h:d8adde3e:979 x:H 10.0|horizontal 0.00 m|screen 10.0 m",
      ],
      "49e58fe9",
    ],
    [
      "just under the depth: in the water column",
      { ssR: "9.9" },
      "en-US",
      [
        NO_ERR,
        IN_WATER,
        "t:—",
        NOTE,
        "[hidden]",
        NOT,
        NOT,
        "h:2d54fb8d:752 x:H 10.0|could be anywhere on this arc",
      ],
      "0abc946a",
    ],
    [
      "zero is a distance",
      { ssR: "0" },
      "en-US",
      [
        NO_ERR,
        IN_WATER,
        "t:—",
        NOTE,
        "[hidden]",
        NOT,
        NOT,
        "h:beac3cec:725 x:H 10.0|could be anywhere on this arc",
      ],
      "9b8d47b5",
    ],
    ["a negative distance: the message, no sketch", { ssR: "-1" }, "en-US", NO_READING, "536cc922"],
    ["a blank field: the message", { ssR: "" }, "en-US", NO_READING, "536cc922"],
    ["a text: the message", { ssR: "abc" }, "en-US", NO_READING, "536cc922"],
    [
      "a decimal comma",
      { ssR: "12,5" },
      "en-US",
      [
        NO_ERR,
        ON_BOTTOM,
        "t:7.5 m",
        "[hidden]",
        "[shown]",
        "t:12.5 m (5.0 too far)",
        "t:2.5 m (5.0 too short)",
        "h:f3afe775:985 x:H 10.0|horizontal 7.5 m|screen 12.5 m",
      ],
      "efa91c4d",
    ],
    [
      "a distance far out",
      { ssR: "1000" },
      "en-US",
      [
        NO_ERR,
        ON_BOTTOM,
        "t:999.9 m",
        "[hidden]",
        "[shown]",
        "t:1000.0 m (0.05 too far)",
        "t:990.0 m (9.9 too short)",
        "h:07beef87:1147 x:H 10.0|horizontal 999.9 m|screen 1000.0 m",
      ],
      "be1853b6",
    ],
    [
      "shallow water, a target in the water column",
      { dep: "0.4", ssR: "0.3" },
      "en-US",
      [
        NO_ERR,
        IN_WATER,
        "t:—",
        NOTE,
        "[hidden]",
        NOT,
        NOT,
        "h:def2fced:732 x:H 0.40|could be anywhere on this arc",
      ],
      "43ed7464",
    ],
    [
      "shallow water, a target on the bottom",
      { dep: "0.4", ssR: "0.45" },
      "en-US",
      [
        NO_ERR,
        ON_BOTTOM,
        "t:0.21 m",
        "[hidden]",
        "[shown]",
        "t:0.45 m (0.24 too far)",
        "t:0.05 m (0.16 too short)",
        "h:a780b8ec:1040 x:H 0.40|horizontal 0.21 m|screen 0.45 m",
      ],
      "ea310ccd",
    ],
    [
      "sv-SE, a target on the bottom",
      { ssR: "12,5" },
      "sv-SE",
      [
        NO_ERR,
        ON_BOTTOM,
        "t:7,5 m",
        "[hidden]",
        "[shown]",
        "t:12,5 m (5,0 too far)",
        "t:2,5 m (5,0 too short)",
        "h:11aaa597:985 x:H 10,0|horizontal 7,5 m|screen 12,5 m",
      ],
      "6bb18b4d",
    ],
    [
      "sv-SE, a target in the water column",
      { ssR: "9,9" },
      "sv-SE",
      [
        NO_ERR,
        IN_WATER,
        "t:—",
        NOTE,
        "[hidden]",
        NOT,
        NOT,
        "h:466e2e37:752 x:H 10,0|could be anywhere on this arc",
      ],
      "679b9658",
    ],
    [
      "a depth under 0.22 m: the sketch is drawn as for a distance of 0.5 m",
      { dep: "0.1", ssR: "0.05" },
      "en-US",
      [
        NO_ERR,
        IN_WATER,
        "t:—",
        NOTE,
        "[hidden]",
        NOT,
        NOT,
        "h:6839c73b:749 x:H 0.10|could be anywhere on this arc",
      ],
      "a0621c28",
    ],
    [
      "a depth of 2 cm: the text of the arc stays 8 above the bottom line",
      { dep: "0.02", ssR: "0.019" },
      "en-US",
      [
        NO_ERR,
        IN_WATER,
        "t:—",
        NOTE,
        "[hidden]",
        NOT,
        NOT,
        "h:9dae52d0:778 x:H 0.02|could be anywhere on this arc",
      ],
      "dfdc50af",
    ],
    [
      "values that are not round: the place on the bottom to the last digit",
      { dep: "0.5", ssR: "0.85" },
      "en-US",
      [
        NO_ERR,
        ON_BOTTOM,
        "t:0.69 m",
        "[hidden]",
        "[shown]",
        "t:0.85 m (0.16 too far)",
        "t:0.35 m (0.34 too short)",
        "h:f448b937:1059 x:H 0.50|horizontal 0.69 m|screen 0.85 m",
      ],
      "017de237",
    ],
  ];

  it.each(cases)("%s", (_what, fields, locale, expected, digest) => {
    const view = viewOf(fields, {}, locale);
    expect(toldOf(view, READING)).toEqual(expected);
    expect(digestOf(view)).toBe(digest);
  });

  it("takes a number field that is given as a text for no number", () => {
    const input = inputOf(fieldsOf(), uiOf(), "en-US");
    const view = sideScanView({ ...input, local: { ...input.local, ssR: "20" } });
    expect(toldOf(view, READING)).toEqual(NO_READING);
    expect(digestOf(view)).toBe("536cc922");
  });

  it("takes a number field that is not given for no number", () => {
    const input = inputOf(fieldsOf(), uiOf(), "en-US");
    const { ssR: _left, ...local } = input.local;
    expect(digestOf(sideScanView({ ...input, local }))).toBe("536cc922");
  });
});

/** What the simulated screen says under it without an object. */
const NO_OBJECT = "t:Fix the shadow values above to place the object. Range 25 m per side.";

/** The log of the simulated screen without an object, at the first depth, and its texts. */
const EMPTY_SCREEN = "78:6ebf3dfc";
const EMPTY_SCREEN_TEXTS = [
  "10@252@11",
  "10@108@11",
  "20@324@11",
  "20@36@11",
  "Port@4@34",
  "Stbd 25 m@356@34",
  "depth H 10.0 m@244@35",
];

describe("the two shadow tools (ssShadow, lines 341 to 353)", () => {
  const BOTTOM = ["b-err", "b-res", "b-h", "b-x"];
  const SUSPENDED = ["s-err", "s-res", "s-d", "s-a", "s-x"];
  const B_OK = [NO_ERR, "[shown]", "t:2.1 m", "t:17.3 m"];
  const S_OK = [NO_ERR, "[shown]", "t:5.0 m", "t:5.0 m", "t:5.0 m"];
  const bWrong = (message: string): string[] => [`t:${message} [shown]`, "[hidden]", NOT, NOT];
  const sWrong = (message: string): string[] => [...bWrong(message), NOT];
  const B_START =
    "The shadow start must be at or beyond the depth (10.0 m). A shadow always falls on the bottom.";
  const B_END = "The shadow end must be farther out than its start.";
  const S_RANGE = "Enter where the object is drawn, more than 0 m.";
  const S_SHADOW =
    "The shadow must be at or beyond the depth (10.0 m). A shadow always falls on the bottom.";
  const S_CLOSER = "The object must be drawn closer than its shadow.";
  const SUSP = { ssMode: "susp" };

  // what is tested, the fields changed, the view state changed, the bottom tool, the suspended tool, the digest
  const cases: [string, RawFields, Partial<UiState>, string[], string[], string][] = [
    ["both tools with their first values", {}, {}, B_OK, S_OK, "5d08f898"],
    ["a shadow start under the depth", { s1: "9.9" }, {}, bWrong(B_START), S_OK, "07628183"],
    ["a blank shadow start", { s1: "" }, {}, bWrong(B_START), S_OK, "07628183"],
    [
      "a shadow start at the depth: the object is under the boat",
      { s1: "10" },
      {},
      [NO_ERR, "[shown]", "t:10.0 m", "t:0.00 m"],
      S_OK,
      "3bc129d1",
    ],
    ["a shadow end at its start", { s2: "20" }, {}, bWrong(B_END), S_OK, "d8f435ee"],
    ["a blank shadow end", { s2: "" }, {}, bWrong(B_END), S_OK, "d8f435ee"],
    [
      "a shadow end just beyond its start",
      { s2: "20.1" },
      {},
      [NO_ERR, "[shown]", "t:0.07 m", "t:17.3 m"],
      S_OK,
      "f397ad99",
    ],
    [
      "start and end both wrong: the start is named",
      { s1: "5", s2: "4" },
      {},
      bWrong(B_START),
      S_OK,
      "07628183",
    ],
    ["an object drawn at 0", { ro: "0" }, SUSP, B_OK, sWrong(S_RANGE), "6aeddcff"],
    ["a blank object distance", { ro: "" }, SUSP, B_OK, sWrong(S_RANGE), "6aeddcff"],
    ["a negative object distance", { ro: "-1" }, SUSP, B_OK, sWrong(S_RANGE), "6aeddcff"],
    [
      "an object's shadow under the depth",
      { ro: "5", rs: "9.9" },
      SUSP,
      B_OK,
      sWrong(S_SHADOW),
      "0300a2bd",
    ],
    ["a blank object's shadow", { rs: "" }, SUSP, B_OK, sWrong(S_SHADOW), "0300a2bd"],
    [
      "an object's shadow at the depth: the object is under the boat",
      { ro: "5", rs: "10" },
      SUSP,
      B_OK,
      [NO_ERR, "[shown]", "t:5.0 m", "t:5.0 m", "t:0.00 m"],
      "e75b396d",
    ],
    [
      "an object as far out as its shadow",
      { ro: "14.1" },
      SUSP,
      B_OK,
      sWrong(S_CLOSER),
      "f63afbf2",
    ],
    ["an object beyond its shadow", { ro: "15" }, SUSP, B_OK, sWrong(S_CLOSER), "f63afbf2"],
    [
      "both tools wrong: each has its message",
      { s1: "5", ro: "0" },
      {},
      bWrong(B_START),
      sWrong(S_RANGE),
      "aea0172f",
    ],
    [
      "values that are not round: the height of the object on the bottom",
      { dep: "5", s1: "10", s2: "35" },
      {},
      [NO_ERR, "[shown]", "t:3.7 m", "t:8.7 m"],
      [NO_ERR, "[shown]", "t:2.5 m", "t:2.5 m", "t:6.6 m"],
      "489b07cc",
    ],
    [
      "values that are not round: the depth of the suspended object",
      { dep: "1.5", ro: "3.5", rs: "5" },
      SUSP,
      [NO_ERR, "[shown]", "t:0.25 m", "t:19.9 m"],
      [NO_ERR, "[shown]", "t:1.1 m", "t:0.45 m", "t:3.3 m"],
      "751b8a45",
    ],
  ];

  it.each(cases)("%s", (_what, fields, ui, bottom, suspended, digest) => {
    const view = viewOf(fields, ui);
    expect(toldOf(view, BOTTOM)).toEqual(bottom);
    expect(toldOf(view, SUSPENDED)).toEqual(suspended);
    expect(digestOf(view)).toBe(digest);
  });

  it("writes the depth in the messages as the locale writes it", () => {
    const view = viewOf({ dep: "7,5", s1: "7", rs: "7" }, {}, "sv-SE");
    expect(toldOf(view, BOTTOM)).toEqual(
      bWrong(
        "The shadow start must be at or beyond the depth (7,5 m). A shadow always falls on the bottom.",
      ),
    );
    expect(toldOf(view, SUSPENDED)).toEqual(
      sWrong(
        "The shadow must be at or beyond the depth (7,5 m). A shadow always falls on the bottom.",
      ),
    );
    expect(digestOf(view)).toBe("a1895ae0");
  });
});

describe("the simulated screen (drawSim, lines 354 to 431)", () => {
  const SIM = ["sim-vals", "sim-cap"];
  const SCREEN_TEXTS = [
    "10@240@11",
    "10@120@11",
    "20@300@11",
    "20@60@11",
    "Port@4@34",
    "Stbd 30 m@356@34",
    "depth H 10.0 m@232@35",
  ];
  const SUSPENDED_VALUES =
    "r:Depth under transducer (H)=10.0 m|Screen distance to object (slant)=7.1 m|True horizontal distance=5.0 m|Object depth below transducer=5.0 m|Height above bottom=5.0 m|Shadow on screen at=14.1 m [shown]";
  const SUSPENDED_SAYS =
    "t:Suspended object 5.0 m below the transducer, starboard side, passed and now halfway down. Range 20 m per side.";
  const SUSPENDED_SCREEN = "107:d9902aca";
  const SUSPENDED_TEXTS = [
    "5@225@11",
    "5@135@11",
    "10@270@11",
    "10@90@11",
    "15@315@11",
    "15@45@11",
    "Port@4@34",
    "Stbd 20 m@356@34",
    "depth H 10.0 m@262@35",
    "screen 7.1 m@227.34765625@-34",
  ];
  const BOTTOM_VALUES =
    "r:Depth under transducer (H)=10.0 m|Screen distance to object (slant)=20.0 m|True horizontal distance=17.3 m|Object depth (on the bottom)=10.0 m|Object height=2.1 m|Shadow ends on screen at=24.0 m [shown]";
  const BOTTOM_SAYS =
    "t:Object on the bottom, about 2.1 m tall, starboard side, passed and now halfway down. Range 30 m per side.";
  const BOTTOM_SCREEN = "97:b35ba39f";
  const BOTTOM_TEXTS = [...SCREEN_TEXTS, "screen 20.0 m@240@-34"];
  const SUSP = { ssMode: "susp" };

  // what is tested, the fields changed, the view state changed, the values and the line under
  // the screen, the log of the canvas, its texts, the digest of the whole view
  const cases: [string, RawFields, Partial<UiState>, string[], string, string[], string][] = [
    [
      "an object on the bottom",
      {},
      {},
      [BOTTOM_VALUES, BOTTOM_SAYS],
      BOTTOM_SCREEN,
      BOTTOM_TEXTS,
      "5d08f898",
    ],
    [
      "the bottom tool wrong: no object, the values hidden",
      { s1: "9.9" },
      {},
      ["[hidden]", NO_OBJECT],
      EMPTY_SCREEN,
      EMPTY_SCREEN_TEXTS,
      "07628183",
    ],
    [
      "a suspended object",
      {},
      SUSP,
      [SUSPENDED_VALUES, SUSPENDED_SAYS],
      SUSPENDED_SCREEN,
      SUSPENDED_TEXTS,
      "a9d9f66f",
    ],
    [
      "the suspended tool wrong: no object",
      { ro: "0" },
      SUSP,
      ["[hidden]", NO_OBJECT],
      EMPTY_SCREEN,
      EMPTY_SCREEN_TEXTS,
      "6aeddcff",
    ],
    [
      "the suspended tool chosen, the bottom tool wrong: the suspended object",
      { s1: "5" },
      SUSP,
      [SUSPENDED_VALUES, SUSPENDED_SAYS],
      SUSPENDED_SCREEN,
      SUSPENDED_TEXTS,
      "cd10e7b5",
    ],
    [
      "the bottom tool chosen, the suspended tool wrong: the object on the bottom",
      { ro: "0" },
      {},
      [BOTTOM_VALUES, BOTTOM_SAYS],
      BOTTOM_SCREEN,
      BOTTOM_TEXTS,
      "12f8c9e0",
    ],
    [
      "a tool that is neither: the suspended object, as the earlier page draws it",
      {},
      { ssMode: "neither" },
      [SUSPENDED_VALUES, SUSPENDED_SAYS],
      SUSPENDED_SCREEN,
      SUSPENDED_TEXTS,
      "1c957ea4",
    ],
    [
      "an object on the bottom under the boat",
      { s1: "10" },
      {},
      [
        "r:Depth under transducer (H)=10.0 m|Screen distance to object (slant)=10.0 m|True horizontal distance=0.00 m|Object depth (on the bottom)=10.0 m|Object height=10.0 m|Shadow ends on screen at=24.0 m [shown]",
        "t:Object on the bottom, about 10.0 m tall, starboard side, passed and now halfway down. Range 30 m per side.",
      ],
      "97:a2f052d9",
      [...SCREEN_TEXTS, "screen 10.0 m@230.9599609375@-34"],
      "3bc129d1",
    ],
    [
      "a suspended object under the boat",
      { ro: "5", rs: "10" },
      SUSP,
      [
        "r:Depth under transducer (H)=10.0 m|Screen distance to object (slant)=5.0 m|True horizontal distance=0.00 m|Object depth below transducer=5.0 m|Height above bottom=5.0 m|Shadow on screen at=10.0 m [shown]",
        "t:Suspended object 5.0 m below the transducer, starboard side, passed and now halfway down. Range 15 m per side.",
      ],
      "97:9141a45c",
      [
        "5@240@11",
        "5@120@11",
        "10@300@11",
        "10@60@11",
        "Port@4@34",
        "Stbd 15 m@356@34",
        "depth H 10.0 m@292@35",
        "screen 5.0 m@227.34765625@-34",
      ],
      "e75b396d",
    ],
    [
      "deeper water: a mark every 10 m",
      { dep: "30", s1: "40", s2: "45" },
      {},
      [
        "r:Depth under transducer (H)=30.0 m|Screen distance to object (slant)=40.0 m|True horizontal distance=26.5 m|Object depth (on the bottom)=30.0 m|Object height=6.3 m|Shadow ends on screen at=45.0 m [shown]",
        "t:Object on the bottom, about 6.3 m tall, starboard side, passed and now halfway down. Range 60 m per side.",
      ],
      "127:458d5c49",
      [
        "10@210@11",
        "10@150@11",
        "20@240@11",
        "20@120@11",
        "30@270@11",
        "30@90@11",
        "40@300@11",
        "40@60@11",
        "50@330@11",
        "50@30@11",
        "Port@4@34",
        "Stbd 60 m@356@34",
        "depth H 30.0 m@262@35",
        "screen 40.0 m@240@-34",
      ],
      "7bdf8dd6",
    ],
    [
      "very deep water: a mark every 25 m, no object",
      { dep: "100", ssR: "150" },
      {},
      ["[hidden]", "t:Fix the shadow values above to place the object. Range 250 m per side."],
      "148:f974657c",
      [
        "25@198@11",
        "25@162@11",
        "50@216@11",
        "50@144@11",
        "75@234@11",
        "75@126@11",
        "100@252@11",
        "100@108@11",
        "125@270@11",
        "125@90@11",
        "150@288@11",
        "150@72@11",
        "175@306@11",
        "175@54@11",
        "200@324@11",
        "200@36@11",
        "225@342@11",
        "225@18@11",
        "Port@4@34",
        "Stbd 250 m@356@34",
        "depth H 100.0 m@244@35",
      ],
      "5f81a921",
    ],
    [
      "shallow water: a mark every 5 m",
      { dep: "2", s1: "3", s2: "4" },
      {},
      [
        "r:Depth under transducer (H)=2.0 m|Screen distance to object (slant)=3.0 m|True horizontal distance=2.2 m|Object depth (on the bottom)=2.0 m|Object height=0.71 m|Shadow ends on screen at=4.0 m [shown]",
        "t:Object on the bottom, about 0.71 m tall, starboard side, passed and now halfway down. Range 10 m per side.",
      ],
      "87:74ccfa5f",
      [
        "5@270@11",
        "5@90@11",
        "Port@4@34",
        "Stbd 10 m@356@34",
        "depth H 2.0 m@208@35",
        "screen 3.0 m@227.34765625@-34",
      ],
      "855456eb",
    ],
    [
      "a long shadow: the range grows with it",
      { s1: "10", s2: "60" },
      {},
      [
        "r:Depth under transducer (H)=10.0 m|Screen distance to object (slant)=10.0 m|True horizontal distance=0.00 m|Object depth (on the bottom)=10.0 m|Object height=10.0 m|Shadow ends on screen at=60.0 m [shown]",
        "t:Object on the bottom, about 10.0 m tall, starboard side, passed and now halfway down. Range 80 m per side.",
      ],
      "107:615ccfc1",
      [
        "25@236.25@11",
        "25@123.75@11",
        "50@292.5@11",
        "50@67.5@11",
        "75@348.75@11",
        "75@11.25@11",
        "Port@4@34",
        "Stbd 80 m@356@34",
        "depth H 10.0 m@194.5@35",
        "screen 10.0 m@230.9599609375@-34",
      ],
      "5ddbc58c",
    ],
    [
      "a depth whose 1.4 times is just under a range step: that step",
      { dep: "10.5", s1: "10.5", s2: "11" },
      {},
      [
        "r:Depth under transducer (H)=10.5 m|Screen distance to object (slant)=10.5 m|True horizontal distance=0.00 m|Object depth (on the bottom)=10.5 m|Object height=10.5 m|Shadow ends on screen at=11.0 m [shown]",
        "t:Object on the bottom, about 10.5 m tall, starboard side, passed and now halfway down. Range 15 m per side.",
      ],
      "97:104bebb6",
      [
        "5@240@11",
        "5@120@11",
        "10@300@11",
        "10@60@11",
        "Port@4@34",
        "Stbd 15 m@356@34",
        "depth H 10.5 m@298@35",
        "screen 10.5 m@243@-34",
      ],
      "0d113617",
    ],
    [
      "a depth whose 1.4 times is just over a range step, with a near shadow: the next step",
      { dep: "11", s1: "11", s2: "11.5" },
      {},
      [
        "r:Depth under transducer (H)=11.0 m|Screen distance to object (slant)=11.0 m|True horizontal distance=0.00 m|Object depth (on the bottom)=11.0 m|Object height=11.0 m|Shadow ends on screen at=11.5 m [shown]",
        "t:Object on the bottom, about 11.0 m tall, starboard side, passed and now halfway down. Range 20 m per side.",
      ],
      "107:38e4f7a7",
      [
        "5@225@11",
        "5@135@11",
        "10@270@11",
        "10@90@11",
        "15@315@11",
        "15@45@11",
        "Port@4@34",
        "Stbd 20 m@356@34",
        "depth H 11.0 m@271@35",
        "screen 11.0 m@230.9599609375@-34",
      ],
      "59d4e33d",
    ],
    [
      "no object, a depth whose 2.5 times is just over a range step: the next step",
      { dep: "6.1", s1: "5" },
      {},
      ["[hidden]", "t:Fix the shadow values above to place the object. Range 20 m per side."],
      "88:4d6c96a9",
      [
        "5@225@11",
        "5@135@11",
        "10@270@11",
        "10@90@11",
        "15@315@11",
        "15@45@11",
        "Port@4@34",
        "Stbd 20 m@356@34",
        "depth H 6.1 m@226.9@35",
      ],
      "726a792b",
    ],
    [
      "a suspended object far out: its least height and the least widths of object and shadow",
      { ro: "20", rs: "40" },
      SUSP,
      [
        "r:Depth under transducer (H)=10.0 m|Screen distance to object (slant)=20.0 m|True horizontal distance=19.4 m|Object depth below transducer=5.0 m|Height above bottom=5.0 m|Shadow on screen at=40.0 m [shown]",
        "t:Suspended object 5.0 m below the transducer, starboard side, passed and now halfway down. Range 60 m per side.",
      ],
      "127:1d563744",
      [
        "10@210@11",
        "10@150@11",
        "20@240@11",
        "20@120@11",
        "30@270@11",
        "30@90@11",
        "40@300@11",
        "40@60@11",
        "50@330@11",
        "50@30@11",
        "Port@4@34",
        "Stbd 60 m@356@34",
        "depth H 10.0 m@202@35",
        "screen 20.0 m@230.9599609375@-34",
      ],
      "44220871",
    ],
    [
      "a suspended object next to the boat: it is drawn on the centre column too",
      { ro: "0.3" },
      SUSP,
      [
        "r:Depth under transducer (H)=10.0 m|Screen distance to object (slant)=0.30 m|True horizontal distance=0.21 m|Object depth below transducer=0.21 m|Height above bottom=9.8 m|Shadow on screen at=14.1 m [shown]",
        "t:Suspended object 0.21 m below the transducer, starboard side, passed and now halfway down. Range 20 m per side.",
      ],
      "107:6882b159",
      [
        "5@225@11",
        "5@135@11",
        "10@270@11",
        "10@90@11",
        "15@315@11",
        "15@45@11",
        "Port@4@34",
        "Stbd 20 m@356@34",
        "depth H 10.0 m@262@35",
        "screen 0.30 m@230.9599609375@-34",
      ],
      "8a47afda",
    ],
    [
      "values that are not round: the depth of the suspended object, in the values and in the line",
      { dep: "1.5", ro: "3.5", rs: "5" },
      SUSP,
      [
        "r:Depth under transducer (H)=1.5 m|Screen distance to object (slant)=3.5 m|True horizontal distance=3.3 m|Object depth below transducer=1.1 m|Height above bottom=0.45 m|Shadow on screen at=5.0 m [shown]",
        "t:Suspended object 1.1 m below the transducer, starboard side, passed and now halfway down. Range 10 m per side.",
      ],
      "87:106eb4ff",
      [
        "5@270@11",
        "5@90@11",
        "Port@4@34",
        "Stbd 10 m@356@34",
        "depth H 1.5 m@199@35",
        "screen 3.5 m@227.34765625@-34",
      ],
      "751b8a45",
    ],
    [
      "values that are not round: the height of the object on the bottom",
      { dep: "5", s1: "10", s2: "35" },
      {},
      [
        "r:Depth under transducer (H)=5.0 m|Screen distance to object (slant)=10.0 m|True horizontal distance=8.7 m|Object depth (on the bottom)=5.0 m|Object height=3.7 m|Shadow ends on screen at=35.0 m [shown]",
        "t:Object on the bottom, about 3.7 m tall, starboard side, passed and now halfway down. Range 50 m per side.",
      ],
      "117:58b2f661",
      [
        "10@216@11",
        "10@144@11",
        "20@252@11",
        "20@108@11",
        "30@288@11",
        "30@72@11",
        "40@324@11",
        "40@36@11",
        "Port@4@34",
        "Stbd 50 m@356@34",
        "depth H 5.0 m@190@35",
        "screen 10.0 m@230.9599609375@-34",
      ],
      "489b07cc",
    ],
    [
      "values that are not round: where the two depth lines stand",
      { dep: "2.3", s1: "2.99", s2: "6.67" },
      {},
      [
        "r:Depth under transducer (H)=2.3 m|Screen distance to object (slant)=3.0 m|True horizontal distance=1.9 m|Object depth (on the bottom)=2.3 m|Object height=1.6 m|Shadow ends on screen at=6.7 m [shown]",
        "t:Object on the bottom, about 1.6 m tall, starboard side, passed and now halfway down. Range 10 m per side.",
      ],
      "87:7db37393",
      [
        "5@270@11",
        "5@90@11",
        "Port@4@34",
        "Stbd 10 m@356@34",
        "depth H 2.3 m@213.4@35",
        "screen 3.0 m@227.34765625@-34",
      ],
      "b0d94050",
    ],
    [
      "values that are not round: the distance of each pixel from the boat",
      { dep: "20", ro: "14", rs: "30" },
      SUSP,
      [
        "r:Depth under transducer (H)=20.0 m|Screen distance to object (slant)=14.0 m|True horizontal distance=10.4 m|Object depth below transducer=9.3 m|Height above bottom=10.7 m|Shadow on screen at=30.0 m [shown]",
        "t:Suspended object 9.3 m below the transducer, starboard side, passed and now halfway down. Range 40 m per side.",
      ],
      "107:2b452315",
      [
        "10@225@11",
        "10@135@11",
        "20@270@11",
        "20@90@11",
        "30@315@11",
        "30@45@11",
        "Port@4@34",
        "Stbd 40 m@356@34",
        "depth H 20.0 m@262@35",
        "screen 14.0 m@230.9599609375@-34",
      ],
      "4b244262",
    ],
  ];

  it.each(cases)("%s", (_what, fields, ui, expected, screen, texts, digest) => {
    const input = inputOf(fieldsOf(fields), uiOf(ui), "en-US");
    const view = sideScanView(input);
    const log = drawn(input);
    expect(toldOf(view, SIM)).toEqual(expected);
    expect(logTexts(log)).toEqual(texts);
    expect(logSum(log)).toBe(screen);
    expect(digestOf(view)).toBe(digest);
  });

  it("draws the screen at the page's size as the earlier lines do, entry for entry", () => {
    const log = drawn(inputOf(fieldsOf(), uiOf(), "en-US"), SIM_HEIGHT);
    expect(logSum(log)).toBe("97:d02c40d5");
    expect(log.slice(0, 12)).toEqual([
      ["=fillStyle", "#0b0703"],
      ["fillRect", 0, 0, 360, 400],
      ["createImageData", 360, 400, { $: "ImageData", w: 360, h: 400, fnv1a: "9ae7a5c5" }],
      ["putImageData", { $: "ImageData", w: 360, h: 400, fnv1a: "d73bb1e4" }, 0, 0],
      ["=strokeStyle", "rgba(255,220,160,0.35)"],
      ["setLineDash", [4, 5]],
      ["=lineWidth", 1],
      ["beginPath"],
      ["moveTo", 180, 0],
      ["lineTo", 180, 400],
      ["stroke"],
      ["=font", `11px ${FONT_DATA}`],
    ]);
    expect(log.slice(-25)).toEqual([
      ["measureText", "depth H 10.0 m", { font: `12px ${FONT_DATA}`, width: 101.14453125 }],
      ["=fillStyle", "rgba(0,0,0,0.75)"],
      ["fillRect", 126.85546875, 22, 109.14453125, 17],
      ["=fillStyle", "#7fcbff"],
      ["=textAlign", "right"],
      ["fillText", "depth H 10.0 m", 232, 35],
      ["=strokeStyle", "#ffffff"],
      ["=fillStyle", "#ffffff"],
      ["=lineWidth", 1.5],
      ["beginPath"],
      ["moveTo", 180, 154],
      ["lineTo", 300, 154],
      ["moveTo", 180, 149],
      ["lineTo", 180, 159],
      ["moveTo", 300, 149],
      ["lineTo", 300, 159],
      ["moveTo", 300, 159],
      ["lineTo", 300, 188],
      ["stroke"],
      ["measureText", "screen 20.0 m", { font: `12px ${FONT_DATA}`, width: 93.919921875 }],
      ["=fillStyle", "rgba(0,0,0,0.65)"],
      ["fillRect", 189.0400390625, 134, 101.919921875, 16],
      ["=fillStyle", "#ffffff"],
      ["=textAlign", "center"],
      ["fillText", "screen 20.0 m", 240, 146],
    ]);
  });

  it("places the object's marker at cx + rObj / mpp, which a form with the same value in other order does not (legacy line 416)", () => {
    // dep 1.3, s1 1.69 and s2 3.77: the range is 10 m, so mpp is 10 / 180. The earlier lines
    // print 210.42000000000002 for the marker; `cx + (rObj * cx) / range` prints 210.42.
    const input = inputOf(fieldsOf({ dep: "1.3", s1: "1.69", s2: "3.77" }), uiOf(), "en-US");
    const log = drawn(input);
    expect(log.slice(-16, -6)).toEqual([
      ["beginPath"],
      ["moveTo", 180, -26],
      ["lineTo", 210.42000000000002, -26],
      ["moveTo", 180, -31],
      ["lineTo", 180, -21],
      ["moveTo", 210.42000000000002, -31],
      ["lineTo", 210.42000000000002, -21],
      ["moveTo", 210.42000000000002, -21],
      ["lineTo", 210.42000000000002, 8],
      ["stroke"],
    ]);
    expect(logTexts(log).slice(-1)).toEqual(["screen 1.7 m@227.34765625@-34"]);
    expect(logSum(log)).toBe("87:3fb0015f");
  });

  it("writes the texts of the screen as the locale writes them", () => {
    const input = inputOf(fieldsOf({ dep: "7,5" }), uiOf(SUSP), "sv-SE");
    const view = sideScanView(input);
    const log = drawn(input);
    expect(toldOf(view, SIM)).toEqual([
      "r:Depth under transducer (H)=7,5 m|Screen distance to object (slant)=7,1 m|True horizontal distance=6,0 m|Object depth below transducer=3,8 m|Height above bottom=3,7 m|Shadow on screen at=14,1 m [shown]",
      "t:Suspended object 3,8 m below the transducer, starboard side, passed and now halfway down. Range 20 m per side.",
    ]);
    expect(logTexts(log).slice(-2)).toEqual([
      "depth H 7,5 m@239.5@35",
      "screen 7,1 m@227.34765625@-34",
    ]);
    expect(logSum(log)).toBe("107:1eb0d03c");
    expect(digestOf(view)).toBe("c1c98601");
    expect(logSum(drawn(inputOf(fieldsOf(), uiOf(), "sv-SE")))).toBe("97:f1368f1b");
  });

  it("sets a font without a family when the style names none, as the earlier page does", () => {
    const input = inputOf(fieldsOf(), uiOf(), "en-US", {});
    const log = drawn(input);
    expect(log.filter((entry) => entry[0] === "=font")).toEqual([
      ["=font", "11px "],
      ["=font", "12px "],
    ]);
    expect(logSum(log)).toBe("97:3695de1f");
    expect(digestOf(sideScanView(input))).toBe("5d08f898");
  });

  it("clears the canvas and draws nothing while the depth is wrong, and the whole screen once it is right again", () => {
    const { surface, log } = recordingSurface(SIM_WIDTH, STAND_IN_HEIGHT, standInMeasure);
    paintSideScan(surface, inputOf(fieldsOf({ dep: "0" }), uiOf(), "en-US"));
    paintSideScan(surface, inputOf(fieldsOf({ dep: "" }), uiOf(), "en-US"));
    const clear = ["clearRect", 0, 0, SIM_WIDTH, STAND_IN_HEIGHT];
    expect(log).toEqual([clear, clear]);
    log.length = 0;
    paintSideScan(surface, inputOf(fieldsOf(), uiOf(), "en-US"));
    expect(logSum(log)).toBe(BOTTOM_SCREEN);
  });
});

describe("the error graph (drawErr, lines 434 to 463)", () => {
  const AXIS = "0|5|10|15|20|25|30|Distance on screen (m)|m";
  const none = { 1: false, 3: false, 5: false, 8: false, 10: false };

  // what is tested, the depths ticked, the graph, the digest of the whole view
  const cases: [string, Record<string, boolean>, string, string][] = [
    [
      "all five depths, with the two marks of 10 m",
      { 1: true, 3: true, 5: true, 8: true, 10: true },
      `h:e1962a3a:15667 x:0|2|4|6|8|10|${AXIS}|2.7|7.3`,
      "5d08f898",
    ],
    [
      "no depth: an empty graph up to 1 m",
      none,
      `h:937252e9:1667 x:0.0|0.5|1.0|${AXIS}`,
      "006ff62b",
    ],
    ["no entry at all: the same", {}, `h:937252e9:1667 x:0.0|0.5|1.0|${AXIS}`, "006ff62b"],
    ["1 m: steps of 0.5", { 1: true }, `h:8b8ea683:4506 x:0.0|0.5|1.0|${AXIS}`, "5d94fa39"],
    [
      "1 m and 3 m: steps of 1",
      { 1: true, 3: true },
      `h:8a3e566d:7480 x:0|1|2|3|${AXIS}`,
      "5d821ae7",
    ],
    ["5 m: steps of 1", { 5: true }, `h:2e7c3790:4887 x:0|1|2|3|4|5|${AXIS}`, "45ac54f2"],
    ["8 m: steps of 2", { 8: true }, `h:f880e44c:4292 x:0|2|4|6|8|${AXIS}`, "148b3cc4"],
    [
      "10 m alone: its two marks",
      { 10: true },
      `h:cc05ca4d:5069 x:0|2|4|6|8|10|${AXIS}|2.7|7.3`,
      "0e656ffd",
    ],
    [
      "all but 10 m: no marks",
      { 1: true, 3: true, 5: true, 8: true, 10: false },
      `h:761a1e78:12603 x:0|2|4|6|8|${AXIS}`,
      "844d57c8",
    ],
  ];

  it.each(cases)("%s", (_what, errOn, graph, digest) => {
    const view = viewOf({}, { errOn });
    expect(toldOf(view, ["err-svg"])).toEqual([graph]);
    expect(digestOf(view)).toBe(digest);
  });

  it("draws a depth whose saved choice is not `true` but counts as true", () => {
    // The saved state is JSON: it can hold a number where the type names true or false.
    const ui: UiState = { ...uiOf(), ...JSON.parse('{"errOn":{"5":1}}') };
    const view = sideScanView(inputOf(fieldsOf(), ui, "en-US"));
    expect(toldOf(view, ["err-svg"])).toEqual([`h:2e7c3790:4887 x:0|1|2|3|4|5|${AXIS}`]);
    expect(digestOf(view)).toBe("45ac54f2");
  });

  it("draws two lines for each depth ticked", () => {
    const paths = (errOn: Record<string, boolean>): number =>
      (viewOf({}, { errOn })["err-svg"]?.html ?? "").split("<path ").length - 1;
    expect(paths(none)).toBe(0);
    expect(paths({ 5: true })).toBe(2);
    expect(paths({ 1: true, 3: true, 5: true, 8: true, 10: true })).toBe(10);
  });

  it("writes the numbers of its axes and its two marks with the page's decimal separator", () => {
    const graph = (errOn: Record<string, boolean>, locale: string): string =>
      textsOf(viewOf({}, { errOn }, locale)["err-svg"]?.html ?? "").join("|");
    expect(graph({ 1: true }, "en-US")).toBe(`0.0|0.5|1.0|${AXIS}`);
    expect(graph({ 1: true }, "sv-SE")).toBe(`0,0|0,5|1,0|${AXIS}`);
    expect(graph({ 10: true }, "en-US")).toBe(`0|2|4|6|8|10|${AXIS}|2.7|7.3`);
    expect(graph({ 10: true }, "sv-SE")).toBe(`0|2|4|6|8|10|${AXIS}|2,7|7,3`);
    expect(digestOf(viewOf({}, { errOn: { 1: true } }, "sv-SE"))).toBe("7e8833c3");
    expect(digestOf(viewOf({}, { errOn: { 10: true } }, "sv-SE"))).toBe("8ba28ead");
  });

  it("writes the axis numbers of the graph in the digits of a locale that has its own", () => {
    const one = new Intl.NumberFormat("ar-EG", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
      useGrouping: false,
    });
    const texts = (errOn: Record<string, boolean>): string[] =>
      textsOf(viewOf({}, { errOn }, "ar-EG")["err-svg"]?.html ?? "");
    expect(texts({ 1: true }).slice(0, 3)).toEqual(["٠٫٠", "٠٫٥", "١٫٠"]);
    const marks = texts({ 10: true });
    expect(marks.slice(0, 6)).toEqual(["٠", "٢", "٤", "٦", "٨", "١٠"]);
    expect(marks.slice(-2)).toEqual([one.format(2.7), one.format(7.3)]);
    expect(marks.slice(-2)).toEqual(["٢٫٧", "٧٫٣"]);
  });
});

describe("the relative-error graph and its table (drawRel, lines 469 to 499)", () => {
  const REL = ["rel-svg", "rel-tab"];
  const SHARES = "Distance on screen (m)|10%|5%|2%|1%";
  const Y = "0%|5%|10%|15%|20%";
  const AT_5 = [
    `h:976b1ac5:8035 x:${Y}|0|10|20|30|40|50|${SHARES}`,
    "r:Depth 5.0 m=screen distance|Under 10% from=solid 12.0 m · dashed 47.6 m|Under 5% from=solid 16.4 m · dashed 97.6 m|Under 2% from=solid 25.4 m · dashed 247.5 m|Under 1% from=solid 35.6 m · dashed 497.5 m",
  ];
  const AT_8 = [
    `h:b4345f9b:8071 x:${Y}|0|10|20|30|40|50|60|70|${SHARES}`,
    "r:Depth 8.0 m=screen distance|Under 10% from=solid 19.2 m · dashed 76.2 m|Under 5% from=solid 26.2 m · dashed 156.1 m|Under 2% from=solid 40.6 m · dashed 396.0 m|Under 1% from=solid 57.0 m · dashed 796.0 m",
  ];

  // the depth chosen, as the saved state can hold it; the graph and the table; the digest of the whole view
  const cases: [string, unknown, string[], string][] = [
    [
      "1 m",
      1,
      [
        `h:1f0c0dad:9636 x:${Y}|0|5|10|15|20|25|30|${SHARES}`,
        "r:Depth 1.0 m=screen distance|Under 10% from=solid 2.4 m · dashed 9.5 m|Under 5% from=solid 3.3 m · dashed 19.5 m|Under 2% from=solid 5.1 m · dashed 49.5 m|Under 1% from=solid 7.1 m · dashed 99.5 m",
      ],
      "f2ec6b59",
    ],
    [
      "3 m",
      3,
      [
        `h:9de58b71:8204 x:${Y}|0|5|10|15|20|25|30|${SHARES}`,
        "r:Depth 3.0 m=screen distance|Under 10% from=solid 7.2 m · dashed 28.6 m|Under 5% from=solid 9.8 m · dashed 58.5 m|Under 2% from=solid 15.2 m · dashed 148.5 m|Under 1% from=solid 21.4 m · dashed 298.5 m",
      ],
      "5e433e3c",
    ],
    ["5 m", 5, AT_5, "5d08f898"],
    ["8 m", 8, AT_8, "050fda56"],
    [
      "10 m",
      10,
      [
        `h:4b953c76:8403 x:${Y}|0|10|20|30|40|50|60|70|80|90|${SHARES}`,
        "r:Depth 10.0 m=screen distance|Under 10% from=solid 24.0 m · dashed 95.3 m|Under 5% from=solid 32.8 m · dashed 195.1 m|Under 2% from=solid 50.7 m · dashed 495.1 m|Under 1% from=solid 71.2 m · dashed 995.0 m",
      ],
      "b59029fe",
    ],
    ["8 m saved as a text", "8", AT_8, "050fda56"],
    ["a depth that is not one of the five: 5 m", 7, AT_5, "5d08f898"],
    ["nothing saved: 5 m", null, AT_5, "5d08f898"],
    ["a text that is no number: 5 m", "deep", AT_5, "5d08f898"],
  ];

  it.each(cases)("%s", (_what, relDepth, expected, digest) => {
    // The saved state is JSON: it can hold what the type of the view state does not name.
    const ui: UiState = { ...uiOf(), ...JSON.parse(JSON.stringify({ relDepth })) };
    const view = sideScanView(inputOf(fieldsOf(), ui, "en-US"));
    expect(toldOf(view, REL)).toEqual(expected);
    expect(digestOf(view)).toBe(digest);
  });

  it("writes the table as the locale writes it, and the graph's numbers as they are", () => {
    const view = viewOf({}, { relDepth: 10 }, "sv-SE");
    expect(toldOf(view, REL)).toEqual([
      `h:4b953c76:8403 x:${Y}|0|10|20|30|40|50|60|70|80|90|${SHARES}`,
      "r:Depth 10,0 m=screen distance|Under 10% from=solid 24,0 m · dashed 95,3 m|Under 5% from=solid 32,8 m · dashed 195,1 m|Under 2% from=solid 50,7 m · dashed 495,1 m|Under 1% from=solid 71,2 m · dashed 995,0 m",
    ]);
    expect(digestOf(view)).toBe("2184686e");
  });

  describe("the numbers of the graph follow the locale's digits", () => {
    const graphTexts = (locale: string, relDepth = 5): string[] =>
      textsOf(viewOf({}, { relDepth }, locale)["rel-svg"]?.html ?? "");
    const CAPTION = "Distance on screen (m)";

    it("writes the axis numbers and the percentages of the marks in the digits of ar-EG", () => {
      expect(graphTexts("ar-EG")).toEqual([
        ...["٠%", "٥%", "١٠%", "١٥%", "٢٠%"],
        ...["٠", "١٠", "٢٠", "٣٠", "٤٠", "٥٠"],
        CAPTION,
        ...["١٠%", "٥%", "٢%", "١%"],
      ]);
      expect(graphTexts("ar-EG", 10).slice(5, 15)).toEqual([
        "٠",
        "١٠",
        "٢٠",
        "٣٠",
        "٤٠",
        "٥٠",
        "٦٠",
        "٧٠",
        "٨٠",
        "٩٠",
      ]);
    });

    it("writes the digits of the axes and of the marks as the formatter writes them", () => {
      const whole = new Intl.NumberFormat("ar-EG", {
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
        useGrouping: false,
      });
      const texts = graphTexts("ar-EG");
      expect(texts.slice(0, 5)).toEqual([0, 5, 10, 15, 20].map((v) => `${whole.format(v)}%`));
      expect(texts.slice(-4)).toEqual([10, 5, 2, 1].map((v) => `${whole.format(v)}%`));
      expect(texts.join("")).not.toMatch(/[0-9]/);
    });

    it("writes a mark's rounded percentage as a whole number, with no decimals", () => {
      const marks = graphTexts("ar-EG").slice(-4);
      expect(marks.every((mark) => /^[٠-٩]+%$/.test(mark))).toBe(true);
    });

    it('writes the N of the table\'s labels "Under N% from" in the digits of ar-EG, as the marks of the graph', () => {
      const labels = (locale: string): string[] =>
        [
          ...(viewOf({}, { relDepth: 5 }, locale)["rel-tab"]?.html ?? "").matchAll(
            /<dt>(Under [^<]*)<\/dt>/g,
          ),
        ].map((m) => m[1] ?? "");
      expect(labels("ar-EG")).toEqual([
        "Under ١٠% from",
        "Under ٥% from",
        "Under ٢% from",
        "Under ١% from",
      ]);
      expect(labels("en-US")).toEqual([
        "Under 10% from",
        "Under 5% from",
        "Under 2% from",
        "Under 1% from",
      ]);
      expect(labels("sv-SE")).toEqual(labels("en-US"));
    });

    it("writes sv-SE, whose digits are the ASCII ones, as en-US writes them", () => {
      expect(graphTexts("sv-SE")).toEqual(graphTexts("en-US"));
      expect(graphTexts("sv-SE")).toEqual([
        ...["0%", "5%", "10%", "15%", "20%"],
        ...["0", "10", "20", "30", "40", "50"],
        CAPTION,
        ...["10%", "5%", "2%", "1%"],
      ]);
    });

    it("leaves en-US as it was, the percent sign next to the number", () => {
      expect(graphTexts("en-US")).toEqual([
        ...["0%", "5%", "10%", "15%", "20%"],
        ...["0", "10", "20", "30", "40", "50"],
        CAPTION,
        ...["10%", "5%", "2%", "1%"],
      ]);
    });
  });
});

describe("the four functions of the relative-error graph (lines 464 to 467)", () => {
  const FUNCTIONS = { relSolid, relDash, solidAt, dashAt };

  // the function, its two arguments, what the earlier function gives
  const cases: [keyof typeof FUNCTIONS, number, number, number][] = [
    ["relSolid", 20, 10, 0.1547005383792514],
    ["relSolid", 12.5, 5, 0.09108945117996199],
    ["relSolid", 10, 10, Number.POSITIVE_INFINITY],
    ["relSolid", 5, 10, Number.NaN],
    ["relSolid", Number.NaN, 10, Number.NaN],
    ["relDash", 20, 10, 0.42264973081037427],
    ["relDash", 12.5, 5, 0.3453463292920228],
    ["relDash", 10, 10, Number.NaN],
    ["relDash", 5, 10, Number.NaN],
    ["relDash", Number.NaN, 10, Number.NaN],
    ["solidAt", 0.1, 5, 12.001983962979578],
    ["solidAt", 0.05, 5, 16.39824499830363],
    ["solidAt", 0.02, 5, 25.37344835035474],
    ["solidAt", 0.01, 5, 35.61995360085916],
    ["solidAt", 0.01, 10, 71.23990720171832],
    ["solidAt", 0.1, 1, 2.4003967925959153],
    ["solidAt", 0, 5, Number.POSITIVE_INFINITY],
    ["solidAt", -2, 5, Number.POSITIVE_INFINITY],
    ["solidAt", -1, 5, Number.NaN],
    ["solidAt", Number.NaN, 5, Number.NaN],
    ["solidAt", 0.1, 0, 0],
    ["dashAt", 0.1, 5, 47.63157894736842],
    ["dashAt", 0.05, 5, 97.56410256410251],
    ["dashAt", 0.02, 5, 247.52525252525245],
    ["dashAt", 0.01, 5, 497.51256281407075],
    ["dashAt", 0.01, 10, 995.0251256281415],
    ["dashAt", 0.1, 1, 9.526315789473687],
    ["dashAt", 0, 5, 5000000],
    ["dashAt", 1, 5, 5.000000500000001],
    ["dashAt", 2, 5, 5.000000500000001],
    ["dashAt", Number.NaN, 5, 5.000000500000001],
    ["dashAt", 0.1, 0, 0],
    // Values that are not round, where another order of the arithmetic gives other digits.
    ["relDash", 1.03, 1, 0.8784338652290337],
    ["relSolid", 1.03, 1, 3.1737706271365065],
    ["relDash", 7.3, 3, 0.3538763832242782],
    ["relSolid", 7.3, 3, 0.09690753545645792],
  ];

  it.each(cases)("%s(%d, %d) is %d", (name, a, b, expected) => {
    expect(FUNCTIONS[name](a, b)).toBe(expected);
  });
});

describe("the beam of the chosen frequency (ssBeam, lines 518 to 574)", () => {
  const BEAM = ["ssb-back", "ssb-top", "ssb-res"];
  const TOP = "↑ heading|port fan|starboard fan";
  const NO_GAP = "Blind gap under the boat=none, the fans reach straight down";
  const FIRST = [
    "h:a3483d2d:1251 x:port|starboard|0–38.7 m {viewBox=0 0 340 103}",
    `h:0c3cac34:5353 x:${TOP}|0|10|10|20|20|30|30|front-to-back ×9.3 to be visible`,
    `r:Frequency drawn=455 kHz CHIRP, 85° fan|Range used=40.0 m per side (maximum for this frequency 91.0 m)|${NO_GAP}|Bottom covered=77.5 m wide strip of bottom: from under the boat out to 38.7 m each side|Limited by=the range setting|Strip length at the outer edge=1.4 m front to back`,
  ];
  const SECOND = [
    "h:92c7435e:1140 x:port|starboard|0–7.3 m {viewBox=0 0 340 131}",
    `h:2265922b:5182 x:${TOP}|0|10|10|20|20|front-to-back ×12.9 to be visible`,
    `r:Frequency drawn=1075 kHz CHIRP, 36° fan, drawn 0.42× as wide and thick as the widest|Range used=40.0 m per side (maximum for this frequency 46.0 m)|${NO_GAP}|Bottom covered=14.5 m wide strip of bottom: from under the boat out to 7.3 m each side|Limited by=the upper edge of the fan meeting the bottom|Strip length at the outer edge=0.18 m front to back`,
  ];

  // what is tested, the fields changed, the frequency chosen, the transducer, the three elements, the digest
  const cases: [string, RawFields, unknown, string, string[], string][] = [
    ["the first frequency", {}, "0", "lowrance", FIRST, "5d08f898"],
    [
      "the second frequency: a narrower fan at the inner edge",
      {},
      "1",
      "lowrance",
      SECOND,
      "7b15a20d",
    ],
    ["the second frequency saved as a number", {}, 1, "lowrance", SECOND, "7b15a20d"],
    [
      "the second frequency aimed around the center line: a gap under the boat",
      { ssalign: "center" },
      "1",
      "lowrance",
      [
        "h:b05a45f7:1314 x:port|starboard|gap 9.1 m|4.6–17.7 m {viewBox=0 0 340 108}",
        `h:196520db:5417 x:${TOP}|0|10|10|20|20|30|30|front-to-back ×19.1 to be visible`,
        "r:Frequency drawn=1075 kHz CHIRP, 36° fan, drawn 0.42× as wide and thick as the widest|Range used=40.0 m per side (maximum for this frequency 46.0 m)|Blind gap under the boat=9.1 m wide|Bottom covered=2 × 13.1 m of bottom: from 4.6 to 17.7 m out each side, with a 9.1 m gap under the boat|Limited by=the upper edge of the fan meeting the bottom|Strip length at the outer edge=0.30 m front to back",
      ],
      "33888065",
    ],
    [
      "the widest fan aimed around the center line: as before",
      { ssalign: "center" },
      "0",
      "lowrance",
      FIRST,
      "5d08f898",
    ],
    ["a frequency that is not there: the first", {}, "7", "lowrance", FIRST, "5d08f898"],
    ["a frequency that is a text: the first", {}, "abc", "lowrance", FIRST, "5d08f898"],
    ["a negative frequency: the first", {}, "-1", "lowrance", FIRST, "5d08f898"],
    [
      "a frequency under 1 that is no whole number: the first",
      {},
      "0.5",
      "lowrance",
      FIRST,
      "5d08f898",
    ],
    [
      "a frequency between the two: the first, not the second",
      {},
      "1.5",
      "lowrance",
      FIRST,
      "5d08f898",
    ],
    [
      "a range beyond the frequency's greatest: the greatest is used",
      { ssr: "200" },
      "0",
      "lowrance",
      [
        "h:dce0d432:1160 x:port|starboard|0–90.4 m {viewBox=0 0 340 80}",
        `h:b1bdcecc:5353 x:${TOP}|0|25|25|50|50|75|75|front-to-back ×9.3 to be visible`,
        `r:Frequency drawn=455 kHz CHIRP, 85° fan|Range used=91.0 m per side (this frequency's maximum; your setting is 200.0 m)|${NO_GAP}|Bottom covered=180.9 m wide strip of bottom: from under the boat out to 90.4 m each side|Limited by=this frequency's maximum side range|Strip length at the outer edge=3.2 m front to back`,
      ],
      "789af480",
    ],
    [
      "a range shorter than the depth: the bottom is not reached",
      { ssr: "5" },
      "0",
      "lowrance",
      [
        "h:220540c1:1422 x:port|starboard {viewBox=0 0 340 223}",
        `h:435cadf9:2759 x:${TOP}|0|front-to-back ×9.3 to be visible`,
        `r:Frequency drawn=455 kHz CHIRP, 85° fan|Range used=5.0 m per side (maximum for this frequency 91.0 m)|${NO_GAP}|Bottom covered=none, the range doesn't reach the bottom`,
      ],
      "39620fd4",
    ],
    [
      "a range equal to the depth: the bottom under the boat, a strip 0 wide (the earlier page said none)",
      { ssr: "10" },
      "0",
      "lowrance",
      [
        "h:83b12b6a:1991 x:port|starboard|0–0.00 m {viewBox=0 0 340 223}",
        `h:b7cec004:4911 x:${TOP}|0|5|5|front-to-back ×9.3 to be visible`,
        `r:Frequency drawn=455 kHz CHIRP, 85° fan|Range used=10.0 m per side (maximum for this frequency 91.0 m)|${NO_GAP}|Bottom covered=0.00 m wide strip of bottom: from under the boat out to 0.00 m each side|Limited by=the range setting|Strip length at the outer edge=0.35 m front to back`,
      ],
      "1a09c30d",
    ],
    [
      "a range just beyond the depth: a mark every 5 m",
      { ssr: "12" },
      "0",
      "lowrance",
      [
        "h:d4d83ba9:1698 x:port|starboard|0–6.6 m {viewBox=0 0 340 196}",
        `h:6324e745:5142 x:${TOP}|0|5|5|10|10|front-to-back ×9.3 to be visible`,
        `r:Frequency drawn=455 kHz CHIRP, 85° fan|Range used=12.0 m per side (maximum for this frequency 91.0 m)|${NO_GAP}|Bottom covered=13.3 m wide strip of bottom: from under the boat out to 6.6 m each side|Limited by=the range setting|Strip length at the outer edge=0.42 m front to back`,
      ],
      "f04544bb",
    ],
    [
      "a transducer without a published range",
      {},
      "0",
      "other",
      [
        FIRST[0] ?? "",
        FIRST[1] ?? "",
        `r:Frequency drawn=Low, 85° fan|Range used=40.0 m per side (no published maximum)|${NO_GAP}|Bottom covered=77.5 m wide strip of bottom: from under the boat out to 38.7 m each side|Limited by=the range setting|Strip length at the outer edge=1.4 m front to back`,
      ],
      "336ef136",
    ],
    [
      "without a published range, far out: the fan's upper edge limits",
      { ssr: "300" },
      "0",
      "other",
      [
        "h:2b40a5a4:1149 x:port|starboard|0–114.3 m {viewBox=0 0 340 68}",
        `h:cd0a8e6b:7580 x:${TOP}|0|25|25|50|50|75|75|100|100|125|125|150|150|175|175|200|200|225|225|250|250|275|275|front-to-back ×9.3 to be visible`,
        `r:Frequency drawn=Low, 85° fan|Range used=300.0 m per side (no published maximum)|${NO_GAP}|Bottom covered=228.6 m wide strip of bottom: from under the boat out to 114.3 m each side|Limited by=the upper edge of the fan meeting the bottom|Strip length at the outer edge=4.0 m front to back`,
      ],
      "c8b0227c",
    ],
    [
      "an upper edge at the horizon: only the range limits",
      { sso: "0" },
      "0",
      "lowrance",
      [
        "h:522f1db4:1320 x:port|starboard|gap 1.7 m|0.87–38.7 m {viewBox=0 0 340 102}",
        `h:7b3bedef:5500 x:${TOP}|0|10|10|20|20|30|30|40|40|front-to-back ×9.3 to be visible`,
        "r:Frequency drawn=455 kHz CHIRP, 85° fan|Range used=40.0 m per side (maximum for this frequency 91.0 m)|Blind gap under the boat=1.7 m wide|Bottom covered=2 × 37.9 m of bottom: from 0.87 to 38.7 m out each side, with a 1.7 m gap under the boat|Limited by=the range setting|Strip length at the outer edge=1.4 m front to back",
      ],
      "b5770f6b",
    ],
    [
      "a fan that does not reach straight down: a gap",
      { sso: "20", side0: "60" },
      "0",
      "lowrance",
      [
        "h:285570ba:1304 x:port|starboard|gap 3.5 m|1.8–27.5 m {viewBox=0 0 340 105}",
        `h:c751c373:5373 x:${TOP}|0|10|10|20|20|30|30|front-to-back ×8.7 to be visible`,
        "r:Frequency drawn=455 kHz CHIRP, 60° fan|Range used=40.0 m per side (maximum for this frequency 91.0 m)|Blind gap under the boat=3.5 m wide|Bottom covered=2 × 25.7 m of bottom: from 1.8 to 27.5 m out each side, with a 3.5 m gap under the boat|Limited by=the upper edge of the fan meeting the bottom|Strip length at the outer edge=1.0 m front to back",
      ],
      "5616e9ce",
    ],
    [
      "a steep fan",
      { sso: "60", side0: "30", side1: "20" },
      "0",
      "lowrance",
      [
        "h:f519fdc4:1127 x:port|starboard|0–5.8 m {viewBox=0 0 340 142}",
        `h:f74a2d1c:5150 x:${TOP}|0|10|10|20|20|front-to-back ×4.7 to be visible`,
        `r:Frequency drawn=455 kHz CHIRP, 30° fan|Range used=40.0 m per side (maximum for this frequency 91.0 m)|${NO_GAP}|Bottom covered=11.5 m wide strip of bottom: from under the boat out to 5.8 m each side|Limited by=the upper edge of the fan meeting the bottom|Strip length at the outer edge=0.40 m front to back`,
      ],
      "e0079736",
    ],
    [
      "the third frequency of another transducer, a long range: a mark every 25 m",
      { ssr: "150" },
      "2",
      "hb_xm14hw",
      [
        "h:c29098e2:1133 x:port|starboard|0–143.0 m {viewBox=0 0 340 73}",
        `h:1cbfe5f2:5892 x:${TOP}|0|25|25|50|50|75|75|100|100|125|125|front-to-back ×9.3 to be visible`,
        `r:Frequency drawn=MEGA Imaging+, 86° fan|Range used=150.0 m per side (maximum for this frequency 152.0 m)|${NO_GAP}|Bottom covered=286.0 m wide strip of bottom: from under the boat out to 143.0 m each side|Limited by=the upper edge of the fan meeting the bottom|Strip length at the outer edge=5.0 m front to back`,
      ],
      "0638de6f",
    ],
    [
      "a thin fan: drawn much thicker to be seen",
      { sst: "0.1" },
      "0",
      "lowrance",
      [
        FIRST[0] ?? "",
        `h:d359b80f:5355 x:${TOP}|0|10|10|20|20|30|30|front-to-back ×185.5 to be visible`,
        `r:Frequency drawn=455 kHz CHIRP, 85° fan|Range used=40.0 m per side (maximum for this frequency 91.0 m)|${NO_GAP}|Bottom covered=77.5 m wide strip of bottom: from under the boat out to 38.7 m each side|Limited by=the range setting|Strip length at the outer edge=0.07 m front to back`,
      ],
      "431c15b3",
    ],
    [
      "a thick fan: drawn to scale",
      { sst: "29", dep: "30", ssr: "35" },
      "0",
      "lowrance",
      [
        "h:ff9ef518:1723 x:port|starboard|0–18.0 m {viewBox=0 0 340 200}",
        `h:39e57691:5554 x:${TOP}|0|10|10|20|20|30|30|to scale`,
        `r:Frequency drawn=455 kHz CHIRP, 85° fan|Range used=35.0 m per side (maximum for this frequency 91.0 m)|${NO_GAP}|Bottom covered=36.1 m wide strip of bottom: from under the boat out to 18.0 m each side|Limited by=the range setting|Strip length at the outer edge=18.1 m front to back`,
      ],
      "5f7bcad2",
    ],
    [
      "a fan that ends 1.5 cm from straight down: a gap, over the least of 5 mm",
      { sso: "4.9" },
      "0",
      "lowrance",
      [
        "h:0dd1254c:1416 x:port|starboard|gap 0.03 m|0.02–38.7 m {viewBox=0 0 340 103}",
        `h:9c5dfe74:5355 x:${TOP}|0|10|10|20|20|30|30|front-to-back ×9.3 to be visible`,
        "r:Frequency drawn=455 kHz CHIRP, 85° fan|Range used=40.0 m per side (maximum for this frequency 91.0 m)|Blind gap under the boat=0.03 m wide|Bottom covered=2 × 38.7 m of bottom: from 0.02 to 38.7 m out each side, with a 0.03 m gap under the boat|Limited by=the range setting|Strip length at the outer edge=1.4 m front to back",
      ],
      "c44e6a4b",
    ],
    [
      "a fan that ends 2 mm from straight down: no gap, under the least of 5 mm",
      { sso: "4.99" },
      "0",
      "lowrance",
      [
        "h:538e70cf:1274 x:port|starboard|0–38.7 m {viewBox=0 0 340 103}",
        `h:c6f779ed:5356 x:${TOP}|0|10|10|20|20|30|30|front-to-back ×9.3 to be visible`,
        `r:Frequency drawn=455 kHz CHIRP, 85° fan|Range used=40.0 m per side (maximum for this frequency 91.0 m)|${NO_GAP}|Bottom covered=77.5 m wide strip of bottom: from under the boat out to 38.7 m each side|Limited by=the range setting|Strip length at the outer edge=1.4 m front to back`,
      ],
      "e45266c9",
    ],
    [
      "a second fan within a thousandth of the widest: not said to be drawn narrower",
      { side1: "84.95" },
      "1",
      "lowrance",
      [
        "h:384e232c:1250 x:port|starboard|0–38.7 m {viewBox=0 0 340 103}",
        `h:5301bc0e:5355 x:${TOP}|0|10|10|20|20|30|30|front-to-back ×9.3 to be visible`,
        `r:Frequency drawn=1075 kHz CHIRP, 85° fan|Range used=40.0 m per side (maximum for this frequency 46.0 m)|${NO_GAP}|Bottom covered=77.5 m wide strip of bottom: from under the boat out to 38.7 m each side|Limited by=the range setting|Strip length at the outer edge=1.4 m front to back`,
      ],
      "d34c91fa",
    ],
    [
      "a second fan 0.94 times the widest: said to be drawn narrower",
      { side1: "80" },
      "1",
      "lowrance",
      [
        "h:dd81b8c1:1202 x:port|starboard|0–38.7 m {viewBox=0 0 340 103}",
        `h:1e394224:5349 x:${TOP}|0|10|10|20|20|30|30|front-to-back ×9.7 to be visible`,
        `r:Frequency drawn=1075 kHz CHIRP, 80° fan, drawn 0.94× as wide and thick as the widest|Range used=40.0 m per side (maximum for this frequency 46.0 m)|${NO_GAP}|Bottom covered=77.5 m wide strip of bottom: from under the boat out to 38.7 m each side|Limited by=the range setting|Strip length at the outer edge=1.3 m front to back`,
      ],
      "3ca78798",
    ],
    [
      "a fan drawn under 1.05 times thicker: to scale",
      { sst: "18" },
      "0",
      "lowrance",
      [
        FIRST[0] ?? "",
        `h:fd85b2d2:5329 x:${TOP}|0|10|10|20|20|30|30|to scale`,
        `r:Frequency drawn=455 kHz CHIRP, 85° fan|Range used=40.0 m per side (maximum for this frequency 91.0 m)|${NO_GAP}|Bottom covered=77.5 m wide strip of bottom: from under the boat out to 38.7 m each side|Limited by=the range setting|Strip length at the outer edge=12.7 m front to back`,
      ],
      "c024cec1",
    ],
    [
      "a fan drawn between 1.05 and 1.5 times thicker: said to be drawn 1 time thicker",
      { sst: "15" },
      "0",
      "lowrance",
      [
        FIRST[0] ?? "",
        `h:d637c0b5:5353 x:${TOP}|0|10|10|20|20|30|30|front-to-back ×1.2 to be visible`,
        `r:Frequency drawn=455 kHz CHIRP, 85° fan|Range used=40.0 m per side (maximum for this frequency 91.0 m)|${NO_GAP}|Bottom covered=77.5 m wide strip of bottom: from under the boat out to 38.7 m each side|Limited by=the range setting|Strip length at the outer edge=10.5 m front to back`,
      ],
      "f8e89e62",
    ],
    [
      "a range a tenth of a millimetre short of where the upper edge meets the bottom: the range limits",
      { sso: "20", side0: "60", ssr: "29.237950032388802" },
      "0",
      "lowrance",
      [
        "h:fb865a7b:1331 x:port|starboard|gap 3.5 m|1.8–27.5 m {viewBox=0 0 340 121}",
        `h:9fd78766:5083 x:${TOP}|0|10|10|20|20|front-to-back ×8.7 to be visible`,
        "r:Frequency drawn=455 kHz CHIRP, 60° fan|Range used=29.2 m per side (maximum for this frequency 91.0 m)|Blind gap under the boat=3.5 m wide|Bottom covered=2 × 25.7 m of bottom: from 1.8 to 27.5 m out each side, with a 3.5 m gap under the boat|Limited by=the range setting|Strip length at the outer edge=1.0 m front to back",
      ],
      "7996dce7",
    ],
    [
      "values that are not round: how far the range reaches along the bottom",
      { dep: "3.2", ssr: "55.5", sso: "3.3" },
      "0",
      "lowrance",
      [
        "h:bd69a3d0:1322 x:port|starboard|gap 0.19 m|0.09–55.4 m {viewBox=0 0 340 72}",
        `h:92760bc1:5882 x:${TOP}|0|10|10|20|20|30|30|40|40|50|50|front-to-back ×9.3 to be visible`,
        "r:Frequency drawn=455 kHz CHIRP, 85° fan|Range used=55.5 m per side (maximum for this frequency 91.0 m)|Blind gap under the boat=0.19 m wide|Bottom covered=2 × 55.3 m of bottom: from 0.09 to 55.4 m out each side, with a 0.19 m gap under the boat|Limited by=the range setting|Strip length at the outer edge=1.9 m front to back",
      ],
      "b7fe3a80",
    ],
    [
      "values that are not round: where the lower edge meets the bottom",
      { dep: "2.1", ssr: "91", sso: "12.5", side0: "70", sst: "1.7" },
      "0",
      "lowrance",
      [
        "h:67e95b05:1317 x:port|starboard|gap 0.55 m|0.28–9.5 m {viewBox=0 0 340 66}",
        `h:a54889ad:5446 x:${TOP}|0|25|25|50|50|75|75|front-to-back ×10.7 to be visible`,
        "r:Frequency drawn=455 kHz CHIRP, 70° fan|Range used=91.0 m per side (maximum for this frequency 91.0 m)|Blind gap under the boat=0.55 m wide|Bottom covered=2 × 9.2 m of bottom: from 0.28 to 9.5 m out each side, with a 0.55 m gap under the boat|Limited by=the upper edge of the fan meeting the bottom|Strip length at the outer edge=0.29 m front to back",
      ],
      "83b5605b",
    ],
    [
      "a depth of 21 m: how much thicker the top view is drawn",
      { dep: "21" },
      "0",
      "lowrance",
      [
        "h:d7a969eb:1422 x:port|starboard|0–34.0 m {viewBox=0 0 340 147}",
        `h:9b47942c:5361 x:${TOP}|0|10|10|20|20|30|30|front-to-back ×9.3 to be visible`,
        `r:Frequency drawn=455 kHz CHIRP, 85° fan|Range used=40.0 m per side (maximum for this frequency 91.0 m)|${NO_GAP}|Bottom covered=68.1 m wide strip of bottom: from under the boat out to 34.0 m each side|Limited by=the range setting|Strip length at the outer edge=1.4 m front to back`,
      ],
      "3036fc8c",
    ],
  ];

  it.each(cases)("%s", (_what, fields, ssf, first, expected, digest) => {
    // The saved state is JSON: it can hold a number where the type names a text.
    const ui: UiState = { ...uiOf(), ...JSON.parse(JSON.stringify({ ssf })) };
    const view = sideScanView(inputOf(fieldsOf(fields, first), ui, "en-US"));
    expect(toldOf(view, BEAM)).toEqual(expected);
    expect(digestOf(view)).toBe(digest);
  });

  it("draws the 800 kHz fan of each of two transducers that share it, at its own angle and range", () => {
    // The XM 9 HW and the XM 14 HW: 800 kHz to the side is 86° and 76 m on the first, 55° and 76 m on the second.
    const both = {
      "img-s": "hb_xm14hw",
      cone2: "42",
      cone3: "25",
      down3: "75",
      down4: "45",
      down5: "75",
      side3: "86",
      side4: "55",
      side5: "86",
    };
    const resOf = (ssf: string): string | undefined => {
      const view = sideScanView(inputOf(fieldsOf(both, "hb_xm9hw"), uiOf({ ssf }), "en-US"));
      return view["ssb-res"]?.html;
    };
    expect(resOf("1")).toContain("<dd>800 kHz (XM 9 HW), 86° fan</dd>");
    expect(resOf("1")).toContain("maximum for this frequency 76.0 m");
    expect(resOf("4")).toContain(
      "<dd>800 kHz (XM 14 HW), 55° fan, drawn 0.64× as wide and thick as the widest</dd>",
    );
    expect(resOf("4")).toContain("maximum for this frequency 76.0 m");
  });

  it("keeps a narrower fan at the inner edge on a page without the field that aims it", () => {
    const input = inputOf(fieldsOf(), uiOf({ ssf: "1" }), "en-US");
    const { ssalign: _left, ...local } = input.local;
    const view = sideScanView({ ...input, local });
    expect(toldOf(view, BEAM)).toEqual(SECOND);
    expect(digestOf(view)).toBe("7b15a20d");
  });

  it("writes the numbers as the locale writes them", () => {
    const view = viewOf({ sso: "20", side0: "60" }, { ssf: "1" }, "sv-SE");
    expect(toldOf(view, BEAM)).toEqual([
      "h:734b14ed:1310 x:port|starboard|gap 3,5 m|1,8–10,4 m {viewBox=0 0 340 118}",
      `h:3d004941:5181 x:${TOP}|0|10|10|20|20|front-to-back ×11,2 to be visible`,
      "r:Frequency drawn=1075 kHz CHIRP, 36° fan, drawn 0,60× as wide and thick as the widest|Range used=40,0 m per side (maximum for this frequency 46,0 m)|Blind gap under the boat=3,5 m wide|Bottom covered=2 × 8,6 m of bottom: from 1,8 to 10,4 m out each side, with a 3,5 m gap under the boat|Limited by=the upper edge of the fan meeting the bottom|Strip length at the outer edge=0,30 m front to back",
    ]);
    expect(digestOf(view)).toBe("2e3180b4");
  });

  it("names the frequencies the cases above rest on", () => {
    const sides = (first: string): [string, number, number | undefined][] =>
      combined(first, "").side.map((c) => [c.f, c.a, c.r]);
    expect(sides("lowrance")).toEqual([
      ["455 kHz CHIRP", 85, 91],
      ["1075 kHz CHIRP", 36, 46],
    ]);
    expect(sides("other")).toEqual([
      ["Low", 85, undefined],
      ["High", 55, undefined],
    ]);
    expect(sides("hb_xm14hw")[2]).toEqual(["MEGA Imaging+", 86, 152]);
  });

  it("fails as the earlier page does when the transducer has no side frequency", () => {
    const input = inputOf(fieldsOf(), uiOf(), "en-US");
    const settings = { ...input.settings, side: [], swmax: Number.NEGATIVE_INFINITY };
    expect(() => sideScanView({ ...input, settings })).toThrow(TypeError);
  });

  describe("a range equal to the depth", () => {
    const covered = (view: SectionView): string =>
      rows(view["ssb-res"]?.html ?? "")?.find((row) => row.startsWith("Bottom covered=")) ?? "";
    const rowOf = (view: SectionView, term: string): string =>
      rows(view["ssb-res"]?.html ?? "")?.find((row) => row.startsWith(`${term}=`)) ?? "";
    const written = (view: SectionView): string =>
      BEAM.map((key) => view[key]?.html ?? "").join("\n");

    it("covers the bottom under the boat where the fans reach straight down: a strip 0 wide", () => {
      const view = viewOf({ ssr: "10", ssR: "10" });
      expect(rowOf(view, "Blind gap under the boat")).toBe(
        "Blind gap under the boat=none, the fans reach straight down",
      );
      expect(covered(view)).toBe(
        "Bottom covered=0.00 m wide strip of bottom: from under the boat out to 0.00 m each side",
      );
      expect(rowOf(view, "Limited by")).toBe("Limited by=the range setting");
    });

    it("draws the bottom the range reaches, with finite numbers only", () => {
      const view = viewOf({ ssr: "10", ssR: "10" });
      const html = written(view);
      expect(html).not.toMatch(/NaN|Infinity/);
      // The label of the strip: from under the boat, out to 0.
      expect(textsOf(view["ssb-back"]?.html ?? "")).toContain("0–0.00 m");
    });

    it("agrees with the reading of a screen distance equal to the depth, which is on the bottom", () => {
      const view = viewOf({ ssr: "10", ssR: "10" });
      expect(view["out-label"]?.text).toBe("Horizontal distance to target on the bottom");
      expect(view["out-x"]?.text).toBe("0.00 m");
      expect(covered(view)).not.toContain("doesn't reach");
    });

    it("changes nothing a little under the depth (none) or a little over it (a strip)", () => {
      expect(covered(viewOf({ ssr: "9.99", ssR: "10" }))).toBe(
        "Bottom covered=none, the range doesn't reach the bottom",
      );
      expect(covered(viewOf({ ssr: "10.01", ssR: "10" }))).toBe(
        "Bottom covered=0.89 m wide strip of bottom: from under the boat out to 0.45 m each side",
      );
    });

    it("does not cover the bottom of a fan that leaves a gap under the boat", () => {
      const view = viewOf({ ssr: "10", ssR: "10", sso: "20", side0: "60" });
      expect(rowOf(view, "Blind gap under the boat")).toBe("Blind gap under the boat=3.5 m wide");
      expect(covered(view)).toBe("Bottom covered=none, the range doesn't reach the bottom");
      expect(written(view)).not.toMatch(/NaN|Infinity/);
    });
  });
});

describe("the section as a whole (renderSS, lines 576 to 584)", () => {
  const SECTION = ["bottom-tool", "susp-tool", "ss-serr"];
  const BEAM = ["ssb-back", "ssb-top", "ssb-res"];
  const BLANK = ["h:", "h:", "h:"];
  // the beam while the depth fails: emptied, its picture with the viewBox of the markup
  const NO_BEAM = ["h: {viewBox=0 0 340 200}", "h:", "h:"];
  const ALWAYS = ["bottom-tool", "susp-tool", "err-svg", "rel-svg", "rel-tab", "ss-serr"];
  const fix = (what: string): string[] => [
    "[shown]",
    "[hidden]",
    `t:Fix the ${what} in Settings. [shown]`,
  ];

  // The matrix of docs/SPEC.md 3.1: the field that fails, the message of the section, how many
  // elements are written, how the three elements of the beam are left, the digest of the whole view
  const cases: [string, RawFields, string, string[], number, string[], string][] = [
    ["a depth of 0", { dep: "0" }, "lowrance", fix("depth"), 28, NO_BEAM, "35bffa47"],
    ["a blank depth", { dep: "" }, "lowrance", fix("depth"), 28, NO_BEAM, "35bffa47"],
    ["a range of 0", { ssr: "0" }, "lowrance", fix("SideScan range"), 28, BLANK, "13ab6eda"],
    ["a fan of 0°", { side0: "0" }, "lowrance", fix("SideScan angles"), 28, BLANK, "79dfcbc5"],
    [
      "an upper edge that takes the fan past straight down",
      { sso: "6" },
      "lowrance",
      fix("SideScan angles"),
      28,
      BLANK,
      "79dfcbc5",
    ],
    [
      "a thickness of 30°",
      { sst: "30" },
      "lowrance",
      fix("SideScan angles"),
      28,
      BLANK,
      "79dfcbc5",
    ],
    [
      "range and angles both wrong: the range is named",
      { ssr: "0", side0: "0" },
      "lowrance",
      fix("SideScan range"),
      28,
      BLANK,
      "13ab6eda",
    ],
    [
      "depth and range both wrong: the depth is named",
      { dep: "0", ssr: "0" },
      "lowrance",
      fix("depth"),
      28,
      NO_BEAM,
      "35bffa47",
    ],
    [
      "a blank range, with the name another brand gives its side imaging",
      { ssr: "" },
      "hb_xm14hw",
      fix("Side Imaging range"),
      28,
      BLANK,
      "b4558307",
    ],
    [
      "a thickness of 0°, with that name",
      { sst: "0" },
      "hb_xm14hw",
      fix("Side Imaging angles"),
      28,
      BLANK,
      "0f757cce",
    ],
  ];

  it.each(cases)("%s", (_what, fields, first, section, written, beam, digest) => {
    const view = viewOf(fields, {}, "en-US", first);
    expect(toldOf(view, SECTION)).toEqual(section);
    expect(Object.keys(view)).toHaveLength(written);
    expect(toldOf(view, BEAM)).toEqual(beam);
    expect(digestOf(view)).toBe(digest);
  });

  it("writes the two graphs, the tools' state and the message as usual, and empties the rest, while the depth is wrong", () => {
    const view = viewOf({ dep: "0" });
    expect(Object.keys(view).sort()).toEqual([...KEYS].sort());
    const rest = Object.keys(view).filter((key) => !ALWAYS.includes(key));
    expect(Object.fromEntries(rest.map((key) => [key, toldOf(view, [key])[0]]))).toEqual({
      "ssR-err": "t: [hidden]",
      "out-label": "t:",
      "out-x": "t:—",
      "out-note": "[hidden]",
      compare: "[hidden]",
      c1: "t:—",
      c2: "t:—",
      sketch: "h:",
      "b-err": "t: [hidden]",
      "b-res": "[hidden]",
      "b-h": "t:—",
      "b-x": "t:—",
      "s-err": "t: [hidden]",
      "s-res": "[hidden]",
      "s-d": "t:—",
      "s-a": "t:—",
      "s-x": "t:—",
      "sim-vals": "[hidden]",
      "sim-cap": "t:",
      "ssb-back": "h: {viewBox=0 0 340 200}",
      "ssb-top": "h:",
      "ssb-res": "h:",
    });
    expect(toldOf(view, ["err-svg", "rel-svg"])).toEqual([
      "h:e1962a3a:15667 x:0|2|4|6|8|10|0|5|10|15|20|25|30|Distance on screen (m)|m|2.7|7.3",
      "h:976b1ac5:8035 x:0%|5%|10%|15%|20%|0|10|20|30|40|50|Distance on screen (m)|10%|5%|2%|1%",
    ]);
  });

  it("still writes the reading, the shadow tools and the screen while range or angles are wrong", () => {
    const wrong: RawFields[] = [{ ssr: "0" }, { side0: "0" }];
    for (const fields of wrong) {
      const input = inputOf(fieldsOf(fields), uiOf(), "en-US");
      const view = sideScanView(input);
      expect(toldOf(view, ["out-x", "c1", "b-h", "s-d", "sim-cap", "sketch"])).toEqual([
        "t:17.3 m",
        "t:20.0 m (2.7 too far)",
        "t:2.1 m",
        "t:5.0 m",
        "t:Object on the bottom, about 2.1 m tall, starboard side, passed and now halfway down. Range 30 m per side.",
        "h:3d3a8280:1054 x:H 10.0|horizontal 17.3 m|screen 20.0 m",
      ]);
      expect(logSum(drawn(input))).toBe("97:b35ba39f");
    }
  });

  it("shows the tool that is chosen, and neither for a choice that is no tool", () => {
    expect(toldOf(viewOf({}, { ssMode: "bottom" }), SECTION)).toEqual([
      "[shown]",
      "[hidden]",
      NO_ERR,
    ]);
    expect(toldOf(viewOf({}, { ssMode: "susp" }), SECTION)).toEqual([
      "[hidden]",
      "[shown]",
      NO_ERR,
    ]);
    expect(toldOf(viewOf({}, { ssMode: "neither" }), SECTION)).toEqual([
      "[hidden]",
      "[hidden]",
      NO_ERR,
    ]);
  });

  it("does not check range and angles when side imaging is not ticked, as Settings does not", () => {
    const range = viewOf({ "eq-ss": false, ssr: "0" });
    expect(toldOf(range, SECTION)).toEqual(["[shown]", "[hidden]", NO_ERR]);
    expect(toldOf(range, BEAM)).toEqual([
      "h:e0ce6e8e:1394 x:port|starboard {viewBox=0 0 340 62}",
      "h:7c44663b:2559 x:↑ heading|port fan|starboard fan|0|front-to-back ×∞ to be visible",
      "r:Frequency drawn=455 kHz CHIRP, 85° fan|Range used=0.00 m per side (maximum for this frequency 91.0 m)|Blind gap under the boat=none, the fans reach straight down|Bottom covered=none, the range doesn't reach the bottom",
    ]);
    expect(digestOf(range)).toBe("0d235437");
    const angles = viewOf({ "eq-ss": false, side0: "0" });
    expect(toldOf(angles, BEAM)).toEqual([
      "h:532247fd:740 x:port|starboard {viewBox=0 0 340 116}",
      "h:13df60b8:3307 x:↑ heading|port fan|starboard fan|0|10|10|20|20|30|30|front-to-back ×∞ to be visible",
      "r:Frequency drawn=455 kHz CHIRP, 0° fan, drawn 0.00× as wide and thick as the widest|Range used=40.0 m per side (maximum for this frequency 91.0 m)|Blind gap under the boat=23.0 m wide|Bottom covered=none, the range doesn't reach the bottom",
    ]);
    expect(digestOf(angles)).toBe("19af4237");
  });

  it("keeps nothing from one call to the next: a right depth after a wrong one gives the whole view", () => {
    expect(digestOf(viewOf({ dep: "0" }))).toBe("35bffa47");
    expect(digestOf(viewOf({ ssR: "-1" }))).toBe("536cc922");
    expect(digestOf(viewOf())).toBe("5d08f898");
  });

  it("does not change what it is given", () => {
    const input = inputOf(fieldsOf(), uiOf(), "en-US");
    const before = JSON.stringify([input.settings, input.eq, input.ui, input.names, input.local]);
    sideScanView(input);
    drawn(input);
    expect(JSON.stringify([input.settings, input.eq, input.ui, input.names, input.local])).toBe(
      before,
    );
  });
});

// ---------------------------------------------------------------------------
// The second part: the recorded page (fixtures/README.md)
// ---------------------------------------------------------------------------

// The project's TypeScript does not load the Node types (tsconfig `types`), so
// the two things this test needs from Node are described here.
declare const __dirname: string;
interface FileSystem {
  existsSync(path: string): boolean;
  readFileSync(path: string, encoding: "utf8"): string;
}
const { existsSync, readFileSync } = jest.requireActual<FileSystem>("node:fs");

const RECORDED = `${__dirname}/../fixtures/legacy`;

/** The section of the page SideScan is recorded in. */
const SECTION_FILE = "ss";

/** How the earlier page left one element. */
interface RecordedPatch {
  text?: string;
  html?: string;
  hidden?: boolean;
  attrs?: Record<string, string | null>;
}

/** What one task of the page did to a canvas: its log, or the earlier pass it equals. */
interface RecordedPass {
  by: string;
  log?: Entry[];
  repeats?: number;
}

interface RecordedCanvas {
  width: number;
  height: number;
  passes: RecordedPass[];
}

/** A value that is held in the same section of another scenario and scheme. */
interface Same {
  same: string;
}

/** What a recording started from, as far as this test reads it. */
interface RecordedScenario {
  name: string;
  locale: string;
  fields: Record<string, string | boolean>;
  ui: UiState;
  theme: Record<string, string>;
}

interface RecordedFile {
  scenario: RecordedScenario;
  patches: Record<string, RecordedPatch | Same>;
  canvases?: Record<string, RecordedCanvas | Same>;
}

interface RecordedIndex {
  schemes: string[];
  scenarios: { name: string; locale: string }[];
  omitted: Record<string, string>;
}

const files = new Map<string, unknown>();
function read<T>(path: string): T {
  if (!files.has(path)) files.set(path, JSON.parse(readFileSync(`${RECORDED}/${path}`, "utf8")));
  return files.get(path) as T;
}
const index = read<RecordedIndex>("index.json");

/** The section file of a scenario and scheme (`<scenario>/<scheme>`), or the file the index says it equals. */
function sectionFile(at: string): RecordedFile {
  let path = `${at}/${SECTION_FILE}.json`;
  for (let equal = index.omitted[path]; equal !== undefined; equal = index.omitted[path])
    path = equal;
  return read<RecordedFile>(path);
}

/** A value of a section file, read where a `same` says it is. */
function resolved<T extends object>(
  at: string,
  key: string,
  held: (file: RecordedFile) => T | Same | undefined,
): T | undefined {
  let value = held(sectionFile(at));
  for (let hops = 0; value !== undefined && "same" in value; hops += 1) {
    if (hops > 2) throw new Error(`${at}, ${key}: more than two "same" in a row`);
    value = held(sectionFile(value.same));
  }
  return value;
}

/** The patch of one element. */
const recorded = (at: string, key: string): RecordedPatch | undefined =>
  resolved<RecordedPatch>(at, key, (file) => file.patches[key]);

/** The log of one canvas. */
const recordedCanvas = (at: string, id: string): RecordedCanvas | undefined =>
  resolved<RecordedCanvas>(at, id, (file) => file.canvases?.[id]);

/** What a recording started from, read from a file of its own: one a section equals holds another scenario. */
function scenarioOf(name: string): RecordedScenario {
  const own = ["page", "set"]
    .map((section) => `${name}/light/${section}.json`)
    .find((path) => existsSync(`${RECORDED}/${path}`));
  if (own === undefined) throw new Error(`${name}: no file of its own to read the scenario from`);
  return plainFields(read<RecordedFile>(own).scenario);
}

/**
 * The texts that the earlier page read as numbers and this page does not
 * (decision of 2026-12-02: a field takes plain decimals only), with the plain
 * decimal of the same number. The recording `dep-exponent` typed two of them,
 * the depth `1e1` and the speed `0x2`. A check against the recording reads them
 * as the plain decimals, which is the page the recording shows; what the page
 * does with the typed texts is pinned in the rows of `settings.test.ts`.
 */
const PLAIN_OF_RECORDED: Readonly<Record<string, string>> = { "1e1": "10", "0x2": "2" };

/** A recorded scenario with the texts of `PLAIN_OF_RECORDED` written as their plain decimals. */
function plainFields<T extends { fields: Record<string, string | boolean> }>(scenario: T): T {
  const fields = Object.fromEntries(
    Object.entries(scenario.fields).map(([id, value]) => [
      id,
      typeof value === "string" ? (PLAIN_OF_RECORDED[value] ?? value) : value,
    ]),
  );
  return { ...scenario, fields };
}

/**
 * An html as the browser gives it back: the script writes an empty element as
 * `<line …/>`, and `innerHTML` reads it as `<line …></line>`.
 */
const asRead = (html: string): string =>
  html.replace(/<([a-z]+)((?:\s[^<>]*?)?)\/>/g, "<$1$2></$1>");

/** A text as `innerHTML` gives it back. */
const escaped = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * A patch of the view as the recorder holds it (fixtures/README.md): a content
 * that was written is held as text and as html, whichever way it was written;
 * and an attribute is held under the name the element has it by, in that
 * name's own case, with its value, so the `viewBox` the view sets on the SVG
 * chart is compared with the recorded one, name and value.
 */
function asRecorded(patch: ElementPatch): RecordedPatch {
  const out: RecordedPatch = {};
  if (patch.text !== undefined) {
    out.text = patch.text;
    out.html = escaped(patch.text);
  }
  if (patch.html !== undefined) {
    out.html = asRead(patch.html);
    out.text = out.html.replace(/<[^>]*>/g, "");
  }
  if (patch.hidden !== undefined) out.hidden = patch.hidden;
  if (patch.attrs !== undefined) out.attrs = { ...patch.attrs };
  return out;
}

/**
 * The recordings in which the label of the top view's fans is not the text the page writes now (decision of
 * 2026-12-02: a text states what its figure shows). The earlier page wrote the factor the fans are drawn thicker
 * by to a whole number, so that a factor of 1.05 to 1.5 read "1" and 9.3 read "9"; the page writes it to a tenth.
 * Each row is the factor the earlier page wrote, the factor written now, and the scenarios whose recording has it;
 * the recording is compared with that label as the page writes it, and nothing else of it differs.
 */
const FRONT_TO_BACK_NOW: readonly (readonly [string, string, readonly string[]])[] = [
  [
    "9",
    "9.3",
    [
      "all-open",
      "preset-lowrance-nose",
      "preset-hb-xm9hw",
      "preset-hb-xm14hw",
      "preset-hb-xm920",
      "preset-other",
      "second-lowrance-with-lowrance-nose",
      "second-lowrance-nose-with-lowrance",
      "second-hb-xm9hw-with-hb-xm14hw",
      "second-hb-xm14hw-with-hb-xm14cmsi",
      "second-hb-xm920-with-hb-xm9hw",
      "live-at2-single",
      "live-at2xl",
      "live-at2xl-single",
      "live-other",
      "live-lvs34",
      "live-ml2",
      "live-at2-with-other",
      "eq-ss",
      "eq-ss-ds",
      "eq-ss-2d",
      "eq-ss-ds-2d",
      "eq-ss-at",
      "eq-ss-ds-at",
      "eq-ss-2d-at",
      "speed-kmh",
      "dep-small",
      "dep-exponent",
      "sog-zero",
      "sog-small",
      "atr-zero",
      "atr-small",
      "zt-negative",
      "zt-zero",
      "cone-zero",
      "cone-120",
      "cone-edges",
      "down-zero",
      "down-150",
      "down-edges",
      "dst-zero",
      "dst-30",
      "dst-edge",
      "side-90",
      "align-center",
      "atw-zero",
      "atw-180",
      "atw-181",
      "att-zero",
      "att-90",
      "att-edge",
      "atsb-negative",
      "atsb-zero",
      "atsb-90",
      "atsb-edge",
      "atfa-negative",
      "atfa-zero",
      "atfa-90",
      "atfa-91",
      "off-2d-invalid",
      "off-ds-invalid",
      "off-at-invalid",
      "ss-read-negative",
      "ss-read-blank",
      "ss-read-zero",
      "ss-read-water",
      "ss-read-depth",
      "ss-shadow-start-short",
      "ss-shadow-start-depth",
      "ss-shadow-end-equal",
      "ss-shadow-end-just",
      "ss-object-zero",
      "ss-object-shadow-short",
      "ss-object-shadow-depth",
      "ss-object-not-closer",
      "ss-mode-suspended",
      "ss-error-depths",
      "ss-error-depths-none",
      "cards-closed",
      "saved-by-page",
    ],
  ],
  ["19", "18.6", ["ssr-small"]],
  ["13", "12.9", ["ss-frequency-2"]],
  ["9", "9,3", ["locale-sv-se", "locale-sv-se-defaults"]],
];

/** The recording of a scenario with the label of the top view's fans as written now, and the earlier label required to be there. */
function labelNow(name: string, was: Record<string, RecordedPatch>): Record<string, RecordedPatch> {
  const row = FRONT_TO_BACK_NOW.find(([, , names]) => names.includes(name));
  const top = was["ssb-top"];
  if (row === undefined || top === undefined) return was;
  const [before, after] = row;
  const label = (factor: string): string => `front-to-back ×${factor} to be visible`;
  const swap = (text: string | undefined): string | undefined => {
    expect(text).toContain(label(before));
    return text?.replace(label(before), label(after));
  };
  return { ...was, "ssb-top": { ...top, html: swap(top.html), text: swap(top.text) } };
}

/**
 * What a reading that fails writes beyond what the earlier page wrote (the decision of 2026-12-02: while a
 * message shows, nothing stale stands next to it). The earlier page left the heading and the two readings of
 * the list as they were; now the heading has no text and the two readings are dashes.
 */
const READING_BLANKED: Record<string, RecordedPatch> = {
  "out-label": { text: "", html: "" },
  c1: { text: "—", html: "—" },
  c2: { text: "—", html: "—" },
};

/**
 * What a depth that fails writes beyond what the earlier page wrote (the decision of 2026-12-02: while a message
 * shows, nothing stale stands next to it). The earlier page wrote the two graphs, the tools' state and the
 * message, and left the rest as it was; now the reading, the shadow tools, what stands under the simulated screen
 * and the beam are emptied, each as `DEPTH_BLANK` writes it. It is added to a recording whose message says the
 * depth.
 */
const DEPTH_BLANKED: Record<string, RecordedPatch> = {
  "ssR-err": { text: "", html: "", hidden: true },
  "out-label": { text: "", html: "" },
  "out-x": { text: "—", html: "—" },
  "out-note": { hidden: true },
  compare: { hidden: true },
  c1: { text: "—", html: "—" },
  c2: { text: "—", html: "—" },
  sketch: { text: "", html: "" },
  "b-err": { text: "", html: "", hidden: true },
  "b-res": { hidden: true },
  "b-h": { text: "—", html: "—" },
  "b-x": { text: "—", html: "—" },
  "s-err": { text: "", html: "", hidden: true },
  "s-res": { hidden: true },
  "s-d": { text: "—", html: "—" },
  "s-a": { text: "—", html: "—" },
  "s-x": { text: "—", html: "—" },
  "sim-vals": { hidden: true },
  "sim-cap": { text: "", html: "" },
  "ssb-back": { text: "", html: "", attrs: { viewBox: "0 0 340 200" } },
  "ssb-top": { text: "", html: "" },
  "ssb-res": { text: "", html: "" },
};

/** The message of the section for a depth that fails, as the earlier page worded it. */
const DEPTH_MESSAGE = "Fix the depth in Settings.";

/**
 * What the page writes differently from the earlier page in a locale with decimal commas (the decision of
 * 2026-12-02): the numbers of the error graph's axes and its two marks. The earlier page wrote them with a
 * decimal point (`toFixed`); this page writes them with the locale's separator. The recorded graph is
 * compared after its one-decimal numbers (a text of the graph that is a digit, a point and a digit) get the
 * comma; nothing else of the recording is changed.
 */
function inLocale(
  was: Record<string, RecordedPatch>,
  locale: string,
): Record<string, RecordedPatch> {
  const graph = was["err-svg"];
  if (locale !== "sv-SE" || graph?.html === undefined) return was;
  const html = graph.html.replace(/(>\d+)\.(\d<\/text>)/g, "$1,$2");
  return { ...was, "err-svg": { ...graph, html, text: html.replace(/<[^>]*>/g, "") } };
}

const SCENARIOS = index.scenarios.map((scenario) => scenario.name);
const PAIRS = SCENARIOS.flatMap((name) =>
  index.schemes.map((scheme): [string, string] => [name, scheme]),
);

/** Whether the earlier page rendered the section: it is open, and side imaging is ticked (line 1798). */
const isRendered = (scenario: RecordedScenario): boolean =>
  scenario.ui.open.ss === true && scenario.fields["eq-ss"] === true;

/** Whether the depth passes its check in Settings (line 253). */
const hasDepth = (scenario: RecordedScenario): boolean => num(String(scenario.fields.dep)) > 0;

/**
 * Everything the earlier lines of the simulated screen read (lines 354 to 421,
 * and the depth's check, line 253), as one text: the depth, the tool, the four
 * fields of the two tools, the locale and the font. The size of the canvas and
 * what it measures come from the recording of the canvas.
 *
 * Two tests use it together, because a picture at the page's size is slow to
 * draw here (see `STAND_IN_HEIGHT`). The first draws every recording on a
 * canvas `LOW_HEIGHT` high and requires the picture of the first recording
 * with the same text: so the painter reads nothing of its input but what is in
 * this text. The second can then draw the page-size picture once for each
 * text, and compares it with the recorded log of every recording that has
 * that text.
 */
const screenReads = ({ fields, ui, locale, theme }: RecordedScenario): string =>
  JSON.stringify([
    fields.dep,
    ui.ssMode,
    fields.s1,
    fields.s2,
    fields.ro,
    fields.rs,
    locale,
    theme["--font-data"],
  ]);

/** The height of the canvas on which every recording is drawn, in pixels. */
const LOW_HEIGHT = 8;

/** The low picture of the first recording with each text of `screenReads`, as `logSum` gives it. */
const lowPictures = new Map<string, string>();

/** The page-size pictures drawn so far, by the text of `screenReads`, the size and the widths measured. */
const pageSize = new Map<string, Entry[]>();

describe("against the recorded page", () => {
  it("reads every scenario, in light and dark, two of them in sv-SE", () => {
    expect(SCENARIOS).toHaveLength(168);
    expect(index.schemes).toEqual(["light", "dark"]);
    expect(
      index.scenarios.filter((scenario) => scenario.locale !== "en-US").map((s) => s.locale),
    ).toEqual(["sv-SE", "sv-SE"]);
  });

  it("has recordings with the section rendered and without, with the screen drawn and without", () => {
    const rendered = PAIRS.filter(([name]) => isRendered(scenarioOf(name)));
    const drawnOn = rendered.filter(([name]) => hasDepth(scenarioOf(name)));
    expect([PAIRS.length, rendered.length, drawnOn.length]).toEqual([336, 202, 194]);
  });

  it("has recordings of every message of the section, with the first brand's name, and of an emptied beam", () => {
    const seen = new Set<string>();
    for (const [name, scheme] of PAIRS) {
      for (const key of ["ss-serr", "ssR-err", "b-err", "s-err", "ssb-res"]) {
        const text = recorded(`${name}/${scheme}`, key)?.text;
        if (text !== undefined) seen.add(`${key}: ${text.replace(/\d.*$/, "…")}`);
      }
    }
    expect([...seen].sort()).toEqual([
      "b-err: ",
      "b-err: The shadow end must be farther out than its start.",
      "b-err: The shadow start must be at or beyond the depth (…",
      "s-err: ",
      "s-err: Enter where the object is drawn, more than …",
      "s-err: The object must be drawn closer than its shadow.",
      "s-err: The shadow must be at or beyond the depth (…",
      "ss-serr: ",
      "ss-serr: Fix the SideScan angles in Settings.",
      "ss-serr: Fix the SideScan range in Settings.",
      "ss-serr: Fix the depth in Settings.",
      "ssR-err: ",
      "ssR-err: Enter the distance you read on the screen, …",
      "ssb-res: ",
      "ssb-res: Frequency drawnLow, …",
      "ssb-res: Frequency drawn…",
    ]);
  });

  describe.each(PAIRS)("%s, %s", (name, scheme) => {
    const at = `${name}/${scheme}`;
    const scenario = scenarioOf(name);
    const input = inputOf(scenario.fields, scenario.ui, scenario.locale, scenario.theme, true);
    const was: Record<string, RecordedPatch> = {};
    for (const key of KEYS) {
      const patch = recorded(at, key);
      if (patch !== undefined) was[key] = patch;
    }
    const canvas = recordedCanvas(at, CANVAS);

    if (!isRendered(scenario)) {
      it("did not render the section: no element of KEYS was written and nothing was drawn", () => {
        expect(scenario.name).toBe(name);
        expect(Object.keys(was)).toEqual([]);
        expect(canvas).toBeUndefined();
      });
      return;
    }

    it("leaves the elements of KEYS as the earlier page left them, and writes no other", () => {
      expect(scenario.name).toBe(name);
      const view = sideScanView(input);
      const left: Record<string, RecordedPatch> = {};
      for (const [key, patch] of Object.entries(view)) left[key] = asRecorded(patch);
      // A reading that fails also blanks what the earlier page left standing (see `READING_BLANKED`).
      const earlier = labelNow(name, inLocale(was, scenario.locale));
      // A depth that fails empties what the earlier page left standing (see `DEPTH_BLANKED`).
      const depthFails = was["ss-serr"]?.text === DEPTH_MESSAGE;
      if (depthFails) {
        expect(Object.keys(earlier).filter((key) => key in DEPTH_BLANKED)).toEqual([]);
      }
      let expected = earlier;
      if (depthFails) expected = { ...earlier, ...DEPTH_BLANKED };
      else if (was["ssR-err"]?.hidden === false) expected = { ...earlier, ...READING_BLANKED };
      expect(Object.keys(left).sort()).toEqual(Object.keys(expected).sort());
      expect(left).toEqual(expected);
      expect(Object.keys(view).filter((key) => !(KEYS as readonly string[]).includes(key))).toEqual(
        [],
      );
    });

    if (!hasDepth(scenario)) {
      it("draws nothing on the screen, as the earlier page drew nothing, and clears the canvas", () => {
        expect(canvas).toBeUndefined();
        expect(drawn(input)).toEqual([["clearRect", 0, 0, SIM_WIDTH, STAND_IN_HEIGHT]]);
      });
      return;
    }

    const reads = screenReads(scenario);

    it("draws, on a low canvas, what it draws for every recording that gives the screen the same to read", () => {
      const own = logSum(drawn(input, LOW_HEIGHT));
      const first = lowPictures.get(reads) ?? own;
      lowPictures.set(reads, first);
      expect(own).toBe(first);
    });

    it("draws the screen as the earlier page drew it, entry for entry", () => {
      expect(canvas).toBeDefined();
      const passes = canvas?.passes ?? [];
      const logs = passes.flatMap((pass) => (pass.log === undefined ? [] : [pass.log]));
      expect(logs.length).toBeGreaterThan(0);
      for (const pass of passes) {
        // A pass without a log is one that equals an earlier pass, which has one.
        if (pass.log === undefined) expect(passes[pass.repeats ?? -1]?.log).toBeDefined();
      }
      for (const log of logs) {
        // The widths the browser measured, by text, so that no font of this machine is asked.
        const measured = new Map<string, Measured>();
        for (const entry of log) {
          if (entry[0] === "measureText") measured.set(String(entry[1]), entry[2] as Measured);
        }
        const size = [canvas?.width ?? 0, canvas?.height ?? 0] as const;
        const once = JSON.stringify([reads, size, [...measured]]);
        let painted = pageSize.get(once);
        if (painted === undefined) {
          const made = recordingSurface(
            size[0],
            size[1],
            (text) => measured.get(text) ?? { font: "not measured by the earlier page", width: 0 },
          );
          paintSideScan(made.surface, input);
          painted = made.log;
          pageSize.set(once, painted);
        }
        expect(painted).toEqual(log);
      }
    });
  });

  it("draws the page-size screen for 14 different sets of what the screen reads", () => {
    const sets = new Set(
      SCENARIOS.map(scenarioOf)
        .filter((scenario) => isRendered(scenario) && hasDepth(scenario))
        .map(screenReads),
    );
    expect(sets.size).toBe(14);
  });
});

// ---------------------------------------------------------------------------
// The label of the top view states the factor as it is (decision of 2026-12-02)
// ---------------------------------------------------------------------------

describe("the label of the top view states how much thicker the fans are drawn, as it is", () => {
  const labelOf = (view: SectionView): string => textsOf(view["ssb-top"]?.html ?? "").at(-1) ?? "";

  /**
   * How much thicker than the truth the fans are drawn, worked out here from the picture and from the
   * fields: the picture's reach of 40 m at the metres to a pixel its marks stand at, against 26 pixels.
   */
  const factorOf = (view: SectionView, sst: number, range = 40): number => {
    const html = view["ssb-top"]?.html ?? "";
    const ticks = [...html.matchAll(/<text x="([\d.]+)"[^>]*>10<\/text>/g)].map(([, x]) =>
      Number(x),
    );
    const centre = 170;
    const pixelsPerMetre = ((ticks.at(-1) ?? Number.NaN) - centre) / 10;
    return Math.max(1, 26 / (range * Math.tan((sst / 2) * (Math.PI / 180)) * pixelsPerMetre));
  };

  /** What the label should say of a factor: nothing under 1.05, a whole number where it rounds to one at a tenth, else a tenth. */
  const said = (ex: number, comma = false): string => {
    if (ex <= 1.05) return "to scale";
    const tenths = Math.round(ex * 10);
    const text = tenths % 10 === 0 ? String(tenths / 10) : (tenths / 10).toFixed(1);
    return `front-to-back ×${comma ? text.replace(".", ",") : text} to be visible`;
  };

  it.each(["1", "1.5", "5", "9.25", "10", "12", "14", "15", "16", "17", "17.5", "18", "25"])(
    "a fan thickness of %s degrees: the label says the factor the picture is drawn with",
    (sst) => {
      const view = viewOf({ sst });
      expect(labelOf(view)).toBe(said(factorOf(view, Number(sst))));
    },
  );

  it("says 1.3, not 1, where the fans are drawn 1.3 times as thick", () => {
    expect(labelOf(viewOf({ sst: "14" }))).toBe("front-to-back ×1.3 to be visible");
    expect(labelOf(viewOf({ sst: "15" }))).toBe("front-to-back ×1.2 to be visible");
    expect(labelOf(viewOf({ sst: "17" }))).toBe("front-to-back ×1.1 to be visible");
  });

  it("says a tenth where it is needed, and a whole number where it is one", () => {
    expect(labelOf(viewOf({ sst: "1" }))).toBe("front-to-back ×18.5 to be visible");
    expect(labelOf(viewOf({ sst: "5" }))).toBe("front-to-back ×3.7 to be visible");
    expect(labelOf(viewOf({ sst: "9.25" }))).toBe("front-to-back ×2 to be visible");
  });

  it("says to scale from a factor of 1.05 down", () => {
    expect(labelOf(viewOf({ sst: "18" }))).toBe("to scale");
    expect(labelOf(viewOf({ sst: "25" }))).toBe("to scale");
  });

  it("writes the page's comma in sv-SE", () => {
    const view = viewOf({ sst: "14" }, {}, "sv-SE");
    expect(labelOf(view)).toBe("front-to-back ×1,3 to be visible");
    expect(labelOf(viewOf({ sst: "9.25" }, {}, "sv-SE"))).toBe("front-to-back ×2 to be visible");
  });

  it("states the factor of the second frequency, whose fans are drawn thinner", () => {
    const view = viewOf({}, { ssf: "1" });
    // the second frequency's fan is 36/85 of the widest, so its thickness is that share of the setting
    expect(labelOf(view)).toBe(said(factorOf(view, THICKNESS.sst * (36 / 85), 40)));
  });
});

describe("the range of the simulated screen is written as it is (decision of 2026-12-04, apyr on 1-5)", () => {
  // The screen is drawn to a step of the page's list (15 m at the depth of 10 m), which is a
  // whole number of the shown unit, so the page never writes a range with decimals. These rows
  // give the view a formatter whose metres are the shown ones and half a metre: the range of a
  // step of 30 m is then 30.5 m, and a text that writes it to whole metres says 31 m.
  const scaled = { ...createFormatter("en-US"), metres: (shown: number) => shown + 0.5 };
  const withScaled = (over: RawFields = {}, ui: Partial<UiState> = {}) => ({
    ...inputOf(fieldsOf(over), uiOf(ui), "en-US"),
    fmt: scaled,
  });
  const caption = (over: RawFields = {}, ui: Partial<UiState> = {}): string =>
    sideScanView(withScaled(over, ui))["sim-cap"]?.text ?? "";

  it("writes the range of the sentence under an object on the bottom as it is: 30.5 m, not 31 m", () => {
    expect(caption()).toMatch(/Range 30\.5 m per side\.$/);
  });

  it("writes it in the sentence under a suspended object", () => {
    expect(caption({}, { ssMode: "susp" })).toMatch(/Range 20\.5 m per side\.$/);
  });

  it("writes it in the sentence that asks for the shadow values to be fixed", () => {
    expect(caption({ s1: "9.9" })).toBe(
      "Fix the shadow values above to place the object. Range 25.5 m per side.",
    );
  });

  it("writes it in the label at the lower corner of the screen", () => {
    const texts = logTexts(drawn(withScaled()));
    expect(texts).toContain("Stbd 30.5 m@356@34");
    expect(texts).not.toContain("Stbd 31 m@356@34");
  });

  it("writes the range of the page's steps, whole in metres and in feet, as before", () => {
    expect(sideScanView(inputOf(fieldsOf(), uiOf(), "en-US"))["sim-cap"]?.text).toMatch(
      /Range 30 m per side\.$/,
    );
    const feet = {
      ...inputOf(fieldsOf(), uiOf(), "en-US"),
      fmt: createFormatter("en-US", "imperial"),
    };
    expect(sideScanView(feet)["sim-cap"]?.text).toMatch(/Range (\d+) ft per side\.$/);
    expect(logTexts(drawn(feet)).some((t) => /^Stbd \d+ ft@356@34$/.test(t))).toBe(true);
  });
});
