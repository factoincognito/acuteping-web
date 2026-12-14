import { DATA_POINTS, isValid, resolve, STALE_MS, take } from "./datapoints";
import {
  FIRST_SILENCE_MS,
  messagesBetween,
  PAUSE_MARGIN_MS,
  REPLAY_MARKER,
  REPLAY_PROVIDER,
  scriptById,
  scripts,
} from "./replay";
import type { Bindings, DataPointId, HeldMap, Reading, Resolved } from "./types";

// The replay provider (docs/design/live-data-providers.md 8): pure part.

const PAIRS = (message: string, at = 5): [DataPointId, Reading][] =>
  REPLAY_PROVIDER.decode(message, at, "replay").map(([id, r]) => [id, r]);

describe("the provider", () => {
  test("is a provider of the depth and the speed with no paths and no vessel", () => {
    expect(REPLAY_PROVIDER.id).toBe("replay");
    expect(REPLAY_PROVIDER.label).toBe("Replay");
    expect(REPLAY_PROVIDER.provides).toEqual(["depth", "sog"]);
    expect(REPLAY_PROVIDER.paths).toEqual([]);
    expect(REPLAY_PROVIDER.defaultContext).toBe("replay");
  });

  test("a hello message names no context, whatever it holds", () => {
    for (const m of ['{"self":"vessels.urn:x"}', "{}", "x", "", '{"depth":4}']) {
      expect(REPLAY_PROVIDER.contextOf(m)).toBeUndefined();
    }
  });
});

describe("decode", () => {
  test("gives a reading for each member that is a finite number, with the time given", () => {
    expect(PAIRS('{"depth":4.2,"sog":2.6}', 7)).toEqual([
      ["depth", { value: 4.2, receivedAt: 7 }],
      ["sog", { value: 2.6, receivedAt: 7 }],
    ]);
    expect(PAIRS('{"depth":4.2}')).toEqual([["depth", { value: 4.2, receivedAt: 5 }]]);
    expect(PAIRS('{"sog":0}')).toEqual([["sog", { value: 0, receivedAt: 5 }]]);
  });

  test("does not judge a value: a depth of 0 and a negative speed are readings, for take to drop", () => {
    expect(PAIRS('{"depth":0,"sog":-1}').map(([id, r]) => [id, r.value])).toEqual([
      ["depth", 0],
      ["sog", -1],
    ]);
  });

  test("gives nothing for a member that is not a finite number", () => {
    expect(PAIRS('{"depth":"4.2"}')).toEqual([]);
    expect(PAIRS('{"depth":null,"sog":true}')).toEqual([]);
    expect(PAIRS('{"depth":1e999}')).toEqual([]);
    expect(PAIRS('{"depth":[4]}')).toEqual([]);
    expect(PAIRS('{"depth":{"v":4}}')).toEqual([]);
  });

  test("ignores other members, __proto__ and constructor among them", () => {
    expect(PAIRS('{"heading":3,"depth":4.2}')).toEqual([["depth", { value: 4.2, receivedAt: 5 }]]);
    expect(PAIRS('{"__proto__":{"depth":4},"constructor":{"sog":1}}')).toEqual([]);
  });

  test("gives nothing for a message that is not an object, and never throws", () => {
    for (const m of ["", "x", "{", "[]", "[1,2]", "4", "null", "true", '"depth"', "{}"]) {
      expect(PAIRS(m)).toEqual([]);
    }
    for (const bad of [undefined, null, 7, {}] as unknown[]) {
      expect(() => REPLAY_PROVIDER.decode(bad as string, 0, "replay")).not.toThrow();
      expect(REPLAY_PROVIDER.decode(bad as string, 0, "replay")).toEqual([]);
    }
  });

  test("takes no notice of the context it is given", () => {
    expect(REPLAY_PROVIDER.decode('{"depth":4}', 1, "vessels.other")).toHaveLength(1);
  });
});

// The browsers of the specification's baseline (Samsung Internet 16.2) have no `Object.hasOwn`;
// a replay build that called it would throw at the first message. The replay build is the one
// that holds this file, so these rows run decode with the property taken away.
describe("decode in a browser without Object.hasOwn", () => {
  const original = Object.hasOwn;

  beforeEach(() => {
    Object.defineProperty(Object, "hasOwn", {
      value: undefined,
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(Object, "hasOwn", {
      value: original,
      configurable: true,
      writable: true,
    });
  });

  test("has the property taken away for these rows", () => {
    expect(Object.hasOwn).toBeUndefined();
  });

  test("still gives a reading for each own member that is a finite number", () => {
    expect(PAIRS('{"depth":4.2,"sog":2.6}', 7)).toEqual([
      ["depth", { value: 4.2, receivedAt: 7 }],
      ["sog", { value: 2.6, receivedAt: 7 }],
    ]);
    expect(PAIRS('{"depth":4.2}')).toEqual([["depth", { value: 4.2, receivedAt: 5 }]]);
    expect(PAIRS('{"sog":0}')).toEqual([["sog", { value: 0, receivedAt: 5 }]]);
  });

  test("still gives nothing for an own member that is falsy or not a number", () => {
    expect(PAIRS('{"depth":null,"sog":false}')).toEqual([]);
    expect(PAIRS('{"depth":"","sog":"0"}')).toEqual([]);
  });

  test("still gives nothing for a member the message does not hold itself", () => {
    expect(PAIRS("{}")).toEqual([]);
    expect(PAIRS('{"heading":3}')).toEqual([]);
    expect(PAIRS('{"__proto__":{"depth":4,"sog":1}}')).toEqual([]);
    expect(PAIRS('{"constructor":{"depth":4},"toString":{"sog":1},"valueOf":2}')).toEqual([]);
  });

  test("finds no member in the prototype that every object has", () => {
    const proto = Object.prototype as Record<string, unknown>;
    proto.depth = 9;
    proto.sog = 9;
    try {
      expect(PAIRS("{}")).toEqual([]);
      expect(PAIRS('{"sog":3}')).toEqual([["sog", { value: 3, receivedAt: 5 }]]);
    } finally {
      delete proto.depth;
      delete proto.sog;
    }
  });
});

describe("scriptById", () => {
  test("gives the script with that id, and the first script for an id that names none", () => {
    for (const s of scripts()) expect(scriptById(s.id)).toBe(s);
    for (const bad of ["", "nope", "__proto__", "constructor", undefined, null, 7]) {
      expect(scriptById(bad)).toBe(scripts()[0]);
    }
  });

  test("the scripts are built once, when first asked for", () => {
    expect(scripts()).toBe(scripts());
  });

  // A fresh copy of the module whose `STALE_MS` counts its reads: `dropouts` reads it when it is built.
  const freshReplay = async (
    limits: Record<DataPointId, number>,
    run: (m: typeof import("./replay"), reads: () => number) => void,
  ): Promise<void> => {
    let reads = 0;
    await jest.isolateModulesAsync(async () => {
      jest.doMock("./datapoints", () => ({
        ...jest.requireActual<typeof import("./datapoints")>("./datapoints"),
        STALE_MS: new Proxy(limits, {
          get: (target, key) => {
            reads++;
            return Reflect.get(target, key);
          },
        }),
      }));
      run(await import("./replay"), () => reads);
    });
    jest.dontMock("./datapoints");
  };

  test("the scripts are not built when the module loads, but when first asked for, and once", async () => {
    await freshReplay({ depth: 5000, sog: 5000 }, (m, reads) => {
      expect(reads()).toBe(0);
      m.scriptById("steady");
      const afterFirst = reads();
      expect(afterFirst).toBeGreaterThan(0);
      m.scripts();
      m.scriptById("dropouts");
      expect(reads()).toBe(afterFirst);
    });
  });

  test("dropouts pauses for the longest staleness limit plus the margin, whatever the limits are", async () => {
    await freshReplay({ depth: 5000, sog: 9000 }, (m) => {
      const steps = m.scriptById("dropouts").steps;
      let pause = 0;
      for (let i = 1; i < steps.length; i++) {
        pause = Math.max(pause, (steps[i]?.atMs ?? 0) - (steps[i - 1]?.atMs ?? 0));
      }
      expect(pause).toBe(9000 + m.PAUSE_MARGIN_MS);
    });
  });

  test("the scripts are steady, sweep and dropouts, with distinct ids and labels", () => {
    expect(scripts().map((s) => s.id)).toEqual(["steady", "sweep", "dropouts"]);
    expect(new Set(scripts().map((s) => s.label)).size).toBe(scripts().length);
  });
});

describe("every script", () => {
  for (const s of scripts()) {
    test(`${s.id}: steps in order of time, inside the duration, each message decodes`, () => {
      expect(s.durationMs).toBeGreaterThan(0);
      expect(s.steps.length).toBeGreaterThan(0);
      let before = -1;
      for (const step of s.steps) {
        expect(Number.isFinite(step.atMs)).toBe(true);
        expect(step.atMs).toBeGreaterThanOrEqual(0);
        expect(step.atMs).toBeLessThan(s.durationMs);
        expect(step.atMs).toBeGreaterThanOrEqual(before);
        before = step.atMs;
        expect(PAIRS(step.message).length).toBeGreaterThan(0);
      }
    });
  }
});

describe("the readings of a script", () => {
  /** The readings of a script that the page accepts, and those it drops. */
  const judged = (id: string): { accepted: number; dropped: number } => {
    let accepted = 0;
    let dropped = 0;
    for (const step of scriptById(id).steps) {
      for (const [dp, r] of REPLAY_PROVIDER.decode(step.message, 0, "replay")) {
        if (isValid(dp, r.value)) accepted++;
        else dropped++;
      }
    }
    return { accepted, dropped };
  };

  test("steady and sweep give only readings the page accepts", () => {
    expect(judged("steady").dropped).toBe(0);
    expect(judged("sweep").dropped).toBe(0);
    expect(judged("steady").accepted).toBeGreaterThan(0);
    expect(judged("sweep").accepted).toBeGreaterThan(0);
  });

  test("steady: a depth of 4.2 m and a speed of 2.6 m/s once a second", () => {
    const s = scriptById("steady");
    expect(s.steps).toHaveLength(60);
    expect(s.durationMs).toBe(60000);
    expect(s.steps.map((x) => x.atMs)).toEqual(
      Array.from({ length: s.steps.length }, (_, i) => i * 1000),
    );
    for (const step of s.steps) {
      expect(JSON.parse(step.message)).toEqual({ depth: 4.2, sog: 2.6 });
    }
  });

  test("sweep: every 100 ms, the depth between 2 and 12 m and the speed between 0.5 and 5 m/s", () => {
    const s = scriptById("sweep");
    expect(s.steps).toHaveLength(600);
    expect(s.durationMs).toBe(60000);
    expect(s.steps.map((x) => x.atMs)).toEqual(
      Array.from({ length: s.steps.length }, (_, i) => i * 100),
    );
    const depths: number[] = [];
    const speeds: number[] = [];
    for (const step of s.steps) {
      const m = JSON.parse(step.message) as { depth: number; sog: number };
      depths.push(m.depth);
      speeds.push(m.sog);
    }
    expect(Math.min(...depths)).toBeGreaterThanOrEqual(2);
    expect(Math.max(...depths)).toBeLessThanOrEqual(12);
    expect(Math.min(...speeds)).toBeGreaterThanOrEqual(0.5);
    expect(Math.max(...speeds)).toBeLessThanOrEqual(5);
    expect(Math.max(...depths) - Math.min(...depths)).toBeGreaterThan(5);
    expect(new Set(depths).size).toBeGreaterThan(50);
  });

  test("dropouts: starts with a silence, and holds a pause above every staleness limit by the margin", () => {
    const s = scriptById("dropouts");
    expect(FIRST_SILENCE_MS).toBe(3000);
    expect(s.steps[0]?.atMs).toBe(3000);
    const longest = Math.max(...DATA_POINTS.map((id) => STALE_MS[id]));
    let pause = 0;
    for (let i = 1; i < s.steps.length; i++) {
      pause = Math.max(pause, (s.steps[i]?.atMs ?? 0) - (s.steps[i - 1]?.atMs ?? 0));
    }
    expect(pause).toBeGreaterThanOrEqual(longest + PAUSE_MARGIN_MS);
    expect(PAUSE_MARGIN_MS).toBeGreaterThanOrEqual(3000);
  });

  test("dropouts, played through take and resolve: nothing, live, no data with the last reading, live again", () => {
    const steps = scriptById("dropouts").steps;
    const bound: Bindings = { depth: "replay", sog: "replay" };
    const connected = new Set(["replay"]);
    const play = (count: number): HeldMap => {
      let held: HeldMap = {};
      for (const step of steps.slice(0, count)) {
        for (const [dp, r] of REPLAY_PROVIDER.decode(step.message, step.atMs, "replay")) {
          held = take(bound, held, "replay", dp, r);
        }
      }
      return held;
    };
    const at = (count: number, now: number, dp: DataPointId): Resolved =>
      resolve(bound, play(count), connected, now)[dp];

    // the first silence: connected, nothing yet
    expect(at(0, (steps[0]?.atMs ?? 0) - 1, "depth")).toEqual({ state: "nodata" });
    // the first reading: live
    expect(at(1, steps[0]?.atMs ?? 0, "depth")).toMatchObject({ state: "live", value: 5 });
    expect(at(1, steps[0]?.atMs ?? 0, "sog")).toMatchObject({ state: "live", value: 1.5 });
    // the pause: after the last reading before it, longer than the limit gives no data and keeps the last one
    let p = 1;
    for (let i = 1; i < steps.length; i++) {
      const gap = (steps[i]?.atMs ?? 0) - (steps[i - 1]?.atMs ?? 0);
      if (gap > (steps[p]?.atMs ?? 0) - (steps[p - 1]?.atMs ?? 0)) p = i;
    }
    const lastBefore = steps[p - 1]?.atMs ?? 0;
    const stale = at(p, lastBefore + STALE_MS.depth + 1, "depth");
    expect(stale).toMatchObject({ state: "nodata", last: { value: 5, receivedAt: lastBefore } });
    expect(at(p, lastBefore + STALE_MS.depth, "depth")).toMatchObject({ state: "live" });
    // the next reading: live again
    expect(at(p + 1, steps[p]?.atMs ?? 0, "depth")).toMatchObject({ state: "live", value: 5 });
    // a reading the page drops changes nothing that is held
    const zero = steps.findIndex((x) => JSON.parse(x.message).depth === 0);
    expect(zero).toBeGreaterThan(p);
    expect(play(zero + 1)).toEqual(play(zero));
    // a speed of 0 is a live speed of 0
    const none = steps.findIndex((x) => JSON.parse(x.message).sog === 0);
    expect(none).toBeGreaterThan(zero);
    expect(at(none + 1, steps[none]?.atMs ?? 0, "sog")).toMatchObject({ state: "live", value: 0 });
    // the recovery: the last step gives the speed back
    expect(at(steps.length, steps.at(-1)?.atMs ?? 0, "sog")).toMatchObject({
      state: "live",
      value: 1.5,
    });
    expect(at(steps.length, steps.at(-1)?.atMs ?? 0, "depth")).toMatchObject({
      state: "live",
      value: 5,
    });
  });

  test("every staleness limit exceeds the period of steady and of sweep", () => {
    for (const id of ["steady", "sweep"]) {
      const s = scriptById(id);
      const period = (s.steps[1]?.atMs ?? 0) - (s.steps[0]?.atMs ?? 0);
      for (const dp of DATA_POINTS) expect(STALE_MS[dp]).toBeGreaterThan(period);
    }
  });

  test("dropouts: holds each kind of reading the page drops, and a speed of 0", () => {
    const readings: [DataPointId, number][] = [];
    for (const step of scriptById("dropouts").steps) {
      for (const [dp, r] of REPLAY_PROVIDER.decode(step.message, 0, "replay"))
        readings.push([dp, r.value]);
    }
    const dropped = readings.filter(([dp, v]) => !isValid(dp, v));
    const kinds = new Set(
      dropped.map(([dp, v]) => `${dp}:${v === 0 ? "zero" : v < 0 ? "negative" : "over"}`),
    );
    expect(kinds).toEqual(new Set(["depth:zero", "depth:over", "sog:negative", "sog:over"]));
    expect(readings.some(([dp, v]) => dp === "sog" && v === 0)).toBe(true);
    expect(readings.filter(([dp, v]) => isValid(dp, v)).length).toBeGreaterThan(5);
  });
});

describe("messagesBetween", () => {
  const s = scriptById("steady");
  const text = (list: readonly string[]): string => list.join("|");
  const one = s.steps[0]?.message ?? "";

  test("a start far below zero wraps to the same phase", () => {
    expect(messagesBetween(s, -61001, -60000)).toEqual([s.steps[59]?.message, one]);
    expect(messagesBetween(s, -121001, -120000)).toEqual([s.steps[59]?.message, one]);
    expect(messagesBetween(s, -60001, -60000)).toEqual([one]);
  });

  test("a window of a few hundred-billionths of a millisecond around a step is read exactly", () => {
    expect(messagesBetween(s, 0, 1e-20)).toEqual([]);
    expect(messagesBetween(s, -1e-20, 0)).toEqual([one]);
    expect(messagesBetween(s, -1e-20, 1000)).toEqual([one, s.steps[1]?.message]);
    expect(messagesBetween(s, -1e-12, 1e-12)).toEqual([one]);
    expect(messagesBetween(s, -1e-20, -5e-21)).toEqual([]);
    expect(messagesBetween(s, 59999.999999999, 60000)).toEqual([one]);
  });

  test("gives the messages after the start and up to and including the end, in order", () => {
    expect(messagesBetween(s, -1, 0)).toEqual([one]);
    expect(messagesBetween(s, 0, 0)).toEqual([]);
    expect(messagesBetween(s, 0, 999)).toEqual([]);
    expect(messagesBetween(s, 0, 1000)).toEqual([s.steps[1]?.message]);
    expect(messagesBetween(s, 999, 1000)).toEqual([s.steps[1]?.message]);
    expect(messagesBetween(s, 1000, 2000)).toEqual([s.steps[2]?.message]);
    expect(messagesBetween(s, 0, 3000)).toHaveLength(3);
  });

  test("applies the repeat: after the last step the script starts again", () => {
    const d = s.durationMs;
    expect(messagesBetween(s, d - 1, d)).toEqual([one]);
    expect(messagesBetween(s, d - 1, d + 1)).toEqual([one]);
    expect(messagesBetween(s, d - 1500, d + 500)).toEqual([s.steps[59]?.message, one]);
    expect(messagesBetween(s, d + 1000, d + 2000)).toEqual([s.steps[2]?.message]);
  });

  test("gives each step once for a span of the duration or more, however long", () => {
    const d = s.durationMs;
    const all = messagesBetween(s, 0, d);
    expect(all).toHaveLength(s.steps.length);
    expect(messagesBetween(s, 50, 50 + d)).toHaveLength(s.steps.length);
    expect(messagesBetween(s, 0, 1000 * d)).toHaveLength(s.steps.length);
    expect(text([...messagesBetween(s, 0, 1000 * d)].sort())).toBe(
      text(s.steps.map((x) => x.message).sort()),
    );
  });

  test("gives a span of the duration or more in order of time after the phase of its start", () => {
    const d = s.durationMs;
    const out = messagesBetween(s, 500, 500 + d);
    expect(out).toHaveLength(s.steps.length);
    expect(out[0]).toBe(s.steps[1]?.message);
    const swept = scriptById("dropouts");
    const ordered = messagesBetween(swept, swept.steps[2]?.atMs ?? 0, 1000 * swept.durationMs);
    expect(ordered[0]).toBe(swept.steps[3]?.message);
    expect(ordered[ordered.length - 1]).toBe(swept.steps[2]?.message);
  });

  test("gives none for input that is not finite, or an end that is not above the start", () => {
    for (const [a, b] of [
      [Number.NaN, 5],
      [0, Number.NaN],
      [0, Number.POSITIVE_INFINITY],
      [Number.NEGATIVE_INFINITY, 0],
      [5, 5],
      [10, 5],
    ] as const) {
      expect(messagesBetween(s, a, b)).toEqual([]);
    }
  });

  test("works on the time of the script, so a start that is far in the past still finds the step", () => {
    const d = s.durationMs;
    expect(messagesBetween(s, 5 * d + 999, 5 * d + 1000)).toEqual([s.steps[1]?.message]);
  });
});

describe("the build marker", () => {
  test("is the string that the build test of a replay build searches for", () => {
    expect(REPLAY_MARKER).toBe("acuteping-replay-provider");
  });
});
