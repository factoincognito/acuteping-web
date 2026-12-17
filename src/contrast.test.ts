/**
 * The contrast of the accent colour against the colours it is drawn on, from the colours the stylesheet
 * of `index.html` defines: the link in the caution box is the accent on the soft accent, and
 * links and marks elsewhere are the accent on the surface and on the page background. WCAG 2.2
 * criterion 1.4.3 asks 4.5 to 1 of text of this size.
 */
import { parseColour } from "./colour";

// The project's TypeScript does not load the Node types (tsconfig `types`), so
// what this test needs from Node is described here.
declare const __dirname: string;
interface FileSystem {
  readFileSync(path: string, encoding: "utf8"): string;
}
const { readFileSync } = jest.requireActual<FileSystem>("node:fs");

const MARKUP = readFileSync(`${__dirname}/../index.html`, "utf8");

/** The custom properties of the `:root` rule that opens with this selector, as the stylesheet writes them. */
function palette(selector: string): Record<string, string> {
  const start = MARKUP.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no rule ${selector}`);
  const end = MARKUP.indexOf("}", start);
  const vars: Record<string, string> = {};
  for (const m of MARKUP.slice(start, end).matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)) {
    vars[m[1] ?? ""] = (m[2] ?? "").trim();
  }
  return vars;
}

/** The relative luminance of WCAG 2.2. */
function luminance(colour: string): number {
  const [r, g, b] = parseColour(colour).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The contrast ratio of two colours, 1 to 21. */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const SCHEMES: ReadonlyArray<readonly [string, Record<string, string>]> = [
  ["light", palette(":root")],
  ["dark (the setting)", palette(':root[data-theme="dark"]')],
];

describe("the contrast of the accent colour", () => {
  it("reads the palettes it checks: the light one has the accent and the three colours it stands on", () => {
    const light = SCHEMES[0]?.[1] ?? {};
    for (const name of ["--accent", "--accent-soft", "--surface", "--bg"]) {
      expect(light[name]).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("computes the ratio of two colours the way WCAG does", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
    // The pair of the finding, 4.4895 to 1 with the colours of the first reading (154, 90, 0 on 245, 231, 208).
    expect(contrast("#9a5a00", "#f5e7d0")).toBeCloseTo(4.4895, 3);
  });

  for (const [name, colours] of SCHEMES) {
    for (const ground of ["--accent-soft", "--surface", "--bg"]) {
      it(`reaches 4.5 to 1 for the accent on ${ground} in the ${name} scheme`, () => {
        const accent = colours["--accent"];
        const under = colours[ground];
        if (!accent || !under) throw new Error(`no ${ground} or accent in the ${name} palette`);
        expect(contrast(accent, under)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
});
