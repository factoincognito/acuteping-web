import { applyRegions, FEATURES, featureValues, PREVIEW_MODE } from "./features.cjs";

/** A list of two features, for the cases that need one on and one off. */
const TWO = [
  { name: "alpha", constant: "__ALPHA__", defaultBuild: false, previewBuild: true },
  { name: "beta", constant: "__BETA__", defaultBuild: true, previewBuild: true },
] as const;

describe("the list of features", () => {
  test("holds the replay, Signal K and the beam measurement instructions, each with its own constant", () => {
    expect(FEATURES.map((f) => [f.name, f.constant])).toEqual([
      ["replay", "__REPLAY__"],
      ["signalk", "__SIGNALK__"],
      ["beam-help", "__BEAM_HELP__"],
    ]);
  });

  test("no feature is in the default build and every feature is in the preview build", () => {
    for (const f of FEATURES) {
      expect(f.defaultBuild).toBe(false);
      expect(f.previewBuild).toBe(true);
    }
  });

  test("the names and the constants are each used once", () => {
    expect(new Set(FEATURES.map((f) => f.name)).size).toBe(FEATURES.length);
    expect(new Set(FEATURES.map((f) => f.constant)).size).toBe(FEATURES.length);
  });
});

describe("featureValues", () => {
  test("the mode preview turns every feature on", () => {
    expect(PREVIEW_MODE).toBe("preview");
    expect(featureValues("preview")).toEqual({
      __REPLAY__: true,
      __SIGNALK__: true,
      __BEAM_HELP__: true,
    });
  });

  test("every other mode takes the value of the default build, so no feature is on", () => {
    for (const mode of ["production", "development", "replay", "", "Preview", "preview "]) {
      expect(featureValues(mode)).toEqual({
        __REPLAY__: false,
        __SIGNALK__: false,
        __BEAM_HELP__: false,
      });
    }
  });

  test("each feature takes its own value: one on in the default build is on there, and only that one", () => {
    expect(featureValues("production", TWO)).toEqual({ __ALPHA__: false, __BETA__: true });
    expect(featureValues("preview", TWO)).toEqual({ __ALPHA__: true, __BETA__: true });
  });
});

describe("applyRegions", () => {
  const NAMES = TWO.map((f) => f.name);
  const page = [
    "<style>",
    "a { color: red; }",
    "/* feature:alpha begin */",
    ".alpha { color: blue; }",
    "/* feature:alpha end */",
    "</style>",
    "<p>before</p>",
    "<!-- feature:alpha begin -->",
    '<div id="alpha">A</div>',
    "<!-- feature:alpha end -->",
    "<!-- feature:beta begin -->",
    '<div id="beta">B</div>',
    "<!-- feature:beta end -->",
    "<p>after</p>",
  ].join("\n");

  test("a feature that is off loses its regions, the markers and what is between them, in markup and in style", () => {
    const out = applyRegions(page, new Set(["beta"]), NAMES);
    expect(out).not.toContain("alpha");
    expect(out).not.toContain("feature:");
    expect(out).toContain("a { color: red; }");
    expect(out).toContain('<div id="beta">B</div>');
    expect(out).toContain("<p>before</p>");
    expect(out).toContain("<p>after</p>");
  });

  test("a feature that is on keeps what is between its markers and loses only the markers", () => {
    const out = applyRegions(page, new Set(["alpha", "beta"]), NAMES);
    expect(out).not.toContain("feature:");
    expect(out).toContain(".alpha { color: blue; }");
    expect(out).toContain('<div id="alpha">A</div>');
    expect(out).toContain('<div id="beta">B</div>');
  });

  test("with every feature off nothing of any region is left", () => {
    const out = applyRegions(page, new Set(), NAMES);
    expect(out).not.toContain("alpha");
    expect(out).not.toContain("beta");
    expect(out).toContain("<p>before</p>");
  });

  test("a page without a marker is returned as it is", () => {
    expect(applyRegions("<p>x</p>", new Set(), NAMES)).toBe("<p>x</p>");
  });

  test("a region may stand more than once, and each one is handled", () => {
    const twice = `${page}\n<!-- feature:alpha begin -->\n<i>again</i>\n<!-- feature:alpha end -->`;
    expect(applyRegions(twice, new Set(["beta"]), NAMES)).not.toContain("again");
    expect(applyRegions(twice, new Set(["alpha", "beta"]), NAMES)).toContain("again");
  });

  test("a marker that is not paired stops the build, on or off", () => {
    for (const bad of [
      "<!-- feature:alpha begin --><p>x</p>",
      "<p>x</p><!-- feature:alpha end -->",
      "<!-- feature:alpha begin --><!-- feature:alpha begin --><!-- feature:alpha end -->",
      "<!-- feature:alpha end --><!-- feature:alpha begin -->",
    ]) {
      expect(() => applyRegions(bad, new Set(["alpha"]), NAMES)).toThrow(/alpha/);
      expect(() => applyRegions(bad, new Set(), NAMES)).toThrow(/alpha/);
    }
  });

  test("a marker of a feature that is not in the list stops the build", () => {
    expect(() =>
      applyRegions("<!-- feature:gamma begin -->x<!-- feature:gamma end -->", new Set(), NAMES),
    ).toThrow(/gamma/);
  });

  test("a region of one feature may not hold a region of the same feature, and may hold another's", () => {
    const nested = [
      "<!-- feature:alpha begin -->",
      "<!-- feature:beta begin -->",
      "<b>in both</b>",
      "<!-- feature:beta end -->",
      "<!-- feature:alpha end -->",
    ].join("\n");
    expect(applyRegions(nested, new Set(["beta"]), NAMES)).not.toContain("in both");
    expect(applyRegions(nested, new Set(["alpha", "beta"]), NAMES)).toContain("in both");
    expect(applyRegions(nested, new Set(["alpha"]), NAMES)).not.toContain("in both");
    expect(applyRegions(nested, new Set(["alpha"]), NAMES)).not.toContain("feature:");
  });
});
