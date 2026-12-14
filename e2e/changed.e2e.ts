import { expect, gotoWith, settled, test } from "./helpers";

// A box whose value the visitor changed has an orange background (the value is not the
// one the selected transducer's preset gives it, or, for a box a preset does not fill,
// the page's own); it returns to normal when the value is put back.

type Page = import("@playwright/test").Page;

/** The box a field sits in: the one the stepper and the beam angles draw around it. */
const boxOf = (page: Page, id: string) => page.locator(`.box:has(#${id}), .ain:has(#${id})`);

/** The background of a box as three numbers, red, green and blue. */
async function background(page: Page, id: string): Promise<number[]> {
  const text = await boxOf(page, id).evaluate((el) => getComputedStyle(el).backgroundColor);
  return (text.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
}

/** Opens the panel of the beam angles, which asks to be confirmed first. */
async function openAngles(page: Page): Promise<void> {
  const card = page.locator('details.sub[data-sub="ang-h"]');
  await card.locator("> summary").click();
  await page.locator("#ang-dlg .dlg-ok").click();
  await expect(card).toHaveAttribute("open", "");
}

/** Every box of the page that is marked as changed. */
const changedBoxes = (page: Page) => page.locator(".box.changed, .ain.changed");

test.describe("an input box whose value was changed", () => {
  test.beforeEach(async ({ page }) => {
    await gotoWith(page, { v: {}, ui: {} });
  });

  test("is orange, and no box is when nothing was changed", async ({ page }) => {
    await expect(changedBoxes(page)).toHaveCount(0);
    const normal = await background(page, "dep");
    await page.locator("#dep").fill("12");
    await settled(page);
    await expect(boxOf(page, "dep")).toHaveClass(/changed/);
    const [red = 0, green = 0, blue = 0] = await background(page, "dep");
    expect(red).toBeGreaterThan(green);
    expect(green).toBeGreaterThan(blue);
    expect(await background(page, "dep")).not.toEqual(normal);
    await expect(boxOf(page, "ssr")).not.toHaveClass(/changed/);
  });

  test("goes back to normal when the value is put back, in any spelling of the number", async ({
    page,
  }) => {
    await page.locator("#dep").fill("12");
    await settled(page);
    await expect(boxOf(page, "dep")).toHaveClass(/changed/);
    await page.locator("#dep").fill("10,0");
    await settled(page);
    await expect(boxOf(page, "dep")).not.toHaveClass(/changed/);
  });

  test("is a field of any section, a text that is no number included", async ({ page }) => {
    await page.locator("#atsb").fill("25");
    await page.locator("#zt").fill("abc");
    await settled(page);
    await expect(boxOf(page, "atsb")).toHaveClass(/changed/);
    await expect(boxOf(page, "zt")).toHaveClass(/changed/);
  });
});

test.describe("a page that loads with a value saved", () => {
  test("is marked at once when the page loads with the value saved", async ({ page }) => {
    await gotoWith(page, { v: { dep: "12", sog: "3" }, ui: {} });
    await expect(boxOf(page, "dep")).toHaveClass(/changed/);
    await expect(boxOf(page, "sog")).toHaveClass(/changed/);
    await expect(boxOf(page, "ssr")).not.toHaveClass(/changed/);
    await expect(changedBoxes(page)).toHaveCount(3); // dep, sog and the hero box that shows dep
  });
});

test.describe("the unit of the page", () => {
  test("is not a change of the value: switching to feet and miles per hour, and back, marks nothing", async ({
    page,
  }) => {
    await gotoWith(page, { v: {}, ui: {} });
    await page.locator('[data-units="imperial"]').click();
    await settled(page);
    await expect(page.locator("#dep")).toHaveValue("32.8");
    await expect(changedBoxes(page)).toHaveCount(0);
    await page.locator('[data-units="metric"]').click();
    await settled(page);
    await expect(changedBoxes(page)).toHaveCount(0);
  });

  test("is not a change of the value after a reload in feet either", async ({ page }) => {
    await gotoWith(page, {
      v: { units: "imperial", dep: "32.8", sog: "2.3", sogu: "mph" },
      ui: {},
    });
    await expect(page.locator("#dep")).toHaveValue("32.8");
    await expect(changedBoxes(page)).toHaveCount(0);
    await page.locator("#dep").fill("40");
    await settled(page);
    await expect(boxOf(page, "dep")).toHaveClass(/changed/);
  });

  test("a speed is compared as a speed: 2 in km/h is not the 2 knots of the page", async ({
    page,
  }) => {
    await gotoWith(page, { v: {}, ui: {} });
    await page.locator("#sogu").selectOption("kmh");
    await settled(page);
    await expect(page.locator("#sog")).toHaveValue("2");
    await expect(boxOf(page, "sog")).toHaveClass(/changed/);
    await page.locator("#sog").fill("3.7");
    await settled(page);
    await expect(boxOf(page, "sog")).not.toHaveClass(/changed/);
  });
});

test.describe("a beam angle", () => {
  test.beforeEach(async ({ page }) => {
    await gotoWith(page, { v: {}, ui: {} });
    await openAngles(page);
  });

  const first = (page: Page) => page.locator("#ang-img input[data-def]").first();

  test("is changed when it differs from the preset of the transducer, and not when it is the preset's", async ({
    page,
  }) => {
    const id = (await first(page).getAttribute("id")) ?? "";
    const preset = (await first(page).getAttribute("data-def")) ?? "";
    await expect(boxOf(page, id)).not.toHaveClass(/changed/);
    await first(page).fill(String(Number(preset) + 3));
    await settled(page);
    await expect(boxOf(page, id)).toHaveClass(/changed/);
    await page.locator("#ang-reset").evaluate((el: HTMLElement) => el.click());
    await settled(page);
    await expect(boxOf(page, id)).not.toHaveClass(/changed/);
  });

  test("is measured against the transducer chosen now", async ({ page }) => {
    const id = (await first(page).getAttribute("id")) ?? "";
    const before = (await first(page).getAttribute("data-def")) ?? "";
    const options = await page
      .locator("#img-p option")
      .evaluateAll((list) => list.map((option) => (option as HTMLOptionElement).value));
    let other = "";
    for (const value of options) {
      await page.locator("#img-p").selectOption(value);
      await settled(page);
      if ((await first(page).getAttribute("data-def")) !== before) {
        other = value;
        break;
      }
    }
    expect(other).not.toBe("");
    const now = (await first(page).getAttribute("data-def")) ?? "";
    await expect(boxOf(page, id)).not.toHaveClass(/changed/);
    await first(page).fill(before);
    await settled(page);
    await expect(boxOf(page, id)).toHaveClass(/changed/);
    await first(page).fill(now);
    await settled(page);
    await expect(boxOf(page, id)).not.toHaveClass(/changed/);
  });
});

test.describe("the two boxes of the SideScan hero card", () => {
  test("are marked as the fields they show are, in Quick Boat", async ({ page }) => {
    await page.goto("/");
    await settled(page);
    await expect(page.locator("#hero-dep")).toBeVisible();
    await expect(changedBoxes(page)).toHaveCount(0);
    await page.locator("#hero-dep").fill("12");
    await page.locator("#hero-ssr").fill("25");
    await settled(page);
    await expect(boxOf(page, "hero-dep")).toHaveClass(/changed/);
    await expect(boxOf(page, "hero-ssr")).toHaveClass(/changed/);
    await page.locator("#hero-dep").fill("10");
    await settled(page);
    await expect(boxOf(page, "hero-dep")).not.toHaveClass(/changed/);
    await expect(boxOf(page, "hero-ssr")).toHaveClass(/changed/);
  });

  test("are marked when a stepper of the card changes the value", async ({ page }) => {
    await page.goto("/");
    await settled(page);
    await page.locator('.stepper:has(#hero-dep) button[data-step="0.5"]').click();
    await settled(page);
    await expect(boxOf(page, "hero-dep")).toHaveClass(/changed/);
  });
});
