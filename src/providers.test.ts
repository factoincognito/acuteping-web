import { DATA_POINTS, sourceOf } from "./datapoints";
import { SIGNALK_ID, SIGNALK_PROVIDER } from "./signalk";

// No provider is in a list of `src/datapoints.ts`: the page adds the Signal K provider and the
// replay to the rows of the Source choice only in a build that has the feature (`src/features.cjs`,
// docs/design/live-data-providers.md 8). The page uses the provider module as the row, so what
// the Source choice offers is what the module says.

describe("the Signal K provider as a row of the Source choice", () => {
  test("its id is the saved source, and its label is the one the page shows", () => {
    expect(SIGNALK_PROVIDER.id).toBe(SIGNALK_ID);
    expect(SIGNALK_PROVIDER.label).toBe("Signal K");
  });

  test("it provides only data points the page has, and each once", () => {
    for (const id of SIGNALK_PROVIDER.provides) expect(DATA_POINTS).toContain(id);
    expect(new Set(SIGNALK_PROVIDER.provides).size).toBe(SIGNALK_PROVIDER.provides.length);
  });

  test("it provides the depth and the speed over ground", () => {
    expect([...SIGNALK_PROVIDER.provides]).toEqual(["depth", "sog"]);
  });
});

describe("a saved Signal K source", () => {
  const rows = [SIGNALK_PROVIDER];

  test("is kept for depth and for speed in a build that has the provider, and any other saved text reads as settings", () => {
    expect(sourceOf("signalk", "depth", rows)).toBe("signalk");
    expect(sourceOf("signalk", "sog", rows)).toBe("signalk");
    expect(sourceOf("replay", "depth", rows)).toBe("settings");
    expect(sourceOf("Signalk", "depth", rows)).toBe("settings");
    expect(sourceOf("", "sog", rows)).toBe("settings");
  });

  test("reads as settings in a build that has no provider, so a page saved by the preview build opens typed in the released one", () => {
    expect(sourceOf("signalk", "depth", [])).toBe("settings");
    expect(sourceOf("signalk", "sog", [])).toBe("settings");
  });
});
