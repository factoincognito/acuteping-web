import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { STALE_MS } from "../src/datapoints";
import { FIRST_SILENCE_MS, PAUSE_MARGIN_MS, REPLAY_MARKER } from "../src/replay";
import {
  delta,
  expect,
  gotoWith,
  openSection,
  type Page,
  PREVIEW_URL,
  type Section,
  SPEED_PATH,
  STAND_IN_ADDRESS,
  saved,
  test,
  theConnection,
  timed,
} from "./helpers";

// The replay provider on the page (docs/design/live-data-providers.md section 8, step 4b): a second
// build, in the Vite mode `preview`, served on its own port (playwright.config.ts). Nothing here opens
// a connection; the `watched` fixture of the helpers fails a test that requests anything but the
// page's own document. Playwright's clock runs a script faster than real time: the page's timers
// and `performance.now()` follow it.

const DEFAULT_URL = "http://localhost:4173";

const depth = (page: Page) => page.locator("#dep-ro-value");
const speed = (page: Page) => page.locator("#sog-ro-value");

// The times of the `dropouts` script, from the constants that build it (the staleness limits are
// placeholders until the rates of Helm-1 are measured, and the tests follow them): eight readings a
// second apart from `FIRST_SILENCE_MS`, then the pause, then the first reading after it.
const LIMIT_MS = Math.max(STALE_MS.depth, STALE_MS.sog);
const LAST_BEFORE_PAUSE_MS = FIRST_SILENCE_MS + 7000;
const RESUME_MS = LAST_BEFORE_PAUSE_MS + LIMIT_MS + PAUSE_MARGIN_MS;

/** Loads the replay build with the clock under the test's control and nothing saved but `v`. */
async function replayPage(
  page: Page,
  v: Record<string, string> = {},
  section: Section = "set",
): Promise<void> {
  await page.clock.install();
  await gotoWith(page, { v });
  await openSection(page, section);
  // From here the page's clock stands still until `run` moves it, and so do its animation frames.
  await page.clock.pauseAt(new Date(Date.now() + 60_000));
}

/** Moves the page's clock on by `ms`, firing its timers in order. */
async function run(page: Page, ms: number): Promise<void> {
  await page.clock.runFor(ms);
}

/** Lets the page draw what a section needs animation frames for: 64 ms of its clock. */
const frames = (page: Page) => page.clock.runFor(64);

test.describe("the preview build, the replay", () => {
  test.use({ baseURL: PREVIEW_URL });

  test("offers Replay as a source of the depth and of the speed, and a choice of script", async ({
    page,
  }) => {
    await replayPage(page);
    await expect(page.locator("#dep-srcline")).toBeVisible();
    await expect(page.locator("#sog-srcline")).toBeVisible();
    for (const id of ["depth-src", "sog-src"]) {
      const values = await page
        .locator(`#${id} option`)
        .evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
      expect(values).toEqual(["settings", "signalk", "replay"]);
    }
    const scripts = await page
      .locator("#replay-script option")
      .evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
    expect(scripts).toEqual(["steady", "sweep", "dropouts"]);
    await expect(page.locator("#replay-script")).toHaveValue("steady");
    // Nothing is bound to the replay yet: it does not run.
    await expect(depth(page)).toBeHidden();
  });

  test("the steady script makes the depth and the speed live with its values", async ({ page }) => {
    await replayPage(page);
    await page.locator("#depth-src").selectOption("replay");
    await page.locator("#sog-src").selectOption("replay");
    // The script's first message, at 0 s, came when only the depth was bound; the speed has its first reading at 1 s.
    await run(page, 1100);
    await expect(depth(page)).toHaveText("4.2 m");
    await expect(speed(page)).toHaveText("5.1 kn");
    await expect(page.locator("#dep-ro-note")).toHaveText(/^Replay · \d+ s ago$/);
    // A minute on, with a reading each second, still live.
    await run(page, 60_000);
    await expect(depth(page)).toHaveText("4.2 m");
    await expect(page.locator("#dep-ro-old")).toBeHidden();
  });

  test("while it plays a line beside the choice says so, and it says nothing before", async ({
    page,
  }) => {
    await replayPage(page);
    await expect(page.locator("#replay-state")).toHaveText("");
    await page.locator("#depth-src").selectOption("replay");
    await run(page, 100);
    await expect(page.locator("#replay-state")).toHaveText("Replaying Steady, 1 Hz");
    await page.locator("#depth-src").selectOption("settings");
    await run(page, 100);
    await expect(page.locator("#replay-state")).toHaveText("");
  });

  test("the timer runs while a data point is bound to the replay, once, and stops when none is", async ({
    page,
  }) => {
    await replayPage(page);
    // Counts the 50 ms timers that are set and not cleared; the page's `main.ts` uses these two calls.
    await page.evaluate(() => {
      const open = new Set<unknown>();
      const w = window as unknown as {
        setInterval: (f: () => void, ms: number) => unknown;
        clearInterval: (id: unknown) => void;
        openReplayTimers: () => number;
      };
      const set = w.setInterval.bind(window);
      const clear = w.clearInterval.bind(window);
      w.setInterval = (f, ms) => {
        const id = set(f, ms);
        if (ms === 50) open.add(id);
        return id;
      };
      w.clearInterval = (id) => {
        open.delete(id);
        clear(id);
      };
      w.openReplayTimers = () => open.size;
    });
    const timers = () =>
      page.evaluate(() =>
        (window as unknown as { openReplayTimers: () => number }).openReplayTimers(),
      );
    expect(await timers()).toBe(0);
    await page.locator("#depth-src").selectOption("replay");
    expect(await timers()).toBe(1);
    // A second data point bound to it does not start another, and one of the two unbound leaves it running.
    await page.locator("#sog-src").selectOption("replay");
    expect(await timers()).toBe(1);
    await page.locator("#depth-src").selectOption("settings");
    await run(page, 100);
    expect(await timers()).toBe(1);
    await page.locator("#sog-src").selectOption("settings");
    await run(page, 100);
    expect(await timers()).toBe(0);
    // Bound again, it runs again, from the start of its script, and once.
    await page.locator("#depth-src").selectOption("replay");
    expect(await timers()).toBe(1);
    await run(page, 100);
    await expect(depth(page)).toHaveText("4.2 m");
  });

  test("the dropouts script goes to No data after its pause, with the old value and its age", async ({
    page,
  }) => {
    await replayPage(page);
    await page.locator("#replay-script").selectOption("dropouts");
    await page.locator("#depth-src").selectOption("replay");
    // The first silence: no reading has come.
    await run(page, FIRST_SILENCE_MS - 2000);
    await expect(depth(page)).toHaveText("No data");
    await expect(page.locator("#dep-ro-old")).toBeHidden();
    // The first reading.
    await run(page, 2500);
    await expect(depth(page)).toHaveText("5.0 m");
    // A second after the limit has passed since the last reading before the pause, the page is at No data.
    await run(page, LAST_BEFORE_PAUSE_MS + LIMIT_MS + 1000 - (FIRST_SILENCE_MS + 500));
    await expect(depth(page)).toHaveText("No data");
    await expect(page.locator("#dep-ro-old")).toHaveText(/^last 5\.0 m, \d+ s ago OLD$/);
    // The pause ends with a reading.
    await run(page, RESUME_MS + 100 - (LAST_BEFORE_PAUSE_MS + LIMIT_MS + 1000));
    await expect(depth(page)).toHaveText("5.0 m");
  });

  test("a reading the page drops leaves the readout as it was", async ({ page }) => {
    await replayPage(page);
    await page.locator("#replay-script").selectOption("dropouts");
    await page.locator("#depth-src").selectOption("replay");
    await page.locator("#sog-src").selectOption("replay");
    // A second after the first reading after the pause comes a depth of 0, which `take` drops.
    await run(page, RESUME_MS + 1100);
    await expect(depth(page)).toHaveText("5.0 m");
    await expect(speed(page)).toHaveText("2.9 kn");
    // Four seconds on, a speed of -1 is dropped too, and the speed is still the last accepted one.
    await run(page, 4000);
    await expect(speed(page)).toHaveText("2.9 kn");
  });

  test("a speed of 0 from the script reads 0 and says so in a section", async ({ page }) => {
    await replayPage(page, {}, "db");
    await page.locator("#replay-script").selectOption("dropouts");
    await page.locator("#sog-src").selectOption("replay");
    await run(page, RESUME_MS + 10_100);
    await expect(speed(page)).toHaveText("0 kn");
    await expect(page.locator("#db-err")).toHaveText("Speed is 0.");
  });

  test("a change of script drops the held readings of the replay", async ({ page }) => {
    await replayPage(page);
    await page.locator("#depth-src").selectOption("replay");
    await run(page, 100);
    await expect(depth(page)).toHaveText("4.2 m");
    // The dropouts script has its first silence: the old reading of the other script is gone, not shown.
    await page.locator("#replay-script").selectOption("dropouts");
    await run(page, 100);
    await expect(depth(page)).toHaveText("No data");
    await expect(page.locator("#dep-ro-old")).toBeHidden();
  });

  test("the choice of script is saved, and a saved replay source starts on load", async ({
    page,
  }) => {
    await replayPage(page, { "depth-src": "replay", "replay-script": "sweep" });
    await expect(page.locator("#replay-script")).toHaveValue("sweep");
    await run(page, 100);
    // Which of its readings the sweep is at depends on the real time between the load and the pause of the clock.
    await expect(depth(page)).toHaveText(/^\d+\.\d m$/);
    await expect(page.locator("#replay-state")).toHaveText("Replaying Sweep, 10 Hz");
    expect((await saved(page)).v["replay-script"]).toBe("sweep");
    expect((await saved(page)).v["depth-src"]).toBe("replay");
  });

  test("an unknown saved script leaves the first one chosen", async ({ page }) => {
    await replayPage(page, { "replay-script": "no-such-script" });
    await expect(page.locator("#replay-script")).toHaveValue("steady");
  });

  test("the page returning from the background keeps the old value with its age unknown and plays the script again from its start", async ({
    page,
  }) => {
    await replayPage(page);
    await page.locator("#replay-script").selectOption("dropouts");
    await page.locator("#depth-src").selectOption("replay");
    await run(page, 5000);
    await expect(depth(page)).toHaveText("5.0 m");
    // Hidden, then visible again.
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
      Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await frames(page);
    await expect(depth(page)).toHaveText("No data");
    await expect(page.locator("#dep-ro-old")).toHaveText("last 5.0 m OLD");
    // The script is at its start again: without that, its next reading would come within a second.
    await run(page, 1100);
    await expect(depth(page)).toHaveText("No data");
    // Its first silence ends with a reading.
    await run(page, FIRST_SILENCE_MS - 1000);
    await expect(depth(page)).toHaveText("5.0 m");
  });

  // The three guards of the return handler and of the change of script that no test told from their absence
  // (a review of the replay found them).

  /** The page's visibility, as a tab in the background has it, without the event. */
  const setVisibility = (page: Page, state: "hidden" | "visible") =>
    page.evaluate((value) => {
      Object.defineProperty(document, "visibilityState", { value, configurable: true });
    }, state);

  /** The replay on the dropouts script, five seconds in: a fresh reading of 5.0 m. */
  async function replayAtFiveSeconds(page: Page): Promise<void> {
    await replayPage(page);
    await page.locator("#replay-script").selectOption("dropouts");
    await page.locator("#depth-src").selectOption("replay");
    await run(page, 5000);
    await expect(depth(page)).toHaveText("5.0 m");
    await expect(page.locator("#dep-ro-old")).toBeHidden();
  }

  test("a page that is only shown for the first time, or restored with persisted false, is not a return from the background", async ({
    page,
  }) => {
    await replayAtFiveSeconds(page);
    await page.evaluate(() =>
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: false })),
    );
    await frames(page);
    // Nothing was forgotten and the script was not rewound: the reading is as fresh as before.
    await expect(depth(page)).toHaveText("5.0 m");
    await expect(page.locator("#dep-ro-old")).toBeHidden();
  });

  test("a page restored from the cache (persisted true) is a return: the age is unknown and the script starts again", async ({
    page,
  }) => {
    await replayAtFiveSeconds(page);
    await page.evaluate(() =>
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })),
    );
    await frames(page);
    await expect(depth(page)).toHaveText("No data");
    await expect(page.locator("#dep-ro-old")).toHaveText("last 5.0 m OLD");
  });

  test("a page that goes to the background keeps what it has until it returns", async ({
    page,
  }) => {
    await replayAtFiveSeconds(page);
    // Hidden alone: the event of the page leaving. It is not a return, so nothing is forgotten.
    await setVisibility(page, "hidden");
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await frames(page);
    await expect(depth(page)).toHaveText("5.0 m");
    await expect(page.locator("#dep-ro-old")).toBeHidden();
    // Visible again is the return.
    await setVisibility(page, "visible");
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await frames(page);
    await expect(depth(page)).toHaveText("No data");
    await expect(page.locator("#dep-ro-old")).toHaveText("last 5.0 m OLD");
  });

  test("a change of script drops the readings of the replay and no other provider's", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    // The depth comes from the replay, the speed from Signal K: two providers hold a reading.
    await timed(page, { "sog-src": "signalk", "sk-addr": STAND_IN_ADDRESS });
    await page.locator("#depth-src").selectOption("replay");
    await run(page, 100);
    await expect(depth(page)).toHaveText("4.2 m");
    const connection = await theConnection(standIn);
    connection.send(delta({ [SPEED_PATH]: 2.5 }));
    await expect(speed(page)).not.toHaveText("No data");
    const speedBefore = await speed(page).textContent();
    // The change of script takes the replay's reading away; the reading of Signal K stays.
    await page.locator("#replay-script").selectOption("dropouts");
    await run(page, 100);
    await expect(depth(page)).toHaveText("No data");
    await expect(speed(page)).toHaveText(speedBefore ?? "");
  });
});

test.describe("the default build", () => {
  test.use({ baseURL: DEFAULT_URL });

  test("holds no replay code, markup or row", async ({ page }) => {
    const built = join(process.cwd(), "dist", "index.html");
    expect(existsSync(built), "run `npm run build` first").toBe(true);
    expect(readFileSync(built, "utf8")).not.toContain(REPLAY_MARKER);
    // The positive control: the preview build's file does hold it, so the search above can find it.
    const replayBuilt = join(process.cwd(), "dist-preview", "index.html");
    expect(existsSync(replayBuilt), "run `npm run build:preview` first").toBe(true);
    expect(readFileSync(replayBuilt, "utf8")).toContain(REPLAY_MARKER);
    await gotoWith(page, { v: {} });
    await expect(page.locator("#replay-script")).toHaveCount(0);
    await expect(page.locator("#replay-state")).toHaveCount(0);
    // The default build has no provider, so it has no Source choice: only the typed value (src/features.cjs).
    await expect(page.locator("#dep-srcline")).toBeHidden();
    const values = await page
      .locator("#depth-src option")
      .evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
    expect(values).toEqual(["settings"]);
  });

  test("a state saved by the preview build loads as typed values, with no script choice", async ({
    page,
  }) => {
    await gotoWith(page, {
      v: { "depth-src": "replay", "sog-src": "replay", "replay-script": "sweep" },
    });
    await expect(page.locator("#depth-src")).toHaveValue("settings");
    await expect(page.locator("#sog-src")).toHaveValue("settings");
    await expect(page.locator("#replay-script")).toHaveCount(0);
  });
});
