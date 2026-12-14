/**
 * The depth and the range of a figure on a data card are written as they are
 * (decision of 2026-12-04, "apyr on 1-5"): the earlier lines wrote them to
 * whole metres, so that a range of 91.4 m read "91 m" and one of 0.4 m "0 m".
 * No preset of the page has a range with decimals, so the registry is replaced
 * here by the real one with some of the Lowrance figures changed: a range of
 * 12.5 m, of 0.4 m and of 91.4 m, and the others as they are.
 */
import { dataRows, dataView } from "./datacards";
import { createFormatter } from "./format";
import type { DataRow, Formatter } from "./types";

jest.mock("./sources", () => {
  const real = jest.requireActual<typeof import("./sources")>("./sources");
  const lowrance = real.IMG_RATED.lowrance;
  const [cone0, cone1] = lowrance.cone;
  const [side0, side1] = lowrance.side;
  return {
    ...real,
    IMG_RATED: {
      ...real.IMG_RATED,
      lowrance: {
        ...lowrance,
        cone: [
          { ...cone0, r: 12.5 },
          { ...cone1, r: 0.4 },
        ],
        side: [{ ...side0, r: 91.4 }, side1],
      },
    },
  };
});

const metric = createFormatter("en-US");
const swedish = createFormatter("sv-SE");
const imperial = createFormatter("en-US", "imperial");

/** The value of a figure of the Lowrance card, by its name. */
function figureOf(fmt: Formatter, name: string): string | undefined {
  const row: DataRow | undefined = dataRows({ local: {}, fmt }).find(
    (r) => r.who.startsWith("Lowrance Active Imaging HD 3-in-1 (Medium") && r.name === name,
  );
  return row?.val;
}

describe("the depth and the range of a figure on a data card, as they are", () => {
  it("writes a depth with decimals as it is: 12.5 m was written 13 m, 0.4 m was written 0 m", () => {
    expect(figureOf(metric, "2D Medium CHIRP 83 kHz, max depth")).toBe("12.5 m");
    expect(figureOf(metric, "2D High CHIRP 200 kHz, max depth")).toBe("0.40 m");
  });

  it("writes a range per side with decimals as it is: 91.4 m was written 91 m", () => {
    expect(figureOf(metric, "SideScan 455 kHz CHIRP, max range per side")).toBe("91.4 m");
  });

  it("keeps a whole depth or range as it was written", () => {
    expect(figureOf(metric, "SideScan 1075 kHz CHIRP, max range per side")).toBe("46 m");
    expect(figureOf(metric, "DownScan 700 kHz CHIRP, max depth")).toBe("46 m");
    expect(figureOf(metric, "DownScan 1200 kHz CHIRP, max depth")).toBe("27 m");
  });

  it("writes the comma of sv-SE", () => {
    expect(figureOf(swedish, "2D Medium CHIRP 83 kHz, max depth")).toBe("12,5 m");
    expect(figureOf(swedish, "2D High CHIRP 200 kHz, max depth")).toBe("0,40 m");
    expect(figureOf(swedish, "SideScan 455 kHz CHIRP, max range per side")).toBe("91,4 m");
    expect(figureOf(swedish, "SideScan 1075 kHz CHIRP, max range per side")).toBe("46 m");
  });

  it("writes feet as they are: 46 m is 150.9 ft, not 151 ft; 12.5 m is a whole 41 ft", () => {
    expect(figureOf(imperial, "SideScan 1075 kHz CHIRP, max range per side")).toBe("150.9 ft");
    expect(figureOf(imperial, "2D Medium CHIRP 83 kHz, max depth")).toBe("41 ft");
    expect(figureOf(imperial, "2D High CHIRP 200 kHz, max depth")).toBe("1.3 ft");
    expect(figureOf(imperial, "DownScan 1200 kHz CHIRP, max depth")).toBe("88.6 ft");
  });

  it("writes the value of the figure into the card of the list", () => {
    const html = dataView({ local: {}, fmt: metric })["data-list"]?.html ?? "";
    expect(html).toContain('<span class="dv">12.5 m</span>');
    expect(html).toContain('<span class="dv">91.4 m</span>');
    expect(html).not.toContain('<span class="dv">13 m</span>');
  });
});
