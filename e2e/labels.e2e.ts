import type { Page } from "@playwright/test";
import { CHAR_WIDTH } from "../src/format";
import { expect, gotoWith, openSection, test } from "./helpers";

// The width of a character that the thinning of the labels counts with (`CHAR_WIDTH`) is checked
// here once against the real browser's monospaced digits, and the numbers of the graphs
// are checked for overlap as the browser lays them out.

/** The depths and ranges of the checks: a depth to the page's limit, with the range of ActiveTarget. */
const DEPTHS = ["5", "10", "305", "1000", "12000"] as const;

interface Label {
  text: string;
  size: number;
  x: number;
  y: number;
  width: number;
}

/** The numbers of the graph `id`, in the page's monospaced font, as the browser sets them. */
async function numbers(page: Page, id: string): Promise<Label[]> {
  return page.locator(`#${id}`).evaluate((svg) =>
    [...svg.querySelectorAll("text")]
      .filter((t) => (t.getAttribute("font-family") ?? "").includes("--font-data"))
      .map((t) => {
        const box = t.getBBox();
        return {
          text: t.textContent ?? "",
          size: Number(t.getAttribute("font-size")),
          x: box.x,
          y: Number(t.getAttribute("y")),
          width: box.width,
        };
      }),
  );
}

test.describe("the labels of the graphs", () => {
  test("a digit is no wider than the page's character width", async ({ page }) => {
    await gotoWith(page, { v: { dep: "10", zf: "5" }, ui: { open: { vs: true } } });
    await openSection(page, "vs");
    // The widest case: a text of digits, in the font and the size the numbers have.
    const widths = await page.locator("#cov-graph").evaluate((svg) => {
      const sample = document.createElementNS("http://www.w3.org/2000/svg", "text");
      sample.setAttribute("font-family", "var(--font-data)");
      sample.setAttribute("font-size", "11");
      sample.textContent = "0123456789".repeat(4);
      svg.append(sample);
      const width = sample.getBBox().width;
      sample.remove();
      return { width, chars: sample.textContent?.length ?? 0 };
    });
    // `CHAR_WIDTH` is an upper bound, not the width of the font: the fallback monospace font differs
    // from machine to machine (0.6 em, 0.602 em, and 0.4994 em on the CI runner). The lower bound only
    // shows that the measurement is a real one (a width that is not 0 or NaN, of the text that was
    // written), so it accepts any monospaced font.
    expect(widths.chars).toBe(40);
    expect(Number.isFinite(widths.width)).toBe(true);
    expect(widths.width / widths.chars).toBeLessThanOrEqual(CHAR_WIDTH * 11);
    expect(widths.width / widths.chars).toBeGreaterThan(0.3 * 11);
  });

  for (const depth of DEPTHS) {
    test(`no two numbers share a place, at a depth of ${depth} m`, async ({ page }) => {
      await gotoWith(page, {
        v: { dep: depth, zf: String(Number(depth) / 2), atr: depth },
        ui: { open: { vs: true } },
      });
      await openSection(page, "vs");
      for (const id of ["cov-graph", "off-graph", "cov-svg"]) {
        const labels = await numbers(page, id);
        expect(labels.length).toBeGreaterThan(0);
        // Each label is no wider than the model says it is.
        for (const label of labels) {
          expect(label.width).toBeLessThanOrEqual(
            label.text.length * CHAR_WIDTH * label.size + 1e-6,
          );
        }
        // No two numbers share an area: a number's box is its width across and its font size up from its baseline.
        for (const [i, a] of labels.entries()) {
          for (const b of labels.slice(i + 1)) {
            const across = a.x < b.x + b.width - 0.01 && b.x < a.x + a.width - 0.01;
            const up = a.y - a.size < b.y - 0.01 && b.y - b.size < a.y - 0.01;
            expect([a.text, b.text, across && up]).toEqual([a.text, b.text, false]);
          }
        }
      }
    });
  }
});
