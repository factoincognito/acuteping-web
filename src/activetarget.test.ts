/**
 * ActiveTarget against the earlier page (legacy/src/p2.js, lines 756 to 972),
 * in two ways. The expected values of the first part were printed by those
 * lines themselves, run unchanged in Node against a stand-in for the page's
 * elements and for its eight canvases, in en-US and in sv-SE. The second part
 * compares what the views write and what the painters draw with what the
 * earlier page wrote and drew when it was recorded in a browser
 * (`fixtures/legacy/`), in every scenario of the set.
 *
 * Two things stand between the earlier lines and this test, and both parts
 * state them where they matter. The earlier `drawBeam` reads the pixels of its
 * canvas back after it has filled it with the background colour (line 868);
 * the port makes that buffer itself (docs/SPEC.md 3.3), so its log holds a
 * `createImageData` where the earlier log holds a `getImageData`. And whether
 * a pixel on the 135 degree line of the wide beam is inside depends on the last
 * bit of `Math.atan2`, which the recording browser and Node round differently
 * (`browserAtan2`).
 */
import {
  activeTargetView,
  BEAM_CANVAS,
  BEAM_DELAY_MS,
  BEAM_MODES,
  beamHeight,
  beamMember,
  beamModes,
  beamView,
  CANVAS_DOWN,
  CANVAS_FLAT,
  CANVAS_FORWARD,
  CANVAS_WIDE,
  flatLayout,
  KEYS,
  paintBeam,
  paintDown,
  paintFlat,
  paintForward,
  paintWide,
} from "./activetarget";
import { createFormatter, rad } from "./format";
import { equipment, hiddenFor, num, parseSettings } from "./settings";
import { combined, livePreset, namesOf, THICKNESS } from "./transducers";
import type {
  BeamMode,
  Ctx2D,
  ElementPatch,
  Names,
  RawFields,
  SavedValue,
  SectionView,
  Surface,
} from "./types";

// ---------------------------------------------------------------------------
// Math.atan2 next to the 135 degree line
// ---------------------------------------------------------------------------

/** Pi, as its first 76 digits without the point. */
const PI_DIGITS = "3141592653589793238462643383279502884197169399375105820974944592307816406286";

/** The binary places the whole numbers below keep. */
const PLACES = 240n;

/** Pi times 2^PLACES, as a whole number. */
const PI_SCALED = (BigInt(PI_DIGITS) << PLACES) / 10n ** BigInt(PI_DIGITS.length - 1);

/** The size of a finite number times 2^PLACES, as a whole number. */
function scaled(v: number): bigint {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, Math.abs(v));
  const bits = view.getBigUint64(0);
  const exponent = Number((bits >> 52n) & 0x7ffn);
  const fraction = bits & 0xfffffffffffffn;
  const mantissa = exponent === 0 ? fraction : fraction | (1n << 52n);
  const shift = BigInt(exponent === 0 ? -1074 : exponent - 1075) + PLACES;
  return shift >= 0n ? mantissa << shift : mantissa >> -shift;
}

/** `Math.atan2` as the engine that runs this test has it. */
const engineAtan2 = Math.atan2;

/**
 * `Math.atan2` as the recording browser rounds it next to the 135 degree line:
 * to the nearest number. The earlier `beamMember` (line 855) asks whether a
 * bearing is over the edge of the wide beam, which is 135 degrees for the fan
 * of the page as it starts, and the pixels of the picture from above lie on
 * that very line. Their bearing differs from the edge by less than the last
 * bit, so the rounding of `atan2` decides whether a pixel is drawn. Node's
 * `atan2` and the recording browser's (Chromium 153) differ there: of the 236
 * such bearings of the page-size picture, Node 22 gives another last bit for
 * six. With this function in place of `Math.atan2` the earlier lines, run in
 * Node, draw what the browser recorded in all 336 recordings. Any other
 * bearing is the engine's own.
 */
function browserAtan2(y: number, x: number): number {
  // Whether the point lies next to the 135 degree line, told without a look-up: a painter asks millions of times.
  if (!(x < 0 && x > -1e300) || y === 0) return engineAtan2(y, x);
  const off = -x - (y < 0 ? -y : y);
  const next = 1e-9 * -x;
  if (!(off <= next && off >= -next)) return engineAtan2(y, x);
  const a = scaled(x);
  const b = scaled(y);
  // atan2(|y|, -a) is 3 pi / 4 + atan(t) with t = (a - |y|) / (a + |y|), and atan(t) is t for a t this small.
  const value = (3n * PI_SCALED) / 4n + ((a - b) << PLACES) / (a + b);
  // The numbers from 2 to 4 are 2^-51 apart.
  const step = PLACES - 51n;
  const result = Number((value + (1n << (step - 1n))) >> step) * 2 ** -51;
  return y < 0 ? -result : result;
}

// In place from the first line of this file that draws to the last.
Math.atan2 = browserAtan2;
afterAll(() => {
  Math.atan2 = engineAtan2;
});

// ---------------------------------------------------------------------------
// What a test gives the module and how it reads what comes back
// ---------------------------------------------------------------------------

/** `Math.imul`, looked up once: a digest of a picture's pixels calls it for every byte. */
const imul = Math.imul;

/** FNV-1a, 32 bit, over bytes, as eight hex digits (the digest of fixtures/README.md). */
function fnv1aOf(bytes: Uint8Array | Uint8ClampedArray): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = imul(h ^ (bytes[i] ?? 0), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
}

/** The digest of a text: of its UTF-8 bytes. */
const fnv1a = (text: string): string => fnv1aOf(new TextEncoder().encode(text));

/** The two fonts of the page, as the page's style gives them. */
const FONT_DATA = "'JetBrains Mono', ui-monospace, 'SFMono-Regular', Menlo, monospace";
const FONT_BODY = "'Barlow', system-ui, -apple-system, 'Segoe UI', sans-serif";

/** The custom properties the section resolves, as the page has them in light and in dark. */
const LIGHT: Readonly<Record<string, string>> = {
  "--surface": "#ffffff",
  "--muted": "#56645f",
  "--water": "#2f6f86",
  "--fg": "#14201e",
  "--accent": "#9a5a00",
  "--c2d": "#2a78d6",
  "--font-body": FONT_BODY,
  "--font-data": FONT_DATA,
};
const DARK: Readonly<Record<string, string>> = {
  "--surface": "#162120",
  "--muted": "#9aa9a5",
  "--water": "#74b6cf",
  "--fg": "#e4ebe9",
  "--accent": "#e6a640",
  "--c2d": "#3987e5",
  "--font-body": FONT_BODY,
  "--font-data": FONT_DATA,
};

/**
 * The fields of the page as it starts, with some changed: each angle field
 * holds its preset's angle (legacy lines 209 to 220).
 */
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

/** The number fields of the section's own, which the shell reads as `num()` does. */
const LOCAL_NUMBERS = ["fx", "fz", "fy", "sr"] as const;

/** What the views and the painters get for a page with the given fields. */
function inputOf(fields: RawFields, locale: string, theme: Readonly<Record<string, string>>) {
  const first = String(fields["img-p"]);
  const live = String(fields["live-p"]);
  const local: Record<string, number | string> = {};
  for (const id of LOCAL_NUMBERS) {
    const text = fields[id];
    local[id] = num(typeof text === "string" ? text : undefined);
  }
  return {
    settings: parseSettings(fields, combined(first, String(fields["img-s"]))),
    eq: equipment(fields, livePreset(live)),
    names: namesOf(first, live),
    local,
    theme: { colours: theme },
    fmt: createFormatter(locale),
  };
}

type Input = ReturnType<typeof inputOf>;

/** The size of a canvas, in pixels: its width and its height. */
type Size = readonly [number, number];

/** How a row differs from the page as it starts, besides its fields. */
interface Setup {
  /** The locale; en-US unless given. */
  locale?: string;
  /** The size of each screen's canvas, by canvas; `STAND_IN` unless given. */
  sizes?: Readonly<Record<string, Size>>;
  /** The width of each beam's canvas; `BEAM_STAND_IN` unless given. */
  width?: number;
  /** The custom properties of the page's style; `LIGHT` unless given. */
  theme?: Readonly<Record<string, string>>;
}

/** The input of a row: the fields changed, and its setup. */
const inputFor = (over: RawFields = {}, setup: Setup = {}): Input =>
  inputOf(fieldsOf(over), setup.locale ?? "en-US", setup.theme ?? LIGHT);

/** The view of the page as it starts, with some fields changed, and a setup. */
const viewOf = (over: RawFields = {}, setup: Setup = {}): SectionView =>
  activeTargetView(inputFor(over, setup));

/** The texts a picture shows, in the order they stand in its html. */
const textsOf = (html: string): string[] =>
  [...html.matchAll(/>([^<]*)<\/text>/g)].map(([, text]) => String(text));

/** From this length an html is told as its digest and length, with the texts it shows. */
const LONG = 160;

/**
 * What was written to one element, as one line: `t:` its text, `h:` its html
 * (a long one as its digest and length, and after `x:` the texts it shows), and
 * whether it is hidden.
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
  return parts.join(" ");
}

/** What stands for an element a view does not write. */
const NOT = "(not written)";

/** What a view writes to each of some elements, as `told` tells it. */
const toldOf = (view: SectionView, keys: readonly string[]): string[] =>
  keys.map((key) => {
    const patch = view[key];
    return patch ? told(patch) : NOT;
  });

/** The rows of a table, each as its cells with `|` between. */
const tableOf = (html: string): string[] =>
  [...html.matchAll(/<tr>(.*?)<\/tr>/g)].map(([, row]) =>
    [...String(row).matchAll(/<t[dh][^>]*>([^<]*)<\/t[dh]>/g)]
      .map(([, cell]) => String(cell))
      .join("|"),
  );

/** The digest of everything a view writes, in one fixed order. */
function digestOf(view: SectionView): string {
  const ordered = Object.keys(view)
    .sort()
    .map((key) => [key, Object.entries(view[key] ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))]);
  return fnv1a(JSON.stringify(ordered));
}

/** One entry of a canvas log (fixtures/README.md). */
type Entry = unknown[];

/** The pixels a painter asks for and puts back. */
interface Image {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

function isImage(v: unknown): v is Image {
  return typeof v === "object" && v !== null && "data" in v && v.data instanceof Uint8ClampedArray;
}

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

/** What a canvas answers when a text is measured: the font it measured in, and the width. */
interface Measured {
  font: string;
  width: number;
}

/**
 * A canvas that keeps a log of what is done to its context and of each change
 * of its height, as the recorder of the fixtures does, and answers
 * `measureText` with what `measure` gives for the text and the font set at that
 * moment.
 */
function recordingSurface(
  width: number,
  height: number,
  measure: (text: string, font: string) => Measured,
): { surface: Surface; log: Entry[] } {
  const log: Entry[] = [];
  let high = height;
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
    get height() {
      return high;
    },
    ctx,
    resize(to: number) {
      log.push(["#height", encode(to)]);
      high = to;
      return ctx;
    },
  };
  return { surface, log };
}

/** The four simulated screens, by canvas, with their painter. */
const SCREENS = [CANVAS_FORWARD, CANVAS_DOWN, CANVAS_FLAT, CANVAS_WIDE] as const;
type Screen = (typeof SCREENS)[number];
const SCREEN_PAINTERS: Readonly<Record<Screen, (surface: Surface, input: Input) => void>> = {
  [CANVAS_FORWARD]: paintForward,
  [CANVAS_DOWN]: paintDown,
  [CANVAS_FLAT]: paintFlat,
  [CANVAS_WIDE]: paintWide,
};

/** The size of each screen's canvas in the page's markup. */
const PAGE: Readonly<Record<Screen, Size>> = {
  scrF: [360, 260],
  scrD: [360, 230],
  scrS: [360, 260],
  scrW: [360, 300],
};

/**
 * The size of the stand-in canvases of the screens: a third of the page's. The
 * earlier lines were run on stand-ins of this size too. A pixel costs some ten
 * calls of `Math`, which are slow where Jest runs a test, so only a few
 * pictures of the first part and the pictures that are compared with the
 * browser's are drawn at the page's size.
 */
const STAND_IN: Readonly<Record<Screen, Size>> = {
  scrF: [120, 90],
  scrD: [120, 80],
  scrS: [120, 90],
  scrW: [120, 100],
};

/** The width of a beam's canvas in the page's markup, the height all four start with, and the stand-in's width. */
const BEAM_PAGE = 240;
const BEAM_START_HEIGHT = 220;
const BEAM_STAND_IN = 60;

/** The width the stand-in canvas gives each character of a text it measures. */
const CHAR_WIDTH = 6.6015625;

/** How the stand-in canvas measures a text. */
const standInMeasure = (text: string, font: string): Measured => ({
  font,
  width: text.length * CHAR_WIDTH,
});

/** What the painter of one screen draws for an input, on a canvas of the given size. */
function drawn(id: Screen, input: Input, size: Size = STAND_IN[id]): Entry[] {
  const { surface, log } = recordingSurface(size[0], size[1], standInMeasure);
  SCREEN_PAINTERS[id](surface, input);
  return log;
}

/**
 * What the painter of a screen draws as the earlier page drew it: the wide screen
 * names the flat mode in its label of a fish it does not show (decision of
 * 2026-12-02: the wide transducer). The rows that hold the digests of the
 * earlier lines' run draw with it, so that they still say that nothing else
 * changed; what the wide screen names now is pinned by its own rows.
 */
function drawnAsEarlier(id: Screen, input: Input, size: Size = STAND_IN[id]): Entry[] {
  const named = { ...input, names: { ...input.names, wide: input.names.flat } };
  return drawn(id, id === CANVAS_WIDE ? named : input, size);
}

/** What the painter of one beam draws for an input, on a canvas of the given width. */
function beamDrawn(
  mode: BeamMode,
  input: Input,
  width: number = BEAM_STAND_IN,
  height: number = BEAM_START_HEIGHT,
): Entry[] {
  const { surface, log } = recordingSurface(width, height, standInMeasure);
  paintBeam(mode, surface, input);
  return log;
}

/** The line under one beam for an input and the width of its canvas, or `NOT`. */
const beamText = (mode: BeamMode, input: Input, width: number = BEAM_STAND_IN): string =>
  beamView(mode, width, input)[`bv${mode}-t`]?.text ?? NOT;

/** A beam as `beamMember` takes it, from the numbers of an input. */
const beamOfInput = (input: Input) => ({
  H: input.settings.dep,
  R: input.settings.atr,
  zt: input.settings.zt,
  fa: rad(input.settings.atfa),
  hw: rad(input.settings.atw / 2),
  ht: rad(input.settings.att / 2),
  sb: rad(input.settings.atsb),
});

/**
 * Of the bottom's points that the Forward or the Down beam holds, found with
 * `beamMember` itself on a grid of 1/1500 of the reach and by bisection, which
 * knows nothing of how the page works the footprint out: the least and the
 * greatest distance ahead and the greatest distance to a side, and `step`, how
 * coarse the grid was. `none` where no point is held.
 */
function sampledFootprint(
  mode: "F" | "D",
  input: Input,
): { none: boolean; x0: number; x1: number; y: number; step: number } {
  const b = beamOfInput(input);
  const reach = Math.sqrt(Math.max(b.R * b.R - b.H * b.H, 0));
  const step = Math.max(reach / 1500, 1e-6);
  // how far the second coordinate goes at most for a first one, by bisection; NaN where not even 0 is inside
  const bisect = (ok: (second: number) => boolean): number => {
    if (!ok(0)) return Number.NaN;
    let lo = 0;
    let hi = b.R;
    for (let n = 0; n < 50; n++) {
      const mid = (lo + hi) / 2;
      if (ok(mid)) lo = mid;
      else hi = mid;
    }
    return lo;
  };
  let x0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y = 0;
  for (let v = -reach; v <= reach + step; v += step) {
    if (mode === "F") {
      const wide = bisect((side) => beamMember("F", v, side, b.H, b));
      if (Number.isNaN(wide)) continue;
      x0 = Math.min(x0, v);
      x1 = Math.max(x1, v);
      y = Math.max(y, wide);
    } else {
      const long = bisect((ahead) => beamMember("D", ahead, v, b.H, b));
      if (Number.isNaN(long)) continue;
      x1 = Math.max(x1, long);
      y = Math.max(y, Math.abs(v));
    }
  }
  const none = !Number.isFinite(x1);
  return mode === "D" ? { none, x0: -x1, x1, y, step } : { none, x0, x1, y, step };
}

/**
 * Requires a line under the Forward or the Down beam to hold the numbers of the
 * footprint `sampledFootprint` finds, to the grid and to the rounding of the
 * line (a tenth of a metre, or a hundredth under a metre).
 */
function expectLineOfFootprint(mode: "F" | "D", input: Input, text: string): void {
  const truth = sampledFootprint(mode, input);
  const slack = 3 * truth.step + 0.011;
  const near = (written: number, expected: number, factor = 1): void => {
    expect(Math.abs(written - expected)).toBeLessThanOrEqual(factor * slack + 0.051);
  };
  if (truth.none) {
    expect(text).toMatch(/^Doesn't reach the bottom/);
    return;
  }
  if (/^Touches the bottom only at the point/.test(text)) {
    expect([truth.x0, truth.x1, truth.y].map((v) => Math.abs(v) <= slack)).toEqual([
      true,
      true,
      true,
    ]);
    return;
  }
  if (mode === "F") {
    const m = /from ([\d.,]+) m (behind|ahead) to ([\d.,]+) m ahead, up to ([\d.,]+) m wide\./.exec(
      text.replace(/(\d),(\d)/g, "$1.$2"),
    );
    expect(m).not.toBeNull();
    near((m?.[2] === "behind" ? -1 : 1) * Number(m?.[1]), truth.x0);
    near(Number(m?.[3]), truth.x1);
    near(Number(m?.[4]), 2 * truth.y, 2);
  } else {
    const m = /in a strip ([\d.,]+) m wide side to side and ([\d.,]+) m long\./.exec(
      text.replace(/(\d),(\d)/g, "$1.$2"),
    );
    expect(m).not.toBeNull();
    near(Number(m?.[1]), 2 * truth.y, 2);
    near(Number(m?.[2]), truth.x1 - truth.x0, 2);
  }
}

/** A log as its number of entries and its digest. */
const logSum = (log: Entry[]): string => `${log.length}:${fnv1a(JSON.stringify(log))}`;

/** The texts a log writes, each with where it stands. */
const logTexts = (log: Entry[]): string[] =>
  log.filter((entry) => entry[0] === "fillText").map((entry) => entry.slice(1).join("@"));

/** The log of a canvas on which nothing is drawn. */
const NOTHING = "0:741638a5";

/** The pixels of a canvas that is `w` by `h`, all of one colour and opaque, or all empty, as their digest. */
const filledDigests = new Map<string, string>();
function filledDigest(w: number, h: number, hex: string | null): string {
  const key = `${w} ${h} ${hex}`;
  let digest = filledDigests.get(key);
  if (digest === undefined) {
    const data = new Uint8ClampedArray(w * h * 4);
    if (hex !== null) {
      const rgb = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
      for (let o = 0; o < data.length; o += 4)
        data.set([rgb[0] ?? 0, rgb[1] ?? 0, rgb[2] ?? 0, 255], o);
    }
    digest = fnv1aOf(data);
    filledDigests.set(key, digest);
  }
  return digest;
}

// ---------------------------------------------------------------------------
// The first part: against the earlier lines run in Node
// ---------------------------------------------------------------------------

/** A message element without a message, and an element that shows a dash. */
const NO_ERR = "t: [hidden]";
const DASH = "t:—";

/** The setup of the locale with decimal commas. */
const SV: Setup = { locale: "sv-SE" };

/** The live sonar unticked. */
const UNTICKED: RawFields = { "eq-at": false };

/**
 * Numbers that are round nowhere, so that another order of the same arithmetic
 * gives another last digit; and a depth so small that the bottom's depth less
 * the transducer's is not the depth. The rows with them were added after the
 * module was written, for variants of it that the other rows could not tell.
 */
const ODD: RawFields = {
  dep: "7.3",
  atr: "23.7",
  zt: "0.37",
  atw: "111",
  att: "13.3",
  atsb: "23.9",
  atfa: "37.1",
  fx: "9.7",
  fz: "4.5",
  fy: "1.9",
  sr: "11.3",
};
const TINY: RawFields = { dep: "0.1", zt: "0.3", atr: "1" };

/** The elements of the fish in Forward and Down, and of the flat mode. */
const FISH = ["pos-err", "f-in", "f-x", "f-z", "dn-in", "dn-y", "dn-z"];
const FLAT = ["sc-err", "sc-z", "sc-x", "sc-b1", "sc-b2", "sc-f", "sc-fw"];

describe("the bearing next to 135 degrees, as the recording browser rounds it", () => {
  it("gives the browser's number where Node 22 gives another, and the same elsewhere", () => {
    // The first two of each row are a pixel of the wide beam's picture; the third is what Chromium 153 answers.
    const cases: [number, number, number][] = [
      [-13.577586206896548, -13.577586206896552, -2.3561944901923453],
      [-12.801724137931032, -12.801724137931036, -2.3561944901923453],
      [-5.043103448275865, -5.043103448275861, -2.3561944901923444],
      [29.870689655172413, -29.870689655172413, 2.356194490192345],
      [-30.905172413793103, -30.905172413793103, -2.356194490192345],
    ];
    for (const [y, x, browser] of cases) expect(browserAtan2(y, x)).toBe(browser);
    for (const [y, x] of [
      [1, 1],
      [1, -2],
      [0, -1],
      [-3, 0],
      [5, -5.001],
    ] as const) {
      expect(browserAtan2(y, x)).toBe(engineAtan2(y, x));
    }
  });
});

describe("what the module names", () => {
  it("lists the elements the views write", () => {
    expect(KEYS).toEqual([
      "at-serr",
      "slice-table",
      "slice-svg",
      "pos-err",
      "edge-err",
      "f-in",
      "f-x",
      "f-z",
      "dn-in",
      "dn-y",
      "dn-z",
      "sc-err",
      "sc-b1",
      "sc-b2",
      "sc-z",
      "sc-x",
      "sc-f",
      "sc-fw",
      "bvF-t",
      "bvD-t",
      "bvS-t",
      "bvW-t",
    ]);
    expect(new Set(KEYS).size).toBe(KEYS.length);
  });

  it("names the canvases the painters draw on", () => {
    expect([CANVAS_FORWARD, CANVAS_DOWN, CANVAS_FLAT, CANVAS_WIDE]).toEqual([
      "scrF",
      "scrD",
      "scrS",
      "scrW",
    ]);
    expect(BEAM_MODES).toEqual(["F", "D", "S", "W"]);
    expect(BEAM_CANVAS).toEqual({ F: "bvF", D: "bvD", S: "bvS", W: "bvW" });
  });

  it("has the beams the earlier page draws, the wide one with two transducers only, and their delay (line 915)", () => {
    expect(beamModes(inputFor().eq)).toEqual(["F", "D", "S", "W"]);
    expect(beamModes(inputFor({ "at-n": "1" }).eq)).toEqual(["F", "D", "S"]);
    expect(beamModes(inputFor({ "live-p": "lvs34" }).eq)).toEqual(["F", "D", "S"]);
    expect(BEAM_DELAY_MS).toBe(120);
  });
});

describe("the page as it starts", () => {
  it("writes the 18 elements of the section itself", () => {
    const view = viewOf();
    expect(Object.keys(view).sort()).toEqual(
      [...KEYS].filter((key) => !key.startsWith("bv")).sort(),
    );
    expect(toldOf(view, ["at-serr"])).toEqual([NO_ERR]);
    expect(digestOf(view)).toBe("a03f4288");
  });

  it("writes the same in sv-SE with decimal commas", () => {
    const view = viewOf({}, SV);
    expect(Object.keys(view)).toHaveLength(18);
    expect(digestOf(view)).toBe("787d6842");
  });

  it("writes the table of the slice, tag for tag (lines 758 to 761)", () => {
    expect(viewOf()["slice-table"]).toEqual({
      html: '<tr><th>Distance</th><th>5 m</th><th>10 m</th><th>20 m</th><th>30 m</th><th>45 m</th></tr><tr><td>Slice thickness</td><td class="n">1.6 m</td><td class="n">3.2 m</td><td class="n">6.3 m</td><td class="n">9.5 m</td><td class="n">14.3 m</td></tr>',
    });
  });

  it("writes the picture of the slice, tag for tag (lines 762 to 774)", () => {
    expect(viewOf()["slice-svg"]).toEqual({
      html: '<polygon points="20,70 320,22.484667902639117 320,117.51533209736088" fill="var(--c2d)" fill-opacity="0.16" stroke="var(--c2d)" stroke-width="1.5"/><line x1="20" x2="320" y1="70" y2="70" stroke="var(--muted)" stroke-width="0.8" stroke-dasharray="3 3"/><line x1="86.66666666666667" x2="86.66666666666667" y1="59.441037311697585" y2="80.55896268830242" stroke="var(--fg)" stroke-width="1.2"/><text x="86.66666666666667" y="142" text-anchor="middle" font-family="var(--font-data)" font-size="11" fill="var(--fg)">3.2 m</text><text x="86.66666666666667" y="158" text-anchor="middle" font-family="var(--font-data)" font-size="11" fill="var(--muted)">at 10 m</text><line x1="153.33333333333334" x2="153.33333333333334" y1="48.88207462339516" y2="91.11792537660483" stroke="var(--fg)" stroke-width="1.2"/><text x="153.33333333333334" y="142" text-anchor="middle" font-family="var(--font-data)" font-size="11" fill="var(--fg)">6.3 m</text><text x="153.33333333333334" y="158" text-anchor="middle" font-family="var(--font-data)" font-size="11" fill="var(--muted)">at 20 m</text><line x1="220" x2="220" y1="38.32311193509274" y2="101.67688806490726" stroke="var(--fg)" stroke-width="1.2"/><text x="220" y="142" text-anchor="middle" font-family="var(--font-data)" font-size="11" fill="var(--fg)">9.5 m</text><text x="220" y="158" text-anchor="middle" font-family="var(--font-data)" font-size="11" fill="var(--muted)">at 30 m</text><circle cx="20" cy="70" r="4" fill="var(--fg)"/><text x="320" y="14" text-anchor="end" font-size="11" fill="var(--muted)">to scale</text>',
    });
  });
});

describe("the message of the section (renderAT, lines 918 to 920)", () => {
  const DEPTH = "t:Fix the depth in Settings. [shown]";
  const RANGE = "t:Fix the live sonar range in Settings. [shown]";
  const TRANSDUCER = "t:Fix the transducer depth in Settings. [shown]";
  const ANGLES = "t:Fix the ActiveTarget 2 angles in Settings. [shown]";
  const MOUNT = "t:Fix the ActiveTarget 2 mount angles in Settings. [shown]";

  /**
   * What is tested, the fields changed, the message, how many elements are written, and the digest of all of them.
   * Four digests are those of the page now, where the earlier lines' differ (decision of 2026-12-02): "a thickness
   * of 89.9" (a565999a before) and "a flat mount angle of 89.9" (843b4c21) and "everything of the live sonar wrong
   * while it is not ticked" (97c42b76), whose slice picture says "narrowed", not "exaggerated", and whose steep
   * slice's `sc-b1` and `sc-z` state the distances from straight down.
   */
  type Row = [what: string, fields: RawFields, message: string, written: number, digest: string];
  const cases: Row[] = [
    ["no depth", { dep: "" }, DEPTH, 18, "f511720b"],
    ["a depth of 0", { dep: "0" }, DEPTH, 18, "f511720b"],
    ["depth and range wrong: the depth is named", { dep: "-1", atr: "0" }, DEPTH, 18, "f511720b"],
    ["a range of 0", { atr: "0" }, RANGE, 18, "22d4abea"],
    ["no range", { atr: "" }, RANGE, 18, "22d4abea"],
    [
      "range and transducer depth wrong: the range is named",
      { atr: "abc", zt: "-1" },
      RANGE,
      18,
      "22d4abea",
    ],
    ["a transducer above the surface", { zt: "-0.1" }, TRANSDUCER, 18, "e8a94286"],
    [
      "transducer depth and angles wrong: the transducer depth is named",
      { zt: "", atw: "0" },
      TRANSDUCER,
      18,
      "e8a94286",
    ],
    ["a fan width of 0", { atw: "0" }, ANGLES, 18, "5d40168d"],
    ["a fan width of 181", { atw: "181" }, ANGLES, 18, "5d40168d"],
    ["a thickness of 0", { att: "0" }, ANGLES, 18, "5d40168d"],
    ["a thickness of 90", { att: "90" }, ANGLES, 18, "5d40168d"],
    [
      "angles and mount angles wrong: the angles are named",
      { att: "90", atsb: "90" },
      ANGLES,
      18,
      "5d40168d",
    ],
    ["a flat mount angle of -1", { atsb: "-1" }, MOUNT, 18, "c229aaf8"],
    ["a flat mount angle of 90", { atsb: "90" }, MOUNT, 18, "c229aaf8"],
    ["a forward mount angle of -1", { atfa: "-1" }, MOUNT, 18, "c229aaf8"],
    ["a forward mount angle of 91", { atfa: "91" }, MOUNT, 18, "c229aaf8"],
    [
      "another brand's angles",
      { "live-p": "lvs34", atw: "0" },
      "t:Fix the LiveScope Plus angles in Settings. [shown]",
      18,
      "7f44c5ca",
    ],
    [
      "another brand's mount angles",
      { "live-p": "ml2", atfa: "91" },
      "t:Fix the MEGA Live 2 mount angles in Settings. [shown]",
      18,
      "b839f549",
    ],
    [
      "a live sonar without a brand",
      { "live-p": "other", att: "" },
      "t:Fix the Live sonar angles in Settings. [shown]",
      18,
      "16a98b65",
    ],
    [
      "the depth wrong and the live sonar not ticked",
      { ...UNTICKED, dep: "0" },
      DEPTH,
      18,
      "f511720b",
    ],
    ["a transducer at the surface: the valid edge", { zt: "0" }, NO_ERR, 18, "cb522e29"],
    ["a fan width of 180: the valid edge", { atw: "180" }, NO_ERR, 18, "a03f4288"],
    ["a thickness of 89.9", { att: "89.9" }, NO_ERR, 18, "c651c43d"],
    ["a flat mount angle of 0: the valid edge", { atsb: "0" }, NO_ERR, 18, "94b3774f"],
    ["a flat mount angle of 89.9", { atsb: "89.9" }, NO_ERR, 18, "890cd1ce"],
    ["a forward mount angle of 0: the valid edge", { atfa: "0" }, NO_ERR, 18, "a03f4288"],
    ["a forward mount angle of 90: the valid edge", { atfa: "90" }, NO_ERR, 18, "a03f4288"],
    ["a range of 0.5", { atr: "0.5" }, NO_ERR, 18, "040c7145"],
    ["a depth typed as 1e1 is no number", { dep: "1e1" }, DEPTH, 18, "f511720b"],
    ["a depth typed as 0x0A is no number", { dep: "0x0A" }, DEPTH, 18, "f511720b"],
    ["a depth typed with a leading zero", { dep: "010" }, NO_ERR, 18, "a03f4288"],
    ["no speed, which the section does not read", { sog: "" }, NO_ERR, 18, "a03f4288"],
    [
      "everything of the live sonar wrong while it is not ticked",
      { ...UNTICKED, atr: "0", zt: "-1", atw: "0", att: "90", atsb: "90", atfa: "91" },
      NO_ERR,
      18,
      "8876aa8e",
    ],
  ];

  it.each(cases)("%s", (_what, fields, message, written, digest) => {
    const view = viewOf(fields);
    expect(toldOf(view, ["at-serr"])).toEqual([message]);
    expect(Object.keys(view)).toHaveLength(written);
    expect(digestOf(view)).toBe(digest);
  });

  it("writes the message and the blank of a failing depth while the range, the transducer's depth, the angles or the mount angles are wrong", () => {
    const blank = viewOf({ dep: "0" });
    const faults: [fields: RawFields, message: string][] = [
      [{ atr: "0" }, "Fix the live sonar range in Settings."],
      [{ zt: "-1" }, "Fix the transducer depth in Settings."],
      [{ atw: "181" }, "Fix the ActiveTarget 2 angles in Settings."],
      [{ atsb: "90" }, "Fix the ActiveTarget 2 mount angles in Settings."],
    ];
    for (const [fields, message] of faults) {
      expect(viewOf(fields)).toEqual({ ...blank, "at-serr": { text: message, hidden: false } });
    }
  });

  it("writes the message and a blank for every other element while the depth is wrong, and the table of the slice and its picture are empty", () => {
    const view = viewOf({ dep: "0" });
    expect(Object.keys(view).sort()).toEqual(
      [...KEYS].filter((key) => !key.startsWith("bv")).sort(),
    );
    expect(toldOf(view, ["slice-table", "slice-svg"])).toEqual(["h:", "h:"]);
    expect(toldOf(view, ["pos-err", "sc-err"])).toEqual(["t: [hidden]", "t: [hidden]"]);
    expect(
      toldOf(view, ["edge-err", "f-in", "f-x", "f-z", "dn-in", "dn-y", "dn-z"]).concat(
        toldOf(view, ["sc-b1", "sc-b2", "sc-z", "sc-x", "sc-f", "sc-fw"]),
      ),
    ).toEqual(Array(13).fill("t:—"));
  });
});

describe("the slice (sliceTable, lines 757 to 775, and the edge's error, line 927)", () => {
  // The picture of a slice drawn narrower than the truth was labelled "width exaggerated to fit" by the earlier
  // page; it is labelled "width narrowed to fit" now (decision of 2026-12-02), so the html hashes and the digests
  // of the rows below that are drawn narrower are those of the page now.
  const HEAD = "Distance|5 m|10 m|20 m|30 m|45 m";

  /** What is tested, the fields changed, the setup, the table's rows, the picture, the edge's error, and the digest of the view. */
  type Row = [
    what: string,
    fields: RawFields,
    setup: Setup,
    table: string[],
    picture: string,
    edge: string,
    digest: string,
  ];
  const cases: Row[] = [
    [
      "the page as it starts",
      {},
      {},
      [HEAD, "Slice thickness|1.6 m|3.2 m|6.3 m|9.5 m|14.3 m"],
      "h:b54cdf94:1557 x:3.2 m|at 10 m|6.3 m|at 20 m|9.5 m|at 30 m|to scale",
      "t:drawn 1.2% too far out",
      "a03f4288",
    ],
    [
      "the page as it starts, in sv-SE",
      {},
      SV,
      [HEAD, "Slice thickness|1,6 m|3,2 m|6,3 m|9,5 m|14,3 m"],
      "h:8c0b20e6:1557 x:3,2 m|at 10 m|6,3 m|at 20 m|9,5 m|at 30 m|to scale",
      "t:drawn 1,2% too far out",
      "787d6842",
    ],
    [
      "a slice of 22 degrees: the widest drawn to scale",
      { att: "22" },
      {},
      [HEAD, "Slice thickness|1.9 m|3.9 m|7.8 m|11.7 m|17.5 m"],
      "h:7d045ec7:1552 x:3.9 m|at 10 m|7.8 m|at 20 m|11.7 m|at 30 m|to scale",
      "t:drawn 1.9% too far out",
      "e4d97943",
    ],
    [
      "a slice of 23 degrees: the narrowest drawn narrowed",
      { att: "23" },
      {},
      [HEAD, "Slice thickness|2.0 m|4.1 m|8.1 m|12.2 m|18.3 m"],
      "h:c2774948:1526 x:4.1 m|at 10 m|8.1 m|at 20 m|12.2 m|at 30 m|width narrowed to fit",
      "t:drawn 2.0% too far out",
      "06e26baf",
    ],
    [
      "a slice of 89.9 degrees",
      { att: "89.9" },
      {},
      [HEAD, "Slice thickness|10.0 m|20.0 m|39.9 m|59.9 m|89.8 m"],
      "h:0e137da2:1512 x:20.0 m|at 10 m|39.9 m|at 20 m|59.9 m|at 30 m|width narrowed to fit",
      "t:drawn 41.3% too far out",
      "c651c43d",
    ],
    [
      "a slice of 0.1 degrees",
      { att: "0.1" },
      {},
      [HEAD, "Slice thickness|0.01 m|0.02 m|0.03 m|0.05 m|0.08 m"],
      "h:a3ec5d0c:1556 x:0.02 m|at 10 m|0.03 m|at 20 m|0.05 m|at 30 m|to scale",
      "t:drawn 0.0% too far out",
      "4d80770b",
    ],
    [
      "a slice of 1 degree",
      { att: "1" },
      {},
      [HEAD, "Slice thickness|0.09 m|0.17 m|0.35 m|0.52 m|0.79 m"],
      "h:a98f0441:1556 x:0.17 m|at 10 m|0.35 m|at 20 m|0.52 m|at 30 m|to scale",
      "t:drawn 0.0% too far out",
      "05e5a480",
    ],
    [
      "a slice of 45 degrees",
      { att: "45" },
      {},
      [HEAD, "Slice thickness|4.1 m|8.3 m|16.6 m|24.9 m|37.3 m"],
      "h:cb8f3f77:1511 x:8.3 m|at 10 m|16.6 m|at 20 m|24.9 m|at 30 m|width narrowed to fit",
      "t:drawn 8.2% too far out",
      "f7d65f7e",
    ],
    [
      "a slice of 45 degrees, in sv-SE",
      { att: "45" },
      SV,
      [HEAD, "Slice thickness|4,1 m|8,3 m|16,6 m|24,9 m|37,3 m"],
      "h:57625295:1511 x:8,3 m|at 10 m|16,6 m|at 20 m|24,9 m|at 30 m|width narrowed to fit",
      "t:drawn 8,2% too far out",
      "7c6a2fd2",
    ],
    [
      "a slice of 13.3 degrees",
      { att: "13.3" },
      {},
      [HEAD, "Slice thickness|1.2 m|2.3 m|4.7 m|7.0 m|10.5 m"],
      "h:d9128926:1554 x:2.3 m|at 10 m|4.7 m|at 20 m|7.0 m|at 30 m|to scale",
      "t:drawn 0.7% too far out",
      "e51af12e",
    ],
  ];

  it.each(cases)("%s", (_what, fields, setup, table, picture, edge, digest) => {
    const view = viewOf(fields, setup);
    expect(tableOf(view["slice-table"]?.html ?? "")).toEqual(table);
    expect(toldOf(view, ["slice-svg", "edge-err"])).toEqual([picture, edge]);
    expect(digestOf(view)).toBe(digest);
  });
});

describe("the fish in Forward and Down (renderAT, lines 923 to 942)", () => {
  const AHEAD = "t:Enter a distance ahead of 0 m or more. [shown]";
  const DEPTH =
    "t:The fish must be below the transducer (0.50 m) and above the bottom (10.5 m below the surface). [shown]";
  const SIDE = "t:Enter a side distance of 0 m or more. [shown]";
  const RANGE = "t:The fish has to be within the range (30.0 m) of the transducer. [shown]";

  /** The seven elements while the fish is wrong: its message, and a dash in the six results. */
  const wrong = (message: string): string[] => [message, DASH, DASH, DASH, DASH, DASH, DASH];

  /** The seven elements of the page as it starts. */
  const START = [
    NO_ERR,
    "t:yes, 5.5° off center",
    "t:15.1 m (really 15.0 m)",
    "t:5.0 m (really 5.0 m)",
    "t:no, 72.5° off center (edge 9.0°)",
    DASH,
    DASH,
  ];

  /** What is tested, the fields changed, the setup, the seven elements of `FISH`, and the digest of the view. */
  type Row = [what: string, fields: RawFields, setup: Setup, written: string[], digest: string];
  const cases: Row[] = [
    ["the page as it starts", {}, {}, START, "a03f4288"],
    ["a fish 1 m behind", { fx: "-1" }, {}, wrong(AHEAD), "48f15e69"],
    ["no distance ahead", { fx: "" }, {}, wrong(AHEAD), "48f15e69"],
    ["a distance ahead that is no number", { fx: "abc" }, {}, wrong(AHEAD), "48f15e69"],
    ["a distance ahead typed as hex is no number", { fx: "0x10" }, {}, wrong(AHEAD), "48f15e69"],
    [
      "a distance ahead typed as an exponent is no number",
      { fx: "1e1" },
      {},
      wrong(AHEAD),
      "48f15e69",
    ],
    [
      "a distance ahead typed with a plus sign is no number",
      { fx: "+10" },
      {},
      wrong(AHEAD),
      "48f15e69",
    ],
    [
      "a fish straight below: the valid edge",
      { fx: "0" },
      {},
      [
        NO_ERR,
        "t:no, 18.4° off center (edge 9.0°)",
        DASH,
        DASH,
        "t:yes, 0.0° off center",
        "t:1.5 m (really 1.5 m)",
        "t:5.0 m (really 5.0 m)",
      ],
      "4faa2eab",
    ],
    [
      "distance ahead and depth wrong: the distance is named",
      { fx: "-1", fz: "0.5" },
      {},
      wrong(AHEAD),
      "48f15e69",
    ],
    ["a fish at the transducer's depth", { fz: "0.5" }, {}, wrong(DEPTH), "f6790e88"],
    [
      "a fish just below the transducer",
      { fz: "0.51" },
      {},
      [
        NO_ERR,
        "t:yes, 5.7° off center",
        "t:15.1 m (really 15.0 m)",
        "t:0.51 m (really 0.51 m)",
        "t:no, 84.3° off center (edge 9.0°)",
        DASH,
        DASH,
      ],
      "fd1185cc",
    ],
    ["a fish at the bottom", { fz: "10.5" }, {}, wrong(DEPTH), "f6790e88"],
    [
      "a fish just above the bottom",
      { fz: "10.4" },
      {},
      [
        NO_ERR,
        "t:yes, 4.8° off center",
        "t:15.1 m (really 15.0 m)",
        "t:10.4 m (really 10.4 m)",
        "t:no, 56.3° off center (edge 9.0°)",
        DASH,
        DASH,
      ],
      "9e9960c0",
    ],
    [
      "depth and side distance wrong: the depth is named",
      { fz: "", fy: "abc" },
      {},
      wrong(DEPTH),
      "f6790e88",
    ],
    ["a side distance that is no number", { fy: "abc" }, {}, wrong(SIDE), "23882cc3"],
    ["no side distance", { fy: "" }, {}, wrong(SIDE), "23882cc3"],
    ["a fish 1.5 m to the other side: refused", { fy: "-1.5" }, {}, wrong(SIDE), "23882cc3"],
    [
      "a fish on the aim line",
      { fy: "0" },
      {},
      [
        NO_ERR,
        "t:yes, 0.0° off center",
        "t:15.0 m (really 15.0 m)",
        "t:5.0 m (really 5.0 m)",
        "t:no, 73.3° off center (edge 9.0°)",
        DASH,
        DASH,
      ],
      "dbc29d63",
    ],
    [
      "a fish 5 m to the side: outside the Forward slice",
      { fy: "5" },
      {},
      [
        NO_ERR,
        "t:no, 17.7° off center (edge 9.0°)",
        DASH,
        DASH,
        "t:no, 65.8° off center (edge 9.0°)",
        DASH,
        DASH,
      ],
      "838768ab",
    ],
    [
      "a fish 0.5 m ahead: inside the Down slice",
      { fx: "0.5" },
      {},
      [
        NO_ERR,
        "t:no, 18.3° off center (edge 9.0°)",
        DASH,
        DASH,
        "t:yes, 6.0° off center",
        "t:1.5 m (really 1.5 m)",
        "t:5.0 m (really 5.0 m)",
      ],
      "b03f7053",
    ],
    [
      "a fish 20 m to the side: outside the Down fan, which the text does not say",
      { fx: "0.2", fy: "20" },
      {},
      [
        NO_ERR,
        "t:no, 77.3° off center (edge 9.0°)",
        DASH,
        DASH,
        "t:no, 0.6° off center (edge 9.0°)",
        DASH,
        DASH,
      ],
      "6e699177",
    ],
    [
      "the fish exactly on the edge of the Forward slice",
      { att: "10.94249890686686" },
      {},
      [
        NO_ERR,
        "t:yes, 5.5° off center",
        "t:15.1 m (really 15.0 m)",
        "t:5.0 m (really 5.0 m)",
        "t:no, 72.5° off center (edge 5.5°)",
        DASH,
        DASH,
      ],
      "78f1f056",
    ],
    [
      "the fish just outside the edge of the Forward slice",
      { att: "10.942498906866854" },
      {},
      [
        NO_ERR,
        "t:no, 5.5° off center (edge 5.5°)",
        DASH,
        DASH,
        "t:no, 72.5° off center (edge 5.5°)",
        DASH,
        DASH,
      ],
      "aa058630",
    ],
    [
      "the fish exactly on the edge of the Down slice",
      { fx: "0.5", att: "12.034569728064064" },
      {},
      [
        NO_ERR,
        "t:no, 18.3° off center (edge 6.0°)",
        DASH,
        DASH,
        "t:yes, 6.0° off center",
        "t:1.5 m (really 1.5 m)",
        "t:5.0 m (really 5.0 m)",
      ],
      "70dcd437",
    ],
    [
      "the fish just outside the edge of the Down slice",
      { fx: "0.5", att: "12.034569728064058" },
      {},
      [
        NO_ERR,
        "t:no, 18.3° off center (edge 6.0°)",
        DASH,
        DASH,
        "t:no, 6.0° off center (edge 6.0°)",
        DASH,
        DASH,
      ],
      "239ddedf",
    ],
    [
      "the fish exactly on the edge of a Down fan of 90 degrees",
      { atw: "90", fx: "0.1", fy: "4.5" },
      {},
      [
        NO_ERR,
        "t:no, 45.0° off center (edge 9.0°)",
        DASH,
        DASH,
        "t:yes, 0.9° off center",
        "t:4.5 m (really 4.5 m)",
        "t:5.0 m (really 5.0 m)",
      ],
      "6bd62fc9",
    ],
    [
      "the fish just outside a Down fan of 89.99 degrees",
      { atw: "89.99", fx: "0.1", fy: "4.5" },
      {},
      [
        NO_ERR,
        "t:no, 45.0° off center (edge 9.0°)",
        DASH,
        DASH,
        "t:no, 0.9° off center (edge 9.0°)",
        DASH,
        DASH,
      ],
      "f72cc8e6",
    ],
    [
      "a deeper transducer",
      { zt: "2", fz: "2.5" },
      {},
      [
        NO_ERR,
        "t:yes, 5.7° off center",
        "t:15.1 m (really 15.0 m)",
        "t:2.5 m (really 2.5 m)",
        "t:no, 84.0° off center (edge 9.0°)",
        DASH,
        DASH,
      ],
      "b9552f55",
    ],
    [
      "a fish below the bottom of another depth",
      { dep: "3.2", zt: "0.25", fz: "9" },
      {},
      wrong(
        "t:The fish must be below the transducer (0.25 m) and above the bottom (3.5 m below the surface). [shown]",
      ),
      "21cf2fd0",
    ],
    [
      "the page as it starts, in sv-SE",
      {},
      SV,
      [
        NO_ERR,
        "t:yes, 5,5° off center",
        "t:15,1 m (really 15,0 m)",
        "t:5,0 m (really 5,0 m)",
        "t:no, 72,5° off center (edge 9,0°)",
        DASH,
        DASH,
      ],
      "787d6842",
    ],
    [
      "a fish at the transducer's depth, typed with a comma, in sv-SE",
      { fz: "0,5" },
      SV,
      wrong(
        "t:The fish must be below the transducer (0,50 m) and above the bottom (10,5 m below the surface). [shown]",
      ),
      "e24e3f6e",
    ],
    ["a fish 1000 m ahead, range 30 m: refused", { fx: "1000" }, {}, wrong(RANGE), "7f75e11c"],
    [
      "a fish 1000 m ahead, range 2000 m",
      { fx: "1000", atr: "2000" },
      {},
      [
        NO_ERR,
        "t:yes, 0.1° off center",
        "t:1000.0 m (really 1000.0 m)",
        "t:5.0 m (really 5.0 m)",
        "t:no, 89.7° off center (edge 9.0°)",
        DASH,
        DASH,
      ],
      "18425918",
    ],
    [
      // the digest is that of the page now: its slice picture says "narrowed", not "exaggerated" (866d5ea7 before)
      "a slice of 60 degrees and a fish 3 m to the side",
      { att: "60", fy: "3" },
      {},
      [
        NO_ERR,
        "t:yes, 10.8° off center",
        "t:15.3 m (really 15.0 m)",
        "t:5.1 m (really 5.0 m)",
        "t:no, 70.2° off center (edge 30.0°)",
        DASH,
        DASH,
      ],
      "e2d3c5ec",
    ],
    [
      "odd numbers all round",
      ODD,
      {},
      [
        NO_ERR,
        "t:no, 10.2° off center (edge 6.7°)",
        DASH,
        DASH,
        "t:no, 64.9° off center (edge 6.7°)",
        DASH,
        DASH,
      ],
      "230ceef5",
    ],
    [
      "odd numbers all round, the fish 0.3 m ahead",
      { ...ODD, fx: "0.3" },
      {},
      [
        NO_ERR,
        "t:no, 24.6° off center (edge 6.7°)",
        DASH,
        DASH,
        "t:yes, 3.8° off center",
        "t:1.9 m (really 1.9 m)",
        "t:4.5 m (really 4.5 m)",
      ],
      "cdfec91e",
    ],
  ];

  it.each(cases)("%s", (_what, fields, setup, written, digest) => {
    const view = viewOf(fields, setup);
    expect(toldOf(view, FISH)).toEqual(written);
    expect(digestOf(view)).toBe(digest);
  });

  it("takes a number field that is given as a text for no number", () => {
    const input = inputFor();
    const view = activeTargetView({ ...input, local: { ...input.local, fx: "15" } });
    expect(toldOf(view, FISH)).toEqual(wrong(AHEAD));
    expect(digestOf(view)).toBe("48f15e69");
  });

  it("takes a number field that is not given for no number", () => {
    const input = inputFor();
    const view = activeTargetView({ ...input, local: { fx: 15, fz: 5, sr: 20 } });
    expect(toldOf(view, FISH)).toEqual(wrong(SIDE));
    expect(digestOf(view)).toBe("23882cc3");
  });
});

describe("the fish against the range and the bottom, and the side distance (decision of 2026-12-02)", () => {
  // The page as it starts: depth 10 m, transducer 0.5 m down (the bottom is 10.5 m below the
  // surface), range 30 m, a fish 15 m ahead, 5 m deep, 1.5 m to the side.
  const RANGE = "The fish has to be within the range (30.0 m) of the transducer.";
  const SIDE = "Enter a side distance of 0 m or more.";
  const DRAWN =
    "The fish would be drawn below the bottom (10.5 m below the surface): enter a shallower fish or a smaller distance.";
  const messageOf = (fields: RawFields, setup: Setup = {}): string =>
    viewOf(fields, setup)["pos-err"]?.text ?? "";
  /** The labels of a screen that say where the fish is drawn (not "fish outside ..."). */
  const fishDrawn = (id: (typeof SCREENS)[number], fields: RawFields): string[] =>
    logTexts(drawn(id, inputFor(fields))).filter((text) => /^fish \d/.test(text));

  it.each<[string, RawFields, string]>([
    ["a side distance of -1.5", { fy: "-1.5" }, SIDE],
    ["a side distance just under 0", { fy: "-0.01" }, SIDE],
    ["a side distance of minus zero", { fy: "-0" }, ""],
    ["a side distance of 0", { fy: "0" }, ""],
    ["a side distance of 0.01", { fy: "0.01" }, ""],
    ["a side distance that is no number", { fy: "abc" }, SIDE],
  ])("%s: %j", (_what, fields, message) => {
    expect(messageOf(fields)).toBe(message);
  });

  it("shows the side distance's message, dashes for the six results, and draws the screens without the fish, for a negative distance", () => {
    const view = viewOf({ fy: "-1.5" });
    expect(toldOf(view, FISH)).toEqual([`t:${SIDE} [shown]`, ...Array(6).fill(DASH)]);
    expect(toldOf(view, ["sc-err"])).toEqual(["t:Fix the fish above first. [shown]"]);
    for (const id of SCREENS) expect(fishDrawn(id, { fy: "-1.5" })).toEqual([]);
  });

  // The fish is at 3 m ahead, 4 m below the transducer and on the aim line: 5 m from it, a 3-4-5
  // triangle, and the range is the distance from the transducer to the fish.
  const TRIANGLE: RawFields = { fx: "3", fz: "4.5", fy: "0" };
  it.each<[string, RawFields, string]>([
    ["a fish 40 m ahead, range 30 m", { fx: "40" }, RANGE],
    ["a fish 12,001 m ahead", { fx: "12001" }, RANGE],
    ["a fish 1e300 m ahead", { fx: `1${"0".repeat(300)}` }, RANGE],
    ["a fish 40 m to the side", { fy: "40" }, RANGE],
    ["a fish 25 m ahead and 20 m to the side: farther than either", { fx: "25", fy: "20" }, RANGE],
    ["a fish 29.9 m ahead", { fx: "29.9", fz: "0.51", fy: "0" }, ""],
    ["a fish at exactly the range (3-4-5, range 5 m)", { ...TRIANGLE, atr: "5" }, ""],
    [
      "a fish just beyond the range (range 4.9 m)",
      { ...TRIANGLE, atr: "4.9" },
      "The fish has to be within the range (4.9 m) of the transducer.",
    ],
    ["the same fish with the range 30 m", TRIANGLE, ""],
  ])("%s", (_what, fields, message) => {
    expect(messageOf(fields)).toBe(message);
  });

  it("names the range in the unit and the locale of the page", () => {
    expect(messageOf({ fx: "40" }, SV)).toBe(
      "The fish has to be within the range (30,0 m) of the transducer.",
    );
  });

  it("names the distance ahead before the range, the depth before the side distance, and the side distance before the range", () => {
    expect(messageOf({ fx: "-1", fy: "50" })).toBe("Enter a distance ahead of 0 m or more.");
    expect(messageOf({ fz: "0", fy: "-1" })).toBe(
      "The fish must be below the transducer (0.50 m) and above the bottom (10.5 m below the surface).",
    );
    expect(messageOf({ fy: "-1", fx: "40" })).toBe(SIDE);
  });

  it("shows the range's message, dashes for the six results and draws the screens without the fish", () => {
    const view = viewOf({ fx: "40" });
    expect(toldOf(view, FISH)).toEqual([`t:${RANGE} [shown]`, ...Array(6).fill(DASH)]);
    for (const id of SCREENS) expect(fishDrawn(id, { fx: "40" })).toEqual([]);
    expect(fishDrawn(CANVAS_FORWARD, {})).toHaveLength(1);
  });

  // The Forward view draws a fish at its distance from the transducer, in the direction of its
  // distance ahead and its depth, so a fish that is 1.5 m to the side is drawn deeper than it is.
  it.each<[string, RawFields, string]>([
    ["a fish at 10.49 m, in the Forward slice: drawn at 10.52 m", { fz: "10.49" }, DRAWN],
    ["a fish at 10.4 m: drawn at 10.43 m, above the bottom", { fz: "10.4" }, ""],
    ["a fish at 10.49 m outside both slices: not drawn", { fz: "10.49", fy: "5" }, ""],
    ["a fish at 10.49 m on the aim line: drawn where it is", { fz: "10.49", fy: "0" }, ""],
    ["a fish in the Forward slice at the real bottom: its own message first", { fz: "10.5" }, "D"],
  ])("%s", (_what, fields, message) => {
    const text = messageOf(fields);
    if (message === "D") expect(text).toMatch(/^The fish must be below the transducer/);
    else expect(text).toBe(message);
  });

  it("checks the depth the Down view draws as it checks Forward's", () => {
    // 1.5 m ahead and 3 m to the side: outside the Forward slice (16.5° off its centre, edge 9°),
    // inside the Down slice, where a fish at 10.49 m is drawn at about 10.59 m and one at 10.3 m
    // at about 10.41 m.
    const fields = { fx: "1.5", fy: "3", fz: "10.49" };
    expect(messageOf(fields)).toBe(DRAWN);
    expect(messageOf({ ...fields, fz: "10.3" })).toBe("");
  });

  it("writes the results of a fish that is accepted as before", () => {
    expect(toldOf(viewOf({ fz: "10.4" }), FISH).slice(0, 4)).toEqual([
      NO_ERR,
      "t:yes, 4.8° off center",
      "t:15.1 m (really 15.0 m)",
      "t:10.4 m (really 10.4 m)",
    ]);
  });
});

describe("the screen distance against the range (decision of 2026-12-02)", () => {
  const FAR = (range: string): string => `Enter a screen distance of ${range} or less (the range).`;
  const messageOf = (fields: RawFields, setup: Setup = {}): string =>
    viewOf(fields, setup)["sc-err"]?.text ?? "";

  it.each<[string, RawFields, string]>([
    ["a screen distance of 30.01 m, range 30 m", { sr: "30.01" }, FAR("30.0 m")],
    ["a screen distance of 100 m, range 30 m", { sr: "100" }, FAR("30.0 m")],
    ["a screen distance over 12,000 m", { sr: "12001" }, FAR("30.0 m")],
    ["a screen distance of 1e155", { sr: `1${"0".repeat(155)}` }, FAR("30.0 m")],
    ["a screen distance of 1e308", { sr: `1${"0".repeat(308)}` }, FAR("30.0 m")],
    ["a screen distance of exactly the range", { sr: "30" }, ""],
    ["a screen distance just under the range", { sr: "29.99" }, ""],
    [
      "a screen distance of 0, which has its own message",
      { sr: "0" },
      "Enter a screen distance greater than 0 m.",
    ],
    ["a range of 12 m and a screen distance of 12.01 m", { atr: "12", sr: "12.01" }, FAR("12.0 m")],
    ["a range of 12 m and a screen distance of 12 m", { atr: "12", sr: "12", fx: "5" }, ""],
  ])("%s", (_what, fields, message) => {
    expect(messageOf(fields)).toBe(message);
  });

  it("names the range in the unit and the locale of the page", () => {
    expect(messageOf({ sr: "31" }, SV)).toBe(FAR("30,0 m"));
  });

  it("shows the message with a dash for each of the four results, and the screens without the fish", () => {
    const view = viewOf({ sr: "100" });
    expect(toldOf(view, ["sc-z", "sc-x", "sc-f", "sc-fw"])).toEqual([DASH, DASH, DASH, DASH]);
    expect(toldOf(view, ["sc-b1", "sc-b2"])).toEqual(["t:20.6 m on screen", "t:52.4 m on screen"]);
  });

  it("names the screen distance before the fish", () => {
    expect(messageOf({ sr: "100", fx: "-1" })).toBe(FAR("30.0 m"));
  });
});

describe("the flat mode (renderAT, lines 944 to 967)", () => {
  const SCREEN = "t:Enter a screen distance greater than 0 m. [shown]";
  const FIRST = "t:Fix the fish above first. [shown]";
  const Z = "t:4.3 to 10.2 m below the surface";
  const X = "t:17.5 to 19.6 m";
  const B1 = "t:20.6 m on screen";
  const B2 = "t:52.4 m on screen";
  const NEVER = "t:never, the top of the slice stays in open water";
  const SEEN = "t:yes, drawn at 15.7 m (really 15.1 m away horizontally)";
  const SEEN_WIDE = "t:yes, drawn at 15.7 m";
  const ALL_BOTTOM = "t:on the bottom (the slice is all bottom here)";
  const SAME_LIMIT = "t:no, same depth limit as single Scout";
  const OUTSIDE = "t:no, it is 20.0° below horizontal; the slice covers 11.0° to 29.0°";

  /** What is tested, the fields changed, the setup, the seven elements of `FLAT`, and the digest of the view. */
  type Row = [what: string, fields: RawFields, setup: Setup, written: string[], digest: string];

  /** A fish to the side of the fan, a fish on the 45 degree line, and one 45 degrees below horizontal. */
  const BEARING: RawFields = { fx: "5", fy: "20", fz: "8" };
  const DIAGONAL: RawFields = { fx: "4", fy: "4", fz: "2.56" };
  const ELEVATION_45: RawFields = { fx: "3", fy: "4", fz: "5.5", att: "10" };

  const cases: Row[] = [
    ["the page as it starts", {}, {}, [NO_ERR, Z, X, B1, B2, SEEN, SEEN_WIDE], "a03f4288"],
    [
      "a screen distance of 0",
      { sr: "0" },
      {},
      [SCREEN, DASH, DASH, B1, B2, DASH, DASH],
      "346110f8",
    ],
    ["no screen distance", { sr: "" }, {}, [SCREEN, DASH, DASH, B1, B2, DASH, DASH], "346110f8"],
    [
      "a screen distance of -1",
      { sr: "-1" },
      {},
      [SCREEN, DASH, DASH, B1, B2, DASH, DASH],
      "346110f8",
    ],
    ["the fish wrong", { fx: "-1" }, {}, [FIRST, DASH, DASH, B1, B2, DASH, DASH], "48f15e69"],
    [
      "screen distance and fish wrong: the screen distance is named",
      { sr: "0", fx: "-1" },
      {},
      [SCREEN, DASH, DASH, B1, B2, DASH, DASH],
      "48a9e50c",
    ],
    [
      "a screen distance of 29 m: the slice reaches the bottom",
      { sr: "29" },
      {},
      [NO_ERR, "t:6.0 to 10.5 m below the surface", "t:27.2 to 28.5 m", B1, B2, SEEN, SEEN_WIDE],
      "21f77539",
    ],
    [
      "a screen distance of 0.5 m",
      { sr: "0.5" },
      {},
      [NO_ERR, "t:0.60 to 0.74 m below the surface", "t:0.44 to 0.49 m", B1, B2, SEEN, SEEN_WIDE],
      "9cb89bb9",
    ],
    [
      "a mount angle of 5 degrees: the top of the slice points up",
      { atsb: "5" },
      {},
      [
        NO_ERR,
        "t:0.00 to 5.3 m below the surface",
        "t:19.4 to 20.0 m",
        "t:41.3 m on screen",
        NEVER,
        "t:no, it is 16.6° below horizontal; the slice covers 0.0° to 14.0°",
        SAME_LIMIT,
      ],
      "7c820056",
    ],
    [
      "a mount angle of 0 degrees: the slice reaches the surface",
      { atsb: "0" },
      {},
      [
        NO_ERR,
        "t:0.00 to 3.6 m below the surface",
        "t:19.8 to 20.0 m",
        "t:63.9 m on screen",
        NEVER,
        "t:no, it is 16.6° below horizontal; the slice covers 0.0° to 9.0°",
        SAME_LIMIT,
      ],
      "94b3774f",
    ],
    [
      "a mount angle of 9 degrees: the top of the slice is level",
      { atsb: "9" },
      {},
      [
        NO_ERR,
        "t:0.50 to 6.7 m below the surface",
        "t:19.0 to 20.0 m",
        "t:32.4 m on screen",
        NEVER,
        SEEN,
        SEEN_WIDE,
      ],
      "8fb79913",
    ],
    [
      "a mount angle of 60 degrees: the slice is all bottom",
      { atsb: "60" },
      {},
      [
        NO_ERR,
        ALL_BOTTOM,
        "t:17.3 m",
        "t:10.7 m on screen",
        "t:12.9 m on screen",
        "t:no, it is 16.6° below horizontal; the slice covers 51.0° to 69.0°",
        SAME_LIMIT,
      ],
      "0851c9c2",
    ],
    [
      "a slice whose lower edge points straight down, read just under the transducer",
      { atsb: "80", att: "20", zt: "0.3", sr: "0.1" },
      {},
      [
        NO_ERR,
        "t:0.39 to 0.40 m below the surface",
        "t:0.00 to 0.03 m",
        "t:10.0 m on screen",
        "t:10.6 m on screen",
        "t:no, it is 17.3° below horizontal; the slice covers 70.0° to 90.0°",
        SAME_LIMIT,
      ],
      "29ab3fd2",
    ],
    [
      "a fish too deep for the slice",
      { fx: "3", fz: "9" },
      {},
      [
        NO_ERR,
        Z,
        X,
        B1,
        B2,
        "t:no, it is 68.5° below horizontal; the slice covers 11.0° to 29.0°",
        SAME_LIMIT,
      ],
      "72dcabef",
    ],
    [
      "a fish outside the fan to the side, which the text does not say",
      BEARING,
      {},
      [NO_ERR, Z, X, B1, B2, OUTSIDE, "t:yes, drawn at 21.9 m"],
      "600d5c3f",
    ],
    [
      "the same fish and a fan of 40 degrees: outside the wide view too",
      { ...BEARING, atw: "40" },
      {},
      [NO_ERR, Z, X, B1, B2, OUTSIDE, "t:no, outside the 80° view"],
      "904aa6c2",
    ],
    [
      "a fish exactly on the edge of a fan of 90 degrees",
      { ...DIAGONAL, atw: "90" },
      {},
      [
        NO_ERR,
        Z,
        X,
        B1,
        B2,
        "t:yes, drawn at 6.0 m (really 5.7 m away horizontally)",
        "t:yes, drawn at 6.0 m",
      ],
      "c927bbff",
    ],
    [
      "the same fish just outside a fan of 89.99 degrees",
      { ...DIAGONAL, atw: "89.99" },
      {},
      [NO_ERR, Z, X, B1, B2, OUTSIDE, "t:yes, drawn at 6.0 m"],
      "4c59dc51",
    ],
    [
      "a fish exactly on the edge of the wide view of a fan of 45 degrees",
      { ...DIAGONAL, atw: "45" },
      {},
      [NO_ERR, Z, X, B1, B2, OUTSIDE, "t:yes, drawn at 6.0 m"],
      "4c59dc51",
    ],
    [
      "the same fish just outside the wide view of a fan of 44.99 degrees",
      { ...DIAGONAL, atw: "44.99" },
      {},
      [NO_ERR, Z, X, B1, B2, OUTSIDE, "t:no, outside the 90° view"],
      "851cc4c1",
    ],
    [
      "a fish exactly on the lower edge of the slice",
      { ...ELEVATION_45, atsb: "40" },
      {},
      [
        NO_ERR,
        ALL_BOTTOM,
        "t:17.3 m",
        "t:14.1 m on screen",
        "t:17.4 m on screen",
        "t:yes, drawn at 7.1 m (really 5.0 m away horizontally)",
        "t:yes, drawn at 7.1 m",
      ],
      "aa8d216e",
    ],
    [
      "the same fish just under the lower edge",
      { ...ELEVATION_45, atsb: "39.99" },
      {},
      [
        NO_ERR,
        ALL_BOTTOM,
        "t:17.3 m",
        "t:14.1 m on screen",
        "t:17.4 m on screen",
        "t:no, it is 45.0° below horizontal; the slice covers 35.0° to 45.0°",
        SAME_LIMIT,
      ],
      "0df59bea",
    ],
    [
      "a fish exactly on the upper edge of the slice",
      { ...ELEVATION_45, atsb: "50" },
      {},
      [
        NO_ERR,
        ALL_BOTTOM,
        "t:17.3 m",
        "t:12.2 m on screen",
        "t:14.1 m on screen",
        "t:yes, drawn at 7.1 m (really 5.0 m away horizontally)",
        "t:yes, drawn at 7.1 m",
      ],
      "1c09dbbd",
    ],
    [
      "the same fish just over the upper edge",
      { ...ELEVATION_45, atsb: "50.01" },
      {},
      [
        NO_ERR,
        ALL_BOTTOM,
        "t:17.3 m",
        "t:12.2 m on screen",
        "t:14.1 m on screen",
        "t:no, it is 45.0° below horizontal; the slice covers 45.0° to 55.0°",
        SAME_LIMIT,
      ],
      "45907a65",
    ],
    [
      "one transducer: the wide view's line is written all the same",
      { "at-n": "1" },
      {},
      [NO_ERR, Z, X, B1, B2, SEEN, SEEN_WIDE],
      "a03f4288",
    ],
    [
      "the page as it starts, in sv-SE",
      {},
      SV,
      [
        NO_ERR,
        "t:4,3 to 10,2 m below the surface",
        "t:17,5 to 19,6 m",
        "t:20,6 m on screen",
        "t:52,4 m on screen",
        "t:yes, drawn at 15,7 m (really 15,1 m away horizontally)",
        "t:yes, drawn at 15,7 m",
      ],
      "787d6842",
    ],
    [
      "a mount angle of -20 degrees while the live sonar is not ticked",
      { ...UNTICKED, atsb: "-20" },
      {},
      [
        NO_ERR,
        "t:0.00 to -3.3 m below the surface",
        "t:19.6 to 20.0 m",
        "t:never",
        NEVER,
        "t:no, it is 16.6° below horizontal; the slice covers 0.0° to -11.0°",
        SAME_LIMIT,
      ],
      "abd3cdd9",
    ],
    [
      "a depth of 0.1 m under a transducer 0.3 m down",
      { dep: "0.1", zt: "0.3", atr: "1", fz: "0.35", fx: "0.2", fy: "0", sr: "0.2" },
      {},
      [
        NO_ERR,
        "t:0.34 to 0.40 m below the surface",
        "t:0.17 to 0.20 m",
        "t:0.21 m on screen",
        "t:0.52 m on screen",
        "t:yes, drawn at 0.21 m (really 0.20 m away horizontally)",
        "t:yes, drawn at 0.21 m",
      ],
      "913d18d2",
    ],
    [
      "another brand, with the fish too deep",
      { "live-p": "lvs34", fx: "3", fz: "9" },
      {},
      [
        NO_ERR,
        Z,
        X,
        B1,
        B2,
        "t:no, it is 68.5° below horizontal; the slice covers 11.0° to 29.0°",
        "t:no, same depth limit as single Perspective",
      ],
      "b6a7bfbb",
    ],
    [
      "a depth of 40 m and a screen distance of 45 m",
      { dep: "40", atr: "60", sr: "45" },
      {},
      [
        NO_ERR,
        "t:9.1 to 22.3 m below the surface",
        "t:39.4 to 44.2 m",
        "t:82.5 m on screen",
        "t:209.6 m on screen",
        SEEN,
        SEEN_WIDE,
      ],
      "a93c5b0b",
    ],
    [
      "odd numbers all round",
      ODD,
      {},
      [
        NO_ERR,
        "t:3.7 to 6.1 m below the surface",
        "t:9.7 to 10.8 m",
        "t:14.4 m on screen",
        "t:24.6 m on screen",
        "t:yes, drawn at 10.7 m (really 9.9 m away horizontally)",
        "t:yes, drawn at 10.7 m",
      ],
      "230ceef5",
    ],
    [
      "odd numbers all round, the slice all bottom",
      { ...ODD, atsb: "61.7", sr: "9.1" },
      {},
      [
        NO_ERR,
        ALL_BOTTOM,
        "t:5.4 m",
        "t:7.9 m on screen",
        "t:8.9 m on screen",
        "t:no, it is 22.7° below horizontal; the slice covers 55.1° to 68.4°",
        SAME_LIMIT,
      ],
      "85fbf546",
    ],
    // The rows after this comment were added after the module was written, for variants of it that the other rows could not tell.
    [
      "a fish at 45.2° and a fan of 90°: the single Scout fan",
      { atw: "90", fx: "10", fy: "10.1" },
      {},
      [
        NO_ERR,
        Z,
        X,
        B1,
        B2,
        "t:no, it is 17.6° below horizontal; the slice covers 11.0° to 29.0°",
        "t:yes, drawn at 14.9 m",
      ],
      "ff3ebc2a",
    ],
    [
      "a fish at 45.2° and a fan of 45°: the wide fan",
      { atw: "45", fx: "10", fy: "10.1" },
      {},
      [
        NO_ERR,
        Z,
        X,
        B1,
        B2,
        "t:no, it is 17.6° below horizontal; the slice covers 11.0° to 29.0°",
        "t:no, outside the 90° view",
      ],
      "d2825900",
    ],
    [
      "a screen distance of 52.408430641678486 m: the slice meets the bottom exactly",
      { sr: "52.408430641678486", atr: "60" },
      {},
      [NO_ERR, ALL_BOTTOM, "t:51.4 m", B1, B2, SEEN, SEEN_WIDE],
      "4a3adc30",
    ],
    [
      "a slice at 88.5° to 89.5°, a depth of 10 m and a screen distance of 10.004 m: all bottom, barely out",
      { atsb: "89", att: "1", dep: "10", zt: "0", sr: "10.004" },
      {},
      [
        NO_ERR,
        ALL_BOTTOM,
        "t:0.28 m",
        "t:10.0 m on screen",
        "t:10.0 m on screen",
        "t:no, it is 18.3° below horizontal; the slice covers 88.5° to 89.5°",
        SAME_LIMIT,
      ],
      "91307125",
    ],
    [
      "a fan of 23.25° and a fish 76° to the side: the wide screen says outside the view of a width on a half degree",
      { atw: "23.25", fx: "5", fy: "20" },
      {},
      [
        NO_ERR,
        Z,
        X,
        B1,
        B2,
        "t:no, it is 12.3° below horizontal; the slice covers 11.0° to 29.0°",
        "t:no, outside the 47° view",
      ],
      "5a8f15e8",
    ],
  ];

  it.each(cases)("%s", (_what, fields, setup, written, digest) => {
    const view = viewOf(fields, setup);
    expect(toldOf(view, FLAT)).toEqual(written);
    expect(digestOf(view)).toBe(digest);
  });
});

describe("the four simulated screens (lines 776 to 849)", () => {
  /** The fish of the rows of the flat mode. */
  const BEARING: RawFields = { fx: "5", fy: "20", fz: "8" };

  /** What is tested, the fields changed, the setup, and the log of each screen as `logSum` gives it. */
  type Row = [
    what: string,
    fields: RawFields,
    setup: Setup,
    logs: readonly [scrF: string, scrD: string, scrS: string, scrW: string],
  ];
  const AT_PAGE_SIZE: Setup = { sizes: PAGE };
  const cases: Row[] = [
    ["the page as it starts", {}, {}, ["22:961d2fe8", "23:20d3bd4e", "33:17edf85d", "33:3d500070"]],
    [
      "the page as it starts, at the page's size",
      {},
      AT_PAGE_SIZE,
      ["35:79445b77", "30:28cdaace", "47:aa84ab9e", "40:987e3302"],
    ],
    [
      "the page as it starts, in sv-SE",
      {},
      SV,
      ["22:9b45c07c", "23:20d3bd4e", "33:e045585d", "33:3b524da4"],
    ],
    [
      "a range of 20 m: a ring every 5 m",
      { atr: "20" },
      {},
      ["25:19523463", "23:93cda65f", "30:5cb2dee1", "30:a55fde47"],
    ],
    [
      "a range of 21 m: a ring every 10 m",
      { atr: "21" },
      {},
      ["22:cfdc0273", "23:9f1952f0", "30:54ac03f4", "30:d47e005c"],
    ],
    [
      "a range of 50 m: a ring every 10 m",
      { atr: "50" },
      {},
      ["22:7bdb39b6", "23:55ac4293", "30:6c8d215b", "30:9636809c"],
    ],
    [
      "a range of 51 m: a ring every 20 m",
      { atr: "51" },
      {},
      ["12:daa5789c", "23:dd039ac1", "30:90f327fd", "30:a863c05b"],
    ],
    [
      "a range of 5 m: the bottom is out of range",
      { atr: "5" },
      {},
      ["29:fc2a840d", "30:b2bf3bd8", "27:4737b512", "27:1428db55"],
    ],
    [
      "a range of 0.5 m",
      { atr: "0.5" },
      {},
      ["19:f3db376d", "30:b2bf3bd8", "17:18ecab14", "17:f47b8b34"],
    ],
    [
      "the fish wrong",
      { fx: "-1" },
      {},
      ["22:21d17de6", "23:20d3bd4e", "33:522fa504", "40:8ebc052e"],
    ],
    [
      "a fish straight below",
      { fx: "0" },
      {},
      ["22:21d17de6", "23:f8b0336c", "33:522fa504", "40:8ebc052e"],
    ],
    [
      "a fish straight below on the aim line: the edge of the Forward view",
      { fx: "0", fy: "0" },
      {},
      ["22:8206d7ac", "23:66d856e5", "33:522fa504", "40:8ebc052e"],
    ],
    [
      "a fish 0.5 m ahead: inside the Down slice",
      { fx: "0.5" },
      {},
      ["22:21d17de6", "23:7c411a35", "33:522fa504", "40:8ebc052e"],
    ],
    [
      "a fish 5 m to the side: outside the Forward slice",
      { fy: "5" },
      {},
      ["22:21d17de6", "23:20d3bd4e", "33:26eeb123", "33:17e67857"],
    ],
    [
      "a fish 20 m to the side: outside the Down fan",
      { fx: "0.2", fy: "20" },
      {},
      ["22:21d17de6", "23:20d3bd4e", "33:522fa504", "33:289fb034"],
    ],
    [
      "a fan of 180 degrees",
      { atw: "180" },
      {},
      ["22:961d2fe8", "23:8283038c", "33:2894c256", "33:a05b6f7e"],
    ],
    [
      "a fan of 60 degrees",
      { atw: "60" },
      {},
      ["22:961d2fe8", "23:9c525d9b", "40:e779cd99", "33:be6f86fa"],
    ],
    [
      "a fan of 90 degrees",
      { atw: "90" },
      {},
      ["22:961d2fe8", "23:29e64e32", "33:6fd487d4", "33:2894c256"],
    ],
    [
      "a fan of 40 degrees and a fish outside it",
      { ...BEARING, atw: "40" },
      {},
      ["22:21d17de6", "23:1b5ab372", "47:fcb88043", "47:21c7856e"],
    ],
    [
      "a fish outside the fan to the side, inside the wide view",
      BEARING,
      {},
      ["22:21d17de6", "23:20d3bd4e", "33:522fa504", "33:2f739a9e"],
    ],
    [
      "one transducer: no wide view",
      { "at-n": "1" },
      {},
      ["22:961d2fe8", "23:20d3bd4e", "33:17edf85d", NOTHING],
    ],
    [
      "another brand without a wide view, the fish wrong",
      { "live-p": "lvs34", fx: "-1" },
      {},
      ["22:21d17de6", "23:20d3bd4e", "33:340d0c66", NOTHING],
    ],
    [
      "another model with a wide view, the fish wrong",
      { "live-p": "at2xl", fx: "-1" },
      {},
      ["22:21d17de6", "23:20d3bd4e", "33:fb90dc1b", "40:3564bc33"],
    ],
    [
      "a mount angle of 5 degrees: the top of the slice never meets the bottom",
      { atsb: "5" },
      {},
      ["22:961d2fe8", "23:20d3bd4e", "40:2d346c15", "47:18140a73"],
    ],
    [
      "a thin slice over a shallow bottom",
      { dep: "2", att: "0.5" },
      {},
      ["22:53324ca6", "23:716251ce", "40:01fa1108", "47:6209f8ae"],
    ],
    [
      "a mount angle of 60 degrees",
      { atsb: "60" },
      {},
      ["22:961d2fe8", "23:20d3bd4e", "40:b29de171", "40:65ca6160"],
    ],
    [
      "the bottom starts exactly at the range",
      { atsb: "80", att: "20", atr: "10" },
      {},
      ["32:00023302", "30:b2bf3bd8", "37:66765eb5", "37:cd8f1816"],
    ],
    [
      "a depth of 0.1 m under a transducer 0.3 m down",
      { dep: "0.1", zt: "0.3", atr: "1", fz: "0.35", fx: "0.2", fy: "0", sr: "0.2" },
      {},
      ["12:b275caaa", "23:1b349944", "17:634b5e86", "17:3af13809"],
    ],
    [
      "a depth of 40 m: the bottom is below the Down screen",
      { dep: "40" },
      {},
      ["22:ef2a298b", "30:433dd14c", "33:1d1a604d", "33:bba0c370"],
    ],
    [
      "a fish 25 m ahead, at the page's size: its label is held inside the Forward screen",
      { fx: "25" },
      AT_PAGE_SIZE,
      ["35:42e151dd", "30:28cdaace", "54:d2a3f0cc", "54:c0a7ef91"],
    ],
    [
      "a fish far to the side, at the page's size: its label is held inside the flat screen",
      { fx: "8", fy: "16", fz: "7" },
      AT_PAGE_SIZE,
      ["49:7d3feddc", "30:28cdaace", "54:6bfa319a", "54:d11e2972"],
    ],
    [
      "a narrow Forward screen, as wide as it is high",
      {},
      { sizes: { ...STAND_IN, scrF: [60, 90] } },
      ["22:989c46da", "23:20d3bd4e", "33:17edf85d", "33:3d500070"],
    ],
    [
      "a fan of 60 degrees, at the page's size",
      { atw: "60" },
      AT_PAGE_SIZE,
      ["35:79445b77", "30:be615223", "47:404a6d66", "47:919542b8"],
    ],
    [
      "a fan of 180 degrees, at the page's size",
      { atw: "180" },
      AT_PAGE_SIZE,
      ["35:79445b77", "30:39d68380", "47:87cee2c1", "40:2499dd12"],
    ],
    [
      "a deeper transducer",
      { zt: "3", fz: "6" },
      {},
      ["22:b811b8a4", "23:20d3bd4e", "33:00e5fd51", "33:7ecc3226"],
    ],
    [
      "a transducer at the surface",
      { zt: "0" },
      {},
      ["22:21b5bbe1", "23:20d3bd4e", "33:0a9e3fd0", "33:70400b62"],
    ],
    [
      "a thickness of 45 degrees",
      { att: "45" },
      {},
      ["22:961d2fe8", "23:20d3bd4e", "33:011b13ab", "33:762921c2"],
    ],
    [
      "a screen distance of 0: the flat screens are drawn without the fish",
      { sr: "0" },
      {},
      ["22:961d2fe8", "23:20d3bd4e", "33:522fa504", "40:8ebc052e"],
    ],
    ...[
      ["a range", { atr: "0" }],
      ["a transducer depth", { zt: "-1" }],
      ["a thickness", { att: "90" }],
      ["a mount angle", { atsb: "90" }],
    ].map(
      ([what, fields]): Row => [
        `${what} that is wrong: each canvas is cleared and nothing is drawn, as for a depth`,
        fields as RawFields,
        {},
        ["1:c63ff518", "1:495683f5", "1:c63ff518", "1:65df7b04"],
      ],
    ),
    [
      // each canvas is cleared, as big as it is: the Forward and the flat screen are of one size
      "a depth that is wrong: each canvas is cleared and nothing is drawn",
      { dep: "" },
      {},
      ["1:c63ff518", "1:495683f5", "1:c63ff518", "1:65df7b04"],
    ],
    [
      "odd numbers all round",
      ODD,
      {},
      ["22:aabd8636", "23:6ba1f6a2", "30:e83156c6", "30:2e5a117a"],
    ],
    [
      "odd numbers all round, at the page's size",
      ODD,
      AT_PAGE_SIZE,
      ["39:cbda5a81", "30:ec26069b", "44:345937a3", "44:89d67c5a"],
    ],
    [
      "odd numbers all round, the fish 0.3 m ahead, at the page's size",
      { ...ODD, fx: "0.3" },
      AT_PAGE_SIZE,
      ["39:cbda5a81", "30:61fa49a2", "44:979aa6ad", "44:1901500f"],
    ],
    [
      "a fan of 175 degrees",
      { atw: "175" },
      {},
      ["22:961d2fe8", "23:0a12ec44", "33:a43e9521", "33:31294730"],
    ],
    [
      "a depth of 0.1 m under a transducer 0.3 m down, at the page's size",
      { ...TINY, fz: "0.35", fx: "0.2", fy: "0", sr: "0.2" },
      AT_PAGE_SIZE,
      ["19:877167eb", "23:b14327f2", "17:80458039", "17:339ee629"],
    ],
    // The rows after this comment were added after the module was written, for variants of it that the other rows could not tell.
    [
      "a fish at 45.2° and a fan of 90°: the single Scout fan",
      { atw: "90", fx: "10", fy: "10.1" },
      {},
      ["22:21d17de6", "23:29e64e32", "40:6a10a6f5", "33:0def0af9"],
    ],
    [
      "a fish at 45.2° and a fan of 45°: the wide fan",
      { atw: "45", fx: "10", fy: "10.1" },
      {},
      ["22:21d17de6", "23:ca6985e7", "47:97397ba4", "40:6a10a6f5"],
    ],
    [
      "a fish 0.35 m ahead, 5 m down, a range of 70 m: its disc lands on a pixel",
      { atr: "70", zt: "0", dep: "10", fx: "0.35", fy: "0", fz: "5" },
      {},
      ["12:4166102b", "23:422d440e", "40:844c5759", "24:af287cb7"],
    ],
    [
      "a fish 0.35 m to the side, 5 m down, a fan of 180°: its disc lands on a pixel",
      { atr: "50", atw: "180", zt: "0", dep: "10", fx: "0", fy: "0.35", fz: "5" },
      {},
      ["15:b85928cc", "23:66de49b8", "30:1d356ede", "30:306ad4ca"],
    ],
    [
      "a bottom 0.23431337983185427 m deep: a pixel 0.3 m from where the bottom starts",
      { atr: "10", zt: "0", dep: "0.23431337983185427", fz: "0.1", fx: "1", fy: "0.1" },
      {},
      ["32:f26ec4d5", "23:847f25ad", "37:dd4d2be7", "37:4b7b3ff3"],
    ],
    [
      "a fish 0.1 m under a transducer 0.5 m down and 15 m ahead: 89.6° from straight down",
      { dep: "1", fz: "0.6" },
      {},
      ["22:9cbee21e", "23:3f54aad8", "40:260ef6a8", "47:911f6daa"],
    ],
  ];

  it.each(cases)("%s", (_what, fields, setup, logs) => {
    const input = inputFor(fields, setup);
    const sizes = setup.sizes ?? STAND_IN;
    expect(SCREENS.map((id) => logSum(drawnAsEarlier(id, input, sizes[id])))).toEqual(logs);
  });

  // The place of the fish's label to the last bit. The fields are what a user can
  // type, with one decimal. The earlier lines (drawDown, lines 810 to 826, with the fish as
  // renderAT, lines 936 to 941, gives it; drawScoutGen, lines 827 to 849, with lines 958 to 966)
  // were run unchanged at the page's size. A form of the arithmetic with the same value in
  // another order moves the label by a last bit, and no other row of this file sees it:
  // `(fy * hypot) / rho` for `fy * k`, the same for `zr * k`, `hypot(fy, zr, fx)` for the
  // numerator of `k` (Down), and `atan2(fy, fx) * (180 / PI)` for the bearing (Flat).
  const labelOf = (id: Screen, fields: RawFields): string[] =>
    logTexts(drawn(id, inputFor(fields), PAGE[id])).filter((text) => text.startsWith("fish"));
  const sumOf = (id: Screen, fields: RawFields): string =>
    logSum(drawn(id, inputFor(fields), PAGE[id]));

  it("places the label of a fish on the Down screen to the last bit", () => {
    const fish = { fx: "0.5", fy: "7.1", fz: "5.8" };
    expect(labelOf(CANVAS_DOWN, fish)).toEqual([
      "fish 5.8 m deep@231.6175354101112@32.55956868642103",
    ]);
    expect(sumOf(CANVAS_DOWN, fish)).toBe("30:2ecb9f99");
  });

  it("places the label of a fish on the Flat screen to the last bit", () => {
    const fish = { fx: "6.9", fy: "5", fz: "4.9" };
    expect(labelOf(CANVAS_FLAT, fish)).toEqual([
      "fish 9.6 m@222.51494613379933@140.37604838506388",
    ]);
    expect(sumOf(CANVAS_FLAT, fish)).toBe("54:d31ea7de");
  });

  it("writes the texts of the page as it starts where the earlier lines write them", () => {
    const input = inputFor();
    expect(SCREENS.map((id) => logTexts(drawn(id, input)))).toEqual([
      [
        "bottom 10.5 m@114@29.333333333333336",
        "fish 15.1 m ahead, 5.0 m deep@-70@12.548055170973853",
      ],
      ["port@8@72", "starboard@112@72", "fish outside the slice@8@20"],
      ["10 m@64@60.07974000974646", "fish 15.7 m@40@29.87989442870662"],
      ["10 m@64@57.33333333333333", "fish 15.7 m@40@27.90990476623493"],
    ]);
  });

  it("writes the same texts at the page's size", () => {
    const input = inputFor();
    expect(SCREENS.map((id) => logTexts(drawn(id, input, PAGE[id])))).toEqual([
      [
        "10 m@98@24",
        "bottom 10.5 m@354@86",
        "fish 15.1 m ahead, 5.0 m deep@142.54920195398688@38.16476058619607",
      ],
      [
        "port@8@222",
        "starboard@352@222",
        "bottom 10.5 m@180@65.335558016569",
        "fish outside the slice@8@20",
      ],
      [
        "10 m@184@146.671116033138",
        "30 m@184@24",
        "bottom starts 20.6 m@352@73.49194444222987",
        "fish 15.7 m@197.60150329921044@91.99164105760254",
      ],
      [
        "10 m@184@117.72583002030481",
        "30 m@184@24",
        "fish 15.7 m@195.3359474932803@71.22927009765434",
      ],
    ]);
  });

  it("names the flat mode on the flat screen and the wide transducer on the wide screen when the fish is not in them", () => {
    const input = inputFor({ "live-p": "at2xl", fx: "-1" });
    expect(logTexts(drawn(CANVAS_FLAT, input)).at(-1)).toBe("fish not in this Scout XL view@8@73");
    expect(logTexts(drawn(CANVAS_WIDE, input)).at(-1)).toBe(
      "fish not in this Scout XL 360 view@8@104",
    );
  });

  it("holds a label inside the Forward and the flat screen, at the page's size", () => {
    expect(logTexts(drawn(CANVAS_FORWARD, inputFor({ fx: "25" }), PAGE.scrF)).at(-1)).toBe(
      "fish 25.0 m ahead, 5.0 m deep@170@38.06271174791131",
    );
    const side = inputFor({ fx: "8", fy: "16", fz: "7" });
    expect(logTexts(drawn(CANVAS_FLAT, side, PAGE.scrS)).at(-1)).toBe(
      "fish 19.0 m@280@135.79934012396214",
    );
    expect(logTexts(drawn(CANVAS_WIDE, side, PAGE.scrW)).at(-1)).toBe(
      "fish 19.0 m@267.77714499664@104.70017253213717",
    );
  });

  it("sets the height of the two flat screens, and only when it is not the height they need", () => {
    const input = inputFor();
    const flat = drawn(CANVAS_FLAT, input);
    const wide = drawn(CANVAS_WIDE, input);
    expect([flat[0], wide[0]]).toEqual([
      ["#height", 79],
      ["#height", 110],
    ]);
    const flatAgain = drawn(CANVAS_FLAT, input, [120, 79]);
    const wideAgain = drawn(CANVAS_WIDE, input, [120, 110]);
    expect([logSum(flatAgain), logSum(wideAgain)]).toEqual(["32:b25e331b", "32:0c2b8de6"]);
    expect([flatAgain, wideAgain]).toEqual([flat.slice(1), wide.slice(1)]);
    expect(drawn(CANVAS_FORWARD, input).some((entry) => entry[0] === "#height")).toBe(false);
    expect(drawn(CANVAS_DOWN, input).some((entry) => entry[0] === "#height")).toBe(false);
  });

  it("sets a font without a family when the style names none, as the earlier page does", () => {
    const input = inputFor({}, { theme: {} });
    const logs = SCREENS.map((id) => drawn(id, input));
    expect(logs.map(logSum)).toEqual(["22:e3d89818", "23:575771fa", "33:bff2f891", "33:a456dbf4"]);
    const fonts = new Set(logs.flat().flatMap((entry) => (entry[0] === "=font" ? [entry[1]] : [])));
    expect([...fonts]).toEqual(["11px "]);
  });
});

describe("the four beams (beamMember, drawBeam and drawBeams, lines 850 to 916)", () => {
  // The line under each beam is worked out from the geometry of the beam (decision of 2026-12-02), where the
  // earlier lines read it from the pixels of the picture, so the lines of the rows below are the geometry's.
  // The Forward and the Down line of each row is checked against the footprint that `beamMember` itself
  // gives (`expectLineOfFootprint`); the page's own pixels, the logs, are the earlier lines' and unchanged.
  const NONE_F = "Doesn't reach the bottom at this depth and range. Top-view width scaled to fit.";
  const NONE = "Doesn't reach the bottom at this depth and range. Top-view width to scale.";
  // A range equal to the depth meets the bottom at one point (decision of 2026-12-02); the earlier lines said it does not reach.
  const POINT_F =
    "Touches the bottom only at the point straight below the transducer. Top-view width scaled to fit.";
  const POINT =
    "Touches the bottom only at the point straight below the transducer. Top-view width to scale.";

  /** Colours whose mix with the background is not a whole number, and rounds up (line 870). */
  const ROUNDS_UP: Readonly<Record<string, string>> = {
    ...LIGHT,
    "--surface": "#000000",
    "--c2d": "#020000",
    "--accent": "#020000",
  };

  /** The line under the Forward beam, the Down beam, and the flat and the wide beam. */
  const forward = (from: string, to: string, wide: string): string =>
    `Hits the bottom from ${from} to ${to} m ahead, up to ${wide} m wide. Top-view width scaled to fit.`;
  const strip = (wide: string, long: string): string =>
    `Hits the bottom in a strip ${wide} m wide side to side and ${long} m long. Top-view width to scale.`;
  const band = (from: string, to: string, across: string): string =>
    `Hits the bottom in a band ${from} to ${to} m out from the transducer, across ${across}°. Top-view width to scale.`;
  /** The same where the slice passes straight down: the band ahead and the band behind, each from straight below. */
  const bands = (ahead: string, behind: string, across: string): string =>
    `Hits the bottom in a band 0.00 to ${ahead} m out ahead of the transducer and 0.00 to ${behind} m out behind it, across ${across}°. Top-view width to scale.`;

  /**
   * What is tested, the fields changed, the setup, the log of each beam's
   * canvas as `logSum` gives it, and the line under each beam. In a log of the
   * earlier lines the fourth entry reads the pixels back (`getImageData`); it
   * stands here as the entry of the port, which makes them (`createImageData`).
   */
  type Row = [
    what: string,
    fields: RawFields,
    setup: Setup,
    logs: readonly [bvF: string, bvD: string, bvS: string, bvW: string],
    lines: readonly [bvF: string, bvD: string, bvS: string, bvW: string],
  ];
  const AT_PAGE_SIZE: Setup = { width: BEAM_PAGE };
  const cases: Row[] = [
    [
      "the page as it starts, at the page's size",
      {},
      AT_PAGE_SIZE,
      ["79:83053a99", "79:e36f9773", "79:9a16663b", "79:f7220419"],
      [
        forward("4.1 m behind", "28.3", "9.4"),
        strip("48.3", "8.3"),
        band("18.0", "28.3", "135"),
        band("18.0", "28.3", "270"),
      ],
    ],
    [
      "the page as it starts, at the page's size, in dark",
      {},
      { width: BEAM_PAGE, theme: DARK },
      ["79:c8ad8537", "79:afd02485", "79:a1f8d446", "79:d72a4185"],
      [
        forward("4.1 m behind", "28.3", "9.4"),
        strip("48.3", "8.3"),
        band("18.0", "28.3", "135"),
        band("18.0", "28.3", "270"),
      ],
    ],
    [
      "the page as it starts",
      {},
      {},
      ["59:5fef901d", "59:08c5d479", "59:6a90a58c", "59:798fd25f"],
      [
        forward("4.1 m behind", "28.3", "9.4"),
        strip("48.3", "8.3"),
        band("18.0", "28.3", "135"),
        band("18.0", "28.3", "270"),
      ],
    ],
    [
      "the page as it starts, in sv-SE",
      {},
      SV,
      ["59:5fef901d", "59:08c5d479", "59:6a90a58c", "59:798fd25f"],
      [
        forward("4,1 m behind", "28,3", "9,4"),
        strip("48,3", "8,3"),
        band("18,0", "28,3", "135"),
        band("18,0", "28,3", "270"),
      ],
    ],
    [
      "a range of 5 m: no beam reaches the bottom",
      { atr: "5" },
      {},
      ["48:f074103e", "48:7fe13456", "48:fb04a01e", "48:0ecccd67"],
      [NONE_F, NONE, NONE, NONE],
    ],
    [
      "a range of 20 m: a mark every 5 m",
      { atr: "20" },
      {},
      ["59:f812be9b", "59:d76a58d5", "53:59caee8d", "53:d4f3ae46"],
      [forward("4.1 m behind", "17.3", "6.3"), strip("34.6", "6.3"), NONE, NONE],
    ],
    [
      "a range of 21 m: a mark every 10 m",
      { atr: "21" },
      {},
      ["59:4fe02d21", "59:e5f18193", "59:6aec7bb1", "59:d5fb7165"],
      [
        forward("4.1 m behind", "18.5", "6.6"),
        strip("36.9", "6.6"),
        band("18.0", "18.5", "135"),
        band("18.0", "18.5", "270"),
      ],
    ],
    [
      "a range of 50 m: a mark every 10 m",
      { atr: "50" },
      {},
      ["59:4a56df15", "59:eeceae89", "59:40194f34", "59:65365963"],
      [
        forward("4.1 m behind", "49.0", "15.6"),
        strip("48.3", "8.3"),
        band("18.0", "49.0", "135"),
        band("18.0", "49.0", "270"),
      ],
    ],
    [
      "a range of 51 m: a mark every 20 m",
      { atr: "51" },
      {},
      ["49:2f7e502d", "49:135ade46", "49:bb09d087", "49:8236b153"],
      [
        forward("4.1 m behind", "50.0", "16.0"),
        strip("48.3", "8.3"),
        band("18.0", "50.0", "135"),
        band("18.0", "50.0", "270"),
      ],
    ],
    [
      "a range of 100 m",
      { atr: "100" },
      {},
      ["59:3c96b11e", "59:5b0107fd", "59:aab41dc7", "59:af73c7d0"],
      [
        forward("4.1 m behind", "99.5", "31.3"),
        strip("48.3", "8.3"),
        band("18.0", "51.4", "135"),
        band("18.0", "51.4", "270"),
      ],
    ],
    [
      "a narrow fan aimed 10 degrees down: the Forward beam lands ahead only",
      { atfa: "10", atw: "60" },
      {},
      ["59:fb6273f6", "59:be12d9f7", "59:530a226a", "59:ceebcb9a"],
      [
        forward("11.9 m ahead", "28.3", "9.4"),
        strip("11.5", "3.7"),
        band("18.0", "28.3", "60"),
        band("18.0", "28.3", "120"),
      ],
    ],
    [
      "a forward mount angle of 90 degrees",
      { atfa: "90" },
      {},
      ["59:2a217da3", "59:08c5d479", "59:6a90a58c", "59:798fd25f"],
      [
        forward("24.1 m behind", "24.1", "8.3"),
        strip("48.3", "8.3"),
        band("18.0", "28.3", "135"),
        band("18.0", "28.3", "270"),
      ],
    ],
    [
      "a forward mount angle of 0 degrees",
      { atfa: "0" },
      {},
      ["59:185cc13c", "59:08c5d479", "59:6a90a58c", "59:798fd25f"],
      [
        forward("4.1 m ahead", "28.3", "9.4"),
        strip("48.3", "8.3"),
        band("18.0", "28.3", "135"),
        band("18.0", "28.3", "270"),
      ],
    ],
    [
      "a flat mount angle of 5 degrees",
      { atsb: "5" },
      {},
      ["59:5fef901d", "59:08c5d479", "53:3ec1ca59", "53:94da37d3"],
      [forward("4.1 m behind", "28.3", "9.4"), strip("48.3", "8.3"), NONE, NONE],
    ],
    [
      "a flat mount angle of 60 degrees",
      { atsb: "60" },
      {},
      ["59:5fef901d", "59:08c5d479", "59:0f61c3f0", "59:a0b7c303"],
      [
        forward("4.1 m behind", "28.3", "9.4"),
        strip("48.3", "8.3"),
        band("3.8", "8.1", "135"),
        band("3.8", "8.1", "270"),
      ],
    ],
    [
      "a flat mount angle of 0 degrees",
      { atsb: "0" },
      {},
      ["59:5fef901d", "59:08c5d479", "53:5446309f", "53:fce62794"],
      [forward("4.1 m behind", "28.3", "9.4"), strip("48.3", "8.3"), NONE, NONE],
    ],
    [
      "a flat mount angle of 9 degrees: the top of the slice is level",
      { atsb: "9" },
      {},
      ["59:5fef901d", "59:08c5d479", "53:bd479987", "53:d0076c24"],
      [forward("4.1 m behind", "28.3", "9.4"), strip("48.3", "8.3"), NONE, NONE],
    ],
    [
      "a fan of 180 degrees",
      { atw: "180" },
      {},
      ["59:094fee40", "59:63db342e", "59:01938b95", "59:0a255a41"],
      [
        forward("10.0 m behind", "28.3", "9.4"),
        strip("56.6", "9.4"),
        band("18.0", "28.3", "180"),
        band("18.0", "28.3", "360"),
      ],
    ],
    [
      "a fan of 60 degrees",
      { atw: "60" },
      {},
      ["59:5eb23a67", "59:be12d9f7", "59:530a226a", "59:ceebcb9a"],
      [
        forward("2.7 m ahead", "28.3", "9.4"),
        strip("11.5", "3.7"),
        band("18.0", "28.3", "60"),
        band("18.0", "28.3", "120"),
      ],
    ],
    [
      "a fan of 90 degrees",
      { atw: "90" },
      {},
      ["59:ae333d82", "59:8306513e", "59:bbcfed09", "59:01938b95"],
      [
        forward("0.00 m ahead", "28.3", "9.4"),
        strip("20.0", "4.5"),
        band("18.0", "28.3", "90"),
        band("18.0", "28.3", "180"),
      ],
    ],
    [
      "a fan of 40 degrees",
      { atw: "40" },
      {},
      ["59:7c1fc83e", "59:d35b34cd", "59:332cf226", "59:9c9b943b"],
      [
        forward("4.7 m ahead", "21.4", "7.5"),
        strip("7.3", "3.4"),
        band("18.0", "28.3", "40"),
        band("18.0", "28.3", "80"),
      ],
    ],
    [
      "a thickness of 45 degrees",
      { att: "45" },
      {},
      ["59:363d6b3d", "59:4637b8a1", "59:9c7e4c65", "59:dbd32369"],
      [
        forward("4.1 m behind", "28.3", "23.0"),
        strip("48.3", "21.6"),
        band("10.9", "28.3", "135"),
        band("10.9", "28.3", "270"),
      ],
    ],
    [
      "a thickness of 2 degrees",
      { att: "2" },
      {},
      ["59:17e33f3b", "53:bf4c4de3", "59:64bc4b03", "59:65ab2044"],
      [
        forward("4.1 m behind", "28.3", "1.0"),
        strip("48.3", "0.91"),
        band("26.1", "28.3", "135"),
        band("26.1", "28.3", "270"),
      ],
    ],
    [
      "a thickness of 89.9 degrees",
      { att: "89.9" },
      {},
      ["59:0dc323a9", "59:b5f79150", "59:3c566c81", "59:a014f887"],
      [
        forward("4.1 m behind", "28.3", "42.4"),
        strip("48.3", "42.4"),
        band("4.7", "28.3", "135"),
        band("4.7", "28.3", "270"),
      ],
    ],
    [
      "a transducer at the surface",
      { zt: "0" },
      {},
      ["59:500d212c", "59:c9cedcd1", "59:a8eec228", "59:f570d9a9"],
      [
        forward("4.1 m behind", "28.3", "9.4"),
        strip("48.3", "8.3"),
        band("18.0", "28.3", "135"),
        band("18.0", "28.3", "270"),
      ],
    ],
    [
      "a transducer 3 m down",
      { zt: "3" },
      {},
      ["59:49e1c5be", "59:f45bdf7b", "59:e1d012e1", "59:2fca6694"],
      [
        forward("4.1 m behind", "28.3", "9.4"),
        strip("48.3", "8.3"),
        band("18.0", "28.3", "135"),
        band("18.0", "28.3", "270"),
      ],
    ],
    [
      "a depth of 3 m",
      { dep: "3" },
      {},
      ["59:15f5746b", "59:015561c8", "59:15a70f43", "59:ff59a33a"],
      [
        forward("1.2 m behind", "29.8", "9.4"),
        strip("14.5", "2.5"),
        band("5.4", "15.4", "135"),
        band("5.4", "15.4", "270"),
      ],
    ],
    [
      "a depth of 29 m",
      { dep: "29" },
      {},
      ["59:a3b9a126", "59:12a02656", "53:7244f1e2", "53:3bd18d0f"],
      [forward("7.7 m behind", "7.7", "9.4"), strip("15.4", "9.4"), NONE, NONE],
    ],
    [
      "a depth of 30 m: the depth is the range",
      { dep: "30" },
      {},
      ["53:c0283843", "53:7c611a06", "53:693b8e2c", "53:89343632"],
      [POINT_F, POINT, NONE, NONE],
    ],
    [
      "a depth of 31.5 m: the last depth whose bottom line is drawn",
      { dep: "31.5" },
      {},
      ["53:d6696ee3", "53:5dc64a63", "53:04912a74", "53:d17e2fd2"],
      [NONE_F, NONE, NONE, NONE],
    ],
    [
      "a depth of 31.6 m: no bottom line",
      { dep: "31.6" },
      {},
      ["48:0d09bef1", "48:94cd20bf", "48:4e52054a", "48:db836088"],
      [NONE_F, NONE, NONE, NONE],
    ],
    [
      "a depth of 0.1 m under a transducer 0.3 m down, a range of 1 m",
      { dep: "0.1", zt: "0.3", atr: "1" },
      {},
      ["49:a61dd463", "49:e1e52f6d", "49:46f422b9", "49:8bda8b31"],
      [
        forward("0.04 m behind", "0.99", "0.31"),
        strip("0.48", "0.08"),
        band("0.18", "0.51", "135"),
        band("0.18", "0.51", "270"),
      ],
    ],
    [
      "a fan of 60 degrees, at the page's size",
      { atw: "60" },
      AT_PAGE_SIZE,
      ["79:a8e96325", "79:122de15d", "79:5893a2c0", "79:bd193d4f"],
      [
        forward("2.7 m ahead", "28.3", "9.4"),
        strip("11.5", "3.7"),
        band("18.0", "28.3", "60"),
        band("18.0", "28.3", "120"),
      ],
    ],
    [
      "a flat mount angle of 60 degrees and a range of 12 m, at the page's size",
      { atsb: "60", atr: "12" },
      AT_PAGE_SIZE,
      ["69:0c275c72", "69:0175136f", "69:2f0f9fbb", "69:87d26fd1"],
      [
        forward("4.1 m behind", "6.6", "3.8"),
        strip("13.3", "3.8"),
        band("3.8", "6.6", "135"),
        band("3.8", "6.6", "270"),
      ],
    ],
    [
      "a thickness of 0.5 degrees, at the page's size: the Down beam falls between the pixels",
      { att: "0.5" },
      AT_PAGE_SIZE,
      ["79:a91e1684", "73:605f22c9", "79:f01ce246", "79:9dc6c0c4"],
      [
        forward("4.1 m behind", "28.3", "0.26"),
        strip("48.3", "0.23"),
        band("27.1", "27.9", "135"),
        band("27.1", "27.9", "270"),
      ],
    ],
    [
      "one transducer: no wide beam",
      { "at-n": "1" },
      {},
      ["59:5fef901d", "59:08c5d479", "59:6a90a58c", NOTHING],
      [
        forward("4.1 m behind", "28.3", "9.4"),
        strip("48.3", "8.3"),
        band("18.0", "28.3", "135"),
        "(not written)",
      ],
    ],
    [
      "another brand without a wide mode",
      { "live-p": "lvs34" },
      {},
      ["59:5fef901d", "59:08c5d479", "59:6a90a58c", NOTHING],
      [
        forward("4.1 m behind", "28.3", "9.4"),
        strip("48.3", "8.3"),
        band("18.0", "28.3", "135"),
        "(not written)",
      ],
    ],
    ...[
      ["a range", { atr: "0" }],
      ["a transducer depth", { zt: "-1" }],
      ["a thickness", { att: "90" }],
      ["a mount angle", { atsb: "90" }],
    ].map(
      ([what, fields]): Row => [
        `${what} that is wrong: each canvas is cleared, nothing is drawn and the lines have no text, as for a depth`,
        fields as RawFields,
        {},
        ["1:6ef2d490", "1:6ef2d490", "1:6ef2d490", "1:6ef2d490"],
        ["", "", "", ""],
      ],
    ),
    [
      // each canvas is cleared and the line under it has no text
      "a depth that is wrong: each canvas is cleared and nothing is drawn, the lines have no text",
      { dep: "" },
      {},
      ["1:6ef2d490", "1:6ef2d490", "1:6ef2d490", "1:6ef2d490"],
      ["", "", "", ""],
    ],
    [
      "odd numbers all round",
      ODD,
      {},
      ["59:e57e0025", "59:e34f3436", "59:bb5faf42", "59:7e410d30"],
      [
        forward("0.33 m behind", "22.5", "5.5"),
        strip("21.2", "3.0"),
        band("12.4", "22.5", "111"),
        band("12.4", "22.5", "222"),
      ],
    ],
    [
      "odd numbers all round, at the page's size",
      ODD,
      AT_PAGE_SIZE,
      ["69:83f512ad", "69:f3f60ce3", "69:37bf4192", "69:c664628f"],
      [
        forward("0.33 m behind", "22.5", "5.5"),
        strip("21.2", "3.0"),
        band("12.4", "22.5", "111"),
        band("12.4", "22.5", "222"),
      ],
    ],
    [
      "a depth of 0.1 m under a transducer 0.3 m down, a range of 1 m, at the page's size",
      TINY,
      AT_PAGE_SIZE,
      ["49:9d99bb1b", "49:8a6377db", "49:f9f69e56", "49:8447bbd2"],
      [
        forward("0.04 m behind", "0.99", "0.31"),
        strip("0.48", "0.08"),
        band("0.18", "0.51", "135"),
        band("0.18", "0.51", "270"),
      ],
    ],
    // The rows after this comment were added after the module was written, for variants of it that the other rows could not tell.
    [
      "a range of 26 m and a tilt of 5.6615767652203°: a pixel on the edge of the Forward beam",
      { atr: "26", att: "5.6615767652203" },
      {},
      ["59:276a53ac", "59:9b913dd2", "59:369e0584", "59:0994db2a"],
      [
        forward("4.1 m behind", "24.0", "2.6"),
        strip("48.0", "2.6"),
        band("23.8", "24.0", "135"),
        band("23.8", "24.0", "270"),
      ],
    ],
    [
      "a range of 26 m and a tilt of 86.98537414995465°: a pixel on the edge of the Down beam",
      { atr: "26", att: "86.98537414995465" },
      {},
      ["59:8d6df0cc", "59:d4b407bd", "59:35241994", "59:12ca571f"],
      [
        forward("4.1 m behind", "24.0", "35.8"),
        strip("48.0", "35.8"),
        band("5.0", "24.0", "135"),
        band("5.0", "24.0", "270"),
      ],
    ],
    [
      "a range of 26 m, a depth of 10 m, a bottom slope of 60°",
      { atr: "26", zt: "0.5", atsb: "60", att: "30", dep: "10" },
      {},
      ["59:7f433f81", "59:25d4fdc3", "59:4c8adbfe", "59:35e3f6b1"],
      [
        forward("4.1 m behind", "24.0", "13.5"),
        strip("48.0", "13.5"),
        band("2.7", "10.0", "135"),
        band("2.7", "10.0", "270"),
      ],
    ],
    [
      "a range of 29 m, a depth of 10 m, a bottom slope of 30°, at the page's size",
      { atr: "29", zt: "0.5", atsb: "30", att: "30", dep: "10" },
      AT_PAGE_SIZE,
      ["69:f8dc686e", "69:8ad79ee6", "69:53e627bb", "69:4764a609"],
      [
        forward("4.1 m behind", "27.2", "15.0"),
        strip("48.3", "14.0"),
        band("10.0", "27.2", "135"),
        band("10.0", "27.2", "270"),
      ],
    ],
    [
      "a depth of 9.5 m, a transducer 0.5 m down: pixels on the surface and on the bottom",
      { atr: "26", zt: "0.5", dep: "9.5" },
      {},
      ["59:bc747930", "59:d7d86ac1", "59:14eb45c2", "59:6afd42ef"],
      [
        forward("3.9 m behind", "24.2", "8.1"),
        strip("45.9", "7.9"),
        band("17.1", "24.2", "135"),
        band("17.1", "24.2", "270"),
      ],
    ],
    [
      "the same with a fan of 180° and no bottom slope",
      { atr: "26", zt: "0.5", dep: "9.5", atw: "180", atsb: "0" },
      {},
      ["59:7859ad87", "59:0252b516", "53:4d5bb014", "53:d8a0a12d"],
      [forward("9.5 m behind", "24.2", "8.1"), strip("48.4", "8.1"), NONE, NONE],
    ],
    [
      "colours that round up: a black background, a beam and a footprint of #020000",
      {},
      { theme: ROUNDS_UP },
      ["59:8447f6f3", "59:6a031753", "59:14c23486", "59:f2645c6e"],
      [
        forward("4.1 m behind", "28.3", "9.4"),
        strip("48.3", "8.3"),
        band("18.0", "28.3", "135"),
        band("18.0", "28.3", "270"),
      ],
    ],
    [
      "a thickness of 45°, a range of 15 m, a transducer at the surface, a beam picture 61 px wide",
      { att: "45", atr: "15", zt: "0" },
      { width: 61 },
      ["59:c9df3193", "59:76daeeeb", "59:c81aa9a7", "59:ea926800"],
      [
        forward("4.1 m behind", "11.2", "11.5"),
        strip("22.4", "11.5"),
        band("10.9", "11.2", "135"),
        band("10.9", "11.2", "270"),
      ],
    ],
    [
      "a forward mount angle of 90°, a range of 120 m, a beam picture 61 px wide",
      { atw: "20", atsb: "60", atfa: "90", atr: "120" },
      { width: 61 },
      ["59:e799db33", "59:9c153155", "59:0428f354", "59:0428f354"],
      [
        forward("1.8 m behind", "1.8", "3.2"),
        strip("3.5", "3.2"),
        band("3.8", "8.1", "20"),
        band("3.8", "8.1", "40"),
      ],
    ],
    [
      "a range of 30 m over a depth of 29.99 m, a mount angle of 85° and a thickness of 30°, at the page's size",
      { atr: "30", dep: "29.99", zt: "0", atsb: "85", att: "30" },
      AT_PAGE_SIZE,
      ["79:3236f8a1", "79:d7723eb8", "79:51518d21", "79:cf10b373"],
      [
        forward("0.77 m behind", "0.77", "1.5"),
        strip("1.5", "1.5"),
        bands("0.77", "0.77", "135"),
        bands("0.77", "0.77", "270"),
      ],
    ],
    [
      "a fan of 5.5°: the width in the text of the wide beam lies on a half degree",
      { atw: "5.5" },
      {},
      ["59:1a4fe19d", "53:e84fcde6", "59:13b2d682", "59:9f372bc9"],
      [
        forward("9.1 m ahead", "11.0", "4.7"),
        strip("0.96", "3.2"),
        band("18.0", "28.3", "5"),
        band("18.0", "28.3", "11"),
      ],
    ],
    [
      "a fan of 106.5°: the width in the text of the flat beam lies on a half degree",
      { atw: "106.5" },
      {},
      ["59:c5a1c85e", "59:5818b37d", "59:a5dd5710", "59:4688d2b5"],
      [
        forward("1.4 m behind", "28.3", "9.4"),
        strip("26.8", "5.3"),
        band("18.0", "28.3", "107"),
        band("18.0", "28.3", "213"),
      ],
    ],
    [
      "a fan of 2.75°: the width in the text of the wide beam lies on a half degree",
      { atw: "2.75" },
      {},
      ["59:5a3c7404", "53:e84fcde6", "59:e11cc1cf", "59:13b2d682"],
      [
        forward("9.5 m ahead", "10.5", "4.6"),
        strip("0.48", "3.2"),
        band("18.0", "28.3", "3"),
        band("18.0", "28.3", "5"),
      ],
    ],
    [
      "a fan of 51.25°: the width in the text of the wide beam lies on a half degree",
      { atw: "51.25" },
      {},
      ["59:0deb6fee", "59:aa78cdb9", "59:0006c1f6", "59:58a75f1f"],
      [
        forward("3.5 m ahead", "28.3", "9.4"),
        strip("9.6", "3.5"),
        band("18.0", "28.3", "51"),
        band("18.0", "28.3", "103"),
      ],
    ],
  ];

  it.each(cases)("%s", (_what, fields, setup, logs, lines) => {
    const input = inputFor(fields, setup);
    const width = setup.width ?? BEAM_STAND_IN;
    expect(BEAM_MODES.map((mode) => logSum(beamDrawn(mode, input, width)))).toEqual(logs);
    expect(BEAM_MODES.map((mode) => beamText(mode, input, width))).toEqual(lines);
    // the Forward and the Down line are the beam's own footprint, found with `beamMember` itself
    // (a line with no text, which a depth that is wrong gives, is no footprint)
    if (lines[0] !== NOT && lines[0] !== "") expectLineOfFootprint("F", input, lines[0] ?? "");
    if (lines[1] !== NOT && lines[1] !== "") expectLineOfFootprint("D", input, lines[1] ?? "");
  });

  // A fan whose lower edge is exactly straight down holds the point under the transducer (`beamMember` at
  // (0, 0, H)), so the line under the Forward beam cannot say it does not reach the bottom where the range is
  // the depth.
  it.each([
    ["a fan from 0 to 90 degrees (flat mount 45, width 90)", { atfa: "45", atw: "90" }],
    ["a fan of 180 degrees from the vertical (mount 0, width 180)", { atfa: "0", atw: "180" }],
  ] satisfies [string, RawFields][])(
    "the Forward line, with the edge of %s straight down, where the range is the depth",
    (_what, fan) => {
      const input = inputFor({ ...fan, dep: "10", atr: "10" });
      const text = beamText("F", input, BEAM_STAND_IN);
      expect(text).toBe(POINT_F);
      expectLineOfFootprint("F", input, text);
    },
  );

  it.each([
    ["a fan from 0 to 90 degrees", { atfa: "45", atw: "90" }],
    ["a fan of 180 degrees from the vertical", { atfa: "0", atw: "180" }],
  ] satisfies [string, RawFields][])(
    "the Forward line, with the edge of %s straight down, where the range is a little over the depth",
    (_what, fan) => {
      const input = inputFor({ ...fan, dep: "10", atr: "10.5" });
      const text = beamText("F", input, BEAM_STAND_IN);
      expect(text).toMatch(
        /^Hits the bottom from 0\.00 m ahead to 3\.2 m ahead, up to 3\.3 m wide\./,
      );
      expectLineOfFootprint("F", input, text);
    },
  );

  it("writes one element for each beam, and none for the wide beam of one transducer", () => {
    const input = inputFor();
    expect(beamView("F", BEAM_PAGE, input)).toEqual({
      "bvF-t": {
        text: "Hits the bottom from 4.1 m behind to 28.3 m ahead, up to 9.4 m wide. Top-view width scaled to fit.",
      },
    });
    expect(Object.keys(beamView("W", BEAM_PAGE, input))).toEqual(["bvW-t"]);
    expect(beamView("W", BEAM_PAGE, inputFor({ "at-n": "1" }))).toEqual({});
    expect(beamView("S", BEAM_PAGE, inputFor({ atr: "0" }))).toEqual({ "bvS-t": { text: "" } });
  });

  it("draws the Forward beam of the page as it starts, entry for entry, up to its marks", () => {
    const log = beamDrawn("F", inputFor(), BEAM_PAGE);
    expect(log.slice(0, 36)).toEqual([
      ["#height", 141],
      ["=fillStyle", "#ffffff"],
      ["fillRect", 0, 0, 240, 141],
      ["createImageData", 240, 141, { $: "ImageData", w: 240, h: 141, fnv1a: "cd9c44c5" }],
      ["putImageData", { $: "ImageData", w: 240, h: 141, fnv1a: "78acede9" }, 0, 0],
      ["=lineWidth", 1.5],
      ["=strokeStyle", "#2f6f86"],
      ["beginPath"],
      ["moveTo", 0, 1.9333333333333333],
      ["lineTo", 240, 1.9333333333333333],
      ["stroke"],
      ["=strokeStyle", "#56645f"],
      ["beginPath"],
      ["moveTo", 0, 42.53333333333333],
      ["lineTo", 240, 42.53333333333333],
      ["stroke"],
      ["=strokeStyle", "#9a5a00"],
      ["=lineWidth", 4],
      ["beginPath"],
      ["moveTo", 104.5, 42.53333333333333],
      ["lineTo", 228.5, 42.53333333333333],
      ["stroke"],
      ["=fillStyle", "#14201e"],
      ["beginPath"],
      ["arc", 120, 3.8666666666666667, 3, 0, 7],
      ["fill"],
      ["beginPath"],
      ["arc", 120, 97.96574384705775, 3, 0, 7],
      ["fill"],
      ["=font", `10px ${FONT_BODY}`],
      ["=fillStyle", "#56645f"],
      ["=textAlign", "left"],
      ["fillText", "side view", 4, 10],
      ["fillText", "top view", 4, 67],
      ["=textAlign", "center"],
      ["=font", `10px ${FONT_DATA}`],
    ]);
    expect(logTexts(log)).toEqual([
      "side view@4@10",
      "top view@4@67",
      "-30@4@140",
      "-20@42.666666666666664@140",
      "-10@81.33333333333333@140",
      "0@120@140",
      "10@158.66666666666666@140",
      "20@197.33333333333334@140",
      "30@236@140",
      "ahead →@238@67",
    ]);
  });

  it("tells a canvas that is all background as the earlier lines read it back (line 868)", () => {
    // What the earlier `getImageData` gave for the Forward beam's canvas, just filled, in light and in dark.
    expect(filledDigest(240, 141, "#ffffff")).toBe("5fa34205");
    expect(filledDigest(240, 141, "#162120")).toBe("28ab94c5");
    // And the empty picture the port asks for in its place.
    expect(filledDigest(240, 141, null)).toBe("cd9c44c5");
  });

  it("sets the height of a beam's canvas only when it is not the height it needs", () => {
    const input = inputFor();
    const heights = [68, 109, 109, 109];
    const again = BEAM_MODES.map((mode, i) => beamDrawn(mode, input, BEAM_STAND_IN, heights[i]));
    expect(again.map(logSum)).toEqual(["58:2b41ffa5", "58:b8a68d65", "58:00a11568", "58:31c1c683"]);
    expect(again.map((log) => log[0])).toEqual([
      ["=fillStyle", "#ffffff"],
      ["=fillStyle", "#ffffff"],
      ["=fillStyle", "#ffffff"],
      ["=fillStyle", "#ffffff"],
    ]);
    const first = BEAM_MODES.map((mode) => beamDrawn(mode, input));
    expect(first.map((log) => log[0])).toEqual(heights.map((height) => ["#height", height]));
    expect(again).toEqual(first.map((log) => log.slice(1)));
  });

  it("sets fonts without a family when the style names none, as the earlier page does", () => {
    const { "--font-data": _data, "--font-body": _body, ...colours } = LIGHT;
    const input = inputFor({}, { theme: colours });
    const logs = BEAM_MODES.map((mode) => beamDrawn(mode, input));
    expect(logs.map(logSum)).toEqual(["59:638c8267", "59:536df277", "59:36c2d3ba", "59:7ef11839"]);
    const fonts = new Set(logs.flat().flatMap((entry) => (entry[0] === "=font" ? [entry[1]] : [])));
    expect([...fonts]).toEqual(["10px "]);
  });

  describe("whether a point is inside a beam (beamMember, lines 850 to 857)", () => {
    const r = (a: number): number => (a * Math.PI) / 180;

    /** The beam of the page as it starts, and three that differ in one angle, in degrees. */
    const beams = {
      start: { H: 10, R: 30, zt: 0.5, fa: r(45), hw: r(67.5), ht: r(9), sb: r(20) },
      level: { H: 10, R: 30, zt: 0.5, fa: r(45), hw: r(67.5), ht: r(9), sb: r(5) },
      half: { H: 10, R: 30, zt: 0.5, fa: r(45), hw: r(45), ht: r(9), sb: r(20) },
      full: { H: 10, R: 30, zt: 0.5, fa: r(45), hw: r(90), ht: r(9), sb: r(20) },
    } as const;

    /** The beam, the mode, the point ahead, to the side and down from the transducer, and whether it is inside. */
    type Row = [
      beam: keyof typeof beams,
      mode: BeamMode,
      x: number,
      y: number,
      z: number,
      inside: boolean,
    ];
    const cases: Row[] = [
      // The range, the surface and the bottom, which every mode has.
      ["level", "S", 30, 0, 0, true],
      ["level", "S", 30.001, 0, 0, false],
      ["level", "S", 0, 30, 0, false],
      ["start", "D", 0, 0, 10, true],
      ["start", "D", 0, 0, 10.001, false],
      ["start", "D", 0, 0, -0.5, false],
      ["start", "F", 0, 0, -0.5, false],
      ["start", "F", 0, 0, -0.501, false],
      ["start", "F", 29, 0, 9, false],
      // Forward: on the transducer, off to the side of the slice, and the fan from 45 - 67.5 to 45 + 67.5 degrees below ahead.
      ["start", "F", 0, 0, 0, true],
      ["start", "F", 0, 1, 0, true],
      ["start", "F", 0.0000005, 0, 0, true],
      ["start", "F", 10, 1.5, 0, true],
      ["start", "F", 10, 1.6, 0, false],
      ["start", "F", 10, -1.5, 0, true],
      ["start", "F", 10, -1.6, 0, false],
      ["start", "F", 10, 0, 5, true],
      ["start", "F", 10, 0, -0.4, true],
      ["start", "F", 0, 0, 5, true],
      ["start", "F", -2, 0, 5, true],
      ["start", "F", -2.1, 0, 5, false],
      ["start", "F", -5, 0, 5, false],
      ["half", "F", 5, 0, 0, true],
      ["half", "F", 5, 0, -0.1, false],
      ["half", "F", 0, 0, 5, true],
      ["half", "F", -0.001, 0, 5, false],
      // Down: on the transducer, ahead of the slice, and the fan to each side, below the transducer only.
      ["start", "D", 0, 0, 0, true],
      ["start", "D", 1, 0, 0, true],
      ["start", "D", 0, 0.0000005, 0, true],
      ["start", "D", 0.79, 0, 5, true],
      ["start", "D", 0.8, 0, 5, false],
      ["start", "D", -0.79, 0, 5, true],
      ["start", "D", -0.8, 0, 5, false],
      ["start", "D", 0, 12, 5, true],
      ["start", "D", 0, 12.1, 5, false],
      ["start", "D", 0, -12, 5, true],
      ["start", "D", 0, -12.1, 5, false],
      ["start", "D", 0, 5, 0, false],
      ["start", "D", 0, 5, -0.2, false],
      ["half", "D", 0, 5, 5, true],
      ["half", "D", 0, 5.001, 5, false],
      ["full", "D", 0, 5, 0, false],
      ["full", "D", 0, 5, 0.001, true],
      // Flat and wide: on the transducer, the fan to each side, twice as wide in the wide mode, and the slice from 11 to 29 degrees down.
      ["start", "S", 0, 0, 5, false],
      ["start", "W", 0, 0, 5, false],
      ["start", "S", 0.0000005, 0, 0, false],
      ["start", "S", 10, 0, 3.6, true],
      ["start", "S", 10, 0, 1.9, false],
      ["start", "S", 10, 0, 2, true],
      ["start", "S", 10, 0, 5.5, true],
      ["start", "S", 10, 0, 5.6, false],
      ["start", "S", 4, 9.6, 3.6, true],
      ["start", "S", 4, 9.7, 3.6, false],
      ["start", "S", 4, -9.6, 3.6, true],
      ["start", "S", 4, -9.7, 3.6, false],
      ["start", "W", 4, 9.7, 3.6, true],
      ["start", "W", -5, 4.9, 2.5, false],
      ["start", "W", -5, 5.1, 2.5, true],
      ["start", "W", -5, -4.9, 2.5, false],
      ["start", "S", -5, 0.1, 2.5, false],
      ["full", "S", -0.001, 5, 1.8, false],
      ["full", "S", 0.001, 5, 1.8, true],
      ["full", "W", -5, 0, 1.8, true],
      ["full", "W", -5, -0.001, 1.8, true],
      ["half", "W", -0.001, 5, 1.8, false],
      ["half", "W", 0.001, 5, 1.8, true],
      ["level", "S", 10, 0, 0, true],
      ["level", "S", 10, 0, -0.4, true],
      ["level", "S", 10, 0, 2.4, true],
      ["level", "S", 10, 0, 2.5, false],
      // A point within a thousandth of a millimetre of the transducer's axis, just outside it, and on the line between.
      ["start", "F", 0.00000095, 1, 0, true],
      ["start", "F", 0.000001, 1, 0, false],
      ["start", "F", 0.00000105, 1, 0, false],
      ["start", "D", 1, 0.00000095, 0, true],
      ["start", "D", 1, 0.000001, 0, false],
      ["start", "D", 1, 0.00000105, 0, false],
      ["level", "S", 0.00000095, 0, 0, false],
      ["level", "S", 0.000001, 0, 0, true],
      ["level", "S", 0.00000105, 0, 0, true],
    ];

    it.each(cases)("%s, %s: (%d, %d, %d) is inside: %s", (beam, mode, x, y, z, inside) => {
      expect(beamMember(mode, x, y, z, beams[beam])).toBe(inside);
    });
  });
});

describe("the pictures at the page's own sizes, other ranges and fans (lines 776 to 916)", () => {
  /**
   * The fields changed, the log of each of the four screens at the page's size (`PAGE`),
   * and of each of the four beams at the page's width (`BEAM_PAGE`), as `logSum` gives them.
   * The fixtures record the page at a range of 30 m (and 0.5 m) only, and the rows at the
   * stand-in sizes cannot tell two orders of the same arithmetic apart, because the scales
   * of the pictures agree there: these rows were added after the module was written, with
   * the digests of the earlier lines' run, for the orders of arithmetic that only a page
   * size and a range other than the recorded ones tell apart.
   */
  type Row = [
    fields: RawFields,
    screens: readonly [scrF: string, scrD: string, scrS: string, scrW: string],
    beams: readonly [bvF: string, bvD: string, bvS: string, bvW: string],
  ];
  const cases: Row[] = [
    [
      { atr: "5", dep: "2" },
      ["29:1d23cff3", "30:601b5b3c", "34:afc44724", "34:5180364e"],
      ["59:a08c4f6b", "59:2edbbd14", "59:aad2056e", "59:9b9b87c2"],
    ],
    [
      { atr: "7", dep: "4" },
      ["29:8be36af7", "30:da04cdee", "27:9d067008", "27:8c7d458f"],
      ["59:6341712c", "59:e5843559", "53:913c3773", "53:9a1c2e7a"],
    ],
    [
      { atr: "10", dep: "7", fx: "8", sr: "8" },
      ["39:c1f76738", "30:641a97ce", "37:4b0e4519", "30:5e7c05b1"],
      ["69:1fb2e1ad", "69:edbcd6f1", "63:e8961a2d", "63:c92a53d6"],
    ],
    [
      { atr: "15", fx: "8", sr: "8" },
      ["49:30ab7cff", "30:d28f5799", "40:9034291c", "40:4f20c980"],
      ["79:8b79e6d6", "79:c38a28fa", "73:7e4afee2", "73:ed0e7dba"],
    ],
    [
      { atr: "20" },
      ["59:e4eeef37", "30:8969cb7f", "57:76a79449", "50:72ba9f85"],
      ["89:52a00d67", "89:06ac2c4b", "83:770d5977", "83:e1899633"],
    ],
    [
      { atr: "25" },
      ["39:05dd059b", "30:0e8cfba3", "37:1617860b", "37:d2c5df02"],
      ["69:9c6b9fb5", "69:f8657882", "69:20e566b1", "69:8146cbb2"],
    ],
    [
      { atr: "40" },
      ["31:96023d08", "30:0fa13ebe", "50:42e54e6a", "50:cbc1088a"],
      ["89:5bdc9025", "89:3289f6ab", "89:ff2a9d7d", "89:8ccdd7bf"],
    ],
    [
      { atr: "60" },
      ["28:d7bc4780", "23:8817fe66", "40:37f5a2aa", "40:69e5f1ad"],
      ["79:f6431ea8", "79:541d69d4", "79:33c06d40", "79:9146b36e"],
    ],
    [
      { atr: "150" },
      ["22:a27af9be", "23:593d8349", "73:1892b379", "80:153271b4"],
      ["59:6f67019c", "59:0b2df874", "59:6f055920", "59:be1f3a47"],
    ],
    [
      { atr: "5", atw: "90", dep: "2" },
      ["29:1d23cff3", "30:a7977a50", "34:4a7ff986", "34:c0c27497"],
      ["59:69920304", "59:08727258", "59:487f6876", "59:9d302b59"],
    ],
    [
      { atr: "7", atw: "90", dep: "4" },
      ["29:8be36af7", "30:6fa21b6c", "27:f9a70d93", "27:35ea1b0c"],
      ["59:3f6087c1", "59:62620867", "53:81d637e6", "53:7882407e"],
    ],
    [
      { atr: "10", atw: "90", dep: "7", fx: "8", sr: "8" },
      ["39:c1f76738", "30:39d68aee", "37:60a67728", "30:72914b56"],
      ["69:d263df62", "69:c8465d74", "63:ddb31e5c", "63:47a461bf"],
    ],
    [
      { atr: "15", atw: "90", fx: "8", sr: "8" },
      ["49:30ab7cff", "30:cd12c126", "40:5ebb1de7", "40:141e0039"],
      ["79:b1731f46", "79:8c50c209", "73:cfcc962d", "73:7ed285cc"],
    ],
    [
      { atr: "20", atw: "90" },
      ["59:e4eeef37", "30:baf998f9", "57:20793bf3", "57:e0e1895e"],
      ["89:fdefdedb", "89:69761bd9", "83:4b3755c3", "83:297d498b"],
    ],
    [
      { atr: "25", atw: "90" },
      ["39:05dd059b", "30:412976e6", "44:423af6b5", "37:1f09e5be"],
      ["69:cb18f21f", "69:2c398bb0", "69:c5e492cf", "69:ef8bd8d1"],
    ],
    [
      { atr: "40", atw: "90" },
      ["31:96023d08", "30:c66e3d86", "57:7b6583d7", "50:aa67cd74"],
      ["89:d66f9295", "89:dba0d37b", "89:b90805e2", "89:3fa17ca6"],
    ],
    [
      { atr: "60", atw: "90" },
      ["28:d7bc4780", "30:8d649d03", "40:6087b69f", "40:2c143206"],
      ["79:36701f82", "79:d2edce7b", "79:95155c92", "79:35873ef0"],
    ],
    [
      { atr: "150", atw: "90" },
      ["22:a27af9be", "23:9bdba3d6", "80:59a5690c", "80:7d8d4ba5"],
      ["59:eb34646d", "59:f834ed58", "59:e583027f", "59:90b22bc8"],
    ],
    [
      { atr: "5", atw: "170", dep: "2" },
      ["29:1d23cff3", "30:65170fb4", "34:3cb63a7e", "34:ccfabba8"],
      ["59:bfb63796", "59:3cd785fb", "59:b3b3bac2", "59:708da804"],
    ],
    [
      { atr: "7", atw: "170", dep: "4" },
      ["29:8be36af7", "30:aae369cf", "27:67da1228", "27:0b69539b"],
      ["59:b94c9589", "59:e6dea3ac", "53:d05e2608", "53:5d9656cf"],
    ],
    [
      { atr: "10", atw: "170", dep: "7", fx: "8", sr: "8" },
      ["39:c1f76738", "30:c2364030", "30:6a708826", "30:bebfe3ca"],
      ["69:89dff331", "69:cf38e2f2", "63:50beddfd", "63:79a9536a"],
    ],
    [
      { atr: "15", atw: "170", fx: "8", sr: "8" },
      ["49:30ab7cff", "30:9fddcf18", "40:05fe77ff", "40:7a3bcf1d"],
      ["79:c665a8ca", "79:4889c8ef", "73:a18dc59a", "73:4e9e52d5"],
    ],
    [
      { atr: "20", atw: "170" },
      ["59:e4eeef37", "30:a6188e2b", "57:d8a6c862", "50:c684a909"],
      ["89:9da10dca", "89:dff5c86e", "83:a4f26a06", "83:f1dccdaa"],
    ],
    [
      { atr: "25", atw: "170" },
      ["39:05dd059b", "30:e51622e6", "37:0d364347", "30:9c27f175"],
      ["69:22d59906", "69:fd61c105", "69:81f95181", "69:d5bd23d1"],
    ],
    [
      { atr: "40", atw: "170" },
      ["31:96023d08", "30:d889005f", "50:0ba9a6e7", "50:b997ec01"],
      ["89:a4dc943d", "89:c01dcfce", "89:30118b64", "89:809273bf"],
    ],
    [
      { atr: "60", atw: "170" },
      ["28:d7bc4780", "23:88d4c99b", "40:14211c07", "40:0587494a"],
      ["79:41c91b9b", "79:e2c75ca8", "79:ea78ea9b", "79:7b10f10d"],
    ],
    [
      { atr: "150", atw: "170" },
      ["22:a27af9be", "23:bdfeed1f", "80:f9b719ff", "80:184227f0"],
      ["59:824dfe39", "59:30d03738", "59:fb045457", "59:0ce450b9"],
    ],
  ];

  it.each(cases)("%j", (fields, screens, beams) => {
    const input = inputFor(fields);
    expect(SCREENS.map((id) => logSum(drawnAsEarlier(id, input, PAGE[id])))).toEqual(screens);
    expect(BEAM_MODES.map((mode) => logSum(beamDrawn(mode, input, BEAM_PAGE)))).toEqual(beams);
  });

  /**
   * Ten sets of values of one or two decimals, with the fish in the slice, at the stand-in
   * or the page's size and at beam widths of 60, 61, 239, 240 and 333 px. Added after the
   * module was written and after a run of mutants of the order of its arithmetic (`a / b`
   * as `a * (1 / b)`, `a * b` as `a / (1 / b)`, regroupings of sums and products, `hypot`
   * as a root of squares): each set makes one of the 17 mutants that the other rows did
   * not tell apart draw or write another page. The digests are those of the earlier lines.
   */
  // The flat and the wide screen of the first row (a mount of 70.8° and a slice of 57.5°) and of the row with a
  // mount of 74.5° are the page's now: their slice passes straight down, so the bottom starts at the depth, not
  // at the depth over the sine of its lower edge (decision of 2026-12-02); the earlier digests were
  // 27:9b711f95 and 20:c5787f44, and 104:e546d0b8 and 34:f550f426.
  type Mixed = [
    fields: RawFields,
    size: "stand-in" | "page",
    width: number,
    screens: readonly [scrF: string, scrD: string, scrS: string, scrW: string],
    beams: readonly [bvF: string, bvD: string, bvS: string, bvW: string],
  ];
  const mixed: Mixed[] = [
    [
      {
        atw: "91.1",
        att: "57.5",
        atsb: "70.8",
        atfa: "77",
        atr: "179",
        dep: "25",
        zt: "0.5",
        fx: "1.6",
        fy: "3.9",
        fz: "22.7",
        sr: "35.3",
      },
      "stand-in",
      60,
      ["15:6a0d384e", "23:7980249b", "27:be80067f", "20:5dbf5382"],
      ["49:2edc907c", "49:ca3be111", "49:1c5e7238", "49:4792f28f"],
    ],
    [
      {
        atw: "111.9",
        att: "38.8",
        atsb: "42.7",
        atfa: "27",
        atr: "79",
        dep: "8.8",
        zt: "1.1",
        fx: "28.8",
        fy: "3.1",
        fz: "3.8",
        sr: "38.5",
      },
      "page",
      239,
      ["28:979492d1", "23:85796538", "54:b88eb3da", "54:b5869b06"],
      ["79:4a769ed9", "79:93f099b5", "79:fa388513", "79:3c78e2eb"],
    ],
    [
      {
        atw: "94.2",
        att: "33.5",
        atsb: "73",
        atfa: "88",
        atr: "148",
        dep: "29",
        zt: "0.5",
        fx: "6.1",
        fy: "0.3",
        fz: "15.3",
        sr: "88.2",
      },
      "page",
      333,
      ["22:be37b9fd", "30:a5304f24", "80:5d9f133f", "80:d6c9115c"],
      ["59:65947a48", "59:1f177c30", "59:7c65c69c", "59:cb3b4f8e"],
    ],
    [
      {
        atw: "126.8",
        att: "49.8",
        atsb: "50",
        atfa: "30",
        atr: "48",
        dep: "9",
        zt: "2.7",
        fx: "24.7",
        fy: "8.7",
        fz: "4.4",
        sr: "69.8",
      },
      "page",
      240,
      ["45:feb94935", "30:7449ee85", "64:d84a38bf", "64:ee951bb4"],
      ["89:ffc7ed8e", "89:0bed1f1a", "89:3923e28f", "89:668fd9a3"],
    ],
    [
      {
        atw: "141.5",
        att: "22.1",
        atsb: "70",
        atfa: "8",
        atr: "60",
        dep: "14",
        zt: "2.5",
        fx: "3",
        fy: "4.9",
        fz: "4.5",
        sr: "89.2",
      },
      "stand-in",
      61,
      ["19:f39b4e0c", "23:e0270ea6", "40:84713498", "40:24848fc8"],
      ["49:fc21547d", "49:b74987fd", "49:eae695d7", "49:f779d4e8"],
    ],
    [
      {
        atw: "174",
        att: "27.6",
        atsb: "53",
        atfa: "41",
        atr: "30",
        dep: "12",
        zt: "0.5",
        fx: "24.9",
        fy: "12.5",
        fz: "5.1",
        sr: "50.9",
      },
      "page",
      239,
      ["49:96f73074", "30:43352039", "54:6245ce45", "54:ba19df3b"],
      ["79:ad386998", "79:0fbd6785", "79:5b8c3499", "79:2352369a"],
    ],
    [
      {
        atw: "106.5",
        att: "14.1",
        atsb: "42",
        atfa: "6",
        atr: "30",
        dep: "20",
        zt: "0.8",
        fx: "33.6",
        fy: "10.8",
        fz: "15.9",
        sr: "29.7",
      },
      "page",
      239,
      ["49:97416676", "30:76e41f46", "54:c9535c50", "54:a7ac4ca0"],
      ["79:3138f1b0", "79:306b1308", "79:4493e556", "79:acfa0a1a"],
    ],
    [
      {
        atw: "148.4",
        att: "35.7",
        atsb: "66.2",
        atfa: "58",
        atr: "44",
        dep: "13",
        zt: "0.2",
        fx: "14.5",
        fy: "14.7",
        fz: "3",
        sr: "45.8",
      },
      "page",
      333,
      ["59:96eadfd9", "30:7a106ba7", "64:214cdaa1", "64:747f4249"],
      ["89:29f3d9f3", "89:b816b862", "89:a85942eb", "89:5285e249"],
    ],
    [
      {
        atw: "175.5",
        att: "45.7",
        atsb: "74.5",
        atfa: "59",
        atr: "161",
        dep: "4.3",
        zt: "1.7",
        fx: "10.2",
        fy: "6.6",
        fz: "4",
        sr: "47.4",
      },
      "page",
      240,
      ["29:68a37bfa", "23:ff8b50cb", "104:e31af68f", "34:d463d2e5"],
      ["59:beabd52f", "59:380561fa", "59:c8e5b520", "59:de998663"],
    ],
    [
      {
        atw: "139",
        att: "14.5",
        atsb: "17.3",
        atfa: "30",
        atr: "30",
        dep: "26",
        zt: "0.5",
        fx: "23.7",
        fy: "10.2",
        fz: "11.6",
        sr: "5.4",
      },
      "page",
      333,
      ["49:216a1152", "30:c603e5fa", "47:e149baa8", "47:160083e5"],
      ["79:4e3892ff", "79:5b319c7a", "73:1a6a67d6", "73:dea78447"],
    ],
  ];

  it.each(mixed)("%j at %s size, beams %d px", (fields, size, width, screens, beams) => {
    const input = inputFor(fields);
    const sizes = size === "page" ? PAGE : STAND_IN;
    expect(SCREENS.map((id) => logSum(drawnAsEarlier(id, input, sizes[id])))).toEqual(screens);
    expect(BEAM_MODES.map((mode) => logSum(beamDrawn(mode, input, width)))).toEqual(beams);
  });
});

describe("the section as a whole (renderAT, lines 917 to 971)", () => {
  it("writes the message and a blank, and draws nothing, while a setting is wrong, and everything once it is right again", () => {
    const wrong = inputFor({ zt: "-1" });
    expect(Object.keys(activeTargetView(wrong)).sort()).toEqual(
      Object.keys(activeTargetView(inputFor({ dep: "0" }))).sort(),
    );
    expect(SCREENS.map((id) => logSum(drawn(id, wrong)))).toEqual([
      "1:c63ff518",
      "1:495683f5",
      "1:c63ff518",
      "1:65df7b04",
    ]);
    expect(BEAM_MODES.map((mode) => logSum(beamDrawn(mode, wrong)))).toEqual([
      "1:6ef2d490",
      "1:6ef2d490",
      "1:6ef2d490",
      "1:6ef2d490",
    ]);
    expect(BEAM_MODES.map((mode) => beamText(mode, wrong))).toEqual(["", "", "", ""]);
    const right = inputFor();
    expect(digestOf(activeTargetView(right))).toBe("a03f4288");
    expect(SCREENS.map((id) => logSum(drawn(id, right)))).toEqual([
      "22:961d2fe8",
      "23:20d3bd4e",
      "33:17edf85d",
      "33:3d500070",
    ]);
    expect(BEAM_MODES.map((mode) => logSum(beamDrawn(mode, right)))).toEqual([
      "59:5fef901d",
      "59:08c5d479",
      "59:6a90a58c",
      "59:798fd25f",
    ]);
  });

  it("still writes the slice, the edge's error and where the bottom starts while the fish is wrong", () => {
    const view = viewOf({ fx: "-1" });
    expect(Object.keys(view)).toHaveLength(18);
    expect(toldOf(view, ["edge-err", "sc-b1", "sc-b2"])).toEqual([
      "t:drawn 1.2% too far out",
      "t:20.6 m on screen",
      "t:52.4 m on screen",
    ]);
    expect(tableOf(view["slice-table"]?.html ?? "")).toHaveLength(2);
  });

  it("draws the screens without the fish while the fish is wrong, and the beams as ever", () => {
    const input = inputFor({ fz: "0.5" });
    expect(SCREENS.map((id) => logTexts(drawn(id, input)).at(-1))).toEqual([
      "fish outside the slice@114@82",
      "fish outside the slice@8@20",
      "fish not in this Scout view@8@73",
      "fish not in this Scout Wide view@8@104",
    ]);
    expect(BEAM_MODES.map((mode) => logSum(beamDrawn(mode, input)))).toEqual([
      "59:5fef901d",
      "59:08c5d479",
      "59:6a90a58c",
      "59:798fd25f",
    ]);
  });

  it("does not check the live sonar's settings when it is not ticked, as Settings does not", () => {
    const input = inputFor({ ...UNTICKED, atsb: "-20" });
    expect(toldOf(activeTargetView(input), ["at-serr", "sc-b1"])).toEqual([NO_ERR, "t:never"]);
  });

  it("does not change what it is given", () => {
    const input = inputFor();
    const before = JSON.stringify([
      input.settings,
      input.eq,
      input.names,
      input.local,
      input.theme,
    ]);
    activeTargetView(input);
    for (const id of SCREENS) drawn(id, input);
    for (const mode of BEAM_MODES) {
      beamDrawn(mode, input);
      beamView(mode, BEAM_STAND_IN, input);
    }
    expect(JSON.stringify([input.settings, input.eq, input.names, input.local, input.theme])).toBe(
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

/** The section of the page ActiveTarget is recorded in. */
const SECTION_FILE = "at";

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
  scheme: string;
  locale: string;
  fields: Record<string, string | boolean>;
  ui: { open: Record<string, boolean> };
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

/**
 * What a recording started from, read from a file of its own: one a section
 * equals holds another scenario. The style differs between light and dark, and
 * the beams are drawn in its colours, so the scheme's own file is read.
 */
function scenarioOf(name: string, scheme: string): RecordedScenario {
  const own = ["page", "set"]
    .map((section) => `${name}/${scheme}/${section}.json`)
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
 * `<tr>` rows straight into the table `slice-table` (line 761), and `innerHTML`
 * reads them back inside a `<tbody>`.
 */
const TABLE = "slice-table";

/**
 * A patch of a view as the recorder holds it (fixtures/README.md): a content
 * that was written is held as text and as html, whichever way it was written.
 * No view of this module writes an attribute.
 */
function asRecorded(key: string, patch: ElementPatch): RecordedPatch {
  const out: RecordedPatch = {};
  if (patch.text !== undefined) {
    out.text = patch.text;
    out.html = escaped(patch.text);
  }
  if (patch.html !== undefined) {
    out.html = key === TABLE ? `<tbody>${asRead(patch.html)}</tbody>` : asRead(patch.html);
    out.text = out.html.replace(/<[^>]*>/g, "");
  }
  if (patch.hidden !== undefined) out.hidden = patch.hidden;
  return out;
}

/**
 * The element of `KEYS` that is also marked with a sonar in the page's markup
 * (`data-eq`), with its mark. The earlier page hides it with its sonar
 * (`applyEq`, line 269, which is `hiddenFor` of `settings.ts` and the shell's
 * to apply), so its recorded patch holds a `hidden` that no view of this module
 * writes.
 */
const MARKED: Readonly<Record<string, string>> = { "bvW-t": "atw" };

/**
 * The two recordings of the earlier page that the page no longer follows
 * (decision of 2026-12-02), with the messages the page writes now. The earlier
 * page accepted a fish 1.5 m to the other side as 1.5 m, and drew a fish 15 m
 * ahead at a range of 0.5 m, 30 times the range. The page now refuses both: the
 * fish's message (`pos-err`) and the screens' (`sc-err`) are written, the six
 * results of the fish and of the screen are dashes, and the Forward, Scout and
 * wide screens are drawn without the fish.
 */
const NOW_REFUSED: Readonly<Record<string, { fish: string; screen: string }>> = {
  "atr-small": {
    fish: "The fish has to be within the range (0.50 m) of the transducer.",
    screen: "Enter a screen distance of 0.50 m or less (the range).",
  },
  "at-fish-side-negative": {
    fish: "Enter a side distance of 0 m or more.",
    screen: "Fix the fish above first.",
  },
};

/**
 * The recordings of the earlier page in which the flat mount plus half the live
 * thickness is over 90 degrees (decision of 2026-12-02: the text and the picture
 * show the real footprint, with no negative number and no angle over 90
 * degrees). The earlier page wrote a negative inner distance under the flat and
 * the wide beam and "the slice covers" an angle of 98.9 degrees; the wide and
 * the flat beam's pictures leave out the sector behind the transducer. Now the
 * texts say what is shown, and the two pictures draw the sector behind. The
 * flat and the wide screen of that recording say where the bottom starts from
 * the depth, 10.0 m (decision of 2026-12-02: the earlier page divided the
 * depth by the sine of the slice's lower edge, 10.1 m). Per scenario: the text
 * written now to each element that changes; and, per scheme, the digest of
 * what each changed picture draws (`logSum`).
 */
const NOW_PAST_DOWN: Readonly<
  Record<
    string,
    {
      texts: Readonly<Record<string, string>>;
      pictures: Readonly<Record<string, Readonly<Record<string, string | readonly string[]>>>>;
      /** The label of where the bottom starts on the flat and the wide screen: as recorded, and as written now. */
      bottomStarts: readonly [string, string];
    }
  >
> = {
  "atsb-edge": {
    texts: {
      "bvS-t":
        "Hits the bottom in a band 0.00 to 1.6 m out ahead of the transducer and 0.00 to 1.6 m out behind it, across 135°. Top-view width to scale.",
      "bvW-t":
        "Hits the bottom in a band 0.00 to 1.6 m out ahead of the transducer and 0.00 to 1.6 m out behind it, across 270°. Top-view width to scale.",
      "sc-f":
        "no, it is 16.6° below horizontal; the slice covers 80.9° to 90.0° ahead and 81.1° to 90.0° behind",
      "sc-b1": "10.0 m on screen",
    },
    pictures: {
      light: {
        bvS: "79:d5dbc3be",
        bvW: "79:d3c01f17",
        scrS: ["54:c75a93be", "53:a6d58a2d"],
        scrW: ["54:91fc2362", "53:219a2aa6"],
      },
      dark: {
        bvS: "79:11a55b24",
        bvW: "79:62bd53db",
        scrS: ["54:c75a93be", "53:a6d58a2d"],
        scrW: ["54:91fc2362", "53:219a2aa6"],
      },
    },
    bottomStarts: ["bottom starts 10.1 m", "bottom starts 10.0 m"],
  },
};

/**
 * The recording whose Forward beam picture the earlier page made 1,670 pixels
 * high, for a range of 0.5 m, a transducer 0.5 m down and a depth of 10 m: the
 * 1.5 m under the beam and the 2 m to each side of the view from above were 348
 * and 464 pixels at 232 pixels to a metre. That is over the most a picture is
 * high (1,064 pixels at 240), so the page cuts those metres (decision of
 * 2026-12-02: no picture of absurd height) as little as brings the picture to
 * the most (decision of 2026-12-04, "apyr on 1-5": a picture just over the most
 * is not far under it), and the picture is 1,064 pixels high; the beam, its
 * scale and its marks are as drawn. It was 1,055 under the cut at 240 and 180
 * pixels. The other three pictures of the recording were 974 pixels high, under
 * the most, and are as they were. The digest of what the picture draws now
 * (`logSum`) per scheme, and its height before and after.
 */
const NOW_BOUNDED: Readonly<
  Record<
    string,
    {
      heights: Readonly<Record<string, readonly [number, number]>>;
      pictures: Readonly<Record<string, Readonly<Record<string, string>>>>;
    }
  >
> = {
  "atr-small": {
    heights: {
      bvF: [1670, 1064],
    },
    pictures: {
      light: { bvF: "38:4e2d0ed5" },
      dark: { bvF: "38:635e73c3" },
    },
  },
};

/**
 * The recordings in which the line under the Forward or the Down beam is not the
 * line the page writes now (decision of 2026-12-02). The earlier page read it
 * from the pixels of its canvas (240 wide in every recording) and the page now
 * works it out from the geometry, so each number is off by what a pixel of that
 * canvas holds, 2R / 232 metres at the range R of the recording. Per group of
 * scenarios: the text written now to each element that changes. The test
 * requires of each that the earlier text differs from it and that it has the
 * same words with every number within two pixels of the recorded one. For the
 * one group marked `words` the pixels could not see the beam at all: the Down
 * and the flat lines said it does not reach the bottom where it meets it in a
 * band narrower than a pixel, and the Forward line starts where the footprint
 * first is a pixel wide. There the Forward and the Down line are required to
 * be the footprint that `beamMember` itself gives, and the others to be a band
 * under two pixels.
 */
const NOW_GEOMETRY: readonly {
  readonly scenarios: readonly string[];
  readonly texts: Readonly<Record<string, string>>;
  readonly words?: true;
}[] = [
  {
    scenarios: [
      "all-open",
      "preset-lowrance-nose",
      "preset-other",
      "second-lowrance-with-lowrance-nose",
      "second-lowrance-nose-with-lowrance",
      "live-at2-single",
      "live-at2-with-other",
      "eq-at",
      "eq-ss-at",
      "eq-ds-at",
      "eq-ss-ds-at",
      "eq-2d-at",
      "eq-ss-2d-at",
      "eq-ds-2d-at",
      "speed-kmh",
      "dep-exponent",
      "sog-zero",
      "sog-small",
      "ssr-zero",
      "ssr-small",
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
      "side-zero",
      "side-91",
      "side-90",
      "sso-negative",
      "sso-over",
      "sst-zero",
      "sst-30",
      "sst-edge",
      "align-center",
      "atsb-zero",
      "atsb-edge",
      "off-ss-invalid",
      "off-2d-invalid",
      "off-ds-invalid",
      "at-fish-ahead-negative",
      "at-fish-ahead-zero",
      "at-fish-at-transducer",
      "at-fish-at-bottom",
      "at-fish-near-bottom",
      "at-fish-side-text",
      "at-fish-side-negative",
      "at-fish-outside",
      "at-screen-zero",
      "at-screen-far",
      "at-screen-zero-fish-invalid",
      "cards-closed",
    ],
    texts: {
      "bvD-t":
        "Hits the bottom in a strip 48.3 m wide side to side and 8.3 m long. Top-view width to scale.",
      "bvF-t":
        "Hits the bottom from 4.1 m behind to 28.3 m ahead, up to 9.4 m wide. Top-view width scaled to fit.",
    },
  },
  {
    scenarios: [
      "preset-hb-xm9hw",
      "preset-hb-xm14hw",
      "preset-hb-xm14cmsi",
      "preset-hb-xnt9hw150",
      "preset-hb-xm920",
      "second-hb-xm9hw-with-hb-xm14hw",
      "second-hb-xm14hw-with-hb-xm14cmsi",
      "second-hb-xm14cmsi-with-hb-xnt9hw150",
      "second-hb-xnt9hw150-with-hb-xm920",
      "second-hb-xm920-with-hb-xm9hw",
      "live-ml2",
    ],
    texts: {
      "bvD-t":
        "Hits the bottom in a strip 34.6 m wide side to side and 7.1 m long. Top-view width to scale.",
      "bvF-t":
        "Hits the bottom from 2.7 m behind to 28.3 m ahead, up to 10.4 m wide. Top-view width scaled to fit.",
    },
  },
  {
    scenarios: ["live-at2xl", "live-at2xl-single"],
    texts: {
      "bvD-t":
        "Hits the bottom in a strip 56.6 m wide side to side and 10.4 m long. Top-view width to scale.",
      "bvF-t":
        "Hits the bottom from 10.0 m behind to 28.3 m ahead, up to 10.4 m wide. Top-view width scaled to fit.",
    },
  },
  {
    scenarios: ["live-other", "live-lvs34"],
    texts: {
      "bvD-t":
        "Hits the bottom in a strip 48.3 m wide side to side and 9.2 m long. Top-view width to scale.",
      "bvF-t":
        "Hits the bottom from 4.1 m behind to 28.3 m ahead, up to 10.4 m wide. Top-view width scaled to fit.",
    },
  },
  {
    scenarios: ["dep-small"],
    texts: {
      "bvD-t":
        "Hits the bottom in a strip 0.05 m wide side to side and 0.01 m long. Top-view width to scale.",
      "bvF-t":
        "Hits the bottom from 0.00 m behind to 30.0 m ahead, up to 9.4 m wide. Top-view width scaled to fit.",
      "bvS-t":
        "Hits the bottom in a band 0.02 to 0.05 m out from the transducer, across 135°. Top-view width to scale.",
      "bvW-t":
        "Hits the bottom in a band 0.02 to 0.05 m out from the transducer, across 270°. Top-view width to scale.",
    },
    words: true,
  },
  {
    scenarios: ["atw-180"],
    texts: {
      "bvD-t":
        "Hits the bottom in a strip 56.6 m wide side to side and 9.4 m long. Top-view width to scale.",
      "bvF-t":
        "Hits the bottom from 10.0 m behind to 28.3 m ahead, up to 9.4 m wide. Top-view width scaled to fit.",
    },
  },
  {
    scenarios: ["att-edge"],
    texts: {
      "bvD-t":
        "Hits the bottom in a strip 48.3 m wide side to side and 42.4 m long. Top-view width to scale.",
      "bvF-t":
        "Hits the bottom from 4.1 m behind to 28.3 m ahead, up to 42.4 m wide. Top-view width scaled to fit.",
    },
  },
  {
    scenarios: ["atfa-zero"],
    texts: {
      "bvD-t":
        "Hits the bottom in a strip 48.3 m wide side to side and 8.3 m long. Top-view width to scale.",
      "bvF-t":
        "Hits the bottom from 4.1 m ahead to 28.3 m ahead, up to 9.4 m wide. Top-view width scaled to fit.",
    },
  },
  {
    scenarios: ["atfa-90"],
    texts: {
      "bvD-t":
        "Hits the bottom in a strip 48.3 m wide side to side and 8.3 m long. Top-view width to scale.",
      "bvF-t":
        "Hits the bottom from 24.1 m behind to 24.1 m ahead, up to 8.3 m wide. Top-view width scaled to fit.",
    },
  },
  {
    scenarios: ["locale-sv-se"],
    texts: {
      "bvD-t":
        "Hits the bottom in a strip 54,5 m wide side to side and 9,4 m long. Top-view width to scale.",
      "bvF-t":
        "Hits the bottom from 5,2 m behind to 27,3 m ahead, up to 9,4 m wide. Top-view width scaled to fit.",
    },
  },
  {
    scenarios: ["locale-sv-se-defaults"],
    texts: {
      "bvD-t":
        "Hits the bottom in a strip 48,3 m wide side to side and 8,3 m long. Top-view width to scale.",
      "bvF-t":
        "Hits the bottom from 4,1 m behind to 28,3 m ahead, up to 9,4 m wide. Top-view width scaled to fit.",
    },
  },
];

/**
 * Requires a line under a beam, as the page writes it now, to be the earlier
 * page's line to within the pixels of its canvas: the same words and each
 * number within two pixels (the canvas is `canvasWidth` wide and shows the
 * range `range` across all but 8 of them) and a rounding.
 */
function expectBesidePixels(
  earlier: string,
  now: string,
  canvasWidth: number,
  range: number,
): void {
  const pixel = (2 * range) / (canvasWidth - 8);
  const numbers = (text: string): number[] =>
    [...text.matchAll(/\d+[.,]?\d*/g)].map(([n]) => Number(n.replace(",", ".")));
  const skeleton = (text: string): string => text.replace(/\d+[.,]?\d*/g, "#");
  expect(skeleton(now)).toBe(skeleton(earlier));
  const was = numbers(earlier);
  numbers(now).forEach((n, i) => {
    expect(Math.abs(n - (was[i] ?? Number.NaN))).toBeLessThanOrEqual(2 * pixel + 0.051);
  });
}

/** The label of a fish that a flat screen does not show, for the name of its view. */
const fishNotIn = (view: string): string => `fish not in this ${view} view`;

/**
 * A recorded log of the wide screen as the page now draws it: the label of a
 * fish it does not show names the wide transducer (decision of 2026-12-02),
 * where the recording names the flat mode. The plate is the recorded one, with
 * the width the recorder measured for the earlier text: no browser measures the
 * new one here (the plate's width in a browser is checked in e2e/labels.e2e.ts).
 */
function asNowWide(log: Entry[], names: Pick<Names, "flat" | "wide">): Entry[] {
  return log.map((entry) =>
    (entry[0] === "measureText" || entry[0] === "fillText") && entry[1] === fishNotIn(names.flat)
      ? [entry[0], fishNotIn(names.wide), ...entry.slice(2)]
      : entry,
  );
}

/** The element a recorded scenario keeps its slice picture in, and what the earlier page called a slice that is drawn narrower than the truth. */
const SLICE_PICTURE = "slice-svg";
const WAS_EXAGGERATED = "width exaggerated to fit";
const NOW_NARROWED = "width narrowed to fit";

/** The sc-b1 and the other distances of the steep slice of a recording, written now; see `NOW_PAST_DOWN`. */

/** The elements that hold the results of the fish and of the screen, which a refusal blanks. */
const FISH_RESULTS = ["dn-in", "f-in", "f-x", "f-z", "sc-f", "sc-fw", "sc-x", "sc-z"] as const;

/** The screens that no longer draw the fish where the page refuses it. */
const REFUSED_CANVASES: readonly string[] = [CANVAS_FORWARD, CANVAS_FLAT, CANVAS_WIDE];

/** The texts a log of a canvas fills. */
const filled = (log: Entry[]): string[] =>
  log.filter((entry) => entry[0] === "fillText").map((entry) => String(entry[1]));

const SCENARIOS = index.scenarios.map((scenario) => scenario.name);
const PAIRS = SCENARIOS.flatMap((name) =>
  index.schemes.map((scheme): [string, string] => [name, scheme]),
);

/**
 * Whether the earlier page rendered the section: it is open and not hidden,
 * which it is when the live sonar is not ticked (line 1809, and the `data-eq`
 * of the section).
 */
const isRendered = (scenario: RecordedScenario): boolean =>
  scenario.ui.open.at === true && scenario.fields["eq-at"] === true;

/** The height each canvas of the section has in the page's markup, before the script sets one. */
const MARKUP_HEIGHT: Readonly<Record<string, number>> = {
  scrF: 260,
  scrD: 230,
  scrS: 260,
  scrW: 300,
  bvF: BEAM_START_HEIGHT,
  bvD: BEAM_START_HEIGHT,
  bvS: BEAM_START_HEIGHT,
  bvW: BEAM_START_HEIGHT,
};

/** The colours and fonts of the style that a beam's painter reads. */
const BEAM_STYLE = [
  "--surface",
  "--muted",
  "--water",
  "--fg",
  "--accent",
  "--c2d",
  "--font-body",
  "--font-data",
] as const;

/**
 * One canvas of the section: its id, its painter, the size of the narrow
 * canvas every recording is drawn on once more, whether it is a beam's, and
 * everything the earlier lines of the canvas read once they draw it, as one
 * text. The size of the canvas and what it measures come from the recording.
 *
 * Two tests use the text together, because a picture at the page's size is
 * slow to draw here (see `STAND_IN`). The first draws every recorded canvas on
 * a narrow one and requires the picture of the first recording with the same
 * text: so the painter reads nothing of its input but what is in this text. The
 * second can then draw the page-size picture once for each text, and compares
 * it with the recorded log of every recording that has that text.
 */
interface Canvas {
  id: string;
  beam: boolean;
  narrow: Size;
  paint(surface: Surface, input: Input): void;
  reads(scenario: RecordedScenario, input: Input): unknown[];
}

/** What every screen reads: the depth, the transducer's depth, the range, the fish, the thickness, the locale and the font. */
const screenReads = ({ fields: f, locale, theme }: RecordedScenario): unknown[] => [
  f.dep,
  f.zt,
  f.atr,
  f.fx,
  f.fy,
  f.fz,
  f.att,
  locale,
  theme["--font-data"],
];

/** What both flat screens read besides: the fan, the mount angle, the screen distance and the flat mode's and the wide transducer's names. */
const flatReads = (scenario: RecordedScenario, input: Input): unknown[] => [
  ...screenReads(scenario),
  scenario.fields.atw,
  scenario.fields.atsb,
  scenario.fields.sr,
  input.names.flat,
  input.names.wide,
];

/** What every beam reads: the depth, the transducer's depth, the range, the fan, the thickness and the style. */
const beamReads = ({ fields: f, theme }: RecordedScenario): unknown[] => [
  f.dep,
  f.zt,
  f.atr,
  f.atw,
  f.att,
  ...BEAM_STYLE.map((name) => theme[name]),
];

const NARROW_SCREEN: Size = [48, 36];
const NARROW_BEAM: Size = [24, 30];

const CANVASES: readonly Canvas[] = [
  {
    id: CANVAS_FORWARD,
    beam: false,
    narrow: NARROW_SCREEN,
    paint: paintForward,
    reads: screenReads,
  },
  {
    id: CANVAS_DOWN,
    beam: false,
    narrow: NARROW_SCREEN,
    paint: paintDown,
    reads: (scenario) => [...screenReads(scenario), scenario.fields.atw],
  },
  { id: CANVAS_FLAT, beam: false, narrow: NARROW_SCREEN, paint: paintFlat, reads: flatReads },
  { id: CANVAS_WIDE, beam: false, narrow: NARROW_SCREEN, paint: paintWide, reads: flatReads },
  {
    id: BEAM_CANVAS.F,
    beam: true,
    narrow: NARROW_BEAM,
    paint: (surface, input) => paintBeam("F", surface, input),
    reads: (scenario) => [...beamReads(scenario), scenario.fields.atfa],
  },
  {
    id: BEAM_CANVAS.D,
    beam: true,
    narrow: NARROW_BEAM,
    paint: (surface, input) => paintBeam("D", surface, input),
    reads: beamReads,
  },
  {
    id: BEAM_CANVAS.S,
    beam: true,
    narrow: NARROW_BEAM,
    paint: (surface, input) => paintBeam("S", surface, input),
    reads: (scenario) => [...beamReads(scenario), scenario.fields.atsb],
  },
  {
    id: BEAM_CANVAS.W,
    beam: true,
    narrow: NARROW_BEAM,
    paint: (surface, input) => paintBeam("W", surface, input),
    reads: (scenario) => [...beamReads(scenario), scenario.fields.atsb],
  },
];

/** What a painter draws on a canvas of the given size, which measures with the stand-in. */
function painted(canvas: Canvas, input: Input, size: Size): Entry[] {
  const { surface, log } = recordingSurface(size[0], size[1], standInMeasure);
  canvas.paint(surface, input);
  return log;
}

/**
 * A recorded log of a beam's canvas as the port's log is. The earlier lines
 * fill the canvas with the background colour and read its pixels back
 * (`getImageData`, line 868); the port makes pixels of that colour itself
 * (docs/SPEC.md 3.3), so in place of that entry its log holds the making of an
 * empty picture of the same size. The recorded entry is required to hold the
 * pixels of a canvas that is all background, and the entry that puts the
 * finished picture is compared as it is: so the two pictures are the same.
 */
function asPort(log: Entry[], background: string): Entry[] {
  return log.map((entry) => {
    if (entry[0] !== "getImageData") return entry;
    const [, x, y, w, h, image] = entry;
    expect([x, y]).toEqual([0, 0]);
    expect(image).toEqual({
      $: "ImageData",
      w,
      h,
      fnv1a: filledDigest(Number(w), Number(h), background),
    });
    return [
      "createImageData",
      w,
      h,
      { $: "ImageData", w, h, fnv1a: filledDigest(Number(w), Number(h), null) },
    ];
  });
}

/** The narrow picture of the first recording with each text of what a canvas reads, as `logSum` gives it. */
const narrowPictures = new Map<string, string>();

/** The page-size pictures drawn so far, by the text of what the canvas reads, the size and the widths measured. */
const pageSize = new Map<string, Entry[]>();

/**
 * The recordings where the earlier page drew two plates over each other
 * (decision of 2026-12-02: no two labels overlap). The page as it starts is
 * one of them: on the Forward screen the plates of the rings of 20 m and 30 m
 * stand over the plate of the fish. In each of these scenarios the page now
 * leaves out the plates below, by the one rule of `staying`: of two plates
 * that overlap, the one with the less important text goes (the fish's text,
 * the bottom's, the sides', the rings'). Everything else it draws is what the
 * recording has, entry for entry; a plate is left out whole (its seven calls),
 * and the ring or the line it labels is still drawn. The scenarios and plates
 * are listed so that no other change can pass: each plate is named by its text
 * and the point it stands on in the recording, and the test below requires
 * that in the recording it overlapped a plate that stays, by the widths the
 * recording measured. Every other scenario is drawn as recorded, and the test
 * requires that no two of its plates overlap.
 */
const THINNED: readonly {
  readonly scenarios: readonly string[];
  readonly dropped: Readonly<Record<string, readonly (readonly [string, number, number])[]>>;
}[] = [
  {
    scenarios: [
      "align-center",
      "all-open",
      "at-fish-side-negative",
      "at-screen-far",
      "atfa-90",
      "atfa-zero",
      "cards-closed",
      "cone-120",
      "cone-edges",
      "cone-zero",
      "dep-exponent",
      "down-150",
      "down-edges",
      "down-zero",
      "dst-30",
      "dst-edge",
      "dst-zero",
      "eq-2d-at",
      "eq-at",
      "eq-ds-2d-at",
      "eq-ds-at",
      "eq-ss-2d-at",
      "eq-ss-at",
      "eq-ss-ds-at",
      "live-at2-with-other",
      "off-2d-invalid",
      "off-ds-invalid",
      "off-ss-invalid",
      "preset-lowrance-nose",
      "preset-other",
      "second-lowrance-nose-with-lowrance",
      "second-lowrance-with-lowrance-nose",
      "side-90",
      "side-91",
      "side-zero",
      "sog-small",
      "sog-zero",
      "speed-kmh",
      "sso-negative",
      "sso-over",
      "ssr-small",
      "ssr-zero",
      "sst-30",
      "sst-edge",
      "sst-zero",
    ],
    dropped: {
      scrF: [
        ["20 m", 178, 24],
        ["30 m", 258, 24],
      ],
      scrS: [["20 m", 184, 85.335558016569]],
      scrW: [
        ["20 m", 184, 70.8629150101524],
        ["bottom starts 20.6 m", 352, 59.92623452511525],
      ],
    },
  },
  {
    scenarios: ["at-fish-near-bottom"],
    dropped: {
      scrF: [["bottom 10.5 m", 354, 86]],
    },
  },
  {
    scenarios: ["at-fish-outside"],
    dropped: {
      scrW: [["bottom starts 20.6 m", 352, 59.92623452511525]],
    },
  },
  {
    scenarios: ["at-screen-zero", "atsb-edge", "atsb-zero"],
    dropped: {
      scrF: [
        ["20 m", 178, 24],
        ["30 m", 258, 24],
      ],
    },
  },
  {
    scenarios: ["att-edge"],
    dropped: {
      scrF: [
        ["20 m", 178, 24],
        ["30 m", 258, 24],
      ],
      scrS: [["20 m", 184, 85.335558016569]],
      scrW: [["20 m", 184, 70.8629150101524]],
    },
  },
  {
    scenarios: ["atw-180"],
    dropped: {
      scrF: [
        ["20 m", 178, 24],
        ["30 m", 258, 24],
      ],
      scrS: [["20 m", 184, 80.66666666666666]],
      scrW: [
        ["20 m", 184, 64],
        ["bottom starts 20.6 m", 352, 53.493386414907434],
      ],
    },
  },
  {
    scenarios: ["live-at2-single"],
    dropped: {
      scrF: [
        ["20 m", 178, 24],
        ["30 m", 258, 24],
      ],
      scrS: [["20 m", 184, 85.335558016569]],
    },
  },
  {
    scenarios: ["live-at2xl"],
    dropped: {
      scrF: [
        ["20 m", 178, 24],
        ["30 m", 258, 24],
      ],
      scrS: [
        ["20 m", 184, 80.66666666666666],
        ["bottom starts 20.0 m", 352, 72.66666666666664],
      ],
      scrW: [
        ["20 m", 184, 64],
        ["bottom starts 20.0 m", 352, 55.999999999999986],
      ],
    },
  },
  {
    scenarios: ["live-at2xl-single"],
    dropped: {
      scrF: [
        ["20 m", 178, 24],
        ["30 m", 258, 24],
      ],
      scrS: [
        ["20 m", 184, 80.66666666666666],
        ["bottom starts 20.0 m", 352, 72.66666666666664],
      ],
    },
  },
  {
    scenarios: ["live-lvs34", "live-other"],
    dropped: {
      scrF: [
        ["20 m", 178, 24],
        ["30 m", 258, 24],
      ],
      scrS: [
        ["20 m", 184, 85.335558016569],
        ["bottom starts 20.0 m", 352, 77.33555801656898],
      ],
    },
  },
  {
    scenarios: [
      "live-ml2",
      "preset-hb-xm14cmsi",
      "preset-hb-xm14hw",
      "preset-hb-xm920",
      "preset-hb-xm9hw",
      "preset-hb-xnt9hw150",
      "second-hb-xm14cmsi-with-hb-xnt9hw150",
      "second-hb-xm14hw-with-hb-xm14cmsi",
      "second-hb-xm920-with-hb-xm9hw",
      "second-hb-xm9hw-with-hb-xm14hw",
      "second-hb-xnt9hw150-with-hb-xm920",
    ],
    dropped: {
      scrF: [
        ["20 m", 178, 24],
        ["30 m", 258, 24],
      ],
      scrS: [["20 m", 184, 89.43303050815757]],
    },
  },
  {
    scenarios: ["locale-sv-se"],
    dropped: {
      scrS: [["20 m", 184, 85.335558016569]],
      scrW: [["20 m", 184, 70.8629150101524]],
    },
  },
  {
    scenarios: ["locale-sv-se-defaults"],
    dropped: {
      scrF: [
        ["20 m", 178, 24],
        ["30 m", 258, 24],
      ],
      scrS: [["20 m", 184, 85.335558016569]],
      scrW: [
        ["20 m", 184, 70.8629150101524],
        ["bottom starts 20,6 m", 352, 59.92623452511525],
      ],
    },
  },
  {
    scenarios: ["zt-zero"],
    dropped: {
      scrS: [["20 m", 184, 85.335558016569]],
      scrW: [
        ["20 m", 184, 70.8629150101524],
        ["bottom starts 20.6 m", 352, 59.92623452511525],
      ],
    },
  },
];

/**
 * What a setting that fails writes beyond what the earlier page wrote (the decision of 2026-12-02: while a message
 * shows, nothing stale stands next to it; it covers the live sonar's range, transducer depth, angles and mount
 * angles as it covers the depth, the product owner, 2026-12-08 02:07). The earlier page wrote only the message and left the rest as it was;
 * now the table and the picture of the slice are emptied, each result is a dash, the messages of the fish and of
 * the screen distance are gone, and the line under each beam has no text. It is added to a recording whose message
 * says the depth; the line under the wide beam only where the page has two transducers.
 */
const FAULT_BLANKED: Record<string, RecordedPatch> = {
  "slice-table": { text: "", html: "<tbody></tbody>" },
  "slice-svg": { text: "", html: "" },
  "pos-err": { text: "", html: "", hidden: true },
  "sc-err": { text: "", html: "", hidden: true },
  ...Object.fromEntries(
    [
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
    ].map((key) => [key, { text: "—", html: "—" }]),
  ),
  ...Object.fromEntries(
    ["bvF-t", "bvD-t", "bvS-t", "bvW-t"].map((key) => [key, { text: "", html: "" }]),
  ),
};

/** Whether the message of the section, as the earlier page worded it, names a setting that fails: the depth, the live sonar's range, transducer depth, angles or mount angles. */
const isFaultMessage = (message: string | undefined): boolean =>
  message !== undefined && /^Fix the .+ in Settings\.$/.test(message);

/** One plate of a recorded screen: the entries that draw it (`label`, seven), where it stands, and its box. */
interface RecordedPlate {
  readonly from: number;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly box: readonly [x: number, y: number, w: number, h: number];
}

/** The plates a recorded log draws: each is the seven calls of `label`, ending at its `fillText`. */
function recordedPlates(log: readonly Entry[]): RecordedPlate[] {
  const names = ["=font", "=textAlign", "measureText", "=fillStyle", "fillRect", "=fillStyle"];
  const list: RecordedPlate[] = [];
  log.forEach((entry, i) => {
    if (entry[0] !== "fillText") return;
    const from = i - names.length;
    expect(log.slice(from, i).map((e) => e[0])).toEqual(names);
    const [x, y, w, h] = (log[i - 2] ?? []).slice(1) as number[];
    list.push({
      from,
      text: String(entry[1]),
      x: Number(entry[2]),
      y: Number(entry[3]),
      box: [x ?? 0, y ?? 0, w ?? 0, h ?? 0],
    });
  });
  return list;
}

/** Whether two recorded plates share an area. */
const platesOverlap = (a: RecordedPlate, b: RecordedPlate): boolean =>
  a.box[0] < b.box[0] + b.box[2] &&
  b.box[0] < a.box[0] + a.box[2] &&
  a.box[1] < b.box[1] + b.box[3] &&
  b.box[1] < a.box[1] + a.box[3];

/** The ones of a recorded screen's plates that overlap another, as the pairs of their texts. */
function overlappingPlates(log: readonly Entry[]): string[] {
  const plates = recordedPlates(log);
  const pairs: string[] = [];
  for (const [i, a] of plates.entries()) {
    for (const b of plates.slice(i + 1))
      if (platesOverlap(a, b)) pairs.push(`${a.text} | ${b.text}`);
  }
  return pairs;
}

/** The scenarios of `THINNED` with what each leaves out of each canvas. */
const THINNED_BY_SCENARIO = new Map(
  THINNED.flatMap((group) => group.scenarios.map((name) => [name, group.dropped] as const)),
);

/**
 * A recorded log of a screen as the page now draws it where it left plates
 * out: without the seven calls of each plate in `dropped`. Requires that each
 * of them is in the log once, and that the recording had it overlap a plate
 * that is not left out.
 */
function withoutDropped(
  log: readonly Entry[],
  dropped: readonly (readonly [string, number, number])[],
): Entry[] {
  const plates = recordedPlates(log);
  const left = new Set(plates);
  for (const [text, x, y] of dropped) {
    const named = plates.filter((p) => p.text === text && p.x === x && p.y === y);
    expect(named).toHaveLength(1);
    for (const p of named) left.delete(p);
  }
  for (const [text, x, y] of dropped) {
    const plate = plates.find((p) => p.text === text && p.x === x && p.y === y);
    expect(plate && [...left].some((other) => platesOverlap(plate, other))).toBe(true);
  }
  const out = log.slice();
  for (const p of plates.filter((q) => !left.has(q)).reverse()) out.splice(p.from, 7);
  return out;
}

describe("against the recorded page", () => {
  it("reads every scenario, in light and dark, two of them in sv-SE", () => {
    expect(SCENARIOS).toHaveLength(168);
    expect(index.schemes).toEqual(["light", "dark"]);
    expect(
      index.scenarios.filter((scenario) => scenario.locale !== "en-US").map((s) => s.locale),
    ).toEqual(["sv-SE", "sv-SE"]);
  });

  it("has recordings with the section rendered and without, stopped by a setting and not, with the wide mode and without", () => {
    const rendered = PAIRS.filter(([name, scheme]) => isRendered(scenarioOf(name, scheme)));
    const stopped = rendered.filter(
      ([name, scheme]) => recorded(`${name}/${scheme}`, "at-serr")?.hidden === false,
    );
    const drawnOn = (id: string): number =>
      PAIRS.filter(([name, scheme]) => recordedCanvas(`${name}/${scheme}`, id)).length;
    expect([PAIRS.length, rendered.length, stopped.length]).toEqual([336, 194, 36]);
    expect(CANVASES.map((canvas) => drawnOn(canvas.id))).toEqual([
      158, 158, 158, 128, 158, 158, 158, 128,
    ]);
  });

  it("has recordings of every message of the section, with the first brand's name", () => {
    const seen = new Set<string>();
    for (const [name, scheme] of PAIRS) {
      for (const key of ["at-serr", "pos-err", "sc-err"]) {
        const text = recorded(`${name}/${scheme}`, key)?.text;
        if (text !== undefined) seen.add(`${key}: ${text.replace(/\(\d.*$/, "(…")}`);
      }
    }
    expect([...seen].sort()).toEqual([
      "at-serr: ",
      "at-serr: Fix the ActiveTarget 2 angles in Settings.",
      "at-serr: Fix the ActiveTarget 2 mount angles in Settings.",
      "at-serr: Fix the depth in Settings.",
      "at-serr: Fix the live sonar range in Settings.",
      "at-serr: Fix the transducer depth in Settings.",
      "pos-err: ",
      "pos-err: Enter a distance ahead of 0 m or more.",
      "pos-err: Enter a side distance of 0 m or more.",
      "pos-err: The fish must be below the transducer (…",
      "sc-err: ",
      "sc-err: Enter a screen distance greater than 0 m.",
      "sc-err: Fix the fish above first.",
    ]);
  });

  describe.each(PAIRS)("%s, %s", (name, scheme) => {
    const at = `${name}/${scheme}`;
    const scenario = scenarioOf(name, scheme);
    const input = inputOf(scenario.fields, scenario.locale, scenario.theme);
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
    const settingFails = isFaultMessage(was["at-serr"]?.text);

    it("hid the line under the wide beam with its sonar, which is not this module's to write", () => {
      expect([scenario.name, scenario.scheme]).toEqual([name, scheme]);
      for (const [key, mark] of Object.entries(MARKED)) {
        if (key in hiddenWas) expect(hiddenWas[key]).toBe(hiddenFor(input.eq, mark));
      }
    });

    if (!isRendered(scenario)) {
      it("did not render the section: no element of KEYS was written and nothing was drawn", () => {
        expect(Object.keys(was)).toEqual([]);
        for (const canvas of CANVASES) expect(recordedCanvas(at, canvas.id)).toBeUndefined();
      });
      return;
    }

    it("leaves the elements of KEYS as the earlier page left them, and writes no other", () => {
      // The line under a beam is worked out for the width its canvas has, which is the recorded one.
      const view: Record<string, ElementPatch> = { ...activeTargetView(input) };
      for (const mode of BEAM_MODES) {
        const width = recordedCanvas(at, BEAM_CANVAS[mode])?.width ?? BEAM_PAGE;
        Object.assign(view, beamView(mode, width, input));
      }
      const left: Record<string, RecordedPatch> = {};
      for (const [key, patch] of Object.entries(view)) left[key] = asRecorded(key, patch);
      // What the page writes now: the recording, except for what the decisions of 2026-12-02 changed.
      const now: Record<string, RecordedPatch> = { ...was };
      if (settingFails) {
        // A setting that fails empties what the earlier page left standing (see `FAULT_BLANKED`).
        expect(Object.keys(was).filter((key) => key in FAULT_BLANKED)).toEqual([]);
        for (const [key, patch] of Object.entries(FAULT_BLANKED)) {
          if (key !== "bvW-t" || beamModes(input.eq).includes("W")) now[key] = patch;
        }
      }
      expect(Object.keys(left).sort()).toEqual(Object.keys(now).sort());
      const refusal = NOW_REFUSED[name];
      if (refusal !== undefined) {
        const dash = { html: "\u2014", text: "\u2014" };
        const shown = (message: string) => ({ hidden: false, html: message, text: message });
        now["pos-err"] = shown(refusal.fish);
        now["sc-err"] = shown(refusal.screen);
        for (const key of FISH_RESULTS) now[key] = dash;
        // The earlier page wrote results there, and no message.
        for (const key of [...FISH_RESULTS, "pos-err", "sc-err"])
          expect(was[key]).not.toEqual(now[key]);
      }
      const past = NOW_PAST_DOWN[name];
      for (const [key, text] of Object.entries(past?.texts ?? {})) {
        // What the earlier page wrote there is another text.
        expect(was[key]?.text).not.toBe(text);
        now[key] = { ...was[key], html: text, text };
      }
      for (const group of NOW_GEOMETRY.filter((g) => g.scenarios.includes(name))) {
        for (const [key, text] of Object.entries(group.texts)) {
          const earlier = was[key]?.text ?? "";
          expect(earlier).not.toBe(text);
          const mode = key.slice(2, 3);
          const width = recordedCanvas(at, BEAM_CANVAS[mode as BeamMode])?.width ?? 0;
          if (group.words !== true) expectBesidePixels(earlier, text, width, input.settings.atr);
          else if (mode === "F" || mode === "D") expectLineOfFootprint(mode, input, text);
          else {
            // a band narrower than a pixel of the canvas, which the pixels could not tell from none
            const pixel = (2 * input.settings.atr) / (width - 8);
            expect(earlier).toMatch(/^Doesn't reach the bottom/);
            for (const [, n] of text.matchAll(/(\d+[.,]?\d*) m\b/g))
              expect(Number(String(n).replace(",", "."))).toBeLessThan(2 * pixel);
          }
          now[key] = { ...was[key], html: text, text };
        }
      }
      const picture = was[SLICE_PICTURE];
      if (picture?.html?.includes(WAS_EXAGGERATED)) {
        // A slice drawn narrower than the truth: the label is the only change.
        const relabel = (text: string | undefined): string | undefined =>
          text?.replace(WAS_EXAGGERATED, NOW_NARROWED);
        now[SLICE_PICTURE] = {
          ...picture,
          html: relabel(picture.html),
          text: relabel(picture.text),
        };
      }
      expect(left).toEqual(now);
      expect(Object.keys(view).filter((key) => !(KEYS as readonly string[]).includes(key))).toEqual(
        [],
      );
    });

    describe.each(CANVASES)("the canvas $id", (canvas) => {
      const record = recordedCanvas(at, canvas.id);

      if (record === undefined) {
        const height = MARKUP_HEIGHT[canvas.id] ?? 0;
        const wide = canvas.id === CANVAS_WIDE || canvas.id === BEAM_CANVAS.W;
        if (settingFails && !(wide && !input.eq.atw)) {
          it("draws nothing, as the earlier page drew nothing, and clears the canvas", () => {
            expect(painted(canvas, input, [BEAM_PAGE, height])).toEqual([
              ["clearRect", 0, 0, BEAM_PAGE, height],
            ]);
          });
          return;
        }
        it("draws nothing, as the earlier page drew nothing", () => {
          expect(painted(canvas, input, [BEAM_PAGE, height])).toEqual([]);
        });
        return;
      }

      const reads = JSON.stringify([canvas.id, ...canvas.reads(scenario, input)]);

      it("draws, on a narrow canvas, what it draws for every recording that gives the canvas the same to read", () => {
        const own = logSum(painted(canvas, input, canvas.narrow));
        const first = narrowPictures.get(reads) ?? own;
        narrowPictures.set(reads, first);
        expect(own).toBe(first);
      });

      if (NOW_REFUSED[name] !== undefined && REFUSED_CANVASES.includes(canvas.id)) {
        it("draws the canvas without the fish, which the earlier page drew", () => {
          const earlier = record.passes.flatMap((pass) =>
            pass.log === undefined ? [] : filled(pass.log),
          );
          expect(earlier.filter((text) => /^fish \d/.test(text))).not.toEqual([]);
          const now = filled(painted(canvas, input, [record.width, record.height]));
          expect(now.filter((text) => /^fish \d/.test(text))).toEqual([]);
          expect(now.filter((text) => /^fish (outside|not in)/.test(text))).toHaveLength(1);
        });
        return;
      }

      it("draws the canvas as the earlier page drew it, entry for entry", () => {
        const logs = record.passes.flatMap((pass) => (pass.log === undefined ? [] : [pass.log]));
        expect(logs.length).toBeGreaterThan(0);
        for (const pass of record.passes) {
          // A pass without a log is one that equals an earlier pass, which has one.
          if (pass.log === undefined) expect(record.passes[pass.repeats ?? -1]?.log).toBeDefined();
        }
        for (const log of logs) {
          // The widths the browser measured, by text, so that no font of this machine is asked.
          const measured = new Map<string, Measured>();
          for (const entry of log) {
            if (entry[0] === "measureText") measured.set(String(entry[1]), entry[2] as Measured);
          }
          // The wide screen's label of a fish it does not show has another text now, measured as the recorded one.
          const flatLabel = measured.get(fishNotIn(input.names.flat));
          if (canvas.id === CANVAS_WIDE && flatLabel)
            measured.set(fishNotIn(input.names.wide), flatLabel);
          const expected = canvas.id === CANVAS_WIDE ? asNowWide(log, input.names) : log;
          // A pass that sets the height started from the markup's; any other from the height the canvas has.
          const resized = log[0]?.[0] === "#height";
          const start = resized ? (MARKUP_HEIGHT[canvas.id] ?? 0) : record.height;
          if (resized) expect(log[0]?.[1]).not.toBe(start);
          const once = JSON.stringify([reads, record.width, start, [...measured]]);
          let page = pageSize.get(once);
          if (page === undefined) {
            const made = recordingSurface(
              record.width,
              start,
              (text) =>
                measured.get(text) ?? { font: "not measured by the earlier page", width: 0 },
            );
            canvas.paint(made.surface, input);
            page = made.log;
            pageSize.set(once, page);
          }
          const background = scenario.theme["--surface"] ?? "";
          const dropped = THINNED_BY_SCENARIO.get(name)?.[canvas.id];
          const nowSums = NOW_PAST_DOWN[name]?.pictures[scheme]?.[canvas.id];
          // One digest for each pass of the page that drew the canvas (the first sets its height), or one for all.
          const nowSum = typeof nowSums === "string" ? nowSums : nowSums?.[logs.indexOf(log)];
          if (nowSum !== undefined) {
            // The picture of the decisions of 2026-12-02: the sector behind the transducer is drawn, and the bottom starts at the depth.
            expect(page).not.toEqual(canvas.beam ? asPort(log, background) : expected);
            expect(logSum(page)).toBe(nowSum);
            if (!canvas.beam) {
              // The flat and the wide screen: what is written is the recording's, with the label of where the bottom starts.
              const [was, nowLabel] = NOW_PAST_DOWN[name]?.bottomStarts ?? ["", ""];
              expect(filled(expected)).toContain(was);
              expect(filled(page)).toEqual(
                filled(expected).map((text) => (text === was ? nowLabel : text)),
              );
            }
          } else if (NOW_BOUNDED[name]?.pictures[scheme]?.[canvas.id] !== undefined) {
            // The beam's picture of the decision of 2026-12-02: the metres of frame are cut.
            const [before, after] = NOW_BOUNDED[name]?.heights[canvas.id] ?? [];
            expect(log[0]).toEqual(["#height", before]);
            expect(page[0]).toEqual(["#height", after]);
            expect(page).not.toEqual(asPort(log, background));
            expect(logSum(page)).toBe(NOW_BOUNDED[name]?.pictures[scheme]?.[canvas.id]);
            // The scale across is as it was: the same texts stand at the same places across.
            const across = (entries: Entry[]) =>
              entries.filter((e) => e[0] === "fillText").map((e) => [e[1], e[2]]);
            expect(across(page)).toEqual(across(log));
          } else if (canvas.beam) expect(page).toEqual(asPort(log, background));
          else if (dropped) expect(page).toEqual(withoutDropped(expected, dropped));
          else {
            expect(page).toEqual(expected);
            expect(overlappingPlates(expected)).toEqual([]);
          }
        }
      });
    });
  });

  it("draws the page-size pictures for these numbers of different sets of what each canvas reads", () => {
    const sets = new Map<string, Set<string>>();
    for (const [name, scheme] of PAIRS) {
      const scenario = scenarioOf(name, scheme);
      if (!isRendered(scenario)) continue;
      const input = inputOf(scenario.fields, scenario.locale, scenario.theme);
      for (const canvas of CANVASES) {
        if (!recordedCanvas(`${name}/${scheme}`, canvas.id)) continue;
        const set = sets.get(canvas.id) ?? new Set<string>();
        sets.set(canvas.id, set);
        set.add(JSON.stringify(canvas.reads(scenario, input)));
      }
    }
    expect(CANVASES.map((canvas) => sets.get(canvas.id)?.size)).toEqual([
      16, 19, 25, 22, 24, 20, 24, 20,
    ]);
  });
});

// ---------------------------------------------------------------------------
// A mount that passes straight down (decision of 2026-12-02)
// ---------------------------------------------------------------------------

describe("a flat mount whose slice passes straight down: the real footprint, no negative distance and no angle over 90°", () => {
  /** The line under the flat and under the wide beam, for a mount and a thickness. */
  const lines = (sb: string, t: string, over: RawFields = {}, setup: Setup = {}): string[] => {
    const input = inputFor({ atsb: sb, att: t, ...over }, setup);
    return (["S", "W"] as const).map((mode) => beamText(mode, input, BEAM_PAGE));
  };
  const both = (ahead: string, behind: string, flat = "135", wide = "270"): string[] => [
    `Hits the bottom in a band 0.00 to ${ahead} m out ahead of the transducer and 0.00 to ${behind} m out behind it, across ${flat}°. Top-view width to scale.`,
    `Hits the bottom in a band 0.00 to ${ahead} m out ahead of the transducer and 0.00 to ${behind} m out behind it, across ${wide}°. Top-view width to scale.`,
  ];

  // the entries' examples, at a depth of 10 m and a range of 30 m: the mount, the thickness, the reach ahead and behind
  const examples: [string, string, string, string][] = [
    ["85", "40", "4.7", "2.7"],
    ["89.9", "89.9", "10.0", "9.9"],
    ["89.5", "20", "1.9", "1.7"],
    ["80", "30", "4.7", "0.87"],
  ];

  it.each(examples)(
    "a mount of %s° and a slice of %s° writes the band ahead and the band behind",
    (sb, t, ahead, behind) => {
      expect(lines(sb, t)).toEqual(both(ahead, behind));
    },
  );

  it("writes them with the page's comma in sv-SE and in feet on the imperial page", () => {
    expect(lines("85", "40", {}, { locale: "sv-SE" })).toEqual(
      both("4,7", "2,7").map((text) => text.replace(/0\.00/g, "0,00")),
    );
    const input = {
      ...inputFor({ atsb: "85", att: "40" }),
      fmt: createFormatter("en-US", "imperial"),
    };
    expect(beamText("S", input, BEAM_PAGE)).toBe(
      "Hits the bottom in a band 0.00 to 15.3 ft out ahead of the transducer and 0.00 to 8.8 ft out behind it, across 135°. Top-view width to scale.",
    );
  });

  it("names the angles of the slice ahead and behind, none over 90°", () => {
    // a fish that the default fields put outside the slice, so that the result names what the slice covers
    const covers = (sb: string, t: string): string | undefined =>
      viewOf({ atsb: sb, att: t })["sc-f"]?.text?.replace(/^.*the slice covers /, "");
    expect(covers("85", "40")).toBe("65.0° to 90.0° ahead and 75.0° to 90.0° behind");
    expect(covers("89.9", "89.9")).toBe("45.0° to 90.0° ahead and 45.1° to 90.0° behind");
    expect(covers("89.5", "20")).toBe("79.5° to 90.0° ahead and 80.5° to 90.0° behind");
    expect(covers("80", "30")).toBe("65.0° to 90.0° ahead and 85.0° to 90.0° behind");
    // a slice that does not pass straight down says what it always said
    expect(covers("45", "18")).toBe("36.0° to 54.0°");
  });

  it("writes no minus sign before a distance and no angle over 90° for any mount and thickness Settings accept", () => {
    for (let sb = 0; sb < 90; sb += 7.3) {
      for (let t = 1; t < 90; t += 6.7) {
        const input = inputFor({ atsb: String(sb), att: String(t) });
        for (const mode of ["S", "W"] as const) {
          expect(beamText(mode, input, BEAM_PAGE)).not.toMatch(/-\d/);
        }
        const covers = viewOf({ atsb: String(sb), att: String(t) })["sc-f"]?.text ?? "";
        for (const [, angle] of covers.matchAll(/(\d+\.\d)°/g)) {
          expect(Number(angle)).toBeLessThanOrEqual(90);
        }
      }
    }
  });

  describe("at the ends", () => {
    it("keeps the earlier text when the mount and half the thickness add up to exactly 90°", () => {
      for (const [sb, t] of [
        ["70", "40"],
        ["50", "80"],
        ["60", "60"],
      ] as const) {
        const [flat] = lines(sb, t);
        expect(flat).toMatch(
          /^Hits the bottom in a band \S+ to \S+ m out from the transducer, across 135°\./,
        );
        expect(flat).not.toMatch(/behind|-\d/);
      }
      // however the last bit of the sum falls, no band behind is written, and no minus sign
      for (const [sb, t] of [
        ["89.9", "0.2"],
        ["89.5", "1"],
        ["89.8", "0.4"],
      ] as const) {
        expect(lines(sb, t)[0]).not.toMatch(/behind|-\d/);
        expect(viewOf({ atsb: sb, att: t })["sc-f"]?.text).not.toMatch(/behind/);
      }
    });

    it("writes the band behind from 90.0001° on, however short", () => {
      const [flat] = lines("70", "40.0002");
      expect(flat).toBe(both("8.4", "0.00")[0]);
      expect(viewOf({ atsb: "70", att: "40.0002" })["sc-f"]?.text).toContain(
        "the slice covers 50.0° to 90.0° ahead and 90.0° to 90.0° behind",
      );
    });

    it("writes the band behind at the shallowest and the deepest water the page accepts", () => {
      expect(lines("85", "40", { dep: "11000", atr: "12000" })[0]).toBe(
        "Hits the bottom in a band 0.00 to 4795.8 m out ahead of the transducer and 0.00 to 2947.4 m out behind it, across 135°. Top-view width to scale.",
      );
    });

    it("cuts both bands at the range", () => {
      // the bottom is 10 m down and the range 11 m: 4.6 m out along the bottom
      expect(lines("85", "40", { atr: "11" })[0]).toBe(both("4.6", "2.7")[0]);
      expect(lines("85", "20", { atr: "10.2" })[0]).toBe(both("2.0", "0.87")[0]);
    });

    it("writes one number for a fan that is a whole circle", () => {
      // the wide mode of a 180° fan is a whole circle: the larger reach, from straight below
      expect(lines("85", "40", { atw: "180" })[1]).toBe(
        "Hits the bottom in a band 0.00 to 4.7 m out from the transducer, across 360°. Top-view width to scale.",
      );
      expect(lines("80", "30", { atw: "180" })[1]).toBe(
        "Hits the bottom in a band 0.00 to 4.7 m out from the transducer, across 360°. Top-view width to scale.",
      );
      expect(lines("89.9", "89.9", { atw: "180" })[1]).toBe(
        "Hits the bottom in a band 0.00 to 10.0 m out from the transducer, across 360°. Top-view width to scale.",
      );
    });
  });

  describe("errors", () => {
    it("writes no text while a setting is wrong", () => {
      const wrong: RawFields[] = [{ atsb: "90" }, { att: "90" }, { atr: "0" }];
      for (const over of wrong) {
        const input = inputFor({ atsb: "85", att: "40", ...over });
        for (const mode of ["S", "W"] as const)
          expect(beamView(mode, BEAM_PAGE, input)).toEqual({ [`bv${mode}-t`]: { text: "" } });
      }
    });

    it("writes no text while the depth is wrong", () => {
      const input = inputFor({ atsb: "85", att: "40", dep: "x" });
      for (const mode of ["S", "W"] as const) {
        expect(beamView(mode, BEAM_PAGE, input)).toEqual({ [`bv${mode}-t`]: { text: "" } });
      }
    });

    it("says it does not reach the bottom where the range is the depth or less", () => {
      expect(lines("85", "40", { atr: "10" })[0]).toBe(
        "Doesn't reach the bottom at this depth and range. Top-view width to scale.",
      );
      expect(lines("85", "40", { atr: "9" })[0]).toBe(
        "Doesn't reach the bottom at this depth and range. Top-view width to scale.",
      );
    });

    it("says it does not reach the bottom where a thin slice is too steep to meet it within the range", () => {
      // upper edge 0.5°, lower edge 0.3°: no bottom within a range of 30 m
      expect(lines("0.4", "0.2")[0]).toBe(
        "Doesn't reach the bottom at this depth and range. Top-view width to scale.",
      );
    });
  });
});

describe("the sector behind a flat slice that passes straight down (beamMember)", () => {
  // a mount of 85° and a slice of 40°: from 65° to 105° below horizontal, a fan of 135°
  const beam = (sb: number, t: number) => ({
    H: 10,
    R: 30,
    zt: 0.5,
    fa: rad(45),
    hw: rad(67.5),
    ht: rad(t / 2),
    sb: rad(sb),
  });

  it.each([
    // x ahead, y to the side, z below: the bottom is at 10 m and the slice reaches 4.66 m ahead and 2.68 m behind
    ["S", 2, 0, 10, true],
    ["S", 4.6, 0, 10, true],
    ["S", 4.7, 0, 10, false],
    ["S", -2.6, 0, 10, true],
    ["S", -2.7, 0, 10, false],
    ["S", -0.5, 0, 10, true],
    ["S", -1.5, 1.5, 10, true],
    ["S", -2, 4, 10, false],
    ["S", 0.5, 0, 5, true],
    ["S", -0.5, 0, 5, true],
    ["S", -1.3, 0, 5, true],
    ["S", -1.4, 0, 5, false],
    ["W", -1, 2, 10, true],
    ["W", -1, -2, 10, true],
    ["W", 0, 4, 10, true],
  ] as const)(
    "the mount of 85° and the slice of 40°: %s, (%d, %d, %d) is inside: %s",
    (mode, x, y, z, inside) => {
      expect(beamMember(mode, x, y, z, beam(85, 40))).toBe(inside);
    },
  );

  it("leaves the places behind the transducer empty for a slice that does not pass straight down", () => {
    for (const [sb, t] of [
      [20, 18],
      [70, 40],
      [45, 90],
    ] as const) {
      for (const x of [-0.1, -1, -5, -20]) {
        for (const y of [0, 0.5, -2]) {
          for (const z of [0.5, 2.5, 5, 10])
            expect(beamMember("S", x, y, z, beam(sb, t))).toBe(false);
        }
      }
    }
  });

  it("keeps the sector behind inside the range, above the surface and below the bottom out", () => {
    expect(beamMember("S", -2, 0, 10, { ...beam(85, 40), R: 10.1 })).toBe(false);
    expect(beamMember("S", -2, 0, 10.5, beam(85, 40))).toBe(false);
    expect(beamMember("S", -2, 0, -0.6, beam(85, 40))).toBe(false);
  });

  it("draws the strip of the bottom from the sector behind to the sector ahead", () => {
    // the picture is 2 x range wide: a metre is (width - 8) / 60 pixels, and the transducer is at 4 + 30 metres
    const edges = (sb: string, t: string, mode: BeamMode): number[] => {
      const log = beamDrawn(mode, inputFor({ atsb: sb, att: t }), BEAM_PAGE);
      const at = log.findIndex((entry) => entry[0] === "=lineWidth" && entry[1] === 4);
      const metre = (BEAM_PAGE - 8) / 60;
      return log
        .slice(at)
        .filter((entry) => entry[0] === "moveTo" || entry[0] === "lineTo")
        .slice(0, 2)
        .map((entry) => (Number(entry[1]) - 4) / metre - 30);
    };
    const [from, to] = edges("85", "40", "S");
    expect(Math.abs((from ?? 0) + 2.68)).toBeLessThan(0.3);
    expect(Math.abs((to ?? 0) - 4.66)).toBeLessThan(0.3);
    const [fromWide, toWide] = edges("85", "40", "W");
    // the wide fan reaches back beside the boat: 4.66 m out at 135° is 3.3 m behind
    expect(Math.abs((fromWide ?? 0) + 3.3)).toBeLessThan(0.3);
    expect(Math.abs((toWide ?? 0) - 4.66)).toBeLessThan(0.3);
    // a slice that does not pass straight down starts ahead of the transducer, as it did
    const [near] = edges("45", "40", "S");
    expect(near ?? 0).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// The height of a beam's picture
// ---------------------------------------------------------------------------

/**
 * The height of a beam's picture as the earlier page and main work it out, from
 * the frame's definition: the water from 0.5 m above the surface to 1.5 m under
 * the bottom or the range, the view from above 2 x the range wide (a Forward
 * beam: at least 2 m to each side), all at `(width - 8) / (2 x range)` pixels to
 * a metre, and 22 and 16 pixels of space.
 */
function earlierHeight(
  mode: BeamMode,
  range: number,
  depth: number,
  zt: number,
  thickness: number,
  width: number,
): number {
  const s = (width - 8) / (2 * range);
  const sideH = Math.ceil((Math.min(depth, range) + 1.5 - (-zt - 0.5)) * s) + 4;
  const ymax = mode === "F" ? Math.max(range * Math.tan(rad(thickness / 2)) * 1.25, 2) : range;
  return sideH + 22 + Math.ceil(2 * ymax * s) + 4 + 16;
}

/**
 * The most a picture `width` pixels wide is high: the view from the side at most
 * 240 + (width - 8) / 2 + 180 + 4, the view from above at most twice the larger
 * of 240 and 1.25 x (width - 8) / 2, plus 4, the 22 and 16 pixels of space, and
 * a pixel for the rounding up of each view. 1,064 at 240, 1,294 at 480.
 */
function mostHeight(width: number): number {
  const half = (width - 8) / 2;
  const side = Math.ceil(240 + half + 180) + 1 + 4;
  const top = Math.ceil(2 * Math.max(240, 1.25 * half)) + 1 + 4;
  return side + 22 + top + 16;
}

describe("the height of a beam's picture", () => {
  /** The most a picture of 240 pixels is high now: 240 + 116 + 180 + 4 and 22 and 484 and 16, and a pixel for the rounding up of each view. */
  const MOST = 1064;
  /** A number as the plain decimal a field takes (no exponent). */
  const plain = (v: number): string => v.toFixed(9).replace(/\.?0+$/, "");
  const fieldsFor = (r: number, dep: number, zt: number, att = 18): RawFields => ({
    atr: plain(r),
    dep: String(dep),
    zt: String(zt),
    att: String(att),
  });

  it("is the earlier height wherever the earlier picture was no higher than the most, for a transducer down to 12,000 m, and a shorter one where it was higher", () => {
    let kept = 0;
    let cut = 0;
    for (const r of [
      0.001, 0.01, 0.05, 0.1, 0.3, 0.5, 0.7, 1, 1.2, 1.5, 2, 3, 5, 10, 30, 100, 300, 1000, 12000,
    ]) {
      for (const zt of [0, 0.5, 1, 5, 12, 40, 100, 500, 12000]) {
        for (const dep of [0.005, 0.5, 3, 10, 100, 12000]) {
          for (const att of [1, 18, 60, 89]) {
            for (const mode of BEAM_MODES) {
              const earlier = earlierHeight(mode, r, dep, zt, att, 240);
              const now = beamHeight(mode, 240, inputFor(fieldsFor(r, dep, zt, att)));
              if (earlier <= MOST) {
                expect(now).toBe(earlier);
                kept += 1;
              } else {
                // cut to the most or within two pixels of it, not far under it (decision of 2026-12-04)
                expect(now).toBeLessThanOrEqual(MOST);
                expect(now).toBeGreaterThanOrEqual(MOST - 2);
                expect(now).toBeLessThan(earlier);
                cut += 1;
              }
            }
          }
        }
      }
    }
    // both kinds are in the grid: pictures that stay, and pictures that were too high
    expect(kept).toBeGreaterThan(5000);
    expect(cut).toBeGreaterThan(5000);
  });

  it("keeps the picture of a transducer that is a few metres down, with the water above it, from a range of 1 m", () => {
    // Forward, a slice of 20 degrees, a depth a little under the bottom of the range: the pictures
    // of 580, 697, 583 and 800 pixels that a cap on the water above the transducer cut to 530, 467, 434 and 721
    for (const [r, dep, zt] of [
      [5, 5.5, 12],
      [10, 10.5, 40],
      [30, 30.5, 100],
      [2, 2.5, 5],
    ] as const) {
      const earlier = earlierHeight("F", r, dep, zt, 20, 240);
      expect(earlier).toBeLessThanOrEqual(MOST);
      expect(beamHeight("F", 240, inputFor(fieldsFor(r, dep, zt, 20)))).toBe(earlier);
    }
  });

  it("is shorter than the earlier height only where that was over the most: a range of 30 m with a transducer 300 m down", () => {
    const earlier = earlierHeight("F", 30, 100, 300, 18, 240);
    expect(earlier).toBeGreaterThan(MOST);
    expect(beamHeight("F", 240, inputFor(fieldsFor(30, 100, 300)))).toBeLessThanOrEqual(MOST);
  });

  it("is bounded for every range the page accepts, a transducer and a depth of up to 12,000 m, and every beam", () => {
    let compared = 0;
    for (const r of [0.000001, 0.001, 0.01, 0.05, 0.1, 0.5, 1, 5, 30, 300, 12000]) {
      for (const zt of [0, 0.5, 5, 100, 12000]) {
        for (const dep of [0.005, 0.5, 10, 12000]) {
          for (const att of [1, 18, 89]) {
            for (const mode of BEAM_MODES) {
              const high = beamHeight(mode, 240, inputFor(fieldsFor(r, dep, zt, att)));
              expect(high).not.toBeNull();
              expect(high).toBeGreaterThan(0);
              expect(high).toBeLessThanOrEqual(MOST);
              compared += 1;
            }
          }
        }
      }
    }
    expect(compared).toBe(11 * 5 * 4 * 3 * 4);
  });

  it("is bounded for the other widths of the picture too, in proportion to the width", () => {
    for (const width of [219, 360, 480]) {
      const high = beamHeight("F", width, inputFor(fieldsFor(0.01, 10, 0.5)));
      // the picture is far over the most at this range, so it is cut to the most for its width
      expect(high).toBeLessThanOrEqual(mostHeight(width));
      expect(high).toBeGreaterThanOrEqual(mostHeight(width) - 2);
    }
  });

  it("is 1,064 pixels for a range of 0.1 m, where the earlier page made it 7,702 (Forward) and 3,294 (the others)", () => {
    const input = inputFor(fieldsFor(0.1, 10, 0.5));
    expect(earlierHeight("F", 0.1, 10, 0.5, 18, 240)).toBe(7702);
    expect(earlierHeight("D", 0.1, 10, 0.5, 18, 240)).toBe(3294);
    for (const mode of BEAM_MODES) expect(beamHeight(mode, 240, input)).toBe(MOST);
  });

  it("has the most for the width of the picture, 1,064 at 240 and 1,294 at 480", () => {
    expect(mostHeight(240)).toBe(MOST);
    expect(mostHeight(480)).toBe(1294);
  });

  it("is the most, and not far under it, for a picture just over the most: Forward, 480 pixels wide, range 20 m, transducer 100 m down", () => {
    // the entry's example: 1,304 pixels before the bound, 358 with the cut of every metre at once
    expect(earlierHeight("F", 20, 0.5, 100, 1, 480)).toBe(1304);
    expect(beamHeight("F", 480, inputFor(fieldsFor(20, 0.5, 100, 1)))).toBe(mostHeight(480));
  });

  it.each([
    [
      "Forward, 480 pixels wide, range 20 m, the transducer from 80 to 120 m down",
      "F",
      480,
      20,
      0.5,
      1,
      80,
      120,
      0.05,
    ],
    [
      "Down, 240 pixels wide, range 1 m, the transducer from 2 to 6 m down",
      "D",
      240,
      1,
      10,
      18,
      2,
      6,
      0.005,
    ],
  ] as const)(
    "has no step as the picture passes the most: %s",
    (_name, mode, width, range, dep, att, from, to, step) => {
      const steps = Math.round((to - from) / step);
      let under = 0;
      let over = 0;
      let before: number | null = null;
      let widest = 0;
      for (let i = 0; i <= steps; i += 1) {
        const zt = from + i * step;
        const earlier = earlierHeight(mode, range, dep, zt, att, width);
        if (earlier <= mostHeight(width)) under += 1;
        else over += 1;
        const now = beamHeight(mode, width, inputFor(fieldsFor(range, dep, zt, att)));
        expect(now).not.toBeNull();
        if (earlier <= mostHeight(width)) expect(now).toBe(earlier);
        if (before !== null && now !== null) widest = Math.max(widest, Math.abs(now - before));
        before = now;
      }
      // the sweep has pictures at or under the most and over it, and no neighbours are far apart
      expect(under).toBeGreaterThan(20);
      expect(over).toBeGreaterThan(20);
      expect(widest).toBeLessThanOrEqual(2);
    },
  );

  it("has no picture while a check of Settings stops the section, and none for the wide beam without two transducers", () => {
    expect(beamHeight("F", 240, inputFor({ atr: "0" }))).toBeNull();
    expect(beamHeight("F", 240, inputFor({ dep: "0" }))).toBeNull();
    expect(beamHeight("W", 240, inputFor({ "at-n": "1" }))).toBeNull();
  });

  it("is the height the canvas is made, and the picture is drawn in it, for a range of 0.1 m and for 0.01 m", () => {
    for (const r of [0.1, 0.01]) {
      const input = inputFor(fieldsFor(r, 10, 0.5));
      const log = beamDrawn("F", input, 240);
      expect(log.find((entry) => entry[0] === "#height")?.[1]).toBe(beamHeight("F", 240, input));
      expect(log.some((entry) => entry[0] === "putImageData")).toBe(true);
    }
  });

  it("draws a picture of a beam with a range of 1 micrometre, the least the page accepts, and one with a transducer 12,000 m down, with no number that is not finite", () => {
    for (const fields of [fieldsFor(0.000001, 10, 0.5), fieldsFor(1, 12000, 12000)]) {
      for (const mode of BEAM_MODES) {
        const log = beamDrawn(mode, inputFor(fields), 240);
        expect(log.find((entry) => entry[0] === "#height")?.[1]).toBeLessThanOrEqual(MOST);
        const numbers = log.flatMap((entry) => entry.slice(1).filter((v) => typeof v === "number"));
        expect(numbers.every((v) => Number.isFinite(v))).toBe(true);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Texts that state what the figure shows (decision of 2026-12-02)
// ---------------------------------------------------------------------------

describe("the line under a beam is the same at every width of the picture", () => {
  /** The widths of a beam's canvas to read the line at: the stand-in, the page's, and odd and wide ones. */
  const WIDTHS = [24, 60, 61, 240, 480, 1000];

  const inputs: [string, RawFields][] = [
    ["the page as it starts", {}],
    ["a thickness of 0.5°", { att: "0.5" }],
    [
      "a forward mount of 90° and a range of 120 m: the footprint reaches both sides of x = 0",
      { atw: "20", atsb: "60", atfa: "90", atr: "120" },
    ],
    [
      "a thickness of 45°, a range of 15 m, a transducer at the surface",
      { att: "45", atr: "15", zt: "0" },
    ],
    ["a fan of 5.5°", { atw: "5.5" }],
    ["a fan of 180° mounted at 0°", { atw: "180", atfa: "0" }],
    ["a range just over the depth", { atr: "10.05" }],
    ["a depth of 3 m and a thickness of 80°", { dep: "3", att: "80" }],
    ["a thickness of 89.9°", { att: "89.9" }],
    ["a narrow fan mounted straight down", { atfa: "90", atw: "2" }],
    ["a long range", { atr: "200", dep: "40" }],
  ];

  it.each(inputs)(
    "%s: the Forward and the Down line are one text at every width, and tell the beam's own footprint",
    (_what, fields) => {
      const input = inputFor(fields);
      for (const mode of ["F", "D"] as const) {
        const texts = WIDTHS.map((width) => beamText(mode, input, width));
        expect(new Set(texts).size).toBe(1);
        expectLineOfFootprint(mode, input, texts[0] ?? "");
      }
    },
  );

  it("writes the Forward line of the page as it starts as the geometry gives it, not as a picture of 60 or 240 pixels reads it", () => {
    const input = inputFor();
    expect(beamText("F", input, 60)).toBe(beamText("F", input, 240));
    expect(beamText("F", input, 240)).toBe(
      "Hits the bottom from 4.1 m behind to 28.3 m ahead, up to 9.4 m wide. Top-view width scaled to fit.",
    );
  });

  it("writes a strip for a thickness of 0.5° at every width, where a picture of 60 or 240 pixels says it does not reach the bottom", () => {
    const input = inputFor({ att: "0.5" });
    for (const width of WIDTHS) {
      expect(beamText("D", input, width)).toMatch(/^Hits the bottom in a strip /);
    }
  });

  it("writes a footprint that has a width at x = 0 as a stretch, not as 0.00 m ahead to 0.00 m ahead", () => {
    const input = inputFor({ atw: "20", atsb: "60", atfa: "90", atr: "120" });
    for (const width of WIDTHS) {
      expect(beamText("F", input, width)).toBe(
        "Hits the bottom from 1.8 m behind to 1.8 m ahead, up to 3.2 m wide. Top-view width scaled to fit.",
      );
    }
  });

  it("says a beam whose range is the depth touches the bottom at one point, straight under the transducer", () => {
    const input = inputFor({ atr: "10", atfa: "90" });
    for (const width of WIDTHS) {
      for (const mode of ["F", "D"] as const) {
        expect(beamText(mode, input, width)).toMatch(
          /^Touches the bottom only at the point straight below the transducer\. Top-view width /,
        );
      }
    }
  });

  it("says a beam does not reach the bottom at every width when its range is under the depth, or its fan points away from it", () => {
    for (const width of WIDTHS) {
      expect(beamText("F", inputFor({ atr: "9.9" }), width)).toBe(
        "Doesn't reach the bottom at this depth and range. Top-view width scaled to fit.",
      );
      expect(beamText("D", inputFor({ atr: "9.9" }), width)).toBe(
        "Doesn't reach the bottom at this depth and range. Top-view width to scale.",
      );
      expect(beamText("F", inputFor({ atfa: "0", atw: "10" }), width)).toBe(
        "Doesn't reach the bottom at this depth and range. Top-view width scaled to fit.",
      );
    }
  });

  it("reads the flat and the wide line at every width too, a thin band included", () => {
    for (const fields of [
      { atsb: "60", att: "0.1" },
      { atsb: "20", att: "0.5" },
      { atsb: "85", att: "1" },
    ]) {
      const input = inputFor(fields);
      for (const mode of ["S", "W"] as const) {
        const texts = WIDTHS.map((width) => beamText(mode, input, width));
        expect(new Set(texts).size).toBe(1);
        expect(texts[0]).toMatch(/^Hits the bottom in a band /);
      }
    }
  });

  it("says the flat and the wide beam do not reach the bottom where the lower edge of the slice meets it beyond the range, at every width", () => {
    const input = inputFor({ atsb: "2", att: "2", atr: "30" });
    for (const width of WIDTHS) {
      for (const mode of ["S", "W"] as const) {
        expect(beamText(mode, input, width)).toBe(
          "Doesn't reach the bottom at this depth and range. Top-view width to scale.",
        );
      }
    }
  });

  it("writes the same in sv-SE, with the page's comma, and in feet on the imperial page", () => {
    const sv = inputFor({}, SV);
    expect(beamText("F", sv, 60)).toBe(
      "Hits the bottom from 4,1 m behind to 28,3 m ahead, up to 9,4 m wide. Top-view width scaled to fit.",
    );
    const feet = { ...inputFor(), fmt: createFormatter("en-US", "imperial") };
    expect(beamText("F", feet, 60)).toBe(beamText("F", feet, 480));
    expect(beamText("F", feet, 60)).toMatch(/ft ahead, up to [\d.]+ ft wide\./);
  });

  it("still draws the picture on the pixel grid of its width", () => {
    const input = inputFor();
    expect(logSum(beamDrawn("F", input, 60))).not.toBe(logSum(beamDrawn("F", input, 61)));
  });
});

describe("the slice picture says what its width is", () => {
  /** The half-height of the far end of the picture's triangle, in pixels, and its label. */
  const drawnOf = (html: string): { half: number; label: string } => {
    const m = /points="[\d.]+,[\d.]+ [\d.]+,([\d.]+) [\d.]+,([\d.]+)"/.exec(html);
    const label = textsOf(html).at(-1) ?? "";
    return { half: (Number(m?.[2]) - Number(m?.[1])) / 2, label };
  };
  /** The picture's reach is 300 pixels, so a slice of `t` degrees is truly 300 tan(t/2) pixels high there. */
  const trueHalf = (t: number): number => 300 * Math.tan(rad(t / 2));
  const thicknesses = [0.1, 1, 13.3, 22, 22.5, 23, 30, 45, 60, 80, 89.9];

  it.each(thicknesses)(
    "a slice of %s°: the label says narrowed where the picture is narrower than the truth, to scale where it is not",
    (t) => {
      for (const system of ["metric", "imperial"] as const) {
        const input = { ...inputFor({ att: String(t) }), fmt: createFormatter("en-US", system) };
        const { half, label } = drawnOf(activeTargetView(input)["slice-svg"]?.html ?? "");
        expect(label).not.toMatch(/exaggerated/);
        if (half < trueHalf(t) - 1e-9) {
          expect(label).toBe("width narrowed to fit");
          expect(half).toBeCloseTo(60, 9);
        } else {
          expect(label).toBe("to scale");
          expect(half).toBeCloseTo(trueHalf(t), 9);
        }
      }
    },
  );

  it("says narrowed for 45° (60 pixels drawn where the truth is 124.3), and to scale up to 22°", () => {
    expect(trueHalf(45)).toBeCloseTo(124.26, 2);
    expect(textsOf(viewOf({ att: "45" })["slice-svg"]?.html ?? "").at(-1)).toBe(
      "width narrowed to fit",
    );
    expect(textsOf(viewOf({ att: "22" })["slice-svg"]?.html ?? "").at(-1)).toBe("to scale");
    expect(textsOf(viewOf({ att: "23" }, SV)["slice-svg"]?.html ?? "").at(-1)).toBe(
      "width narrowed to fit",
    );
  });
});

describe("the wide flat screen names the wide transducer when the fish is not in it", () => {
  const fishNot = (fields: RawFields): string[] =>
    ([CANVAS_FLAT, CANVAS_WIDE] as const).map(
      (id) =>
        logTexts(drawn(id, inputFor({ fx: "-1", ...fields })))
          .at(-1)
          ?.split("@")[0] ?? "",
    );

  it("names Scout on the flat screen and Scout Wide on the wide one", () => {
    expect(fishNot({})).toEqual([
      "fish not in this Scout view",
      "fish not in this Scout Wide view",
    ]);
  });

  it("names the wide transducer a preset gives, not the flat name with a word added", () => {
    expect(fishNot({ "live-p": "at2xl" })).toEqual([
      "fish not in this Scout XL view",
      "fish not in this Scout XL 360 view",
    ]);
  });

  it("holds the same text in the layout the labels are thinned with", () => {
    const input = inputFor({ fx: "-1" });
    expect(flatLayout(360, input, false)?.fish.text).toBe("fish not in this Scout view");
    expect(flatLayout(360, input, true)?.fish.text).toBe("fish not in this Scout Wide view");
  });
});

describe("the distances of a steep slice state what the screen shows past straight down", () => {
  /** The flat results for a mount, a thickness and some fields. */
  const flat = (
    sb: string,
    t: string,
    over: RawFields = {},
  ): Record<string, string | undefined> => {
    const view = viewOf({ atsb: sb, att: t, ...over });
    return Object.fromEntries(
      ["sc-b1", "sc-b2", "sc-z", "sc-x"].map((key) => [key, view[key]?.text]),
    );
  };

  it("starts the bottom at the depth for a slice that passes straight down: 10.0 m, not 10.4 m, at 85° and 40°", () => {
    expect(flat("85", "40")["sc-b1"]).toBe("10.0 m on screen");
    expect(flat("89.9", "89.9")["sc-b1"]).toBe("10.0 m on screen");
    expect(flat("89.5", "20")["sc-b1"]).toBe("10.0 m on screen");
  });

  it("tells the depths and the distances of a mark on the screen from straight down, the deepest point included", () => {
    // depth 50 m, transducer at 0.5 m, a mark 20 m away on the screen: the upper edge at 65° is 18.1 m under the transducer
    // and the slice holds straight down, which is 20 m under it
    const steep = flat("85", "40", { dep: "50", sr: "20" });
    expect(steep["sc-z"]).toBe("18.6 to 20.5 m below the surface");
    expect(steep["sc-x"]).toBe("0.00 to 8.5 m");
  });

  it("writes the bottom starts label and the screens' labels of the steep slice from the depth", () => {
    const input = inputFor({ atsb: "85", att: "40" });
    for (const wide of [false, true]) {
      expect(flatLayout(360, input, wide)?.bottom?.text).toBe("bottom starts 10.0 m");
    }
  });

  it("leaves a slice that does not pass straight down as it was, on a grid of mounts and thicknesses", () => {
    const H = 10;
    const zt = 0.5;
    const sr = 20;
    const f = createFormatter("en-US");
    const reference = (sb: number, t: number): Record<string, string> => {
      const up = rad(sb - t / 2);
      const dn = rad(sb + t / 2);
      const zA = Math.max(0, zt + sr * Math.sin(up));
      const zB = Math.min(H + zt, zt + sr * Math.sin(dn));
      const hA = Math.sqrt(Math.max(sr * sr - (zA - zt) * (zA - zt), 0));
      const hB = Math.sqrt(Math.max(sr * sr - (zB - zt) * (zB - zt), 0));
      const onBottom = zA >= H + zt;
      return {
        "sc-b1": dn > 0 ? `${f.m(H / Math.sin(dn))} on screen` : "never",
        "sc-z": onBottom
          ? "on the bottom (the slice is all bottom here)"
          : `${f.len(zA)} to ${f.m(zB)} below the surface`,
        "sc-x": onBottom
          ? `${f.m(Math.sqrt(Math.max(sr * sr - H * H, 0)))}`
          : `${f.len(Math.min(hA, hB))} to ${f.m(Math.max(hA, hB))}`,
      };
    };
    let rows = 0;
    for (const sb of [0, 5, 10, 30, 45, 60, 70, 80, 85, 89]) {
      for (const t of [1, 5, 20, 40, 60, 80, 89]) {
        if (sb + t / 2 > 90) continue;
        const got = flat(String(sb), String(t));
        const want = reference(sb, t);
        for (const key of ["sc-b1", "sc-z", "sc-x"]) expect(got[key]).toBe(want[key]);
        rows += 1;
      }
    }
    expect(rows).toBeGreaterThan(40);
  });
});
