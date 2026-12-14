/**
 * The replay provider (docs/design/live-data-providers.md 8): a recorded sequence of depth and
 * speed readings that a timer in the page plays through the path of a real provider, so that the
 * live behaviour can be seen and tested without a boat, a server or a network. Pure code: the
 * timer and the choice of a script are the shell's. It is built into a replay build only.
 */

import { DATA_POINTS, STALE_MS } from "./datapoints";
import { ownEntry } from "./own";
import type { DataPointId, Provider, Reading } from "./types";

/**
 * A string that no other file holds. The e2e run searches the built file of a default build for it
 * (it must not be there) and the built file of a replay build (it must be); the shell keeps it
 * referenced in a replay build (docs/design/live-data-providers.md 8, item 2).
 */
export const REPLAY_MARKER = "acuteping-replay-provider";

/** The id of the replay provider, as it is saved in the field of a source. */
export const REPLAY_ID = "replay";

/** One message of a script, at a time on the script's own clock. */
export interface ReplayStep {
  readonly atMs: number;
  readonly message: string;
}

/** A recorded sequence: its steps in order of time, repeated from the start when it ends. */
export interface ReplayScript {
  readonly id: string;
  readonly label: string;
  readonly durationMs: number;
  readonly steps: readonly ReplayStep[];
}

const none: readonly (readonly [DataPointId, Reading])[] = [];

/** The member of a message for each data point it carries. */
const MEMBERS: readonly (readonly [DataPointId, string])[] = [
  ["depth", "depth"],
  ["sog", "sog"],
];

/**
 * One message of a script: a JSON text of an object with `depth` (metres) and `sog` (metres a
 * second). A member that is a finite number gives a reading, whatever its value, so that the page
 * drops a value it cannot accept as it would for any provider. Anything else gives nothing.
 */
function decode(message: string, receivedAt: number): readonly (readonly [DataPointId, Reading])[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(message);
  } catch {
    return none;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return none;
  const out: (readonly [DataPointId, Reading])[] = [];
  for (const [id, member] of MEMBERS) {
    const value: unknown = ownEntry(parsed as Record<string, unknown>, member);
    if (typeof value === "number" && Number.isFinite(value)) {
      out.push([id, { value, receivedAt }]);
    }
  }
  return out;
}

export const REPLAY_PROVIDER: Provider = {
  id: REPLAY_ID,
  label: "Replay",
  provides: ["depth", "sog"],
  paths: [],
  defaultContext: "replay",
  contextOf: () => undefined,
  floorOf: () => undefined,
  decode: (message, receivedAt) => decode(message, receivedAt),
};

const say = (depth?: number, sog?: number): string =>
  JSON.stringify({
    ...(depth === undefined ? {} : { depth }),
    ...(sog === undefined ? {} : { sog }),
  });

/** A number to three decimals, so that a script holds the same text on every machine. */
const to3 = (x: number): number => Math.round(x * 1000) / 1000;

/** A steady depth of 4.2 m and speed of 2.6 m/s, once a second. */
const steady = (): ReplayScript => ({
  id: "steady",
  label: "Steady, 1 Hz",
  durationMs: 60000,
  steps: Array.from({ length: 60 }, (_, i) => ({ atMs: i * 1000, message: say(4.2, 2.6) })),
});

/** Ten readings a second, the depth between 2 m and 12 m and the speed between 0.5 m/s and 5 m/s. */
const sweep = (): ReplayScript => ({
  id: "sweep",
  label: "Sweep, 10 Hz",
  durationMs: 60000,
  steps: Array.from({ length: 600 }, (_, i) => {
    const turn = (2 * Math.PI * i) / 600;
    return {
      atMs: i * 100,
      message: say(to3(7 + 5 * Math.sin(turn)), to3(2.75 + 2.25 * Math.cos(turn))),
    };
  }),
});

/** The silence before the first reading of `dropouts`, in which no reading has come. */
export const FIRST_SILENCE_MS = 3000;

/** How far the pause of `dropouts` exceeds every staleness limit: the tick of the readout is one second. */
export const PAUSE_MARGIN_MS = 3000;

/**
 * One pass through each state: a first silence; accepted readings; a pause longer than every
 * staleness limit of the table by a margin, whatever their values; readings the page drops,
 * between accepted ones; a speed of 0; and the recovery.
 */
function dropouts(): ReplayScript {
  const limit = Math.max(...DATA_POINTS.map((id) => STALE_MS[id]));
  const messages: { gapMs: number; message: string }[] = [];
  const add = (message: string, gapMs = 1000): void => {
    messages.push({ gapMs, message });
  };
  add(say(5, 1.5), FIRST_SILENCE_MS); // nothing has come before the first reading
  for (let i = 0; i < 7; i++) add(say(5, 1.5));
  add(say(5, 1.5), limit + PAUSE_MARGIN_MS); // the pause: longer than every limit, by the margin
  add(say(5, 1.5));
  add(say(0)); // a depth of 0, dropped
  add(say(5, 1.5));
  add(say(1e9)); // a depth over the limit, dropped
  add(say(5, 1.5));
  add(say(undefined, -1)); // a negative speed, dropped
  add(say(5, 1.5));
  add(say(undefined, 1e6)); // a speed over the limit, dropped
  add(say(5, 1.5));
  for (let i = 0; i < 6; i++) add(say(5, 0)); // a speed of 0
  for (let i = 0; i < 6; i++) add(say(5, 1.5)); // the recovery
  let at = 0;
  const steps = messages.map(({ gapMs, message }) => {
    at += gapMs;
    return { atMs: at, message };
  });
  return { id: "dropouts", label: "Dropouts and bad readings", durationMs: at + 1000, steps };
}

let built: readonly ReplayScript[] | undefined;

/**
 * The built-in scripts, built when first asked for and not when the module loads, so that nothing
 * of them runs if a build keeps the module; the first is the one chosen when nothing is.
 */
export function scripts(): readonly ReplayScript[] {
  built ??= [steady(), sweep(), dropouts()];
  return built;
}

/** The script with that id, or the first script for an id that names none (also a value that is no text). */
export function scriptById(id: unknown): ReplayScript {
  const all = scripts();
  return all.find((s) => s.id === id) ?? (all[0] as ReplayScript);
}

/**
 * `x` modulo `d`, in [0, d]. A tiny negative `x` gives `d` itself (the phase just below `d` is not
 * representable), which `messagesBetween` reads as 'after every step'.
 */
const wrap = (x: number, d: number): number => {
  const r = x % d;
  return r < 0 ? r + d : r;
};

/**
 * The messages of a script whose time lies after `fromMs` and up to and including `toMs` on the
 * script's own clock, in order, the script repeating from its start every `durationMs`. Gives none
 * for a time that is not finite or an end that is not above the start. A span of the duration or
 * more gives each step once, however long it is, in order of time after the phase of `fromMs`, so a
 * page that was asleep gets at most the number of steps of the script. The first call of a run
 * passes a `fromMs` of -1, so that the step at time 0 is given.
 */
export function messagesBetween(
  script: ReplayScript,
  fromMs: number,
  toMs: number,
): readonly string[] {
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || !(toMs > fromMs)) return [];
  const d = script.durationMs;
  const f = wrap(fromMs, d);
  const t = toMs - fromMs >= d ? f : wrap(toMs, d);
  if (f === t && toMs - fromMs < d) return [];
  const after = script.steps.filter((s) => s.atMs > f);
  const upTo = script.steps.filter((s) => s.atMs <= t);
  const picked = f < t ? after.filter((s) => s.atMs <= t) : [...after, ...upTo];
  return picked.map((s) => s.message);
}
