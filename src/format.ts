/**
 * How the page writes numbers, distances and angles, and the small shared
 * helpers of the earlier page's lines 8 to 23, 274 and 468. Nothing here reads
 * the page or the visitor's locale: the locale is given.
 */
import type { Formatter, LineStyle, UnitSystem } from "./types";
import { DEFAULT_SYSTEM, lengthUnit, toMetres, toShown } from "./units";

/** What stands in place of a value that is not a finite number. */
export const NO_VALUE = "—";

/** From this many metres a distance is written as a grouped whole number. */
export const WHOLE_METRES_FROM = 1000;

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
    let format = byDigits.get(digits);
    if (!format) {
      format = new Intl.NumberFormat(locale, {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
        useGrouping: false,
      });
      byDigits.set(digits, format);
    }
    return format.format(n);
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
    shown(v) < WHOLE_METRES_FROM ? m(v) : `${Math.round(shown(v)).toLocaleString(locale)} ${unit}`;
  return { system, unit, num, fmt, shown, metres, len, m, lenNum, mNum, dist };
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

/** The markup of a result list: one row for each term and its value. */
export function dl(rows: readonly (readonly [string, string])[]): string {
  return rows.map((r) => `<div><dt>${r[0]}</dt><dd>${r[1]}</dd></div>`).join("");
}
