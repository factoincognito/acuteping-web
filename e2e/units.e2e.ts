import {
  eachSection,
  expect,
  gotoAllOpen,
  gotoWith,
  openSection,
  saved,
  settled,
  test,
} from "./helpers";

// The unit switch (roadmap 5A): metres and knots, or feet and miles per hour.
// Everything below is checked at phone and desktop width, in light and dark.

/** The unit written next to a field, which is the `.unit` span inside the stepper that holds it. */
const unitOf = (page: import("@playwright/test").Page, id: string) =>
  page.locator(`.stepper:has(#${id}) .unit`);

/** The words of the page that name a metric unit: a number and `m`, a speed in m/s or km/h, or a metre or kilometre spelled out. */
const METRIC =
  /(?:\d|\)) ?m(?![\w/])|\bm\/s\b|km\/h|\(m\)|\bmet(?:re|er)s?\b|\bkilomet(?:re|er)s?\b|\bkm\b/i;

/** The prose of the Forward view that names a distance in words. */
const SLICE_HINT = (page: import("@playwright/test").Page) =>
  page.locator(".hint", { hasText: "the slice gets thicker with distance" });

test.describe("a browser whose locale is American", () => {
  test.use({ locale: "en-US" });

  test("a first visitor still gets metric", async ({ page }) => {
    await page.goto("/");
    await settled(page);
    await expect(page.locator("#units")).toHaveValue("metric");
    await expect(page.locator('[data-units="metric"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-units="imperial"]')).toHaveAttribute("aria-pressed", "false");
    await expect(unitOf(page, "dep")).toHaveText("m");
    await expect(page.locator("#dep")).toHaveValue("10");
    await expect(page.locator("#sogu")).toHaveValue("kn");
  });
});

test("the header switch writes every length and the speed in feet and miles per hour", async ({
  page,
}) => {
  await page.goto("/");
  await settled(page);
  await page.locator('[data-units="imperial"]').click();
  await settled(page);
  await expect(page.locator("#units")).toHaveValue("imperial");
  await expect(page.locator('[data-units="imperial"]')).toHaveAttribute("aria-pressed", "true");
  // 10 m, 40 m, 30 m and 0.5 m to a tenth of a foot; 2 kn is 2.3 mph.
  await expect(page.locator("#dep")).toHaveValue("32.8");
  await expect(page.locator("#ssr")).toHaveValue("131.2");
  await expect(page.locator("#atr")).toHaveValue("98.4");
  await expect(page.locator("#zt")).toHaveValue("1.6");
  await expect(page.locator("#sog")).toHaveValue("2.3");
  await expect(page.locator("#sogu")).toHaveValue("mph");
  for (const id of ["dep", "ssr", "atr", "zt"]) await expect(unitOf(page, id)).toHaveText("ft");
  // The angles and the times keep their units.
  await expect(unitOf(page, "atsb")).toHaveText("°");
  // The speed unit offers miles per hour and knots, not km/h.
  const offered = await page
    .locator("#sogu option")
    .evaluateAll((options) =>
      options
        .filter((o) => !(o as HTMLOptionElement).disabled)
        .map((o) => (o as HTMLOptionElement).value),
    );
  expect(offered).toEqual(["kn", "mph"]);
  const state = await saved(page);
  expect(state.v.units).toBe("imperial");
  expect(state.v.dep).toBe("32.8");
  await expect(page.locator("#ctx-ss")).toContainText("Depth 32.8 ft");
});

test("the Settings select does the same as the header switch", async ({ page }) => {
  await page.goto("/");
  await settled(page);
  await page.locator("#units").selectOption("imperial");
  await settled(page);
  await expect(page.locator("#dep")).toHaveValue("32.8");
  await expect(page.locator('[data-units="imperial"]')).toHaveAttribute("aria-pressed", "true");
  await page.locator('[data-units="metric"]').click();
  await settled(page);
  await expect(page.locator("#units")).toHaveValue("metric");
  await expect(page.locator("#dep")).toHaveValue("10");
});

test("a switch there and back leaves every field as it was", async ({ page }) => {
  await gotoWith(page, {
    v: { dep: "7.3", ssr: "55", atr: "18.5", zt: "0.7", sog: "3.5" },
    ui: {},
  });
  const ids = ["dep", "ssr", "atr", "zt", "sog", "sogu", "ssR", "s1", "s2", "ro", "rs", "z", "x"];
  const read = () => Promise.all(ids.map((id) => page.locator(`#${id}`).inputValue()));
  const before = await read();
  await page.locator('[data-units="imperial"]').click();
  await settled(page);
  expect(await read()).not.toEqual(before);
  await page.locator('[data-units="metric"]').click();
  await settled(page);
  expect(await read()).toEqual(before);
});

test("a field typed in feet is read in feet", async ({ page }) => {
  await page.goto("/");
  await settled(page);
  await page.locator('[data-units="imperial"]').click();
  await page.locator("#dep").fill("33");
  await settled(page);
  await expect(page.locator("#ctx-ss")).toContainText("Depth 33.0 ft");
  // The way back writes 33 ft as metres to a hundredth.
  await page.locator('[data-units="metric"]').click();
  await settled(page);
  await expect(page.locator("#dep")).toHaveValue("10.06");
});

test("the steppers step in feet", async ({ page }) => {
  await page.goto("/");
  await settled(page);
  await page.locator('[data-units="imperial"]').click();
  await settled(page);
  // 0.5 m steps become 1 ft, 5 m steps 10 ft, 0.1 m steps half a foot.
  await page.locator('#sec-set button[data-for="dep"][data-step="0.5"]').click();
  await expect(page.locator("#dep")).toHaveValue("33.8");
  await page.locator('#sec-set button[data-for="ssr"][data-step="-5"]').click();
  await expect(page.locator("#ssr")).toHaveValue("121.2");
  await page.locator('#sec-set button[data-for="zt"][data-step="-0.1"]').click();
  await expect(page.locator("#zt")).toHaveValue("1.1");
});

test("the choice is saved and restored, and the chips and the example follow it", async ({
  page,
}) => {
  await page.goto("/");
  await settled(page);
  await page.locator('[data-units="imperial"]').click();
  await settled(page);
  await page.reload();
  await settled(page);
  await expect(page.locator("#units")).toHaveValue("imperial");
  await expect(page.locator("#dep")).toHaveValue("32.8");
  await expect(unitOf(page, "dep")).toHaveText("ft");
  await expect(page.locator("#err-chips button")).toHaveText([
    "3 ft",
    "10 ft",
    "15 ft",
    "25 ft",
    "35 ft",
  ]);
  await expect(page.locator("#rel-chips button")).toHaveText([
    "3 ft",
    "10 ft",
    "15 ft",
    "25 ft",
    "35 ft",
  ]);
  await expect(page.locator("#err-svg")).toHaveAttribute(
    "aria-label",
    "Error of both shortcuts versus screen distance for depths 3, 10, 15, 25 and 35 ft",
  );
  await expect(page.locator("#ex-label")).toHaveText(
    "How to read it: 35 ft depth, object 70 ft out on the screen (marked with dots)",
  );
});

test("the SideScan reading is in feet, with its sketch and its graphs", async ({ page }) => {
  await page.goto("/");
  await settled(page);
  await page.locator('[data-units="imperial"]').click();
  await openSection(page, "ss");
  await expect(page.locator("#ssR")).toHaveValue("65.6");
  await expect(page.locator("#out-x")).toHaveText("56.8 ft");
  await expect(page.locator("#compare #c1")).toHaveText("65.6 ft (8.8 too far)");
  await expect(page.locator("#sketch")).toContainText("ft");
  await expect(page.locator("#sketch")).not.toContainText(" m");
  await expect(page.locator("#err-svg")).toContainText("Distance on screen (ft)");
});

test.describe("with each section shown by its tab", () => {
  test.use({ realTabs: true });

  test("no text of the page names a metre, a metre a second or km/h in any section", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await gotoAllOpen(page);
    await page.locator('[data-units="imperial"]').click();
    await settled(page);
    // A section draws its texts when its tab is chosen, the beams of the live sonar a moment
    // after, so the page is read, section by section, until it is quiet.
    await eachSection(page, async () => {
      await expect
        .poll(async () => {
          const words = await page.evaluate(() => {
            const pieces: string[] = [];
            for (const el of Array.from(document.querySelectorAll("body *"))) {
              if (["SCRIPT", "STYLE", "OPTION", "SELECT"].includes(el.tagName)) continue;
              for (const node of Array.from(el.childNodes)) {
                if (node.nodeType === Node.TEXT_NODE) pieces.push(node.textContent ?? "");
              }
            }
            return pieces.join("\n");
          });
          return words.split("\n").filter((line) => METRIC.test(line));
        })
        .toEqual([]);
    });
    await openSection(page, "at");
    await expect(page.locator("#bvF-t")).toContainText(" ft");
  });
});

test("the prose that names a distance in words follows the system", async ({ page }) => {
  await page.goto("/");
  await settled(page);
  await expect(SLICE_HINT(page)).toContainText("A fish a few meters to the side of your aim");
  await page.locator('[data-units="imperial"]').click();
  await settled(page);
  await expect(SLICE_HINT(page)).toContainText("A fish about 10 feet to the side of your aim");
  await expect(SLICE_HINT(page)).not.toContainText("meters");
  await page.locator('[data-units="metric"]').click();
  await settled(page);
  await expect(SLICE_HINT(page)).toContainText("A fish a few meters to the side of your aim");
});

test("the imperial choice does not change a section that is closed and opened later", async ({
  page,
}) => {
  await page.goto("/");
  await settled(page);
  await page.locator('[data-units="imperial"]').click();
  await openSection(page, "vs");
  await expect(page.locator("#o-cone")).toContainText("ft across");
  await expect(page.locator("#cov-graph")).toContainText("Depth (ft)");
});

// What a visitor and a stale state can do to the switch: a unit changed by hand,
// a value of many decimals, a state that names a unit the system does not offer,
// a field that holds no number.

const read = (page: import("@playwright/test").Page, ids: string[]) =>
  Promise.all(ids.map((id) => page.locator(`#${id}`).inputValue()));

test("a speed unit changed by hand is read as typed on the next switch, to metric", async ({
  page,
}) => {
  await page.goto("/");
  await settled(page);
  // 2 kn is written as 2.3 mph; the visitor then reads the 2.3 as knots.
  await page.locator('[data-units="imperial"]').click();
  await expect(page.locator("#sog")).toHaveValue("2.3");
  await page.locator("#sogu").selectOption("kn");
  await page.locator('[data-units="metric"]').click();
  await settled(page);
  await expect(page.locator("#sog")).toHaveValue("2.3");
  await expect(page.locator("#sogu")).toHaveValue("kn");
});

test("a speed unit changed by hand after a switch back is read as typed on the next switch to imperial", async ({
  page,
}) => {
  await page.goto("/");
  await settled(page);
  // The 2 kn that a switch back wrote, read as 2 km/h: that is 1.2 mph, not the 2.3 mph of 2 kn.
  await page.locator('[data-units="imperial"]').click();
  await page.locator('[data-units="metric"]').click();
  expect(await read(page, ["sog", "sogu"])).toEqual(["2", "kn"]);
  await page.locator("#sogu").selectOption("kmh");
  await page.locator('[data-units="imperial"]').click();
  await settled(page);
  expect(await read(page, ["sog", "sogu"])).toEqual(["1.2", "mph"]);
});

test("a metric value of more than two decimals and a speed in knots come back as typed", async ({
  page,
}) => {
  await gotoWith(page, {
    v: { dep: "10.123", zt: "0.125", ssr: "40.456", sog: "3.55", sogu: "kn" },
    ui: {},
  });
  const ids = ["dep", "zt", "ssr", "sog", "sogu"];
  const before = await read(page, ids);
  expect(before).toEqual(["10.123", "0.125", "40.456", "3.55", "kn"]);
  await page.locator('[data-units="imperial"]').click();
  await settled(page);
  expect(await read(page, ids)).toEqual(["33.2", "0.4", "132.7", "4.1", "mph"]);
  await page.locator('[data-units="metric"]').click();
  await settled(page);
  expect(await read(page, ids)).toEqual(before);
});

test("a speed that left as km/h comes back in knots, and a field changed in between goes back as metres to a hundredth", async ({
  page,
}) => {
  await gotoWith(page, { v: { dep: "10.123", sog: "5", sogu: "kmh" }, ui: {} });
  await page.locator('[data-units="imperial"]').click();
  await expect(page.locator("#sog")).toHaveValue("3.1");
  await page.locator("#dep").fill("33");
  await page.locator('[data-units="metric"]').click();
  await settled(page);
  expect(await read(page, ["dep", "sog", "sogu"])).toEqual(["10.06", "2.7", "kn"]);
});

test("a field left as typed does not keep the value it was written from", async ({ page }) => {
  await gotoWith(page, { v: { dep: "10.5" }, ui: {} });
  await page.locator('[data-units="imperial"]').click();
  await expect(page.locator("#dep")).toHaveValue("34.4");
  // The visitor types text, the switch leaves it, and 34.4 typed later is 34.4 ft (10.49 m), not the 10.5 m it was.
  await page.locator("#dep").fill("abc");
  await page.locator('[data-units="metric"]').click();
  await expect(page.locator("#dep")).toHaveValue("abc");
  await page.locator('[data-units="imperial"]').click();
  await expect(page.locator("#dep")).toHaveValue("abc");
  await page.locator("#dep").fill("34.4");
  await page.locator('[data-units="metric"]').click();
  await settled(page);
  await expect(page.locator("#dep")).toHaveValue("10.49");
});

test("a length field that holds no number is left as typed on a switch, and its label changes", async ({
  page,
}) => {
  await gotoWith(page, { v: { dep: "abc", ssr: "40" }, ui: {} });
  await page.locator('[data-units="imperial"]').click();
  await settled(page);
  await expect(page.locator("#dep")).toHaveValue("abc");
  await expect(unitOf(page, "dep")).toHaveText("ft");
  await expect(page.locator("#ssr")).toHaveValue("131.2");
  await page.locator('[data-units="metric"]').click();
  await settled(page);
  await expect(page.locator("#dep")).toHaveValue("abc");
  await expect(unitOf(page, "dep")).toHaveText("m");
  await expect(page.locator("#ssr")).toHaveValue("40");
});

test("a speed field that holds no number is left as typed, and the unit follows the rule", async ({
  page,
}) => {
  await gotoWith(page, { v: { sog: "abc", sogu: "kmh" }, ui: {} });
  await page.locator('[data-units="imperial"]').click();
  await settled(page);
  expect(await read(page, ["sog", "sogu"])).toEqual(["abc", "mph"]);
  await page.locator('[data-units="metric"]').click();
  await settled(page);
  expect(await read(page, ["sog", "sogu"])).toEqual(["abc", "kn"]);
});

test.describe("a saved state that the page did not write itself", () => {
  test("a `units` that is no option is read as metric and the select is repaired", async ({
    page,
  }) => {
    await gotoWith(page, { v: { units: 5, dep: "12" }, ui: {} });
    await expect(page.locator("#units")).toHaveValue("metric");
    await expect(page.locator('[data-units="metric"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#dep")).toHaveValue("12");
    await expect(unitOf(page, "dep")).toHaveText("m");
    await expect.poll(async () => (await saved(page)).v.units).toBe("metric");
  });

  test("a speed in km/h saved with imperial is converted through m/s, not read as mph", async ({
    page,
  }) => {
    await gotoWith(page, { v: { units: "imperial", dep: "33", sog: "10", sogu: "kmh" }, ui: {} });
    expect(await read(page, ["sog", "sogu"])).toEqual(["6.2", "mph"]);
    await expect(page.locator("#units")).toHaveValue("imperial");
    await expect.poll(async () => (await saved(page)).v.sogu).toBe("mph");
  });

  test("a speed in mph saved with metric is converted into knots", async ({ page }) => {
    await gotoWith(page, { v: { units: "metric", sog: "10", sogu: "mph" }, ui: {} });
    expect(await read(page, ["sog", "sogu"])).toEqual(["8.7", "kn"]);
  });

  test("a unit that is none of the three gives the speed fields their defaults", async ({
    page,
  }) => {
    await gotoWith(page, { v: { units: "imperial", sog: "10", sogu: "furlongs" }, ui: {} });
    expect(await read(page, ["sog", "sogu"])).toEqual(["2", "kn"]);
  });

  test("a speed that is no number is left as typed when its unit has to change", async ({
    page,
  }) => {
    await gotoWith(page, { v: { units: "imperial", sog: "abc", sogu: "kmh" }, ui: {} });
    expect(await read(page, ["sog", "sogu"])).toEqual(["abc", "mph"]);
  });
});
