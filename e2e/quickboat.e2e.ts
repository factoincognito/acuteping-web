import { expect, gotoWith, type Page, STORAGE_KEY, saved, settled, test } from "./helpers";

// Quick Boat holds the panels a visitor pinned; Full Lab holds every section.
// A panel is moved, not copied: it is the same element in both.

/** The keys of the panels in the Quick Boat stack, in their order. */
async function stack(page: Page): Promise<string[]> {
  return page
    .locator("#qb-stack > section.panel > details.sub")
    .evaluateAll((cards) => cards.map((card) => card.getAttribute("data-sub") ?? ""));
}

/** Every id that is on the page more than once. */
async function repeatedIds(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const seen = new Map<string, number>();
    for (const el of Array.from(document.querySelectorAll("[id]"))) {
      seen.set(el.id, (seen.get(el.id) ?? 0) + 1);
    }
    return [...seen].filter(([, count]) => count > 1).map(([id]) => id);
  });
}

/** Loads the page in `mode` with `pins` pinned, and the first section closed as a visitor first finds them. */
async function gotoPinned(page: Page, mode: "quick" | "lab", pins: string): Promise<void> {
  await gotoWith(page, { v: {}, ui: { mode, pins } }, { keepView: true });
}

test.describe("a first visitor", () => {
  test.use({ firstVisit: true });

  test("finds Quick Boat with the SideScan hero card pinned, and nothing else", async ({
    page,
  }) => {
    await page.goto("/");
    await settled(page);
    await expect(page.locator('.modesw [data-mode="quick"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.locator('.modesw [data-mode="lab"]')).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect(page.locator("#qb")).toBeVisible();
    await expect(page.locator("#lab")).toBeHidden();
    await expect(page.locator("#qb-count")).toHaveText("1 panel pinned");
    expect(await stack(page)).toEqual(["hero-ss"]);
    await expect(page.locator('[data-all="1"]')).toBeHidden();
    // The two boxes, the big readout, the two badges, the triangle and the graph of the shortcut errors.
    await expect(page.locator("#hero-dep")).toHaveValue("10");
    await expect(page.locator("#hero-ssr")).toHaveValue("20");
    await expect(page.locator("#hero-x")).toHaveText("17.3 m");
    await expect(page.locator("#hero-c1")).toHaveText("20.0 m (2.7 too far)");
    await expect(page.locator("#hero-c2")).toHaveText("10.0 m (7.3 too short)");
    await expect(page.locator("#hero-sketch > *")).not.toHaveCount(0);
    await expect(page.locator("#hero-err path")).toHaveCount(10);
    expect(await repeatedIds(page)).toEqual([]);
    // Nothing was drawn for the sections nobody can see.
    await expect(page.locator("#cov-svg > *")).toHaveCount(0);
    await expect(page.locator("#sc-x")).toHaveText("");
  });

  test("the text under the title is on screen in Quick Boat and in Full Lab and names both views", async ({
    page,
  }) => {
    await page.goto("/");
    await settled(page);
    const intro = page.locator("header > h1 + p");
    await expect(intro).toBeVisible();
    await expect(intro).toContainText("Quick Boat");
    await expect(intro).toContainText("Full Lab has all the views");
    await page.locator('.modesw [data-mode="lab"]').click();
    await expect(page.locator("#lab")).toBeVisible();
    await expect(intro).toBeVisible();
    await expect(intro).toContainText("Full Lab has all the views");
  });

  test("the unit switch of the header is there in Quick Boat, and the hero card follows it", async ({
    page,
  }) => {
    await page.goto("/");
    await settled(page);
    await page.locator('[data-units="imperial"]').click();
    await expect(page.locator("#hero-dep")).toHaveValue("32.8");
    await expect(page.locator("#hero-x")).toHaveText("56.8 ft");
    await expect(page.locator("#hero-dep ~ .unit, #qb-stack .unit").first()).toHaveText("ft");
    await expect(page.locator("#hero-err")).toHaveAttribute("aria-label", /ft$/);
  });

  test("the two boxes of the hero card write the fields of Settings and Reading", async ({
    page,
  }) => {
    await page.goto("/");
    await settled(page);
    await page.locator("#hero-dep").fill("12");
    await expect(page.locator("#dep")).toHaveValue("12");
    await expect(page.locator("#hero-x")).toHaveText("16.0 m");
    await page.locator("#hero-ssr").fill("25");
    await expect(page.locator("#ssR")).toHaveValue("25");
    await settled(page);
    expect((await saved(page)).v).toMatchObject({ dep: "12", ssR: "25" });
    // The steppers of the card count in the same fields.
    await page.locator('#qb-stack button[data-for="dep"][data-step="0.5"]').click();
    await expect(page.locator("#dep")).toHaveValue("12.5");
    await expect(page.locator("#hero-dep")).toHaveValue("12.5");
    // A depth that is no depth is said in the card.
    await page.locator("#hero-dep").fill("0");
    await expect(page.locator("#hero-dep-err")).toBeVisible();
  });
});

test("a panel is pinned with its star in Full Lab and shows in Quick Boat as the same element", async ({
  page,
}) => {
  await gotoPinned(page, "lab", "hero-ss");
  await page.locator("#sec-ss > summary .st").click();
  const card = page.locator('details.sub[data-sub="in-h"]');
  await expect(card.locator("> summary .star")).toHaveAttribute("aria-pressed", "false");
  await card.evaluate((el) => {
    (el as HTMLElement & { probe?: string }).probe = "the same element";
  });
  await card.locator("> summary .star").click();
  await expect(card.locator("> summary .star")).toHaveAttribute("aria-pressed", "true");
  // The card did not close or open by the click on its star.
  await expect(card).toHaveAttribute("open", "");
  await page.locator('.modesw [data-mode="quick"]').click();
  await expect(page.locator("#qb-count")).toHaveText("2 panels pinned");
  expect(await stack(page)).toEqual(["hero-ss", "in-h"]);
  expect(
    await page
      .locator('#qb-stack details.sub[data-sub="in-h"]')
      .evaluate((el) => (el as HTMLElement & { probe?: string }).probe),
  ).toBe("the same element");
  expect(await repeatedIds(page)).toEqual([]);
  // The Reading panel works where it was moved to: its own box writes the same field.
  await page.locator("#qb-stack #ssR").fill("30");
  await expect(page.locator("#qb-stack #out-x")).not.toHaveText("—");
  await expect(page.locator("#hero-ssr")).toHaveValue("30");
});

test("the stack keeps the order of the pins, and the unpin star takes a panel back to its section", async ({
  page,
}) => {
  await gotoPinned(page, "quick", "err-h,hero-ss,in-h");
  expect(await stack(page)).toEqual(["err-h", "hero-ss", "in-h"]);
  await expect(page.locator("#qb-count")).toHaveText("3 panels pinned");
  await page.locator('#qb-stack details.sub[data-sub="hero-ss"] > summary .star').click();
  expect(await stack(page)).toEqual(["err-h", "in-h"]);
  await expect(page.locator("#qb-count")).toHaveText("2 panels pinned");
  // Back home, the hero card is the first panel of the SideScan section again.
  await page.locator('.modesw [data-mode="lab"]').click();
  await expect(page.locator("#sec-ss .sec-body > section.panel").first()).toHaveAttribute(
    "aria-labelledby",
    "hero-h",
  );
  expect(await repeatedIds(page)).toEqual([]);
  const state = (await saved(page)).ui;
  expect([state.mode, state.pins]).toEqual(["lab", "err-h,in-h"]);
});

test("Quick Boat and the pins are kept across a reload", async ({ page }) => {
  await gotoPinned(page, "quick", "hero-ss");
  await page.locator('.modesw [data-mode="lab"]').click();
  await page.locator("#sec-ss > summary .st").click();
  await page.locator('details.sub[data-sub="err-h"] > summary .star').click();
  await page.locator('.modesw [data-mode="quick"]').click();
  await page.reload();
  await settled(page);
  await expect(page.locator("#qb")).toBeVisible();
  expect(await stack(page)).toEqual(["hero-ss", "err-h"]);
});

test("nothing pinned says so and offers Full Lab", async ({ page }) => {
  await gotoPinned(page, "quick", "");
  await expect(page.locator("#qb-count")).toHaveText("Nothing pinned");
  await expect(page.locator("#qb-empty")).toBeVisible();
  await page.locator('#qb-empty [data-mode="lab"]').click();
  await expect(page.locator("#lab")).toBeVisible();
  await expect(page.locator("#qb")).toBeHidden();
});

test("a pinned panel is drawn although the section it is from is not shown", async ({ page }) => {
  await gotoPinned(page, "quick", "in-h,cov-h,sc-h");
  await expect(page.locator("#out-x")).toHaveText("17.3 m");
  await expect(page.locator("#cov-svg > *")).not.toHaveCount(0);
  await expect(page.locator("#sc-x")).not.toHaveText("");
  // Only the Settings tab is shown in Full Lab, and none of its sections is on screen in Quick Boat.
  await expect(page.locator("#lab")).toBeHidden();
  await expect(page.locator("#sec-ss")).toHaveClass(/off/);
  await expect(page.locator("#sec-vs")).toHaveClass(/off/);
  expect(await repeatedIds(page)).toEqual([]);
});

test("a panel for a sonar that is not ticked is not shown in Quick Boat either", async ({
  page,
}) => {
  await gotoPinned(page, "quick", "in-h,sc-h");
  await expect(page.locator('#qb-stack details.sub[data-sub="sc-h"]')).toBeVisible();
  await page.locator('.modesw [data-mode="lab"]').click();
  await page.locator("#eq-at").uncheck();
  await page.locator('.modesw [data-mode="quick"]').click();
  await expect(page.locator('#qb-stack details.sub[data-sub="sc-h"]')).toBeHidden();
  await expect(page.locator('#qb-stack details.sub[data-sub="in-h"]')).toBeVisible();
});

test("a panel of Settings can be pinned, and its box writes the field in Quick Boat", async ({
  page,
}) => {
  await gotoPinned(page, "quick", "cond-h");
  await expect(page.locator("#qb-stack #dep")).toBeVisible();
  await page.locator("#qb-stack #dep").fill("14");
  await expect(page.locator("#ctx-ls")).toContainText("Depth 14.0 m");
  // The value is kept when the page goes to Full Lab.
  await page.locator('.modesw [data-mode="lab"]').click();
  await expect(page.locator("#dep")).toHaveValue("14");
});

test("every panel can be pinned at once without an id twice, and each has its star", async ({
  page,
}) => {
  await gotoPinned(page, "lab", "");
  const keys = await page
    .locator("details.sub[data-sub]")
    .evaluateAll((cards) =>
      cards
        .filter((card) => !card.closest("#data-list"))
        .map((card) => card.getAttribute("data-sub") ?? ""),
    );
  expect(keys).toHaveLength(35);
  await page.evaluate(([key, text]) => localStorage.setItem(key, text), [
    STORAGE_KEY,
    JSON.stringify({ v: {}, ui: { mode: "quick", pins: keys.join(",") } }),
  ] as const);
  await page.reload();
  await settled(page);
  expect(await stack(page)).toEqual(keys);
  expect(await repeatedIds(page)).toEqual([]);
  await expect(page.locator("#qb-stack .star")).toHaveCount(keys.length);
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sideways).toBeLessThanOrEqual(0);
});

test("the long texts of a pinned panel are behind a ? and are in Full Lab as they were", async ({
  page,
}) => {
  await gotoPinned(page, "lab", "cond-h");
  const hint = page.locator('details[data-sub="cond-h"] p.hint[data-prose]').first();
  const text = (await hint.innerText()).trim();
  expect(text.length).toBeGreaterThan(80);
  await expect(hint).toBeVisible();
  await expect(page.locator('details[data-sub="cond-h"] .proseq').first()).toBeHidden();
  await page.locator('.modesw [data-mode="quick"]').click();
  await expect(page.locator("#qb-stack p.hint[data-prose]").first()).toBeHidden();
  const button = page.locator('#qb-stack details[data-sub="cond-h"] .proseq').first();
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.locator("#help-dlg")).toHaveJSProperty("open", true);
  // Open is not enough: the dialog must be on screen, with its text in it.
  await expect(page.locator("#help-dlg")).toBeVisible();
  await expect(page.locator("#help-x")).toBeVisible();
  await expect(page.locator("#help-x")).toContainText(text.slice(0, 40));
  await page.keyboard.press("Escape");
  await expect(page.locator("#help-dlg")).toHaveJSProperty("open", false);
  await expect(page.locator("#help-dlg")).toBeHidden();
});

test("the ? of a setting in a pinned panel shows its dialog in Quick Boat", async ({ page }) => {
  await gotoPinned(page, "quick", "cond-h");
  const button = page.locator('#qb-stack details[data-sub="cond-h"] .qm').first();
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.locator("#help-dlg")).toBeVisible();
  await expect(page.locator("#help-h")).not.toHaveText("");
  await page.keyboard.press("Escape");
  await expect(page.locator("#help-dlg")).toBeHidden();
});

test("the card of the beam angles asks in Quick Boat too, and opens when it is told to", async ({
  page,
}) => {
  await gotoPinned(page, "quick", "ang-h");
  const card = page.locator('#qb-stack details[data-sub="ang-h"]');
  await expect(card).not.toHaveAttribute("open", "");
  await card.locator("> summary .eyebrow").click();
  await expect(page.locator("#ang-dlg")).toBeVisible();
  await page.locator("#ang-dlg .dlg-ok").click();
  await expect(page.locator("#ang-dlg")).toBeHidden();
  await expect(card).toHaveAttribute("open", "");
});

test("a returning visitor whose saved state has no view is opened in Quick Boat with the first pins", async ({
  page,
}) => {
  await gotoWith(page, { v: { dep: "12" }, ui: { open: { set: true } } }, { keepView: true });
  await expect(page.locator("#qb")).toBeVisible();
  await expect(page.locator("#lab")).toBeHidden();
  expect(await stack(page)).toEqual(["hero-ss"]);
  await expect(page.locator("#hero-dep")).toHaveValue("12");
});

test.describe("a setting that the page refuses", () => {
  test("is said above the stack for a pinned panel of a section, once, with a way to Settings", async ({
    page,
  }) => {
    await gotoWith(
      page,
      { v: { dep: "abc" }, ui: { mode: "quick", pins: "in-h,cov-h,err-h" } },
      { keepView: true },
    );
    const notice = page.locator("#qb-notice");
    await expect(notice).toBeVisible();
    await expect(notice.locator("p.err")).toHaveText(["Fix the depth in Settings."]);
    await notice.getByRole("button", { name: "Change in Settings" }).click();
    // The link of the notice is a link to Settings: it opens Full Lab, at Settings.
    await expect(page.locator("#lab")).toBeVisible();
    await expect(page.locator("#qb")).toBeHidden();
    await expect(page.locator("#sec-set")).toHaveAttribute("open", "");
    await expect(page.locator("#dep")).toBeVisible();
    expect((await saved(page)).ui.mode).toBe("lab");
  });

  test("names the range of SideScan when that is what is wrong, and goes when it is put right", async ({
    page,
  }) => {
    await gotoWith(
      page,
      { v: { ssr: "abc" }, ui: { mode: "quick", pins: "cond-h,in-h" } },
      { keepView: true },
    );
    await expect(page.locator("#qb-notice p.err")).toHaveText([
      "Fix the SideScan range in Settings.",
    ]);
    await page.locator("#qb-stack #ssr").fill("100");
    await expect(page.locator("#qb-notice")).toBeHidden();
    await expect(page.locator("#qb-stack #out-x")).not.toHaveText("—");
  });

  // Each section has its own message element outside its panels; one test per
  // section, with only a panel of that section pinned, so that deleting the
  // section from the notice's list fails exactly one of them.
  test("is said for a pinned panel of 2D and DownScan (vs-serr), and goes when the panel is unpinned", async ({
    page,
  }) => {
    await gotoWith(
      page,
      { v: { dep: "abc" }, ui: { mode: "quick", pins: "cov-h" } },
      { keepView: true },
    );
    await expect(page.locator("#qb-notice p.err")).toHaveText(["Fix the depth in Settings."]);
    await page.locator('#qb-stack details[data-sub="cov-h"] > summary .star').click();
    await expect(page.locator("#qb-notice")).toBeHidden();
  });

  test("is said for a pinned panel of the live sonar (at-serr), and goes when the range is put right", async ({
    page,
  }) => {
    await gotoWith(
      page,
      { v: { atr: "abc" }, ui: { mode: "quick", pins: "pos-h" } },
      { keepView: true },
    );
    await expect(page.locator("#qb-notice p.err")).toHaveText([
      "Fix the live sonar range in Settings.",
    ]);
    await page.locator("#qb-notice").getByRole("button", { name: "Change in Settings" }).click();
    await page.locator("#atr").fill("30");
    await page.locator('.modesw [data-mode="quick"]').click();
    await expect(page.locator("#qb-notice")).toBeHidden();
  });

  test("is said for a pinned panel of All beams compared (cmp-serr), and goes when the panel is unpinned", async ({
    page,
  }) => {
    await gotoWith(
      page,
      { v: { atr: "abc" }, ui: { mode: "quick", pins: "side" } },
      { keepView: true },
    );
    await expect(page.locator("#qb-notice p.err")).toHaveText([
      "Fix the ActiveTarget 2 settings in Settings.",
    ]);
    await page.locator('#qb-stack details[data-sub="side"] > summary .star').click();
    await expect(page.locator("#qb-notice")).toBeHidden();
  });

  test("is not repeated where the hero card shows it, and is not said for a section with no pinned panel", async ({
    page,
  }) => {
    await gotoWith(
      page,
      { v: { dep: "abc" }, ui: { mode: "quick", pins: "hero-ss,cov-h" } },
      { keepView: true },
    );
    await expect(page.locator("#hero-serr")).toBeVisible();
    await expect(page.locator("#qb-notice")).toBeHidden();
    await page.locator('#qb-stack details[data-sub="hero-ss"] > summary .star').click();
    // With the hero card gone the message is the notice's.
    await expect(page.locator("#qb-notice p.err")).toHaveText(["Fix the depth in Settings."]);
    await page.locator('#qb-stack details[data-sub="cov-h"] > summary .star').click();
    await expect(page.locator("#qb-notice")).toBeHidden();
    await page.locator('.modesw [data-mode="lab"]').click();
    await page.locator('details.sub[data-sub="cond-h"] > summary .star').click();
    await page.locator('.modesw [data-mode="quick"]').click();
    expect(await stack(page)).toEqual(["cond-h"]);
    await expect(page.locator("#qb-notice")).toBeHidden();
  });
});
