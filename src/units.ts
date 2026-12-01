/**
 * The two systems of units of the page and the conversions between them. The
 * model works in metres and metres per second only; a value is turned into the
 * unit the visitor chose where it is shown or typed, and back where it is read
 * (the shell's fields and the formatter). Nothing here reads the page, the
 * visitor's locale or the browser's settings: the system is given.
 */

import type { UnitSystem } from "./types";

export type { UnitSystem };

/** The system a first visitor gets. It is never guessed from the browser's locale. */
export const DEFAULT_SYSTEM: UnitSystem = "metric";

/** Metres in an international foot. */
export const METRES_PER_FOOT = 0.3048;

/** Metres per second in an international mile per hour. */
export const MS_PER_MPH = 0.44704;

/** The system a saved or typed value names: imperial for the word `imperial`, metric for anything else. */
export function systemOf(raw: string | null | undefined): UnitSystem {
  return raw === "imperial" ? "imperial" : DEFAULT_SYSTEM;
}

/** The short name of the unit of length. */
export function lengthUnit(system: UnitSystem): "m" | "ft" {
  return system === "imperial" ? "ft" : "m";
}

/** A length in metres as the chosen system shows it; a metric value is returned as it is. */
export function toShown(system: UnitSystem, metres: number): number {
  return system === "imperial" ? metres / METRES_PER_FOOT : metres;
}

/** A length as the chosen system shows it, in metres; a metric value is returned as it is. */
export function toMetres(system: UnitSystem, shown: number): number {
  return system === "imperial" ? shown * METRES_PER_FOOT : shown;
}

/** A length as the chosen system writes it in a field: feet to a tenth, metres to a hundredth. */
export function roundShown(system: UnitSystem, shown: number): number {
  const scale = system === "imperial" ? 10 : 100;
  return Math.round(shown * scale) / scale;
}

/** The steps of the stepper buttons, in metres, and the step in feet each one becomes. */
const FOOT_STEPS: ReadonlyMap<number, number> = new Map([
  [0.1, 0.5],
  [0.5, 1],
  [1, 2],
  [5, 10],
]);

/**
 * The step of a stepper whose metric step is `metricStep`: the same for metric;
 * for imperial a half foot for 0.1 m, then 1, 2 and 10 ft for 0.5, 1 and 5 m,
 * and any other step rounded to a whole number of feet of at least one.
 */
export function stepShown(system: UnitSystem, metricStep: number): number {
  if (system === "metric") return metricStep;
  return FOOT_STEPS.get(metricStep) ?? Math.max(1, Math.round(metricStep / METRES_PER_FOOT));
}

/** The values of the speed unit field that each system offers, the first being its own. */
export function speedChoices(system: UnitSystem): readonly string[] {
  return system === "imperial" ? ["mph", "kn"] : ["kmh", "kn"];
}

/** The values of the speed unit field that the page knows, whichever system offers them. */
const SPEED_UNITS: readonly string[] = [...speedChoices("metric"), ...speedChoices("imperial")];

/** Whether `raw` is the value of a speed unit the page knows: km/h, knots or miles per hour. */
export function isSpeedUnit(raw: string): boolean {
  return SPEED_UNITS.includes(raw);
}

/**
 * The speed unit a page of `system` shows for a speed that was in the unit
 * `was`: miles per hour on the imperial page; on the metric page knots for miles
 * per hour (and for anything the page does not know), and the unit it was for
 * km/h and knots.
 */
export function speedUnitFor(system: UnitSystem, was: string): string {
  if (system === "imperial") return "mph";
  return was === "kmh" ? "kmh" : "kn";
}
