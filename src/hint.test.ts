/**
 * The hint under "Beam angles" in Settings says which transducers have beam
 * angles that Lowrance publishes and which have none that could be found. It
 * is written in the page's markup (`index.html`), not by a module, so these
 * tests read the markup and hold it against the presets and their ratings.
 *
 * The decision of 2026-12-04: the hint does not say it of Lowrance as a whole
 * that it publishes no beam angles; the ActiveTarget 2 XL's page states 20° ×
 * 180° (the calculator rates it 5 out of 5), while no Lowrance page that could
 * be read states an angle for the ActiveTarget 2, the Active Imaging HD
 * 3-in-1 (Medium/High) or the Active Imaging 3-in-1 nose cone.
 */
import { IMG, LIVE } from "./presets";
import { IMG_RATED, LIVE_RATED } from "./sources";

// The project's TypeScript does not load the Node types (tsconfig `types`), so
// what this test needs from Node is described here.
declare const __dirname: string;
interface FileSystem {
  readFileSync(path: string, encoding: "utf8"): string;
}
const { readFileSync } = jest.requireActual<FileSystem>("node:fs");

const MARKUP = readFileSync(`${__dirname}/../index.html`, "utf8");

/** The paragraphs of the page that start as this hint does. */
const HINTS = [
  ...MARKUP.matchAll(/<p class="hint">(Each transducer you pick above[^<]*)<\/p>/g),
].map((m) => m[1] ?? "");

/** The hint, as the page writes it. */
const HINT = HINTS[0] ?? "";

/** The sentences of the hint, each with its full stop, in order. */
const SENTENCES = HINT.split(/(?<=\.) (?=[A-Z])/);

/** The sentence that is about Lowrance. */
const LOWRANCE = SENTENCES.filter((s) => s.startsWith("Lowrance"));

/** What the Lowrance sentence says before and after its "as far as could be found". */
const [PUBLISHED = "", NOT_PUBLISHED = ""] = (LOWRANCE[0] ?? "").split("as far as could be found");

/** A preset's label without the maker's name, as the hint names the transducer. */
const named = (label: string): string => label.replace(/^Lowrance /, "");

/** The two Lowrance imaging transducers and the ActiveTarget 2, which the hint lists as unpublished. */
const UNPUBLISHED = [
  named(LIVE.at2.label),
  named(IMG.lowrance.label),
  named(IMG.lowrance_nose.label),
];

describe("the hint under Beam angles", () => {
  it("is one paragraph of the page and has one sentence about Lowrance", () => {
    expect(HINTS).toHaveLength(1);
    expect(LOWRANCE).toHaveLength(1);
  });

  it("does not say of Lowrance as a whole that it publishes no beam angles", () => {
    expect(HINT).not.toMatch(/Lowrance publishes (no|none)/);
    expect(HINT).not.toMatch(/for its transducers/);
  });

  it("says that Lowrance publishes the ActiveTarget 2 XL's angles, with the figures its page states", () => {
    const xl = LIVE.at2xl;
    expect(PUBLISHED).toContain("Lowrance publishes");
    expect(PUBLISHED).toContain(named(xl.label));
    expect(PUBLISHED).toContain(`${xl.t}° × ${xl.w}°`);
    expect(NOT_PUBLISHED).not.toContain(named(xl.label));
  });

  it("agrees with the rating of the ActiveTarget 2 XL: a manufacturer figure at level 5", () => {
    expect(LIVE_RATED.at2xl.cw).toBe(5);
    expect(LIVE_RATED.at2xl.ct).toBe(5);
    expect(LIVE_RATED.at2xl.srcW).toContain("Lowrance ActiveTarget 2 XL specifications");
    expect(`${LIVE_RATED.at2xl.t}° × ${LIVE_RATED.at2xl.w}°`).toBe("20° × 180°");
  });

  it.each(UNPUBLISHED)(
    "lists %s as one with no published angles, hedged as the Garmin sentence is",
    (name) => {
      expect(NOT_PUBLISHED).toContain(name);
      expect(LOWRANCE[0]).toMatch(/but, as far as could be found, not /);
    },
  );

  it("names the Active Imaging HD 3-in-1 (Medium/High) by the name of its preset", () => {
    expect(NOT_PUBLISHED).toContain("Active Imaging HD 3-in-1 (Medium/High)");
    expect(NOT_PUBLISHED).not.toContain("HDS");
  });

  it("lists no transducer that the calculator rates at the manufacturer's level for its angles", () => {
    for (const key of ["lowrance", "lowrance_nose"] as const) {
      for (const cone of IMG_RATED[key].cone) {
        expect(cone.c).toBeLessThan(5);
      }
    }
    expect(LIVE_RATED.at2.cw).toBeLessThan(5);
    expect(LIVE_RATED.at2.ct).toBeLessThan(5);
  });

  it("names no Lowrance transducer that no preset has (TotalScan has none)", () => {
    expect(HINT).not.toContain("TotalScan");
  });

  it("leaves the rest of the paragraph as it was", () => {
    const rest = SENTENCES.filter((s) => !s.startsWith("Lowrance")).join(" ");
    expect(rest).toBe(
      "Each transducer you pick above fills in these figures, with where each one came from. " +
        "Humminbird publishes its imaging angles and its Dual Spectrum CHIRP angles, measured where the echo is 10 dB below the center (a wider figure than the common 3 dB convention). " +
        "Garmin publishes LiveScope's, and ClearVü and SideVü beam widths in its transducer selection guide without saying how it measures them; the calculator has no preset for them. " +
        "Change any value and every section follows; a source turns orange when your value differs from the preset.",
    );
  });
});

describe("the other texts that say Lowrance publishes no angle", () => {
  const presets: ReadonlyArray<readonly [string, string, string]> = [
    ...Object.entries(IMG).map(([k, p]) => [k, p.label, JSON.stringify(p)] as const),
    ...Object.entries(LIVE).map(([k, p]) => [k, p.label, JSON.stringify(p)] as const),
  ];

  it("belong only to the transducers the hint lists as unpublished", () => {
    const saying = presets
      .filter(([, , json]) => /Lowrance publishes (no|none)/.test(json))
      .map(([key]) => key);
    expect(saying).toEqual(["lowrance", "lowrance_nose", "at2"]);
    for (const [key, label] of presets) {
      if (saying.includes(key)) {
        expect(NOT_PUBLISHED).toContain(named(label));
      }
    }
  });

  it("say it as the hint does, as far as could be found, and never without that", () => {
    const qualified = /as far as could be found, Lowrance publishes (no|none)/i;
    const sayingAtAll = presets.filter(([, , json]) => /Lowrance publishes (no|none)/.test(json));
    const sayingQualified = presets.filter(([, , json]) => qualified.test(json));
    expect(sayingQualified.map(([key]) => key)).toEqual(["lowrance", "lowrance_nose", "at2"]);
    expect(sayingAtAll.map(([key]) => key)).toEqual(sayingQualified.map(([key]) => key));
    for (const [, , json] of sayingAtAll) {
      const said = json.match(/Lowrance publishes (no|none)/g) ?? [];
      const qualifiedSaid = json.match(/as far as could be found, Lowrance publishes (no|none)/gi);
      expect(qualifiedSaid).toHaveLength(said.length);
    }
  });

  it("are not found in the ActiveTarget 2 XL, whose page states its angles", () => {
    expect(JSON.stringify(LIVE.at2xl)).not.toMatch(/publishes (no|none)/);
  });
});
