import type { Page } from "@playwright/test";
import { expect, openSection, picture, settled, test } from "./helpers";

// The 3D view where no pointer, no visitor and no picture shows a difference by itself: how often
// it is drawn for what a frame brings, and the page that has no 3D view.

/** Counts the pictures drawn on the 3D view: each begins with a clear of the whole canvas. */
async function countDrawings(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const seen = window as unknown as { drawings3d: number };
    seen.drawings3d = 0;
    const clear = CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect = function (
      ...args: [number, number, number, number]
    ) {
      if (this.canvas.id === "b3d") seen.drawings3d += 1;
      return clear.apply(this, args);
    };
  });
}

const drawings = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { drawings3d: number }).drawings3d);

test.describe("the 3D view is drawn once for the events of a frame", () => {
  /** What the visitor does in one frame: the wheel three times towards the screen and the zoom button twice. */
  const events = (page: Page): Promise<void> =>
    page.evaluate(() => {
      const canvas = document.getElementById("b3d") as HTMLCanvasElement;
      for (let i = 0; i < 3; i++) {
        canvas.dispatchEvent(
          new WheelEvent("wheel", { deltaY: -120, bubbles: true, cancelable: true }),
        );
      }
      const zoom = document.querySelector('button[data-v3="in"]') as HTMLButtonElement;
      zoom.click();
      zoom.click();
    });

  test.beforeEach(async ({ page }) => {
    await countDrawings(page);
    await page.goto("/");
    await openSection(page, "cmp");
  });

  test("three turns of the wheel and two presses of the zoom button in one frame draw once, and draw all five", async ({
    page,
  }) => {
    const start = await drawings(page);
    expect(start).toBeGreaterThan(0);
    await events(page);
    await settled(page);
    expect(await drawings(page)).toBe(start + 1);
    const together = (await picture(page, "b3d")).digest;

    // The same five events one frame each draw five times, and give the picture of the one frame.
    await page.reload();
    await openSection(page, "cmp");
    const before = await drawings(page);
    for (let i = 0; i < 3; i++) {
      await page.locator("#b3d").evaluate((canvas) => {
        canvas.dispatchEvent(
          new WheelEvent("wheel", { deltaY: -120, bubbles: true, cancelable: true }),
        );
      });
      await settled(page);
    }
    for (let i = 0; i < 2; i++) {
      await page
        .locator('button[data-v3="in"]')
        .evaluate((button) => (button as HTMLElement).click());
      await settled(page);
    }
    expect(await drawings(page)).toBe(before + 5);
    expect((await picture(page, "b3d")).digest).toBe(together);
  });

  test("the next frame draws again", async ({ page }) => {
    const start = await drawings(page);
    await events(page);
    await settled(page);
    await events(page);
    await settled(page);
    expect(await drawings(page)).toBe(start + 2);
  });
});

test.describe("a page without the 3D view", () => {
  test("loads and works, and wires nothing to the view that is not there", async ({ page }) => {
    await page.route("**/", async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      const without = body.replace(/<canvas id="b3d"[^>]*>(<\/canvas>)?/, "");
      expect(without).not.toBe(body);
      await route.fulfill({ response, body: without });
    });
    await page.goto("/");
    await expect(page.locator("#b3d")).toHaveCount(0);
    await openSection(page, "ss");
    await expect(page.locator("#sec-ss")).toBeVisible();
  });
});
