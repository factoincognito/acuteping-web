import type { Page } from "@playwright/test";
import { expect, LAB_SEED, STORAGE_KEY, saved, settled, test } from "./helpers";

// Which cards the saved state notes as open must not depend on when the page's script runs.
// A card the markup has open is noted as open when the script starts, not when a toggle event of
// the browser reaches it: that event is sent as the markup is read, and a script that starts
// later (a slow connection, a script held back) never sees it.

/** How long the script of the page is held back behind the markup in the late load. */
const LATE_MS = 300;

/** What the page has saved of its cards, in the order the saved state lists them. */
async function noted(page: Page): Promise<[string, boolean][]> {
  const state = await saved(page);
  return Object.entries((state?.ui?.sub ?? {}) as Record<string, boolean>);
}

/**
 * Holds the script of the page back by `LATE_MS` behind the markup it belongs to. It returns the
 * list of what it could not hold back: a page whose script no longer starts with
 * `<script>"use strict";` or ends with `</script></body>` is served unchanged, and its script would
 * run at once. The list stays empty when both ends were found; `load` fails on a list that is not.
 */
async function holdScriptBack(page: Page): Promise<string[]> {
  const unheld: string[] = [];
  await page.route("**/", async (route) => {
    const response = await route.fetch();
    const text = await response.text();
    const started = text.replace(
      '<script>"use strict";',
      '<script>setTimeout(function(){"use strict";',
    );
    if (started === text) {
      const at = text.indexOf("<script");
      unheld.push(
        `the page's script does not start with <script>"use strict"; it starts with ${JSON.stringify(
          at < 0 ? "(no script)" : text.slice(at, at + 40),
        )}`,
      );
    }
    const html = started.replace(/<\/script>\s*<\/body>/, `},${LATE_MS})</script></body>`);
    if (html === started) {
      unheld.push(
        `the page's script does not end with </script></body>; the page ends with ${JSON.stringify(text.slice(-40))}`,
      );
    }
    await route.fulfill({ response, body: html });
  });
  return unheld;
}

/** Loads the page with `seed` saved, its script at once or late, and waits until it has run. */
async function load(page: Page, seed: unknown, late: boolean): Promise<void> {
  await page.addInitScript(([key, text]) => localStorage.setItem(key, text), [
    STORAGE_KEY,
    JSON.stringify(seed),
  ] as const);
  const unheld = late ? await holdScriptBack(page) : [];
  await page.goto("/");
  // A late load whose script was not held back would pass without being late.
  expect(unheld, "the script of the page was not held back").toEqual([]);
  // The script has run, and made its first save, when the saved state names the tab.
  await expect.poll(async () => (await saved(page))?.ui?.tab).toBeTruthy();
  await settled(page);
  // A script that ran at once is told of each open card by an event, and the notes follow.
  await page.waitForTimeout(LATE_MS);
}

/**
 * What the saved state lists of the cards for a page saved with `sub`: those, then each card that
 * is open now and was not listed, in the order of the page. The card that asks before it opens
 * (`ang-h`) is shut and is not listed.
 */
async function expected(page: Page, sub: Record<string, boolean>): Promise<[string, boolean][]> {
  const open = await page
    .locator("details.sub[open]")
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-sub") ?? ""));
  return [
    ...Object.entries(sub),
    ...open.filter((key) => !(key in sub)).map((key): [string, boolean] => [key, true]),
  ];
}

const SUBS: Record<string, Record<string, boolean>> = {
  "no card noted": {},
  "a card noted as closed": { "sim-h": false },
  "a card noted as open and another as closed": { "cond-h": true, v3: false },
};

for (const late of [true, false]) {
  for (const [name, sub] of Object.entries(SUBS)) {
    test(`notes the cards the markup has open (${late ? "script late" : "script at once"}, ${name})`, async ({
      page,
    }) => {
      await load(page, { ...JSON.parse(LAB_SEED), ui: { mode: "lab", sub } }, late);
      const open = await expected(page, sub);
      // More than thirty cards are open in the markup.
      expect(open.length).toBeGreaterThan(30);
      expect(await noted(page)).toEqual(open);
      // The card that asks before it opens is shut and not noted as open.
      expect(Object.fromEntries(await noted(page))["ang-h"]).toBeUndefined();
    });
  }
}

test("a card a visitor shuts after a late start is noted as closed", async ({ page }) => {
  await load(page, JSON.parse(LAB_SEED), true);
  await page.locator('details[data-sub="sim-h"] > summary').click();
  await expect.poll(async () => Object.fromEntries(await noted(page))["sim-h"]).toBe(false);
  // The others stay noted as open.
  expect(Object.fromEntries(await noted(page))["cond-h"]).toBe(true);
});
