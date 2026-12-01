/**
 * The myth-busting figures of the SideScan section (roadmap section 2): the
 * paper-fold path drawn over the sketch of a reading, the reach of the angler's
 * rod tip against Zone 1, and the figures of the dock test.
 */
import { createFormatter } from "./format";
import {
  dockRows,
  FOLD_TITLE,
  fold,
  foldLabel,
  foldPath,
  LABEL_CHAR_PX,
  MYTH_KEYS,
  mythView,
  reach,
  reachError,
  reachSvg,
  ZONE1_REACH,
  ZONE1_SCREEN,
} from "./myth";
import { sketchFrame } from "./sidescan";
import type { SectionLocal } from "./types";

const metric = createFormatter(undefined, "metric");
const imperial = createFormatter(undefined, "imperial");

/** 9 ft in metres, as the rod field holds it. */
const NINE_FEET = 9 * 0.3048;

/** The fields of the reach panel, in metres, with the defaults of the page. */
const REACH_FIELDS = { rbw: 3, rof: 1, rrod: NINE_FEET };

function localOf(extra: Record<string, number | string> = {}): SectionLocal {
  return { ssR: 20, ...REACH_FIELDS, ...extra };
}

/** Where each text of an SVG starts and ends, by its x, its anchor and the length of its text. */
function textSpans(svg: string): { text: string; start: number; end: number }[] {
  return [...svg.matchAll(/<text ([^>]*)>([^<]*)<\/text>/g)].map((m) => {
    const attrs = m[1] ?? "";
    const text = m[2] ?? "";
    const width = text.length * LABEL_CHAR_PX;
    const x = Number(/ ?x="([\d.]+)"/.exec(attrs)?.[1]);
    const end = attrs.includes('text-anchor="end"');
    return { text, start: end ? x - width : x, end: end ? x : x + width };
  });
}

describe("the paper-fold path", () => {
  it("lands the false path at screen distance minus depth, short of the true horizontal distance", () => {
    const g = fold(10, 20);
    expect(g).not.toBeNull();
    expect(g?.x).toBeCloseTo(Math.sqrt(300), 10);
    expect(g?.landing).toBe(10);
    expect(g?.short).toBeCloseTo(Math.sqrt(300) - 10, 10);
  });

  it("lands on the transducer's own spot when the screen distance is the depth", () => {
    expect(fold(10, 10)).toEqual({ x: 0, landing: 0, short: 0 });
  });

  it("has no path for a target in the water column or for a reading that is no number", () => {
    expect(fold(10, 9.99)).toBeNull();
    expect(fold(0, 5)).toBeNull();
    expect(fold(-1, 5)).toBeNull();
    expect(fold(Number.NaN, 5)).toBeNull();
    expect(fold(10, Number.NaN)).toBeNull();
    expect(fold(10, -1)).toBeNull();
    expect(fold(10, Number.POSITIVE_INFINITY)).toBeNull();
  });

  it("says in the words of the roadmap how far short it lands, in the unit of the page", () => {
    expect(FOLD_TITLE).toBe("Paper-fold myth: Screen − Depth");
    expect(foldLabel(metric, 10, 20)).toBe("Paper-fold myth: Screen − Depth (lands 7.3 m short)");
    expect(foldLabel(imperial, 10, 20)).toBe(
      "Paper-fold myth: Screen − Depth (lands 24.0 ft short)",
    );
    expect(foldLabel(metric, 10, 5)).toBe("");
  });

  it("draws a dashed L down the depth line and along the bottom, on the frame of the sketch", () => {
    const { tx, ty, s, yb } = sketchFrame(10, 20);
    // The frame of the sketch of the reading, worked out by hand.
    expect(ty).toBe(22);
    expect(tx).toBe(24);
    expect(s).toBeCloseTo(12.4, 10);
    expect(yb).toBeCloseTo(146, 10);
    const html = foldPath(10, 20);
    expect(html).toContain(`d="M ${tx} ${ty} L ${tx} ${yb} L ${tx + 10 * s} ${yb}"`);
    expect(html).toContain('fill="none"');
    expect(html).toContain("stroke-dasharray");
    expect(html).toContain('stroke="var(--bad)"');
    // The mark sits where the false path ends.
    expect(html).toContain(`cx="${tx + 10 * s}" cy="${yb}"`);
  });

  it("follows the scale of the sketch when the width, not the depth, sets it", () => {
    const { tx, s, yb } = sketchFrame(2, 40);
    expect(s).toBeCloseTo(276 / 40, 10);
    expect(foldPath(2, 40)).toContain(`L ${tx + 38 * s} ${yb}"`);
  });

  it("draws nothing without a path", () => {
    expect(foldPath(10, 5)).toBe("");
    expect(foldPath(Number.NaN, 5)).toBe("");
  });
});

describe("Zone 1", () => {
  it("is the screen distances up to 1.25 times the depth, which is 0.75 times the depth across", () => {
    expect(ZONE1_SCREEN).toBe(1.25);
    expect(ZONE1_REACH).toBeCloseTo(0.75, 12);
  });
});

describe("the reach of the rod tip", () => {
  it("measures the rod tip from the centreline: the standing offset plus the rod held level", () => {
    const r = reach(10, 3, 1, NINE_FEET);
    expect(r?.tip).toBeCloseTo(1 + NINE_FEET, 12);
    expect(r?.zone1).toBeCloseTo(7.5, 12);
    expect(r?.beyond).toBeCloseTo(7.5 - (1 + NINE_FEET), 12);
    expect(r?.under).toBe(false);
    expect(r?.until).toBeCloseTo((1 + NINE_FEET) / 0.75, 10);
  });

  it("keeps all of Zone 1 under the rod tip in water shallower than the tip over 0.75", () => {
    const r = reach(4, 3, 1, NINE_FEET);
    expect(r?.under).toBe(true);
    expect(r?.beyond).toBe(0);
    const edge = reach((1 + NINE_FEET) / 0.75, 3, 1, NINE_FEET);
    expect(edge?.under).toBe(true);
  });

  it("is checked: a width above 0, an offset from 0 to half the width, a rod above 0", () => {
    expect(reachError(3, 1, NINE_FEET)).toBe("");
    expect(reachError(3, 0, NINE_FEET)).toBe("");
    expect(reachError(3, 1.5, NINE_FEET)).toBe("");
    expect(reachError(0, 0, 2)).toBe("The boat width must be a number above 0.");
    expect(reachError(Number.NaN, 1, 2)).toBe("The boat width must be a number above 0.");
    expect(reachError(3, -0.1, 2)).toBe("The standing offset must be 0 or more.");
    expect(reachError(3, Number.NaN, 2)).toBe("The standing offset must be 0 or more.");
    expect(reachError(3, 1.6, 2)).toBe(
      "The standing offset cannot be more than half the boat width.",
    );
    expect(reachError(3, 1, 0)).toBe("The rod length must be a number above 0.");
    expect(reachError(3, 1, Number.NaN)).toBe("The rod length must be a number above 0.");
  });

  it("has no reach for an unchecked field or a depth that is no number above 0", () => {
    expect(reach(10, 0, 1, 2)).toBeNull();
    expect(reach(10, 3, 2, 2)).toBeNull();
    expect(reach(10, 3, 1, 0)).toBeNull();
    expect(reach(0, 3, 1, 2)).toBeNull();
    expect(reach(Number.NaN, 3, 1, 2)).toBeNull();
  });

  it("shades the band under the rod tip and Zone 1 to the same scale", () => {
    const r = reach(10, 3, 1, NINE_FEET);
    if (!r) throw new Error("no reach");
    const html = reachSvg(metric, 3, 1, r);
    const tip = /data-zone="tip"[^>]*?width="([\d.]+)"/.exec(html);
    const zone = /data-zone="zone1"[^>]*?width="([\d.]+)"/.exec(html);
    expect(tip).not.toBeNull();
    expect(zone).not.toBeNull();
    expect(Number(tip?.[1]) / Number(zone?.[1])).toBeCloseTo(r.tip / r.zone1, 3);
    expect(html).toContain("Vertical jigging / rod tip reach");
    expect(html).toContain("Zone 1");
    expect(html).toContain('data-part="boat"');
    expect(html).toContain('data-part="angler"');
  });

  it("keeps the picture inside its frame for a deep Zone 1 and for a long rod", () => {
    for (const [H, w, o, rod] of [
      [40, 3, 1, 2.7],
      [1, 3, 1, 9],
      [10, 8, 4, 3],
    ] as const) {
      const r = reach(H, w, o, rod);
      if (!r) throw new Error("no reach");
      const widths = [
        ...reachSvg(metric, w, o, r).matchAll(/ x="([\d.]+)"[^>]*? width="([\d.]+)"/g),
      ];
      expect(widths.length).toBeGreaterThan(0);
      for (const m of widths) expect(Number(m[1]) + Number(m[2])).toBeLessThanOrEqual(320.001);
    }
  });

  it("keeps every text of the picture inside the 320-wide frame, in metres and in feet", () => {
    const cases: [typeof metric, number, number, number, number][] = [
      // The case of the review: 22.1 ft deep, a 9 ft rod, a standing offset of 1 m.
      [imperial, 22.1 * 0.3048, 3, 1, NINE_FEET],
      [metric, 6.74, 3, 1, NINE_FEET],
    ];
    // A sweep of depths and rods, so that the tip falls on every part of the picture.
    for (const f of [metric, imperial]) {
      for (let H = 1; H <= 60; H += 0.7) {
        for (const rod of [0.5, 1.5, 2.74, 4, 6, 9, 12]) cases.push([f, H, 3, 1, rod]);
      }
    }
    const outside: string[] = [];
    for (const [f, H, w, o, rod] of cases) {
      const r = reach(H, w, o, rod);
      if (!r) throw new Error("no reach");
      const spans = textSpans(reachSvg(f, w, o, r));
      expect(spans.length).toBeGreaterThanOrEqual(4);
      for (const t of spans) {
        if (t.start < 0 || t.end > 320)
          outside.push(`${f.unit} depth ${H} rod ${rod}: "${t.text}" ${t.start} to ${t.end}`);
      }
    }
    expect(outside).toEqual([]);
  });
});

describe("the dock test figures", () => {
  it("says what the cursor distance of the unit should read for the reading", () => {
    const rows = dockRows(metric, 10, 20);
    expect(rows).toContain("17.3 m");
    expect(rows).toContain("20.0 m");
    expect(rows).toContain("10.0 m");
    expect(rows).toContain("7.3 m");
  });

  it("gives no figures for a target in the water column", () => {
    expect(dockRows(metric, 10, 5)).toBe("");
    expect(dockRows(metric, Number.NaN, 20)).toBe("");
  });
});

describe("what the view writes", () => {
  const input = (dep: number, local: SectionLocal, f = metric) => ({
    settings: { dep },
    local,
    fmt: f,
  });

  it("writes every element it names, always", () => {
    for (const view of [
      mythView(input(10, localOf())),
      mythView(input(10, localOf({ ssR: 5 }))),
      mythView(input(10, localOf({ rbw: 0 }))),
      mythView(input(Number.NaN, localOf())),
      mythView(input(10, localOf({ ssR: Number.NaN }))),
    ]) {
      expect(Object.keys(view).sort()).toEqual([...MYTH_KEYS].sort());
    }
  });

  it("draws the path and names it for a target on the bottom", () => {
    const view = mythView(input(10, localOf()));
    expect(view["sketch-myth"]?.html).toBe(foldPath(10, 20));
    expect(view["myth-note"]).toEqual({
      text: "Paper-fold myth: Screen − Depth (lands 7.3 m short)",
      hidden: false,
    });
  });

  it("draws no path for a target in the water column", () => {
    const view = mythView(input(10, localOf({ ssR: 5 })));
    expect(view["sketch-myth"]).toEqual({ html: "" });
    expect(view["myth-note"]).toEqual({ text: "", hidden: true });
    expect(view["dock-res"]).toEqual({ html: "", hidden: true });
  });

  it("writes the reach and its figures", () => {
    const view = mythView(input(10, localOf()));
    expect(view["reach-err"]).toEqual({ text: "", hidden: true });
    expect(view["reach-svg"]?.html).toContain('data-zone="tip"');
    const rows = view["reach-res"]?.html ?? "";
    expect(rows).toContain("3.7 m");
    expect(rows).toContain("7.5 m");
    expect(rows).toContain("5.0 m");
    expect(view["reach-note"]?.text).toContain("beyond your rod tip");
  });

  it("says that Zone 1 is all under the rod tip in shallow water", () => {
    const view = mythView(input(4, localOf({ ssR: 6 })));
    expect(view["reach-note"]?.text).toContain("under your rod tip");
    expect(view["reach-res"]?.html).toContain("none");
  });

  it("decides under and beyond on the figures shown, so that no sentence names 0.0 as a shortfall", () => {
    // Rod tip 3.7432 m, shown 3.7 m; Zone 1 at 5.0 m deep ends at 3.75 m, shown 3.8 m.
    const five = mythView(input(5, localOf({ ssR: 6 })));
    expect(five["reach-note"]?.text).toBe(
      "At 5.0 m deep, Zone 1 covers the bottom out to 3.8 m from the transducer; your rod tip reaches 3.7 m, so the last 0.1 m of it is beyond your rod tip.",
    );
    expect(five["reach-res"]?.html).toContain("<dd>0.1 m</dd>");
    // At 4.995 m Zone 1 ends at 3.746 m, past the tip by 0.003 m, but both are shown as 3.7 m.
    const edge = mythView(input(4.995, localOf({ ssR: 6 })));
    expect(edge["reach-note"]?.text).toContain("all of it is under your rod tip (3.7 m)");
    expect(edge["reach-note"]?.text).toContain("out to 3.7 m");
    expect(edge["reach-res"]?.html).toContain("<dd>none</dd>");
    for (const text of [
      edge["reach-note"]?.text,
      edge["reach-res"]?.html,
      five["reach-note"]?.text,
    ]) {
      expect(text).not.toContain("0.0 m");
    }
  });

  it("decides on the figures shown in feet too", () => {
    // The tip, 3.7432 m, is shown as 12.3 ft; Zone 1 ends at 12.34 ft, which is shown as 12.3 ft.
    const view = mythView(input((12.34 * 0.3048) / 0.75, localOf({ ssR: 20 }), imperial));
    expect(view["reach-note"]?.text).toContain("out to 12.3 ft");
    expect(view["reach-note"]?.text).toContain("all of it is under your rod tip (12.3 ft)");
    expect(view["reach-res"]?.html).toContain("<dd>none</dd>");
  });

  it('writes the depth down to which Zone 1 is all under the tip with "about"', () => {
    const rows = mythView(input(10, localOf()))["reach-res"]?.html ?? "";
    expect(rows).toContain(
      "<dt>All of Zone 1 is under your rod tip down to about</dt><dd>5.0 m</dd>",
    );
  });

  it("says that a reading is under the rod tip when the figures shown are the same", () => {
    // The tip is shown as 3.7 m. A reading 0.004 m past it is shown as 3.7 m, one 0.03 m past as 3.8 m.
    const tip = 1 + NINE_FEET;
    const same = Math.sqrt(100 + (tip + 0.004) ** 2);
    const past = Math.sqrt(100 + (tip + 0.03) ** 2);
    expect(mythView(input(10, localOf({ ssR: same })))["reach-cast"]?.text).toBe(
      "Your reading is 3.7 m from the transducer: it is under your rod tip.",
    );
    expect(mythView(input(10, localOf({ ssR: past })))["reach-cast"]?.text).toBe(
      "Your reading is 3.8 m from the transducer: cast 0.1 m past your rod tip.",
    );
  });

  it("says how far to cast beyond the rod tip for the reading, or that it is under it", () => {
    const far = mythView(input(10, localOf())); // 17.3 m out, tip at 3.7 m
    expect(far["reach-cast"]?.text).toBe(
      "Your reading is 17.3 m from the transducer: cast 13.6 m past your rod tip.",
    );
    const near = mythView(input(10, localOf({ ssR: 10.3 }))); // 2.5 m out
    expect(near["reach-cast"]?.text).toBe(
      "Your reading is 2.5 m from the transducer: it is under your rod tip.",
    );
    const water = mythView(input(10, localOf({ ssR: 5 })));
    expect(water["reach-cast"]).toEqual({ text: "", hidden: true });
  });

  it("shows the message of a field and nothing else of the reach when a field fails", () => {
    const view = mythView(input(10, localOf({ rof: 2 })));
    expect(view["reach-err"]).toEqual({
      text: "The standing offset cannot be more than half the boat width.",
      hidden: false,
    });
    expect(view["reach-svg"]).toEqual({ html: "" });
    expect(view["reach-res"]).toEqual({ html: "" });
    expect(view["reach-note"]).toEqual({ text: "", hidden: true });
    // The path and the dock figures do not depend on the reach.
    expect(view["sketch-myth"]?.html).not.toBe("");
  });

  it("writes nothing but empty elements for a depth that fails", () => {
    const view = mythView(input(Number.NaN, localOf()));
    expect(view["sketch-myth"]).toEqual({ html: "" });
    expect(view["reach-svg"]).toEqual({ html: "" });
    expect(view["reach-err"]).toEqual({ text: "", hidden: true });
  });

  it("counts in feet on an imperial page and reads the fields in metres", () => {
    const view = mythView(input(10, localOf(), imperial));
    expect(view["myth-note"]?.text).toBe("Paper-fold myth: Screen − Depth (lands 24.0 ft short)");
    expect(view["reach-res"]?.html).toContain("12.3 ft"); // 3.74 m
    expect(view["reach-res"]?.html).toContain("24.6 ft"); // 7.5 m
    expect(view["dock-res"]?.html).toContain("56.8 ft"); // 17.3 m
  });
});
