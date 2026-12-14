import { activeTargetView } from "./activetarget";
import { compareView } from "./beams";
import { behindView } from "./behind";
import { contextView } from "./context";
import { coverageView } from "./coverage";
import { createFormatter } from "./format";
import { lightShadowView } from "./lightshadow";
import {
  equipment,
  NO_DATA,
  parseSettings,
  providerFault,
  type SourceStates,
  SPEED_IS_ZERO,
} from "./settings";
import { sideScanView } from "./sidescan";
import { combined, livePreset, namesOf } from "./transducers";
import type { RawFields, SavedValue, SectionView, UiState } from "./types";

// The messages of a section for a depth or a speed that comes from a provider
// (docs/design/live-data-providers.md 1 item 7, 2): "No data", or "Speed is 0.", where a typed
// field says "Fix the depth in Settings." or "Enter a speed in Settings.", and a typed field
// keeps today's text.

const TYPED: SourceStates = { depth: "settings", sog: "settings" };
const f = createFormatter("en", "metric");
const FIRST = "lowrance";

/** The fields of the page as it starts, with some changed (the numbers the six sections read). */
function fieldsOf(over: RawFields = {}): RawFields {
  const p = combined(FIRST, "");
  const l = livePreset("at2");
  const fields: Record<string, SavedValue> = {
    "img-p": FIRST,
    "img-s": "",
    "live-p": "at2",
    "eq-ss": true,
    "eq-ds": true,
    "eq-2d": true,
    "eq-at": true,
    "at-n": "2",
    atsb: "20",
    atfa: "45",
    dep: "10",
    sog: "2",
    sogu: "kn",
    ssr: "40",
    atr: "30",
    zt: "0.5",
    dst: "3",
    sso: String(p.edge),
    sst: "2",
    ssalign: "inner",
    atw: String(l.w),
    att: String(l.t),
  };
  for (const [i, c] of p.cone.entries()) fields[`cone${i}`] = String(c.a);
  for (const [i, c] of p.down.entries()) fields[`down${i}`] = String(c.a);
  for (const [i, c] of p.side.entries()) fields[`side${i}`] = String(c.a);
  return { ...fields, ...over };
}

/** What every view reads, for the fields and the state of the two sources. */
function inputOf(fields: RawFields, sources: SourceStates) {
  return {
    settings: parseSettings(fields, combined(FIRST, "")),
    eq: equipment(fields, livePreset("at2")),
    names: namesOf(FIRST, "at2"),
    ui: {
      f2d: "0",
      fds: "0",
      db: "ss",
      ssMode: "bottom",
      relDepth: 10,
      errOn: {},
      behind: {},
    } as unknown as UiState,
    local: { zf: 3, y: 1, tscr: 20, frac: 50, ssR: 20, s1: 5, s2: 5, ro: 1, rs: 1 },
    theme: { colours: {} },
    fmt: f,
    sources,
  };
}

const text = (view: SectionView, id: string): string => view[id]?.text ?? "(not written)";

/** The depth fails in the page's field (the copy of a No-data field is empty), the speed passes. */
const NODATA_DEPTH = fieldsOf({ dep: "" });
const NODATA_SPEED = fieldsOf({ sog: "" });
const ZERO_SPEED = fieldsOf({ sog: "0" });

describe("providerFault", () => {
  test("No data for a provider-sourced field without a live value, either data point", () => {
    expect(providerFault({ depth: "nodata", sog: "settings" }, "depth", 2)).toBe(NO_DATA);
    expect(providerFault({ depth: "settings", sog: "nodata" }, "sog", 2)).toBe(NO_DATA);
  });

  test("Speed is 0. for a live speed of exactly 0, and nothing for a live depth or another speed", () => {
    expect(providerFault({ depth: "settings", sog: "live" }, "sog", 0)).toBe(SPEED_IS_ZERO);
    expect(providerFault({ depth: "settings", sog: "live" }, "sog", 2)).toBeUndefined();
    expect(providerFault({ depth: "live", sog: "settings" }, "depth", 0)).toBeUndefined();
  });

  test("a typed field, and a call without sources, give nothing: today's text stays", () => {
    expect(providerFault(TYPED, "depth", 0)).toBeUndefined();
    expect(providerFault(TYPED, "sog", 0)).toBeUndefined();
    expect(providerFault(undefined, "sog", 0)).toBeUndefined();
  });
});

describe("Distance behind the boat", () => {
  const view = (fields: RawFields, sources: SourceStates) =>
    behindView({
      ...inputOf(fields, sources),
      ui: { db: "ss" },
      names: { side: "SideScan", down: "DownScan" },
    });

  test("a speed with no data says No data; a live speed of 0 says Speed is 0.; a typed one keeps its text", () => {
    expect(text(view(NODATA_SPEED, { depth: "settings", sog: "nodata" }), "db-err")).toBe(NO_DATA);
    expect(text(view(ZERO_SPEED, { depth: "settings", sog: "live" }), "db-err")).toBe(
      SPEED_IS_ZERO,
    );
    expect(text(view(ZERO_SPEED, TYPED), "db-err")).toBe("Enter a speed in Settings.");
  });

  test("a live speed above 0 gives no message", () => {
    expect(text(view(fieldsOf(), { depth: "settings", sog: "live" }), "db-err")).toBe("");
  });
});

describe("SideScan", () => {
  const view = (fields: RawFields, sources: SourceStates) => sideScanView(inputOf(fields, sources));

  test("a depth with no data says No data; a typed one keeps its text", () => {
    expect(text(view(NODATA_DEPTH, { depth: "nodata", sog: "settings" }), "ss-serr")).toBe(NO_DATA);
    expect(text(view(NODATA_DEPTH, TYPED), "ss-serr")).toBe("Fix the depth in Settings.");
  });

  test("another fault keeps its text whatever the source", () => {
    const fields = fieldsOf({ ssr: "" });
    expect(text(view(fields, { depth: "live", sog: "live" }), "ss-serr")).toBe(
      "Fix the SideScan range in Settings.",
    );
  });
});

describe("2D and DownScan coverage", () => {
  const view = (fields: RawFields, sources: SourceStates) => coverageView(inputOf(fields, sources));

  test("a depth with no data says No data; a typed one keeps its text", () => {
    expect(text(view(NODATA_DEPTH, { depth: "nodata", sog: "settings" }), "vs-serr")).toBe(NO_DATA);
    expect(text(view(NODATA_DEPTH, TYPED), "vs-serr")).toBe("Fix the depth in Settings.");
  });

  test("the fish passing under the boat: a speed with no data says No data, a live 0 says Speed is 0.", () => {
    expect(text(view(NODATA_SPEED, { depth: "settings", sog: "nodata" }), "arch-err")).toBe(
      NO_DATA,
    );
    expect(text(view(ZERO_SPEED, { depth: "settings", sog: "live" }), "arch-err")).toBe(
      SPEED_IS_ZERO,
    );
    expect(text(view(ZERO_SPEED, TYPED), "arch-err")).toBe("Enter a speed in Settings.");
  });

  test("another fish fault keeps its text whatever the source", () => {
    const input = inputOf(fieldsOf(), { depth: "live", sog: "live" });
    const bottom = coverageView({ ...input, local: { ...input.local, zf: 30 } });
    expect(text(bottom, "arch-err")).toBe("The fish has to be above the bottom (10.0 m).");
  });
});

describe("Active target", () => {
  const view = (fields: RawFields, sources: SourceStates) =>
    activeTargetView(inputOf(fields, sources));

  test("a depth with no data says No data; a typed one keeps its text", () => {
    expect(text(view(NODATA_DEPTH, { depth: "nodata", sog: "settings" }), "at-serr")).toBe(NO_DATA);
    expect(text(view(NODATA_DEPTH, TYPED), "at-serr")).toBe("Fix the depth in Settings.");
  });

  test("another fault keeps its text whatever the source", () => {
    expect(text(view(fieldsOf({ atr: "" }), { depth: "live", sog: "live" }), "at-serr")).toBe(
      "Fix the live sonar range in Settings.",
    );
  });
});

describe("All beams compared", () => {
  const view = (fields: RawFields, sources: SourceStates) =>
    compareView({ ...inputOf(fields, sources), ui: { behind: {} } });

  test("a depth with no data says No data; a typed one keeps its text", () => {
    expect(text(view(NODATA_DEPTH, { depth: "nodata", sog: "settings" }), "cmp-serr")).toBe(
      NO_DATA,
    );
    expect(text(view(NODATA_DEPTH, TYPED), "cmp-serr")).toBe("Fix the depth in Settings.");
  });

  test("a speed with no data, or a live 0, is no reason to stop the section: it says nothing", () => {
    expect(text(view(NODATA_SPEED, { depth: "settings", sog: "nodata" }), "cmp-serr")).toBe("");
    expect(text(view(ZERO_SPEED, { depth: "settings", sog: "live" }), "cmp-serr")).toBe("");
  });

  test("a fault of a sonar keeps its text whatever the source", () => {
    expect(text(view(fieldsOf({ ssr: "" }), { depth: "live", sog: "live" }), "cmp-serr")).toBe(
      "Fix the SideScan settings in Settings.",
    );
  });
});

describe("Light and shadow", () => {
  const view = (fields: RawFields, sources: SourceStates) =>
    lightShadowView({ ...inputOf(fields, sources), ui: { lsB: "rock", lsA: "low" } });

  test("a depth with no data says No data; a typed one keeps its text", () => {
    expect(text(view(NODATA_DEPTH, { depth: "nodata", sog: "settings" }), "ls-err")).toBe(NO_DATA);
    expect(text(view(NODATA_DEPTH, TYPED), "ls-err")).toBe("Fix the depth in Settings.");
  });
});

describe("the context lines", () => {
  const lines = (fields: RawFields, sources: SourceStates) =>
    contextView({ ...inputOf(fields, sources) });
  const html = (view: SectionView, id: string): string => view[id]?.html ?? "";

  test("a depth with no data reads No data on every line that shows it, never a dash or the old value", () => {
    const view = lines(NODATA_DEPTH, { depth: "nodata", sog: "settings" });
    for (const id of ["ctx-ss", "ctx-vs", "ctx-at", "ctx-cmp", "ctx-ls"]) {
      expect(html(view, id)).toContain(`Depth <b>${NO_DATA}</b>`);
    }
    expect(html(view, "ctx-db")).not.toContain("Depth");
  });

  test("a speed with no data reads No data where the lines show it", () => {
    const view = lines(NODATA_SPEED, { depth: "settings", sog: "nodata" });
    expect(html(view, "ctx-vs")).toContain(`SOG <b>${NO_DATA}</b>`);
    expect(html(view, "ctx-db")).toContain(`SOG <b>${NO_DATA}</b>`);
  });

  test("a typed field, and a live one, show the number", () => {
    const typed = lines(fieldsOf(), TYPED);
    expect(html(typed, "ctx-ls")).toContain("Depth <b>10.0 m</b>");
    const live = lines(fieldsOf({ dep: "4.2", sog: "3.6" }), { depth: "live", sog: "live" });
    expect(html(live, "ctx-ls")).toContain("Depth <b>4.2 m</b>");
    expect(html(live, "ctx-db")).toContain("SOG <b>3.6 kn</b>");
  });

  test("a call without sources is a typed page", () => {
    const { sources: _omitted, ...rest } = inputOf(fieldsOf(), TYPED);
    expect(html(contextView(rest), "ctx-ls")).toContain("Depth <b>10.0 m</b>");
  });
});
