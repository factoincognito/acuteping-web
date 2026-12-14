import {
  expect,
  gotoWith,
  openSection,
  PREVIEW_URL,
  STAND_IN_ADDRESS,
  saved,
  settled,
  test,
} from "./helpers";

// The page a visitor gets (the default build, the base URL of playwright.config.ts) has none of the
// features that only the preview build has (src/features.cjs): no Signal K group and no connection.
// The built file is searched for the strings of each feature by src/build-features.test.ts; these
// tests look at the page in a browser.

/** Counts the sockets the page opens, from before its script runs. */
async function countSockets(page: import("@playwright/test").Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { socketsOpened: number };
    w.socketsOpened = 0;
    const Real = window.WebSocket;
    window.WebSocket = new Proxy(Real, {
      construct(target, args: [string | URL, (string | string[])?]) {
        w.socketsOpened += 1;
        return Reflect.construct(target, args);
      },
    });
  });
}

const opened = (page: import("@playwright/test").Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { socketsOpened: number }).socketsOpened);

test.describe("the released page", () => {
  test("has no Live data group, no Signal K address field and no word of Signal K", async ({
    page,
  }) => {
    await gotoWith(page, { v: {} });
    await openSection(page, "set");
    await settled(page);
    await expect(page.locator("#sk-group")).toHaveCount(0);
    await expect(page.locator("#sk-addr")).toHaveCount(0);
    await expect(page.getByText(/signal\s?k/i)).toHaveCount(0);
    await expect(page.getByText("Live data")).toHaveCount(0);
  });

  test("has no Source choice, so the depth and the speed are typed", async ({ page }) => {
    await gotoWith(page, { v: {} });
    await expect(page.locator("#dep-srcline")).toBeHidden();
    await expect(page.locator("#sog-srcline")).toBeHidden();
    await expect(page.locator("#depth-src option")).toHaveCount(1);
    await expect(page.locator("#sog-src option")).toHaveCount(1);
  });

  test("a state saved by the preview build, with Signal K as the source and an address, loads as typed values and opens no connection", async ({
    page,
  }) => {
    await countSockets(page);
    await gotoWith(page, {
      v: {
        "depth-src": "signalk",
        "sog-src": "signalk",
        "sk-addr": STAND_IN_ADDRESS,
        dep: "7.5",
      },
    });
    await settled(page);
    await expect(page.locator("#depth-src")).toHaveValue("settings");
    await expect(page.locator("#sog-src")).toHaveValue("settings");
    await expect(page.locator("#dep")).toHaveValue("7.5");
    expect(await opened(page)).toBe(0);
    // A change the visitor makes saves the page; the saved state holds no Signal K source. The page keeps a
    // saved field it does not have, here the address, as it does for any field a later page may have.
    await page.locator("#dep").fill("8");
    await page.locator("#dep").blur();
    await settled(page);
    const state = await saved(page);
    expect(state.v["depth-src"]).not.toBe("signalk");
    expect(state.v["sog-src"]).not.toBe("signalk");
    expect(await opened(page)).toBe(0);
  });

  test("a page with nothing saved opens no connection either", async ({ page }) => {
    await countSockets(page);
    await page.goto("/");
    await settled(page);
    await page.waitForTimeout(300);
    expect(await opened(page)).toBe(0);
  });

  test.describe("with the tabs of a visitor", () => {
    test.use({ realTabs: true });

    test("has no tab and no section of the beam measurement instructions, and no link to them", async ({
      page,
    }) => {
      await gotoWith(page, { v: {} });
      await expect(page.locator('#tabs [role="tab"]')).toHaveCount(9);
      await expect(page.locator("#tab-beam")).toHaveCount(0);
      await expect(page.locator("#sec-beam")).toHaveCount(0);
      await expect(page.locator("[data-tab-link]")).toHaveCount(0);
      await expect(page.getByText("Measure your own beams")).toHaveCount(0);
      await page.locator("#tab-data").click();
      await expect(page.locator("#sec-data")).toBeVisible();
      await expect(page.getByText(/measure the beams of your own/i)).toHaveCount(0);
    });

    test("a saved current tab of the beam instructions opens the first tab instead (recovery)", async ({
      page,
    }) => {
      await gotoWith(page, { ui: { tab: "beam" } });
      await expect(page.locator('#tabs [role="tab"][aria-selected="true"]')).toHaveAttribute(
        "data-tab",
        "set",
      );
      await expect(page.locator("#sec-set")).toBeVisible();
    });
  });
});

test.describe("the positive control: the preview build", () => {
  test.use({ baseURL: PREVIEW_URL });

  test("with the same saved state it has the group and opens the connection", async ({
    page,
    standIn,
  }) => {
    await standIn.serve();
    await gotoWith(page, {
      v: { "depth-src": "signalk", "sog-src": "signalk", "sk-addr": STAND_IN_ADDRESS },
    });
    await settled(page);
    await expect(page.locator("#sk-group")).toHaveCount(1);
    await expect(page.locator("#depth-src")).toHaveValue("signalk");
    await expect.poll(() => standIn.connections.length).toBeGreaterThan(0);
  });

  test.describe("the beam measurement instructions, with the tabs of a visitor", () => {
    test.use({ realTabs: true });

    test("have a tab after Data, and its section holds the method, the three rules and the accuracy", async ({
      page,
    }) => {
      await gotoWith(page, { v: {} });
      await expect(page.locator('#tabs [role="tab"]')).toHaveCount(10);
      const keys = await page
        .locator("#tabs [data-tab]")
        .evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute("data-tab")));
      expect(keys).toEqual(["set", "ls", "ss", "vs", "at", "cmp", "db", "data", "beam", "math"]);
      await page.locator("#tab-beam").click();
      const section = page.locator("#sec-beam");
      await expect(section).toBeVisible();
      await expect(section).toContainText("Measure your own beams");
      await expect(section).toContainText("arctan");
      await expect(section).toContainText("both directions");
      await expect(section).toContainText("both sides");
      await expect(section).toContainText("second distance");
      await expect(section).toContainText("2°");
      await expect(section).not.toContainText("Spot-Lock");
    });

    test("are reached from the paragraph in Data and sources, by its link", async ({ page }) => {
      await gotoWith(page, { v: {} });
      await page.locator("#tab-data").click();
      await expect(page.locator("#sec-data")).toBeVisible();
      const link = page.locator('#sec-data [data-tab-link="beam"]');
      await expect(link).toHaveCount(1);
      await link.click();
      await expect(page.locator("#tab-beam")).toHaveAttribute("aria-selected", "true");
      await expect(page.locator("#sec-beam")).toBeVisible();
      await expect(page.locator("#sec-data")).toBeHidden();
    });
  });
});
