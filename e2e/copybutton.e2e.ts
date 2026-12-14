import type { Page } from "@playwright/test";
import { expect, settled, test } from "./helpers";

// The label a copy button goes back to is the one it had before its first click, however often
// it is clicked while it still says what happened.

/** The note a button shows lasts this long (the page's `COPY_NOTE_MS`). */
const NOTE_MS = 2500;

/** Loads the page with a clipboard that takes every text and a clock that only the test moves. */
async function open(page: Page): Promise<void> {
  await page.clock.install();
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: () => Promise.resolve() },
      configurable: true,
    });
  });
  await page.goto("/");
  await settled(page);
  await page.clock.pauseAt(new Date(Date.now() + 60_000));
}

/** Adds a copy button with the id `id` and the text `label` to the page. */
async function addButton(page: Page, label: string, id = "extra-copy"): Promise<void> {
  await page.evaluate(
    ([text, target]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.id = target;
      button.setAttribute("data-copy", "a text to copy");
      button.textContent = text;
      document.body.append(button);
    },
    [label, id],
  );
}

/** From now on the page's copying fails: the clipboard refuses and so does the selection. */
async function breakCopying(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: () => Promise.reject(new Error("refused")) },
      configurable: true,
    });
    document.execCommand = (): boolean => false;
  });
}

/** One click on the button, sent to the page as an event. */
async function click(page: Page, id: string): Promise<void> {
  await page.evaluate((target) => document.getElementById(target)?.click(), id);
}

test.describe("a copy button clicked again while it says what happened", () => {
  test("with no label goes back to no label, not to the note", async ({ page }) => {
    await open(page);
    await addButton(page, "");
    await click(page, "extra-copy");
    await expect(page.locator("#extra-copy")).toHaveText("Copied");
    // A second click inside the note.
    await page.clock.runFor(1000);
    await click(page, "extra-copy");
    await expect(page.locator("#extra-copy")).toHaveText("Copied");
    await page.clock.runFor(NOTE_MS + 100);
    await expect(page.locator("#extra-copy")).toHaveText("");
    await expect(page.locator("#extra-copy")).toHaveAttribute("data-lab", "");
  });

  test("with a label goes back to that label", async ({ page }) => {
    await open(page);
    await addButton(page, "Copy address");
    await click(page, "extra-copy");
    await page.clock.runFor(1000);
    await click(page, "extra-copy");
    await expect(page.locator("#extra-copy")).toHaveText("Copied");
    await page.clock.runFor(NOTE_MS + 100);
    await expect(page.locator("#extra-copy")).toHaveText("Copy address");
    await expect(page.locator("#extra-copy")).toHaveAttribute("data-lab", "Copy address");
  });
});

test.describe("the note of a copy button lasts two and a half seconds from its latest click", () => {
  test("after one click, and again after the note has ended", async ({ page }) => {
    await open(page);
    await addButton(page, "Copy address");
    const button = page.locator("#extra-copy");
    await click(page, "extra-copy");
    await expect(button).toHaveText("Copied");
    await page.clock.runFor(NOTE_MS - 1);
    await expect(button).toHaveText("Copied");
    await page.clock.runFor(2);
    await expect(button).toHaveText("Copy address");
    // A click after the note has ended starts a note of its own.
    await click(page, "extra-copy");
    await expect(button).toHaveText("Copied");
    await page.clock.runFor(NOTE_MS - 1);
    await expect(button).toHaveText("Copied");
    await page.clock.runFor(2);
    await expect(button).toHaveText("Copy address");
  });

  test("when the button is clicked again within the note, from the second click", async ({
    page,
  }) => {
    await open(page);
    await addButton(page, "Copy address");
    const button = page.locator("#extra-copy");
    await click(page, "extra-copy");
    await page.clock.runFor(1000);
    await click(page, "extra-copy");
    await expect(button).toHaveText("Copied");
    // 2.5 s after the first click: its note has not ended, the second one is showing.
    await page.clock.runFor(NOTE_MS - 1000);
    await expect(button).toHaveText("Copied");
    // 2.5 s after the second click, less a moment.
    await page.clock.runFor(1000 - 1);
    await expect(button).toHaveText("Copied");
    await page.clock.runFor(2);
    await expect(button).toHaveText("Copy address");
    await expect(button).toHaveAttribute("data-lab", "Copy address");
  });

  test("when a copy that fails follows one that worked, from the failed one", async ({ page }) => {
    await open(page);
    await addButton(page, "Copy address");
    const button = page.locator("#extra-copy");
    await click(page, "extra-copy");
    await expect(button).toHaveText("Copied");
    await breakCopying(page);
    await page.clock.runFor(1000);
    await click(page, "extra-copy");
    await expect(button).toHaveText("Select and copy the address");
    await page.clock.runFor(NOTE_MS - 1000);
    await expect(button).toHaveText("Select and copy the address");
    await page.clock.runFor(1000 - 1);
    await expect(button).toHaveText("Select and copy the address");
    await page.clock.runFor(2);
    await expect(button).toHaveText("Copy address");
  });

  test("on each of two buttons clicked one after the other, from its own click", async ({
    page,
  }) => {
    await open(page);
    await addButton(page, "Copy address", "copy-a");
    await addButton(page, "Copy details", "copy-b");
    const first = page.locator("#copy-a");
    const second = page.locator("#copy-b");
    await click(page, "copy-a");
    await page.clock.runFor(1000);
    await click(page, "copy-b");
    await expect(first).toHaveText("Copied");
    await expect(second).toHaveText("Copied");
    // 2.5 s after the click on the first: its note has ended, the note of the second has not.
    await page.clock.runFor(NOTE_MS - 1000 + 1);
    await expect(first).toHaveText("Copy address");
    await expect(second).toHaveText("Copied");
    await page.clock.runFor(1000 - 2);
    await expect(second).toHaveText("Copied");
    await page.clock.runFor(2);
    await expect(second).toHaveText("Copy details");
    await expect(first).toHaveText("Copy address");
  });

  test("on a button that is gone from the page, with nothing thrown", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await open(page);
    await addButton(page, "Copy address");
    await click(page, "extra-copy");
    await page.evaluate(() => document.getElementById("extra-copy")?.remove());
    await page.clock.runFor(NOTE_MS + 100);
    expect(errors).toEqual([]);
  });
});
