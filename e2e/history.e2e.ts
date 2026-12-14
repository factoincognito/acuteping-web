import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { readChangelog } from "../src/changelog-file.cjs";
import { type HistoryEntry, parseChangelog } from "../src/history.cjs";
import { expect, STORAGE_KEY, settled, test } from "./helpers";

// The version history (docs/SPEC.md 5.6): a link in the footer, and a dialog that shows the
// changelog of the releases and opens by itself once after an upgrade.

const SEEN = "acuteping.seen-version";
const { version: VERSION } = JSON.parse(readFileSync("package.json", "utf8")) as {
  version: string;
};
const ENTRIES: HistoryEntry[] = parseChangelog(readChangelog("."), VERSION);
const OLDER = ENTRIES[1]?.version ?? "0.0.1";

/** Sets the stored version before the page loads, once for the tab: a reload keeps what the page wrote. */
async function seen(page: Page, value: string | null): Promise<void> {
  await page.addInitScript(
    ([key, v]) => {
      if (sessionStorage.getItem("seeded") !== null) return;
      sessionStorage.setItem("seeded", "1");
      if (v === null) localStorage.removeItem(key as string);
      else localStorage.setItem(key as string, v);
    },
    [SEEN, value] as const,
  );
}

const dialog = (page: Page) => page.locator("#hist-dlg");
const title = (page: Page) => page.locator("#hist-title");
const entries = (page: Page) => page.locator("#hist-dlg .hist-entry");
const link = (page: Page) => page.locator("footer .ver #hist-open");
const stored = (page: Page) => page.evaluate((k) => localStorage.getItem(k), SEEN);

async function load(page: Page): Promise<void> {
  await page.goto("/");
  await settled(page);
}

test.describe("the link", () => {
  test("is a button named Version history in the version line", async ({ page }) => {
    await seen(page, VERSION);
    await load(page);
    await expect(link(page)).toHaveCount(1);
    await expect(link(page)).toHaveText("Version history");
    await expect(page.locator("footer .ver")).toHaveText(`Version ${VERSION}. Version history`);
    expect(await link(page).evaluate((el) => el.tagName)).toBe("BUTTON");
  });

  test("opens the dialog with every entry, newest first, under the title Version history", async ({
    page,
  }) => {
    await seen(page, VERSION);
    await load(page);
    await expect(dialog(page)).not.toHaveAttribute("open", "");
    await link(page).click();
    await expect(dialog(page)).toHaveAttribute("open", "");
    await expect(title(page)).toHaveText("Version history");
    await expect(entries(page)).toHaveCount(ENTRIES.length);
    const headings = await entries(page).locator("h3").allTextContents();
    expect(headings).toEqual(ENTRIES.map((e) => `Version ${e.version} · ${e.date}`));
    const first = await entries(page).first().locator("li").allTextContents();
    expect(first).toEqual(ENTRIES[0]?.lines);
    await expect(page.locator("#hist-more")).toBeHidden();
  });

  test("the link does not change the address or the scroll position", async ({ page }) => {
    await seen(page, VERSION);
    await load(page);
    await link(page).scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => ({ y: scrollY, url: location.href }));
    await link(page).click();
    await page.keyboard.press("Escape");
    const after = await page.evaluate(() => ({ y: scrollY, url: location.href }));
    expect(after.url).toBe(before.url);
    expect(after.y).toBe(before.y);
  });

  test("Close and Escape close it, and the focus goes back to the link", async ({ page }) => {
    await seen(page, VERSION);
    await load(page);
    await link(page).click();
    await expect(dialog(page).getByRole("button", { name: "Close" })).toBeFocused();
    await dialog(page).getByRole("button", { name: "Close" }).click();
    await expect(dialog(page)).not.toHaveAttribute("open", "");
    await expect(link(page)).toBeFocused();
    await link(page).click();
    await expect(dialog(page)).toHaveAttribute("open", "");
    await page.keyboard.press("Escape");
    await expect(dialog(page)).not.toHaveAttribute("open", "");
    await expect(link(page)).toBeFocused();
  });

  test("is modal: the page behind takes no click while it is open", async ({ page }) => {
    await seen(page, VERSION);
    await load(page);
    await link(page).click();
    expect(await dialog(page).evaluate((d) => (d as HTMLDialogElement).matches(":modal"))).toBe(
      true,
    );
  });
});

test.describe("what opens by itself (item 4)", () => {
  test("a stored version below the build's opens What's new with the entries since it", async ({
    page,
  }) => {
    test.skip(ENTRIES.length < 2, "the changelog has one entry only");
    await seen(page, OLDER);
    await load(page);
    await expect(dialog(page)).toHaveAttribute("open", "");
    await expect(title(page)).toHaveText("What's new");
    await expect(entries(page)).toHaveCount(1);
    await expect(entries(page).first().locator("h3")).toHaveText(
      `Version ${VERSION} · ${ENTRIES[0]?.date}`,
    );
    await expect(page.locator("#hist-more")).toBeVisible();
    await expect(page.locator("#hist-more")).toHaveText("Show full history");
    expect(await stored(page)).toBe(VERSION);
  });

  test("the first stored version of the changelog's range opens every entry above it", async ({
    page,
  }) => {
    await seen(page, "0.0.1");
    await load(page);
    await expect(title(page)).toHaveText("What's new");
    await expect(entries(page)).toHaveCount(ENTRIES.length);
    expect(await stored(page)).toBe(VERSION);
  });

  test("Show full history shows every entry, goes away, and leaves the focus on Close", async ({
    page,
  }) => {
    test.skip(ENTRIES.length < 2, "the changelog has one entry only");
    await seen(page, OLDER);
    await load(page);
    await page.locator("#hist-more").click();
    await expect(title(page)).toHaveText("Version history");
    await expect(entries(page)).toHaveCount(ENTRIES.length);
    await expect(page.locator("#hist-more")).toBeHidden();
    await expect(dialog(page).getByRole("button", { name: "Close" })).toBeFocused();
  });

  test("it does not open again at the next load", async ({ page }) => {
    await seen(page, OLDER);
    await load(page);
    await expect(dialog(page)).toHaveAttribute("open", "");
    await page.keyboard.press("Escape");
    await page.reload();
    await settled(page);
    await expect(dialog(page)).not.toHaveAttribute("open", "");
    expect(await stored(page)).toBe(VERSION);
  });

  test("a closed What's new leaves the focus where the browser leaves it, not on the link", async ({
    page,
  }) => {
    await seen(page, OLDER);
    await load(page);
    await page.keyboard.press("Escape");
    await expect(dialog(page)).not.toHaveAttribute("open", "");
    await expect(link(page)).not.toBeFocused();
  });

  for (const [name, value] of [
    ["missing", null],
    ["equal to the build's", VERSION],
    ["above the build's", "99.0.0"],
    ["no version", "garbage"],
    ["a version with a prefix", `v${VERSION}`],
    ["an empty text", ""],
  ] as const) {
    test(`a stored version ${name} opens nothing and the key holds the build's`, async ({
      page,
    }) => {
      await seen(page, value);
      await load(page);
      await expect(dialog(page)).not.toHaveAttribute("open", "");
      expect(await stored(page)).toBe(VERSION);
    });
  }

  test("the saved state is the same before and after the dialog", async ({ page }) => {
    await seen(page, OLDER);
    await load(page);
    const before = await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY);
    expect(before).not.toBeNull();
    if (ENTRIES.length > 1) await page.locator("#hist-more").click();
    await page.keyboard.press("Escape");
    await link(page).click();
    await page.keyboard.press("Escape");
    await settled(page);
    expect(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)).toBe(before);
  });
});

test.describe("a storage that fails (item 4)", () => {
  /** Makes the storage throw for the key of the seen version, from the second script on. */
  async function failing(page: Page, what: "getItem" | "setItem"): Promise<void> {
    await page.addInitScript(
      ([key, method]) => {
        const original = Storage.prototype[method as "getItem" | "setItem"];
        Storage.prototype[method as "getItem" | "setItem"] = function (
          this: Storage,
          name: string,
          ...rest: string[]
        ) {
          if (name === key) throw new Error("storage refused");
          return (original as (n: string, ...r: string[]) => unknown).call(this, name, ...rest);
        } as never;
      },
      [SEEN, what] as const,
    );
  }

  test("a read that throws leaves the page working and opens nothing", async ({ page }) => {
    await seen(page, OLDER);
    await failing(page, "getItem");
    await load(page);
    await expect(page.locator("footer .ver")).toBeVisible();
    await expect(dialog(page)).not.toHaveAttribute("open", "");
    await link(page).click();
    await expect(dialog(page)).toHaveAttribute("open", "");
  });

  test("a write that throws leaves the page working and opens it again at the next load", async ({
    page,
  }) => {
    await seen(page, OLDER);
    await failing(page, "setItem");
    await load(page);
    await expect(dialog(page)).toHaveAttribute("open", "");
    await page.reload();
    await settled(page);
    await expect(dialog(page)).toHaveAttribute("open", "");
  });

  test("a storage that cannot be got hold of leaves the page working and opens nothing", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new Error("storage denied");
        },
      });
    });
    await page.goto("/");
    await settled(page);
    await expect(page.locator("footer .ver")).toBeVisible();
    await expect(dialog(page)).not.toHaveAttribute("open", "");
  });
});

test.describe("the text is shown as text (item 2)", () => {
  test("a line with a < shows as it is written, as no HTML", async ({ page }) => {
    // The built page is minified, so the serialized list is not in it as written. The test serves the
    // page with a plain run of one line's words replaced, and fails unless that run is in the served
    // page exactly once (the positive control): the replacement is then the one place a < gets in.
    const runs = ENTRIES.flatMap((e) =>
      e.lines.flatMap((l) => l.match(/[A-Za-z0-9 ,.]{25,}/g) ?? []),
    );
    const injected = "Look <img src=x onerror=window.pwned=1> and <b>bold</b> here";
    let chosen: string | undefined;
    await page.route("**/", async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      chosen = runs.find((run) => body.split(run).length === 2);
      await route.fulfill({
        response,
        body: chosen === undefined ? body : body.replace(chosen, () => injected),
      });
    });
    await seen(page, VERSION);
    await load(page);
    const run = chosen as string | undefined;
    expect(run, "a plain run of a line occurs once in the page").toBeDefined();
    await link(page).click();
    const items = (await page.locator("#hist-dlg .hist-entry li").allTextContents()).join("\n");
    expect(items).toContain(injected);
    await expect(page.locator("#hist-dlg img")).toHaveCount(0);
    await expect(page.locator("#hist-dlg b")).toHaveCount(0);
    expect(
      await page.evaluate(() => (window as unknown as { pwned?: number }).pwned),
    ).toBeUndefined();
  });
});

test.describe("the dialog on a small screen", () => {
  test("has no sideways scrolling at 375 px and sits inside the window", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await seen(page, VERSION);
    await load(page);
    await link(page).click();
    const m = await page.evaluate(() => {
      const d = document.getElementById("hist-dlg") as HTMLElement;
      const r = d.getBoundingClientRect();
      return {
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        height: innerHeight,
      };
    });
    expect(m.scroll).toBeLessThanOrEqual(m.client);
    expect(m.left).toBeGreaterThanOrEqual(0);
    expect(m.right).toBeLessThanOrEqual(m.client);
    expect(m.top).toBeGreaterThanOrEqual(0);
    expect(m.bottom).toBeLessThanOrEqual(m.height);
  });
});
