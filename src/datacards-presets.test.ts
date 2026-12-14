/**
 * The presets and ratings that the decision of 2026-12-02 changed, against the
 * real registry (`datacards.test.ts` and `help.test.ts` hold the earlier
 * page's data, which has neither): the Garmin LiveScope 2 presets, one for each
 * mode, and the Blue Bottle figures of the Lowrance nosecone at confidence 2.
 */
import { dataRows, dataView } from "./datacards";
import { createFormatter } from "./format";
import { SRC } from "./sources";
import { liveAnglesView, livePreset, liveView, namesOf } from "./transducers";
import type { DataRow } from "./types";

const fmt = createFormatter("en-US");
const rows = (): DataRow[] => dataRows({ local: {}, fmt });
const rowsOf = (who: string): DataRow[] => rows().filter((r) => r.who === who);

const MANUAL = "Garmin LiveScope 2 installation instructions (LVS42, LVS44)";
const NOT_SAID =
  "the manual does not say which number is the thickness, so the 20° is taken as it, as for the LVS34";

describe("the cards of Garmin LiveScope 2, one for each mode", () => {
  it.each([
    ["Garmin LiveScope 2 (LVS42, LVS44), Forward mode", 165, "20 x 165 degrees in Forward mode"],
    [
      "Garmin LiveScope 2 (LVS42, LVS44), Down mode",
      180,
      "20 x 180 degrees in Down and Perspective mode",
    ],
    [
      "Garmin LiveScope 2 (LVS42, LVS44), Perspective mode",
      180,
      "20 x 180 degrees in Down and Perspective mode",
    ],
  ])(
    "%s: a fan %d° wide at 5/5 and a slice 20° thick at 4/5, both from the manual",
    (who, w, text) => {
      const card = rowsOf(who);
      expect(card).toHaveLength(2);
      expect(card[0]).toEqual({
        who,
        name: "Fan width",
        val: `${w}°`,
        c: 5,
        text: `${MANUAL}: ${text}`,
        source: SRC.garmin2,
        noDispute: false,
        helpKey: "atw",
        helpValue: w,
      });
      expect(card[1]).toEqual({
        who,
        name: "Slice thickness",
        val: "20°",
        c: 4,
        text: `${MANUAL}: ${text}; ${NOT_SAID}`,
        source: SRC.garmin2,
        noDispute: false,
        helpKey: "att",
        helpValue: 20,
      });
    },
  );

  it("links the source to Garmin's manual", () => {
    expect(SRC.garmin2.u).toBe(
      "https://www8.garmin.com/manuals/webhelp/GUID-9C83E43A-D15D-4D48-9AF6-AF0CBFA49D98/EN-US/GUID-1BE78674-AC8C-4306-9602-29041A1F82C4.html",
    );
  });

  it("lists the three cards after the LiveScope Plus and before the Humminbird one, and 130 figures in all", () => {
    const html = dataView({ local: {}, fmt })["data-list"]?.html ?? "";
    const ids = [...html.matchAll(/data-sub="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toEqual([
      "dt-lowrance",
      "dt-lowrance_nose",
      "dt-hb_xm9hw",
      "dt-hb_xm14hw",
      "dt-hb_xm14cmsi",
      "dt-hb_xnt9hw150",
      "dt-hb_xm920",
      "dt-other",
      "dt-at2-l",
      "dt-at2xl-l",
      "dt-lvs34-l",
      "dt-lvs2_forward-l",
      "dt-lvs2_down-l",
      "dt-lvs2_perspective-l",
      "dt-ml2-l",
      "dt-pinglive-l",
      "dt-pinglive_mini-l",
      "dt-other-l",
      "dt-gen",
    ]);
    expect(rows()).toHaveLength(130);
  });

  it("marks the card of the chosen mode in use", () => {
    const html = dataView({ local: { "live-p": "lvs2_down" }, fmt })["data-list"]?.html ?? "";
    expect(html).toContain(
      'data-sub="dt-lvs2_down-l"><summary><span class="eyebrow">Garmin LiveScope 2 (LVS42, LVS44), Down mode<span class="inuse">in use</span>',
    );
    expect(html).not.toContain(
      'Garmin LiveScope 2 (LVS42, LVS44), Forward mode<span class="inuse">',
    );
  });
});

describe("the Blue Bottle figures: confidence 2", () => {
  it("rates the nosecone's two DownScan angles 2, which the dealer guide gives, and leaves the HD transducer's estimates at 2", () => {
    const nose = rowsOf("Lowrance Active Imaging 3-in-1 (Recon nosecone)").filter((r) =>
      r.name.startsWith("DownScan"),
    );
    expect(nose.map((r) => [r.name, r.val, r.c, r.source?.t])).toEqual([
      ["DownScan 455 kHz, fan width", "75°", 2, SRC.bbm.t],
      ["DownScan 455 kHz, max depth", "91 m", 5, SRC.nose.t],
      ["DownScan 800 kHz, fan width", "45°", 2, SRC.bbm.t],
      ["DownScan 800 kHz, max depth", "91 m", 5, SRC.nose.t],
    ]);
    const hd = rowsOf("Lowrance Active Imaging HD 3-in-1 (Medium/High)").filter((r) =>
      r.name.startsWith("DownScan"),
    );
    expect(hd.filter((r) => r.name.endsWith("fan width")).map((r) => r.c)).toEqual([2, 2]);
  });

  it("leaves no figure of the nosecone at 3", () => {
    const all = rowsOf("Lowrance Active Imaging 3-in-1 (Recon nosecone)").map((r) => r.c);
    expect(all).not.toContain(3);
  });
});

describe("the LiveScope 2 presets in the choice of transducers", () => {
  const keys = ["lvs2_forward", "lvs2_down", "lvs2_perspective"];

  it("offers them with a Garmin or an Other imaging transducer, after the LiveScope Plus", () => {
    const offered = (first: string): string[] =>
      [...(liveView(first, "")["live-p"]?.html ?? "").matchAll(/value="([^"]+)"/g)].map(
        (m) => m[1] as string,
      );
    expect(offered("other")).toEqual([
      "at2",
      "at2xl",
      "lvs34",
      ...keys,
      "ml2",
      "pinglive",
      "pinglive_mini",
      "other",
    ]);
    expect(offered("lowrance")).toEqual(["at2", "at2xl", "other"]);
    expect(offered("hb_xm9hw")).toEqual(["ml2", "other"]);
  });

  it("keeps a chosen mode while it is offered", () => {
    expect(liveView("other", "lvs2_perspective")["live-p"]?.value).toBe("lvs2_perspective");
  });

  it("calculates with the width of the mode: 165° Forward, 180° Down and Perspective, 20° thick", () => {
    expect(keys.map((k) => [livePreset(k).w, livePreset(k).t])).toEqual([
      [165, 20],
      [180, 20],
      [180, 20],
    ]);
    expect(keys.map((k) => [livePreset(k).cw, livePreset(k).ct])).toEqual([
      [5, 4],
      [5, 4],
      [5, 4],
    ]);
  });

  it("names the modes like the LiveScope Plus does, with Perspective Wide for the unused wide mode", () => {
    for (const k of keys) {
      expect(namesOf("other", k)).toEqual({
        side: "Side imaging",
        down: "Down imaging",
        live: "LiveScope 2",
        flat: "Perspective",
        wide: "Perspective Wide",
      });
    }
  });

  it("writes the angles of the live sonar with the width, the thickness and their levels", () => {
    const html = liveAnglesView(livePreset("lvs2_forward"))["ang-live"]?.html ?? "";
    expect(html).toContain("<h3>LiveScope 2</h3>");
    expect(html).toContain(
      'id="atw" type="text" inputmode="decimal" autocomplete="off" value="165"',
    );
    expect(html).toContain(`${MANUAL}: 20 x 165 degrees in Forward mode · confidence 5/5`);
    expect(html).toContain(
      'id="att" type="text" inputmode="decimal" autocomplete="off" value="20"',
    );
    expect(html).toContain(`${NOT_SAID} · confidence 4/5`);
  });
});
