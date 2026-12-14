/**
 * The list of figures and the dispute dialog for a preset whose depths and ranges have no
 * confidence level (`rc`). No preset of the page is without one, so the registry is replaced here
 * by the real one with every `rc` and `rs` taken off: the page must write a dash for the level
 * and the word undefined nowhere.
 */
import { dataRows, dataView, disputeView } from "./datacards";
import { createFormatter } from "./format";
import type { Cone } from "./types";

jest.mock("./sources", () => {
  const real = jest.requireActual<typeof import("./sources")>("./sources");
  const bare = (c: Cone): Cone => {
    const { rc: _rc, rs: _rs, ...rest } = c;
    return rest;
  };
  return {
    ...real,
    IMG_RATED: Object.fromEntries(
      Object.entries(real.IMG_RATED).map(([key, p]) => [
        key,
        { ...p, cone: p.cone.map(bare), down: p.down.map(bare), side: p.side.map(bare) },
      ]),
    ),
  };
});

const fmt = createFormatter("en-US");
const rows = dataRows({ local: {}, fmt });

describe("a depth or range of a preset that has no level", () => {
  const depthRows = rows.filter((r) => /max depth|max range/.test(r.name));

  it("has such figures in the list, with no level", () => {
    expect(depthRows.length).toBeGreaterThan(30);
    for (const r of depthRows) expect(r.c).toBeUndefined();
  });

  it("writes the list of cards with a dash for the level of each and no undefined anywhere", () => {
    const html = dataView({ local: {}, fmt })["data-list"]?.html ?? "";
    expect(html).not.toContain("undefined");
    expect(html).toContain('title="No confidence level"');
    expect(html).toContain("<b>—</b>");
  });

  it("writes the dialog and its mail of each such figure with no level and no undefined", () => {
    for (const r of depthRows.filter((x) => !x.noDispute)) {
      const view = disputeView(r);
      const text = JSON.stringify(view);
      expect(text).not.toContain("undefined");
      expect(view["dsp-conf"]?.html).toContain('title="No confidence level"');
      expect(view["dsp-copy"]?.attrs?.["data-copy"]).toContain("(no confidence level)");
      expect(decodeURIComponent(view["dsp-mail"]?.attrs?.href ?? "")).toContain(
        "(no confidence level)",
      );
    }
  });

  it("keeps the level of the figures that have one: the widths and angles", () => {
    const angles = rows.filter((r) => /cone width|fan width/.test(r.name) && r.helpKey);
    expect(angles.length).toBeGreaterThan(30);
    for (const r of angles) expect([1, 2, 3, 4, 5]).toContain(r.c);
  });
});
