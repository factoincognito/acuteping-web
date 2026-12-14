import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";

// The footer says that the page can be used with no internet connection if it is stored on the
// device. This test does what the paragraph tells a visitor to do: it takes the page the way the
// Download link gives it, and opens the saved file from the disk with the network off.
// Runs at phone and desktop width, in light and dark mode (see playwright.config.ts).

/** How long after the load the saved page is watched for requests and errors, in milliseconds. */
const WATCH_MS = 2000;

test("the page the Download link saves works from a local file with no network, and is the page that was served", async ({
  page,
  request,
  browser,
  colorScheme,
  viewport,
}, testInfo) => {
  // Take the link's target as the page serves it, and save it as the browser does.
  await page.goto("/");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("footer .offline a").click(),
  ]);
  expect(download.suggestedFilename()).toBe("acuteping.html");
  const file = testInfo.outputPath("acuteping.html");
  await download.saveAs(file);

  // The saved file and the served page are the same bytes.
  const served = await request.get("/");
  expect(served.ok()).toBe(true);
  expect(readFileSync(file).equals(await served.body())).toBe(true);

  // Open the saved file from a local path in a context that has no network.
  const offline = await browser.newContext({
    offline: true,
    colorScheme: colorScheme ?? "light",
    viewport,
  });
  try {
    // Anything that is not the file itself is refused; the file's own load is not a route.
    await offline.route(/^(?!file:)/, (route) => route.abort());
    const local = await offline.newPage();
    const problems: string[] = [];
    const requested: string[] = [];
    local.on("console", (message) => {
      if (message.type() === "error") problems.push(`console error: ${message.text()}`);
    });
    local.on("pageerror", (error) => problems.push(`uncaught error: ${error.message}`));
    local.on("request", (r) => requested.push(r.url()));

    const url = pathToFileURL(file).href;
    await local.goto(url);
    const loaded = Date.now();
    await expect(local.locator("h1")).toHaveText("Sonar Geometry Calculator");
    // The page's script ran: the first visitor's Quick Boat card has its result.
    await expect(local.locator("#hero-x")).toHaveText("17.3 m");
    // A number typed into the Depth box gives results.
    await local.locator("#hero-dep").fill("12");
    await expect(local.locator("#hero-x")).toHaveText("16.0 m");
    await expect(local.locator("#hero-c2")).toHaveText("8.0 m (8.0 too short)");
    await expect(local.locator("#hero-sketch > *")).not.toHaveCount(0);

    // The colour scheme of the visitor's device is the one the saved page shows.
    const background = await local.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const [red = 0] = background.match(/\d+/g)?.map(Number) ?? [];
    expect(red > 128, `body background ${background} in ${colorScheme} mode`).toBe(
      colorScheme !== "dark",
    );

    // Nothing left the file: the only request is the file itself, and nothing was printed as an error.
    // The check covers the first WATCH_MS after the load, not just the moment the steps above end,
    // so that code the page runs after a delay is caught too; a test that is already past that
    // time does not wait.
    await local.waitForTimeout(Math.max(0, WATCH_MS - (Date.now() - loaded)));
    expect(requested).toEqual([url]);
    expect(problems).toEqual([]);

    // The network really is off: a request to the server that served the page fails. This
    // comes last because the browser prints a console error for the failed request.
    const reachable = await local.evaluate(
      (address) =>
        fetch(address, { mode: "no-cors" }).then(
          () => true,
          () => false,
        ),
      new URL("/", page.url()).href,
    );
    expect(reachable, "the offline context reached the network").toBe(false);
  } finally {
    await offline.close();
  }
});
