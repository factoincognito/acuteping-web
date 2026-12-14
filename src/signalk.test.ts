import { take } from "./datapoints";
import { SIGNALK_ID, SIGNALK_PROVIDER } from "./signalk";
import type { HeldMap } from "./types";

// The pure part of the Signal K provider (docs/design/live-data-providers.md 2, 3.5, 6).
// The messages are synthetic, written from the Signal K specification 1.7.0 as the design reads it
// (not captured, not checked on a running server); step 5 replaces them with captured ones.

const DEPTH = "environment.depth.belowTransducer";
const SPEED = "navigation.speedOverGround";
const SELF = "vessels.self";
const URN = "vessels.urn:mrn:imo:mmsi:123456789";

// An update has the timestamp the floor rule needs (3.2); the floor itself is tested further down.
const AT = "2026-12-04T12:00:00.000Z";
const AT2 = "2026-12-04T12:00:01.000Z";
const STAMP = Date.parse(AT);

const delta = (context: string | undefined, ...values: [string, unknown][]): string =>
  JSON.stringify({
    ...(context === undefined ? {} : { context }),
    updates: [{ timestamp: AT, values: values.map(([path, value]) => ({ path, value })) }],
  });

const decode = (message: string, self = SELF) => SIGNALK_PROVIDER.decode(message, 1234, self);
const valuesOf = (message: string): number[] => decode(message).map(([, r]) => r.value);

describe("the provider", () => {
  test("names itself and what it provides, with the paths of the design", () => {
    expect(SIGNALK_ID).toBe("signalk");
    expect(SIGNALK_PROVIDER.id).toBe("signalk");
    expect(SIGNALK_PROVIDER.label).toBe("Signal K");
    expect([...SIGNALK_PROVIDER.provides]).toEqual(["depth", "sog"]);
    expect([...SIGNALK_PROVIDER.paths]).toEqual([DEPTH, SPEED]);
    expect(SIGNALK_PROVIDER.defaultContext).toBe(SELF);
  });
});

describe("contextOf", () => {
  const contextOf = (m: string) => SIGNALK_PROVIDER.contextOf(m);

  test("reads the self field of a hello message", () => {
    expect(contextOf(JSON.stringify({ name: "server", version: "1.7.0", self: URN }))).toBe(URN);
  });

  test("gives undefined for a hello without self and for a self that is not a string", () => {
    expect(contextOf(JSON.stringify({ name: "server", version: "1.7.0" }))).toBeUndefined();
    expect(contextOf(JSON.stringify({ self: 5 }))).toBeUndefined();
    expect(contextOf(JSON.stringify({ self: null }))).toBeUndefined();
    expect(contextOf(JSON.stringify({ self: ["a"] }))).toBeUndefined();
    expect(contextOf(JSON.stringify({ self: "" }))).toBeUndefined();
  });

  test("gives undefined for a delta", () => {
    expect(contextOf(delta(SELF, [DEPTH, 4.2]))).toBeUndefined();
  });

  test("gives undefined for malformed input and for JSON that is not an object", () => {
    for (const m of [
      "",
      "{",
      "not json",
      "null",
      "5",
      '"vessels.self"',
      "[]",
      '["self"]',
      "true",
    ]) {
      expect(contextOf(m)).toBeUndefined();
    }
  });

  test("never throws, whatever it is given", () => {
    for (const m of [undefined, null, 5, {}, [], Symbol.iterator] as unknown[]) {
      expect(() => contextOf(m as string)).not.toThrow();
      expect(contextOf(m as string)).toBeUndefined();
    }
    expect(contextOf(`{"self":"${"x".repeat(100_000)}"}`)).toHaveLength(100_000);
  });
});

describe("decode: the documented delta format", () => {
  test("gives the depth for the depth path", () => {
    expect(decode(delta(SELF, [DEPTH, 4.2]))).toEqual([
      ["depth", { value: 4.2, receivedAt: 1234, stamp: STAMP }],
    ]);
  });

  test("gives the speed for the speed path", () => {
    expect(decode(delta(SELF, [SPEED, 2.6]))).toEqual([
      ["sog", { value: 2.6, receivedAt: 1234, stamp: STAMP }],
    ]);
  });

  test("gives both, depth first, when a message holds both", () => {
    expect(decode(delta(SELF, [SPEED, 2.6], [DEPTH, 4.2]))).toEqual([
      ["depth", { value: 4.2, receivedAt: 1234, stamp: STAMP }],
      ["sog", { value: 2.6, receivedAt: 1234, stamp: STAMP }],
    ]);
  });

  test("reads values spread over several updates of one message", () => {
    const m = JSON.stringify({
      context: SELF,
      updates: [
        { timestamp: AT, values: [{ path: DEPTH, value: 4.2 }] },
        { timestamp: AT, values: [{ path: SPEED, value: 2.6 }] },
      ],
    });
    expect(decode(m).map(([id, r]) => [id, r.value])).toEqual([
      ["depth", 4.2],
      ["sog", 2.6],
    ]);
  });

  test("passes the time of receipt through unchanged", () => {
    const out = SIGNALK_PROVIDER.decode(delta(SELF, [DEPTH, 4.2]), 98765.4321, SELF);
    expect(out.map(([, r]) => r.receivedAt)).toEqual([98765.4321]);
  });

  test("a speed of 0 is a reading (judging it is `take`'s work)", () => {
    expect(decode(delta(SELF, [SPEED, 0]))).toEqual([
      ["sog", { value: 0, receivedAt: 1234, stamp: STAMP }],
    ]);
  });

  test("a value that `take` will drop is still passed on, so that the shell decides", () => {
    expect(decode(delta(SELF, [DEPTH, -3])).map(([, r]) => r.value)).toEqual([-3]);
    expect(decode(delta(SELF, [DEPTH, 0])).map(([, r]) => r.value)).toEqual([0]);
  });

  test("ignores the fields it does not read (source, timestamp, other paths)", () => {
    const m = JSON.stringify({
      context: SELF,
      updates: [
        {
          source: { label: "sounder", type: "NMEA0183" },
          $source: "sounder.SD",
          timestamp: "2026-12-02T10:00:00.000Z",
          values: [
            { path: "navigation.courseOverGroundTrue", value: 1.2 },
            { path: "environment.depth.belowKeel", value: 9 },
            { path: "environment.depth.belowSurface", value: 9 },
            { path: DEPTH, value: 4.2 },
          ],
        },
      ],
    });
    expect(decode(m).map(([id, r]) => [id, r.value])).toEqual([["depth", 4.2]]);
  });
});

describe("decode: the context", () => {
  test("a delta of the own vessel's context is read, with either form of it", () => {
    expect(decode(delta(SELF, [DEPTH, 4.2]), SELF)).toHaveLength(1);
    expect(decode(delta(URN, [DEPTH, 4.2]), URN)).toHaveLength(1);
  });

  test("a delta of any other context gives nothing", () => {
    expect(decode(delta("vessels.urn:mrn:imo:mmsi:987654321", [DEPTH, 4.2]), URN)).toEqual([]);
    expect(decode(delta("atons.urn:mrn:imo:mmsi:123456789", [DEPTH, 4.2]), URN)).toEqual([]);
    expect(decode(delta(URN, [DEPTH, 4.2]), SELF)).toEqual([]);
  });

  test("the form of the context is not translated: `vessels.self` is not read as the urn (unchecked, step 5)", () => {
    expect(decode(delta(SELF, [DEPTH, 4.2]), URN)).toEqual([]);
  });

  test("a delta with no context gives nothing", () => {
    expect(decode(delta(undefined, [DEPTH, 4.2]))).toEqual([]);
  });

  test("a context that is not a string gives nothing", () => {
    for (const context of [5, null, true, {}, [SELF]]) {
      const m = JSON.stringify({ context, updates: [{ values: [{ path: DEPTH, value: 4.2 }] }] });
      expect(decode(m)).toEqual([]);
    }
  });
});

describe("decode: several values for one path", () => {
  // `decode` gives every finite value in message order, depth entries before sog entries, and the
  // shell feeds each to `take`; `take` keeps the last one that the page accepts (3.2, 3.3).
  const pairs = (message: string): [string, number][] =>
    decode(message).map(([id, r]) => [id, r.value]);

  test("every finite value of a path is given, in the order of the message", () => {
    expect(pairs(delta(SELF, [DEPTH, 4.2], [DEPTH, 4.3], [DEPTH, 4.4]))).toEqual([
      ["depth", 4.2],
      ["depth", 4.3],
      ["depth", 4.4],
    ]);
  });

  test("the order runs across the updates of a message", () => {
    const m = JSON.stringify({
      context: SELF,
      updates: [
        { timestamp: AT, values: [{ path: DEPTH, value: 4.2 }] },
        { timestamp: AT2, values: [{ path: DEPTH, value: 5.1 }] },
      ],
    });
    expect(pairs(m)).toEqual([
      ["depth", 4.2],
      ["depth", 5.1],
    ]);
  });

  test("values that are not finite numbers are left out and the others kept", () => {
    expect(pairs(delta(SELF, [DEPTH, 4.2], [DEPTH, null], [DEPTH, "x"], [DEPTH, 4.3]))).toEqual([
      ["depth", 4.2],
      ["depth", 4.3],
    ]);
    const m = `{"context":"${SELF}","updates":[{"timestamp":"${AT}","values":[{"path":"${DEPTH}","value":4.2},{"path":"${DEPTH}","value":1e999}]}]}`;
    expect(pairs(m)).toEqual([["depth", 4.2]]);
  });

  test("the entries of the depth come before those of the speed, each in message order", () => {
    expect(pairs(delta(SELF, [DEPTH, 4.2], [SPEED, 1], [DEPTH, 4.3], [SPEED, 2]))).toEqual([
      ["depth", 4.2],
      ["depth", 4.3],
      ["sog", 1],
      ["sog", 2],
    ]);
  });

  test("a bad item before a good one does not stop the reading of the rest", () => {
    const m = JSON.stringify({
      context: SELF,
      updates: [
        null,
        {
          timestamp: AT,
          values: [
            null,
            { path: 5, value: 1 },
            { path: DEPTH, value: "x" },
            { path: DEPTH, value: 4.2 },
          ],
        },
        { timestamp: AT, values: "x" },
        { timestamp: AT, values: [{ path: SPEED, value: 2 }] },
      ],
    });
    expect(pairs(m)).toEqual([
      ["depth", 4.2],
      ["sog", 2],
    ]);
  });
});

describe("decode and take together (3.2, 3.3)", () => {
  // What the page holds after one message: each reading goes to `take`, in the order `decode` gave it.
  const held = (message: string, id: "depth" | "sog"): number | undefined => {
    let h: HeldMap = {};
    for (const [point, r] of decode(message))
      h = take({ depth: SIGNALK_ID, sog: SIGNALK_ID }, h, SIGNALK_ID, point, r);
    return h[id]?.accepted?.value;
  };

  test("a value that the page drops after a good one does not erase the good one", () => {
    expect(held(delta(SELF, [DEPTH, 4.2], [DEPTH, -1]), "depth")).toBe(4.2);
    expect(held(delta(SELF, [DEPTH, 4.2], [DEPTH, 0]), "depth")).toBe(4.2);
    expect(held(delta(SELF, [SPEED, 2], [SPEED, -0.5]), "sog")).toBe(2);
  });

  test("a value that is not finite after a good one does not erase it", () => {
    const m = `{"context":"${SELF}","updates":[{"timestamp":"${AT}","values":[{"path":"${DEPTH}","value":5},{"path":"${DEPTH}","value":1e999}]}]}`;
    expect(held(m, "depth")).toBe(5);
  });

  test("the last accepted value wins", () => {
    expect(held(delta(SELF, [DEPTH, 4.2], [DEPTH, -1], [DEPTH, 4.4]), "depth")).toBe(4.4);
    expect(held(delta(SELF, [SPEED, 2], [SPEED, 0]), "sog")).toBe(0);
  });

  test("a message with only values that the page drops leaves nothing held", () => {
    expect(held(delta(SELF, [DEPTH, -1], [DEPTH, 0]), "depth")).toBeUndefined();
  });
});

describe("decode: what gives no reading", () => {
  test("a null value, a non-number and a number as text", () => {
    for (const value of [null, "4.2", "NaN", true, false, [4.2], { value: 4.2 }, {}]) {
      expect(decode(delta(SELF, [DEPTH, value]))).toEqual([]);
    }
  });

  test("a number that is not finite (1e999 reads as Infinity)", () => {
    expect(
      decode(`{"context":"${SELF}","updates":[{"values":[{"path":"${DEPTH}","value":1e999}]}]}`),
    ).toEqual([]);
    expect(
      decode(`{"context":"${SELF}","updates":[{"values":[{"path":"${DEPTH}","value":-1e999}]}]}`),
    ).toEqual([]);
  });

  test("other paths, including the depths the design does not read", () => {
    expect(decode(delta(SELF, ["environment.depth.belowKeel", 4.2]))).toEqual([]);
    expect(decode(delta(SELF, ["environment.depth.belowSurface", 4.2]))).toEqual([]);
    expect(decode(delta(SELF, ["navigation.speedThroughWater", 4.2]))).toEqual([]);
    expect(decode(delta(SELF, [`${DEPTH}.x`, 4.2]))).toEqual([]);
    expect(decode(delta(SELF, [DEPTH.toUpperCase(), 4.2]))).toEqual([]);
    expect(decode(delta(SELF, ["", 4.2]))).toEqual([]);
  });

  test("a path that is not a string", () => {
    const m = JSON.stringify({
      context: SELF,
      updates: [
        {
          timestamp: AT,
          values: [{ path: 5, value: 4.2 }, { path: null, value: 4.2 }, { value: 4.2 }],
        },
      ],
    });
    expect(decode(m)).toEqual([]);
  });

  test("path names that are properties of every object", () => {
    for (const path of [
      "__proto__",
      "constructor",
      "toString",
      "hasOwnProperty",
      "prototype",
      "valueOf",
    ]) {
      expect(decode(delta(SELF, [path, 4.2]))).toEqual([]);
    }
  });

  test("a message with no updates, updates that are not a list, or values that are not a list", () => {
    expect(decode(JSON.stringify({ context: SELF }))).toEqual([]);
    expect(decode(JSON.stringify({ context: SELF, updates: [] }))).toEqual([]);
    expect(decode(JSON.stringify({ context: SELF, updates: "x" }))).toEqual([]);
    expect(decode(JSON.stringify({ context: SELF, updates: {} }))).toEqual([]);
    expect(decode(JSON.stringify({ context: SELF, updates: [{}] }))).toEqual([]);
    expect(decode(JSON.stringify({ context: SELF, updates: [{ values: "x" }] }))).toEqual([]);
    expect(
      decode(JSON.stringify({ context: SELF, updates: [{ timestamp: AT, values: {} }] })),
    ).toEqual([]);
    expect(
      decode(
        JSON.stringify({
          context: SELF,
          updates: [null, 5, "x", [], { timestamp: AT, values: [null, 5, "x", []] }],
        }),
      ),
    ).toEqual([]);
  });

  test("a hello message, a heartbeat and a message of another kind", () => {
    expect(decode(JSON.stringify({ name: "server", version: "1.7.0", self: SELF }))).toEqual([]);
    expect(decode(JSON.stringify({ requestId: "1", state: "COMPLETED", statusCode: 200 }))).toEqual(
      [],
    );
    expect(decode(JSON.stringify({ context: SELF, put: [{ path: DEPTH, value: 4.2 }] }))).toEqual(
      [],
    );
  });
});

describe("decode is total", () => {
  test("malformed input and JSON that is not an object give nothing and do not throw", () => {
    for (const m of [
      "",
      " ",
      "{",
      "}",
      "not json",
      "null",
      "5",
      "true",
      '"x"',
      "[]",
      "[1,2]",
      "{]",
      "\u0000",
    ]) {
      expect(() => decode(m)).not.toThrow();
      expect(decode(m)).toEqual([]);
    }
  });

  test("an input that is not a string gives nothing and does not throw", () => {
    for (const m of [undefined, null, 5, {}, [], Symbol.iterator] as unknown[]) {
      expect(() => decode(m as string)).not.toThrow();
      expect(decode(m as string)).toEqual([]);
    }
  });

  test("a context that is not a string is not a context to compare with", () => {
    expect(() =>
      SIGNALK_PROVIDER.decode(delta(SELF, [DEPTH, 4.2]), 1, undefined as unknown as string),
    ).not.toThrow();
    expect(
      SIGNALK_PROVIDER.decode(delta(SELF, [DEPTH, 4.2]), 1, undefined as unknown as string),
    ).toEqual([]);
  });

  test("__proto__ as a key of the message does not change what is read", () => {
    const m = `{"__proto__":{"context":"${SELF}","updates":[{"timestamp":"${AT}","values":[{"path":"${DEPTH}","value":4.2}]}]}}`;
    expect(decode(m)).toEqual([]);
    const n = `{"context":"${SELF}","updates":[{"timestamp":"${AT}","values":[{"__proto__":{"path":"${DEPTH}"},"value":4.2}]}]}`;
    expect(decode(n)).toEqual([]);
  });

  test("a very large message returns", () => {
    const values = Array.from({ length: 200_000 }, (_, i) => ({
      path: i % 2 ? DEPTH : "x.y",
      value: i,
    }));
    const m = JSON.stringify({ context: SELF, updates: [{ timestamp: AT, values }] });
    const out = decode(m);
    expect(out).toHaveLength(100_000);
    expect(out.every(([id]) => id === "depth")).toBe(true);
    expect(out.at(-1)?.[1].value).toBe(199_999);
  });

  test("deeply nested JSON returns", () => {
    const deep = `${"[".repeat(20_000)}${"]".repeat(20_000)}`;
    expect(() => decode(deep)).not.toThrow();
    expect(decode(deep)).toEqual([]);
    const nested = `{"context":"${SELF}","updates":[{"timestamp":"${AT}","values":[{"path":"${DEPTH}","value":4.2,"x":${deep}}]}]}`;
    expect(() => decode(nested)).not.toThrow();
    expect(valuesOf(nested)).toEqual([4.2]);
  });

  test("does not change the message or keep state between calls", () => {
    const m = delta(SELF, [DEPTH, 4.2]);
    expect(decode(m)).toEqual(decode(m));
    expect(valuesOf(delta(SELF, [DEPTH, 5]))).toEqual([5]);
  });
});

// The floor rule (docs/design/live-data-providers.md 3.2). Timestamps are the server's own: the hello's and
// each update's. A reading counts as new only if its timestamp exceeds the floor of its data point. The
// first values below are from a Signal K server 2.38.0 with the SKsim plug-in, by hand, 2026-12-04, with
// the identifiers removed: stored values arrived after a subscribe message with `sendCachedValues=false`,
// 89 s and 0.56 s older than the hello.

const HELLO_AT = "2026-12-04T12:12:31.705Z";
const HELLO_MS = Date.parse(HELLO_AT);

const helloAt = (timestamp: unknown): string =>
  JSON.stringify({ name: "signalk-server", version: "2.38.0", self: URN, timestamp });

const stamped = (timestamp: unknown, ...values: [string, unknown][]): string =>
  JSON.stringify({
    context: URN,
    updates: [{ timestamp, values: values.map(([path, value]) => ({ path, value })) }],
  });

const decodeFloor = (message: string, floors: Parameters<typeof SIGNALK_PROVIDER.decode>[3]) =>
  SIGNALK_PROVIDER.decode(message, 1234, URN, floors);

describe("floorOf", () => {
  test("gives the timestamp of a hello message, in milliseconds since the epoch", () => {
    expect(SIGNALK_PROVIDER.floorOf(helloAt(HELLO_AT))).toBe(HELLO_MS);
    expect(SIGNALK_PROVIDER.floorOf(helloAt(HELLO_AT))).toBe(1_796_386_351_705);
  });

  test("reads an offset and a missing fraction of a second", () => {
    expect(SIGNALK_PROVIDER.floorOf(helloAt("2026-12-04T13:12:31.705+01:00"))).toBe(HELLO_MS);
    expect(SIGNALK_PROVIDER.floorOf(helloAt("2026-12-04T12:12:31Z"))).toBe(HELLO_MS - 705);
  });

  test("gives undefined for a hello with no timestamp or one that is not a time of the documented form", () => {
    expect(SIGNALK_PROVIDER.floorOf(JSON.stringify({ self: URN }))).toBeUndefined();
    for (const bad of [
      7,
      null,
      true,
      {},
      [],
      "",
      "yesterday",
      "2026-12-04",
      "2026-12-04 12:12:31Z",
      "2026-12-04T12:12:31",
      "2026-13-04T12:12:31Z",
      "12/04/2026",
    ]) {
      expect(SIGNALK_PROVIDER.floorOf(helloAt(bad))).toBeUndefined();
    }
  });

  test("gives undefined for a delta, malformed input and anything that is not an object", () => {
    expect(SIGNALK_PROVIDER.floorOf(stamped(HELLO_AT, [DEPTH, 4.2]))).toBeUndefined();
    for (const bad of ["", "{", "null", "7", '"x"', "[]", "[1]"]) {
      expect(SIGNALK_PROVIDER.floorOf(bad)).toBeUndefined();
    }
    expect(() => SIGNALK_PROVIDER.floorOf(undefined as unknown as string)).not.toThrow();
    expect(SIGNALK_PROVIDER.floorOf(undefined as unknown as string)).toBeUndefined();
  });
});

describe("decode: the floor", () => {
  const floors = { depth: HELLO_MS, sog: HELLO_MS };

  test("gives a reading whose timestamp exceeds the floor, with that timestamp as its stamp", () => {
    const at = "2026-12-04T12:12:32.000Z";
    expect(decodeFloor(stamped(at, [DEPTH, 4.2]), floors)).toEqual([
      ["depth", { value: 4.2, receivedAt: 1234, stamp: Date.parse(at) }],
    ]);
  });

  test("a stored value, 89 seconds older than the hello, gives nothing", () => {
    expect(decodeFloor(stamped("2026-12-04T12:11:02.673Z", [DEPTH, 4.45]), floors)).toEqual([]);
    expect(decodeFloor(stamped("2026-12-04T12:11:02.672Z", [SPEED, 2.19]), floors)).toEqual([]);
  });

  test("a stored value 0.56 seconds older than the hello gives nothing", () => {
    expect(decodeFloor(stamped("2026-12-04T12:12:31.145Z", [DEPTH, 4.45]), floors)).toEqual([]);
  });

  test("a reading with the timestamp of the floor gives nothing, one a millisecond newer does", () => {
    expect(decodeFloor(stamped(HELLO_AT, [DEPTH, 4.2]), floors)).toEqual([]);
    expect(decodeFloor(stamped("2026-12-04T12:12:31.706Z", [DEPTH, 4.2]), floors)).toHaveLength(1);
  });

  test("the floor of one data point does not hold back the other", () => {
    const m = JSON.stringify({
      context: URN,
      updates: [
        { timestamp: "2026-12-04T12:12:40.000Z", values: [{ path: DEPTH, value: 4.2 }] },
        { timestamp: "2026-12-04T12:12:33.000Z", values: [{ path: SPEED, value: 2.6 }] },
      ],
    });
    const out = decodeFloor(m, { depth: Date.parse("2026-12-04T12:12:39.000Z") }).map(([id, r]) => [
      id,
      r.value,
    ]);
    expect(out).toEqual([
      ["depth", 4.2],
      ["sog", 2.6],
    ]);
    expect(
      decodeFloor(m, { depth: Date.parse("2026-12-04T12:12:41.000Z") }).map(([id]) => id),
    ).toEqual(["sog"]);
  });

  test("with no floor for a data point, any timestamp of the documented form counts", () => {
    expect(decodeFloor(stamped("1970-01-01T00:00:00.000Z", [DEPTH, 4.2]), {})).toHaveLength(1);
    expect(SIGNALK_PROVIDER.decode(stamped(HELLO_AT, [DEPTH, 4.2]), 1, URN)).toHaveLength(1);
  });

  test("a reading with no timestamp, or one that is not a time of the documented form, gives nothing", () => {
    const noStamp = JSON.stringify({
      context: URN,
      updates: [{ values: [{ path: DEPTH, value: 4.2 }] }],
    });
    expect(decodeFloor(noStamp, {})).toEqual([]);
    expect(decodeFloor(noStamp, floors)).toEqual([]);
    for (const bad of [
      7,
      null,
      true,
      {},
      [],
      "",
      "yesterday",
      "2026-12-04",
      "2026-12-04T12:12:32",
    ]) {
      expect(decodeFloor(stamped(bad, [DEPTH, 4.2]), {})).toEqual([]);
    }
  });

  test("an update with no timestamp does not hold back the update after it", () => {
    const m = JSON.stringify({
      context: URN,
      updates: [
        { values: [{ path: DEPTH, value: 1 }] },
        { timestamp: "2026-12-04T12:12:33.000Z", values: [{ path: DEPTH, value: 2 }] },
      ],
    });
    expect(decodeFloor(m, floors).map(([, r]) => r.value)).toEqual([2]);
  });

  test("the updates of one message are held to the floor in order: a second update must exceed the first", () => {
    const m = (second: string): string =>
      JSON.stringify({
        context: URN,
        updates: [
          { timestamp: "2026-12-04T12:12:33.000Z", values: [{ path: DEPTH, value: 1 }] },
          { timestamp: second, values: [{ path: DEPTH, value: 2 }] },
        ],
      });
    expect(decodeFloor(m("2026-12-04T12:12:34.000Z"), floors).map(([, r]) => r.value)).toEqual([
      1, 2,
    ]);
    expect(decodeFloor(m("2026-12-04T12:12:33.000Z"), floors).map(([, r]) => r.value)).toEqual([1]);
    expect(decodeFloor(m("2026-12-04T12:12:32.000Z"), floors).map(([, r]) => r.value)).toEqual([1]);
  });

  test("the values of one update share its timestamp and are all given, in order", () => {
    const m = stamped("2026-12-04T12:12:33.000Z", [DEPTH, 1], [DEPTH, 2], [SPEED, 3], [SPEED, 4]);
    expect(decodeFloor(m, floors).map(([id, r]) => [id, r.value])).toEqual([
      ["depth", 1],
      ["depth", 2],
      ["sog", 3],
      ["sog", 4],
    ]);
  });

  test("keeps the order of the design: depth entries before speed entries", () => {
    const m = stamped("2026-12-04T12:12:33.000Z", [SPEED, 3], [DEPTH, 1]);
    expect(decodeFloor(m, floors).map(([id]) => id)).toEqual(["depth", "sog"]);
  });

  test("does not change the floors it is given, and keeps no state between calls", () => {
    const given = Object.freeze({ depth: HELLO_MS, sog: HELLO_MS });
    const m = stamped("2026-12-04T12:12:33.000Z", [DEPTH, 1]);
    expect(decodeFloor(m, given)).toEqual(decodeFloor(m, given));
    expect(given).toEqual({ depth: HELLO_MS, sog: HELLO_MS });
  });

  test("a message of another context gives nothing whatever its timestamp", () => {
    const m = JSON.stringify({
      context: "vessels.other",
      updates: [{ timestamp: "2026-12-04T12:12:40.000Z", values: [{ path: DEPTH, value: 4.2 }] }],
    });
    expect(decodeFloor(m, floors)).toEqual([]);
  });
});

// The timestamp form of 3.2: ISO 8601 with a zone, and a time that exists. The first review of the floor rule
// found `Date.parse` moving a day that does not exist (30 February) to another day, which put a floor
// two days ahead.
describe("the form of a timestamp (3.2)", () => {
  const BASE = Date.parse("2026-12-04T12:00:00.000Z");
  const NOT_TIMES = [
    "2026-02-30T12:00:00Z",
    "2025-02-29T12:00:00Z",
    "2026-04-31T12:00:00Z",
    "2026-00-04T12:00:00Z",
    "2026-12-00T12:00:00Z",
    "2026-12-32T12:00:00Z",
    "2026-12-04T24:00:00Z",
    "2026-12-04T25:00:00Z",
    "2026-12-04T12:60:00Z",
    "2026-12-04T12:00:60Z",
    "2026-12-04T23:59:60Z",
    "2026-12-04T12:00:00+24:00",
    "2026-12-04T12:00:00+23:60",
    "2026-12-04T12:00:00+0100",
    "2026-12-04T12:00:00+01",
    "2026-12-04T12:00:00.Z",
    "2026-12-04T12:00:00z",
    " 2026-12-04T12:00:00Z",
    "2026-12-04T12:00:00Z ",
  ];
  const TIMES: [string, number][] = [
    ["2026-12-04T12:00:00Z", BASE],
    ["2026-12-04T12:00:00.7Z", BASE + 700],
    ["2026-12-04T12:00:00.12Z", BASE + 120],
    ["2026-12-04T12:00:00.123Z", BASE + 123],
    ["2026-12-04T12:00:00.1239Z", BASE + 123],
    ["2026-12-04T12:00:00.1234567Z", BASE + 123],
    ["2026-12-04T13:00:00+01:00", BASE],
    ["2026-12-04T10:30:00-01:30", BASE],
    ["2026-12-04T12:00:00+23:59", BASE - (23 * 60 + 59) * 60_000],
    ["2024-02-29T12:00:00Z", Date.parse("2024-02-29T12:00:00Z")],
    ["2026-12-04T00:00:00Z", BASE - 12 * 3_600_000],
    ["2026-12-04T23:59:59Z", BASE + (11 * 3600 + 3599) * 1000],
  ];

  test("floorOf gives undefined for a time that does not exist or is not of the form", () => {
    for (const bad of NOT_TIMES)
      expect([bad, SIGNALK_PROVIDER.floorOf(helloAt(bad))]).toEqual([bad, undefined]);
  });

  test("floorOf gives the time of every form that is documented, with the millisecond", () => {
    for (const [text, ms] of TIMES)
      expect([text, SIGNALK_PROVIDER.floorOf(helloAt(text))]).toEqual([text, ms]);
  });

  test("decode gives nothing for an update with a time that does not exist or is not of the form", () => {
    for (const bad of NOT_TIMES)
      expect([bad, decodeFloor(stamped(bad, [DEPTH, 4.2]), {})]).toEqual([bad, []]);
  });

  test("decode gives the reading, with its stamp, for every form that is documented", () => {
    for (const [text, ms] of TIMES) {
      expect([text, decodeFloor(stamped(text, [DEPTH, 4.2]), {}).map(([, r]) => r.stamp)]).toEqual([
        text,
        [ms],
      ]);
    }
  });

  test("a time that does not exist puts no floor in the future: the next reading still counts", () => {
    const floors = { depth: SIGNALK_PROVIDER.floorOf(helloAt(HELLO_AT)) ?? Number.NaN };
    expect(SIGNALK_PROVIDER.floorOf(helloAt("2026-02-30T12:00:00Z"))).toBeUndefined();
    expect(decodeFloor(stamped("2026-12-04T12:12:32.000Z", [DEPTH, 4.2]), floors)).toHaveLength(1);
  });
});

describe("floorOf: only a hello gives a floor (3.2)", () => {
  test("a delta with a timestamp of its own at the top gives undefined", () => {
    const delta = JSON.stringify({ context: URN, timestamp: HELLO_AT, updates: [] });
    expect(SIGNALK_PROVIDER.floorOf(delta)).toBeUndefined();
    const withValues = JSON.stringify({
      context: URN,
      timestamp: HELLO_AT,
      updates: [{ timestamp: HELLO_AT, values: [{ path: DEPTH, value: 4.2 }] }],
    });
    expect(SIGNALK_PROVIDER.floorOf(withValues)).toBeUndefined();
  });

  test("a message that has a timestamp and no `self` gives undefined, as `contextOf` does for it", () => {
    expect(
      SIGNALK_PROVIDER.floorOf(
        JSON.stringify({ requestId: "1", state: "COMPLETED", timestamp: HELLO_AT }),
      ),
    ).toBeUndefined();
    expect(
      SIGNALK_PROVIDER.floorOf(JSON.stringify({ self: "", timestamp: HELLO_AT })),
    ).toBeUndefined();
    expect(
      SIGNALK_PROVIDER.floorOf(JSON.stringify({ self: 5, timestamp: HELLO_AT })),
    ).toBeUndefined();
  });

  test("a hello, with `self` and a timestamp, gives it, and so does one that also names the server", () => {
    expect(SIGNALK_PROVIDER.floorOf(JSON.stringify({ self: URN, timestamp: HELLO_AT }))).toBe(
      HELLO_MS,
    );
    expect(SIGNALK_PROVIDER.floorOf(helloAt(HELLO_AT))).toBe(HELLO_MS);
  });
});
