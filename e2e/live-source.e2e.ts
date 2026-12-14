import type { Page } from "@playwright/test";
import { STALE_MS } from "../src/datapoints";
import {
  bind,
  commit,
  DEPTH_PATH,
  delta,
  expect,
  gotoWith,
  lab,
  openSection,
  PREVIEW_URL,
  run,
  SPEED_PATH,
  STAND_IN_ADDRESS,
  saved,
  settled,
  test,
  theConnection,
  timed,
} from "./helpers";

// The Source choice, the readout and the sections with Signal K as the source of the depth or the
// speed (docs/design/live-data-providers.md section 4), through the real provider and the stand-in
// server of `helpers.ts`. The page has no test hook: a reading reaches it only as a frame of a
// WebSocket, as it does for a visitor.

// The Signal K provider is in the preview build only.
test.use({ baseURL: PREVIEW_URL });

const AT = STAND_IN_ADDRESS;

const depthBox = (page: Page) => page.locator("#dep-stepper");
const speedBox = (page: Page) => page.locator("#sog-stepper");

test.describe("the page itself", () => {
  test("has no test hook", async ({ page }) => {
    await lab(page);
    expect(await page.evaluate(() => "acutepingLive" in window)).toBe(false);
  });
});

test.describe("with nothing chosen", () => {
  test("the Source choice offers Typed here, Signal K and Replay for both data points, and the depth is typed", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await lab(page);
    await expect(page.locator("#dep-srcline")).toBeVisible();
    await expect(page.locator("#sog-srcline")).toBeVisible();
    // The preview build has both providers: Signal K and the replay.
    await expect(page.locator("#depth-src option")).toHaveText([
      "Typed here",
      "Signal K",
      "Replay",
    ]);
    await expect(page.locator("#sog-src option")).toHaveText(["Typed here", "Signal K", "Replay"]);
    await expect(page.locator("#dep")).toBeVisible();
    await expect(depthBox(page)).toHaveAttribute("data-sourced", "0");
    await expect(page.locator("#ctx-ls")).toContainText("Depth 10.0 m");
    expect(standIn.connections).toHaveLength(0);
  });
});

test.describe("with Signal K chosen", () => {
  test("no address: No data, not connected, and the sections say No data", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await lab(page);
    await bind(page, "depth");
    await expect(page.locator("#dep-ro-value")).toHaveText("No data");
    await expect(page.locator("#dep-ro-note")).toHaveText("Signal K · not connected");
    await expect(page.locator("#dep-ro-old")).toBeHidden();
    await expect(page.locator("#dep")).toBeHidden();
    await expect(page.locator("#dep-err")).toHaveText("No data");
    await expect(page.locator("#ctx-ls")).toContainText("Depth No data");
    await expect(page.locator("#setup-text")).not.toContainText("depth");
    await openSection(page, "ss");
    await expect(page.locator("#ss-serr")).toHaveText("No data");
    expect(standIn.connections).toHaveLength(0);
  });

  test("connected with a fresh reading: the readout and the sections are live", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await lab(page);
    await commit(page, AT);
    await bind(page, "depth");
    const c = await theConnection(standIn);
    c.send(delta({ [DEPTH_PATH]: 4.2 }));
    await expect(page.locator("#dep-ro-value")).toHaveText("4.2 m");
    await expect(page.locator("#dep-ro-note")).toHaveText(/^Signal K · \d+ s ago$/);
    await expect(page.locator("#dep-ro-old")).toBeHidden();
    await expect(page.locator("#dep-err")).toBeHidden();
    await expect(page.locator("#ctx-ls")).toContainText("Depth 4.2 m");
    await openSection(page, "ss");
    await expect(page.locator("#ss-serr")).toBeHidden();
  });

  test("a reading older than the limit turns to No data, with the old value and its age", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await timed(page, { "depth-src": "signalk", "sk-addr": AT });
    await run(page, 0);
    const c = await theConnection(standIn);
    c.send(delta({ [DEPTH_PATH]: 4.2 }));
    await expect(page.locator("#dep-ro-value")).toHaveText("4.2 m");
    await run(page, STALE_MS.depth + 2000);
    await expect(page.locator("#dep-ro-value")).toHaveText("No data");
    await expect(page.locator("#dep-ro-note")).toHaveText("Signal K");
    await expect(page.locator("#dep-ro-old")).toHaveText(/^last 4\.2 m, \d+ s ago OLD$/);
    await expect(page.locator("#ctx-ls")).toContainText("Depth No data");
  });

  test("a live speed of 0 reads 0 kn, and the sections say Speed is 0.", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await lab(page);
    await commit(page, AT);
    await bind(page, "sog");
    const c = await theConnection(standIn);
    c.send(delta({ [SPEED_PATH]: 0 }));
    await expect(page.locator("#sog-ro-value")).toHaveText("0 kn");
    await expect(page.locator("#sog-err")).toHaveText("Speed is 0.");
    await openSection(page, "db");
    await expect(page.locator("#db-err")).toHaveText("Speed is 0.");
    c.send(delta({ [SPEED_PATH]: 3.6 }));
    await expect(page.locator("#sog-ro-value")).toHaveText("7.0 kn");
    await expect(page.locator("#sog-err")).toBeHidden();
    await expect(speedBox(page)).toHaveAttribute("data-ro", "live");
  });

  test("the typed value is kept, and is never used while Signal K is the source", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await lab(page);
    await commit(page, AT);
    await page.locator("#dep").fill("7");
    await bind(page, "depth");
    const c = await theConnection(standIn);
    await settled(page);
    await expect(page.locator("#ctx-ls")).toContainText("Depth No data");
    c.send(delta({ [DEPTH_PATH]: 4.2 }));
    await expect(page.locator("#ctx-ls")).toContainText("Depth 4.2 m");
    // The typed 7 differs from the default 10, but the readout box does not carry the mark of a changed field:
    // it has the background of the speed's box, a field that is not changed, in light and in dark.
    const plain = await page
      .locator("#sog-stepper .box")
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    await expect(page.locator("#dep-stepper .box")).toHaveCSS("background-color", plain);
    await page.locator("#depth-src").selectOption("settings");
    await settled(page);
    await expect(page.locator("#dep")).toHaveValue("7");
    await expect(page.locator("#ctx-ls")).toContainText("Depth 7.0 m");
  });

  test("a switch of the unit while the speed is sourced converts the typed speed as it does today", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await lab(page);
    await commit(page, AT);
    await bind(page, "sog");
    const c = await theConnection(standIn);
    c.send(delta({ [SPEED_PATH]: 3.6 }));
    await expect(page.locator("#sog-ro-value")).toHaveText("7.0 kn");
    await page.locator("#units").selectOption("imperial");
    await settled(page);
    await expect(page.locator("#sog-ro-value")).toHaveText("8.1 mph");
    await page.locator("#sog-src").selectOption("settings");
    await settled(page);
    await expect(page.locator("#sog")).toHaveValue("2.3");
    await page.locator("#units").selectOption("metric");
    await settled(page);
    await expect(page.locator("#sog")).toHaveValue("2");
  });
});

test.describe("what a change of source drops (3.7)", () => {
  test("depth back to typed and to Signal K again: only No data; the speed keeps its reading", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await timed(page, { "depth-src": "signalk", "sog-src": "signalk", "sk-addr": AT });
    await run(page, 0);
    const c = await theConnection(standIn);
    c.send(delta({ [DEPTH_PATH]: 4.2, [SPEED_PATH]: 3.6 }));
    await expect(page.locator("#dep-ro-value")).toHaveText("4.2 m");
    c.close();
    await expect(page.locator("#dep-ro-old")).toBeVisible();
    await expect(page.locator("#sog-ro-old")).toBeVisible();
    await page.locator("#depth-src").selectOption("settings");
    await page.locator("#depth-src").selectOption("signalk");
    await expect(page.locator("#dep-ro-value")).toHaveText("No data");
    await expect(page.locator("#dep-ro-old")).toBeHidden();
    await expect(page.locator("#sog-ro-old")).toBeVisible();
    await expect(page.locator("#sog-ro-old")).toContainText("last 7.0 kn");
  });
});

test.describe("what is saved (3.11)", () => {
  test("the saved state holds the chosen source and the address; a reload keeps both and opens one connection", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await lab(page);
    await commit(page, AT);
    await bind(page, "depth");
    await theConnection(standIn);
    await expect.poll(async () => (await saved(page)).v["depth-src"]).toBe("signalk");
    expect((await saved(page)).v["sk-addr"]).toBe(AT);
    await page.reload();
    await settled(page);
    await expect(page.locator("#depth-src")).toHaveValue("signalk");
    await expect(page.locator("#sk-addr")).toHaveValue(AT);
    await expect(page.locator("#dep-ro-value")).toHaveText("No data");
    await theConnection(standIn, 1);
  });

  test("a saved source with no address reads No data on load and opens no connection", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await lab(page, { "depth-src": "signalk" });
    await page.waitForTimeout(400);
    await expect(page.locator("#depth-src")).toHaveValue("signalk");
    await expect(page.locator("#dep-ro-value")).toHaveText("No data");
    expect(standIn.connections).toHaveLength(0);
  });
});

test.describe("the SideScan card of Quick Boat", () => {
  test("the depth box becomes the readout, with no steppers, and writes nothing to the depth", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await gotoWith(page, { v: { "depth-src": "signalk", "sk-addr": AT } }, { keepView: true });
    const c = await theConnection(standIn);
    c.send(delta({ [DEPTH_PATH]: 4.2 }));
    await expect(page.locator("#hero-dep-stepper")).toHaveAttribute("data-sourced", "1");
    await expect(page.locator("#hero-dep-ro-value")).toHaveText("4.2 m");
    await expect(page.locator("#hero-dep")).toBeHidden();
    await expect(page.locator("#hero-dep-stepper button")).toHaveCount(2);
    await expect(page.locator("#hero-dep-stepper button").first()).toBeHidden();
    await expect(page.locator("#dep")).toHaveValue("10");
  });
});
