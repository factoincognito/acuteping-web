/**
 * SideScan (docs/SPEC.md 2.2): the earlier page's lines 297 to 500 and 518 to
 * 585. What the section writes is a `SectionView` by element id
 * (`sideScanView`), and what it draws on the simulated screen goes through an
 * injected `Surface` (`paintSideScan`). Nothing here finds an element, reads a
 * field or a style: the section's own fields and the style are given.
 */
import { hash, mapLive } from "./colour";
import {
  axisNumber,
  blankView,
  dl,
  lengthAsIs,
  marks,
  NO_VALUE,
  niceRangeSS,
  rad,
  scaleEnd,
} from "./format";
import { clipBelow, NO_GAP_UNDER, ssAngles, ssCover, ssRange } from "./geometry";
import {
  checkSettings,
  lengthLimit,
  MAX_LENGTH,
  providerFault,
  type SourceStates,
} from "./settings";
import type {
  ElementPatch,
  Equipment,
  Formatter,
  Names,
  Point,
  SectionLocal,
  SectionView,
  Settings,
  Surface,
  Theme,
  UiState,
} from "./types";

/** The elements `sideScanView` writes, by id. */
export const KEYS = [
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
] as const;

/** The canvas `paintSideScan` draws on, by id. */
export const CANVAS = "sim";

/**
 * The depths, in metres, of the error graph and of the relative-error graph
 * (line 433). The shell builds the chips of both graphs from them.
 */
export const ERR_DEPTHS: readonly number[] = [1, 3, 5, 8, 10];

/**
 * The depth each of `ERR_DEPTHS` stands for in the graphs when the page counts
 * feet: the same chip, a depth that is a whole number of feet near it.
 */
const ERR_DEPTHS_FT: readonly number[] = [3, 10, 15, 25, 35];

/** How the two error graphs are laid out in the unit of each system. */
const ERR_SCALES = {
  metric: {
    xmax: 30,
    xstep: 5,
    pathStep: 0.25,
    pathEnd: 30.0001,
    ystepFor: (highest: number): number => {
      if (highest <= 2) return 0.5;
      return highest <= 5 ? 1 : 2;
    },
    relMinX: 30,
    relRound: 10,
    relTicks: (xmax: number): number => {
      if (xmax <= 40) return 5;
      return xmax <= 100 ? 10 : 20;
    },
    exampleDepth: 10,
    exampleAt: 20,
  },
  imperial: {
    xmax: 100,
    xstep: 20,
    pathStep: 0.8,
    pathEnd: 100.0001,
    ystepFor: (highest: number): number => {
      if (highest <= 6) return 2;
      return highest <= 16 ? 5 : 10;
    },
    relMinX: 100,
    relRound: 50,
    relTicks: (xmax: number): number => {
      if (xmax <= 130) return 20;
      return xmax <= 330 ? 50 : 100;
    },
    exampleDepth: 35,
    exampleAt: 70,
  },
} as const;

/** The depth a chip of the error graphs stands for, in the unit of the page. */
export function errDepthShown(f: Formatter, key: number): number {
  const at = ERR_DEPTHS.indexOf(key);
  return f.system === "imperial" ? (ERR_DEPTHS_FT[at] ?? key) : key;
}

/** The texts of the page around the error graph that name a depth or a distance: its label and its worked example. */
export interface WorkedExample {
  /** What the picture of the graph is for the screen reader's. */
  readonly aria: string;
  /** The line above the example. */
  readonly label: string;
  /** The rows of the example: the term and its value. */
  readonly rows: readonly (readonly [string, string])[];
  /** The same example worked out in the Math section. */
  readonly math: string;
}

/**
 * The worked example of the error graph and the label of its picture, in the
 * unit of the page: a depth of 10 m and an object 20 m out on the screen, or
 * 35 ft and 70 ft, which are the same chip and a whole number of feet.
 */
export function workedExample(f: Formatter): WorkedExample {
  const S = ERR_SCALES[f.system];
  const d = S.exampleDepth;
  const x = S.exampleAt;
  const u = f.unit;
  const t = Math.sqrt(x * x - d * d);
  const e1 = x - t;
  const e2 = t - d;
  const one = (v: number): string => f.num(v, 1);
  const whole = (v: number): string => f.num(v, 0);
  const depths = ERR_DEPTHS.map((key) => whole(errDepthShown(f, key)));
  const last = depths[depths.length - 1];
  const list = `${depths.slice(0, -1).join(", ")} and ${last}`;
  return {
    aria: `Error of both shortcuts versus screen distance for depths ${list} ${u}`,
    label: `How to read it: ${whole(d)} ${u} depth, object ${whole(x)} ${u} out on the screen (marked with dots)`,
    rows: [
      ["x-axis = screen (slant) distance", `${one(x)} ${u}`],
      [`Solid: ${one(x)} − error ${one(e1)}`, `= ${one(t)} ${u}`],
      [`Dashed: (${one(x)} − ${whole(d)}) + error ${one(e2)}`, `= ${one(t)} ${u}`],
      [`True horizontal √(${whole(x)}² − ${whole(d)}²)`, `= ${one(t)} ${u}`],
    ],
    math: `Example, d = ${whole(d)} ${u}, x = ${whole(x)} ${u}: true horizontal √(${whole(x * x)} − ${whole(d * d)}) = ${one(t)} ${u}. Solid error ${whole(x)} − ${one(t)} = ${one(e1)} ${u}, dashed error ${one(t)} − ${whole(d)} = ${one(e2)} ${u}, and ${one(e1)} + ${one(e2)} = ${whole(d)} ${u} = d.`,
  };
}

/** The depth of the relative-error graph when the saved one is none of `ERR_DEPTHS`. */
const REL_DEPTH_FALLBACK = 5;

/** The shares of the true distance the relative-error graph marks and its table lists. */
const REL_SHARES: readonly number[] = [0.1, 0.05, 0.02, 0.01];

/** The values of `ui.ssMode`: the tool for an object on the bottom, and for a suspended one. */
const MODE_BOTTOM = "bottom";
const MODE_SUSPENDED = "susp";

/** The field that aims the narrower fans, and the section's own number fields. */
const FIELD_ALIGN = "ssalign";
const FIELD_READING = "ssR";
const FIELD_SHADOW_START = "s1";
const FIELD_SHADOW_END = "s2";
const FIELD_OBJECT = "ro";
const FIELD_OBJECT_SHADOW = "rs";

/** The custom property that names the font of the page's figures. */
const FONT_DATA = "--font-data";

/** The messages of the section that name no value, word for word as the earlier page has them. */
const textsOf = (unit: string) =>
  ({
    reading: `Enter the distance you read on the screen, 0 ${unit} or more.`,
    shadowEnd: "The shadow end must be farther out than its start.",
    objectRange: `Enter where the object is drawn, more than 0 ${unit}.`,
    objectCloser: "The object must be drawn closer than its shadow.",
    readingFar: `Enter the distance you read on the screen, ${lengthLimit(unit)} or less.`,
    shadowFar: `The shadow end must be ${lengthLimit(unit)} or less.`,
    objectShadowFar: `The shadow must be drawn at ${lengthLimit(unit)} or less.`,
  }) as const;

/** The two sides of the boat, as the sign of the distance across: port, then starboard. */
const SIDES = [-1, 1] as const;

/** The frame of the two graphs, in the units of their pictures. */
const GRAPH = { left: 38, right: 10, top: 10, bottom: 214, width: 340 } as const;

/** The colours of the simulated screen, which are the same in light and dark. */
const SCREEN = {
  background: "#0b0703",
  centreLine: "rgba(255,220,160,0.35)",
  rangeLine: "rgba(255,220,160,0.18)",
  label: "rgba(255,230,190,0.85)",
  depthLineUnder: "rgba(0,0,0,0.75)",
  depthLine: "#4fb8ff",
  depthLabel: "#7fcbff",
  depthLabelUnder: "rgba(0,0,0,0.75)",
  object: "#ffffff",
  objectLabelUnder: "rgba(0,0,0,0.65)",
} as const;

/**
 * What the view reads of a section's input (the `ViewInput` of docs/SPEC.md
 * 3.2, which has these six under the same names).
 */
interface SideScanInput {
  readonly settings: Settings;
  readonly eq: Equipment;
  readonly ui: Pick<UiState, "ssMode" | "ssf" | "relDepth" | "errOn">;
  readonly names: Pick<Names, "side">;
  readonly local: SectionLocal;
  readonly fmt: Formatter;
  /** The state of the source of the depth and the speed: a provider says No data where a typed field says what to fix. */
  readonly sources?: SourceStates;
}

/** What the painter reads of a section's input: as the view, with the style and without the names. */
interface SideScanPaintInput extends Omit<SideScanInput, "names"> {
  readonly theme: Theme;
}

/** A number field of the section's own; a field that is not given, or given as a text, is no number. */
function localNumber(local: SectionLocal, id: string): number {
  const value = local[id];
  return typeof value === "number" ? value : Number.NaN;
}

/** A message in its element, which is hidden when there is none (`showErr`, line 12). */
function shownIn(message: string): ElementPatch {
  return { text: message, hidden: message === "" };
}

/**
 * Where the sketch of a reading puts the transducer (`tx`, `ty`), how many
 * units of the figure a metre is (`s`) and where the bottom is (`yb`), for the
 * depth `H` and the distance `R` in metres. The figures drawn over the sketch
 * (`myth.ts`) stand on the same frame.
 */
export function sketchFrame(
  H: number,
  R: number,
): { readonly tx: number; readonly ty: number; readonly s: number; readonly yb: number } {
  const tx = 24;
  const ty = 22;
  const s = Math.min(276 / Math.max(R, 0.5), 124 / H);
  return { tx, ty, s, yb: ty + H * s };
}

/**
 * The sketch of a reading, seen from behind (`drawSketch`, lines 298 to 323):
 * the depth `H` and the distance `R` read on the screen, in metres. A target at
 * or beyond the depth is drawn on the bottom, a nearer one as the arc it can be
 * anywhere on. Without a depth over 0 or a distance of 0 or more there is no
 * sketch.
 */
function sketch(f: Formatter, H: number, R: number): string {
  if (!(H > 0) || !(R >= 0)) return "";
  const { tx, ty, s, yb } = sketchFrame(H, R);
  let g = "";
  g += '<line x1="8" y1="14" x2="312" y2="14" stroke="var(--water)" stroke-width="1.2"/>';
  g += `<rect x="8" y="${yb}" width="304" height="${Math.max(172 - yb - 22, 6)}" fill="var(--ground)" opacity="0.6"/>`;
  g += `<line x1="8" y1="${yb}" x2="312" y2="${yb}" stroke="var(--muted)" stroke-width="1.2"/>`;
  g += `<line x1="${tx}" y1="${ty + 2}" x2="${tx}" y2="${yb}" stroke="var(--muted)" stroke-width="1" stroke-dasharray="3 3"/>`;
  g += `<text x="${tx + 6}" y="${(ty + yb) / 2 + 4}" font-family="var(--font-data)" font-size="11" fill="var(--muted)">H ${f.len(H)}</text>`;
  if (R >= H) {
    const x = Math.sqrt(R * R - H * H);
    const px = tx + x * s;
    g += `<line x1="${tx}" y1="${ty}" x2="${px}" y2="${yb}" stroke="var(--accent)" stroke-width="2"/>`;
    g += `<line x1="${tx}" y1="${yb + 10}" x2="${px}" y2="${yb + 10}" stroke="var(--fg)" stroke-width="1"/>`;
    g += `<circle cx="${px}" cy="${yb}" r="4.5" fill="var(--accent)" stroke="var(--surface)" stroke-width="2"/>`;
    const lx = Math.min(Math.max((tx + px) / 2, 60), 260);
    g += `<text x="${lx}" y="${yb + 24}" text-anchor="middle" font-family="var(--font-data)" font-size="11" fill="var(--fg)">horizontal ${f.m(x)}</text>`;
    const mx = (tx + px) / 2 + 6;
    const my = (ty + yb) / 2 - 6;
    g += `<text x="${Math.min(mx, 250)}" y="${Math.max(my, 30)}" font-family="var(--font-data)" font-size="11" fill="var(--accent)">screen ${f.m(R)}</text>`;
  } else {
    const r = R * s;
    g += `<path d="M ${tx + r} ${ty} A ${r} ${r} 0 0 1 ${tx} ${ty + r}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-dasharray="5 4"/>`;
    g += `<text x="${Math.min(tx + r + 8, 170)}" y="${Math.min(ty + r * 0.7 + 4, yb - 8)}" font-family="var(--font-data)" font-size="11" fill="var(--accent)">could be anywhere on this arc</text>`;
  }
  g += `<circle cx="${tx}" cy="${ty}" r="4" fill="var(--fg)"/>`;
  return g;
}

/** What the reading writes while its message shows: no heading, a dash for each result, the notes hidden. */
const READING_BLANK = blankView({
  clear: ["out-label"],
  dash: ["out-x", "c1", "c2"],
  hide: ["out-note", "compare"],
});

/**
 * The reading of a distance on the screen (`ssReading`, lines 324 to 340):
 * where on the bottom a target at that distance is, or that it is in the water
 * column. Reads the field `ssR`. With a distance that is no number, or under 0,
 * the message is shown, the sketch is empty, the label has no text and every
 * result is a dash or hidden (`READING_BLANK`).
 */
function readingView(f: Formatter, H: number, local: SectionLocal): SectionView {
  const R = localNumber(local, FIELD_READING);
  const okR = R >= 0 && R <= MAX_LENGTH;
  const view: Record<string, ElementPatch> = {
    "ssR-err": shownIn(okR ? "" : textsOf(f.unit)[R > MAX_LENGTH ? "readingFar" : "reading"]),
    sketch: { html: sketch(f, H, okR ? R : Number.NaN) },
  };
  if (okR && R >= H) {
    const x = Math.sqrt(R * R - H * H);
    view["out-label"] = { text: "Horizontal distance to target on the bottom" };
    view["out-x"] = { text: `${f.m(x)}` };
    view["out-note"] = { hidden: true };
    view.compare = { hidden: false };
    view.c1 = { text: `${f.m(R)} (${f.len(R - x)} too far)` };
    view.c2 = { text: `${f.m(R - H)} (${f.len(x - (R - H))} too short)` };
  } else if (okR) {
    view["out-label"] = { text: "Target is inside the water column band" };
    view["out-x"] = { text: NO_VALUE };
    view["out-note"] = {
      text: 'It is closer than the bottom, so on a flat bottom it is off the bottom. Its depth and position can only be found from its shadow. Use "Suspended object" below.',
      hidden: false,
    };
    view.compare = { hidden: true };
  } else Object.assign(view, READING_BLANK);
  return view;
}

/**
 * The two shadow tools (`ssShadow`, lines 341 to 353): the height of an object
 * on the bottom from where its shadow starts and ends, and the depth of a
 * suspended object from where it and its shadow are drawn. Reads the fields
 * `s1`, `s2`, `ro` and `rs`. A tool whose values fail shows its message and
 * hides its results, which keep what they had.
 */
function shadowView(f: Formatter, H: number, local: SectionLocal): SectionView {
  const view: Record<string, ElementPatch> = {};
  const s1 = localNumber(local, FIELD_SHADOW_START);
  const s2 = localNumber(local, FIELD_SHADOW_END);
  let bErr = "";
  if (!(s1 >= H)) {
    bErr = `The shadow start must be at or beyond the depth (${f.m(H)}). A shadow always falls on the bottom.`;
  } else if (!(s2 > s1)) bErr = textsOf(f.unit).shadowEnd;
  else if (s2 > MAX_LENGTH) bErr = textsOf(f.unit).shadowFar;
  view["b-err"] = shownIn(bErr);
  view["b-res"] = { hidden: bErr !== "" };
  if (bErr === "") {
    const x1 = Math.sqrt(s1 * s1 - H * H);
    const x2 = Math.sqrt(s2 * s2 - H * H);
    view["b-h"] = { text: `${f.m((H * (x2 - x1)) / x2)}` };
    view["b-x"] = { text: `${f.m(x1)}` };
  }
  const ro = localNumber(local, FIELD_OBJECT);
  const rs = localNumber(local, FIELD_OBJECT_SHADOW);
  let sErr = "";
  if (!(ro > 0)) sErr = textsOf(f.unit).objectRange;
  else if (!(rs >= H)) {
    sErr = `The shadow must be at or beyond the depth (${f.m(H)}). A shadow always falls on the bottom.`;
  } else if (!(ro < rs)) sErr = textsOf(f.unit).objectCloser;
  else if (rs > MAX_LENGTH) sErr = textsOf(f.unit).objectShadowFar;
  view["s-err"] = shownIn(sErr);
  view["s-res"] = { hidden: sErr !== "" };
  if (sErr === "") {
    const d = (H * ro) / rs;
    view["s-d"] = { text: `${f.m(d)}` };
    view["s-a"] = { text: `${f.m(H - d)}` };
    view["s-x"] = { text: `${f.m((ro * Math.sqrt(rs * rs - H * H)) / rs)}` };
  }
  return view;
}

/** The object the simulated screen shows: one on the bottom with its shadow, or a suspended one. */
type SimObject =
  | {
      readonly kind: "bottom";
      /** Where its shadow starts and ends on the screen, in metres. */
      readonly s1: number;
      readonly s2: number;
      /** Its height, in metres. */
      readonly h: number;
      /** The distance the screen has to reach, in metres. */
      readonly far: number;
    }
  | {
      readonly kind: "susp";
      /** Where it and its shadow are drawn on the screen, in metres. */
      readonly ro: number;
      readonly rs: number;
      readonly far: number;
    };

/**
 * The object of the simulated screen (`drawSim`, lines 358 to 365): the one of
 * the tool that is chosen, or none while that tool's values fail. Any choice
 * but the bottom tool is taken for the suspended one, as the earlier page does.
 */
function simObject(mode: string, H: number, local: SectionLocal): SimObject | null {
  if (mode === MODE_BOTTOM) {
    const s1 = localNumber(local, FIELD_SHADOW_START);
    const s2 = localNumber(local, FIELD_SHADOW_END);
    if (s1 >= H && s2 > s1 && s2 <= MAX_LENGTH) {
      const x1 = Math.sqrt(s1 * s1 - H * H);
      const x2 = Math.sqrt(s2 * s2 - H * H);
      return { kind: "bottom", s1, s2, h: (H * (x2 - x1)) / x2, far: s2 };
    }
    return null;
  }
  const ro = localNumber(local, FIELD_OBJECT);
  const rs = localNumber(local, FIELD_OBJECT_SHADOW);
  return ro > 0 && rs >= H && ro < rs && rs <= MAX_LENGTH
    ? { kind: "susp", ro, rs, far: rs + 1 }
    : null;
}

/** The range of the simulated screen to each side, in metres (line 366). */
function simRange(f: Formatter, H: number, obj: SimObject | null): number {
  return f.metres(niceRangeSS(f.shown(Math.max(H * 1.4, obj ? obj.far * 1.25 : H * 2.5))));
}

/**
 * The factor the top view's fans are drawn thicker by, as it is (decision of
 * 2026-12-02): the earlier lines wrote it to a whole number, so that a factor
 * from 1.05 to 1.5 read "1". A factor that rounds to a whole number at a tenth
 * is written whole; any other to a tenth, in the page's number format.
 */
function factorAsIs(f: Formatter, ex: number): string {
  return f.num(ex, Number.isInteger(Math.round(ex * 10) / 10) ? 0 : 1);
}

/** The distance between two marks of a picture that reaches `range` metres. */
function markStep(f: Formatter, range: number): number {
  if (f.system === "imperial") {
    if (range <= 65) return 20;
    return range <= 200 ? 50 : 100;
  }
  if (range <= 20) return 5;
  return range <= 60 ? 10 : 25;
}

/**
 * What stands under the simulated screen (`drawSim`, lines 415 to 430): the
 * values of the object it shows and the line that says what is seen. Without
 * an object the values are hidden and keep what they had.
 */
function simView(f: Formatter, H: number, mode: string, local: SectionLocal): SectionView {
  const obj = simObject(mode, H, local);
  const range = simRange(f, H, obj);
  if (!obj) {
    return {
      "sim-vals": { hidden: true },
      "sim-cap": {
        text: `Fix the shadow values above to place the object. Range ${lengthAsIs(f, range)} per side.`,
      },
    };
  }
  const depth: [string, string] = ["Depth under transducer (H)", `${f.m(H)}`];
  if (obj.kind === "bottom") {
    return {
      "sim-vals": {
        html: dl([
          depth,
          ["Screen distance to object (slant)", `${f.m(obj.s1)}`],
          ["True horizontal distance", `${f.m(Math.sqrt(obj.s1 * obj.s1 - H * H))}`],
          ["Object depth (on the bottom)", `${f.m(H)}`],
          ["Object height", `${f.m(obj.h)}`],
          ["Shadow ends on screen at", `${f.m(obj.s2)}`],
        ]),
        hidden: false,
      },
      "sim-cap": {
        text: `Object on the bottom, about ${f.m(obj.h)} tall, starboard side, passed and now halfway down. Range ${lengthAsIs(f, range)} per side.`,
      },
    };
  }
  const dd = (H * obj.ro) / obj.rs;
  return {
    "sim-vals": {
      html: dl([
        depth,
        ["Screen distance to object (slant)", `${f.m(obj.ro)}`],
        [
          "True horizontal distance",
          `${f.m((obj.ro * Math.sqrt(obj.rs * obj.rs - H * H)) / obj.rs)}`,
        ],
        ["Object depth below transducer", `${f.m(dd)}`],
        ["Height above bottom", `${f.m(H - dd)}`],
        ["Shadow on screen at", `${f.m(obj.rs)}`],
      ]),
      hidden: false,
    },
    "sim-cap": {
      text: `Suspended object ${f.m((H * obj.ro) / obj.rs)} below the transducer, starboard side, passed and now halfway down. Range ${lengthAsIs(f, range)} per side.`,
    },
  };
}

/**
 * How strongly one pixel of the simulated screen echoes, from 0 to 1 (lines
 * 370 to 388): dark water column out to the depth `H`, a bright edge where the
 * bottom starts, then bottom that fades with the distance `r`; and on the
 * starboard side the object with its shadow. `px` and `y` are the pixel, `cx`
 * and `oy` the pixel the object is centred on, `mpp` the metres to a pixel.
 */
function echo(
  px: number,
  y: number,
  r: number,
  H: number,
  edgeW: number,
  obj: SimObject | null,
  cx: number,
  oy: number,
  mpp: number,
): number {
  const n1 = hash(px, y);
  const n2 = hash(px >> 2, y >> 2);
  let I: number;
  if (r < H) I = 0.03 + 0.05 * n1 + (r < H * 0.15 ? 0.08 * n2 : 0);
  else {
    const n3 = hash(px >> 4, (y >> 3) + 999);
    const fall = Math.min(1, 1.15 * Math.sqrt(H / r));
    I = (0.28 + 0.3 * n1 + 0.18 * n2 + 0.14 * n3) * fall;
    if (r - H < edgeW) I = Math.max(I, 0.85 + 0.1 * n1);
  }
  if (!obj || px < cx) return I;
  const dy = y - oy;
  if (obj.kind === "bottom") {
    const half = Math.max(1.5 / mpp, 4);
    if (Math.abs(dy) < half) {
      const f = Math.sqrt(1 - (dy / half) * (dy / half));
      const face = (Math.min(obj.h, 2) * 0.5 + 0.3) * (0.6 + 0.4 * f);
      const shEnd = obj.s1 + (obj.s2 - obj.s1) * f;
      if (r >= obj.s1 - face && r < obj.s1) I = Math.max(I, 0.8 + 0.2 * n1);
      else if (r >= obj.s1 && r < shEnd) I = 0.02 + 0.03 * n1;
    }
    return I;
  }
  const bh = Math.max(0.35 / mpp, 2);
  if (Math.abs(dy) < bh && Math.abs(r - obj.ro) < Math.max(0.3, mpp * 1.5)) I = 0.95;
  const k = obj.rs / obj.ro;
  const shh = bh * k;
  if (Math.abs(dy) < shh && r >= obj.rs && r < obj.rs + Math.max(0.5 * k * 0.6, mpp * 2)) {
    I = 0.02 + 0.03 * n1;
  }
  return I;
}

/**
 * The simulated screen (`drawSim`, lines 354 to 421): a side imaging picture of
 * a flat bottom at the depth of Settings, with the object of the chosen tool on
 * the starboard side, the range marks, the depth lines and the measure to the
 * object. Draws on the canvas `CANVAS`, at the size it has. Reads of `settings`
 * what the checks of Settings read and `dep`; of `eq` the flags `ss`, `2d`,
 * `ds` and `at`; of `ui` the tool `ssMode`; of `local` the fields `s1`, `s2`,
 * `ro` and `rs`; of `theme` the font `--font-data`; and `fmt`. While the depth
 * of Settings fails its check nothing is drawn and the canvas is cleared.
 */
export function paintSideScan(surface: Surface, input: SideScanPaintInput): void {
  const { settings: a, ui, local, fmt: f } = input;
  if (checkSettings(a, input.eq).dep) {
    surface.ctx.clearRect(0, 0, surface.width, surface.height);
    return;
  }
  const H = a.dep;
  const ctx = surface.ctx;
  const W = surface.width;
  const Ht = surface.height;
  const cx = W / 2;
  const oy = Math.round(Ht / 2);
  const font = input.theme.colours[FONT_DATA] ?? "";
  ctx.fillStyle = SCREEN.background;
  ctx.fillRect(0, 0, W, Ht);
  const obj = simObject(ui.ssMode, H, local);
  const range = simRange(f, H, obj);
  const mpp = range / cx;
  const img = ctx.createImageData(W, Ht);
  const d = img.data;
  const edgeW = Math.max(mpp * 1.5, range * 0.01);
  for (let y = 0; y < Ht; y++) {
    for (let px = 0; px < W; px++) {
      const r = Math.abs(px + 0.5 - cx) * mpp;
      const c = mapLive(echo(px, y, r, H, edgeW, obj, cx, oy, mpp));
      const o = (y * W + px) * 4;
      d[o] = c[0];
      d[o + 1] = c[1];
      d[o + 2] = c[2];
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  ctx.strokeStyle = SCREEN.centreLine;
  ctx.setLineDash([4, 5]);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx, 0);
  ctx.lineTo(cx, Ht);
  ctx.stroke();
  const shownRange = scaleEnd(f, range);
  const step = markStep(f, shownRange);
  ctx.font = `11px ${font}`;
  ctx.fillStyle = SCREEN.label;
  ctx.textAlign = "center";
  ctx.strokeStyle = SCREEN.rangeLine;
  ctx.setLineDash([2, 6]);
  for (const { value, at } of marks(f, step, shownRange, step, false)) {
    for (const x of [cx - at / mpp, cx + at / mpp]) {
      ctx.beginPath();
      ctx.moveTo(x, 14);
      ctx.lineTo(x, Ht);
      ctx.stroke();
    }
    ctx.fillText(String(value), cx + at / mpp, 11);
    ctx.fillText(String(value), cx - at / mpp, 11);
  }
  ctx.setLineDash([]);
  ctx.fillStyle = SCREEN.label;
  ctx.textAlign = "left";
  ctx.fillText("Port", 4, Ht - 6);
  ctx.textAlign = "right";
  ctx.fillText(`Stbd ${lengthAsIs(f, range)}`, W - 4, Ht - 6);
  ctx.font = `12px ${font}`;
  for (const hx of [cx - H / mpp, cx + H / mpp]) {
    ctx.setLineDash([]);
    ctx.lineWidth = 4;
    ctx.strokeStyle = SCREEN.depthLineUnder;
    ctx.beginPath();
    ctx.moveTo(hx, 16);
    ctx.lineTo(hx, Ht - 18);
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = SCREEN.depthLine;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(hx, 16);
    ctx.lineTo(hx, Ht - 18);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  const hl = `depth H ${f.m(H)}`;
  const hw = ctx.measureText(hl).width;
  const hx2 = cx + H / mpp;
  ctx.fillStyle = SCREEN.depthLabelUnder;
  ctx.fillRect(hx2 - hw - 12, 22, hw + 8, 17);
  ctx.fillStyle = SCREEN.depthLabel;
  ctx.textAlign = "right";
  ctx.fillText(hl, hx2 - 8, 35);
  if (!obj) return;
  const rObj = obj.kind === "bottom" ? obj.s1 : obj.ro;
  const ex = cx + rObj / mpp;
  const by = oy - 46;
  ctx.strokeStyle = SCREEN.object;
  ctx.fillStyle = SCREEN.object;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx, by);
  ctx.lineTo(ex, by);
  ctx.moveTo(cx, by - 5);
  ctx.lineTo(cx, by + 5);
  ctx.moveTo(ex, by - 5);
  ctx.lineTo(ex, by + 5);
  ctx.moveTo(ex, by + 5);
  ctx.lineTo(ex, oy - 12);
  ctx.stroke();
  const lab = `screen ${f.m(rObj)}`;
  const tw = ctx.measureText(lab).width;
  const lx = Math.min(Math.max((cx + ex) / 2, cx + tw / 2 + 4), W - tw / 2 - 4);
  ctx.fillStyle = SCREEN.objectLabelUnder;
  ctx.fillRect(lx - tw / 2 - 4, by - 20, tw + 8, 16);
  ctx.fillStyle = SCREEN.object;
  ctx.textAlign = "center";
  ctx.fillText(lab, lx, by - 8);
}

/** The line under both graphs that says what their distances are. */
function graphCaption(f: Formatter): string {
  const { left, right, bottom, width } = GRAPH;
  return `<text x="${(left + width - right) / 2}" y="${bottom + 32}" text-anchor="middle" font-size="11" fill="var(--muted)">Distance on screen (${f.unit})</text>`;
}

/**
 * The error graph (`drawErr`, lines 434 to 463): for each depth that is ticked,
 * by how many metres the distance on the screen is too far (solid) and the
 * distance less the depth too short (dashed), out to 30 m on the screen; and
 * for 10 m the two marks at 20 m. `errOn` is the saved choice of depths, by
 * depth. The numbers of the graph, the two marks included, are written by the
 * page's formatter, with its decimal separator and its digits.
 */
function errGraph(f: Formatter, errOn: Readonly<Record<string, boolean>>): string {
  const { left: L, right: Rm, top: T, bottom: B, width: Wd } = GRAPH;
  const S = ERR_SCALES[f.system];
  const vis = ERR_DEPTHS.filter((h) => errOn[h]).map((h) => errDepthShown(f, h));
  const highest = vis.length ? Math.max(...vis) : 1;
  const ystep = S.ystepFor(highest);
  const ymax = Math.ceil(highest / ystep) * ystep;
  const X = (v: number): number => L + (v / S.xmax) * (Wd - L - Rm);
  const Y = (v: number): number => B - (v / ymax) * (B - T);
  let g = "";
  for (let yv = 0; yv <= ymax + 1e-9; yv += ystep) {
    g += `<line x1="${L}" x2="${Wd - Rm}" y1="${Y(yv)}" y2="${Y(yv)}" stroke="var(--line)" stroke-width="${yv === 0 ? 1.2 : 0.6}"/>`;
    g += `<text x="${L - 6}" y="${Y(yv) + 4}" text-anchor="end" font-family="var(--font-data)" font-size="11" fill="var(--muted)">${axisNumber(f, yv, ystep)}</text>`;
  }
  for (let xv = 0; xv <= S.xmax; xv += S.xstep) {
    g += `<text x="${X(xv)}" y="${B + 16}" text-anchor="middle" font-family="var(--font-data)" font-size="11" fill="var(--muted)">${axisNumber(f, xv, S.xstep)}</text>`;
  }
  g += graphCaption(f);
  g += `<text x="4" y="${T + 2}" font-size="11" fill="var(--muted)" dominant-baseline="hanging">${f.unit}</text>`;
  for (const [i, key] of ERR_DEPTHS.entries()) {
    if (!errOn[key]) continue;
    const H = errDepthShown(f, key);
    let a = "";
    let b = "";
    for (let R = H; R <= S.pathEnd; R += S.pathStep) {
      const t = Math.sqrt(Math.max(R * R - H * H, 0));
      a += `${a ? "L" : "M"}${X(R).toFixed(1)} ${Y(R - t).toFixed(1)}`;
      b += `${b ? "L" : "M"}${X(R).toFixed(1)} ${Y(t - (R - H)).toFixed(1)}`;
    }
    const c = `var(--s${i + 1})`;
    g += `<path d="${a}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round"/>`;
    g += `<path d="${b}" fill="none" stroke="${c}" stroke-width="2" stroke-dasharray="6 4" stroke-linejoin="round"/>`;
  }
  if (errOn[10]) {
    const at = S.exampleAt;
    const t20 = Math.sqrt(at * at - S.exampleDepth * S.exampleDepth);
    const e1 = at - t20;
    const e2 = t20 - S.exampleDepth;
    g += `<line x1="${X(at)}" x2="${X(at)}" y1="${T}" y2="${B}" stroke="var(--muted)" stroke-width="0.8" stroke-dasharray="2 3"/>`;
    for (const e of [e1, e2]) {
      g += `<circle cx="${X(at)}" cy="${Y(e)}" r="4.5" fill="var(--s5)" stroke="var(--surface)" stroke-width="2"/>`;
    }
    g += `<text x="${X(at) + 7}" y="${Y(e1) - 6}" font-family="var(--font-data)" font-size="11" fill="var(--fg)">${f.num(e1, 1)}</text>`;
    g += `<text x="${X(at) + 7}" y="${Y(e2) - 6}" font-family="var(--font-data)" font-size="11" fill="var(--fg)">${f.num(e2, 1)}</text>`;
  }
  return g;
}

/**
 * By what share of the true horizontal distance the distance `x` on the screen
 * is too far, at the depth `d` (line 464). Infinity at the depth itself, NaN
 * nearer than the depth.
 */
export function relSolid(x: number, d: number): number {
  const h = Math.sqrt(x * x - d * d);
  return (x - h) / h;
}

/**
 * By what share of the true horizontal distance the distance `x` on the screen
 * less the depth `d` is too short (line 465). NaN at the depth and nearer.
 */
export function relDash(x: number, d: number): number {
  const h = Math.sqrt(x * x - d * d);
  return (h - (x - d)) / h;
}

/**
 * The distance on the screen from which `relSolid` is under the share `p`, at
 * the depth `d` (line 466). Infinity for a share of 0.
 */
export function solidAt(p: number, d: number): number {
  return d / Math.sqrt(1 - 1 / ((1 + p) * (1 + p)));
}

/** The number of times `dashAt` halves the stretch it searches. */
const DASH_AT_STEPS = 200;

/**
 * The distance on the screen from which `relDash` is under the share `p`, at
 * the depth `d` (line 467), searched between just beyond the depth and a
 * million depths. A share that is never reached gives the far end, one that is
 * always passed, or no number, the near end.
 */
export function dashAt(p: number, d: number): number {
  let lo = d * 1.0000001;
  let hi = d * 1e6;
  for (let i = 0; i < DASH_AT_STEPS; i++) {
    const m = Math.sqrt(lo * hi);
    if (relDash(m, d) > p) lo = m;
    else hi = m;
  }
  return hi;
}

/**
 * The relative-error graph and its table (`drawRel`, lines 469 to 499), for
 * one depth: both errors as a share of the true distance, the distances from
 * which the solid one is under each of `REL_SHARES`, and those distances for
 * both in the table. `relDepth` is the saved depth as the saved state holds it;
 * one that is none of `ERR_DEPTHS` is taken for `REL_DEPTH_FALLBACK`. The
 * numbers of the graph, the percentages of its axis and of its marks included,
 * are written by the page's formatter, with its digits.
 */
function relView(relDepth: unknown, f: Formatter): SectionView {
  const { left: L, right: Rm, top: T, bottom: B, width: Wd } = GRAPH;
  const ymax = 20;
  const S = ERR_SCALES[f.system];
  const saved = Number(relDepth);
  const key = ERR_DEPTHS.includes(saved) ? saved : REL_DEPTH_FALLBACK;
  const d = errDepthShown(f, key);
  const xmax = Math.max(S.relMinX, Math.ceil((solidAt(0.01, d) * 1.15) / S.relRound) * S.relRound);
  const X = (v: number): number => L + (v / xmax) * (Wd - L - Rm);
  const Y = (v: number): number => B - (Math.min(v, ymax) / ymax) * (B - T);
  let g = "";
  for (const yv of [0, 5, 10, 15, 20]) {
    g += `<line x1="${L}" x2="${Wd - Rm}" y1="${Y(yv)}" y2="${Y(yv)}" stroke="var(--line)" stroke-width="${yv === 0 ? 1.2 : 0.6}"/>`;
    g += `<text x="${L - 6}" y="${Y(yv) + 4}" text-anchor="end" font-family="var(--font-data)" font-size="11" fill="var(--muted)">${axisNumber(f, yv, 5)}%</text>`;
  }
  const xs = S.relTicks(xmax);
  for (let xv = 0; xv <= xmax; xv += xs) {
    g += `<text x="${X(xv)}" y="${B + 16}" text-anchor="middle" font-family="var(--font-data)" font-size="11" fill="var(--muted)">${axisNumber(f, xv, xs)}</text>`;
  }
  g += graphCaption(f);
  const col = `var(--s${ERR_DEPTHS.indexOf(key) + 1})`;
  for (const [i, p] of REL_SHARES.entries()) {
    const xc = solidAt(p, d);
    g += `<line x1="${X(xc)}" x2="${X(xc)}" y1="${T}" y2="${B}" stroke="var(--muted)" stroke-width="0.8" stroke-dasharray="2 3"/>`;
    g += `<line x1="${L}" x2="${Wd - Rm}" y1="${Y(p * 100)}" y2="${Y(p * 100)}" stroke="var(--muted)" stroke-width="0.6" stroke-dasharray="2 3"/>`;
    g += `<circle cx="${X(xc)}" cy="${Y(p * 100)}" r="4" fill="${col}" stroke="var(--surface)" stroke-width="2"/>`;
    g += `<text x="${X(xc) + 5}" y="${T + 12 + i * 14}" font-family="var(--font-data)" font-size="11" fill="var(--fg)">${f.num(Math.round(p * 100), 0)}%</text>`;
  }
  let a = "";
  let b = "";
  for (let k = 1; k <= 300; k++) {
    const x = d + (xmax - d) * (k / 300) ** 1.6;
    const ya = relSolid(x, d) * 100;
    const yb = relDash(x, d) * 100;
    if (ya <= ymax) a += `${a ? "L" : "M"}${X(x).toFixed(1)} ${Y(ya).toFixed(1)}`;
    if (yb <= ymax) b += `${b ? "L" : "M"}${X(x).toFixed(1)} ${Y(yb).toFixed(1)}`;
  }
  g += `<path d="${b}" fill="none" stroke="${col}" stroke-width="2" stroke-dasharray="6 4"/>`;
  g += `<path d="${a}" fill="none" stroke="${col}" stroke-width="2"/>`;
  const table =
    `<div><dt>Depth ${f.m(f.metres(d))}</dt><dd>screen distance</dd></div>` +
    REL_SHARES.map(
      (p) =>
        `<div><dt>Under ${f.num(Math.round(p * 100), 0)}% from</dt><dd>solid ${f.dist(f.metres(solidAt(p, d)))} · dashed ${f.dist(f.metres(dashAt(p, d)))}</dd></div>`,
    ).join("");
  return { "rel-svg": { html: g }, "rel-tab": { html: table } };
}

/** The corners of an outline as the `points` of a polygon, each to one decimal. */
const points = (outline: readonly Point[]): string =>
  outline.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");

/**
 * The beam of the chosen frequency (`ssBeam`, lines 518 to 574): the two fans
 * seen from behind, with the bottom they cover; the same from above; and the
 * list of what is drawn. Reads of `a` the depth `dep`, the range `ssr`, the
 * upper edge `sso`, the thickness `sst`, the list `side` and its widest fan
 * `swmax`; `ssf` is the saved choice of frequency, and `align` the field
 * `ssalign`, or undefined on a page without it. A choice that names no
 * frequency of the list is the first. Throws a TypeError when the list is
 * empty, where the earlier page fails in the same way.
 */
function beamView(f: Formatter, a: Settings, ssf: unknown, align: string | undefined): SectionView {
  const H = a.dep;
  const fi = Number(ssf) || 0;
  const fc = a.side[fi] ?? a.side[0];
  if (!fc) throw new TypeError("the transducer has no side frequency to draw");
  const R = ssRange(a, fc.r);
  const kf = fc.a / a.swmax;
  const { aOut, aIn } = ssAngles(kf, a.sso, a.swmax, align);
  const t = a.sst * kf;
  const xIn = H / Math.tan(aIn);
  // A range equal to the depth reaches the bottom at the one point under the
  // boat (a reach of 0), as the reading of a screen distance and the ground
  // line of the picture have it; the earlier lines gave NaN there.
  const reach = R >= H ? Math.sqrt(R * R - H * H) : Number.NaN;
  const xOutGeom = aOut > 0 ? H / Math.tan(aOut) : Number.POSITIVE_INFINITY;
  const xOut = Number.isNaN(reach) ? Number.NaN : Math.min(reach, xOutGeom);
  // Fans that reach straight down cover the point under the boat, so a reach
  // of 0 covers a strip 0 wide; a fan with a gap under the boat covers nothing.
  const hitsBottom = !Number.isNaN(xOut) && (xOut > xIn || (xIn < NO_GAP_UNDER && xOut >= 0));
  const Xmax = R * Math.cos(aOut);
  const L = 170;
  const s = 160 / Math.max(Xmax, 1);
  const top = 18;
  const zMax = Math.min(H, R);
  const hB = Math.ceil(top + zMax * s + 44);
  let g = "";
  g += `<line x1="4" x2="336" y1="${top}" y2="${top}" stroke="var(--water)" stroke-width="1.2"/>`;
  if (H <= R) {
    g += `<rect x="4" y="${top + H * s}" width="332" height="10" fill="var(--ground)" opacity="0.6"/>`;
  }
  for (const sd of SIDES) {
    const poly: Point[] = [[0, 0]];
    for (let k = 0; k <= 40; k++) {
      const an = aOut + ((aIn - aOut) * k) / 40;
      poly.push([sd * R * Math.cos(an), R * Math.sin(an)]);
    }
    const c = clipBelow(poly, H);
    g += `<polygon points="${c.map((pt) => `${(L + pt[0] * s).toFixed(1)},${(top + pt[1] * s).toFixed(1)}`).join(" ")}" fill="var(--s1)" fill-opacity="0.2" stroke="var(--s1)" stroke-width="1.2"/>`;
    if (hitsBottom) {
      g += `<line x1="${L + sd * xIn * s}" x2="${L + sd * xOut * s}" y1="${top + H * s}" y2="${top + H * s}" stroke="var(--accent)" stroke-width="5"/>`;
    }
  }
  if (H <= R) {
    g += `<line x1="4" x2="336" y1="${top + H * s}" y2="${top + H * s}" stroke="var(--muted)" stroke-width="1.2"/>`;
  }
  g += `<circle cx="${L}" cy="${top}" r="4" fill="var(--fg)"/>`;
  g +=
    '<text x="8" y="12" font-size="11" fill="var(--muted)">port</text><text x="332" y="12" text-anchor="end" font-size="11" fill="var(--muted)">starboard</text>';
  if (hitsBottom) {
    if (xIn >= NO_GAP_UNDER) {
      g += `<text x="${L}" y="${top + H * s + 24}" text-anchor="middle" font-family="var(--font-data)" font-size="11" fill="var(--fg)">gap ${f.m(2 * xIn)}</text>`;
    }
    g += `<text x="${L + ((xIn + xOut) / 2) * s}" y="${top + H * s + 38}" text-anchor="middle" font-family="var(--font-data)" font-size="11" fill="var(--fg)">${xIn < NO_GAP_UNDER ? "0" : f.len(xIn)}–${f.m(xOut)}</text>`;
  }

  const ex = Math.max(1, 26 / (R * Math.tan(rad(t / 2)) * s));
  const cyT = 70;
  let gt = "";
  gt +=
    '<rect x="4" y="36" width="332" height="68" rx="6" fill="var(--water)" fill-opacity="0.08"/>';
  for (const sd of SIDES) {
    const n = 40;
    const xWaterEnd = hitsBottom ? Math.min(xOut, Xmax) : Xmax;
    const halfW = (x: number): number => {
      const sl = Math.hypot(x, Math.min(H, x * Math.tan(aIn)));
      return sl * Math.tan(rad(t / 2)) * s * ex;
    };
    const upper: Point[] = [];
    const lower: Point[] = [];
    for (let k = 0; k <= n; k++) {
      const x = (xWaterEnd * k) / n;
      const hw = halfW(x);
      upper.push([L + sd * x * s, cyT - hw]);
      lower.unshift([L + sd * x * s, cyT + hw]);
    }
    gt += `<polygon points="${points(upper.concat(lower))}" fill="var(--s1)" fill-opacity="0.2" stroke="var(--s1)" stroke-width="1"/>`;
    if (hitsBottom) {
      const u2: Point[] = [];
      const l2: Point[] = [];
      for (let j = 0; j <= n; j++) {
        const xb = xIn + ((xOut - xIn) * j) / n;
        const hb = Math.hypot(xb, H) * Math.tan(rad(t / 2)) * s * ex;
        u2.push([L + sd * xb * s, cyT - hb]);
        l2.unshift([L + sd * xb * s, cyT + hb]);
      }
      gt += `<polygon points="${points(u2.concat(l2))}" fill="var(--accent)" fill-opacity="0.75"/>`;
    }
  }
  gt += `<line x1="${L}" x2="${L}" y1="8" y2="132" stroke="var(--muted)" stroke-width="0.8" stroke-dasharray="3 3"/>`;
  gt += `<text x="${L + 4}" y="14" font-size="11" fill="var(--muted)">↑ heading</text>`;
  gt += `<path d="M ${L} ${cyT - 12} L ${L + 5} ${cyT - 2} L ${L + 5} ${cyT + 10} L ${L - 5} ${cyT + 10} L ${L - 5} ${cyT - 2} Z" fill="var(--fg)"/>`;
  gt += `<text x="${L - 8}" y="${cyT - 30}" text-anchor="end" font-size="11" fill="var(--muted)">port fan</text><text x="${L + 8}" y="${cyT - 30}" font-size="11" fill="var(--muted)">starboard fan</text>`;
  const tick = markStep(f, f.shown(R));
  for (const { value, at } of marks(f, 0, f.shown(Xmax) + 1e-9, tick)) {
    for (const sd of SIDES) {
      if (value === 0 && sd === 1) continue;
      gt += `<text x="${L + sd * at * s}" y="150" text-anchor="middle" font-family="var(--font-data)" font-size="11" fill="var(--muted)">${value}</text>`;
    }
  }
  gt += `<text x="336" y="132" text-anchor="end" font-size="11" fill="var(--muted)">${ex > 1.05 ? `front-to-back ×${factorAsIs(f, ex)} to be visible` : "to scale"}</text>`;

  let used = " (no published maximum)";
  if (fc.r) {
    used =
      R < a.ssr
        ? ` (this frequency's maximum; your setting is ${f.m(a.ssr)})`
        : ` (maximum for this frequency ${f.m(fc.r)})`;
  }
  const rows: [string, string][] = [
    [
      "Frequency drawn",
      `${fc.f}, ${f.num(fc.a, 0)}° fan${kf < 0.999 ? `, drawn ${f.num(kf, 2)}× as wide and thick as the widest` : ""}`,
    ],
    ["Range used", `${f.m(R)} per side${used}`],
    [
      "Blind gap under the boat",
      xIn < NO_GAP_UNDER ? "none, the fans reach straight down" : `${f.m(2 * xIn)} wide`,
    ],
  ];
  if (hitsBottom) {
    let limit = "the upper edge of the fan meeting the bottom";
    if (xOut < xOutGeom - 1e-6) {
      limit = R < a.ssr ? "this frequency's maximum side range" : "the range setting";
    }
    rows.push(["Bottom covered", ssCover(f, xIn, xOut)]);
    rows.push(["Limited by", limit]);
    rows.push([
      "Strip length at the outer edge",
      `${f.m(2 * Math.hypot(xOut, H) * Math.tan(rad(t / 2)))} front to back`,
    ]);
  } else rows.push(["Bottom covered", "none, the range doesn't reach the bottom"]);
  return {
    "ssb-back": { attrs: { viewBox: `0 0 340 ${hB}` }, html: g },
    "ssb-top": { html: gt },
    "ssb-res": { html: dl(rows) },
  };
}

/** The three elements of the beam, emptied while the range or the angles of Settings fail. */
const NO_BEAM: SectionView = {
  "ssb-back": { html: "" },
  "ssb-top": { html: "" },
  "ssb-res": { html: "" },
};

/**
 * What the section writes while the depth of Settings fails (docs/SPEC.md
 * 2.4): the reading as `READING_BLANK` has it and its sketch empty; no message
 * of the reading or of a shadow tool, a dash for each result of the two tools,
 * their blocks hidden; what stands under the simulated screen with no caption
 * and its list hidden; and the beam empty, its picture with the `viewBox` the
 * markup gives it.
 */
const DEPTH_BLANK: SectionView = {
  ...READING_BLANK,
  ...blankView({
    dash: ["b-h", "b-x", "s-d", "s-a", "s-x"],
    clear: ["sim-cap"],
    empty: ["sketch", "ssb-top", "ssb-res"],
    quiet: ["ssR-err", "b-err", "s-err"],
    hide: ["b-res", "s-res", "sim-vals"],
    boxes: { "ssb-back": "0 0 340 200" },
  }),
};

/**
 * What the SideScan section writes (`renderSS`, lines 576 to 584, and the
 * functions it calls). Reads of `settings` what the checks of Settings read,
 * of `eq` the flags `ss`, `2d`, `ds` and `at`, of `ui` the tool `ssMode`, the
 * frequency `ssf`, the depth `relDepth` and the depths `errOn`, of `names` the
 * name `side`, of `local` the fields `ssR`, `s1`, `s2`, `ro` and `rs` as
 * numbers and `ssalign`, and `fmt`.
 *
 * The two graphs, which tool is shown and the message of the section are
 * always written. While the depth of Settings fails everything else is
 * emptied (`DEPTH_BLANK`), so that nothing from an earlier depth stands beside
 * the message; while the range or the angles of side imaging fail, the
 * reading, the shadow tools and what stands under the simulated screen are
 * written as usual and the three elements of the beam are emptied.
 */
export function sideScanView(input: SideScanInput): SectionView {
  const { settings: a, ui, names, local, fmt: f } = input;
  const E = checkSettings(a, input.eq);
  let bad = "";
  if (E.dep) bad = "depth";
  else if (E.ssr) bad = `${names.side} range`;
  else if (E.ass) bad = `${names.side} angles`;
  const view: Record<string, ElementPatch> = {
    "bottom-tool": { hidden: ui.ssMode !== MODE_BOTTOM },
    "susp-tool": { hidden: ui.ssMode !== MODE_SUSPENDED },
    "err-svg": { html: errGraph(f, ui.errOn) },
    ...relView(ui.relDepth, f),
    "ss-serr": shownIn(
      E.dep
        ? (providerFault(input.sources, "depth", a.ms) ?? "Fix the depth in Settings.")
        : bad
          ? `Fix the ${bad} in Settings.`
          : "",
    ),
  };
  if (E.dep) return { ...view, ...DEPTH_BLANK };
  const H = a.dep;
  const align = local[FIELD_ALIGN];
  return {
    ...view,
    ...readingView(f, H, local),
    ...shadowView(f, H, local),
    ...simView(f, H, ui.ssMode, local),
    ...(bad ? NO_BEAM : beamView(f, a, ui.ssf, typeof align === "string" ? align : undefined)),
  };
}
