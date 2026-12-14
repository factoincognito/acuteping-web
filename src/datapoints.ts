/**
 * The live data points: what the page takes from a provider instead of a typed
 * field (docs/design/live-data-providers.md 2, 3.2, 3.3, 3.6, 3.10). Pure code.
 * A reading is accepted only when it is valid (`isValid`), and a data point is
 * live only while its latest accepted reading is within its staleness limit.
 * The old value of a data point that has no data never leaves `resolve` as a
 * number the model can read: only the `live` state carries `value`.
 */

import { MAX_LENGTH, MIN_LENGTH, speedFromMs, speedWithinLimit } from "./settings";
import type { Bindings, DataPointId, DataSource, Held, HeldMap, Reading, Resolved } from "./types";

/** The source that means the typed field. */
export const SETTINGS_SOURCE = "settings";

/**
 * The longest age, in milliseconds, at which a reading of a data point is still live.
 * UNMEASURED: placeholders until step 5 reads the rates of Helm-1's Signal K and Adam
 * approves the values (docs/design/live-data-providers.md 3.2).
 */
export const STALE_MS: Readonly<Record<DataPointId, number>> = {
  depth: 5000,
  sog: 5000,
};

/** The data points, in the order the page lists them. */
export const DATA_POINTS: readonly DataPointId[] = ["depth", "sog"];

/** The saved field that holds the source of each data point. */
export const SOURCE_FIELD: Readonly<Record<DataPointId, string>> = {
  depth: "depth-src",
  sog: "sog-src",
};

/** One row of the providers the Source choice offers: what a provider module is, with no import of it. */
export interface ProviderRow {
  readonly id: string;
  readonly label: string;
  readonly provides: readonly DataPointId[];
}

/**
 * The source a saved or read value names: itself when it is `settings` or the id of a
 * provider of `rows` that provides `id`, else `settings` (an empty, unknown or
 * non-string value, and an id that provides another data point).
 */
export function sourceOf(
  value: unknown,
  id: DataPointId,
  rows: readonly ProviderRow[],
): DataSource {
  if (typeof value !== "string" || value === SETTINGS_SOURCE) return SETTINGS_SOURCE;
  const row = rows.find((r) => r.id === value);
  return row?.provides.includes(id) ? value : SETTINGS_SOURCE;
}

/** The speed limit of a typed value, in metres a second: `speedWithinLimit` takes it as `ms`. */
const speedFits = (v: number): boolean => speedWithinLimit({ ms: v });

/** Whether a value, in metres or metres a second, is one the page accepts for the data point. */
export function isValid(id: DataPointId, value: number): boolean {
  if (typeof value !== "number" || !Number.isFinite(value)) return false;
  return id === "depth"
    ? value >= MIN_LENGTH && value <= MAX_LENGTH
    : value >= 0 && speedFits(value);
}

/**
 * One reading in. Ignored when `providerId` is not the source bound to `id`; dropped
 * as if it had never arrived when it is not valid; else it becomes the accepted reading
 * of the data point and clears an unknown age. Returns `held` itself when nothing changes.
 */
export function take(
  b: Bindings,
  held: HeldMap,
  providerId: string,
  id: DataPointId,
  reading: Reading,
): HeldMap {
  if (b[id] !== providerId) return held;
  if (!isValid(id, reading.value)) return held;
  return { ...held, [id]: { providerId, accepted: reading } satisfies Held };
}

/** Marks the age of every held reading unknown; the readings stay. */
export function forgetAge(held: HeldMap): HeldMap {
  const out: Partial<Record<DataPointId, Held>> = {};
  for (const id of DATA_POINTS) {
    const h = held[id];
    if (h !== undefined) out[id] = { ...h, ageUnknown: true };
  }
  return out;
}

/** What the page holds for `id` that belongs to its source, or undefined. */
function heldFor(b: Bindings, held: HeldMap, id: DataPointId): Held | undefined {
  const h = held[id];
  return h !== undefined && h.providerId === b[id] ? h : undefined;
}

function resolveOne(
  b: Bindings,
  held: HeldMap,
  connected: ReadonlySet<string>,
  now: number,
  id: DataPointId,
): Resolved {
  if (b[id] === SETTINGS_SOURCE) return { state: "settings" };
  const h = heldFor(b, held, id);
  const last = h?.accepted;
  if (last === undefined) return { state: "nodata" };
  const age = now - last.receivedAt;
  const known = h?.ageUnknown !== true && Number.isFinite(age) && age >= 0;
  if (!known) return { state: "nodata", last };
  if (connected.has(b[id]) && age <= STALE_MS[id]) {
    return { state: "live", value: last.value, ageMs: age };
  }
  return { state: "nodata", last, ageMs: age };
}

/**
 * How each data point reads now. `connected` holds the ids of the providers connected
 * now, and `now` is `performance.now()`. A data point whose source is `settings` is
 * `settings`; a provider-sourced one is `live` only for a connected provider with an
 * accepted reading of a known age within the limit (up to and including it), else
 * `nodata`, with `last` and `ageMs` where they are known.
 */
export function resolve(
  b: Bindings,
  held: HeldMap,
  connected: ReadonlySet<string>,
  now: number,
): Readonly<Record<DataPointId, Resolved>> {
  return {
    depth: resolveOne(b, held, connected, now, "depth"),
    sog: resolveOne(b, held, connected, now, "sog"),
  };
}

/**
 * A number as plain decimal text with no exponent, unrounded: `1e-7` is `0.0000001`
 * and `1e21` is `1000000000000000000000`, which `Number` reads back as the same number.
 */
export function plainDecimal(x: number): string {
  const text = String(x);
  const m = /^(-?)(\d+)(?:\.(\d+))?e([+-]\d+)$/i.exec(text);
  if (m === null) return text;
  const sign = m[1] ?? "";
  const whole = m[2] ?? "";
  const fraction = m[3] ?? "";
  const exponent = Number(m[4]);
  const digits = whole + fraction;
  const point = whole.length + exponent;
  // `String` writes an exponent only below 1e-6 and from 1e21 up, so the point is left of the digits
  // or right of them, never inside them.
  if (point <= 0) return `${sign}0.${"0".repeat(-point)}${digits}`;
  return `${sign}${digits}${"0".repeat(point - digits.length)}`;
}

/**
 * The copy of the page's raw fields that `parseSettings` reads: the depth in metres and
 * the speed in the unit `sogu` shows, from a `live` data point; empty (so it fails its
 * check) for `nodata`; the typed text for `settings`. The page's own fields are not changed.
 */
export function rawCopy<T extends { dep?: unknown; sog?: unknown }>(
  raw: T,
  resolved: Readonly<Record<DataPointId, Resolved>>,
  sogu: string,
): T {
  const copy: { dep?: unknown; sog?: unknown } = { ...raw };
  const dep = resolved.depth;
  if (dep.state === "live") copy.dep = plainDecimal(dep.value);
  else if (dep.state === "nodata") copy.dep = "";
  const sog = resolved.sog;
  if (sog.state === "live") copy.sog = plainDecimal(speedFromMs(sog.value, sogu));
  else if (sog.state === "nodata") copy.sog = "";
  return copy as T;
}
