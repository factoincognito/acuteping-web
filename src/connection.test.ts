import {
  BACKOFF_CAP_MS,
  BACKOFF_FACTOR,
  BACKOFF_FIRST_MS,
  connectionStateOf,
  frameWithinLimit,
  MAX_FRAME_CHARS,
  nextDelayMs,
  parseAddress,
  raiseFloors,
  SILENCE_MS,
  streamUrl,
  subscribeMessage,
} from "./connection";

// The pure parts of a live connection (docs/design/live-data-providers.md 3.5, 3.7, 3.12).

const accepted = (text: unknown): string | undefined => {
  const r = parseAddress(text);
  return r.ok ? r.address : undefined;
};

describe("parseAddress", () => {
  test("accepts ws and wss, in any letter case, and keeps the address as entered", () => {
    expect(accepted("ws://192.168.1.5:3000/signalk/v1/stream")).toBe(
      "ws://192.168.1.5:3000/signalk/v1/stream",
    );
    expect(accepted("wss://helm.local:3443/signalk/v1/stream")).toBe(
      "wss://helm.local:3443/signalk/v1/stream",
    );
    expect(accepted("WSS://Helm.Local/x")).toBe("WSS://Helm.Local/x");
    expect(accepted("Ws://boat/x")).toBe("Ws://boat/x");
  });

  test("accepts a name, an IPv4 address and an IPv6 address in brackets", () => {
    expect(accepted("ws://boat")).toBe("ws://boat");
    expect(accepted("ws://10.0.0.7:80/stream")).toBe("ws://10.0.0.7:80/stream");
    expect(accepted("ws://[fe80::1]:3000/stream")).toBe("ws://[fe80::1]:3000/stream");
    expect(accepted("ws://[::1]/stream")).toBe("ws://[::1]/stream");
  });

  test("accepts an empty path and a trailing slash as entered, and trims the entry", () => {
    expect(accepted("ws://boat:3000")).toBe("ws://boat:3000");
    expect(accepted("ws://boat:3000/")).toBe("ws://boat:3000/");
    expect(accepted("  ws://boat:3000/a/  ")).toBe("ws://boat:3000/a/");
  });

  test("accepts the ports 1 to 65535 and no others", () => {
    expect(accepted("ws://boat:1/x")).toBe("ws://boat:1/x");
    expect(accepted("ws://boat:65535/x")).toBe("ws://boat:65535/x");
    expect(accepted("ws://boat:0/x")).toBeUndefined();
    expect(accepted("ws://boat:65536/x")).toBeUndefined();
    expect(accepted("ws://boat:999999999999/x")).toBeUndefined();
    expect(accepted("ws://boat:/x")).toBeUndefined();
    expect(accepted("ws://boat:ab/x")).toBeUndefined();
  });

  test("rejects another scheme, an empty host and a missing scheme", () => {
    expect(accepted("http://boat/x")).toBeUndefined();
    expect(accepted("https://boat/x")).toBeUndefined();
    expect(accepted("boat:3000/x")).toBeUndefined();
    expect(accepted("//boat/x")).toBeUndefined();
    expect(accepted("ws://")).toBeUndefined();
    expect(accepted("ws:///x")).toBeUndefined();
    expect(accepted("ws://:3000/x")).toBeUndefined();
    expect(accepted("")).toBeUndefined();
  });

  test("rejects white space, credentials, a query and a fragment", () => {
    expect(accepted("ws://bo at/x")).toBeUndefined();
    expect(accepted("ws://boat/a b")).toBeUndefined();
    expect(accepted("ws://boat/x\n")).toBe("ws://boat/x");
    expect(accepted("ws://user:pass@boat/x")).toBeUndefined();
    expect(accepted("ws://user@boat/x")).toBeUndefined();
    expect(accepted("ws://boat/x?token=1")).toBeUndefined();
    expect(accepted("ws://boat/x#frag")).toBeUndefined();
    expect(accepted("ws://boat/x?")).toBeUndefined();
    expect(accepted("ws://boat/x#")).toBeUndefined();
  });

  test("accepts a name with an underscore or a trailing dot, and a port with leading zeros as entered", () => {
    expect(accepted("ws://signalk_server:3000/x")).toBe("ws://signalk_server:3000/x");
    expect(accepted("ws://boat./x")).toBe("ws://boat./x");
    expect(accepted("ws://boat:08080/x")).toBe("ws://boat:08080/x");
    expect(accepted("ws://[::ffff:192.168.1.5]:3000/x")).toBe("ws://[::ffff:192.168.1.5]:3000/x");
    expect(accepted("ws://[2001:db8:0:0:0:0:0:1]/x")).toBe("ws://[2001:db8:0:0:0:0:0:1]/x");
  });

  test("rejects an IPv4 address that is not one, and an IPv6 address that is not one", () => {
    for (const bad of [
      "ws://999.999.999.999/x",
      "ws://1.2.3/x",
      "ws://1.2.3.4.5/x",
      "ws://256.1.1.1/x",
      "ws://[]/x",
      "ws://[:]/x",
      "ws://[1]/x",
      "ws://[1:2:3]/x",
      "ws://[1::2::3]/x",
      "ws://[12345::1]/x",
      "ws://[g::1]/x",
      "ws://[1:2:3:4:5:6:7:8:9]/x",
      "ws://[fe80::1/x",
      "ws://fe80::1]/x",
    ]) {
      expect(accepted(bad)).toBeUndefined();
    }
    expect(accepted("ws://255.255.255.255/x")).toBe("ws://255.255.255.255/x");
    expect(accepted("ws://0.0.0.0/x")).toBe("ws://0.0.0.0/x");
  });

  test("rejects a port with a space in it and an @ in the path", () => {
    expect(accepted("ws://boat:80 80/x")).toBeUndefined();
    expect(accepted("ws://h/a@b")).toBeUndefined();
  });

  test("rejects an input that is not a string, and a rejected entry carries a message", () => {
    for (const bad of [undefined, null, 7, {}, ["ws://boat/x"]]) {
      expect(parseAddress(bad).ok).toBe(false);
    }
    const r = parseAddress("http://boat");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message.length).toBeGreaterThan(0);
  });
});

describe("streamUrl", () => {
  test("adds the query of the subscription to the address as entered", () => {
    expect(streamUrl("ws://boat:3000/signalk/v1/stream")).toBe(
      "ws://boat:3000/signalk/v1/stream?subscribe=none&sendCachedValues=false",
    );
    expect(streamUrl("wss://boat")).toBe("wss://boat?subscribe=none&sendCachedValues=false");
    expect(streamUrl("ws://boat/")).toBe("ws://boat/?subscribe=none&sendCachedValues=false");
  });
});

describe("subscribeMessage", () => {
  test("asks for the paths it is given, for the context it is given, as they come (3.5)", () => {
    const text = subscribeMessage("vessels.self", ["a.b", "c.d"]);
    expect(JSON.parse(text)).toEqual({
      context: "vessels.self",
      subscribe: [
        { path: "a.b", policy: "instant" },
        { path: "c.d", policy: "instant" },
      ],
    });
  });

  test("names no period: a resent value would carry an old timestamp and never count (3.2)", () => {
    expect(subscribeMessage("vessels.self", ["a.b"])).not.toMatch(/period|fixed/);
  });

  test("writes a context or a path that holds quotes as text, never as structure", () => {
    const text = subscribeMessage('v"}],"x":[', ['p"q']);
    const parsed = JSON.parse(text) as { context: string; subscribe: { path: string }[] };
    expect(parsed.context).toBe('v"}],"x":[');
    expect(parsed.subscribe[0]?.path).toBe('p"q');
  });
});

describe("nextDelayMs", () => {
  test("starts at the first delay, grows, and stops at the cap", () => {
    expect(nextDelayMs(0)).toBe(BACKOFF_FIRST_MS);
    expect(nextDelayMs(1)).toBeGreaterThan(nextDelayMs(0));
    expect(nextDelayMs(2)).toBeGreaterThanOrEqual(nextDelayMs(1));
    for (const n of [0, 1, 2, 3, 4, 5, 6, 10]) {
      expect(nextDelayMs(n)).toBe(Math.min(BACKOFF_CAP_MS, BACKOFF_FIRST_MS * BACKOFF_FACTOR ** n));
    }
    expect(nextDelayMs(1000)).toBe(BACKOFF_CAP_MS);
  });

  test("is always finite and between the first delay and the cap, for any input", () => {
    for (const n of [
      Number.NaN,
      -1,
      -1e9,
      0.5,
      3.7,
      1e9,
      1e308,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      const d = nextDelayMs(n);
      expect(Number.isFinite(d)).toBe(true);
      expect(d).toBeGreaterThanOrEqual(BACKOFF_FIRST_MS);
      expect(d).toBeLessThanOrEqual(BACKOFF_CAP_MS);
    }
  });
});

describe("frameWithinLimit", () => {
  test("accepts a string up to the limit and rejects one over it", () => {
    expect(frameWithinLimit("x".repeat(MAX_FRAME_CHARS))).toBe(true);
    expect(frameWithinLimit("x".repeat(MAX_FRAME_CHARS + 1))).toBe(false);
    expect(frameWithinLimit("")).toBe(true);
  });

  test("counts UTF-16 code units, so a character outside the basic plane counts as two", () => {
    expect(frameWithinLimit(`${"x".repeat(MAX_FRAME_CHARS - 2)}😀`)).toBe(true);
    expect(frameWithinLimit(`${"x".repeat(MAX_FRAME_CHARS - 1)}😀`)).toBe(false);
  });

  test("rejects a frame that is not a string", () => {
    for (const bad of [undefined, null, 7, {}, new ArrayBuffer(4), ["a"]]) {
      expect(frameWithinLimit(bad)).toBe(false);
    }
  });
});

describe("the constants of a connection", () => {
  test("the first delay is below the cap", () => {
    expect(BACKOFF_FIRST_MS).toBeLessThan(BACKOFF_CAP_MS);
  });

  test("the silence limit is a whole number of milliseconds a timer can take, and at least a second", () => {
    expect(Number.isInteger(SILENCE_MS)).toBe(true);
    expect(SILENCE_MS).toBeGreaterThanOrEqual(1000);
    expect(SILENCE_MS).toBeLessThanOrEqual(2 ** 31 - 1);
  });
});

// The state of the "Live data" group (docs/design/live-data-providers.md 3.5, 3.12).
describe("connectionStateOf", () => {
  const ADDRESS = "ws://helm.local:3000/signalk/v1/stream";

  test("no committed address is no-address, whatever the socket is", () => {
    for (const phase of ["idle", "connecting", "open", "refused", "closed"] as const) {
      expect(connectionStateOf({ typed: "", phase, live: true })).toBe("no-address");
    }
    expect(connectionStateOf({ typed: "   ", phase: "idle", live: false })).toBe("no-address");
  });

  test("an address the page cannot use is rejected, whatever the socket is", () => {
    for (const typed of [
      "http://boat/x",
      "ws://",
      "boat",
      "ws://boat/x?token=1",
      "ws://user:pw@boat/x",
    ]) {
      expect(connectionStateOf({ typed, phase: "idle", live: false })).toBe("rejected");
      expect(connectionStateOf({ typed, phase: "open", live: true })).toBe("rejected");
    }
  });

  test("a usable address with no socket is not connected: nothing is bound, or the page is in the background", () => {
    expect(connectionStateOf({ typed: ADDRESS, phase: "idle", live: false })).toBe("no-address");
  });

  test("the phases of a socket map to their states", () => {
    expect(connectionStateOf({ typed: ADDRESS, phase: "connecting", live: false })).toBe(
      "connecting",
    );
    expect(connectionStateOf({ typed: ADDRESS, phase: "refused", live: false })).toBe("refused");
    expect(connectionStateOf({ typed: ADDRESS, phase: "closed", live: false })).toBe("closed");
  });

  test("an open socket is connected while a data point bound to it is live, else connected-no-data", () => {
    expect(connectionStateOf({ typed: ADDRESS, phase: "open", live: true })).toBe("connected");
    expect(connectionStateOf({ typed: ADDRESS, phase: "open", live: false })).toBe(
      "connected-no-data",
    );
  });

  test("a live data point does not make a closed or refused socket connected", () => {
    expect(connectionStateOf({ typed: ADDRESS, phase: "closed", live: true })).toBe("closed");
    expect(connectionStateOf({ typed: ADDRESS, phase: "refused", live: true })).toBe("refused");
  });

  test("an input that is not a string is no address", () => {
    expect(
      connectionStateOf({ typed: undefined as unknown as string, phase: "open", live: true }),
    ).toBe("no-address");
  });
});

describe("raiseFloors (3.2)", () => {
  test("raises the floor of each data point named, and leaves the others as they are", () => {
    expect(raiseFloors({}, ["depth", "sog"], 100)).toEqual({ depth: 100, sog: 100 });
    expect(raiseFloors({ depth: 50, sog: 60 }, ["depth"], 100)).toEqual({ depth: 100, sog: 60 });
    expect(raiseFloors({ sog: 60 }, ["depth"], 100)).toEqual({ depth: 100, sog: 60 });
  });

  test("never lowers a floor: an older stamp or an equal one leaves it", () => {
    expect(raiseFloors({ depth: 100 }, ["depth"], 99)).toEqual({ depth: 100 });
    expect(raiseFloors({ depth: 100 }, ["depth"], 100)).toEqual({ depth: 100 });
  });

  test("leaves the floors as they are for a stamp that is not a finite number", () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(raiseFloors({ depth: 100 }, ["depth", "sog"], bad)).toEqual({ depth: 100 });
    }
  });

  test("does not change the floors it is given", () => {
    const given = Object.freeze({ depth: 50 });
    expect(raiseFloors(given, ["depth", "sog"], 100)).toEqual({ depth: 100, sog: 100 });
    expect(given).toEqual({ depth: 50 });
  });
});
