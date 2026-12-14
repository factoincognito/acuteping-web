import { readFileSync } from "node:fs";
import { expect, openSection, settled, test } from "./helpers";

// A browser of early 2022 (Safari and iOS Safari 15.3, Firefox 96 and 97) has no
// Array.prototype.at and no HTMLDialogElement, and does not know the dialog element
// either: it treats it like any unknown element. The page has to run without all of
// that: no uncaught error, the angles card opens without a question, the "?" buttons
// do nothing but also throw nothing, and no dialog is shown.

test.beforeEach(async ({ page }) => {
  // Serve the page with the dialog element renamed to one the browser does not know.
  await page.route("**/", async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/<(\/?)dialog\b/g, "<$1xdialog");
    await route.fulfill({ response, body });
  });
  await page.addInitScript(() => {
    // @ts-expect-error: removed on purpose to stand for the older browser
    delete Array.prototype.at;
    // @ts-expect-error: removed on purpose to stand for the older browser
    delete window.HTMLDialogElement;
  });
  await page.goto("/");
  await settled(page);
});

test("the page loads and draws All beams compared without an error", async ({ page }) => {
  expect(await page.evaluate(() => typeof Array.prototype.at)).toBe("undefined");
  expect(await page.evaluate(() => typeof window.HTMLDialogElement)).toBe("undefined");
  await openSection(page, "cmp");
  await expect(page.locator("#sec-cmp")).toBeVisible();
});

test("the beam angles open at once, with no question", async ({ page }) => {
  const angles = 'details[data-sub="ang-h"]';
  await page.locator(`${angles} > summary`).click();
  await expect(page.locator(angles)).toHaveAttribute("open", "");
  await expect(page.locator("#cone0")).toBeVisible();
});

test("a help button opens nothing and throws nothing", async ({ page }) => {
  await page.locator('label[for="dep"] > button.qm').click();
  await settled(page);
  await expect(page.locator("#help-dlg")).not.toHaveAttribute("open", "");
});

test("no dialog shows, because the browser does not know the element", async ({ page }) => {
  for (const id of ["ang-dlg", "dsp-dlg", "nod-dlg", "help-dlg", "hist-dlg"]) {
    expect(await page.evaluate((i) => document.getElementById(i)?.constructor.name, id)).toBe(
      "HTMLUnknownElement",
    );
    await expect(page.locator(`#${id}`)).toBeHidden();
  }
});

test("the link of the version history opens nothing and throws nothing", async ({ page }) => {
  await page.locator("#hist-open").click();
  await settled(page);
  await expect(page.locator("#hist-dlg")).not.toHaveAttribute("open", "");
});

test("a stored version below the build's opens nothing, throws nothing, and the key holds the build's", async ({
  page,
}) => {
  await page.evaluate(() => localStorage.setItem("acuteping.seen-version", "0.0.1"));
  await page.reload();
  await settled(page);
  await expect(page.locator("#hist-dlg")).not.toHaveAttribute("open", "");
  const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
  expect(await page.evaluate(() => localStorage.getItem("acuteping.seen-version"))).toBe(version);
});
