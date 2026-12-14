import type { DataPointId, Floors, Provider, Reading } from "./types";

// The pure part of the Signal K provider (docs/design/live-data-providers.md 2, 3.5, 6): it reads the
// messages of the delta stream and gives readings. The transport (the socket, the subscribe message,
// the back-off) is the shell's and `connection.ts`'s.
//
// Unchecked, to be settled in step 5 on Helm-1's server: the two paths below (they are
// from general knowledge of the Signal K specification, not read on a running server), whether the
// server writes `vessels.self` or the vessel's own identifier as the `context` of a delta, whether
// every hello message has `self`, whether a delta may have no `context`, and how several sources of
// one path are to be told apart. This module builds only on the documented format; it guesses none
// of those.

export const SIGNALK_ID = "signalk";

/** The path of each data point. Depth is read below the transducer only, because that is what the field means. */
const DEPTH_PATH = "environment.depth.belowTransducer";
const SPEED_PATH = "navigation.speedOverGround";

/** The own vessel's context until a hello message has named another (the server resolves `vessels.self`). */
const DEFAULT_CONTEXT = "vessels.self";

/** The data points in the order `decode` gives them. */
const ORDER: readonly DataPointId[] = ["depth", "sog"];

/** A path to its data point. A `Map`, so that a path such as `__proto__` or `constructor` finds nothing. */
const POINT_OF_PATH: ReadonlyMap<string, DataPointId> = new Map([
  [DEPTH_PATH, "depth"],
  [SPEED_PATH, "sog"],
]);

/** The JSON of a message, or `undefined` when it is not a string or not JSON. Never throws. */
function parse(message: unknown): unknown {
  if (typeof message !== "string") return undefined;
  try {
    return JSON.parse(message);
  } catch {
    return undefined;
  }
}

/** A plain object (not null, not a list), or `undefined`. */
function asObject(x: unknown): Record<string, unknown> | undefined {
  return typeof x === "object" && x !== null && !Array.isArray(x)
    ? (x as Record<string, unknown>)
    : undefined;
}

/**
 * The own vessel's context that a hello message names: a non-empty string `self`.
 * Any other message, a hello without a string `self` and malformed input give `undefined`.
 */
function contextOf(message: string): string | undefined {
  const o = asObject(parse(message));
  if (o === undefined) return undefined;
  const self = o.self;
  return typeof self === "string" && self !== "" ? self : undefined;
}

/** The documented form of a Signal K timestamp: ISO 8601 with a time zone, in UTC (`Z`) or as an offset. */
const TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-](\d{2}):(\d{2}))$/;

/** The number of days of a month (1 to 12) of a year, leap years included. */
function daysIn(year: number, month: number): number {
  const d = new Date(0);
  d.setUTCFullYear(year, month, 0);
  return d.getUTCDate();
}

/**
 * A timestamp of the documented form in milliseconds since the epoch; anything else gives `undefined`. The
 * parts must exist: a 30 February, an hour 24, a second 60 or an offset of 24 hours is not a time of that
 * form, because `Date.parse` would move it to another time (a floor two days ahead) instead of refusing it.
 */
function stampOf(x: unknown): number | undefined {
  if (typeof x !== "string") return undefined;
  const m = TIMESTAMP.exec(x);
  if (m === null) return undefined;
  const part = (i: number): number => Number(m[i] ?? 0);
  const year = part(1);
  const month = part(2);
  const day = part(3);
  const hour = part(4);
  const minute = part(5);
  const second = part(6);
  const offsetHour = part(7);
  const offsetMinute = part(8);
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > daysIn(year, month) ||
    hour > 23 ||
    minute > 59 ||
    second > 59 ||
    offsetHour > 23 ||
    offsetMinute > 59
  ) {
    return undefined;
  }
  const ms = Date.parse(x);
  return Number.isNaN(ms) ? undefined : ms;
}

/**
 * The server's time in a hello message, in milliseconds since the epoch: where the floor of every data
 * point starts on a connection (3.2). A hello with no timestamp, or one not of the documented form, any other
 * message and malformed input give `undefined`. A hello is a message with a string `self`, as `contextOf`
 * has it: a delta, or the answer to a request, that carries a timestamp of its own gives no floor. Never throws.
 */
function floorOf(message: string): number | undefined {
  const o = asObject(parse(message));
  if (o === undefined || contextOf(message) === undefined) return undefined;
  return stampOf(o.timestamp);
}

/**
 * The readings of one message of the delta stream, for the own vessel's context only.
 * A delta of another context, or with no context, gives nothing; so does anything that is not a delta.
 * A value is a reading when it is a finite number; whether the page accepts it (a depth above 0 and so on)
 * is `take`'s decision, not this one's. Every such value is given, in the order of the message, the
 * depth entries before the speed entries: the shell feeds each to `take`, which keeps the last one the
 * page accepts, so a later value that is dropped never erases an earlier good one (3.2, 3.3).
 *
 * The floor rule (3.2): an update counts only if it has a timestamp of the documented form, and its values
 * only if that timestamp is strictly newer than the floor of their data point; with no floor for a data
 * point, any such timestamp counts. Within one message the floor of a data point rises to the timestamp of
 * each update that gave a reading of it, so a later update must be newer than the one before. The values of one
 * update share its timestamp and all count. `floors` is not changed: the shell raises its own (`raiseFloors`)
 * from the `stamp` of each reading. Never throws.
 */
function decode(
  message: string,
  receivedAt: number,
  selfContext: string,
  floors: Floors = {},
): readonly (readonly [DataPointId, Reading])[] {
  const delta = asObject(parse(message));
  if (delta === undefined) return [];
  const context = delta.context;
  if (typeof context !== "string" || context !== selfContext) return [];
  const updates = delta.updates;
  if (!Array.isArray(updates)) return [];

  const found: Record<DataPointId, Reading[]> = { depth: [], sog: [] };
  const floor: Partial<Record<DataPointId, number>> = { ...floors };
  for (const update of updates) {
    const u = asObject(update);
    if (u === undefined) continue;
    const stamp = stampOf(u.timestamp);
    if (stamp === undefined) continue;
    const values = u.values;
    if (!Array.isArray(values)) continue;
    const given = new Set<DataPointId>();
    for (const entry of values) {
      const e = asObject(entry);
      if (e === undefined) continue;
      const path = e.path;
      const value = e.value;
      if (typeof path !== "string" || typeof value !== "number" || !Number.isFinite(value))
        continue;
      const id = POINT_OF_PATH.get(path);
      if (id === undefined) continue;
      const at = floor[id];
      if (at !== undefined && stamp <= at) continue;
      found[id].push({ value, receivedAt, stamp });
      given.add(id);
    }
    for (const id of given) floor[id] = stamp;
  }

  return ORDER.flatMap((id) => found[id].map((r): [DataPointId, Reading] => [id, r]));
}

export const SIGNALK_PROVIDER: Provider = {
  id: SIGNALK_ID,
  label: "Signal K",
  provides: ORDER,
  paths: [DEPTH_PATH, SPEED_PATH],
  defaultContext: DEFAULT_CONTEXT,
  contextOf,
  floorOf,
  decode,
};
