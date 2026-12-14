/**
 * 2D and DownScan against the earlier page (legacy/src/p2.js, lines 586 to
 * 755), in two ways. The expected values of the first part were printed by
 * those lines themselves, run unchanged in Node against a stand-in for the
 * page's elements and for the two canvases, in en-US and in sv-SE. The second
 * part compares what the view writes and what the two painters draw with what
 * the earlier page wrote and drew when it was recorded in a browser
 * (`fixtures/legacy/`), in every scenario of the set.
 */
import {
  axes,
  CANVAS_2D,
  CANVAS_DS,
  coverageView,
  KEYS,
  paintScreen2d,
  paintScreenDs,
  stepOf,
} from "./coverage";
import { asEarlier } from "./earlier-wording";
import { createFormatter, NO_VALUE } from "./format";
import { equipment, hiddenFor, num, parseSettings } from "./settings";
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

// The earlier page named the two Other presets "Other (Garmin or anything else: enter your own)"
// and "Other (enter your own)"; the real registry names them apart, and `presets.test.ts` pins
// those names. It also noted that Garmin does not list ClearVü or SideVü beam angles on its
// product pages, as far as could be found; the real note says what Garmin publishes. The data
// below carries the earlier names and the earlier note.
jest.mock("./sources", () => {
  const real = jest.requireActual<typeof import("./sources")>("./sources");
  return {
    ...real,
    IMG_RATED: {
      ...real.IMG_RATED,
      other: {
        ...real.IMG_RATED.other,
        label: "Other (Garmin or anything else: enter your own)",
        note: "Example figures to replace with your transducer's. Garmin doesn't list ClearVü or SideVü beam angles on its product pages, as far as could be found.",
      },
    },
    LIVE_RATED: {
      ...real.LIVE_RATED,
      other: { ...real.LIVE_RATED.other, label: "Other (enter your own)" },
    },
  };
});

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
function fieldsOf(over: RawFields = {}, first = "lowrance", second = ""): RawFields {
  const p = combined(first, second);
  const l = livePreset("at2");
  const fields: Record<string, SavedValue> = {
    "img-p": first,
    "img-s": second,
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
    z: "8",
    x: "2",
    zf: "6",
    y: "0",
    scrT: "20",
  };
  for (const [i, c] of p.cone.entries()) fields[`cone${i}`] = String(c.a);
  for (const [i, c] of p.down.entries()) fields[`down${i}`] = String(c.a);
  for (const [i, c] of p.side.entries()) fields[`side${i}`] = String(c.a);
  return { ...fields, ...over };
}

/** The saved view state as the page starts with it, with some of it changed. */
const uiOf = (over: Partial<UiState> = {}): UiState => ({ ...UI_DEFAULTS, sub: {}, ...over });

/** A value of the saved view state that is not the text the page saves there. */
const saved = (value: unknown): string => value as string;

/** The number fields of the section's own, which the shell reads as `num()` does. */
const LOCAL_NUMBERS = ["z", "x", "zf", "y", "scrT"] as const;

/** The two choices of transducer, which the section reads for the note of its table. */
const LOCAL_CHOICES = ["img-p", "img-s"] as const;

/** The closing sentence of the note of two transducers with no frequency in common, and of two with one. */
const NOTE_ADDED = "Only the frequencies the second transducer adds are listed for it.";
const NOTE_SHARED =
  "Every frequency of the second transducer is listed for it, marked with its name. A frequency both transducers have is listed once for each, marked with the name of its transducer, with its own angle and range.";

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
 * What the view and the painters get for a page with the given fields and view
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
  for (const id of LOCAL_CHOICES) {
    const value = fields[id];
    if (typeof value === "string") local[id] = value;
  }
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

type Input = ReturnType<typeof inputOf>;

/** How a row differs from the page as it starts, besides its fields. */
interface Setup {
  /** The saved view state that is changed. */
  ui?: Partial<UiState>;
  /** The locale; en-US unless given. */
  locale?: string;
  /** The first and the second transducer. */
  first?: string;
  second?: string;
  /** The size of both canvases, in pixels; `STAND_IN` unless given. */
  size?: readonly [number, number];
  /** The custom properties of the page's style. */
  theme?: Readonly<Record<string, string>>;
}

/** The input of a row: the fields changed, and its setup. */
const inputFor = (over: RawFields = {}, setup: Setup = {}): Input =>
  inputOf(
    fieldsOf(over, setup.first ?? "lowrance", setup.second ?? ""),
    uiOf(setup.ui),
    setup.locale ?? "en-US",
    setup.theme ?? THEME,
  );

/** The view of the page as it starts, with some fields changed, and a setup. */
const viewOf = (over: RawFields = {}, setup: Setup = {}): SectionView =>
  coverageView(inputFor(over, setup));

/** The texts a picture shows, in the order they stand in its html. */
const textsOf = (html: string): string[] =>
  [...html.matchAll(/>([^<]*)<\/text>/g)].map(([, text]) => String(text));

/** From this length an html is told as its digest and length, with the texts it shows. */
const LONG = 160;

/**
 * What was written to one element, as one line: `t:` its text, `h:` its html
 * (a long one as its digest and length, and after `x:` the texts it shows),
 * whether it is hidden, and its attributes.
 */
function told(p: ElementPatch): string {
  const parts: string[] = [];
  if (p.text !== undefined) parts.push(`t:${p.text}`);
  if (p.html !== undefined) {
    if (p.html.length > LONG) {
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

/** The rows of a table, each as its cells with `|` between; a cell with a style of its own in brackets. */
const tableOf = (html: string): string[] =>
  [...html.matchAll(/<tr>(.*?)<\/tr>/g)].map(([, row]) =>
    [...String(row).matchAll(/<t[dh]([^>]*)>([^<]*)<\/t[dh]>/g)]
      .map(([, attrs, cell]) => (String(attrs).includes("style") ? `[${cell}]` : String(cell)))
      .join("|"),
  );

/**
 * The element that holds the message of the screen time, which the section
 * writes since the decision of 2026-12-02. While it is quiet it is left out of
 * `ownKeys` and of the digests, which were taken before it existed; a view
 * that shows its message has it in both.
 */
const SCREEN_TIME_ERR = "scr-err";
const isQuiet = (patch: ElementPatch | undefined): boolean =>
  patch?.text === "" && patch.hidden === true;

/** The elements a view writes, without the message of the screen time while it is quiet. */
const ownKeys = (view: SectionView): string[] =>
  Object.keys(view).filter((key) => key !== SCREEN_TIME_ERR || !isQuiet(view[key]));

/**
 * The digest of everything a view writes, in one fixed order, with three texts of the presets put
 * back as the earlier page wrote them (`earlier-wording.ts`): the digests of this file are the
 * earlier page's.
 */
function digestOf(view: SectionView): string {
  const ordered = ownKeys(view)
    .sort()
    .map((key) => [key, Object.entries(view[key] ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))]);
  return fnv1a(asEarlier(JSON.stringify(ordered)));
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
      throw new Error("the two screens are never resized");
    },
  };
  return { surface, log };
}

/** The two screens, by the equipment key of their sonar. */
type Kind = "2d" | "ds";

/** The painter of each screen. */
const PAINTERS = { "2d": paintScreen2d, ds: paintScreenDs } as const;

/** The size of the canvases `scr2d` and `scrds` in the page's markup. */
const PAGE_SIZE = [360, 230] as const;

/**
 * The size of the stand-in canvases: a fifth of the page's width, at its full
 * height. The earlier lines were run on stand-ins of this size too. A pixel
 * costs some ten calls of `Math`, which are slow where Jest runs a test, so
 * only a few pictures of the first part and the pictures that are compared
 * with the browser's are drawn at the page's width.
 */
const STAND_IN = [72, 230] as const;

/** The width the stand-in canvas gives each character of a text it measures. */
const CHAR_WIDTH = 6.6015625;

/** How the stand-in canvas measures a text. */
const standInMeasure = (text: string, font: string): Measured => ({
  font,
  width: text.length * CHAR_WIDTH,
});

/** What the painter of one screen draws for an input, on a stand-in canvas. */
function drawn(kind: Kind, input: Input, size: readonly [number, number] = STAND_IN): Entry[] {
  const { surface, log } = recordingSurface(size[0], size[1], standInMeasure);
  PAINTERS[kind](surface, input);
  return log;
}

/** A log as its number of entries and its digest. */
const logSum = (log: Entry[]): string => `${log.length}:${fnv1a(JSON.stringify(log))}`;

/** The texts a log writes, each with where it stands. */
const logTexts = (log: Entry[]): string[] =>
  log.filter((entry) => entry[0] === "fillText").map((entry) => entry.slice(1).join("@"));

/** The log of a screen on which nothing is drawn. */
const NOTHING = "0:741638a5";

/** The log of a screen that is cleared and nothing more: one `clearRect` over the whole canvas. */
const CLEARED = "1:4a1b4ae2";

/**
 * What every element but the message is while a check of Settings stops the section: a dash for a result, no
 * text for a note or a caption, no content for a picture, graph or table (a picture with the `viewBox` of the
 * markup), no message for the target and the fish, and the fish's block hidden.
 */
const BLANKED: Record<string, ElementPatch> = {
  ...Object.fromEntries(
    [
      "o-cone",
      "o-fan",
      "o-shown",
      "o-err",
      "o-ang",
      "o-in2d",
      "o-inds",
      "o-max2d",
      "o-maxds",
      "a-top",
      "a-end",
      "a-h",
      "a-len",
      "ds-len",
    ].map((id) => [id, { text: "—" }]),
  ),
  ...Object.fromEntries(["fq-note", "cap-2d", "cap-ds"].map((id) => [id, { text: "" }])),
  ...Object.fromEntries(["cov-graph", "fq-table", "off-graph"].map((id) => [id, { html: "" }])),
  "cov-svg": { html: "", attrs: { viewBox: "0 0 320 200" } },
  "off-err": { text: "", hidden: true },
  "arch-err": { text: "", hidden: true },
  "arch-res": { hidden: true },
  "scr-err": { text: "", hidden: true },
};

// ---------------------------------------------------------------------------
// The first part: against the earlier lines run in Node
// ---------------------------------------------------------------------------

/** A message element without a message. */
const NO_ERR = "t: [hidden]";

/**
 * A row of the view: what is tested, the fields changed, the setup, how many
 * elements the earlier lines write, and the digest of all they write.
 */
type ViewRow = [
  what: string,
  fields: RawFields,
  setup: Setup,
  written: number,
  digest: string,
  words?: readonly string[],
];

/**
 * The words the graph of a target off to the side has written since the decision of 2026-12-02
 * for what it leaves off: a text that ends "off the graph to the right".
 */
const WORDS_OFF = /<text [^>]*>[^<]*: off the graph to the right<\/text>/g;

/** The words of the 2D edge, of the DownScan edge and of the target's mark. */
const OFF_2D = "2D edge: off the graph to the right";
const OFF_DS = "DownScan edge: off the graph to the right";
const OFF_MARK = "Target mark: off the graph to the right";

/**
 * The view without those words and without the label of the graph, which the
 * earlier page never wrote (its markup gave the graph its label): what the
 * earlier lines wrote.
 */
function withoutWords(view: SectionView): SectionView {
  const graph = view["off-graph"];
  if (graph === undefined) return view;
  const { attrs: _label, ...rest } = graph;
  const bare =
    graph.html === undefined ? rest : { ...rest, html: graph.html.replace(WORDS_OFF, "") };
  return { ...view, "off-graph": bare };
}

/** The words of a view, each as the text of its element. */
const wordsOf = (view: SectionView): string[] =>
  [...(view["off-graph"]?.html ?? "").matchAll(WORDS_OFF)].map(([text]) =>
    String(text).replace(/^<text [^>]*>|<\/text>$/g, ""),
  );

/**
 * Requires of the view what the earlier lines gave for the row. A row that names `words` is one
 * whose graph leaves an edge or the target's mark off: the view is the earlier one with those
 * words added, and nothing else differs. A row without them has no words.
 */
function expectView([, fields, setup, written, digest, words = []]: ViewRow): void {
  const view = viewOf(fields, setup);
  expect(ownKeys(view)).toHaveLength(written);
  expect(wordsOf(view)).toEqual(words);
  expect(earlierDigest(view)).toBe(digest);
}

/** The digest of a view as the earlier lines wrote it, without the words and the label of the graph. */
const earlierDigest = (view: SectionView): string => digestOf(withoutWords(view));

/**
 * A row of the screens: what is tested, the fields changed, the setup, and the
 * log of the 2D screen and of the down imaging screen as `logSum` gives them.
 */
type ScreenRow = [what: string, fields: RawFields, setup: Setup, scr2d: string, scrds: string];

/** Requires of the two painters what the earlier lines gave for the row. */
function expectScreens([, fields, setup, scr2d, scrds]: ScreenRow): void {
  const input = inputFor(fields, setup);
  expect(logSum(drawn("2d", input, setup.size))).toBe(scr2d);
  expect(logSum(drawn("ds", input, setup.size))).toBe(scrds);
}

/** The setup of another brand, which calls its down imaging "Down Imaging". */
const OTHER_BRAND: Setup = { first: "hb_xm14hw" };

/** The setup of the locale with decimal commas. */
const SV: Setup = { locale: "sv-SE" };

/** The elements of a target off to the side, of a fish, and of what stands at the top. */
const OFF = ["off-err", "o-shown", "o-err", "o-ang", "o-in2d", "o-inds", "o-max2d", "o-maxds"];
const ARCH = ["arch-err", "arch-res", "a-top", "a-end", "a-h", "a-len", "ds-len"];
const TOP = ["o-cone", "o-fan", "cov-svg", "cap-2d", "cap-ds"];

/** The note of the first preset, without and with the sentence about a changed angle. */
const NOTE_START =
  "t:Lowrance Active Imaging HD 3-in-1 (Medium/High). Frequencies from Lowrance's product page for the Medium/High version: Medium and High CHIRP (83/200 kHz), DownScan 700/1200 kHz and SideScan 455/1075 kHz; the installation manual lists all four DownScan and SideScan frequencies as CHIRP. As far as could be found, Lowrance publishes no beam angles. 2D is a forum estimate; the DownScan angles are estimates scaled by wavelength from a dealer's 45° at 800 kHz (a figure identical to Humminbird's published Down Imaging one); SideScan 1075 kHz is 455 kHz scaled the same way.";
const NOTE_END = " Widths and edge errors are at your depth.";
const NOTE_CHANGED = " * your value, not the preset's.";

/** The graph of a target off to the side as the page starts, with the target's mark and without. */
const OFF_GRAPH =
  "h:42dee0b9:4366 x:0|5|10|15|20|25|30|0|5|10|15|20|25|30|35|40|Angle from straight down (°)|%|2D edge|DownScan edge";
const OFF_GRAPH_NO_MARK =
  "h:df4e1c24:4241 x:0|5|10|15|20|25|30|0|5|10|15|20|25|30|35|40|Angle from straight down (°)|%|2D edge|DownScan edge";

/**
 * The label the markup gives the graph (`index.html`): what it is, and never what it leaves off.
 * The view writes it with every graph, with the words of what the graph leaves off added.
 */
const GRAPH_LABEL =
  "How much too deep a target is drawn, in percent, versus its angle from straight down";

/** What `told` gives for the graph's html together with the label of the markup. */
const withLabel = (graph: string): string => `${graph} {aria-label=${GRAPH_LABEL}}`;

describe("what the module names", () => {
  it("lists the elements the view writes and the two canvases the painters draw", () => {
    expect(KEYS).toEqual([
      "vs-serr",
      "o-cone",
      "o-fan",
      "cov-svg",
      "cov-graph",
      "fq-table",
      "fq-note",
      "off-err",
      "o-shown",
      "o-err",
      "o-ang",
      "o-in2d",
      "o-inds",
      "o-max2d",
      "o-maxds",
      "off-graph",
      "arch-err",
      "arch-res",
      "a-top",
      "a-end",
      "a-h",
      "a-len",
      "ds-len",
      "cap-2d",
      "cap-ds",
      "scr-err",
    ]);
    expect(new Set(KEYS).size).toBe(KEYS.length);
    expect(CANVAS_2D).toBe("scr2d");
    expect(CANVAS_DS).toBe("scrds");
  });
});

describe("the page as it starts", () => {
  it("writes all 26 elements, each as the earlier lines write it, and the message of the screen time quiet", () => {
    const view = viewOf();
    expect(Object.keys(view).sort()).toEqual([...KEYS].sort());
    expect(toldOf(view, KEYS)).toEqual([
      NO_ERR,
      "t:9.3 m across",
      "t:9.5 m wide",
      "h:918e75e1:1616 x:2D 9.3 m|DownScan 9.5 m|10.0 m {viewBox=0 0 320 224}",
      "h:87c81ae3:3196 x:0|5|10|15|20|25|30|0|5|10|15|20|25|30|Depth (m)|m",
      "h:2bf32cee:883 x:",
      NOTE_START + NOTE_END,
      NO_ERR,
      "t:8.2 m",
      "t:0.25 m (3.1%)",
      "t:14°",
      "t:yes",
      "t:yes",
      "t:0.83 m (10.3%)",
      "t:0.86 m (10.8%)",
      withLabel(OFF_GRAPH),
      NO_ERR,
      "[shown]",
      "t:6.0 m",
      "t:6.6 m",
      "t:0.62 m",
      "t:5.4 s (5.6 m of travel)",
      "t:0.31 s (0.31 m of travel)",
      "t:2D sonar Medium CHIRP 83 kHz, 50° cone",
      "t:DownScan 700 kHz CHIRP, 51° fan, 3.0° thick",
      NO_ERR,
    ]);
    expect(earlierDigest(view)).toBe("e620c48a");
  });

  it("writes the picture from behind, tag for tag (drawCoverage, lines 600 to 622)", () => {
    expect(viewOf()["cov-svg"]).toEqual({
      attrs: { viewBox: "0 0 320 224" },
      html: '<line x1="8" y1="16" x2="312" y2="16" stroke="var(--water)" stroke-width="1.2"/><rect x="8" y="150" width="304" height="10" fill="var(--ground)" opacity="0.6"/><polygon points="160,22 98.9471318146355,150 221.0528681853645,150" fill="var(--cds)" fill-opacity="0.14" stroke="var(--cds)" stroke-width="1.5" stroke-dasharray="5 4"/><polygon points="160,22 100.31261975616017,150 219.6873802438398,150" fill="var(--c2d)" fill-opacity="0.18" stroke="var(--c2d)" stroke-width="1.5"/><line x1="8" y1="150" x2="312" y2="150" stroke="var(--muted)" stroke-width="1.2"/><circle cx="160" cy="22" r="4" fill="var(--fg)"/><line x1="100.31261975616017" x2="219.6873802438398" y1="172" y2="172" stroke="var(--c2d)" stroke-width="1.5"/><line x1="100.31261975616017" x2="100.31261975616017" y1="168" y2="176" stroke="var(--c2d)" stroke-width="1.5"/><line x1="219.6873802438398" x2="219.6873802438398" y1="168" y2="176" stroke="var(--c2d)" stroke-width="1.5"/><text x="160" y="188" text-anchor="middle" font-family="var(--font-data)" font-size="11" fill="var(--fg)">2D 9.3 m</text><line x1="98.9471318146355" x2="221.0528681853645" y1="200" y2="200" stroke="var(--cds)" stroke-width="1.5"/><line x1="98.9471318146355" x2="98.9471318146355" y1="196" y2="204" stroke="var(--cds)" stroke-width="1.5"/><line x1="221.0528681853645" x2="221.0528681853645" y1="196" y2="204" stroke="var(--cds)" stroke-width="1.5"/><text x="160" y="216" text-anchor="middle" font-family="var(--font-data)" font-size="11" fill="var(--fg)">DownScan 9.5 m</text><text x="168" y="86" font-family="var(--font-data)" font-size="11" fill="var(--muted)">10.0 m</text>',
    });
  });

  it("writes the table of frequencies, tag for tag (freqTable, lines 693 to 703)", () => {
    expect(viewOf()["fq-table"]).toEqual({
      html: '<tr><th>Freq</th><th>Use</th><th>Angle</th><th>Width on bottom</th><th>Edge err.</th></tr><tr><td class="n">83 kHz</td><td>2D Medium CHIRP</td><td class="n">50°</td><td class="n">9.3 m</td><td class="n">10.3%</td></tr><tr><td class="n">200 kHz</td><td>2D High CHIRP</td><td class="n">20°</td><td class="n">3.5 m</td><td class="n">1.5%</td></tr><tr><td class="n">700 kHz CHIRP</td><td>DownScan</td><td class="n">51°</td><td class="n">9.5 m</td><td class="n">10.8%</td></tr><tr><td class="n">1200 kHz CHIRP</td><td>DownScan</td><td class="n">30°</td><td class="n">5.4 m</td><td class="n">3.5%</td></tr><tr><td class="n">455 kHz CHIRP</td><td>SideScan, per side</td><td class="n">85°</td><td class="n">max 91 m out</td><td class="n">—</td></tr><tr><td class="n">1075 kHz CHIRP</td><td>SideScan, per side</td><td class="n">36°</td><td class="n">max 46 m out</td><td class="n">—</td></tr>',
    });
  });
});

describe("the section as a whole (renderVS, lines 706 to 710)", () => {
  const cases: ViewRow[] = [
    ["the page as it starts", {}, {}, 25, "e620c48a"],
    ["the page as it starts, in sv-SE", {}, SV, 25, "ba0e0d3a"],
    ["a depth of 0", { dep: "0" }, {}, 25, "35eb1115"],
    ["a blank depth", { dep: "" }, {}, 25, "35eb1115"],
    ["a negative depth", { dep: "-3" }, {}, 25, "35eb1115"],
    ["a cone of 0°", { cone0: "0" }, {}, 25, "29d2b2e2"],
    ["the second cone at 120°", { cone1: "120" }, {}, 25, "29d2b2e2"],
    ["a cone just under 120°", { cone0: "119.9" }, {}, 25, "348602d0", [OFF_2D]],
    ["a down fan of 150°", { down0: "150" }, {}, 25, "588705db"],
    ["a down fan just under 150°", { down1: "149.9" }, {}, 25, "f3d6a269"],
    ["a thickness of 0°", { dst: "0" }, {}, 25, "588705db"],
    ["a thickness of 30°", { dst: "30" }, {}, 25, "588705db"],
    ["a thickness just under 30°", { dst: "29.9" }, {}, 25, "1cdf7ae2"],
    ["a blank thickness", { dst: "" }, {}, 25, "588705db"],
    [
      "a down fan of 0°, with the name another brand gives its down imaging",
      { down0: "0" },
      OTHER_BRAND,
      25,
      "492548a6",
    ],
    ["depth and cone both wrong: the depth is named", { dep: "0", cone0: "0" }, {}, 25, "35eb1115"],
    [
      "cone and down fan both wrong: the 2D angles are named",
      { cone0: "0", down0: "0" },
      {},
      25,
      "29d2b2e2",
    ],
    [
      "a wrong cone without 2D ticked: no message, the cone's values are dashes",
      { "eq-2d": false, cone0: "" },
      {},
      25,
      "5a43bf5d",
    ],
    [
      "a wrong down fan without down imaging ticked: no message, the fan's values are dashes",
      { "eq-ds": false, down0: "", dst: "" },
      {},
      25,
      "5c0daa77",
    ],
    ["a cone of 200° without 2D ticked", { "eq-2d": false, cone0: "200" }, {}, 25, "5a43bf5d"],
    // The two rows with neither sonar ticked changed their digest when the width axis got a height
    // of its own (the earlier lines wrote `y1="NaN"` there; the page does not render the section so).
    ["neither 2D nor down imaging ticked", { "eq-2d": false, "eq-ds": false }, {}, 25, "a5c8cfe5"],
    [
      "neither ticked, and side imaging not either",
      { "eq-2d": false, "eq-ds": false, "eq-ss": false },
      {},
      25,
      "eba40f68",
    ],
    ["a wrong range of side imaging: not this section's", { ssr: "0" }, {}, 25, "e620c48a"],
  ];

  it.each(cases)("%s", (...row) => {
    expectView(row);
  });

  // The matrix of docs/SPEC.md 3.1 for the message of the section: the field that fails, the
  // setup, the message.
  const wrong: [string, RawFields, Setup, string][] = [
    ["a depth of 0", { dep: "0" }, {}, "Fix the depth in Settings."],
    ["a cone of 0°", { cone0: "0" }, {}, "Fix the 2D angles in Settings."],
    ["a down fan of 150°", { down0: "150" }, {}, "Fix the DownScan angles in Settings."],
    ["a thickness of 30°", { dst: "30" }, {}, "Fix the DownScan angles in Settings."],
    ["a blank side fan", { side0: "" }, {}, "Fix the SideScan angles in Settings."],
    ["a side fan of 0°", { side1: "0" }, {}, "Fix the SideScan angles in Settings."],
    ["a side fan of 200°", { side0: "200" }, {}, "Fix the SideScan angles in Settings."],
    ["an upper edge under 0°", { sso: "-1" }, {}, "Fix the SideScan angles in Settings."],
    [
      "the upper edge and the widest fan over 90° together",
      { sso: "5.01", side0: "85" },
      {},
      "Fix the SideScan angles in Settings.",
    ],
    [
      "a side fan of 0° of another brand",
      { side0: "0" },
      OTHER_BRAND,
      "Fix the Side Imaging angles in Settings.",
    ],
    [
      "a down fan of 0° of another brand",
      { down0: "0" },
      OTHER_BRAND,
      "Fix the Down Imaging angles in Settings.",
    ],
  ];

  it.each(wrong)(
    "writes the message with every other element blanked and clears both screens: %s",
    (_what, fields, setup, message) => {
      const input = inputFor(fields, setup);
      const view = coverageView(input);
      expect(Object.keys(view).sort()).toEqual([...KEYS].sort());
      expect(view["vs-serr"]).toEqual({ text: message, hidden: false });
      // The graph of the target also has the label of the markup, so that no words of an earlier
      // view stand over the empty graph; the earlier page never wrote it (`withoutWords`).
      expect(view["off-graph"]).toEqual({ html: "", attrs: { "aria-label": GRAPH_LABEL } });
      for (const key of KEYS.filter((k) => k !== "vs-serr")) {
        expect(withoutWords(view)[key]).toEqual(BLANKED[key]);
      }
      expect(logSum(drawn("2d", input))).toBe(CLEARED);
      expect(logSum(drawn("ds", input))).toBe(CLEARED);
    },
  );

  it("does not stop for the thickness of side imaging or for its range, which the section does not use", () => {
    const base = coverageView(inputFor({}, {}));
    expect(coverageView(inputFor({ sst: "0" }, {}))).toEqual(base);
    expect(coverageView(inputFor({ sst: "30" }, {}))).toEqual(base);
  });

  it("does not check the angles of side imaging when it is not ticked", () => {
    const base = coverageView(inputFor({ "eq-ss": false }, {}));
    expect(coverageView(inputFor({ "eq-ss": false, side0: "200", sso: "-1" }, {}))).toEqual(base);
  });

  // The rows of a sonar that is not ticked are hidden by the page; the angles of such a sonar are
  // not checked, so the section is not stopped, but a row that would hold a value worked out from
  // an angle Settings would refuse (no number, or outside the limits) holds a dash. The earlier
  // page wrote "— m across", "edge at —°" and "—° cone" there, and for an angle outside the limits
  // values like "136.6%" or "-66.1 s".
  it("does not check the angles of a sonar that is not ticked, and gives its rows a dash where the angle is one Settings would refuse", () => {
    const no2d = viewOf({ "eq-2d": false, cone0: "" });
    expect(toldOf(no2d, ["vs-serr", ...TOP])).toEqual([
      NO_ERR,
      "t:—",
      "t:9.5 m wide",
      "h:0e39cba0:1014 x:DownScan 9.5 m|10.0 m {viewBox=0 0 320 196}",
      "t:—",
      "t:DownScan 700 kHz CHIRP, 51° fan, 3.0° thick",
    ]);
    expect(toldOf(no2d, OFF)).toEqual([
      NO_ERR,
      "t:8.2 m",
      "t:0.25 m (3.1%)",
      "t:14°",
      "t:—",
      "t:yes",
      "t:—",
      "t:0.86 m (10.8%)",
    ]);
    expect(toldOf(no2d, ARCH)).toEqual([
      NO_ERR,
      "[shown]",
      "t:—",
      "t:—",
      "t:—",
      "t:—",
      "t:0.31 s (0.31 m of travel)",
    ]);
    const noDs = viewOf({ "eq-ds": false, down0: "", dst: "" });
    expect(toldOf(noDs, ["vs-serr", ...TOP])).toEqual([
      NO_ERR,
      "t:9.3 m across",
      "t:—",
      "h:ba4e808a:993 x:2D 9.3 m|10.0 m {viewBox=0 0 320 196}",
      "t:2D sonar Medium CHIRP 83 kHz, 50° cone",
      "t:—",
    ]);
    expect(toldOf(noDs, OFF).slice(-3)).toEqual(["t:—", "t:0.83 m (10.3%)", "t:—"]);
    expect(toldOf(noDs, ARCH).slice(-1)).toEqual(["t:—"]);
  });

  it("gives the rows of a sonar that is not ticked a dash for an angle outside the limits, and for a thickness outside them", () => {
    // 130° is over the limit of 120° for a 2D cone: the earlier page wrote "42.9 m across", "136.6%".
    const wide2d = viewOf({ "eq-2d": false, cone0: "130" });
    expect(toldOf(wide2d, ["vs-serr", "o-cone", "cap-2d"])).toEqual([NO_ERR, "t:—", "t:—"]);
    expect(toldOf(wide2d, ["o-in2d", "o-max2d"])).toEqual(["t:—", "t:—"]);
    expect(toldOf(wide2d, ARCH).slice(2, 6)).toEqual(["t:—", "t:—", "t:—", "t:—"]);
    // 200° of thickness is over the limit of 30° for a down imaging fan: the earlier page wrote "-66.1 s".
    const thick = viewOf({ "eq-ds": false, dst: "200" });
    expect(toldOf(thick, ["o-fan", "cap-ds", "o-inds", "o-maxds", "ds-len"])).toEqual([
      "t:—",
      "t:—",
      "t:—",
      "t:—",
      "t:—",
    ]);
    // 170° is over the limit of 150° for a down imaging fan: the earlier page wrote "228.6 m wide".
    expect(toldOf(viewOf({ "eq-ds": false, down0: "170" }), ["o-fan", "ds-len"])).toEqual([
      "t:—",
      "t:—",
    ]);
  });

  it("writes the values of a sonar that is not ticked as they are where its angles are ones Settings accepts, and leaves the other sonar's rows alone", () => {
    const no2d = viewOf({ "eq-2d": false });
    expect(toldOf(no2d, ["o-cone", "cap-2d", "o-in2d", "o-max2d"])).toEqual([
      "t:9.3 m across",
      "t:2D sonar Medium CHIRP 83 kHz, 50° cone",
      "t:yes",
      "t:0.83 m (10.3%)",
    ]);
    expect(toldOf(no2d, ARCH).slice(2)).toEqual([
      "t:6.0 m",
      "t:6.6 m",
      "t:0.62 m",
      "t:5.4 s (5.6 m of travel)",
      "t:0.31 s (0.31 m of travel)",
    ]);
    const noDs = viewOf({ "eq-ds": false });
    expect(toldOf(noDs, ["o-fan", "cap-ds", "o-inds", "o-maxds", "ds-len"])).toEqual([
      "t:9.5 m wide",
      "t:DownScan 700 kHz CHIRP, 51° fan, 3.0° thick",
      "t:yes",
      "t:0.86 m (10.8%)",
      "t:0.31 s (0.31 m of travel)",
    ]);
    // A bad angle of the sonar that is not ticked does not touch the rows of the one that is.
    const mixed = viewOf({ "eq-2d": false, cone0: "130" });
    expect(toldOf(mixed, ["o-fan", "cap-ds", "o-inds", "o-maxds", "ds-len"])).toEqual([
      "t:9.5 m wide",
      "t:DownScan 700 kHz CHIRP, 51° fan, 3.0° thick",
      "t:yes",
      "t:0.86 m (10.8%)",
      "t:0.31 s (0.31 m of travel)",
    ]);
  });

  it("keeps nothing from one call to the next: a right page after a wrong one gives the whole view", () => {
    expect(earlierDigest(viewOf({ dep: "0" }))).toBe("35eb1115");
    expect(earlierDigest(viewOf({ z: "0" }))).toBe("26aae4bf");
    expect(earlierDigest(viewOf({ zf: "0" }))).toBe("6d5a1c29");
    expect(earlierDigest(viewOf())).toBe("e620c48a");
  });

  it("does not change what it is given", () => {
    const input = inputFor();
    const before = JSON.stringify([input.settings, input.eq, input.ui, input.names, input.local]);
    coverageView(input);
    drawn("2d", input);
    drawn("ds", input);
    expect(JSON.stringify([input.settings, input.eq, input.ui, input.names, input.local])).toBe(
      before,
    );
  });

  it("takes a number field that is given as a text, or is not given, for no number", () => {
    // The digests are those of the blank field: a field the page does not have is no number
    // either (`num`, line 11).
    const blank: [string, string][] = [
      ["z", "26aae4bf"],
      ["x", "138b662f"],
      ["zf", "6d5a1c29"],
      ["y", "d93adcc6"],
      ["scrT", "7e310a22"],
    ];
    const input = inputFor();
    for (const [id, digest] of blank) {
      expect(earlierDigest(coverageView({ ...input, local: { ...input.local, [id]: "8" } }))).toBe(
        digest,
      );
      const { [id]: _left, ...local } = input.local;
      expect(earlierDigest(coverageView({ ...input, local }))).toBe(digest);
    }
    // A screen time that is not given, or given as a text, is no number: no fish is drawn.
    const { scrT: _left, ...local } = input.local;
    expect(logSum(drawn("2d", { ...input, local }))).toBe("43:dcae35b3");
    expect(logSum(drawn("2d", { ...input, local: { ...local, scrT: "40" } }))).toBe("43:dcae35b3");
  });

  it("takes a choice of transducer that is not given for the first preset", () => {
    // The digest is the one of a choice the page does not know (`PI`, line 172).
    const input = inputFor();
    const { "img-p": _first, "img-s": _second, ...local } = input.local;
    expect(earlierDigest(coverageView({ ...input, local }))).toBe("e620c48a");
    expect(
      earlierDigest(coverageView({ ...input, local: { ...local, "img-p": 1, "img-s": 2 } })),
    ).toBe("e620c48a");
  });

  it("fails as the earlier page does when the transducer has no 2D or no down frequency", () => {
    // Line 710 reads the angle of a frequency that is not there: a TypeError in the earlier page
    // too, after the message of the section is written. No preset is without frequencies.
    const input = inputFor();
    const noCone = { ...input, settings: { ...input.settings, cone: [] } };
    const noDown = { ...input, settings: { ...input.settings, down: [] } };
    for (const without of [noCone, noDown]) {
      expect(() => coverageView(without)).toThrow(TypeError);
      for (const paint of [paintScreen2d, paintScreenDs]) {
        const { surface, log } = recordingSurface(STAND_IN[0], STAND_IN[1], standInMeasure);
        expect(() => paint(surface, without)).toThrow(TypeError);
        expect(log).toEqual([]);
      }
    }
    const wrongDepth = { ...noCone, settings: { ...noCone.settings, dep: 0 } };
    expect(Object.keys(coverageView(wrongDepth)).sort()).toEqual([...KEYS].sort());
  });
});

describe("the frequencies chosen (line 710)", () => {
  const cases: ViewRow[] = [
    ["the second 2D frequency", {}, { ui: { f2d: "1" } }, 25, "27ea0aa2"],
    ["the second down frequency", {}, { ui: { fds: "1" } }, 25, "8635da84"],
    [
      "both second frequencies, in sv-SE",
      {},
      { ui: { f2d: "1", fds: "1" }, locale: "sv-SE" },
      25,
      "2cc7846b",
    ],
    [
      "a 2D frequency the transducer does not have: the first",
      {},
      { ui: { f2d: "2" } },
      25,
      "e620c48a",
    ],
    ["a down frequency that is no number: the first", {}, { ui: { fds: "x" } }, 25, "e620c48a"],
    ["a frequency saved as 1.5: the first", {}, { ui: { f2d: "1.5", fds: "1.5" } }, 25, "e620c48a"],
    ["a frequency saved as -1: the first", {}, { ui: { f2d: "-1", fds: "-1" } }, 25, "e620c48a"],
    [
      "a frequency saved as the number 1",
      {},
      { ui: { f2d: saved(1), fds: saved(1) } },
      25,
      "09ae1abb",
    ],
    [
      "a frequency saved as an empty text: the first",
      {},
      { ui: { f2d: "", fds: "" } },
      25,
      "e620c48a",
    ],
    [
      "the third down frequency of a transducer that has three",
      {},
      { first: "hb_xm14hw", ui: { fds: "2" } },
      25,
      "0ff01bb8",
    ],
  ];

  it.each(cases)("%s", (...row) => {
    expectView(row);
  });

  it("writes the widths, the picture and the lines over the screens for the frequencies chosen", () => {
    expect(toldOf(viewOf({}, { ui: { f2d: "1", fds: "1" }, locale: "sv-SE" }), TOP)).toEqual([
      "t:3,5 m across",
      "t:5,4 m wide",
      "h:2152e62c:1632 x:2D 3,5 m|DownScan 5,4 m|10,0 m {viewBox=0 0 320 224}",
      "t:2D sonar High CHIRP 200 kHz, 20° cone",
      "t:DownScan 1200 kHz CHIRP, 30° fan, 3,0° thick",
    ]);
    expect(toldOf(viewOf({}, { first: "hb_xm14hw", ui: { fds: "2" } }), TOP)).toEqual([
      "t:7.7 m across",
      "t:15.3 m wide",
      "h:550c2f27:1633 x:2D 7.7 m|Down Imaging 15.3 m|10.0 m {viewBox=0 0 320 224}",
      "t:2D sonar CHIRP Wide 140–200 kHz, 42° cone",
      "t:Down Imaging MEGA Imaging+, 75° fan, 3.0° thick",
    ]);
  });

  it("writes a 2D frequency without a name without one over its screen", () => {
    expect(toldOf(viewOf({}, { first: "hb_xm920" }), TOP)).toEqual([
      "t:11.5 m across",
      "t:15.3 m wide",
      "h:0c91507a:1622 x:2D 11.5 m|Down Imaging 15.3 m|10.0 m {viewBox=0 0 320 224}",
      "t:2D sonar 83 kHz, 60° cone",
      "t:Down Imaging 455 kHz, 75° fan, 3.0° thick",
    ]);
  });
});

describe("the widths and the picture from behind (drawCoverage, lines 600 to 622)", () => {
  const cases: ViewRow[] = [
    ["a depth that is not round", { dep: "7.3" }, {}, 25, "6bba9a48"],
    ["a depth that is not round, in sv-SE", { dep: "7,3" }, SV, 25, "5bcfa004"],
    ["only 2D ticked", { "eq-ds": false }, {}, 25, "b7d39cc6"],
    ["only down imaging ticked", { "eq-2d": false }, {}, 25, "76717921"],
    [
      "a cone of 100°: the picture is as wide as it gets",
      { cone0: "100" },
      {},
      25,
      "f68baab0",
      [OFF_2D],
    ],
    [
      "a cone of 96° and a fan of 94°",
      { cone0: "96", down0: "94" },
      {},
      25,
      "cc2a7416",
      [OFF_2D, OFF_DS],
    ],
    ["a fan of 140°, wider than the cone", { down0: "140" }, {}, 25, "68091bef", [OFF_DS]],
    ["a depth of 5 mm: the picture's width has a floor", { dep: "0.005" }, {}, 25, "735ca739"],
    ["a depth of 9 mm", { dep: "0.009", cone0: "93.7" }, {}, 25, "e0121e53", [OFF_2D]],
    ["shallow water", { dep: "0.4" }, {}, 25, "33d14881"],
    [
      "angles that are not round",
      { dep: "13.7", cone0: "47.3", down0: "61.9" },
      {},
      25,
      "44b82f67",
    ],
    [
      "only 2D ticked, shallow water",
      { "eq-ds": false, dep: "0.4", zf: "0.2" },
      {},
      25,
      "12b0ff67",
    ],
    [
      "only down imaging ticked, shallow water",
      { "eq-2d": false, dep: "0.4", zf: "0.2" },
      {},
      25,
      "1235f823",
    ],
    ["the name another brand gives its down imaging", {}, OTHER_BRAND, 25, "2d70427c"],
  ];

  it.each(cases)("%s", (...row) => {
    expectView(row);
  });

  it("draws a beam and its measure only for a sonar that is ticked, and sets the height to what is drawn", () => {
    const picture = (fields: RawFields): string => toldOf(viewOf(fields), ["cov-svg"])[0] ?? "";
    expect(picture({})).toBe(
      "h:918e75e1:1616 x:2D 9.3 m|DownScan 9.5 m|10.0 m {viewBox=0 0 320 224}",
    );
    expect(picture({ "eq-ds": false })).toBe(
      "h:ba4e808a:993 x:2D 9.3 m|10.0 m {viewBox=0 0 320 196}",
    );
    expect(picture({ "eq-2d": false })).toBe(
      "h:0e39cba0:1014 x:DownScan 9.5 m|10.0 m {viewBox=0 0 320 196}",
    );
    expect(picture({ "eq-2d": false, "eq-ds": false })).toBe(
      "h:2ffbbbe5:391 x:10.0 m {viewBox=0 0 320 168}",
    );
  });

  it("writes the widths at the depth, and a lower picture for a wide beam or a very small depth", () => {
    expect(toldOf(viewOf({ dep: "7.3" }), TOP.slice(0, 3))).toEqual([
      "t:6.8 m across",
      "t:7.0 m wide",
      "h:c3a2eced:1615 x:2D 6.8 m|DownScan 7.0 m|7.3 m {viewBox=0 0 320 224}",
    ]);
    expect(toldOf(viewOf({ cone0: "100" }), TOP.slice(0, 3))).toEqual([
      "t:23.8 m across",
      "t:9.5 m wide",
      "h:d639c94b:1813 x:2D 23.8 m|DownScan 9.5 m|10.0 m {viewBox=0 0 320 214}",
    ]);
    expect(toldOf(viewOf({ dep: "0.005" }), TOP.slice(0, 3))).toEqual([
      "t:0.00 m across",
      "t:0.00 m wide",
      "h:79c37496:1615 x:2D 0.00 m|DownScan 0.00 m|0.01 m {viewBox=0 0 320 166}",
    ]);
  });
});

describe("the graph of width against depth (lines 624 to 632)", () => {
  const cases: ViewRow[] = [
    ["a depth of 20 m: the graph still reaches 30 m", { dep: "20" }, {}, 25, "9d21b9a9"],
    ["a depth of 21 m: the graph reaches 40 m", { dep: "21" }, {}, 25, "8b612fbb"],
    ["a depth of 33.4 m: the graph reaches 60 m", { dep: "33.4" }, {}, 25, "51e08092"],
    ["a depth of 100 m: the graph reaches 150 m", { dep: "100" }, {}, 25, "1cff517d"],
    ["a depth of 101 m: the graph reaches 200 m", { dep: "101" }, {}, 25, "969ba860"],
    ["a depth of 250 m", { dep: "250" }, {}, 25, "e3e0af39"],
    [
      "narrow beams: the width axis in steps of 0.5",
      { cone0: "5", down0: "4" },
      {},
      25,
      "76209647",
    ],
    ["beams of 10°: steps of 1", { cone0: "10", down0: "9" }, {}, 25, "c26a99c3"],
    [
      "beams of 20°: steps of 2.5, written as 0, 2.5, 5, 7.5, 10, 12.5",
      { cone0: "20", down0: "19" },
      {},
      25,
      "06470feb",
    ],
    ["beams of 75°: steps of 10", { cone0: "75", down0: "74" }, {}, 25, "97e0a835"],
    [
      "beams of 100°: steps of 20",
      { cone0: "100", down0: "110" },
      {},
      25,
      "c3f83c64",
      [OFF_2D, OFF_DS],
    ],
    [
      "only 2D ticked, a narrow cone under a wide fan that is not drawn",
      { "eq-ds": false, cone0: "8", down0: "140" },
      {},
      25,
      "32a8d2f6",
    ],
    [
      "only down imaging ticked, a narrow fan under a wide cone that is not drawn",
      { "eq-2d": false, cone0: "110", down0: "12" },
      {},
      25,
      "2fd8e17b",
    ],
  ];

  it.each(cases)("%s", (...row) => {
    expectView(row);
  });

  it("writes the numbers of both axes, a step of 2.5 as the true values", () => {
    const graph = (fields: RawFields, setup: Setup = {}): string =>
      toldOf(viewOf(fields, setup), ["cov-graph"])[0] ?? "";
    expect(graph({})).toBe("h:87c81ae3:3196 x:0|5|10|15|20|25|30|0|5|10|15|20|25|30|Depth (m)|m");
    expect(graph({ cone0: "20", down0: "19" })).toBe(
      "h:f841b15e:2824 x:0|2.5|5|7.5|10|12.5|0|5|10|15|20|25|30|Depth (m)|m",
    );
    expect(graph({ cone0: "5", down0: "4" })).toBe(
      "h:cd27d2f7:3203 x:0.0|0.5|1.0|1.5|2.0|2.5|3.0|0|5|10|15|20|25|30|Depth (m)|m",
    );
    expect(graph({ dep: "21" })).toBe("h:5f3ab961:2289 x:0|10|20|30|40|0|10|20|30|40|Depth (m)|m");
    expect(graph({ "eq-2d": false }, OTHER_BRAND)).toBe(
      "h:edf29930:2607 x:0|10|20|30|40|50|0|5|10|15|20|25|30|Depth (m)|m",
    );
  });

  it("writes the numbers of both axes with the page's decimal separator", () => {
    const graph = (fields: RawFields, setup: Setup = {}): string =>
      textsOf(viewOf(fields, { ...setup, locale: "sv-SE" })["cov-graph"]?.html ?? "").join("|");
    expect(graph({ cone0: "20", down0: "19" })).toBe(
      "0|2,5|5|7,5|10|12,5|0|5|10|15|20|25|30|Depth (m)|m",
    );
    expect(graph({ cone0: "5", down0: "4" })).toBe(
      "0,0|0,5|1,0|1,5|2,0|2,5|3,0|0|5|10|15|20|25|30|Depth (m)|m",
    );
    expect(graph({})).toBe("0|5|10|15|20|25|30|0|5|10|15|20|25|30|Depth (m)|m");
  });

  it("writes the numbers of both axes in the digits of a locale that has its own", () => {
    const digits = (n: string): string =>
      [...n].map((c) => (c === "." ? "٫" : /[0-9]/.test(c) ? "٠١٢٣٤٥٦٧٨٩"[Number(c)] : c)).join("");
    const texts = textsOf(
      viewOf({ cone0: "20", down0: "19" }, { locale: "ar-EG" })["cov-graph"]?.html ?? "",
    );
    expect(texts.slice(0, 6)).toEqual(["0", "2.5", "5", "7.5", "10", "12.5"].map(digits));
    expect(texts.slice(6, 13)).toEqual(["0", "5", "10", "15", "20", "25", "30"].map(digits));
  });

  it("writes the numbers of the axes of the graph of a target off to the side with the page's digits", () => {
    const off = (locale: string): string[] =>
      textsOf(viewOf({}, { locale })["off-graph"]?.html ?? "").slice(0, 7);
    expect(off("en-US")).toEqual(["0", "5", "10", "15", "20", "25", "30"]);
    expect(off("ar-EG")).toEqual(["٠", "٥", "١٠", "١٥", "٢٠", "٢٥", "٣٠"]);
  });

  it("writes no axis number for a setting that stops the section", () => {
    for (const locale of ["en-US", "sv-SE", "ar-EG"]) {
      const view = viewOf({ dep: "0" }, { locale });
      expect(view["cov-graph"]?.html).toBe("");
      expect(view["off-graph"]?.html ?? "").not.toMatch(/<text/);
    }
  });

  // Neither sonar ticked: the greatest width is 0 (the page does not render the section so, but
  // the view can be asked for it). The width axis then reaches one step, so the graph divides by
  // a number above 0, and it draws the axes, the depth, and no line or mark of a sonar.
  describe("with neither sonar ticked", () => {
    const neither = { "eq-2d": false, "eq-ds": false };

    it.each([
      ["metric, en-US", "en-US", "metric"],
      ["metric, sv-SE", "sv-SE", "metric"],
      ["imperial, en-US", "en-US", "imperial"],
    ] as const)("writes a graph with no NaN (%s)", (_name, locale, system) => {
      const input = { ...inputFor(neither, { locale }), fmt: createFormatter(locale, system) };
      const html = coverageView(input)["cov-graph"]?.html ?? "";
      expect(html).not.toContain("NaN");
      expect(html).not.toContain("Infinity");
      expect(html).toContain("<line");
      // No line and no mark of a sonar: only the lines of the axes and the line of the depth.
      expect(html).not.toContain("var(--c2d)");
      expect(html).not.toContain("var(--cds)");
      expect(html).not.toContain("<circle");
    });

    it("writes the width axis as one step from 0, and the depth axis as for any depth", () => {
      expect(textsOf(viewOf(neither)["cov-graph"]?.html ?? "")).toEqual([
        "0.0",
        "0.5",
        "0",
        "5",
        "10",
        "15",
        "20",
        "25",
        "30",
        "Depth (m)",
        "m",
      ]);
      // The depth axis is the one of a graph with a sonar ticked, at any depth.
      for (const dep of ["0.5", "20", "100", "250"]) {
        const texts = (fields: RawFields): string[] =>
          textsOf(viewOf({ dep, ...fields })["cov-graph"]?.html ?? "");
        const none = texts(neither).slice(2);
        expect({ dep, x: texts({}).slice(-none.length) }).toEqual({ dep, x: none });
      }
    });

    it("writes no NaN in any element of the section", () => {
      for (const [, fields] of [
        ["neither", neither],
        ["neither and no side imaging", { ...neither, "eq-ss": false }],
        ["neither, a deep water", { ...neither, dep: "250" }],
        ["neither, a shallow water", { ...neither, dep: "0.5" }],
      ] as const) {
        const view = viewOf(fields);
        for (const [key, patch] of Object.entries(view)) {
          const written = [patch.text, patch.html, ...Object.values(patch.attrs ?? {})].join(" ");
          expect({ key, hasNaN: written.includes("NaN") }).toEqual({ key, hasNaN: false });
        }
      }
    });
  });
});

describe("the steps of the width axis (stepOf, line 598)", () => {
  // the greatest width, the step the earlier function gives
  const cases: [number, number][] = [
    [0, 0.5],
    [2.5, 0.5],
    [3, 0.5],
    [3.5, 1],
    [5.5, 1],
    [6, 1],
    [6.5, 2.5],
    [14.5, 2.5],
    [15, 2.5],
    [15.5, 5],
    [29.5, 5],
    [30, 5],
    [30.5, 10],
    [59.5, 10],
    [60, 10],
    [60.5, 20],
    [1e9, 20],
    [-1, 0.5],
    [Number.NaN, 20],
  ];

  it.each(cases)("a greatest width of %d m has steps of %d m", (max, step) => {
    expect(stepOf(max)).toBe(step);
  });
});

describe("the frame of the two graphs (axes, lines 587 to 597)", () => {
  it("draws a line and a number for every step up to the greatest value, when the steps do not add up exactly too", () => {
    // 0.1 three times is a little over 0.3: the earlier loops allow for it.
    const ax = axes(createFormatter("en-US"), 0.3, 0.1, "x", 0.3, 0.1, "y");
    expect(told({ html: ax.g })).toBe("h:7eeaeeec:1568 x:0.0|0.1|0.2|0.3|0.0|0.1|0.2|0.3|x|y");
    expect([0, 0.15, 0.3, 1].map(ax.X)).toEqual([38, 184, 330, 1011.3333333333334]);
    expect([0, 0.15, 0.3, 1, -0.1].map(ax.Y)).toEqual([180, 95, 10, 10, 236.66666666666669]);
  });

  it("writes the numbers of an axis with a step of 1 or more as whole numbers, and a value between two whole numbers with one decimal", () => {
    const ax = axes(createFormatter("en-US"), 7, 2.6, "Depth (m)", 6, 1.2, "m");
    expect(told({ html: ax.g })).toBe(
      "h:975c1e57:1736 x:0|1.2|2.4|3.6|4.8|6|0|2.6|5.2|Depth (m)|m",
    );
    expect([3.3, 7].map(ax.X)).toEqual([175.65714285714284, 330]);
    expect([2.2, 100, -1].map(ax.Y)).toEqual([117.66666666666666, 10, 208.33333333333334]);
  });

  it("writes the numbers of the frame with the decimal separator and the digits of the formatter it is given", () => {
    const sv = axes(createFormatter("sv-SE"), 7, 2.6, "Depth (m)", 6, 1.2, "m");
    expect(told({ html: sv.g })).toBe(
      "h:7cc98033:1736 x:0|1,2|2,4|3,6|4,8|6|0|2,6|5,2|Depth (m)|m",
    );
    const ar = axes(createFormatter("ar-EG"), 5, 2.5, "x", 5, 2.5, "y");
    expect(textsOf(ar.g)).toEqual(["٠", "٢٫٥", "٥", "٠", "٢٫٥", "٥", "x", "y"]);
  });

  it("is the frame of the graph of a target off to the side, where a value over the greatest is drawn at the top", () => {
    const ax = axes(createFormatter("en-US"), 40, 5, "Angle from straight down (°)", 30, 5, "%");
    expect(told({ html: ax.g })).toBe(
      "h:8ebac1aa:2810 x:0|5|10|15|20|25|30|0|5|10|15|20|25|30|35|40|Angle from straight down (°)|%",
    );
    expect([29, 40].map(ax.X)).toEqual([249.7, 330]);
    expect([30.5, 12.5].map(ax.Y)).toEqual([10, 109.16666666666666]);
  });
});

describe("the table of frequencies (freqTable, lines 693 to 705)", () => {
  const cases: ViewRow[] = [
    [
      "an angle that is not the preset's: marked, and the note says so",
      { cone0: "45" },
      {},
      25,
      "9376ed0e",
    ],
    ["a side fan that is not the preset's", { side1: "30" }, {}, 25, "1190603a"],
    ["a down fan that is not the preset's, in sv-SE", { down1: "30,5" }, SV, 25, "46a90f69"],
    [
      "a changed cone without 2D ticked: no mark and no note",
      { "eq-2d": false, cone0: "45" },
      {},
      25,
      "69a940d8",
    ],
    [
      "a changed side fan without side imaging ticked: no mark and no note",
      { "eq-ss": false, side0: "60" },
      {},
      25,
      "229a8cbb",
    ],
    ["side imaging not ticked: no rows for it", { "eq-ss": false }, {}, 25, "229a8cbb"],
    [
      "a transducer without names for its 2D frequencies",
      {},
      { first: "hb_xm920" },
      25,
      "3eae608c",
    ],
    ["a transducer without published ranges: dashes", {}, { first: "other" }, 25, "032fd717"],
    ["a transducer of another brand", {}, OTHER_BRAND, 25, "2d70427c"],
    [
      "a second transducer: its frequencies and the note of both",
      {},
      { first: "hb_xm9hw", second: "hb_xm14hw" },
      25,
      "0564129a",
    ],
    [
      "a second transducer, a frequency it adds chosen",
      {},
      { first: "lowrance", second: "lowrance_nose", ui: { fds: "2" } },
      25,
      "7bf0313c",
    ],
    [
      "a second transducer that is the first: none",
      {},
      { first: "lowrance", second: "lowrance" },
      25,
      "e620c48a",
    ],
    ["a transducer the page does not know: the first preset", {}, { first: "" }, 25, "e620c48a"],
  ];

  it.each(cases)("%s", (...row) => {
    expectView(row);
  });

  const HEAD = "Freq|Use|Angle|Width on bottom|Edge err.";
  const SIDE = [
    "455 kHz CHIRP|SideScan, per side|85°|max 91 m out|—",
    "1075 kHz CHIRP|SideScan, per side|36°|max 46 m out|—",
  ];
  const table = (fields: RawFields, setup: Setup = {}): string[] =>
    tableOf(viewOf(fields, setup)["fq-table"]?.html ?? "");
  const note = (fields: RawFields, setup: Setup = {}): string =>
    toldOf(viewOf(fields, setup), ["fq-note"])[0] ?? "";

  it("marks an angle that is not the preset's, and says so in the note", () => {
    expect(table({ cone0: "45" })).toEqual([
      HEAD,
      "83 kHz|2D Medium CHIRP|[45°*]|8.3 m|8.2%",
      "200 kHz|2D High CHIRP|20°|3.5 m|1.5%",
      "700 kHz CHIRP|DownScan|51°|9.5 m|10.8%",
      "1200 kHz CHIRP|DownScan|30°|5.4 m|3.5%",
      ...SIDE,
    ]);
    expect(viewOf({ cone0: "45" })["fq-table"]?.html).toContain(
      '<td class="n" style="color:var(--accent)">45°*</td>',
    );
    expect(note({ cone0: "45" })).toBe(NOTE_START + NOTE_CHANGED + NOTE_END);
    expect(note({})).toBe(NOTE_START + NOTE_END);
  });

  it("writes the numbers as the locale writes them", () => {
    expect(table({ down1: "30,5" }, SV)).toEqual([
      HEAD,
      "83 kHz|2D Medium CHIRP|50°|9,3 m|10,3%",
      "200 kHz|2D High CHIRP|20°|3,5 m|1,5%",
      "700 kHz CHIRP|DownScan|51°|9,5 m|10,8%",
      "1200 kHz CHIRP|DownScan|[31°*]|5,5 m|3,6%",
      ...SIDE,
    ]);
    expect(note({ down1: "30,5" }, SV)).toBe(NOTE_START + NOTE_CHANGED + NOTE_END);
  });

  it("lists only the sonars that are ticked, and counts a changed angle only among them", () => {
    expect(table({ "eq-ss": false, side0: "60" })).toEqual([
      HEAD,
      "83 kHz|2D Medium CHIRP|50°|9.3 m|10.3%",
      "200 kHz|2D High CHIRP|20°|3.5 m|1.5%",
      "700 kHz CHIRP|DownScan|51°|9.5 m|10.8%",
      "1200 kHz CHIRP|DownScan|30°|5.4 m|3.5%",
    ]);
    expect(note({ "eq-ss": false, side0: "60" })).toBe(NOTE_START + NOTE_END);
    expect(table({ "eq-2d": false, "eq-ds": false, "eq-ss": false })).toEqual([HEAD]);
    expect(note({ "eq-2d": false, "eq-ds": false, "eq-ss": false })).toBe(NOTE_START + NOTE_END);
  });

  // The table lists the side imaging rows, so it holds only angles that Settings accepts: a fan
  // that is blank, 0 or over what the upper edge leaves stops the section (the rows are empty).
  it.each<[string, RawFields]>([
    ["a blank side fan", { side0: "" }],
    ["a side fan of 0", { side0: "0" }],
    ["a side fan of 200", { side0: "200" }],
    ["a side fan of 90.01 with the edge at 0", { side0: "90.01", sso: "0" }],
    ["the widest fan and an upper edge that pass 90 together", { side0: "85", sso: "5.01" }],
    ["an upper edge under 0", { sso: "-0.01" }],
  ])(
    "lists no row of side imaging for %s: the section stops, its table is empty",
    (_what, over) => {
      expect(table(over)).toEqual([]);
      expect(note(over)).toBe("t:");
    },
  );

  it("lists a side fan that Settings accepts, at its end values", () => {
    expect(table({ side0: "90", sso: "0" })).toContain(
      "455 kHz CHIRP|SideScan, per side|[90°*]|max 91 m out|—",
    );
    expect(table({ side0: "0.1" })).toContain(
      "455 kHz CHIRP|SideScan, per side|[0°*]|max 91 m out|—",
    );
    expect(table({ side0: "80", sso: "10" })).toContain(
      "455 kHz CHIRP|SideScan, per side|[80°*]|max 91 m out|—",
    );
  });

  it("names a 2D frequency without a name as 2D alone, and writes a dash for a range that is not published", () => {
    expect(table({}, { first: "hb_xm920" })).toEqual([
      HEAD,
      "83 kHz|2D|60°|11.5 m|15.5%",
      "200 kHz|2D|20°|3.5 m|1.5%",
      "455 kHz|Down Imaging|75°|15.3 m|26.0%",
      "800 kHz|Down Imaging|45°|8.3 m|8.2%",
      "MEGA Imaging|Down Imaging|75°|15.3 m|26.0%",
      "455 kHz|Side Imaging, per side|86°|max 244 m out|—",
      "800 kHz|Side Imaging, per side|55°|max 76 m out|—",
      "MEGA Imaging|Side Imaging, per side|86°|max 76 m out|—",
    ]);
    expect(note({}, { first: "hb_xm920" })).toBe(
      "t:Humminbird XM 9 20 MSI T. Side and Down Imaging angles and ranges are from Humminbird's help article on Side Imaging transducers, measured where the echo is 10 dB below the center. 2D is DualBeam Plus; the 60° (83 kHz) and 20° (200 kHz) are from the same help article, also measured at −10 dB. Widths and edge errors are at your depth.",
    );
    expect(table({}, { first: "other" })).toEqual([
      HEAD,
      "Low|2D|50°|9.3 m|10.3%",
      "High|2D|20°|3.5 m|1.5%",
      "Low|Down imaging|75°|15.3 m|26.0%",
      "High|Down imaging|45°|8.3 m|8.2%",
      "Low|Side imaging, per side|85°|—|—",
      "High|Side imaging, per side|55°|—|—",
    ]);
    expect(note({}, { first: "other" })).toBe(
      "t:Other (Garmin or anything else: enter your own). Example figures to replace with your transducer's. Garmin doesn't list ClearVü or SideVü beam angles on its product pages, as far as could be found. Widths and edge errors are at your depth.",
    );
  });

  it("writes the label and the note of both transducers when there is a second one", () => {
    const both: Setup = { first: "hb_xm9hw", second: "hb_xm14hw" };
    expect(table({}, both)).toEqual([
      HEAD,
      "140–200 kHz (XM 9 HW)|2D CHIRP Wide|42°|7.7 m|7.1%",
      "180–240 kHz (XM 9 HW)|2D CHIRP Narrow|25°|4.4 m|2.4%",
      "140–200 kHz (XM 14 HW)|2D CHIRP Wide|42°|7.7 m|7.1%",
      "180–240 kHz (XM 14 HW)|2D CHIRP Narrow|25°|4.4 m|2.4%",
      "455 kHz (XM 9 HW)|Down Imaging|75°|15.3 m|26.0%",
      "800 kHz (XM 9 HW)|Down Imaging|45°|8.3 m|8.2%",
      "MEGA Imaging+ (XM 9 HW)|Down Imaging|75°|15.3 m|26.0%",
      "455 kHz (XM 14 HW)|Down Imaging|75°|15.3 m|26.0%",
      "800 kHz (XM 14 HW)|Down Imaging|45°|8.3 m|8.2%",
      "MEGA Imaging+ (XM 14 HW)|Down Imaging|75°|15.3 m|26.0%",
      "455 kHz (XM 9 HW)|Side Imaging, per side|86°|max 244 m out|—",
      "800 kHz (XM 9 HW)|Side Imaging, per side|86°|max 76 m out|—",
      "MEGA Imaging+ (XM 9 HW)|Side Imaging, per side|86°|max 122 m out|—",
      "455 kHz (XM 14 HW)|Side Imaging, per side|86°|max 244 m out|—",
      "800 kHz (XM 14 HW)|Side Imaging, per side|55°|max 76 m out|—",
      "MEGA Imaging+ (XM 14 HW)|Side Imaging, per side|86°|max 152 m out|—",
    ]);
    expect(note({}, both)).toBe(
      `t:Humminbird XM 9 HW MSI T + Humminbird XM 14 HW MSI T. Side and Down Imaging angles and ranges are from Humminbird's help article on Side Imaging transducers, measured where the echo is 10 dB below the center. 2D is Dual Spectrum CHIRP (Full 150–220, Narrow 180–240, Wide 140–200 kHz per the product page). The Wide and Narrow angles are from the same help article, which gives them for Dual Spectrum CHIRP at −10 dB but doesn't say they are the 2D cone angles. Second transducer, Humminbird XM 14 HW MSI T: Side and Down Imaging angles and ranges are from Humminbird's help article on Side Imaging transducers, measured where the echo is 10 dB below the center. 2D is Dual Spectrum CHIRP (Full 150–220, Narrow 180–240, Wide 140–200 kHz per the product page). The Wide and Narrow angles are from the same help article, which gives them for Dual Spectrum CHIRP at −10 dB but doesn't say they are the 2D cone angles. ${NOTE_SHARED} Widths and edge errors are at your depth.`,
    );
  });
});

describe("a target off to the side (lines 716 to 729, and drawOff, lines 634 to 647)", () => {
  const cases: ViewRow[] = [
    ["a target depth of 0", { z: "0" }, {}, 25, "26aae4bf"],
    ["a blank target depth", { z: "" }, {}, 25, "26aae4bf"],
    ["a negative target depth", { z: "-2" }, {}, 25, "26aae4bf"],
    ["a negative side distance", { x: "-0.5" }, {}, 25, "138b662f"],
    ["a blank side distance", { x: "" }, {}, 25, "138b662f"],
    [
      "target depth and side distance both wrong: the depth is named",
      { z: "0", x: "-1" },
      {},
      25,
      "26aae4bf",
    ],
    ["a target straight under the boat", { x: "0" }, {}, 25, "be728bbd"],
    [
      "a target at 45°, beams of 90°: on the edge counts as inside",
      { z: "5", x: "5", cone0: "90", down0: "90" },
      {},
      25,
      "4be11744",
      [OFF_2D, OFF_DS, OFF_MARK],
    ],
    [
      "a target at 45°, beams just under 90°: outside",
      { z: "5", x: "5", cone0: "89.9", down0: "89.9" },
      {},
      25,
      "530c90e7",
      [OFF_2D, OFF_DS, OFF_MARK],
    ],
    ["a target outside the cone and inside the fan", { z: "8", x: "3.8" }, {}, 25, "a3384e60"],
    ["a target outside both", { z: "8", x: "6" }, {}, 25, "32588aea"],
    ["a target outside both, in sv-SE", { z: "8", x: "6,5" }, SV, 25, "12fd3fe9"],
    [
      "a target just inside 40° from straight down: marked on the graph",
      { z: "1", x: "0.839" },
      {},
      25,
      "803d3455",
    ],
    [
      "a target just beyond 40°: not marked",
      { z: "1", x: "0.8392" },
      {},
      25,
      "532b6478",
      [OFF_MARK],
    ],
    [
      "a target at 40° to the last digit: marked",
      { z: "1", x: "0.8390996311772799" },
      {},
      25,
      "36059789",
    ],
    ["values that are not round", { z: "7.3", x: "1.9" }, {}, 25, "fbb2ad10"],
    ["a shallow target far to the side", { z: "0.3", x: "12" }, {}, 25, "ec7ba66b", [OFF_MARK]],
    [
      "a cone of 80°: its edge is drawn at the end of the graph",
      { cone0: "80" },
      {},
      25,
      "72023377",
    ],
    [
      "a cone of 80.1°: its edge is beyond the graph",
      { cone0: "80.1" },
      {},
      25,
      "fe97d737",
      [OFF_2D],
    ],
    ["a cone of 58°: its label to the right of the edge", { cone0: "58" }, {}, 25, "bf8b43e3"],
    ["a cone of 58.2°: its label to the left", { cone0: "58.2" }, {}, 25, "87c0dc83"],
    ["a fan of 58.2°", { down0: "58.2" }, {}, 25, "f54e9272"],
    [
      "a fan of 81°: beyond the graph, the cone's edge keeps its place",
      { down0: "81" },
      {},
      25,
      "3866112c",
      [OFF_DS],
    ],
    [
      "only down imaging ticked: its edge has the first place",
      { "eq-2d": false },
      {},
      25,
      "76717921",
    ],
    ["only 2D ticked: one edge", { "eq-ds": false }, {}, 25, "b7d39cc6"],
    ["another brand's name on the fan's edge", {}, OTHER_BRAND, 25, "2d70427c"],
  ];

  it.each(cases)("%s", (...row) => {
    expectView(row);
  });

  // The cone's edge is at 29.0410958904… degrees, which the graph draws at x = 250 exactly
  // (legacy line 642, `ax.X(e[0]) < 250`): the label is to the left of the line, as for a
  // cone of 58.2°, and not to the right, as for 58°. The earlier lines print the graph's html
  // as 4358 characters; 4366 characters is the label to the right.
  it("puts the label of a cone whose edge is at x = 250 exactly to the left of it", () => {
    const view = viewOf({ cone0: "58.08219178082192" });
    expect(toldOf(view, ["off-graph"])).toEqual([
      withLabel(
        "h:bd2db94d:4358 x:0|5|10|15|20|25|30|0|5|10|15|20|25|30|35|40|Angle from straight down (°)|%|2D edge|DownScan edge",
      ),
    ]);
  });

  // The matrix of docs/SPEC.md 3.1 for the message of the target: the field that fails, the message.
  const wrong: [string, RawFields, string][] = [
    ["a target depth of 0", { z: "0" }, "Enter a target depth greater than 0 m."],
    ["a blank target depth", { z: "" }, "Enter a target depth greater than 0 m."],
    ["a negative side distance", { x: "-0.5" }, "Enter a side distance of 0 m or more."],
    ["a blank side distance", { x: "" }, "Enter a side distance of 0 m or more."],
  ];

  it.each(wrong)(
    "shows the message, a dash for each of the seven results and no mark on the graph: %s",
    (_what, fields, message) => {
      const input = inputFor(fields);
      const view = coverageView(input);
      expect(toldOf(view, OFF)).toEqual([
        `t:${message} [shown]`,
        "t:—",
        "t:—",
        "t:—",
        "t:—",
        "t:—",
        "t:—",
        "t:—",
      ]);
      expect(toldOf(view, ["off-graph"])).toEqual([withLabel(OFF_GRAPH_NO_MARK)]);
      // The rest of the section is written as it is for a right target.
      expect(ownKeys(view)).toHaveLength(25);
      expect(toldOf(view, ARCH)).toEqual([
        NO_ERR,
        "[shown]",
        "t:6.0 m",
        "t:6.6 m",
        "t:0.62 m",
        "t:5.4 s (5.6 m of travel)",
        "t:0.31 s (0.31 m of travel)",
      ]);
      expect(logSum(drawn("2d", input))).toBe("45:abfc041b");
      expect(logSum(drawn("ds", input))).toBe("45:103e343e");
    },
  );

  it("writes where the target is drawn, by how much too deep, and whether it is inside each beam", () => {
    expect(toldOf(viewOf({ z: "5", x: "5", cone0: "90", down0: "90" }), OFF)).toEqual([
      NO_ERR,
      "t:7.1 m",
      "t:2.1 m (41.4%)",
      "t:45°",
      "t:yes",
      "t:yes",
      "t:2.1 m (41.4%)",
      "t:2.1 m (41.4%)",
    ]);
    expect(toldOf(viewOf({ z: "5", x: "5", cone0: "89.9", down0: "89.9" }), OFF)).toEqual([
      NO_ERR,
      "t:7.1 m",
      "t:2.1 m (41.4%)",
      "t:45°",
      "t:no, outside (edge at 45°)",
      "t:no, outside (edge at 45°)",
      "t:2.1 m (41.3%)",
      "t:2.1 m (41.3%)",
    ]);
    expect(toldOf(viewOf({ z: "8", x: "3.8" }), OFF)).toEqual([
      NO_ERR,
      "t:8.9 m",
      "t:0.86 m (10.7%)",
      "t:25°",
      "t:no, outside (edge at 25°)",
      "t:yes",
      "t:0.83 m (10.3%)",
      "t:0.86 m (10.8%)",
    ]);
    expect(toldOf(viewOf({ x: "0" }), OFF)).toEqual([
      NO_ERR,
      "t:8.0 m",
      "t:0.00 m (0.0%)",
      "t:0°",
      "t:yes",
      "t:yes",
      "t:0.83 m (10.3%)",
      "t:0.86 m (10.8%)",
    ]);
  });

  it("writes the target's numbers as the locale writes them", () => {
    expect(toldOf(viewOf({ z: "8", x: "6,5" }, SV), OFF)).toEqual([
      NO_ERR,
      "t:10,3 m",
      "t:2,3 m (28,8%)",
      "t:39°",
      "t:no, outside (edge at 25°)",
      "t:no, outside (edge at 26°)",
      "t:0,83 m (10,3%)",
      "t:0,86 m (10,8%)",
    ]);
  });

  // What stays off the graph is told in words since the decision of 2026-12-02 (see
  // `withoutWords`): the graph is compared here without them, as the earlier page drew it.
  it("draws on the graph the edges of the sonars that are ticked, out to 40°, and the target's mark out to 40°", () => {
    const graph = (fields: RawFields, setup: Setup = {}): string =>
      toldOf(withoutWords(viewOf(fields, setup)), ["off-graph"])[0] ?? "";
    expect(graph({})).toBe(OFF_GRAPH);
    expect(graph({ z: "1", x: "0.8392" })).toBe(OFF_GRAPH_NO_MARK);
    expect(graph({ cone0: "80.1" })).toBe(
      "h:c822ff92:4169 x:0|5|10|15|20|25|30|0|5|10|15|20|25|30|35|40|Angle from straight down (°)|%|DownScan edge",
    );
    expect(graph({ "eq-2d": false }, OTHER_BRAND)).toBe(
      "h:07e1d6fd:4135 x:0|5|10|15|20|25|30|0|5|10|15|20|25|30|35|40|Angle from straight down (°)|%|Down Imaging edge",
    );
  });
});

describe("what the graph of a target off to the side leaves off (decision of 2026-12-02)", () => {
  /** What the graph writes in the colour of its labels: where each stands down, which way it ends, and its words. */
  const notesOf = (view: SectionView): [y: string, anchor: string, text: string][] =>
    [
      ...(view["off-graph"]?.html ?? "").matchAll(
        /<text x="[\d.]+" y="([\d.]+)" text-anchor="(\w+)"[^>]*fill="var\(--fg\)"[^>]*>([^<]*)<\/text>/g,
      ),
    ].map(([, y, anchor, text]) => [String(y), String(anchor), String(text)]);

  /** The words that say something is left off. */
  const LEFT_OFF = "off the graph to the right";
  const leftOff = (view: SectionView): string[] =>
    notesOf(view)
      .filter(([, , text]) => text.includes(LEFT_OFF))
      .map(([, , text]) => text);

  /** How many dashed lines of edges the graph draws. */
  const edgeLines = (view: SectionView): number =>
    ((view["off-graph"]?.html ?? "").match(/stroke-dasharray="4 3"/g) ?? []).length;

  /** Whether the graph draws the target's mark. */
  const hasMark = (view: SectionView): boolean =>
    /<circle [^>]*r="5"/.test(view["off-graph"]?.html ?? "");

  // The edge of a cone is half its angle: 80° is an edge at 40°, which the graph reaches.
  it("writes no words where both edges and the mark are on the graph", () => {
    const view = viewOf({});
    expect(toldOf(view, ["off-graph"])).toEqual([withLabel(OFF_GRAPH)]);
    expect(leftOff(view)).toEqual([]);
    expect(notesOf(view)).toEqual([
      ["24", "start", "2D edge"],
      ["38", "start", "DownScan edge"],
    ]);
  });

  it("writes no words for an edge at 40° exactly, which the graph draws, and says so for 40.05°", () => {
    expect(leftOff(viewOf({ cone0: "80" }))).toEqual([]);
    expect(notesOf(viewOf({ cone0: "80" }))[0]).toEqual(["24", "end", "2D edge"]);
    expect(leftOff(viewOf({ cone0: "80.1" }))).toEqual(["2D edge: off the graph to the right"]);
  });

  it("names the 2D edge, to the right, where a cone is wider than 80°, and keeps the other edge's label on its own line", () => {
    const view = viewOf({ cone0: "80.1" });
    // The words stand where the 2D edge's label would, on the first line, and the label of the
    // DownScan edge stays on the second line, under them.
    expect(notesOf(view)).toEqual([
      ["24", "end", "2D edge: off the graph to the right"],
      ["38", "start", "DownScan edge"],
    ]);
    // No line is drawn for the edge that is left off.
    expect(edgeLines(view)).toBe(1);
  });

  it("names the DownScan edge, to the right, where a fan is wider than 80°", () => {
    const view = viewOf({ down0: "80.1" });
    expect(notesOf(view)).toEqual([
      ["24", "start", "2D edge"],
      ["38", "end", "DownScan edge: off the graph to the right"],
    ]);
    expect(edgeLines(view)).toBe(1);
  });

  it("names both edges, each on its own line, where both are left off", () => {
    const view = viewOf({ cone0: "119", down0: "149" });
    expect(notesOf(view)).toEqual([
      ["24", "end", "2D edge: off the graph to the right"],
      ["38", "end", "DownScan edge: off the graph to the right"],
    ]);
    expect(view["off-graph"]?.html).not.toMatch(/stroke-dasharray="4 3"/);
  });

  it("names the edge with the name the page gives the down imaging of the brand", () => {
    expect(leftOff(viewOf({ down0: "100" }, OTHER_BRAND))).toEqual([
      "Down Imaging edge: off the graph to the right",
    ]);
  });

  describe("writes the name of the down imaging as the text it is in the markup of the graph", () => {
    const NAME = `A<b>&"x"`;
    const ESCAPED = `A&lt;b&gt;&amp;"x"`;
    const graphOf = (over: RawFields): string => {
      const input = inputFor(over);
      const view = coverageView({ ...input, names: { ...input.names, down: NAME } });
      return view["off-graph"]?.html ?? "";
    };

    it("escapes it in the label of the edge that the graph draws", () => {
      const html = graphOf({});
      expect(html).toContain(`>${ESCAPED} edge</text>`);
      expect(html).not.toContain("<b>");
    });

    it("escapes it in the words for the edge that the graph leaves off", () => {
      const html = graphOf({ down0: "100" });
      expect(html).toContain(`>${ESCAPED} edge: off the graph to the right</text>`);
      expect(html).not.toContain("<b>");
    });
  });

  describe("writes the names of the sonars as the text they are in the picture from behind and the list of widths", () => {
    const NAME = `A<b>&"x"`;
    const ESCAPED = `A&lt;b&gt;&amp;"x"`;
    const SIDE = `S<i>&"y"`;
    const SIDE_ESCAPED = `S&lt;i&gt;&amp;"y"`;
    const viewNamed = (over: RawFields = {}): SectionView => {
      const input = inputFor(over);
      return coverageView({ ...input, names: { down: NAME, side: SIDE } });
    };

    it("escapes the name of down imaging in the width written under the picture from behind", () => {
      const html = viewNamed()["cov-svg"]?.html ?? "";
      expect(html).toMatch(new RegExp(`>${ESCAPED} [^<]+</text>`));
      expect(html).not.toContain("<b>");
    });

    it("escapes the names of down and side imaging in the rows of the list of widths", () => {
      const html = viewNamed()["fq-table"]?.html ?? "";
      expect(html).toContain(`<td>${ESCAPED}</td>`);
      expect(html).toContain(`<td>${SIDE_ESCAPED}, per side</td>`);
      expect(html).not.toContain("<b>");
      expect(html).not.toContain("<i>");
    });

    it("leaves the names as they are where a text API writes them: the message of a setting that stops the section and the caption of the screen", () => {
      const stopped = viewNamed({ down0: "0" });
      expect(stopped["vs-serr"]?.text).toBe(`Fix the ${NAME} angles in Settings.`);
      const caption = viewNamed()["cap-ds"]?.text ?? "";
      expect(caption.startsWith(`${NAME} `)).toBe(true);
      const stoppedSide = viewNamed({ side0: "0" });
      expect(stoppedSide["vs-serr"]?.text).toBe(`Fix the ${SIDE} angles in Settings.`);
    });
  });

  it("puts the words of the one edge that is ticked on the first line", () => {
    expect(notesOf(viewOf({ cone0: "100", "eq-ds": false }))).toEqual([
      ["24", "end", "2D edge: off the graph to the right"],
    ]);
    expect(notesOf(viewOf({ down0: "100", "eq-2d": false }))).toEqual([
      ["24", "end", "DownScan edge: off the graph to the right"],
    ]);
  });

  it("writes no words for an edge of a sonar that is not ticked, whatever its angle", () => {
    expect(leftOff(viewOf({ cone0: "100", "eq-2d": false }))).toEqual([]);
    expect(leftOff(viewOf({ down0: "100", "eq-ds": false }))).toEqual([]);
    expect(notesOf(viewOf({ cone0: "100", "eq-2d": false, "eq-ds": false }))).toEqual([]);
  });

  it("names the target's mark, to the right, where the target is beyond 40° from straight down", () => {
    // 40° exactly is on the graph: tan 40° is 0.83910 of the depth.
    const on = viewOf({ z: "1", x: "0.839" });
    expect(hasMark(on)).toBe(true);
    expect(leftOff(on)).toEqual([]);
    const off = viewOf({ z: "1", x: "0.8392" });
    expect(hasMark(off)).toBe(false);
    // The words stand on the line after the labels of the edges that are ticked.
    expect(notesOf(off)).toEqual([
      ["24", "start", "2D edge"],
      ["38", "start", "DownScan edge"],
      ["52", "end", "Target mark: off the graph to the right"],
    ]);
  });

  it("puts the words of the mark under those of the edges that are left off", () => {
    expect(notesOf(viewOf({ z: "5", x: "5", cone0: "119", down0: "119" }))).toEqual([
      ["24", "end", "2D edge: off the graph to the right"],
      ["38", "end", "DownScan edge: off the graph to the right"],
      ["52", "end", "Target mark: off the graph to the right"],
    ]);
    expect(notesOf(viewOf({ z: "5", x: "5", "eq-2d": false, "eq-ds": false }))).toEqual([
      ["24", "end", "Target mark: off the graph to the right"],
    ]);
  });

  it("names the target's mark where the target is as far to the side as the page allows", () => {
    const view = viewOf({ z: "0.01", x: "12000" });
    expect(toldOf(view, ["off-err"])).toEqual([NO_ERR]);
    expect(leftOff(view)).toEqual(["Target mark: off the graph to the right"]);
  });

  it("writes the same words in sv-SE and in imperial units, as they name no number and no length", () => {
    const sv = viewOf({ z: "5", x: "5", cone0: "119" }, SV);
    expect(notesOf(sv)).toEqual([
      ["24", "end", "2D edge: off the graph to the right"],
      ["38", "start", "DownScan edge"],
      ["52", "end", "Target mark: off the graph to the right"],
    ]);
    const imperial = coverageView({
      ...inputFor({ z: "5", x: "5", cone0: "119" }),
      fmt: createFormatter("en-US", "imperial"),
    });
    expect(notesOf(imperial)).toEqual(notesOf(sv));
    // The axis numbers still follow the locale.
    expect(textsOf(sv["off-graph"]?.html ?? "").slice(0, 7)).toEqual([
      "0",
      "5",
      "10",
      "15",
      "20",
      "25",
      "30",
    ]);
  });

  // The words state what the figure leaves off; where the figure shows nothing, they say nothing.
  it.each<[string, RawFields]>([
    ["a target depth of 0", { z: "0", x: "50", cone0: "119" }],
    ["a blank target depth", { z: "", x: "50", cone0: "119" }],
    ["a negative side distance", { z: "1", x: "-5", cone0: "119" }],
    ["a target below the bottom", { z: "50", x: "500", cone0: "119" }],
    ["a side distance over the limit", { z: "1", x: "12001", cone0: "119" }],
  ])("writes no words for the target's mark where it has no place: %s", (_what, fields) => {
    const view = viewOf(fields);
    expect(hasMark(view)).toBe(false);
    expect(leftOff(view)).toEqual(["2D edge: off the graph to the right"]);
  });

  it("writes no words while a setting stops the section, whose graph is empty", () => {
    for (const fields of [
      { dep: "0", cone0: "119" },
      { cone0: "0" },
      { cone0: "181" },
    ] as RawFields[]) {
      expect(withoutWords(viewOf(fields))["off-graph"]).toEqual({ html: "" });
    }
  });
});

describe("the label of the graph of a target off to the side tells what the graph leaves off", () => {
  const ONLY_LABEL = { "aria-label": GRAPH_LABEL };

  const labelOf = (view: SectionView): string | undefined =>
    view["off-graph"]?.attrs?.["aria-label"];

  /** The label, and after it one sentence for each of the words the graph writes, in their order. */
  const labelWith = (...words: string[]): string => [GRAPH_LABEL, ...words].join(". ");

  it("is the label of the markup, byte for byte", () => {
    const markup = readFileSync(`${__dirname}/../index.html`, "utf8");
    const written = /<svg [^>]*id="off-graph"[^>]*>/.exec(markup)?.[0] ?? "";
    expect(written).toContain(`role="img"`);
    expect(written).toContain(`aria-label="${GRAPH_LABEL}"`);
  });

  it.each<[string, RawFields, Setup]>([
    ["the page as it starts", {}, {}],
    ["in sv-SE", {}, SV],
    ["an edge at 40° exactly, which the graph draws", { cone0: "80" }, {}],
    ["a mark at 40° exactly, which the graph draws", { z: "1", x: "0.839" }, {}],
    ["a target with no place, beside edges that are on the graph", { z: "0", x: "50" }, {}],
    [
      "an edge of a sonar that is not ticked, whatever its angle",
      { cone0: "100", "eq-2d": false },
      {},
    ],
    ["no sonar ticked", { "eq-2d": false, "eq-ds": false }, {}],
  ])("is the label of the markup where nothing is left off: %s", (_what, fields, setup) => {
    const view = viewOf(fields, setup);
    expect(wordsOf(view)).toEqual([]);
    expect(view["off-graph"]?.attrs).toEqual(ONLY_LABEL);
  });

  it.each<[string, RawFields, Setup, string[]]>([
    ["a 2D edge beyond 40°", { cone0: "80.1" }, {}, [OFF_2D]],
    ["a DownScan edge beyond 40°", { down0: "80.1" }, {}, [OFF_DS]],
    ["both edges", { cone0: "119", down0: "149" }, {}, [OFF_2D, OFF_DS]],
    ["the target's mark", { z: "1", x: "0.8392" }, {}, [OFF_MARK]],
    ["the 2D edge and the mark", { z: "5", x: "5", cone0: "119" }, SV, [OFF_2D, OFF_MARK]],
    [
      "both edges and the mark",
      { z: "5", x: "5", cone0: "119", down0: "119" },
      {},
      [OFF_2D, OFF_DS, OFF_MARK],
    ],
    ["a target as far to the side as the page allows", { z: "0.01", x: "12000" }, {}, [OFF_MARK]],
    [
      "the edge named for the down imaging of another brand",
      { down0: "100" },
      OTHER_BRAND,
      ["Down Imaging edge: off the graph to the right"],
    ],
  ])(
    "adds a sentence for each of the words the graph writes: %s",
    (_what, fields, setup, words) => {
      const view = viewOf(fields, setup);
      expect(wordsOf(view)).toEqual(words);
      expect(labelOf(view)).toBe(labelWith(...words));
    },
  );

  it("says the words of the target's mark in the same wording as the graph, to the right and for no other side", () => {
    expect(labelOf(viewOf({ z: "1", x: "0.8392" }))).toBe(
      "How much too deep a target is drawn, in percent, versus its angle from straight down. Target mark: off the graph to the right",
    );
    for (const fields of [
      { cone0: "119", down0: "149" },
      { z: "5", x: "5", cone0: "119" },
    ] as RawFields[]) {
      expect(labelOf(viewOf(fields))).not.toMatch(/to the left/);
    }
  });

  it("writes a name as the text it is, since the value of an attribute is not parsed as markup", () => {
    const input = inputFor({ down0: "100" });
    const view = coverageView({ ...input, names: { ...input.names, down: `A&B "x"` } });
    expect(labelOf(view)).toBe(labelWith(`A&B "x" edge: off the graph to the right`));
  });

  it("gives the label of the markup back where the words are gone, and while a setting stops the section", () => {
    const words = viewOf({ z: "1", x: "0.8392" });
    expect(labelOf(words)).not.toBe(GRAPH_LABEL);
    expect(labelOf(viewOf({ z: "1", x: "0.8" }))).toBe(GRAPH_LABEL);
    for (const fields of [
      { dep: "0", cone0: "119" },
      { cone0: "0" },
      { cone0: "181" },
    ] as RawFields[]) {
      expect(viewOf(fields)["off-graph"]).toEqual({ html: "", attrs: ONLY_LABEL });
    }
  });
});

describe("the target's depth against the water (decision of 2026-12-02)", () => {
  const BOTTOM = "The target has to be at or above the bottom (10.0 m).";
  const messageOf = (fields: RawFields, setup: Setup = {}): string =>
    viewOf(fields, setup)["off-err"]?.text ?? "";

  // The depth of the water is 10 m. A target on the bottom is a target the page can draw (its
  // angle and its error are defined), one below it is not in the water.
  it.each<[string, RawFields, string]>([
    ["a target just below the bottom", { z: "10.01" }, BOTTOM],
    ["a target at 50 m in 10 m of water", { z: "50" }, BOTTOM],
    ["a target over the limit of 12,000 m", { z: "12001" }, BOTTOM],
    ["a target on the bottom", { z: "10" }, ""],
    ["a target just above the bottom", { z: "9.99" }, ""],
    ["a target near the surface", { z: "0.01" }, ""],
    [
      "a target of 0, which has its own message",
      { z: "0" },
      "Enter a target depth greater than 0 m.",
    ],
  ])("%s: %j", (_what, fields, message) => {
    expect(messageOf(fields)).toBe(message);
  });

  it("names the depth of the water in the unit and the locale of the page", () => {
    expect(messageOf({ dep: "7,5", z: "8" }, SV)).toBe(
      "The target has to be at or above the bottom (7,5 m).",
    );
  });

  it("shows the message, a dash for each of the seven results and no mark on the graph, for a target below the bottom", () => {
    const view = viewOf({ z: "50" });
    expect(toldOf(view, OFF)).toEqual([`t:${BOTTOM} [shown]`, ...Array(7).fill("t:—")]);
    expect(toldOf(view, ["off-graph"])).toEqual([withLabel(OFF_GRAPH_NO_MARK)]);
  });

  it("names the depth first when both the depth and the side distance are wrong, and the bottom before the side distance", () => {
    expect(messageOf({ z: "0", x: "-1" })).toBe("Enter a target depth greater than 0 m.");
    expect(messageOf({ z: "11", x: "-1" })).toBe(BOTTOM);
  });

  it("writes the results of a target on the bottom as for any target", () => {
    const view = viewOf({ z: "10", x: "2" });
    expect(toldOf(view, ["o-shown", "o-ang"])).toEqual(["t:10.2 m", "t:11°"]);
  });
});

describe("a fish passing under the boat (lines 731 to 747)", () => {
  // The rows whose fish is wrong (and the rows of the widths with a depth under the fish's)
  // differ from the earlier lines in one thing: those wrote only the message and hid the block,
  // and left the five results as they were; this page writes a dash for each (decision of
  // 2026-12-02), so these rows have 25 elements, not 20, and the digest of that view.
  const cases: ViewRow[] = [
    ["a fish depth of 0", { zf: "0" }, {}, 25, "6d5a1c29"],
    ["a blank fish depth", { zf: "" }, {}, 25, "6d5a1c29"],
    ["a fish at the bottom", { zf: "10" }, {}, 25, "b87921e6"],
    ["a fish below the bottom, in sv-SE", { dep: "7,5", zf: "8" }, SV, 25, "928fc3ce"],
    ["a fish just above the bottom", { zf: "9.9" }, {}, 25, "e4886ab9"],
    ["a blank distance to the side of the track", { y: "" }, {}, 25, "d93adcc6"],
    ["a text as the distance to the side", { y: "abc" }, {}, 25, "d93adcc6"],
    ["a negative distance to the side: refused", { y: "-2" }, {}, 25, "d93adcc6"],
    ["a distance to the side of minus zero: taken", { y: "-0" }, {}, 25, "e620c48a"],
    ["a speed of 0", { sog: "0" }, {}, 25, "3847e51d"],
    ["a blank speed", { sog: "" }, {}, 25, "3847e51d"],
    [
      "fish depth and side distance both wrong: the depth is named",
      { zf: "0", y: "" },
      {},
      25,
      "6d5a1c29",
    ],
    [
      "a fish below the bottom and a blank side distance: the bottom is named",
      { zf: "12", y: "" },
      {},
      25,
      "b87921e6",
    ],
    [
      "a blank side distance and no speed: the side distance is named",
      { y: "", sog: "0" },
      {},
      25,
      "d93adcc6",
    ],
    ["a fish to the side, inside both beams", { y: "2" }, {}, 25, "d251d3ea"],
    ["a fish outside the cone and inside the fan", { y: "2.83" }, {}, 25, "5396b052"],
    ["a fish outside both", { y: "3" }, {}, 25, "1e7566e4"],
    [
      "a fish inside the cone and outside the narrower fan",
      { y: "2" },
      { ui: { fds: "1" } },
      25,
      "1fd92565",
    ],
    ["a fish outside both, in sv-SE", { y: "3,5" }, SV, 25, "3b5df04a"],
    ["a speed in km/h", { sogu: "kmh", sog: "7.4" }, {}, 25, "a8b938dc"],
    [
      "values that are not round",
      { dep: "13.7", zf: "4.3", y: "1.1", sog: "3.7", dst: "2.5" },
      {},
      25,
      "a6b537ff",
    ],
    [
      "a slow boat: a long time in the beam",
      { sog: "0.05", zf: "9", y: "0.5" },
      {},
      25,
      "c0d422bc",
    ],
    [
      "a cone of 0° without 2D ticked: its rows are dashes",
      { "eq-2d": false, cone0: "0" },
      {},
      25,
      "5a43bf5d",
    ],
    [
      "a fan of 0° without down imaging ticked: its rows are dashes",
      { "eq-ds": false, down0: "0" },
      {},
      25,
      "5c0daa77",
    ],
  ];

  it.each(cases)("%s", (...row) => {
    expectView(row);
  });

  // The matrix of docs/SPEC.md 3.1 for the message of the fish: the field that fails, the
  // setup, the message.
  const wrong: [string, RawFields, Setup, string][] = [
    ["a fish depth of 0", { zf: "0" }, {}, "Enter a fish depth greater than 0 m."],
    ["a blank fish depth", { zf: "" }, {}, "Enter a fish depth greater than 0 m."],
    ["a fish at the bottom", { zf: "10" }, {}, "The fish has to be above the bottom (10.0 m)."],
    [
      "a fish below the bottom, in sv-SE",
      { dep: "7,5", zf: "8", z: "7" },
      SV,
      "The fish has to be above the bottom (7,5 m).",
    ],
    ["a blank side distance", { y: "" }, {}, "Enter a side distance of 0 m or more."],
    ["a negative side distance", { y: "-2" }, {}, "Enter a side distance of 0 m or more."],
    ["a side distance just under 0", { y: "-0.01" }, {}, "Enter a side distance of 0 m or more."],
    ["a speed of 0", { sog: "0" }, {}, "Enter a speed in Settings."],
    ["a blank speed", { sog: "" }, {}, "Enter a speed in Settings."],
  ];

  it.each(wrong)(
    "shows the message, hides the block and dashes the five results, and draws the screens without the fish: %s",
    (_what, fields, setup, message) => {
      const input = inputFor(fields, setup);
      const view = coverageView(input);
      expect(toldOf(view, ARCH)).toEqual([
        `t:${message} [shown]`,
        "[hidden]",
        "t:—",
        "t:—",
        "t:—",
        "t:—",
        "t:—",
      ]);
      // The rest of the section is written.
      expect(ownKeys(view)).toHaveLength(25);
      expect(toldOf(view, ["vs-serr", "off-err"])).toEqual([NO_ERR, NO_ERR]);
      expect(view["o-shown"]?.text).toMatch(/^(8[.,]2|7[.,]3) m$/);
      for (const kind of ["2d", "ds"] as const) {
        const texts = logTexts(drawn(kind, input));
        expect(texts.filter((text) => text.startsWith("fish"))).toEqual([]);
        expect(texts.filter((text) => text.startsWith("bottom"))).toHaveLength(1);
      }
    },
  );

  it("draws the screens of a wrong fish as the earlier lines draw them", () => {
    const input = inputFor({ zf: "0" });
    expect(logTexts(drawn("2d", input))).toEqual([
      "5@69@89.33333333333333",
      "10@69@158.66666666666666",
      "now@68@11",
      "bottom 10.0 m@8@147.66666666666666",
    ]);
    expect(logSum(drawn("2d", input))).toBe("43:dcae35b3");
    expect(logSum(drawn("ds", input))).toBe("43:4cf408d5");
  });

  it("writes the arch of a fish inside the cone, and that there is none outside it", () => {
    const toTheSide = [
      NO_ERR,
      "[shown]",
      "t:6.3 m",
      "t:6.6 m",
      "t:0.30 m",
      "t:3.8 s (3.9 m of travel)",
      "t:0.32 s (0.33 m of travel)",
    ];
    expect(toldOf(viewOf({ y: "2" }), ARCH)).toEqual(toTheSide);
    // A distance to the other side is not taken as the same distance: it is refused.
    expect(toldOf(viewOf({ y: "-2" }), ARCH)[0]).toBe(
      "t:Enter a side distance of 0 m or more. [shown]",
    );
    expect(toldOf(viewOf({ y: "0.01" }), ARCH)[0]).toBe(NO_ERR);
    expect(toldOf(viewOf({ y: "2.83" }), ARCH)).toEqual([
      NO_ERR,
      "[shown]",
      "t:no arch, fish outside the cone",
      "t:—",
      "t:—",
      "t:cone reaches 2.8 m to the side at 6.0 m",
      "t:0.34 s (0.35 m of travel)",
    ]);
    expect(toldOf(viewOf({ y: "3" }), ARCH)).toEqual([
      NO_ERR,
      "[shown]",
      "t:no arch, fish outside the cone",
      "t:—",
      "t:—",
      "t:cone reaches 2.8 m to the side at 6.0 m",
      "t:never, outside the 51° fan",
    ]);
    expect(toldOf(viewOf({ y: "2" }, { ui: { fds: "1" } }), ARCH)).toEqual([
      NO_ERR,
      "[shown]",
      "t:6.3 m",
      "t:6.6 m",
      "t:0.30 m",
      "t:3.8 s (3.9 m of travel)",
      "t:never, outside the 30° fan",
    ]);
  });

  it("gives a dash for a beam of 0° that is not ticked", () => {
    // The earlier page took a fish exactly on the edge of such a beam (it reaches 0 m to the
    // side) for inside it and wrote "6.0 m", "0.00 m", "0.00 s" in the hidden rows. Settings
    // refuse 0° for a sonar that is ticked, so no row shows the edge; the hidden rows hold dashes.
    expect(toldOf(viewOf({ "eq-2d": false, cone0: "0" }), ARCH)).toEqual([
      NO_ERR,
      "[shown]",
      "t:—",
      "t:—",
      "t:—",
      "t:—",
      "t:0.31 s (0.31 m of travel)",
    ]);
    expect(toldOf(viewOf({ "eq-ds": false, down0: "0" }), ARCH).slice(-1)).toEqual(["t:—"]);
  });

  it("writes the fish's numbers as the locale writes them, and the times at the speed in metres a second", () => {
    expect(toldOf(viewOf({ y: "3,5" }, SV), ARCH)).toEqual([
      NO_ERR,
      "[shown]",
      "t:no arch, fish outside the cone",
      "t:—",
      "t:—",
      "t:cone reaches 2,8 m to the side at 6,0 m",
      "t:never, outside the 51° fan",
    ]);
    expect(toldOf(viewOf({ sogu: "kmh", sog: "7.4" }), ARCH)).toEqual([
      NO_ERR,
      "[shown]",
      "t:6.0 m",
      "t:6.6 m",
      "t:0.62 m",
      "t:2.7 s (5.6 m of travel)",
      "t:0.15 s (0.31 m of travel)",
    ]);
  });
});

describe("what stands over the two screens (lines 752 and 753)", () => {
  const cases: ViewRow[] = [
    ["a thickness that is not round", { dst: "2.55" }, {}, 25, "2b61d23e"],
    ["a thickness that is not round, in sv-SE", { dst: "2,55" }, SV, 25, "cafb1eea"],
  ];

  it.each(cases)("%s", (...row) => {
    expectView(row);
  });
});

describe("the screen time (decision of 2026-12-02: no silent 20 s)", () => {
  const MESSAGE = "Enter a screen time greater than 0 s.";
  const messageOf = (fields: RawFields, setup: Setup = {}): string =>
    viewOf(fields, setup)[SCREEN_TIME_ERR]?.text ?? "";
  const fishLabels = (fields: RawFields, kind: "2d" | "ds"): string[] =>
    logTexts(drawn(kind, inputFor(fields))).filter((text) => text.startsWith("fish"));

  it.each<[string, RawFields, string]>([
    ["blank", { scrT: "" }, MESSAGE],
    ["a text", { scrT: "abc" }, MESSAGE],
    ["0", { scrT: "0" }, MESSAGE],
    ["minus zero", { scrT: "-0" }, MESSAGE],
    ["negative", { scrT: "-5" }, MESSAGE],
    ["just under 0", { scrT: "-0.01" }, MESSAGE],
    ["just over 0", { scrT: "0.01" }, ""],
    ["the page's 20 s", { scrT: "20" }, ""],
    ["a comma decimal", { scrT: "7,5" }, ""],
    ["a long time", { scrT: "3600" }, ""],
  ])("a screen time that is %s: the message is %j", (_what, fields, message) => {
    expect(messageOf(fields)).toBe(message);
    expect(viewOf(fields)[SCREEN_TIME_ERR]?.hidden).toBe(message === "");
  });

  it("writes everything else of the section as it is for a right time", () => {
    const wrong = viewOf({ scrT: "0" });
    const right = viewOf({});
    for (const key of KEYS.filter((k: string) => k !== SCREEN_TIME_ERR)) {
      expect([key, wrong[key]]).toEqual([key, right[key]]);
    }
  });

  it.each(["", "abc", "0", "-5"])(
    "draws both screens without the fish for a screen time of %j, and with it for a right time",
    (scrT) => {
      for (const kind of ["2d", "ds"] as const) {
        expect(fishLabels({ scrT }, kind)).toEqual([]);
        expect(fishLabels({ scrT: "20" }, kind)).toHaveLength(1);
        // The bottom and the depth marks are drawn all the same.
        const texts = logTexts(drawn(kind, inputFor({ scrT })));
        expect(texts.filter((text) => text.startsWith("bottom"))).toHaveLength(1);
      }
    },
  );

  it("is quiet while a check of Settings stops the section, and when the time is right again", () => {
    expect(viewOf({ dep: "0", scrT: "0" })[SCREEN_TIME_ERR]).toEqual({ text: "", hidden: true });
    expect(viewOf({ scrT: "20" })[SCREEN_TIME_ERR]).toEqual({ text: "", hidden: true });
  });
});

describe("the two screens (drawScreen, lines 648 to 692, and lines 748 to 751)", () => {
  const cases: ScreenRow[] = [
    ["the page as it starts", {}, {}, "45:abfc041b", "45:103e343e"],
    ["the page as it starts, in sv-SE", {}, SV, "45:414ae487", "45:ca665662"],
    ["at the page's size", {}, { size: PAGE_SIZE }, "49:d76246eb", "49:bdca2c8a"],
    ["on a canvas of another shape", {}, { size: [51, 97] }, "45:a4b038a0", "45:87ed80b7"],
    ["without a font in the style", {}, { theme: {} }, "45:556d9e4d", "45:270eae34"],
    ["a wrong depth: the screens are cleared", { dep: "0" }, {}, CLEARED, CLEARED],
    ["a wrong cone: the screens are cleared", { cone0: "0" }, {}, CLEARED, CLEARED],
    ["a wrong down fan: the screens are cleared", { down0: "150" }, {}, CLEARED, CLEARED],
    ["only 2D ticked: one screen", { "eq-ds": false }, {}, "45:abfc041b", NOTHING],
    ["only down imaging ticked: one screen", { "eq-2d": false }, {}, NOTHING, "45:103e343e"],
    ["neither ticked: no screen", { "eq-2d": false, "eq-ds": false }, {}, NOTHING, NOTHING],
    ["the second frequencies", {}, { ui: { f2d: "1", fds: "1" } }, "45:b96fa19b", "45:40d08871"],
    [
      "a screen time of 0: no fish, and its message",
      { scrT: "0" },
      {},
      "43:dcae35b3",
      "43:4cf408d5",
    ],
    [
      "a blank screen time: no fish, and its message",
      { scrT: "" },
      {},
      "43:dcae35b3",
      "43:4cf408d5",
    ],
    [
      "a negative screen time: no fish, and its message",
      { scrT: "-5" },
      {},
      "43:dcae35b3",
      "43:4cf408d5",
    ],
    ["a screen time of 40 s", { scrT: "40" }, {}, "45:d8f73300", "45:103e343e"],
    ["a screen time of 7.5 s", { scrT: "7.5" }, {}, "45:06e09991", "45:54de2a3f"],
    ["a screen time of half a second", { scrT: "0.5" }, {}, "45:51c791fb", "45:f2e9d24e"],
    [
      "a depth of 3 m: the screen reaches 5 m",
      { dep: "3", zf: "2" },
      {},
      "49:3baff319",
      "49:680eaf0b",
    ],
    [
      "a depth of 4 m: the screen reaches 10 m",
      { dep: "4", zf: "2" },
      {},
      "71:62d36c52",
      "71:e11db995",
    ],
    [
      "a depth of 6 m: the screen reaches 10 m",
      { dep: "6", zf: "4" },
      {},
      "71:7d542543",
      "71:caafb69b",
    ],
    [
      "a depth of 8 m: the screen reaches 10 m",
      { dep: "8", zf: "5" },
      {},
      "67:90ac6d7a",
      "67:7a164b2a",
    ],
    [
      "a depth of 8.1 m: the screen reaches 15 m",
      { dep: "8.1", zf: "5" },
      {},
      "49:e5cbee24",
      "49:2b9cabfa",
    ],
    [
      "a depth of 11.99 m: the screen reaches 15 m",
      { dep: "11.99" },
      {},
      "45:ad7d3a53",
      "45:c26e1469",
    ],
    [
      "a depth of 12.01 m: the screen reaches 20 m",
      { dep: "12.01" },
      {},
      "56:eae013ab",
      "56:bc9df54c",
    ],
    [
      "a depth of 20 m: the screen reaches 25 m",
      { dep: "20", zf: "12" },
      {},
      "67:ee0bc56c",
      "67:214c748d",
    ],
    [
      "a depth of 24 m: the screen reaches 30 m",
      { dep: "24", zf: "12" },
      {},
      "45:875bffa9",
      "45:f71e116f",
    ],
    [
      "a depth of 48 m: the screen reaches 60 m",
      { dep: "48", zf: "30" },
      {},
      "82:7b711c59",
      "82:7ab58057",
    ],
    [
      "a depth of 50 m: the screen reaches 80 m",
      { dep: "50", zf: "30" },
      {},
      "56:5f4f4517",
      "56:7aafb6c6",
    ],
    [
      "a depth of 130 m: the screen reaches 200 m",
      { dep: "130", zf: "60" },
      {},
      "100:a56c1165",
      "100:c81751bc",
    ],
    ["shallow water", { dep: "0.6", zf: "0.4" }, {}, "45:c63eda6f", "45:787cce79"],
    ["no fish: a wrong fish depth", { zf: "0" }, {}, "43:dcae35b3", "43:4cf408d5"],
    ["no fish: no speed", { sog: "0" }, {}, "43:dcae35b3", "43:4cf408d5"],
    ["no fish: a blank side distance", { y: "" }, {}, "43:dcae35b3", "43:4cf408d5"],
    ["a fish to the side, inside both beams", { y: "2" }, {}, "45:1e41e0e1", "45:a2bb8906"],
    [
      "no fish: a negative side distance, which is refused",
      { y: "-2" },
      {},
      "43:dcae35b3",
      "43:4cf408d5",
    ],
    ["a fish outside the cone and inside the fan", { y: "2.83" }, {}, "45:33f04a20", "45:2938d4d6"],
    ["a fish outside both", { y: "3" }, {}, "45:33f04a20", "45:e9b0659a"],
    [
      "a fish inside the cone and outside the narrower fan",
      { y: "2" },
      { ui: { fds: "1" } },
      "45:1e41e0e1",
      "45:fdcf4c11",
    ],
    ["a fish near the surface", { zf: "0.5" }, {}, "45:f487f117", "45:7ee92a51"],
    ["a fish just above the bottom", { zf: "9.9" }, {}, "49:d4862838", "49:c0e7f531"],
    ["a fast boat", { sog: "12" }, {}, "45:fa1e77dd", "45:103e343e"],
    ["a slow boat", { sog: "0.3" }, {}, "45:ea54b928", "45:09e5c512"],
    ["a speed in km/h", { sogu: "kmh", sog: "7.4" }, {}, "45:d8f73300", "45:103e343e"],
    ["a thick fan", { dst: "20", y: "1" }, {}, "45:569cde55", "45:31e7cf4a"],
    [
      "a slow boat, a fish to the side under a thick fan",
      { sog: "0.7", dst: "28", y: "2.5" },
      {},
      "45:e6704671",
      "45:bb6b7c8b",
    ],
    [
      "a slower boat, a fish to the side under a fan of 10°",
      { sog: "0.3", dst: "10", y: "2.5" },
      {},
      "45:b0012fb7",
      "45:6adeb904",
    ],
    ["wide beams", { cone0: "110", down0: "140", y: "4" }, {}, "49:4530cff4", "49:88bf49cb"],
    ["narrow beams", { cone0: "9", down0: "7" }, {}, "45:aae20938", "45:5951faed"],
    [
      "values that are not round",
      { dep: "13.7", zf: "4.3", y: "1.1", sog: "3.7", dst: "2.5", scrT: "17" },
      {},
      "60:4f0183cb",
      "60:c337fdc2",
    ],
    [
      "values that are not round, in sv-SE",
      { dep: "13,7", zf: "4,3", y: "1,1", sog: "3,7", dst: "2,5", scrT: "17" },
      SV,
      "60:9c3a9fbf",
      "60:78219012",
    ],
    ["another brand", {}, OTHER_BRAND, "45:d61e1d9e", "45:53652f0b"],
    // A line of the picture exactly at the limit of the fish's mark: the screen reaches 50 m,
    // the mark is 0.25 m thick to either side of 6 m, and line 42 is at 6.25 m. It is water.
    [
      "a depth of 40 m: the line at the very limit of the fish's mark is not part of it",
      { dep: "40" },
      {},
      "71:d10a7160",
      "71:51197987",
    ],
    [
      "a depth of 17.5 m, a fish at 3 m: the same at a range of 25 m",
      { dep: "17.5", zf: "3" },
      {},
      "71:91656391",
      "71:8e6f29cc",
    ],
    // A line of the picture exactly at the limit of the bottom line: the screen reaches 250 m,
    // the bottom line is 1.5 m thick, and line 172 is at 187.5 m. It is the band below.
    [
      "a depth of 186 m: the line at the very limit of the bottom line is not part of it",
      { dep: "186" },
      {},
      "122:e010c23e",
      "122:52b3abb5",
    ],
    // The pairs below stand on either side of a limit of the picture, 0.1 mm apart.
    [
      "a fish whose mark just reaches one more line of the down screen",
      { zf: "5.8442" },
      {},
      "45:d060f923",
      "45:145ef3f3",
    ],
    ["a fish whose mark just misses that line", { zf: "5.8443" }, {}, "45:a7908731", "45:738cfb73"],
    [
      "a fish whose arch just reaches one more line of the 2D screen",
      { zf: "5.8892" },
      {},
      "45:df9bb7f8",
      "45:093e4dfb",
    ],
    ["a fish whose arch just misses that line", { zf: "5.8893" }, {}, "45:70294c5d", "45:df45de5b"],
    [
      "at 6 m, a mark that just reaches one more line of the down screen",
      { dep: "6", zf: "2.9446" },
      {},
      "67:81d190db",
      "67:88eb0cfc",
    ],
    [
      "at 6 m, a mark that just misses it",
      { dep: "6", zf: "2.9447" },
      {},
      "67:e6182d5f",
      "67:50a5bc9f",
    ],
    [
      "at 6 m, an arch that just reaches one more line of the 2D screen",
      { dep: "6", zf: "2.9846" },
      {},
      "67:5fc16df0",
      "67:e12c7447",
    ],
    [
      "at 6 m, an arch that just misses it",
      { dep: "6", zf: "2.9847" },
      {},
      "67:d7e27e62",
      "67:f87f9bbd",
    ],
    [
      "a bottom line that just takes one more line of the screen",
      { dep: "10.1204" },
      {},
      "45:33eae5a6",
      "45:bc9d839a",
    ],
    ["a bottom line that just leaves it", { dep: "10.1203" }, {}, "45:7ed538d8", "45:2027e07c"],
    [
      "at 20 m, a bottom line that just takes one more line",
      { dep: "19.9222", zf: "12" },
      {},
      "67:539757a6",
      "67:e6e014d7",
    ],
    [
      "at 20 m, a bottom line that just leaves it",
      { dep: "19.9221", zf: "12" },
      {},
      "67:ccad26f3",
      "67:87b17994",
    ],
    // The side distances below are 6 m times the tangent of half the first angle, written in
    // full: the cone's 50° (legacy line 656, `h <= lim`) and the fan's 51° (line 657). On the
    // limit the arch's top and the mark are drawn, and the label calls the fish seen (line 685).
    [
      "a fish exactly on the edge of the cone: the top of its arch is drawn",
      { y: "2.7978459489299916" },
      {},
      "45:12ac1b1e",
      "45:958aaddb",
    ],
    [
      "a fish exactly on the edge of the fan: its mark is drawn, outside the cone",
      { y: "2.8618531961889606" },
      {},
      "45:33f04a20",
      "45:9e597e3c",
    ],
  ];

  it.each(cases)("%s", (...row) => {
    expectScreens(row);
  });

  it.each([
    ["the edge of the cone", "2.7978459489299916", "fish 6.6 m@46@95.80104285767932", "2d"],
    ["the edge of the fan", "2.8618531961889606", "fish 6.6 m@46@96.1796548676612", "ds"],
  ] as const)(
    "calls a fish seen when it is exactly on %s (legacy line 685)",
    (_what, y, label, kind) => {
      const log = drawn(kind, inputFor({ y }));
      expect(logTexts(log).filter((text) => text.startsWith("fish"))).toEqual([label]);
    },
  );

  it("calls a fish outside the beam when it is on the fan's edge and the screen is the cone's", () => {
    const log = drawn("2d", inputFor({ y: "2.8618531961889606" }));
    expect(logTexts(log).filter((text) => text.startsWith("fish"))).toEqual([
      "fish outside the beam@46@99.2",
    ]);
  });

  /** The log of a screen of the page as it starts, at the page's size, for the picture that is put. */
  const pageLog = (picture: string): Entry[] => [
    ["createImageData", 360, 230, { $: "ImageData", w: 360, h: 230, fnv1a: "6894a8c5" }],
    ["putImageData", { $: "ImageData", w: 360, h: 230, fnv1a: picture }, 0, 0],
    ["=font", `11px ${FONT_DATA}`],
    ["=textAlign", "right"],
    ["=strokeStyle", "rgba(255,255,255,0.15)"],
    ["setLineDash", [2, 6]],
    ["beginPath"],
    ["moveTo", 0, 85.33333333333333],
    ["lineTo", 334, 85.33333333333333],
    ["stroke"],
    ["setLineDash", []],
    ["=fillStyle", "rgba(0,0,0,0.6)"],
    ["fillRect", 335, 77.33333333333333, 24, 14],
    ["=fillStyle", "#ffffff"],
    ["fillText", "5", 357, 89.33333333333333],
    ["=strokeStyle", "rgba(255,255,255,0.15)"],
    ["setLineDash", [2, 6]],
    ["beginPath"],
    ["moveTo", 0, 154.66666666666666],
    ["lineTo", 334, 154.66666666666666],
    ["stroke"],
    ["setLineDash", []],
    ["=fillStyle", "rgba(0,0,0,0.6)"],
    ["fillRect", 335, 146.66666666666666, 24, 14],
    ["=fillStyle", "#ffffff"],
    ["fillText", "10", 357, 158.66666666666666],
    ["=fillStyle", "rgba(0,0,0,0.6)"],
    ["fillRect", 324, 0, 36, 14],
    ["=fillStyle", "#ffffff"],
    ["fillText", "now", 356, 11],
    ["=strokeStyle", "rgba(255,255,255,0.35)"],
    ["setLineDash", [3, 4]],
    ["beginPath"],
    ["moveTo", 180, 14],
    ["lineTo", 180, 224],
    ["stroke"],
    ["setLineDash", []],
    ["=textAlign", "left"],
    ["measureText", "fish 6.0 m", { font: `11px ${FONT_DATA}`, width: 66.015625 }],
    ["=fillStyle", "rgba(0,0,0,0.65)"],
    ["fillRect", 186, 76.2, 74.015625, 15],
    ["=fillStyle", "#ffffff"],
    ["fillText", "fish 6.0 m", 190, 87.2],
    ["=textAlign", "left"],
    ["measureText", "bottom 10.0 m", { font: `11px ${FONT_DATA}`, width: 85.8203125 }],
    ["=fillStyle", "rgba(0,0,0,0.65)"],
    ["fillRect", 4, 136.66666666666666, 93.8203125, 15],
    ["=fillStyle", "#ffffff"],
    ["fillText", "bottom 10.0 m", 8, 147.66666666666666],
  ];

  it("draws both screens at the page's size as the earlier lines do, entry for entry", () => {
    const input = inputFor();
    expect(drawn("2d", input, PAGE_SIZE)).toEqual(pageLog("1a3dfb8b"));
    expect(drawn("ds", input, PAGE_SIZE)).toEqual(pageLog("5e2d7241"));
  });

  it("writes the depth marks, the fish and the bottom where the earlier lines write them", () => {
    const texts = (fields: RawFields, setup: Setup = {}): string[] =>
      logTexts(drawn("2d", inputFor(fields, setup)));
    // On this canvas, a third of the page's, the fish's plate covers the mark of 5 m: it keeps its line only.
    expect(texts({})).toEqual([
      "10@69@158.66666666666666",
      "now@68@11",
      "fish 6.0 m@46@87.2",
      "bottom 10.0 m@8@147.66666666666666",
    ]);
    expect(texts({ y: "3" })).toEqual([
      "10@69@158.66666666666666",
      "now@68@11",
      "fish outside the beam@46@99.2",
      "bottom 10.0 m@8@147.66666666666666",
    ]);
    expect(texts({ dep: "6", zf: "4" })).toEqual([
      "2@69@61.6",
      "4@69@103.2",
      "6@69@144.8",
      "8@69@186.4",
      "now@68@11",
      "fish 4.0 m@46@87.2",
      "bottom 6.0 m@8@133.8",
    ]);
    expect(texts({ dep: "48", zf: "30" })).toEqual([
      "10@69@54.666666666666664",
      "20@69@89.33333333333333",
      "30@69@124",
      "40@69@158.66666666666666",
      "50@69@193.33333333333334",
      "now@68@11",
      "fish 30.0 m@46@108",
      "bottom 48.0 m@8@175.4",
    ]);
    expect(texts({ dep: "50", zf: "30" })).toEqual([
      "50@69@150",
      "75@69@215",
      "now@68@11",
      "fish 30.0 m@46@82",
      "bottom 50.0 m@8@139",
    ]);
  });

  it("writes the texts of the screens as the locale writes them", () => {
    const input = inputFor(
      { dep: "13,7", zf: "4,3", y: "1,1", sog: "3,7", dst: "2,5", scrT: "17" },
      SV,
    );
    for (const kind of ["2d", "ds"] as const) {
      expect(logTexts(drawn(kind, input))).toEqual([
        "5@69@72",
        "10@69@124",
        "15@69@176",
        "now@68@11",
        "fish 4,4 m@46@50.16006932403807",
        "bottom 13,7 m@8@151.48",
      ]);
    }
  });

  it("sets a font without a family when the style names none, as the earlier page does", () => {
    const log = drawn("2d", inputFor({}, { theme: {} }));
    expect(log.filter((entry) => entry[0] === "=font")).toEqual([["=font", "11px "]]);
  });

  it("clears the canvas while the section is wrong, and draws the whole screen once it is right again", () => {
    for (const kind of ["2d", "ds"] as const) {
      const { surface, log } = recordingSurface(STAND_IN[0], STAND_IN[1], standInMeasure);
      PAINTERS[kind](surface, inputFor({ dep: "0" }));
      PAINTERS[kind](surface, inputFor({ cone1: "120" }));
      PAINTERS[kind](surface, inputFor({ dst: "" }));
      const clear = ["clearRect", 0, 0, STAND_IN[0], STAND_IN[1]];
      expect(log).toEqual([clear, clear, clear]);
      PAINTERS[kind](surface, inputFor());
      expect(logSum(log.slice(3))).toBe(kind === "2d" ? "45:abfc041b" : "45:103e343e");
    }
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

/** The section of the page 2D and DownScan is recorded in. */
const SECTION_FILE = "vs";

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

/** A section without a file and without a line in the index: nothing was written and nothing drawn. */
const NO_FILE: Pick<RecordedFile, "patches"> = { patches: {} };

/** The section file of a scenario and scheme (`<scenario>/<scheme>`), or the file the index says it equals. */
function sectionFile(at: string): Pick<RecordedFile, "patches" | "canvases"> {
  let path = `${at}/${SECTION_FILE}.json`;
  for (let equal = index.omitted[path]; equal !== undefined; equal = index.omitted[path])
    path = equal;
  return existsSync(`${RECORDED}/${path}`) ? read<RecordedFile>(path) : NO_FILE;
}

/** A value of a section file, read where a `same` says it is. */
function resolved<T extends object>(
  at: string,
  key: string,
  held: (file: Pick<RecordedFile, "patches" | "canvases">) => T | Same | undefined,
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
 * The element whose rows the browser puts into a table body: the script writes
 * `<tr>` rows straight into the table `fq-table` (line 703), and `innerHTML`
 * reads them back inside a `<tbody>`.
 */
const TABLE = "fq-table";

/**
 * The attributes of a patch of the view as a recording holds them
 * (fixtures/README.md): each under the name the element has it by, in that
 * name's own case, with its value. This is the one place that knows it, so the
 * `viewBox` the view sets on the picture from behind is compared with the
 * recorded one, name and value. The value is also pinned in the first part,
 * against the earlier lines.
 */
const attrsAsRecorded = (attrs: Readonly<Record<string, string>>): Record<string, string> => ({
  ...attrs,
});

/**
 * A patch of the view as the recorder holds it (fixtures/README.md): a content
 * that was written is held as text and as html, whichever way it was written.
 */
function asRecorded(key: string, patch: ElementPatch): RecordedPatch {
  const out: RecordedPatch = {};
  // Three texts of the presets are put back as the recordings hold them (`earlier-wording.ts`).
  if (patch.text !== undefined) {
    out.text = asEarlier(patch.text);
    out.html = escaped(out.text);
  }
  if (patch.html !== undefined) {
    const html = asEarlier(patch.html);
    out.html = key === TABLE ? `<tbody>${asRead(html)}</tbody>` : asRead(html);
    out.text = out.html.replace(/<[^>]*>/g, "");
  }
  if (patch.hidden !== undefined) out.hidden = patch.hidden;
  if (patch.attrs !== undefined) out.attrs = attrsAsRecorded(patch.attrs);
  return out;
}

/**
 * The elements of `KEYS` that are also marked with a sonar in the page's
 * markup (`data-eq`), with their mark. The earlier page hides each with its
 * sonar (`applyEq`, line 269, which is `hiddenFor` of `settings.ts` and the
 * shell's to apply), so their recorded patch holds a `hidden` that the view of
 * this module does not write.
 */
const MARKED: Readonly<Record<string, string>> = { "cap-2d": "2d", "cap-ds": "ds" };

/** The patches of `BLANKED` for these elements, as the recorder holds them. */
const blankedAsRecorded = (keys: readonly string[]): Record<string, RecordedPatch> =>
  Object.fromEntries(
    keys
      .filter((key) => key !== SCREEN_TIME_ERR)
      .map((key) => [key, asRecorded(key, BLANKED[key] ?? {})]),
  );

/** The seven results of the target, which a wrong target blanks. */
const TARGET_RESULTS = ["o-shown", "o-err", "o-ang", "o-in2d", "o-inds", "o-max2d", "o-maxds"];

/** The five results of the fish, which a wrong fish blanks. */
const ARCH_RESULTS = ["a-top", "a-end", "a-h", "a-len", "ds-len"];

const SCENARIOS = index.scenarios.map((scenario) => scenario.name);
const PAIRS = SCENARIOS.flatMap((name) =>
  index.schemes.map((scheme): [string, string] => [name, scheme]),
);

/**
 * Whether the earlier page rendered the section: it is open and not hidden,
 * which it is when neither 2D nor down imaging is ticked (line 1808, and the
 * `data-eq` of the section).
 */
const isRendered = (scenario: RecordedScenario): boolean =>
  scenario.ui.open.vs === true &&
  (scenario.fields["eq-2d"] === true || scenario.fields["eq-ds"] === true);

/**
 * The recordings whose page showed no message here and drew everything, and
 * which now stop at "Fix the SideScan angles in Settings.", because side
 * imaging's angles are checked before its fans are listed (decision of
 * 2026-12-02). Old, in the recording: the table lists a fan of 91°, of 0° or
 * the like and both screens are drawn. New: the message, the blanked elements
 * of `BLANKED` and both screens cleared.
 */
const NOW_STOPPED_BY_SIDE_ANGLES = new Set(["side-91", "side-zero", "sso-negative", "sso-over"]);

/**
 * The two recordings of a sonar that is not ticked whose angle Settings would
 * refuse (a cone of 0°; a down fan and the thickness of 0°), and the rows of that
 * sonar that the page hides. Old, in the recording: the rows hold values worked
 * out from the refused angle ("0.00 m across", "no, outside (edge at 0°)",
 * "0.00 s (0.00 m of travel)", "2D sonar Medium CHIRP 83 kHz, 0° cone"). New: a
 * dash in each (decision of 2026-12-02: the page writes no value it cannot stand
 * behind). The rows of the other sonar are as recorded.
 */
const NOW_DASHED = new Map<string, readonly string[]>([
  ["off-2d-invalid", ["o-cone", "o-in2d", "o-max2d", "a-top", "a-end", "a-h", "a-len", "cap-2d"]],
  ["off-ds-invalid", ["o-fan", "o-inds", "o-maxds", "ds-len", "cap-ds"]],
]);

/**
 * The recordings whose graph of a target off to the side leaves something off
 * (decision of 2026-12-02), and the words it has now. `vs-target-outside`: a
 * target far to the side, beyond 40° from straight down. Old: no mark on the
 * graph and no word of it. New: the same graph with the words "Target mark:
 * off the graph to the right" on the line after the labels of the two edges,
 * which are on the graph. Nothing else of the recording differs.
 */
const NOW_WORDS = new Map<string, readonly string[]>([["vs-target-outside", [OFF_MARK]]]);

/**
 * The recordings whose page accepted a value that is refused now (decision of
 * 2026-12-02), by what the earlier page showed and what this page shows.
 * `dep-small`: a target of 8 m in water of 0.01 m. Old: the results of the
 * target and a mark on its graph. New: "The target has to be at or above the
 * bottom (0.01 m).", dashes, and the graph without the mark.
 * `vs-fish-side-negative`: a fish at a negative distance to the side. Old: its
 * arch was drawn as for the same distance to the other side, and both screens
 * drew the fish. New: "Enter a side distance of 0 m or more.", the block of
 * results hidden and its five results dashes, and both screens drawn without
 * the fish.
 * `vs-screen-time-zero`: a screen time of 0. Old: both screens drew the fish
 * as for 20 s, with no message. New: "Enter a screen time greater than 0 s.",
 * and both screens drawn without the fish.
 */
const NOW_WITHOUT_FISH = new Set<string>(["vs-fish-side-negative", "vs-screen-time-zero"]);

/** The canvas of each screen. */
const CANVASES = { "2d": CANVAS_2D, ds: CANVAS_DS } as const;
const KINDS = ["2d", "ds"] as const;

/**
 * Everything the earlier lines of one screen read once they draw it (lines 648
 * to 692 and 748 to 749), as one text: the depth, the angle of the chosen
 * frequency, for down imaging the fan's thickness, the fish's depth and
 * distance to the side, the speed in metres a second, the screen time, the
 * locale and the font. The size of the canvas and what it measures come from
 * the recording of the canvas.
 *
 * Two tests use it together, because a picture at the page's size is slow to
 * draw here (see `STAND_IN`). The first draws every recorded screen on a low
 * canvas and requires the picture of the first recording with the same text:
 * so the painter reads nothing of its input but what is in this text. The
 * second can then draw the page-size picture once for each text, and compares
 * it with the recorded log of every recording that has that text.
 */
function screenReads(kind: Kind, scenario: RecordedScenario, input: Input): string {
  const a = input.settings;
  const beam =
    kind === "2d"
      ? (a.cone[Number(scenario.ui.f2d)] ?? a.cone[0])
      : (a.down[Number(scenario.ui.fds)] ?? a.down[0]);
  return JSON.stringify([
    kind,
    a.dep,
    beam?.a,
    kind === "ds" ? a.dst : null,
    scenario.fields.zf,
    scenario.fields.y,
    a.ms,
    scenario.fields.scrT,
    scenario.locale,
    scenario.theme["--font-data"],
  ]);
}

/** The size of the canvas on which every recorded screen is drawn once more, in pixels. */
const LOW = [48, 30] as const;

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

  it("has recordings with the section rendered and without, and with each screen drawn and without", () => {
    const rendered = PAIRS.filter(([name]) => isRendered(scenarioOf(name)));
    const with2d = rendered.filter(([name, scheme]) =>
      recordedCanvas(`${name}/${scheme}`, "scr2d"),
    );
    const withDs = rendered.filter(([name, scheme]) =>
      recordedCanvas(`${name}/${scheme}`, "scrds"),
    );
    const wrong = rendered.filter(
      ([name, scheme]) => recorded(`${name}/${scheme}`, "vs-serr")?.hidden === false,
    );
    expect([PAIRS.length, rendered.length, with2d.length, withDs.length, wrong.length]).toEqual([
      336, 206, 170, 170, 26,
    ]);
  });

  it("has recordings of every message of the section, with the first brand's name", () => {
    const seen = new Set<string>();
    for (const [name, scheme] of PAIRS) {
      for (const key of ["vs-serr", "off-err", "arch-err"]) {
        const text = recorded(`${name}/${scheme}`, key)?.text;
        if (text !== undefined) seen.add(`${key}: ${text.replace(/\(\d.*$/, "(…")}`);
      }
    }
    expect([...seen].sort()).toEqual([
      "arch-err: ",
      "arch-err: Enter a fish depth greater than 0 m.",
      "arch-err: Enter a side distance of 0 m or more.",
      "arch-err: Enter a speed in Settings.",
      "arch-err: The fish has to be above the bottom (…",
      "off-err: ",
      "off-err: Enter a side distance of 0 m or more.",
      "off-err: Enter a target depth greater than 0 m.",
      "vs-serr: ",
      "vs-serr: Fix the 2D angles in Settings.",
      "vs-serr: Fix the DownScan angles in Settings.",
      "vs-serr: Fix the depth in Settings.",
    ]);
  });

  it("has recordings of the picture's viewBox, by name and value, for one sonar and for two", () => {
    const seen = new Set<string>();
    for (const [name, scheme] of PAIRS) {
      const attrs = recorded(`${name}/${scheme}`, "cov-svg")?.attrs;
      if (attrs !== undefined) seen.add(JSON.stringify(attrs));
    }
    expect([...seen].sort()).toEqual(['{"viewBox":"0 0 320 196"}', '{"viewBox":"0 0 320 224"}']);
  });

  describe.each(PAIRS)("%s, %s", (name, scheme) => {
    const at = `${name}/${scheme}`;
    const scenario = scenarioOf(name);
    const input = inputOf(scenario.fields, scenario.ui, scenario.locale, scenario.theme, true);
    const was: Record<string, RecordedPatch> = {};
    const hiddenWas: Record<string, boolean | undefined> = {};
    for (const key of KEYS) {
      const patch = recorded(at, key);
      if (patch === undefined) continue;
      if (key in MARKED) {
        // What `applyEq` wrote is the shell's; the rest of the patch is this module's.
        const { hidden, ...own } = patch;
        hiddenWas[key] = hidden;
        if (Object.keys(own).length > 0) was[key] = own;
      } else was[key] = patch;
    }

    it("hid the two lines over the screens with their sonar, which is not this module's to write", () => {
      expect(scenario.name).toBe(name);
      for (const [key, mark] of Object.entries(MARKED)) {
        if (key in hiddenWas) expect(hiddenWas[key]).toBe(hiddenFor(input.eq, mark));
      }
    });

    if (!isRendered(scenario)) {
      it("did not render the section: no element of KEYS was written and nothing was drawn", () => {
        expect(Object.keys(was)).toEqual([]);
        for (const kind of KINDS) expect(recordedCanvas(at, CANVASES[kind])).toBeUndefined();
      });
      return;
    }

    it("leaves the elements of KEYS as the earlier page left them, and writes no other", () => {
      const view = coverageView(input);
      // The graph of a target off to the side names what it leaves off since the decision of
      // 2026-12-02 (see `NOW_WORDS`); without those words it is the recorded one.
      expect(wordsOf(view)).toEqual(NOW_WORDS.get(name) ?? []);
      // The graph's label is new too: the earlier page never wrote it, and the markup's label is
      // what it has, with a sentence for each of the words (`withoutWords` leaves it out below).
      expect(view["off-graph"]?.attrs).toEqual({
        "aria-label": [GRAPH_LABEL, ...(NOW_WORDS.get(name) ?? [])].join(". "),
      });
      const left: Record<string, RecordedPatch> = {};
      // The message of the screen time is new: the recording has no patch for it while it is quiet.
      for (const [key, patch] of Object.entries(withoutWords(view))) {
        if (key !== SCREEN_TIME_ERR || !isQuiet(patch)) left[key] = asRecorded(key, patch);
      }
      // The note of two transducers that share a frequency says so; the earlier page's note did not.
      const note = left["fq-note"];
      if (note?.text !== undefined) {
        left["fq-note"] = {
          ...note,
          text: note.text.replace(NOTE_SHARED, NOTE_ADDED),
          html: note.html?.replace(escaped(NOTE_SHARED), escaped(NOTE_ADDED)),
        };
      }
      // A message that shows now also blanks what the earlier page left standing (see `BLANKED`).
      let expected = was;
      if (was["vs-serr"]?.text) expected = { ...was, ...blankedAsRecorded(Object.keys(BLANKED)) };
      else if (was["off-err"]?.hidden === false) {
        expected = { ...was, ...blankedAsRecorded(TARGET_RESULTS) };
      }
      if (NOW_STOPPED_BY_SIDE_ANGLES.has(name)) {
        expected = {
          ...was,
          ...blankedAsRecorded(Object.keys(BLANKED)),
          "vs-serr": asRecorded("vs-serr", {
            text: "Fix the SideScan angles in Settings.",
            hidden: false,
          }),
        };
      } else if (name === "dep-small") {
        const { "off-graph": graph, ...others } = was;
        // The graph of the earlier page has the target's mark; this one has none.
        expect(left["off-graph"]?.html).toBe(
          graph?.html?.replace(/<circle [^>]*r="5"[^>]*><\/circle>/, ""),
        );
        delete left["off-graph"];
        expected = {
          ...others,
          ...blankedAsRecorded(TARGET_RESULTS),
          "off-err": asRecorded("off-err", {
            text: "The target has to be at or above the bottom (0.01 m).",
            hidden: false,
          }),
        };
      } else if (name === "vs-fish-side-negative") {
        const { "a-top": _t, "a-end": _e, "a-h": _h, "a-len": _l, "ds-len": _d, ...others } = was;
        expected = {
          ...others,
          "arch-err": asRecorded("arch-err", {
            text: "Enter a side distance of 0 m or more.",
            hidden: false,
          }),
          "arch-res": { hidden: true },
        };
      } else if (NOW_DASHED.has(name)) {
        expected = { ...was };
        for (const key of NOW_DASHED.get(name) ?? []) {
          expected[key] = asRecorded(key, { text: NO_VALUE });
        }
      } else if (name === "vs-screen-time-zero") {
        expected = {
          ...was,
          [SCREEN_TIME_ERR]: asRecorded(SCREEN_TIME_ERR, {
            text: "Enter a screen time greater than 0 s.",
            hidden: false,
          }),
        };
      }
      // A message of the fish also dashes its five results (decision of 2026-12-02, `ARCH_RESULTS`).
      // The earlier page wrote none of them while its message showed, and hid the block; the one
      // recording whose fish it accepted and this page refuses (`vs-fish-side-negative`) is the
      // only one that has them. No other recording is edited.
      if (was["arch-err"]?.hidden === false || name === "vs-fish-side-negative") {
        if (name !== "vs-fish-side-negative") {
          for (const key of ARCH_RESULTS) expect(was[key]).toBeUndefined();
        }
        expected = { ...expected, ...blankedAsRecorded(ARCH_RESULTS) };
      }
      expect(Object.keys(left).sort()).toEqual(Object.keys(expected).sort());
      expect(left).toEqual(expected);
      expect(Object.keys(view).filter((key) => !(KEYS as readonly string[]).includes(key))).toEqual(
        [],
      );
    });

    describe.each(KINDS)("the screen of %s", (kind) => {
      const canvas = recordedCanvas(at, CANVASES[kind]);

      if (NOW_STOPPED_BY_SIDE_ANGLES.has(name)) {
        it("clears the canvas, which the earlier page drew on", () => {
          expect(canvas).toBeDefined();
          expect(drawn(kind, input, PAGE_SIZE)).toEqual([["clearRect", 0, 0, ...PAGE_SIZE]]);
        });
        return;
      }

      if (NOW_WITHOUT_FISH.has(name)) {
        it("draws the screen without the fish, which the earlier page drew", () => {
          expect(canvas).toBeDefined();
          const texts = logTexts(drawn(kind, input, PAGE_SIZE));
          expect(texts.filter((text) => text.startsWith("fish"))).toEqual([]);
          expect(texts.filter((text) => text.startsWith("bottom"))).toHaveLength(1);
        });
        return;
      }

      if (canvas === undefined) {
        it("draws nothing, as the earlier page drew nothing, and clears the canvas while Settings stop the section", () => {
          const cleared = was["vs-serr"]?.text ? [["clearRect", 0, 0, ...PAGE_SIZE]] : [];
          expect(drawn(kind, input, PAGE_SIZE)).toEqual(cleared);
        });
        return;
      }

      const reads = screenReads(kind, scenario, input);

      it("draws, on a low canvas, what it draws for every recording that gives the screen the same to read", () => {
        const own = logSum(drawn(kind, input, LOW));
        const first = lowPictures.get(reads) ?? own;
        lowPictures.set(reads, first);
        expect(own).toBe(first);
      });

      it("draws the screen as the earlier page drew it, entry for entry", () => {
        const logs = canvas.passes.flatMap((pass) => (pass.log === undefined ? [] : [pass.log]));
        expect(logs.length).toBeGreaterThan(0);
        for (const pass of canvas.passes) {
          // A pass without a log is one that equals an earlier pass, which has one.
          if (pass.log === undefined) expect(canvas.passes[pass.repeats ?? -1]?.log).toBeDefined();
        }
        for (const log of logs) {
          // The widths the browser measured, by text, so that no font of this machine is asked.
          const measured = new Map<string, Measured>();
          for (const entry of log) {
            if (entry[0] === "measureText") measured.set(String(entry[1]), entry[2] as Measured);
          }
          const once = JSON.stringify([reads, canvas.width, canvas.height, [...measured]]);
          let painted = pageSize.get(once);
          if (painted === undefined) {
            const made = recordingSurface(
              canvas.width,
              canvas.height,
              (text) =>
                measured.get(text) ?? { font: "not measured by the earlier page", width: 0 },
            );
            PAINTERS[kind](made.surface, input);
            painted = made.log;
            pageSize.set(once, painted);
          }
          expect(painted).toEqual(log);
        }
      });
    });
  });

  it("draws the page-size screens for 19 different sets of what each screen reads", () => {
    for (const kind of KINDS) {
      const sets = new Set<string>();
      for (const [name, scheme] of PAIRS) {
        const scenario = scenarioOf(name);
        if (!isRendered(scenario) || !recordedCanvas(`${name}/${scheme}`, CANVASES[kind])) continue;
        if (NOW_STOPPED_BY_SIDE_ANGLES.has(name)) continue;
        sets.add(
          screenReads(
            kind,
            scenario,
            inputOf(scenario.fields, scenario.ui, scenario.locale, scenario.theme),
          ),
        );
      }
      expect(sets.size).toBe(19);
    }
  });
});

describe("the list of widths writes the range of a side fan as it is (decision of 2026-12-04, apyr on 1-5)", () => {
  /** The "Width on bottom" cell of each side row, with the range of each side fan changed. */
  const sideWidths = (ranges: readonly number[], setup: Setup = {}): string[] => {
    const input = inputFor({}, setup);
    const side = input.settings.side.map((c, i) => ({ ...c, r: ranges[i] }));
    const html =
      coverageView({ ...input, settings: { ...input.settings, side } })["fq-table"]?.html ?? "";
    return [...html.matchAll(/<tr>(.*?)<\/tr>/g)]
      .map(([, row]) => String(row))
      .filter((row) => row.includes("per side"))
      .map((row) => [...row.matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map(([, cell]) => cell)[3] ?? "");
  };

  it.each([
    ["a range of 12.5 m was written 13 m", [12.5, 91.4], ["max 12.5 m out", "max 91.4 m out"]],
    ["a range of 0.4 m was written 0 m", [0.4, 0.04], ["max 0.40 m out", "max 0.04 m out"]],
    ["a whole range keeps no decimal", [12, 91], ["max 12 m out", "max 91 m out"]],
    [
      "a range that is whole at the page's precision is whole",
      [29.96, 30.04],
      ["max 30 m out", "max 30 m out"],
    ],
    ["a range of 1.25 m", [1.25, 30.06], ["max 1.3 m out", "max 30.1 m out"]],
  ])("%s", (_what, ranges, expected) => {
    expect(sideWidths(ranges)).toEqual(expected);
  });

  it("writes the comma of sv-SE", () => {
    expect(sideWidths([12.5, 12], SV)).toEqual(["max 12,5 m out", "max 12 m out"]);
  });

  it("writes feet as they are: 12 m is 39.4 ft, 12.5 m is a whole 41 ft", () => {
    const input = inputFor({});
    const imperial = createFormatter("en-US", "imperial");
    const side = input.settings.side.map((c, i) => ({ ...c, r: [12, 12.5][i] }));
    const html =
      coverageView({ ...input, fmt: imperial, settings: { ...input.settings, side } })["fq-table"]
        ?.html ?? "";
    expect(html).toContain("max 39.4 ft out");
    expect(html).toContain("max 41 ft out");
    expect(html).not.toContain("max 39 ft out");
  });

  it("writes a dash where a side fan has no range, as before", () => {
    expect(sideWidths([0, Number.NaN])).toEqual([NO_VALUE, NO_VALUE]);
  });
});
