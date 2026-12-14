/**
 * The Accuphy PingLive and PingLive Mini presets that the decision of
 * 2026-12-02 added, against the real registry (`datacards.test.ts` and
 * `help.test.ts` hold the earlier page's data, which has neither).
 */
import { dataRows, dataView } from "./datacards";
import { createFormatter } from "./format";
import { liveAnglesView, livePreset, liveView, namesOf } from "./transducers";
import type { DataRow } from "./types";

const fmt = createFormatter("en-US");
const rows = (): DataRow[] => dataRows({ local: {}, fmt });
const rowsOf = (who: string): DataRow[] => rows().filter((r) => r.who === who);

const PINGLIVE = "Accuphy support, email, October 2026";
const MINI = "Accuphy support, email 2026-10-27, citing its product specifications";

describe("the cards of the Accuphy presets", () => {
  it.each([
    ["Accuphy PingLive", 135, PINGLIVE],
    ["Accuphy PingLive Mini", 39, MINI],
  ])(
    "%s: a fan %d° wide and a slice 20° thick, both at 4/5, from the support mail and with no link",
    (who, w, text) => {
      expect(rowsOf(who)).toEqual([
        {
          who,
          name: "Fan width",
          val: `${w}°`,
          c: 4,
          text,
          source: undefined,
          noDispute: false,
          helpKey: "atw",
          helpValue: w,
        },
        {
          who,
          name: "Slice thickness",
          val: "20°",
          c: 4,
          text,
          source: undefined,
          noDispute: false,
          helpKey: "att",
          helpValue: 20,
        },
      ]);
    },
  );

  it("lists the two cards after the Humminbird one and before Other, and 130 figures in all", () => {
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

  it("writes a figure of the Mini without a link in the dispute text and marks the chosen card in use", () => {
    const html = dataView({ local: { "live-p": "pinglive_mini" }, fmt })["data-list"]?.html ?? "";
    expect(html).toContain(
      'data-sub="dt-pinglive_mini-l"><summary><span class="eyebrow">Accuphy PingLive Mini<span class="inuse">in use</span>',
    );
    expect(html).toContain(`<span class="ds">${MINI}</span>`);
  });
});

describe("the Accuphy presets in the choice of transducers", () => {
  const keys = ["pinglive", "pinglive_mini"];

  it("offers them with the Other imaging transducer only, before Other", () => {
    const offered = (first: string): string[] =>
      [...(liveView(first, "")["live-p"]?.html ?? "").matchAll(/value="([^"]+)"/g)].map(
        (m) => m[1] as string,
      );
    expect(offered("other")).toEqual([
      "at2",
      "at2xl",
      "lvs34",
      "lvs2_forward",
      "lvs2_down",
      "lvs2_perspective",
      "ml2",
      ...keys,
      "other",
    ]);
    expect(offered("lowrance")).toEqual(["at2", "at2xl", "other"]);
    expect(offered("hb_xm9hw")).toEqual(["ml2", "other"]);
  });

  it("calculates with 135° by 20° for the PingLive and 39° by 20° for the Mini, at confidence 4", () => {
    expect(
      keys.map((k) => [livePreset(k).w, livePreset(k).t, livePreset(k).cw, livePreset(k).ct]),
    ).toEqual([
      [135, 20, 4, 4],
      [39, 20, 4, 4],
    ]);
    expect(keys.map((k) => [livePreset(k).sw, livePreset(k).st])).toEqual([
      ["", ""],
      ["", ""],
    ]);
  });

  it("names the sonar and uses the generic flat mode name, with no wide mode", () => {
    expect(namesOf("other", "pinglive")).toEqual({
      side: "Side imaging",
      down: "Down imaging",
      live: "PingLive",
      flat: "Flat mode",
      wide: "Flat mode Wide",
    });
    expect(namesOf("other", "pinglive_mini").live).toBe("PingLive Mini");
  });

  it("writes the angles of the live sonar with the width, the thickness, the source text and the level", () => {
    const html = liveAnglesView(livePreset("pinglive_mini"))["ang-live"]?.html ?? "";
    expect(html).toContain("<h3>PingLive Mini</h3>");
    expect(html).toContain(
      'id="atw" type="text" inputmode="decimal" autocomplete="off" value="39"',
    );
    expect(html).toContain(
      'id="att" type="text" inputmode="decimal" autocomplete="off" value="20"',
    );
    expect(html).toContain(`${MINI} · confidence 4/5`);
  });
});
