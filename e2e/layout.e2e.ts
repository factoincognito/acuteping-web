import type { Page } from "@playwright/test";
import {
  eachSection,
  expect,
  gotoAllOpen,
  gotoWith,
  openSection,
  type Section,
  STORAGE_KEY,
  settled,
  sidewaysOverflow,
  test,
} from "./helpers";

// Full Lab shows one section at a time: these tests look at each section, shown by its tab.
test.use({ realTabs: true });

// The layout of the page in the states the legacy checks t1 to t8 looked at: nothing
// sticks out of its panel or card title, and the page does not scroll sideways.
// Runs at phone and desktop width, in light and dark mode (see playwright.config.ts).

/**
 * One line for each element that sticks out of its panel or the title of its
 * section by more than a pixel, on either side. Pictures are boxes of their own:
 * what is drawn inside an `svg` is not looked at, the `svg` itself is.
 */
async function stickingOut(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found = new Set<string>();
    for (const box of document.querySelectorAll<HTMLElement>(".panel, details.sec > summary")) {
      if (!box.offsetParent) continue;
      const frame = box.getBoundingClientRect();
      for (const el of box.querySelectorAll<Element>("*")) {
        if (el.closest("svg") && el.localName !== "svg") continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0) continue;
        const by = Math.max(rect.right - frame.right, frame.left - rect.left);
        if (by <= 1) continue;
        const name = el.id ? `${el.localName}#${el.id}` : el.localName;
        found.add(`${name} by ${Math.round(by)} px: ${(el.textContent ?? "").trim().slice(0, 40)}`);
      }
    }
    return [...found];
  });
}

/**
 * Waits until the beams of the live sonar are drawn for the state the page is in.
 * The page writes their four texts 120 ms after the last change and a later change
 * cancels the wait, so the texts are read twice, longer apart than that, until two
 * reads are equal.
 */
async function beamsDrawn(page: Page): Promise<void> {
  const read = (): Promise<string> =>
    page.evaluate(() =>
      ["bvF-t", "bvD-t", "bvS-t", "bvW-t"]
        .map((id) => document.getElementById(id)?.textContent ?? "")
        .join("|"),
    );
  let before = await read();
  for (let attempt = 0; attempt < 20; attempt++) {
    await page.waitForTimeout(150);
    const after = await read();
    if (after === before) return;
    before = after;
  }
  throw new Error("the texts of the beams of the live sonar kept changing");
}

/**
 * Fails, naming the state, when something sticks out or the page scrolls sideways: in each
 * section of Full Lab (or the `only` ones), shown by its tab, or in the view as it is with `null`.
 */
async function expectInside(
  page: Page,
  state: string,
  only?: readonly Section[] | null,
): Promise<void> {
  const look = async (where: string): Promise<void> => {
    await settled(page);
    await beamsDrawn(page);
    expect(await stickingOut(page), `${state}${where}: sticks out of its panel`).toEqual([]);
    expect(
      await sidewaysOverflow(page),
      `${state}${where}: page scrolls sideways`,
    ).toBeLessThanOrEqual(0);
  };
  if (only === null) return look("");
  await eachSection(page, (section) => look(` in ${section}`), only);
}

/** The values of the options of a select, or of the buttons of a group. */
async function values(page: Page, selector: string, attribute?: string): Promise<string[]> {
  return page
    .locator(selector)
    .evaluateAll(
      (els, name) =>
        els.map((el) => (name ? (el.getAttribute(name) ?? "") : (el as HTMLOptionElement).value)),
      attribute,
    );
}

test("nothing sticks out of its panel with every section, card, choice and beam angle open", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await gotoAllOpen(page);
  await page.locator('[data-all="1"]').click();
  await page.locator('details[data-sub="ang-h"] > summary').click();
  await page.locator("#ang-dlg .dlg-ok").click();
  await expect(page.locator('details[data-sub="ang-h"]')).toHaveAttribute("open", "");
  await openSection(page, "cmp");
  for (const card of ["behind", "fp", "side", "v3"]) {
    await page.locator(`details[data-sub="${card}"] [data-tosel]`).click();
    await expect(page.locator(`details[data-sub="${card}"] [data-inlsel]`)).toBeVisible();
  }
  await openSection(page, "at");
  // The beams of the live sonar are drawn a moment after the section.
  await expect(page.locator("#bvF-t")).not.toBeEmpty();
  await expectInside(page, "everything open");
});

for (const system of ["metric", "imperial"]) {
  test(`nothing sticks out of its panel with every panel pinned to Quick Boat, in ${system}`, async ({
    page,
  }) => {
    await gotoAllOpen(page);
    const keys = await page
      .locator("details.sub[data-sub]")
      .evaluateAll((cards) =>
        cards
          .filter((card) => !card.closest("#data-list"))
          .map((card) => card.getAttribute("data-sub") ?? ""),
      );
    const ui = { mode: "quick", pins: keys.join(",") };
    await page.evaluate(([key, text]) => localStorage.setItem(key, text), [
      STORAGE_KEY,
      JSON.stringify({ v: { units: system }, ui }),
    ] as const);
    await page.reload();
    await settled(page);
    await expect(page.locator("#qb-stack > section.panel")).toHaveCount(keys.length);
    await expect(page.locator("#bvF-t")).not.toBeEmpty();
    await expectInside(page, `every panel pinned, ${system}`, null);
  });
}

test("nothing sticks out of its panel with each transducer and each live sonar it offers", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await gotoAllOpen(page);
  const transducers = await values(page, "#img-p option");
  expect(transducers.length).toBeGreaterThan(1);
  let combinations = 0;
  for (const transducer of transducers) {
    await openSection(page, "set");
    await page.locator("#img-p").selectOption(transducer);
    for (const live of await values(page, "#live-p option")) {
      await openSection(page, "set");
      await page.locator("#live-p").selectOption(live);
      await expectInside(page, `${transducer} with ${live}`);
      combinations++;
    }
  }
  // A transducer without live sonars would leave the page unchecked.
  expect(combinations).toBeGreaterThanOrEqual(transducers.length);
});

test("nothing sticks out of its panel with each bottom and each beam of Light and shadow", async ({
  page,
}) => {
  await gotoAllOpen(page);
  await openSection(page, "ls");
  const bottoms = await values(page, "#lsb button", "data-v");
  const aims = await values(page, "#lsa button", "data-v");
  expect(bottoms.length).toBeGreaterThan(1);
  expect(aims.length).toBeGreaterThan(1);
  for (const bottom of bottoms) {
    for (const aim of aims) {
      await page.locator(`#lsb button[data-v="${bottom}"]`).click();
      await page.locator(`#lsa button[data-v="${aim}"]`).click();
      await expectInside(page, `Light and shadow, bottom ${bottom}, beam ${aim}`, ["ls"]);
      // Every pair gives results, and none of them is a failed calculation.
      const results = await page.locator("#ls-res").innerText();
      expect(results, `${bottom} ${aim}`).not.toBe("");
      expect(results, `${bottom} ${aim}`).not.toMatch(/NaN|undefined|Infinity/);
    }
  }
});

for (const live of ["at2", "at2xl"]) {
  test(`nothing sticks out of its panel as the beams of ${live} are chosen one by one, with a second transducer`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await gotoAllOpen(page);
    await openSection(page, "set");
    await page.locator("#live-p").selectOption(live);
    await page.locator("#img-s").selectOption("lowrance_nose");
    await page.locator("#dep").fill("8");
    await page.locator("#atr").fill("30");
    await openSection(page, "cmp");
    await page.locator("#allb-none").click();
    await expectInside(page, `${live}, no beam chosen`);
    await openSection(page, "cmp");
    const chips = page.locator("#allb-chips button");
    const count = await chips.count();
    expect(count).toBeGreaterThan(1);
    for (let i = 0; i < count; i++) {
      const chip = chips.nth(i);
      const name = (await chip.innerText()).trim();
      await chip.click();
      await expect(chip).toHaveAttribute("aria-pressed", "true");
      await expectInside(page, `${live}, ${name} chosen`, ["cmp"]);
    }
    await expect(page.locator("#allb-cnt")).toHaveText(`${count} of ${count} shown`);
  });
}

// The star of a panel sits at the right end of its header, beside the arrow. A guarded panel
// (the beam angles) shows a lock chip while it is closed and hides it once it is open; the star
// must not move when the chip goes.
test("the star of a guarded panel stays at the right end of its header when the panel is open", async ({
  page,
}) => {
  await gotoWith(page, { v: {} });
  const card = page.locator('details.sub[data-sub="ang-h"]');
  const gapToRight = (): Promise<number> =>
    card.evaluate((el) => {
      const head = el.querySelector(":scope > summary")?.getBoundingClientRect();
      const star = el.querySelector(":scope > summary .star")?.getBoundingClientRect();
      if (!head || !star) throw new Error("the panel has no header or no star");
      return Math.round(head.right - star.right);
    });
  await expect(card).not.toHaveAttribute("open", "");
  const closed = await gapToRight();
  await card.locator("> summary").click();
  await page.locator("#ang-dlg .dlg-ok").click();
  await expect(card).toHaveAttribute("open", "");
  expect(await gapToRight(), "the star's distance to the right end of the header, open").toBe(
    closed,
  );
});
