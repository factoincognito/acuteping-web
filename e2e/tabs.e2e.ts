import { expect, gotoWith, openSection, saved, settled, sidewaysOverflow, test } from "./helpers";

// Full Lab: one tab for each section, in one line that scrolls sideways, and one section shown at a
// time. These tests run with the tabs as a visitor has them.
test.use({ realTabs: true });

const KEYS = ["set", "ls", "ss", "vs", "at", "cmp", "db", "data", "math"];

/** The key of the tab that is the current one. */
async function current(page: import("@playwright/test").Page): Promise<string[]> {
  return page
    .locator('#tabs [role="tab"][aria-selected="true"]')
    .evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute("data-tab") ?? ""));
}

test("opens on Settings, with one tab for each section and only Settings shown", async ({
  page,
}) => {
  await gotoWith(page, { v: {} });
  await expect(page.locator('#tabs [role="tab"]')).toHaveCount(KEYS.length);
  expect(await current(page)).toEqual(["set"]);
  await expect(page.locator("#sec-set")).toBeVisible();
  for (const key of KEYS.filter((k) => k !== "set")) {
    await expect(page.locator(`#sec-${key}`), key).toBeHidden();
  }
  // Nothing is drawn for a section that is not shown.
  await expect(page.locator("#sketch > *")).toHaveCount(0);
  await expect(page.locator("#cov-svg > *")).toHaveCount(0);
});

test("the tabs are in one line, and the strip scrolls sideways where they do not fit", async ({
  page,
}) => {
  await gotoWith(page, { v: {} });
  const tops = await page
    .locator('#tabs [role="tab"]')
    .evaluateAll((tabs) => tabs.map((tab) => Math.round(tab.getBoundingClientRect().top)));
  expect(new Set(tops).size, "the tabs are in one row").toBe(1);
  const strip = await page.locator("#tabs").evaluate((el) => ({
    scrolls: el.scrollWidth > el.clientWidth,
    wide: el.getBoundingClientRect().width,
  }));
  const viewport = page.viewportSize();
  if (viewport && viewport.width < 500) expect(strip.scrolls).toBe(true);
  expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
  // The current tab is drawn as a tab: it has the page's surface, and the others do not.
  const [now, other] = await Promise.all([
    page.locator("#tab-set").evaluate((el) => getComputedStyle(el).backgroundColor),
    page.locator("#tab-ls").evaluate((el) => getComputedStyle(el).backgroundColor),
  ]);
  expect(now).not.toBe(other);
});

test("the strip does not scroll vertically, whichever tab is the current one", async ({ page }) => {
  await gotoWith(page, { v: {} });
  for (const key of KEYS) {
    await page.locator(`#tab-${key}`).click();
    const strip = await page
      .locator("#tabs")
      .evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }));
    expect(
      strip.scroll,
      `the strip's content height with the ${key} tab current`,
    ).toBeLessThanOrEqual(strip.client);
  }
});

test("a tab shows its section and hides the one before, and the page draws only what is shown", async ({
  page,
}) => {
  await gotoWith(page, { v: {} });
  await page.locator("#tab-ss").click();
  expect(await current(page)).toEqual(["ss"]);
  await expect(page.locator("#sec-ss")).toBeVisible();
  await expect(page.locator("#sec-set")).toBeHidden();
  await expect(page.locator("#out-x")).toHaveText("17.3 m");
  await expect(page.locator("#sketch > *")).not.toHaveCount(0);
  await page.locator("#tab-vs").click();
  await expect(page.locator("#sec-ss")).toBeHidden();
  await expect(page.locator("#o-cone")).not.toHaveText("");
});

test("a section is always open, and its heading is no toggle", async ({ page }) => {
  await gotoWith(page, { v: {} });
  await page.locator("#sec-set > summary .st").click();
  await expect(page.locator("#sec-set")).toHaveAttribute("open", "");
  await expect(page.locator("#sec-set .sec-body")).toBeVisible();
});

test("keeps the tab last used across a reload, and shows it again by its key", async ({ page }) => {
  await gotoWith(page, { v: {} });
  await page.locator("#tab-cmp").click();
  await expect.poll(async () => (await saved(page)).ui.tab).toBe("cmp");
  await page.reload();
  await settled(page);
  expect(await current(page)).toEqual(["cmp"]);
  await expect(page.locator("#sec-cmp")).toBeVisible();
  await expect(page.locator("#sec-set")).toBeHidden();
});

test("opens on the saved tab and falls to the first tab that is shown when its sonar is not ticked", async ({
  page,
}) => {
  await gotoWith(page, { v: { "eq-ss": false }, ui: { tab: "ss" } });
  await expect(page.locator("#tab-ss")).toBeHidden();
  expect(await current(page)).toEqual(["set"]);
  await expect(page.locator("#sec-set")).toBeVisible();
  // The saved tab is kept: when the sonar is ticked again its tab is back, and is the one shown.
  expect((await saved(page)).ui.tab).toBe("ss");
  await page.locator("#eq-ss").check();
  await expect(page.locator("#tab-ss")).toBeVisible();
  expect(await current(page)).toEqual(["ss"]);
});

test("a state saved with Settings closed opens with Settings shown, and the saved value stays", async ({
  page,
}) => {
  // What a visitor has who closed Settings under the page before the tabs.
  await gotoWith(page, { v: {}, ui: { open: { set: false } } });
  expect(await current(page)).toEqual(["set"]);
  await expect(page.locator("#sec-set")).toBeVisible();
  await expect(page.locator("#sec-set")).toHaveAttribute("open", "");
  // The page saves when a tab is chosen; what it saved of `ui.open` is what it was given.
  await page.locator("#tab-ss").click();
  await expect.poll(async () => (await saved(page)).ui.tab).toBe("ss");
  expect((await saved(page)).ui.open).toEqual({ set: false });
});

for (const [name, tab] of [
  ["a number", 3],
  ["null", null],
  ["an object", {}],
  ["empty text", ""],
  ["text that is no tab", "nope"],
  ["a name of the object prototype", "__proto__"],
] as const) {
  test(`a saved tab that is ${name} opens on Settings, and the saved value stays`, async ({
    page,
  }) => {
    await gotoWith(page, { v: {}, ui: { tab } });
    expect(await current(page)).toEqual(["set"]);
    await expect(page.locator("#sec-set")).toBeVisible();
    await expect(page.locator("#sec-ss")).toBeHidden();
    // The bad value is kept until the visitor chooses a tab; then it is replaced.
    expect((await saved(page)).ui.tab).toEqual(tab);
    await page.locator("#tab-vs").click();
    await expect.poll(async () => (await saved(page)).ui.tab).toBe("vs");
  });
}

test("the arrow keys, Home and End move between the tabs", async ({ page }) => {
  await gotoWith(page, { v: {} });
  await page.locator("#tab-set").focus();
  await page.keyboard.press("ArrowRight");
  expect(await current(page)).toEqual(["ls"]);
  await expect(page.locator("#tab-ls")).toBeFocused();
  await page.keyboard.press("End");
  expect(await current(page)).toEqual(["math"]);
  await page.keyboard.press("ArrowRight");
  expect(await current(page)).toEqual(["set"]);
  await page.keyboard.press("ArrowLeft");
  expect(await current(page)).toEqual(["math"]);
  await page.keyboard.press("Home");
  expect(await current(page)).toEqual(["set"]);
});

test("a key with Alt, Ctrl or Meta held is left to the browser", async ({ page }) => {
  await gotoWith(page, { v: {} });
  await page.locator("#tab-ls").click();
  await page.locator("#tab-ls").focus();
  // A listener on the document sees the event after the strip's own handler has had it.
  await page.evaluate(() => {
    const seen: boolean[] = [];
    (window as unknown as { seen: boolean[] }).seen = seen;
    document.addEventListener("keydown", (ev) => {
      // The keys of the modifiers themselves are events too; only the keys the strip knows count.
      if (/^(Arrow|Home|End)/.test(ev.key)) seen.push(ev.defaultPrevented);
    });
  });
  for (const combination of [
    "Alt+ArrowLeft",
    "Alt+ArrowRight",
    "Control+Home",
    "Control+End",
    "Meta+Home",
    "Meta+End",
  ]) {
    await page.keyboard.press(combination);
    expect(await current(page), combination).toEqual(["ls"]);
  }
  // None of the events was cancelled, so the browser keeps them (Alt+Left is Back).
  expect(await page.evaluate(() => (window as unknown as { seen: boolean[] }).seen)).toEqual(
    Array(6).fill(false),
  );
  // The plain key still moves the tab.
  await page.keyboard.press("ArrowRight");
  expect(await current(page)).toEqual(["ss"]);
});

test("a tab that is chosen is scrolled into view in the strip", async ({ page }) => {
  await gotoWith(page, { v: {} });
  await page.locator("#tab-math").scrollIntoViewIfNeeded();
  await page.locator("#tab-math").click();
  const inside = await page.evaluate(() => {
    const strip = document.getElementById("tabs")?.getBoundingClientRect();
    const tab = document.getElementById("tab-math")?.getBoundingClientRect();
    if (!strip || !tab) return false;
    return tab.left >= strip.left - 1 && tab.right <= strip.right + 1;
  });
  expect(inside).toBe(true);
});

test.describe("Your setup", () => {
  test("names the transducers, the live sonar and the depth, and follows them", async ({
    page,
  }) => {
    await gotoWith(page, { v: {} });
    const text = page.locator("#setup-text");
    await expect(text).toContainText("Lowrance");
    await expect(text).toContainText("ActiveTarget 2");
    await expect(text).toContainText("depth 10.0 m");
    await page.locator("#dep").fill("7.5");
    await expect(text).toContainText("depth 7.5 m");
    await page.locator("#eq-at").uncheck();
    await expect(text).not.toContainText("ActiveTarget");
    await page.locator('[data-units="imperial"]').click();
    await expect(text).toContainText("depth 24.6 ft");
  });

  test("its Edit button takes the page to the Settings tab", async ({ page }) => {
    await gotoWith(page, { v: {} });
    await openSection(page, "db");
    await page.locator("#setup-edit").click();
    expect(await current(page)).toEqual(["set"]);
    await expect(page.locator("#sec-set")).toBeInViewport();
  });
});

test.describe("a first visitor", () => {
  test.use({ firstVisit: true });

  test("sees no tabs in Quick Boat, and the tabs once Full Lab is open", async ({ page }) => {
    await page.goto("/");
    await settled(page);
    await expect(page.locator("#tabs")).toBeHidden();
    await expect(page.locator("#setup")).toBeHidden();
    await page.locator('.modesw [data-mode="lab"]').click();
    await expect(page.locator("#tabs")).toBeVisible();
    await expect(page.locator("#setup")).toBeVisible();
    expect(await current(page)).toEqual(["set"]);
  });
});

test("Change in Settings of the Quick Boat notice shows the Settings tab, whichever tab was saved", async ({
  page,
}) => {
  await gotoWith(
    page,
    { v: { dep: "abc" }, ui: { mode: "quick", pins: "in-h,cov-h,err-h", tab: "db" } },
    { keepView: true },
  );
  await expect(page.locator("#qb-notice")).toBeVisible();
  await page.locator("#qb-notice").getByRole("button", { name: "Change in Settings" }).click();
  await expect(page.locator("#tab-set")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#sec-db")).toBeHidden();
  await expect(page.locator("#dep")).toBeVisible();
  await expect.poll(async () => (await saved(page)).ui.tab).toBe("set");
});

test("the tab of the view from behind is labelled Behind the boat, and still fits the strip", async ({
  page,
}) => {
  await gotoWith(page, { v: {} });
  await expect(page.locator("#tab-db")).toHaveText("Behind the boat");
  // The longer label does not make the tabs wrap or the page scroll sideways.
  const tops = await page
    .locator('#tabs [role="tab"]')
    .evaluateAll((tabs) => tabs.map((tab) => Math.round(tab.getBoundingClientRect().top)));
  expect(new Set(tops).size, "the tabs are in one row").toBe(1);
  expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
});
