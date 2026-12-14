import type { Page } from "@playwright/test";
import {
  BACKOFF_FACTOR,
  BACKOFF_FIRST_MS,
  MAX_FRAME_CHARS,
  SILENCE_MS,
  subscribeMessage,
} from "../src/connection";
import { STALE_MS } from "../src/datapoints";
import { SIGNALK_PROVIDER } from "../src/signalk";
import {
  bind,
  commit,
  connectionCount,
  DEPTH_PATH,
  delta,
  depth,
  expect,
  gotoWith,
  HELLO_AT,
  hello,
  lab,
  PREVIEW_URL,
  run,
  SPEED_PATH,
  STAND_IN_ADDRESS,
  type StandIn,
  saved,
  settled,
  speed,
  state,
  test,
  theConnection,
  timed,
} from "./helpers";

// The Signal K provider is in the preview build only.
test.use({ baseURL: PREVIEW_URL });

// The connection of the shell to a Signal K server (docs/design/live-data-providers.md 3.4, 3.5,
// 3.7, 3.10, 3.12 and 4): the "Live data" group, the WebSocket to the address the visitor entered,
// the back-off, the refusal. The server is the stand-in of `helpers.ts`: Playwright answers at
// `STAND_IN_ADDRESS` with `page.routeWebSocket`; a test that does not call `serve()` meets a refused
// connection. Playwright's clock moves the page's timers where a test waits for a back-off.

const AT = STAND_IN_ADDRESS;
const OTHER_AT = `${STAND_IN_ADDRESS}/`;
const URN = "vessels.urn:mrn:imo:mmsi:123456789";

/** From now on the page records the name of each key that `Storage.setItem` writes (`storageWrites`). */
async function spyOnStorage(page: Page): Promise<void> {
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    (window as unknown as { writes: string[] }).writes = [];
    Storage.prototype.setItem = function (name: string, value: string): void {
      (window as unknown as { writes: string[] }).writes.push(name);
      original.call(this, name, value);
    };
  });
}

/** The keys written since `spyOnStorage`, in order. */
const storageWrites = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as { writes: string[] }).writes);

test.describe("nothing opens without an address (3.12)", () => {
  test("a default load opens no connection and says Not connected", async ({ page, standIn }) => {
    await standIn.serve();
    await lab(page);
    await page.waitForTimeout(400);
    expect(standIn.connections).toHaveLength(0);
    await expect(state(page)).toHaveText("Not connected");
    await expect(page.locator("#sk-addr")).toHaveValue("");
  });

  test("a saved provider source with no address opens none", async ({ page, standIn }) => {
    await standIn.serve();
    await lab(page, { "depth-src": "signalk" });
    await page.waitForTimeout(400);
    expect(standIn.connections).toHaveLength(0);
    await expect(state(page)).toHaveText("Not connected");
  });

  test("a saved address that is not a text opens none and leaves the field empty", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    const saved = { "depth-src": "signalk", "sk-addr": [AT] } as unknown as Record<string, string>;
    await lab(page, saved);
    await page.waitForTimeout(400);
    expect(standIn.connections).toHaveLength(0);
    await expect(page.locator("#sk-addr")).toHaveValue("");
    await expect(state(page)).toHaveText("Not connected");
  });

  test("an address in the URL is never read", async ({ page, standIn }) => {
    await standIn.serve();
    await page.goto(`/?ws=${encodeURIComponent(AT)}&addr=${encodeURIComponent(AT)}#${AT}`);
    await settled(page);
    await page.waitForTimeout(400);
    expect(standIn.connections).toHaveLength(0);
    await expect(page.locator("#sk-addr")).toHaveValue("");
  });

  test("an address with no data point bound opens none, and binding one opens it", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await lab(page);
    await commit(page, AT);
    await page.waitForTimeout(400);
    expect(standIn.connections).toHaveLength(0);
    await expect(state(page)).toHaveText("Not connected");
    await bind(page, "depth");
    await connectionCount(standIn).toBe(1);
  });

  test("typing opens nothing: only a committed change does", async ({ page, standIn }) => {
    await standIn.serve();
    await lab(page);
    await bind(page, "depth");
    await page.locator("#sk-addr").pressSequentially(AT);
    await page.waitForTimeout(400);
    expect(standIn.connections).toHaveLength(0);
    await page.locator("#sk-addr").press("Enter");
    await connectionCount(standIn).toBe(1);
  });

  test("an address the page cannot use shows the message and opens nothing", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await lab(page);
    await bind(page, "depth");
    for (const bad of ["http://boat/x", "boat", "ws://", `${AT}?token=1`, "ws://user:pw@boat/x"]) {
      await commit(page, bad);
      await expect(state(page)).toHaveText(
        /^Enter an address that starts with ws:\/\/ or wss:\/\//,
      );
      await expect(page.locator("#sk-line")).toHaveAttribute("data-state", "rejected");
    }
    expect(standIn.connections).toHaveLength(0);
    await commit(page, AT);
    await connectionCount(standIn).toBe(1);
    await expect(page.locator("#sk-line")).toHaveAttribute("data-state", /^connected/);
  });

  test("an address with markup in it is never written into the page as markup", async ({
    page,
    standIn,
  }) => {
    // The second address is accepted (the path of an address is any text without white space) and the page
    // tries it; the stand-in answers only at its own address, so that attempt is refused, as `parseAddress`
    // accepting it and the page then using it is what is under test, not the stand-in.
    standIn.expectRefusal();
    await standIn.serve();
    await lab(page);
    await bind(page, "depth");
    // No apostrophe in either: the console message of a refused socket quotes the address in apostrophes.
    const spaced = "<img src=x onerror=document.title=7>";
    const joined = "<img/src=x/onerror=document.title=7>";
    for (const [address, rejected] of [
      [spaced, true],
      [`${AT}/${joined}`, false],
    ] as const) {
      await commit(page, address);
      await page.waitForTimeout(200);
      // Rejected by `parseAddress` (data-state rejected), or accepted and tried (any other state).
      const line = page.locator("#sk-line");
      if (rejected) await expect(line).toHaveAttribute("data-state", "rejected");
      else await expect(line).not.toHaveAttribute("data-state", "rejected");
      expect(await page.locator("#sk-group img").count()).toBe(0);
      expect(await page.locator("#sk-group").innerHTML()).not.toContain("<img");
      await expect(line).not.toContainText("onerror");
    }
    expect(await page.title()).not.toBe("7");
  });
});

test.describe("opening", () => {
  test("the address, then the source: it opens at the address with the query, and subscribes once", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await lab(page);
    await commit(page, AT);
    await bind(page, "depth", "sog");
    const c = await theConnection(standIn);
    expect(c.url).toBe(`${AT}?subscribe=none&sendCachedValues=false`);
    await expect.poll(() => c.sent.length).toBe(1);
    expect(JSON.parse(c.sent[0] ?? "null")).toEqual({
      context: "vessels.self",
      subscribe: [
        { path: DEPTH_PATH, policy: "instant" },
        { path: SPEED_PATH, policy: "instant" },
      ],
    });
    expect(c.sent[0]).toBe(
      subscribeMessage(SIGNALK_PROVIDER.defaultContext, SIGNALK_PROVIDER.paths),
    );
    await expect(state(page)).toHaveText("Connected, no data received");
    await expect(page.locator("#sk-line")).toHaveAttribute("data-state", "connected-no-data");
  });

  test("the source, then the address: the same", async ({ page, standIn }) => {
    await standIn.serve();
    await lab(page);
    await bind(page, "sog");
    await commit(page, AT);
    const c = await theConnection(standIn);
    await expect.poll(() => c.sent.length).toBe(1);
    expect(standIn.connections).toHaveLength(1);
  });

  test("a saved source and address connect on load, and the address is saved as entered", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await lab(page, { "depth-src": "signalk", "sk-addr": AT });
    await theConnection(standIn);
    await expect(page.locator("#sk-addr")).toHaveValue(AT);
    await commit(page, OTHER_AT);
    await expect.poll(async () => (await saved(page)).v["sk-addr"]).toBe(OTHER_AT);
  });

  test("a second data point bound to the same provider shares the one connection", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await lab(page);
    await commit(page, AT);
    await bind(page, "depth");
    await theConnection(standIn);
    await bind(page, "sog");
    await page.waitForTimeout(400);
    expect(standIn.connections).toHaveLength(1);
  });
});

test.describe("readings", () => {
  test("a depth and a speed make the readouts, the sections and the group live", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await lab(page);
    await commit(page, AT);
    await bind(page, "depth", "sog");
    const c = await theConnection(standIn);
    c.send(delta({ [DEPTH_PATH]: 4.2, [SPEED_PATH]: 3.6 }));
    await expect(depth(page)).toHaveText("4.2 m");
    await expect(speed(page)).toHaveText("7.0 kn");
    await expect(page.locator("#dep-ro-note")).toHaveText(/^Signal K · \d+ s ago$/);
    await expect(state(page)).toHaveText(/^Connected, depth \d+ s ago, speed \d+ s ago$/);
    await expect(page.locator("#sk-line")).toHaveAttribute("data-state", "connected");
    await expect(page.locator("#ctx-ls")).toContainText("Depth 4.2 m");
  });

  test("a delta of another vessel, a binary frame and a frame over the limit change nothing", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await lab(page);
    await commit(page, AT);
    await bind(page, "depth");
    const c = await theConnection(standIn);
    c.send(delta({ [DEPTH_PATH]: 9.9 }, URN));
    c.send(Buffer.from(delta({ [DEPTH_PATH]: 9.9 })));
    c.send(delta({ [DEPTH_PATH]: 9.9, padding: "x".repeat(MAX_FRAME_CHARS) }));
    await page.waitForTimeout(400);
    await expect(depth(page)).toHaveText("No data");
    await expect(state(page)).toHaveText("Connected, no data received");
    // A frame the page can use still gets through after them.
    c.send(delta({ [DEPTH_PATH]: 4.2 }));
    await expect(depth(page)).toHaveText("4.2 m");
  });

  test("a reading the page cannot accept is dropped: the data point stays live on the earlier one", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await lab(page);
    await commit(page, AT);
    await bind(page, "depth");
    const c = await theConnection(standIn);
    c.send(delta({ [DEPTH_PATH]: 4.2 }));
    await expect(depth(page)).toHaveText("4.2 m");
    c.send(delta({ [DEPTH_PATH]: 0 }));
    c.send(delta({ [DEPTH_PATH]: -3 }));
    c.send(delta({ [DEPTH_PATH]: 12_000.5 }));
    c.send(delta({ [DEPTH_PATH]: "deep" }));
    await page.waitForTimeout(400);
    await expect(depth(page)).toHaveText("4.2 m");
    await expect(page.locator("#dep-ro-old")).toBeHidden();
  });

  test("a hello that names another vessel sets the context; the next connection starts again from the default", async ({
    page,
    standIn,
  }) => {
    await standIn.serve((c, i) => {
      if (i === 0) c.send(hello(URN));
    });
    await timed(page, { "depth-src": "signalk", "sog-src": "signalk", "sk-addr": AT });
    await run(page, 0);
    const first = await theConnection(standIn);
    first.send(delta({ [DEPTH_PATH]: 4.2 }, URN));
    await expect(depth(page)).toHaveText("4.2 m");
    first.close();
    await expect(state(page)).toHaveText("Closed, next attempt in 1 s");
    await run(page, 1000);
    const second = await theConnection(standIn, 1);
    // No hello on the second connection: the context is the default again. The speed has never had a reading.
    second.send(delta({ [SPEED_PATH]: 3.6 }, URN));
    await page.waitForTimeout(300);
    await expect(speed(page)).toHaveText("No data");
    await expect(page.locator("#sog-ro-old")).toBeHidden();
    second.send(delta({ [SPEED_PATH]: 3.6 }));
    await expect(speed(page)).toHaveText("7.0 kn");
  });

  test("a stream of readings writes nothing to the storage", async ({ page, standIn }) => {
    await standIn.serve();
    await lab(page);
    await commit(page, AT);
    await bind(page, "depth");
    const c = await theConnection(standIn);
    c.send(delta({ [DEPTH_PATH]: 4.2 }));
    await expect(depth(page)).toHaveText("4.2 m");
    // The readout is drawn at once, but the save that the binding of the source queued is made in the next frame:
    // wait for it, so that only a write caused by the stream can reach the spy.
    await settled(page);
    await spyOnStorage(page);
    for (const d of [4.3, 4.4, 4.5, 4.6, 4.7]) c.send(delta({ [DEPTH_PATH]: d }));
    await expect(page.locator("#ctx-ls")).toContainText("Depth 4.7 m");
    expect(await storageWrites(page)).toEqual([]);
  });

  test("the spy of that test sees a write that the page makes (its positive control)", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await lab(page);
    await commit(page, AT);
    await bind(page, "depth");
    const c = await theConnection(standIn);
    c.send(delta({ [DEPTH_PATH]: 4.2 }));
    await expect(depth(page)).toHaveText("4.2 m");
    await settled(page);
    await spyOnStorage(page);
    expect(await storageWrites(page)).toEqual([]);
    // A change of a field is saved in the next frame, so the spy that saw nothing of the stream sees this.
    await page.locator("#depth-src").selectOption("settings");
    await settled(page);
    expect(await storageWrites(page)).not.toEqual([]);
  });

  test("a reading that does not change the value does not draw the sections, and one that does, does", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await lab(page);
    await commit(page, AT);
    await bind(page, "depth");
    const c = await theConnection(standIn);
    c.send(delta({ [DEPTH_PATH]: 4.2 }));
    await expect(page.locator("#ctx-ls")).toContainText("Depth 4.2 m");
    await page.waitForTimeout(300);
    // The page writes the text of the context line again each time the sections are drawn, so a write is a drawing.
    await page.evaluate(() => {
      const w = window as unknown as { drawn: number };
      w.drawn = 0;
      new MutationObserver((records) => {
        w.drawn += records.length;
      }).observe(document.getElementById("ctx-ls") as Node, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    });
    const drawn = () => page.evaluate(() => (window as unknown as { drawn: number }).drawn);
    c.send(delta({ [DEPTH_PATH]: 4.2 }));
    c.send(delta({ [DEPTH_PATH]: 4.2 }));
    await page.waitForTimeout(500);
    expect(await drawn()).toBe(0);
    c.send(delta({ [DEPTH_PATH]: 4.3 }));
    await expect(page.locator("#ctx-ls")).toContainText("Depth 4.3 m");
    expect(await drawn()).toBeGreaterThan(0);
  });

  test("the SideScan card of Quick Boat shows the live depth in its read-only box", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await gotoWith(page, { v: { "depth-src": "signalk", "sk-addr": AT } }, { keepView: true });
    const c = await theConnection(standIn);
    c.send(delta({ [DEPTH_PATH]: 4.2 }));
    await expect(page.locator("#hero-dep-ro-value")).toHaveText("4.2 m");
    await expect(page.locator("#hero-dep-stepper")).toHaveAttribute("data-sourced", "1");
    await expect(page.locator("#dep")).toHaveValue("10");
  });
});

test.describe("stored and repeated readings (3.2)", () => {
  // A Signal K server 2.38.0 sent depth and speed values with timestamps 89 s and 0.56 s older than its
  // hello, after the subscribe message, although the address said `sendCachedValues=false` (by hand,
  // 2026-12-04). The page counts a reading as new only if its timestamp exceeds the floor of its data point.
  test("a stored value that comes after the hello, with a timestamp older than it, is not shown", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await lab(page);
    await commit(page, AT);
    await bind(page, "depth", "sog");
    const c = await theConnection(standIn);
    c.send(hello(URN));
    c.send(delta({ [DEPTH_PATH]: 4.45 }, URN, HELLO_AT - 560));
    c.send(delta({ [DEPTH_PATH]: 4.4 }, URN, HELLO_AT - 89_000));
    c.send(delta({ [SPEED_PATH]: 2.19 }, URN, HELLO_AT - 89_000));
    await page.waitForTimeout(400);
    await expect(depth(page)).toHaveText("No data");
    await expect(speed(page)).toHaveText("No data");
    await expect(state(page)).toHaveText("Connected, no data received");
    c.send(delta({ [DEPTH_PATH]: 4.2 }, URN));
    await expect(depth(page)).toHaveText("4.2 m");
    await expect(speed(page)).toHaveText("No data");
  });

  test("a reading older than the last one of its data point is dropped, and so is one with the same time", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await lab(page);
    await commit(page, AT);
    await bind(page, "depth");
    const c = await theConnection(standIn);
    c.send(hello(URN));
    c.send(delta({ [DEPTH_PATH]: 4.2 }, URN, HELLO_AT + 10_000));
    await expect(depth(page)).toHaveText("4.2 m");
    c.send(delta({ [DEPTH_PATH]: 9.9 }, URN, HELLO_AT + 5000));
    c.send(delta({ [DEPTH_PATH]: 8.8 }, URN, HELLO_AT + 10_000));
    await page.waitForTimeout(400);
    await expect(depth(page)).toHaveText("4.2 m");
    c.send(delta({ [DEPTH_PATH]: 4.3 }, URN, HELLO_AT + 10_001));
    await expect(depth(page)).toHaveText("4.3 m");
  });

  test("the floor of one data point does not hold back the other", async ({ page, standIn }) => {
    await standIn.serve();
    await lab(page);
    await commit(page, AT);
    await bind(page, "depth", "sog");
    const c = await theConnection(standIn);
    c.send(hello(URN));
    c.send(delta({ [DEPTH_PATH]: 4.2 }, URN, HELLO_AT + 10_000));
    await expect(depth(page)).toHaveText("4.2 m");
    c.send(delta({ [SPEED_PATH]: 3.6 }, URN, HELLO_AT + 5000));
    await expect(speed(page)).toHaveText("7.0 kn");
  });

  test("a reading with no timestamp, or one that is not a time, is dropped", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await lab(page);
    await commit(page, AT);
    await bind(page, "depth");
    const c = await theConnection(standIn);
    c.send(hello(URN));
    const update = (extra: object): string =>
      JSON.stringify({
        context: URN,
        updates: [{ ...extra, values: [{ path: DEPTH_PATH, value: 9.9 }] }],
      });
    c.send(update({}));
    c.send(update({ timestamp: "yesterday" }));
    c.send(update({ timestamp: 1_796_386_400_000 }));
    await page.waitForTimeout(400);
    await expect(depth(page)).toHaveText("No data");
    await expect(state(page)).toHaveText("Connected, no data received");
    c.send(delta({ [DEPTH_PATH]: 4.2 }, URN));
    await expect(depth(page)).toHaveText("4.2 m");
  });

  test("a message sent again does not make a stale data point live", async ({ page, standIn }) => {
    await standIn.serve();
    await timed(page, { "depth-src": "signalk", "sk-addr": AT });
    await run(page, 0);
    const c = await theConnection(standIn);
    c.send(hello(URN));
    const reading = delta({ [DEPTH_PATH]: 4.2 }, URN);
    c.send(reading);
    await expect(depth(page)).toHaveText("4.2 m");
    await run(page, STALE_MS.depth + 1000);
    await expect(depth(page)).toHaveText("No data");
    // What a `fixed` subscription would do: the same message again, with its old timestamp.
    c.send(reading);
    c.send(reading);
    await page.waitForTimeout(400);
    await expect(depth(page)).toHaveText("No data");
    await expect(state(page)).toHaveText(/^Connected, no reading for \d+ s$/);
    c.send(delta({ [DEPTH_PATH]: 4.4 }, URN));
    await expect(depth(page)).toHaveText("4.4 m");
  });

  test("each connection has its own floor, which its own hello starts", async ({
    page,
    standIn,
  }) => {
    await standIn.serve((c) => c.send(hello(URN)));
    await timed(page, { "depth-src": "signalk", "sk-addr": AT });
    await run(page, 0);
    const first = await theConnection(standIn);
    first.send(delta({ [DEPTH_PATH]: 4.2 }, URN, HELLO_AT + 100_000));
    await expect(depth(page)).toHaveText("4.2 m");
    first.close();
    await expect(state(page)).toHaveText("Closed, next attempt in 1 s");
    await run(page, 1000);
    const second = await theConnection(standIn, 1);
    // Older than the last reading of the first connection, newer than the hello of this one.
    second.send(delta({ [DEPTH_PATH]: 4.6 }, URN, HELLO_AT + 50_000));
    await expect(depth(page)).toHaveText("4.6 m");
  });
});

test.describe("time", () => {
  test("a reading older than the limit is No data with the old value, and the group says how long", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await timed(page, { "depth-src": "signalk", "sk-addr": AT });
    await run(page, 0);
    const c = await theConnection(standIn);
    c.send(delta({ [DEPTH_PATH]: 4.2 }));
    await expect(depth(page)).toHaveText("4.2 m");
    await run(page, STALE_MS.depth + 1000);
    await expect(depth(page)).toHaveText("No data");
    await expect(page.locator("#dep-ro-note")).toHaveText("Signal K");
    await expect(page.locator("#dep-ro-old")).toHaveText(/^last 4\.2 m, \d+ s ago OLD$/);
    await expect(state(page)).toHaveText(/^Connected, no reading for \d+ s$/);
    await expect(page.locator("#sk-line")).toHaveAttribute("data-state", "connected-no-data");
    c.send(delta({ [DEPTH_PATH]: 4.4 }));
    await expect(depth(page)).toHaveText("4.4 m");
  });

  test("the tick counts the age of a reading that passed its limit, with no message", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await timed(page, { "depth-src": "signalk", "sk-addr": AT });
    await run(page, 0);
    const c = await theConnection(standIn);
    c.send(delta({ [DEPTH_PATH]: 4.2 }));
    await expect(depth(page)).toHaveText("4.2 m");
    await run(page, STALE_MS.depth + 1000);
    await expect(depth(page)).toHaveText("No data");
    const secondsOf = async (locator: string, pattern: RegExp): Promise<number> => {
      const text = (await page.locator(locator).textContent()) ?? "";
      const found = pattern.exec(text);
      expect(found, `${locator} says "${text}"`).not.toBeNull();
      return Number(found?.[1]);
    };
    const age = () => secondsOf("#dep-ro-old", /^last 4\.2 m, (\d+) s ago OLD$/);
    const silent = () => secondsOf("#sk-state", /^Connected, no reading for (\d+) s$/);
    const [ageBefore, silentBefore] = [await age(), await silent()];
    // No message arrives: only the one-second tick moves the clock of the readouts.
    await run(page, 5000);
    await expect(depth(page)).toHaveText("No data");
    expect(await age()).toBe(ageBefore + 5);
    expect(await silent()).toBe(silentBefore + 5);
  });

  test("the server closes: Closed, with the seconds to the next attempt, No data and the old value", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await timed(page, { "depth-src": "signalk", "sk-addr": AT });
    await run(page, 0);
    const c = await theConnection(standIn);
    c.send(delta({ [DEPTH_PATH]: 4.2 }));
    await expect(depth(page)).toHaveText("4.2 m");
    c.close();
    await expect(state(page)).toHaveText("Closed, next attempt in 1 s");
    await expect(page.locator("#sk-line")).toHaveAttribute("data-state", "closed");
    await expect(depth(page)).toHaveText("No data");
    await expect(page.locator("#dep-ro-note")).toHaveText("Signal K · not connected");
    await expect(page.locator("#dep-ro-old")).toBeVisible();
    await run(page, 999);
    expect(standIn.connections).toHaveLength(1);
    await run(page, 1);
    await connectionCount(standIn).toBe(2);
  });

  test("the delay doubles while connections close with no accepted reading, up to the cap", async ({
    page,
    standIn,
  }) => {
    await standIn.serve((c) => {
      setTimeout(() => c.close(), 50);
    });
    await timed(page, { "depth-src": "signalk", "sk-addr": AT });
    await run(page, 0);
    for (const [index, seconds] of [1, 2, 4, 8].entries()) {
      await connectionCount(standIn).toBe(index + 1);
      await expect(state(page)).toHaveText(`Closed, next attempt in ${seconds} s`);
      await run(page, seconds * 1000 - 1);
      expect(standIn.connections).toHaveLength(index + 1);
      await run(page, 1);
    }
  });

  test("the delay starts again at the first accepted reading after an open, not at the open", async ({
    page,
    standIn,
  }) => {
    await standIn.serve((c, i) => {
      if (i === 1) c.send(delta({ [DEPTH_PATH]: 4.2 }));
      setTimeout(() => c.close(), i === 1 ? 300 : 50);
    });
    await timed(page, { "depth-src": "signalk", "sk-addr": AT });
    await run(page, 0);
    await connectionCount(standIn).toBe(1);
    await expect(state(page)).toHaveText("Closed, next attempt in 1 s");
    await run(page, 1000);
    await connectionCount(standIn).toBe(2);
    // The second connection delivered a reading before it closed, so the next delay is the first again, not 2 s.
    await expect(state(page)).toHaveText("Closed, next attempt in 1 s");
  });

  test("a stop cancels the pending timer: no connection follows", async ({ page, standIn }) => {
    await standIn.serve();
    await timed(page, { "depth-src": "signalk", "sk-addr": AT });
    await run(page, 0);
    const c = await theConnection(standIn);
    c.close();
    await expect(state(page)).toHaveText("Closed, next attempt in 1 s");
    await page.locator("#depth-src").selectOption("settings");
    await run(page, 60_000);
    expect(standIn.connections).toHaveLength(1);
    await expect(state(page)).toHaveText("Not connected");
  });

  test("a new address while a delay is pending opens at once, and the old timer does not wait for it", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await timed(page, { "depth-src": "signalk", "sk-addr": AT });
    const first = await theConnection(standIn);
    first.close();
    await expect(state(page)).toHaveText("Closed, next attempt in 1 s");
    await commit(page, OTHER_AT);
    // No clock has moved: the new address does not wait for the delay of the old one.
    const second = await theConnection(standIn, 1);
    expect(second.url).toBe(`${OTHER_AT}?subscribe=none&sendCachedValues=false`);
    await expect(state(page)).toHaveText("Connected, no data received");
    await run(page, 10_000);
    expect(standIn.connections).toHaveLength(2);
  });

  test("the source back to typed closes the connection, and binding again opens a new one", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await lab(page);
    await commit(page, AT);
    await bind(page, "depth", "sog");
    const first = await theConnection(standIn);
    await page.locator("#depth-src").selectOption("settings");
    await page.waitForTimeout(300);
    expect(first.pageClosed).toBe(false);
    await page.locator("#sog-src").selectOption("settings");
    await expect.poll(() => first.pageClosed).toBe(true);
    await expect(state(page)).toHaveText("Not connected");
    await bind(page, "depth");
    await connectionCount(standIn).toBe(2);
  });

  test("a change of address closes the old connection, drops the held readings and opens the new one once", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await timed(page, { "depth-src": "signalk", "sk-addr": AT });
    await run(page, 0);
    const first = await theConnection(standIn);
    first.send(delta({ [DEPTH_PATH]: 4.2 }));
    await expect(depth(page)).toHaveText("4.2 m");
    await commit(page, OTHER_AT);
    const second = await theConnection(standIn, 1);
    expect(second.url).toBe(`${OTHER_AT}?subscribe=none&sendCachedValues=false`);
    await expect.poll(() => first.pageClosed).toBe(true);
    // The held reading of the old address is gone: only No data, no "last".
    await expect(depth(page)).toHaveText("No data");
    await expect(page.locator("#dep-ro-old")).toBeHidden();
    await expect(state(page)).toHaveText("Connected, no data received");
    // The close of the replaced socket changes nothing and starts no attempt.
    await run(page, 10_000);
    expect(standIn.connections).toHaveLength(2);
    await expect(state(page)).toHaveText("Connected, no data received");
  });
});

test.describe("a refused connection", () => {
  test("says so with both causes, shows No data not connected, and tries again after the back-off", async ({
    page,
    standIn,
  }) => {
    standIn.expectRefusal();
    // Nothing answers at the stand-in's address, so each attempt is an unrouted socket that the browser reports.
    const tries: string[] = [];
    page.on("websocket", (socket) => tries.push(socket.url()));
    await timed(page, { "depth-src": "signalk", "sk-addr": AT });
    await run(page, 0);
    await expect.poll(() => tries.length).toBe(1);
    expect(tries[0]).toBe(`${AT}?subscribe=none&sendCachedValues=false`);
    await expect(state(page)).toHaveText(
      "Could not connect. The server is unreachable, or its certificate does not match the address.",
    );
    await expect(page.locator("#sk-line")).toHaveAttribute("data-state", "refused");
    await expect(depth(page)).toHaveText("No data");
    await expect(page.locator("#dep-ro-note")).toHaveText("Signal K · not connected");
    // The next attempt is after the first delay, the one after it after twice that.
    await run(page, 999);
    await page.waitForTimeout(300);
    expect(tries).toHaveLength(1);
    await run(page, 1);
    await expect.poll(() => tries.length).toBe(2);
    await run(page, 1999);
    await page.waitForTimeout(300);
    expect(tries).toHaveLength(2);
    await run(page, 1);
    await expect.poll(() => tries.length).toBe(3);
    expect(standIn.connections).toHaveLength(0);
  });
});

test.describe("an opening that throws", () => {
  test("is the refusal too: the text, No data not connected, and an attempt after the delay", async ({
    page,
  }) => {
    // A browser that blocks the socket (a page on https and an address on ws://) throws from the constructor.
    await page.addInitScript(() => {
      const w = window as unknown as { tries: string[] };
      w.tries = [];
      window.WebSocket = class {
        constructor(url: string) {
          w.tries.push(url);
          throw new DOMException("blocked", "SecurityError");
        }
      } as unknown as typeof WebSocket;
    });
    await timed(page, { "depth-src": "signalk", "sk-addr": AT });
    const tries = () =>
      page.evaluate(() => (window as unknown as { tries: string[] }).tries.length);
    expect(await tries()).toBe(1);
    await expect(state(page)).toHaveText(
      "Could not connect. The server is unreachable, or its certificate does not match the address.",
    );
    await expect(page.locator("#sk-line")).toHaveAttribute("data-state", "refused");
    await expect(depth(page)).toHaveText("No data");
    await expect(page.locator("#dep-ro-note")).toHaveText("Signal K · not connected");
    await run(page, 999);
    expect(await tries()).toBe(1);
    await run(page, 1);
    expect(await tries()).toBe(2);
    await run(page, 1999);
    expect(await tries()).toBe(2);
    await run(page, 1);
    expect(await tries()).toBe(3);
  });
});

test.describe("the page in the background (3.10)", () => {
  const away = (page: Page, visible: boolean) =>
    page.evaluate((v) => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => (v ? "visible" : "hidden"),
      });
      document.dispatchEvent(new Event("visibilitychange"));
    }, visible);

  test("on return the held value stays with no seconds, the connection opens again, and the next reading is live", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await timed(page, { "depth-src": "signalk", "sk-addr": AT });
    await run(page, 0);
    const first = await theConnection(standIn);
    first.send(delta({ [DEPTH_PATH]: 4.2 }));
    await expect(depth(page)).toHaveText("4.2 m");
    await away(page, false);
    await away(page, true);
    const second = await theConnection(standIn, 1);
    await expect.poll(() => first.pageClosed).toBe(true);
    await expect(depth(page)).toHaveText("No data");
    await expect(page.locator("#dep-ro-old")).toHaveText(/^last 4\.2 m OLD$/);
    second.send(delta({ [DEPTH_PATH]: 4.4 }));
    await expect(depth(page)).toHaveText("4.4 m");
    await expect(page.locator("#dep-ro-old")).toBeHidden();
  });

  test("a page restored from the cache does the same, and one that was not restored does not", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await timed(page, { "depth-src": "signalk", "sk-addr": AT });
    await run(page, 0);
    const first = await theConnection(standIn);
    first.send(delta({ [DEPTH_PATH]: 4.2 }));
    await expect(depth(page)).toHaveText("4.2 m");
    await page.evaluate(() =>
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: false })),
    );
    await page.waitForTimeout(300);
    expect(standIn.connections).toHaveLength(1);
    await page.evaluate(() =>
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })),
    );
    await connectionCount(standIn).toBe(2);
    await expect(page.locator("#dep-ro-old")).toHaveText(/^last 4\.2 m OLD$/);
  });

  test("while the page is hidden no new attempt is made; the visible page makes one", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await timed(page, { "depth-src": "signalk", "sk-addr": AT });
    await run(page, 0);
    const first = await theConnection(standIn);
    await away(page, false);
    first.close();
    await expect(state(page)).toHaveText(/^Closed/);
    await run(page, 20_000);
    expect(standIn.connections).toHaveLength(1);
    await away(page, true);
    await connectionCount(standIn).toBe(2);
  });
});

test.describe("silence on an open socket (3.7)", () => {
  const AWAY = "vessels.urn:mrn:imo:mmsi:999999999";

  /** The page with a quiet server and a connection that is open. */
  async function quiet(page: Page, standIn: StandIn, onConnect?: Parameters<StandIn["serve"]>[0]) {
    await standIn.serve(onConnect);
    await timed(page, { "depth-src": "signalk", "sk-addr": AT });
    await run(page, 0);
    const first = await theConnection(standIn);
    await expect(state(page)).toHaveText(/^Connected/);
    return first;
  }

  test("no message for the silence limit closes the socket and opens a new one at once", async ({
    page,
    standIn,
  }) => {
    const first = await quiet(page, standIn);
    await run(page, SILENCE_MS - 1);
    expect(standIn.connections).toHaveLength(1);
    expect(first.pageClosed).toBe(false);
    await run(page, 1);
    await expect.poll(() => first.pageClosed).toBe(true);
    // No clock has moved since: the new socket did not wait for the back-off.
    await connectionCount(standIn).toBe(2);
    await expect(state(page)).toHaveText(/^Connected/);
  });

  test("the new connection starts again: a subscribe message, and floors that are empty", async ({
    page,
    standIn,
  }) => {
    const first = await quiet(page, standIn);
    first.send(delta({ [DEPTH_PATH]: 4.2 }, "vessels.self", HELLO_AT + 100_000));
    await expect(depth(page)).toHaveText("4.2 m");
    await run(page, SILENCE_MS);
    const second = await theConnection(standIn, 1);
    await expect
      .poll(() => second.sent)
      .toEqual([subscribeMessage("vessels.self", SIGNALK_PROVIDER.paths)]);
    // Older than the last reading of the first connection.
    second.send(delta({ [DEPTH_PATH]: 4.6 }, "vessels.self", HELLO_AT + 50_000));
    await expect(depth(page)).toHaveText("4.6 m");
  });

  test("a message restarts the count, a reading or not", async ({ page, standIn }) => {
    const first = await quiet(page, standIn);
    await run(page, SILENCE_MS - 1000);
    first.send(delta({ [DEPTH_PATH]: 4.2 }));
    await expect(depth(page)).toHaveText("4.2 m");
    await run(page, SILENCE_MS - 1);
    expect(standIn.connections).toHaveLength(1);
    await run(page, 1);
    await connectionCount(standIn).toBe(2);
  });

  const NOT_READINGS: [string, string | Buffer][] = [
    ["a delta of another vessel", delta({ [DEPTH_PATH]: 9 }, AWAY)],
    ["text that is no JSON", "not json"],
    ["a binary frame", Buffer.from([1, 2, 3])],
    ["a frame over the size limit", "x".repeat(MAX_FRAME_CHARS + 1)],
  ];
  for (const [name, frame] of NOT_READINGS) {
    test(`${name} restarts the count too: any message is data on the wire`, async ({
      page,
      standIn,
    }) => {
      const first = await quiet(page, standIn);
      await run(page, SILENCE_MS - 1000);
      first.send(frame);
      await page.waitForTimeout(300);
      await run(page, SILENCE_MS - 1);
      expect(standIn.connections).toHaveLength(1);
      await run(page, 1);
      await connectionCount(standIn).toBe(2);
    });
  }

  test("a quiet server is reconnected to every silence limit, and no faster", async ({
    page,
    standIn,
  }) => {
    await quiet(page, standIn);
    for (let n = 2; n <= 4; n += 1) {
      await run(page, SILENCE_MS - 1);
      expect(standIn.connections).toHaveLength(n - 1);
      await run(page, 1);
      await connectionCount(standIn).toBe(n);
      await expect(state(page)).toHaveText(/^Connected/);
    }
  });

  test("when the new connection fails, the back-off of 3.7 follows, as for any close", async ({
    page,
    standIn,
  }) => {
    await quiet(page, standIn, (c, index) => {
      if (index === 1) c.close();
    });
    await run(page, SILENCE_MS);
    await connectionCount(standIn).toBe(2);
    await expect(state(page)).not.toHaveText(/^(Connecting|Connected)/);
    await run(page, BACKOFF_FIRST_MS - 1);
    expect(standIn.connections).toHaveLength(2);
    await run(page, 1);
    await connectionCount(standIn).toBe(3);
  });

  test("the silence does not touch the counter of failed attempts: the back-off goes on from where it stood", async ({
    page,
    standIn,
  }) => {
    // The server closes the first socket (the counter is 1), the second is silent, the server closes the third at once.
    const first = await quiet(page, standIn, (c, index) => {
      if (index === 2) c.close();
    });
    first.close();
    await expect(state(page)).toHaveText("Closed, next attempt in 1 s");
    await run(page, BACKOFF_FIRST_MS);
    await connectionCount(standIn).toBe(2);
    await expect(state(page)).toHaveText(/^Connected/);
    await run(page, SILENCE_MS);
    await connectionCount(standIn).toBe(3);
    await expect(state(page)).not.toHaveText(/^(Connecting|Connected)/);
    // The counter is still 1: the next attempt is a second delay away, not a first one.
    await run(page, BACKOFF_FIRST_MS * BACKOFF_FACTOR - 1);
    expect(standIn.connections).toHaveLength(3);
    await run(page, 1);
    await connectionCount(standIn).toBe(4);
  });

  test("the held reading stays through the silence reconnect with its age, and the next accepted reading is live", async ({
    page,
    standIn,
  }) => {
    const first = await quiet(page, standIn);
    first.send(delta({ [DEPTH_PATH]: 4.2 }));
    await expect(depth(page)).toHaveText("4.2 m");
    await run(page, SILENCE_MS);
    const second = await theConnection(standIn, 1);
    await expect(state(page)).toHaveText(/^Connected/);
    // The second socket has sent nothing yet.
    await expect(depth(page)).toHaveText("No data");
    await expect(page.locator("#dep-ro-old")).toHaveText(/^last 4\.2 m, \d+ s ago OLD$/);
    second.send(delta({ [DEPTH_PATH]: 4.4 }));
    await expect(depth(page)).toHaveText("4.4 m");
    await expect(page.locator("#dep-ro-old")).toBeHidden();
  });

  test("a close by the server is the back-off only: the silence does not add an attempt", async ({
    page,
    standIn,
  }) => {
    const first = await quiet(page, standIn);
    first.close();
    await expect(state(page)).toHaveText("Closed, next attempt in 1 s");
    await run(page, BACKOFF_FIRST_MS);
    await connectionCount(standIn).toBe(2);
    await expect(state(page)).toHaveText(/^Connected/);
    // The count of the first socket is gone: at the time it would have run out nothing happens.
    await run(page, SILENCE_MS - BACKOFF_FIRST_MS);
    expect(standIn.connections).toHaveLength(2);
    await expect(state(page)).toHaveText(/^Connected/);
  });

  test("a connection that is stopped leaves no timer", async ({ page, standIn }) => {
    const first = await quiet(page, standIn);
    await run(page, SILENCE_MS - 1000);
    await page.locator("#depth-src").selectOption("settings");
    await expect.poll(() => first.pageClosed).toBe(true);
    await run(page, SILENCE_MS * 3);
    expect(standIn.connections).toHaveLength(1);
    await expect(state(page)).toHaveText("Not connected");
  });

  test("a hidden page makes no attempt; the visible page makes one (3.10)", async ({
    page,
    standIn,
  }) => {
    const first = await quiet(page, standIn);
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await run(page, SILENCE_MS * 3);
    expect(standIn.connections).toHaveLength(1);
    expect(first.pageClosed).toBe(false);
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => "visible",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await connectionCount(standIn).toBe(2);
  });
});

test.describe("what the guard of the tests catches", () => {
  test.fail(
    "a WebSocket opened to any address but the stand-in's fails the test",
    async ({ page }) => {
      await lab(page);
      await page.evaluate(() => {
        new WebSocket("ws://127.0.0.1:4591/elsewhere");
      });
      await page.waitForTimeout(300);
    },
  );
});

test.describe("the preview build with the replay beside Signal K", () => {
  test("depth bound to Signal K, then Replay, then Signal K again: only No data, the speed keeps its reading", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await lab(page);
    await commit(page, AT);
    await bind(page, "depth", "sog");
    const c = await theConnection(standIn);
    c.send(delta({ [DEPTH_PATH]: 4.2, [SPEED_PATH]: 3.6 }));
    await expect(depth(page)).toHaveText("4.2 m");
    await page.locator("#depth-src").selectOption("replay");
    await page.locator("#depth-src").selectOption("signalk");
    await expect(depth(page)).toHaveText("No data");
    await expect(page.locator("#dep-ro-old")).toBeHidden();
    await expect(speed(page)).toHaveText("7.0 kn");
  });
});
