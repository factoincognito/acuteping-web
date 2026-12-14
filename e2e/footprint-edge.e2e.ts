import { expect, gotoWith, openSection, saved, settled, test } from "./helpers";

// A depth equal to the greatest depth of a 2D cone (305 m for the Lowrance cones, 10,000 m for a cone with
// none) gives a footprint that is a circle of radius 0. The page used to throw there: the legend and the view
// from behind were written and nothing after them, and `save()` was skipped. Every test here also fails on an
// uncaught error or a console error (the `watched` fixture of `helpers.ts`). The row of that circle says it is a
// point that is not drawn (decision of 2026-12-02).

const DEPTH_ROWS: [string, string][] = [
  ["304.9", "15.6 m circle"],
  ["305", "a point straight below the transducer (not drawn)"],
  ["305.1", "doesn't reach the bottom"],
];

test.describe("a depth equal to the greatest depth of a 2D cone", () => {
  for (const [depth, circle] of DEPTH_ROWS) {
    test(`at ${depth} m the page finishes drawing, and saves`, async ({ page }) => {
      await gotoWith(page, { v: {} });
      await openSection(page, "cmp");
      await page.locator("#dep").fill(depth);
      await settled(page);

      await expect(page.locator("#fp-res")).toContainText(`2D Medium CHIRP 83 kHz`);
      await expect(page.locator("#fp-res")).toContainText(circle);
      await expect(page.locator("#fp-svg")).toContainText(`${Number(depth).toFixed(1)} m deep`);
      // The views that come after the footprints in the section are written as well.
      await expect(page.locator("#side-res")).toContainText("2D Medium CHIRP 83 kHz");
      // The end of the drawing, `save()`, has run.
      expect((await saved(page)).v.dep).toBe(depth);
      // No picture of the footprints holds a number that is no number.
      expect(await page.locator("#fp-svg").innerHTML()).not.toMatch(/NaN|Infinity/);

      // The sections after the compared beams are drawn as well.
      await openSection(page, "db");
      await page.locator("#tscr").fill("20");
      await settled(page);
      await expect(page.locator("#db-out")).not.toHaveText("—");
      await openSection(page, "ls");
      await expect(page.locator("#ls-res")).not.toBeEmpty();
    });
  }

  test("at 10,000 m a cone with no greatest depth gives the same", async ({ page }) => {
    await gotoWith(page, { v: { "img-p": "hb_xm9hw" } });
    await openSection(page, "cmp");
    await page.locator("#dep").fill("10000");
    await settled(page);
    await expect(page.locator("#fp-res")).toContainText("2D CHIRP Wide 140–200 kHz");
    await expect(page.locator("#fp-res")).toContainText(
      "a point straight below the transducer (not drawn)",
    );
    await expect(page.locator("#side-res")).toContainText("2D CHIRP Wide 140–200 kHz");
    expect((await saved(page)).v.dep).toBe("10000");
    expect(await page.locator("#fp-svg").innerHTML()).not.toMatch(/NaN|Infinity/);
  });
});
