/**
 * How the page writes numbers, distances and angles, and the small shared
 * helpers of the earlier page's lines 8 to 23, 274 and 468. Nothing here reads
 * the page or the visitor's locale: the locale is given.
 */
import type { ElementPatch, Formatter, LineStyle, SectionView, UnitSystem } from "./types";
import { DEFAULT_SYSTEM, lengthUnit, toMetres, toShown } from "./units";

/** What stands in place of a value that is not a number: a distance, an angle or a percentage. */
export const NO_VALUE = "—";

/**
 * From this shown value (metres, or feet on the imperial page) a distance is
 * written as a grouped whole number: the least value whose one decimal rounds
 * to 1000.0, so that 999.95 and 1000 are written in one form.
 */
const WHOLE_FROM_SHOWN = 999.95;

/**
 * A formatter for one locale. `undefined` is the locale of whoever runs the
 * code, which only the shell asks for.
 */
export function createFormatter(
  locale: string | undefined,
  system: UnitSystem = DEFAULT_SYSTEM,
): Formatter {
  const byDigits = new Map<number, Intl.NumberFormat>();
  const num = (n: number, digits: number): string => {
    if (Number.isNaN(n)) return NO_VALUE;
    let format = byDigits.get(digits);
    if (!format) {
      format = new Intl.NumberFormat(locale, {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
        useGrouping: false,
      });
      byDigits.set(digits, format);
    }
    // A value that rounds to zero is written as zero, whatever its sign.
    const zero = format.format(0);
    return n <= 0 && format.format(-n) === zero ? zero : format.format(n);
  };
  const fmt = (v: number): string =>
    Number.isFinite(v) ? num(v, Math.abs(v) < 1 ? 2 : 1) : NO_VALUE;
  const unit = lengthUnit(system);
  const shown = (metres: number): number => toShown(system, metres);
  const metres = (value: number): number => toMetres(system, value);
  const len = (v: number): string => fmt(shown(v));
  const m = (v: number): string => `${len(v)} ${unit}`;
  const lenNum = (v: number, digits: number): string => num(shown(v), digits);
  const mNum = (v: number, digits: number): string => `${lenNum(v, digits)} ${unit}`;
  const dist = (v: number): string =>
    Number.isNaN(v) || shown(v) < WHOLE_FROM_SHOWN
      ? m(v)
      : `${Math.round(shown(v)).toLocaleString(locale)} ${unit}`;
  return { system, unit, num, fmt, shown, metres, len, m, lenNum, mNum, dist };
}

/**
 * A range or a distance in a text as it is (decisions of 2026-12-02 and of
 * 2026-12-04): the earlier lines wrote it to whole metres, so that 30.5 m read
 * "31 m" and 0.4 m read "0 m". A length that is a whole number at the
 * precision of the page's other lengths (one decimal, two under 1) is still
 * written whole, "30 m"; any other is written as `m` writes it, "30.5 m",
 * "0.40 m". A number that is none, or not finite, is written as before.
 */
export function lengthAsIs(f: Formatter, v: number): string {
  const shown = f.shown(v);
  if (!Number.isFinite(shown)) return f.mNum(v, 0);
  const scale = Math.abs(shown) < 1 ? 100 : 10;
  const rounded = Math.round(shown * scale) / scale;
  const whole = Number.isInteger(rounded) && (rounded !== 0 || shown === 0);
  return whole ? f.mNum(v, 0) : f.m(v);
}

/** One mark of a distance scale: the number it shows, in the unit of the page, and where it is, in metres. */
export interface Mark {
  readonly value: number;
  readonly at: number;
}

/**
 * The marks of a distance scale from `first` to `last` every `step`, all in the
 * unit of the page's formatter, each with its place in metres. `last` is
 * itself a mark when `inclusive`. For metric the place is the value.
 */
export function marks(
  f: Formatter,
  first: number,
  last: number,
  step: number,
  inclusive = true,
): Mark[] {
  const list: Mark[] = [];
  for (let v = first; inclusive ? v <= last : v < last; v += step) {
    list.push({ value: v, at: f.metres(v) });
  }
  return list;
}

/**
 * A length in metres as the unit of the page counts it, rounded to a millionth
 * so that a length that is a whole number of feet is that number and no more:
 * for the ends of a scale, which are compared with its marks.
 */
export function scaleEnd(f: Formatter, metres: number): number {
  return Math.round(f.shown(metres) * 1e6) / 1e6;
}

/**
 * A number on the axis of a graph, written with the page's formatter: one
 * decimal on an axis whose step is under 1; on any other axis a whole value
 * has no decimal and a value between two whole numbers (a step of 2.5) has
 * one, so the number is the true value. A mark that adds up a little off a
 * whole number (3.5999999999999996 steps of 1.2) is written as the number it
 * stands for.
 */
export function axisNumber(f: Formatter, value: number, step: number): string {
  if (step < 1) return f.num(value, 1);
  return f.num(value, Math.abs(value - Math.round(value)) < 1e-9 ? 0 : 1);
}

/**
 * The width of one character of the page's figures, in ems. The figures are set
 * in a monospaced font (`--font-data`: JetBrains Mono, or the visitor's own
 * monospaced font). The monospaced fonts of the page's stack and of the usual
 * systems have characters 0.6 em wide (JetBrains Mono, SF Mono, Courier New,
 * Liberation Mono), 0.55 em (Consolas) or 1233/2048 em (DejaVu Sans Mono,
 * Menlo), the widest of them; this is that width rounded up, so that the width
 * the page works with is never under the width a browser draws, and under
 * 0.7 % over the common 0.6 em. A browser sets the advances to a 64th of a
 * pixel and a text's width is their sum: in Chromium with DejaVu Sans Mono the
 * widest label of the graphs (`1.0 m`, in 11 px) measures 0.6031 em a character
 * (the box of a short text is a little wider than its advances), which the
 * constant covers. Checked against Chromium's rendering of the page in
 * `e2e/labels.e2e.ts`.
 */
export const CHAR_WIDTH = 0.604;

/**
 * The width of a text of `chars` characters in the page's figures, set at
 * `fontSize`, in the units of the picture the text stands in. The height of a
 * label is the height of its box: the font size in a graph and a beam's
 * picture, and in a screen the height of the plate under the text.
 */
export function textWidth(chars: number, fontSize: number): number {
  return chars * CHAR_WIDTH * fontSize;
}

/** Where a label lies along the line its scale runs on, in the units of the picture: from and to. */
export type Span = readonly [from: number, to: number];

/**
 * How far into the next label a label may reach and still be told as not
 * reaching it, in the units of the picture: the rounding of the sums that give
 * the places of the labels. Labels that touch do not overlap.
 */
const TOUCH = 1e-9;

/**
 * Whether none of the labels of a row reaches into the one next to it. The
 * spans are in the order the labels stand in, along the scale in either
 * direction.
 */
export function spansApart(spans: readonly Span[]): boolean {
  for (let i = 1; i < spans.length; i++) {
    const [a0, a1] = spans[i - 1] ?? [0, 0];
    const [b0, b1] = spans[i] ?? [0, 0];
    if (a0 < b1 - TOUCH && b0 < a1 - TOUCH) return false;
  }
  return true;
}

/**
 * The steps a scale is thinned out to: one, two, two and a half and five times
 * a power of ten, the numbers the steps of the page's scales are made of.
 */
const NICE = [1, 2, 2.5, 5] as const;

/** The powers of ten above the first `thinStep` looks through. */
const DECADES = 8;

/**
 * The step of a scale whose labels do not overlap. A scale has its own step
 * `base`; if its labels are apart at that step it keeps it. Otherwise the
 * scale is thinned out: the step becomes the least of the nice numbers over
 * `base` that is a whole multiple of `base`, so that every mark that stays is
 * a mark the scale had, at which `apart` says the labels are apart.
 * `apart(step)` is told for each step it is asked about.
 */
export function thinStep(base: number, apart: (step: number) => boolean): number {
  if (apart(base)) return base;
  const first = Math.floor(Math.log10(base));
  let step = base;
  for (let e = first; e <= first + DECADES; e++) {
    for (const n of NICE) {
      const next = e < 0 ? n / 10 ** -e : n * 10 ** e;
      const times = next / base;
      if (next <= base || Math.abs(times - Math.round(times)) > TOUCH) continue;
      step = next;
      if (apart(step)) return step;
    }
  }
  return step;
}

/** Degrees to radians. */
export const rad = (a: number): number => (a * Math.PI) / 180;

/** Radians to degrees. */
export const deg = (r: number): number => (r * 180) / Math.PI;

/** The ranges, in metres, a SideScan picture is drawn to. */
export const RANGE_STEPS_SS: readonly number[] = [
  10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 120, 150,
];

/** The ranges, in metres, the other pictures are drawn to. */
export const RANGE_STEPS: readonly number[] = [5, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 150];

/** Beyond the last step a range is the next whole multiple of this. */
export const RANGE_STEP_BEYOND = 50;

function firstStep(steps: readonly number[], v: number): number {
  for (const step of steps) if (step >= v) return step;
  return Math.ceil(v / RANGE_STEP_BEYOND) * RANGE_STEP_BEYOND;
}

/** The smallest SideScan range step that holds `v`. */
export function niceRangeSS(v: number): number {
  return firstStep(RANGE_STEPS_SS, v);
}

/** The smallest range step that holds `v`. */
export function niceRange(v: number): number {
  return firstStep(RANGE_STEPS, v);
}

/** The dash pattern that is shown as a dotted line. */
export const DASH_DOTTED = "2 3";

/** The dash pattern that is shown as a double line. */
export const DASH_DOUBLE = "10 3 2 3";

/** The border style that stands for a beam's dash pattern; no pattern is a solid line. */
export function lineStyle(dash: string | null | undefined): LineStyle {
  if (!dash) return "solid";
  if (dash === DASH_DOTTED) return "dotted";
  return dash === DASH_DOUBLE ? "double" : "dashed";
}

/** The angles of a list of beams in whole degrees, as "20° / 60°". */
export function degList(f: Formatter, list: readonly { readonly a: number }[]): string {
  return list.map((c) => `${f.num(c.a, 0)}°`).join(" / ");
}

/**
 * A text as the text of an element: `&`, `<` and `>`, the three characters a
 * parser reads in a text. A quote is left, as a text needs none. A value that
 * is no text is written as its text.
 */
export function escText(t: unknown): string {
  return String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * A text as the value of an attribute written in double quotes: `escText` and
 * the double quote. A single quote is left, because no attribute of the page is
 * written in single quotes (a test reads every module for one).
 */
export function escAttr(t: unknown): string {
  return escText(t).replace(/"/g, "&quot;");
}

/** The markup of a result list: one row for each term and its value. */
export function dl(rows: readonly (readonly [string, string])[]): string {
  return rows.map((r) => `<div><dt>${r[0]}</dt><dd>${r[1]}</dd></div>`).join("");
}

/**
 * The elements of a section, by what a message of the section does to each
 * while it shows (docs/SPEC.md 2.4): nothing the section wrote for good values
 * stands next to the message.
 */
export interface Blank {
  /** A result of one value: the dash the page writes for a value it has not got. */
  readonly dash?: readonly string[];
  /** A heading or a caption that depends on the values: no text. */
  readonly clear?: readonly string[];
  /** A picture, a table or a list of results: no content. */
  readonly empty?: readonly string[];
  /** The message of a part of the section: no text, and hidden. */
  readonly quiet?: readonly string[];
  /** A block of results: hidden. */
  readonly hide?: readonly string[];
  /**
   * A picture whose view sets its `viewBox`, by id, with the `viewBox` the
   * markup gives it: no content, and no height left over from a drawing.
   */
  readonly boxes?: Readonly<Record<string, string>>;
}

/**
 * What a section writes over the elements of `blank` while its message shows:
 * a dash for each result, no text for each heading, no content for each
 * picture, table and list, no message for each part's message, and each block
 * of results hidden. A view of the section that is right writes each of these
 * elements again.
 */
export function blankView(blank: Blank): SectionView {
  const view: Record<string, ElementPatch> = {};
  for (const id of blank.dash ?? []) view[id] = { text: NO_VALUE };
  for (const id of blank.clear ?? []) view[id] = { text: "" };
  for (const id of blank.empty ?? []) view[id] = { html: "" };
  for (const id of blank.quiet ?? []) view[id] = { text: "", hidden: true };
  for (const id of blank.hide ?? []) view[id] = { hidden: true };
  for (const [id, viewBox] of Object.entries(blank.boxes ?? {})) {
    view[id] = { html: "", attrs: { viewBox } };
  }
  return view;
}
