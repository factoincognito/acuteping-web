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
  ZONE1_LABEL,
  ZONE1_REACH,
  ZONE1_SCREEN,
  ZONE2_LABEL,
} from "./myth";
import { num as fieldNumber } from "./settings";
import { sketchFrame } from "./sidescan";
import { restoreField } from "./state";
import type { Formatter, SectionLocal, SectionView } from "./types";

// The project's TypeScript does not load the Node types (tsconfig `types`), so
// what this test needs from Node is described here.
declare const __dirname: string;
interface FileSystem {
  readFileSync(path: string, encoding: "utf8"): string;
}
const { readFileSync } = jest.requireActual<FileSystem>("node:fs");

const MARKUP = readFileSync(`${__dirname}/../index.html`, "utf8");

const metric = createFormatter(undefined, "metric");
const imperial = createFormatter(undefined, "imperial");

/** 9 ft in metres, as the rod field holds it. */
const NINE_FEET = 9 * 0.3048;

/** The fields of the reach panel, in metres, with the defaults of the page: the transducer on the centreline. */
const REACH_FIELDS = { rbw: 3, rtp: 0, rof: 1, rrod: NINE_FEET };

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

/** The element of a picture that carries `data-part` or `data-zone` with this name, as its tag. */
function element(html: string, name: string): string {
  const m = new RegExp(`<[a-z]+ [^>]*data-(?:part|zone)="${name}"[^>]*>`).exec(html);
  if (!m) throw new Error(`no element ${name}`);
  return m[0];
}

/** A number attribute of that element. */
function num(html: string, name: string, attr: string): number {
  const m = new RegExp(`(?:^|\\s)${attr}="(-?[\\d.]+)"`).exec(element(html, name));
  if (!m) throw new Error(`no ${attr} on ${name}`);
  return Number(m[1]);
}

/** The fill attribute of that element. */
function fill(html: string, name: string): string {
  return /\sfill="([^"]*)"/.exec(element(html, name))?.[1] ?? "";
}

/** Every element of a picture that carries `data-part` with this name, as its tag. */
function elements(html: string, name: string): string[] {
  return [...html.matchAll(new RegExp(`<[a-z]+ [^>]*data-part="${name}"[^>]*>`, "g"))].map(
    (m) => m[0],
  );
}

/** A number attribute of a tag. */
function attr(tag: string, name: string): number {
  const m = new RegExp(`(?:^|\\s)${name}="(-?[\\d.]+)"`).exec(tag);
  if (!m) throw new Error(`no ${name} in ${tag}`);
  return Number(m[1]);
}

/** A text attribute of a tag, or an empty text. */
function attrText(tag: string, name: string): string {
  return new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag)?.[1] ?? "";
}

/** Where a drawn part lies across: its leftmost and rightmost x, and half its stroke. */
function across(tag: string): { lo: number; hi: number; half: number } {
  const half = Number(attrText(tag, "stroke-width") || 0) / 2;
  if (tag.startsWith("<circle")) {
    return { lo: attr(tag, "cx") - attr(tag, "r"), hi: attr(tag, "cx") + attr(tag, "r"), half };
  }
  if (tag.startsWith("<line")) {
    const xs = [attr(tag, "x1"), attr(tag, "x2")];
    return { lo: Math.min(...xs), hi: Math.max(...xs), half };
  }
  if (tag.startsWith("<path")) {
    const nums = (attrText(tag, "d").match(/-?[\d.]+/g) ?? []).map(Number);
    const xs = nums.filter((_, i) => i % 2 === 0);
    return { lo: Math.min(...xs), hi: Math.max(...xs), half };
  }
  throw new Error(`not a part of the figure: ${tag}`);
}

/** The points of a polygon, as pairs. */
function points(html: string, name: string): number[][] {
  const text = /points="([^"]*)"/.exec(element(html, name))?.[1] ?? "";
  return text.split(" ").map((p) => p.split(",").map(Number));
}

/**
 * Where the picture puts a length of metres from the centreline (SPEC 5.3.2): its left end is the centreline, or
 * the far edge of the boat (minus half its width) when the transducer or the angler is on the far side of the
 * centreline; its right end is the least that holds the boat's edge, the rod tip and Zone 2's stretch (the
 * transducer's place plus the depth, or 0.5 m if that is more); the frame is 24 px in from each side of 320.
 */
function layout(H: number, w: number, o: number, rod: number, p: number) {
  const left = Math.min(p, o) < 0 ? -w / 2 : 0;
  const right = Math.max(p + Math.max(H, 0.5), o + rod, w / 2);
  const s = 272 / (right - left);
  return { left, right, s, at: (metres: number): number => 24 + (metres - left) * s };
}

/** The picture for a depth with the defaults of the page, and the scale it is drawn to. */
function rig(H: number, f: Formatter = metric, w = 3, o = 1, rod = NINE_FEET, p = 0) {
  const r = reach(H, w, o, rod, p);
  if (!r) throw new Error("no reach");
  const { s, at } = layout(H, w, o, rod, p);
  return { html: reachSvg(f, w, o, r), s, at };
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

  it("is checked: a width above 0, an offset and a transducer position within half the width either side of the centreline, a rod above 0", () => {
    expect(reachError(3, 1, NINE_FEET)).toBe("");
    expect(reachError(3, 0, NINE_FEET)).toBe("");
    expect(reachError(3, 1.5, NINE_FEET)).toBe("");
    expect(reachError(0, 0, 2)).toBe("The boat width must be a number above 0.");
    expect(reachError(Number.NaN, 1, 2)).toBe("The boat width must be a number above 0.");
    expect(reachError(3, Number.NaN, 2)).toBe("The standing offset must be a number.");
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
    expect(reach(10, 3, 1, 2, 2)).toBeNull();
    expect(reach(10, 3, 1, 2, Number.NaN)).toBeNull();
  });
});

const POSITION_MESSAGE =
  "The transducer position cannot be more than half the boat width from the centreline.";

describe("the transducer's position across the boat", () => {
  it("is on the centreline by default, and then the reach is the one measured from the centreline", () => {
    const r = reach(10, 3, 1, NINE_FEET);
    expect(r?.transducer).toBe(0);
    expect(r).toEqual(reach(10, 3, 1, NINE_FEET, 0));
    expect(r?.tip).toBeCloseTo(1 + NINE_FEET, 12);
    expect(r?.zone1).toBeCloseTo(7.5, 12);
  });

  it("measures the rod tip from the transducer: the standing offset, minus the transducer's position, plus the rod", () => {
    const near = reach(10, 3, 1, NINE_FEET, 0.5);
    expect(near?.transducer).toBe(0.5);
    expect(near?.tip).toBeCloseTo(1 - 0.5 + NINE_FEET, 12);
    // Zone 1 is 0.75 times the depth from the transducer, wherever it is.
    expect(near?.zone1).toBeCloseTo(7.5, 12);
    expect(near?.beyond).toBeCloseTo(7.5 - (0.5 + NINE_FEET), 12);
    expect(near?.until).toBeCloseTo((0.5 + NINE_FEET) / 0.75, 10);
    // A transducer on the far side of the centreline puts the tip farther from it.
    const far = reach(10, 3, 1, NINE_FEET, -0.5);
    expect(far?.tip).toBeCloseTo(1.5 + NINE_FEET, 12);
    expect(far?.under).toBe(false);
  });

  it("moves the depth down to which Zone 1 is under the rod tip with the transducer", () => {
    const under = (H: number, p: number) => reach(H, 3, 1, NINE_FEET, p)?.under;
    // Tip 3.74 m from the centreline: Zone 1 is under it down to 4.99 m with the transducer on the centreline,
    // to 4.32 m with it half a metre out, and to 5.66 m with it half a metre the other way.
    expect(under(4.9, 0)).toBe(true);
    expect(under(5.1, 0)).toBe(false);
    expect(under(4.2, 0.5)).toBe(true);
    expect(under(4.5, 0.5)).toBe(false);
    expect(under(5.5, -0.5)).toBe(true);
    expect(under(5.8, -0.5)).toBe(false);
  });

  it("accepts a negative standing offset and a transducer on either side, down to half the boat width", () => {
    expect(reachError(3, -1, NINE_FEET)).toBe("");
    expect(reachError(3, -1.5, NINE_FEET)).toBe("");
    expect(reachError(3, 1, NINE_FEET, 0.5)).toBe("");
    expect(reachError(3, 1, NINE_FEET, -1.5)).toBe("");
    expect(reachError(3, 1, NINE_FEET, 1.5)).toBe("");
    const r = reach(10, 3, -1, NINE_FEET);
    expect(r?.tip).toBeCloseTo(-1 + NINE_FEET, 12);
  });

  it("refuses an offset or a position farther than half the boat width, or no number, with a message that names the limit", () => {
    const offsetMessage = "The standing offset cannot be more than half the boat width.";
    expect(reachError(3, -1.6, NINE_FEET)).toBe(offsetMessage);
    expect(reachError(3, 1.6, NINE_FEET)).toBe(offsetMessage);
    expect(reachError(3, 1, NINE_FEET, 1.6)).toBe(POSITION_MESSAGE);
    expect(reachError(3, 1, NINE_FEET, -1.6)).toBe(POSITION_MESSAGE);
    expect(reachError(3, 1, NINE_FEET, Number.NaN)).toBe(
      "The transducer position must be a number.",
    );
    expect(reachError(3, 1, NINE_FEET, Number.POSITIVE_INFINITY)).toBe(
      "The transducer position must be a number.",
    );
    expect(reachError(3, Number.POSITIVE_INFINITY, NINE_FEET)).toBe(
      "The standing offset must be a number.",
    );
    // The first field that fails, in the order of the panel: width, transducer, offset, rod.
    expect(reachError(0, 9, 0, 9)).toBe("The boat width must be a number above 0.");
    expect(reachError(3, 9, 0, 9)).toBe(POSITION_MESSAGE);
    expect(reachError(3, 9, 0, 0.5)).toBe(
      "The standing offset cannot be more than half the boat width.",
    );
    expect(reachError(3, 1, 0, 0.5)).toBe("The rod length must be a number above 0.");
    // The boundary is exact: half the width is allowed, a hair more is not.
    expect(reachError(3, 1, NINE_FEET, 1.5000001)).toBe(POSITION_MESSAGE);
  });

  it("has a tip on the far side of the transducer when the angler stands there with a short rod", () => {
    // The angler is 1.5 m to the far side, the transducer 1.5 m to the scanned side, the rod 0.5 m: the tip is 2.5 m behind it.
    const r = reach(10, 3, -1.5, 0.5, 1.5);
    expect(r?.tip).toBeCloseTo(-2.5, 12);
    expect(r?.under).toBe(false);
    expect(r?.beyond).toBeCloseTo(7.5 + 2.5, 12);
    expect(r?.until).toBe(0);
  });

  it("marks the transducer in the picture, on the centreline by default, with the layout of today", () => {
    const { html, s, at } = rig(10);
    expect(elements(html, "transducer").length).toBe(1);
    const apex = points(html, "transducer")[2]?.[0] ?? Number.NaN;
    expect(apex).toBeCloseTo(24, 1);
    expect(apex).toBeCloseTo(at(0), 1);
    // The centreline, the zone bar and the hull are where they were, with the centreline at the left end.
    expect(num(html, "centreline", "x1")).toBe(24);
    expect(num(html, "zone1", "x")).toBe(24);
    expect(Math.min(...points(html, "boat").map((q) => q[0] ?? 0))).toBe(24);
    expect(Math.max(...points(html, "boat").map((q) => q[0] ?? 0))).toBeCloseTo(24 + 1.5 * s, 1);
    expect(textSpans(html).map((t) => t.text)).toContain("transducer");
  });

  it("draws Zone 1 from the transducer, and the border 0.75 times the depth from it, with the rod tip and the angler at their places from the centreline", () => {
    const { html, at } = rig(10, metric, 3, 1, NINE_FEET, 0.5);
    const apex = points(html, "transducer")[2]?.[0] ?? Number.NaN;
    expect(apex).toBeCloseTo(at(0.5), 1);
    expect(num(html, "border", "x1")).toBeCloseTo(at(0.5 + 7.5), 1);
    expect(num(html, "zone1", "x")).toBeCloseTo(at(0.5), 1);
    expect(num(html, "zone1", "x") + num(html, "zone1", "width")).toBeCloseTo(
      num(html, "border", "x1"),
      1,
    );
    expect(num(html, "zone2", "x") + num(html, "zone2", "width")).toBeCloseTo(296, 1);
    expect(num(html, "tip", "cx")).toBeCloseTo(at(1 + NINE_FEET), 1);
    expect(num(html, "angler", "cx")).toBeCloseTo(at(1), 1);
    expect(num(html, "centreline", "x1")).toBe(24);
    // The tip's label is the distance from the transducer, the border's too.
    const texts = textSpans(html).map((t) => t.text);
    expect(texts).toContain("rod tip 3.2 m");
    expect(texts).toContain("border 7.5 m");
  });

  it("draws the far half of the boat when the transducer or the angler is on that side of the centreline", () => {
    for (const [p, o] of [
      [-0.5, 1],
      [0.5, -1],
      [-1.5, -1.5],
    ] as const) {
      const { html, s, at } = rig(10, metric, 3, o, NINE_FEET, p);
      const hull = points(html, "boat");
      // The hull spans the whole boat, 3 m, from the left end of the picture, about the centreline.
      expect(Math.min(...hull.map((q) => q[0] ?? 0))).toBeCloseTo(24, 1);
      expect(Math.max(...hull.map((q) => q[0] ?? 0))).toBeCloseTo(24 + 3 * s, 1);
      expect(num(html, "centreline", "x1")).toBeCloseTo(at(0), 1);
      expect(num(html, "centreline", "x1")).toBeCloseTo(24 + 1.5 * s, 1);
      expect(num(html, "angler", "cx")).toBeCloseTo(at(o), 1);
      expect(num(html, "tip", "cx")).toBeCloseTo(at(o + NINE_FEET), 1);
      expect(num(html, "waterline", "x1")).toBe(24);
      expect(num(html, "waterline", "x2")).toBe(296);
      expect(points(html, "transducer")[2]?.[0]).toBeCloseTo(at(p), 1);
      expect(num(html, "border", "x1")).toBeCloseTo(at(p + 7.5), 1);
      expect(num(html, "zone1", "x")).toBeCloseTo(at(p), 1);
    }
  });

  it("keeps every part of the picture and every text inside the frame, for any place of the angler and the transducer in the boat", () => {
    const outside: string[] = [];
    const rodParts = ["handle", "rod", "guide", "reel"];
    const figure = ["angler", "torso", "legs", "arms", ...rodParts, "tip"];
    for (const w of [3, 8]) {
      const places = [-w / 2, -w / 4, 0, w / 4, w / 2];
      for (const o of places) {
        for (const p of places) {
          for (const H of [0.5, 1, 4, 10, 40, 12000]) {
            for (const rod of [0.01, 0.5, 2.74, 9]) {
              const where = `width ${w} offset ${o} position ${p} depth ${H} rod ${rod}`;
              const html = rig(H, metric, w, o, rod, p).html;
              const t = num(html, "tip", "cx");
              for (const part of rodParts) {
                for (const tag of elements(html, part)) {
                  const { hi, half } = across(tag);
                  if (hi > t + half + 1e-9) outside.push(`${part} past the tip at ${where}`);
                }
              }
              for (const part of figure) {
                for (const tag of elements(html, part)) {
                  const { lo, hi, half } = across(tag);
                  if (lo - half < 0 || hi + half > 320)
                    outside.push(`${part} outside the frame at ${where}`);
                }
              }
              const marker = points(html, "transducer");
              for (const q of marker) {
                if ((q[0] ?? 0) < 0 || (q[0] ?? 0) > 320) outside.push(`transducer at ${where}`);
              }
              expect(elements(html, "tip").length).toBe(1);
              expect(elements(html, "transducer").length).toBe(1);
              for (const sp of textSpans(html)) {
                if (sp.start < 0 || sp.end > 320) outside.push(`"${sp.text}" at ${where}`);
              }
            }
          }
        }
      }
    }
    expect(outside).toEqual([]);
  });

  it("writes the tip from the transducer in the rows, and says when the tip is on the far side of the transducer", () => {
    const rows = mythView({ settings: { dep: 10 }, local: localOf({ rtp: 0.5 }), fmt: metric })[
      "reach-res"
    ]?.html;
    expect(rows).toContain("<dt>Rod tip, from the transducer</dt><dd>3.2 m</dd>");
    const behind = mythView({
      settings: { dep: 10 },
      local: localOf({ rtp: 1.5, rof: -1.5, rrod: 0.5 }),
      fmt: metric,
    });
    expect(behind["reach-note"]?.text).toBe(
      "At 10.0 m deep, the border between Zone 1 and Zone 2 is 7.5 m from the transducer; your rod tip is 2.5 m on the far side of the transducer, so all of Zone 1 is beyond your rod tip.",
    );
    expect(behind["reach-res"]?.html).toContain(
      "<dt>All of Zone 1 is under your rod tip down to about</dt><dd>none</dd>",
    );
    expect(behind["reach-res"]?.html).toContain(
      "<dt>Rod tip, from the transducer</dt><dd>-2.5 m</dd>",
    );
    expect(behind["reach-cast"]?.text).toBe(
      "Your reading is 17.3 m from the transducer: cast 19.8 m past your rod tip.",
    );
  });

  it("writes a tip behind the transducer in the locale of the page too, with the minus sign it prints", () => {
    const swedish = createFormatter("sv-SE", "metric");
    const view = mythView({
      settings: { dep: 10 },
      local: localOf({ rtp: 1.5, rof: -1.5, rrod: 0.5 }),
      fmt: swedish,
    });
    expect(view["reach-cast"]?.text).toContain("cast 19,8 m past your rod tip");
    expect(view["reach-note"]?.text).toContain("is 2,5 m on the far side of the transducer");
  });

  it("shows the message of the transducer position and draws nothing else of the reach when it fails", () => {
    const view = mythView({
      settings: { dep: 10 },
      local: localOf({ rtp: 2 }),
      fmt: metric,
    });
    expect(view["reach-err"]).toEqual({ text: POSITION_MESSAGE, hidden: false });
    expect(view["reach-svg"]).toEqual({ html: "" });
    expect(view["reach-res"]).toEqual({ html: "" });
    expect(view["reach-note"]).toEqual({ text: "", hidden: true });
    // A position the page has not got (a field that is not there) is no number either.
    const missing = mythView({
      settings: { dep: 10 },
      local: { ssR: 20, rbw: 3, rof: 1, rrod: NINE_FEET },
      fmt: metric,
    });
    expect(missing["reach-err"]).toEqual({
      text: "The transducer position must be a number.",
      hidden: false,
    });
  });

  it("is a field of the page, saved, in metres, between the boat width and the standing offset, with the centreline as its default", () => {
    const input = /<input id="rtp"[^>]*>/.exec(MARKUP)?.[0] ?? "";
    expect(input).toContain('value="0"');
    expect(input).toContain("data-save");
    expect(input).toContain('type="text"');
    expect(MARKUP).toContain('<label for="rtp">Transducer position across the boat</label>');
    expect(MARKUP).toContain('data-for="rtp" data-step="-0.1"');
    expect(MARKUP).toContain('data-for="rtp" data-step="0.1"');
    expect(MARKUP.indexOf('id="rbw"')).toBeLessThan(MARKUP.indexOf('id="rtp"'));
    expect(MARKUP.indexOf('id="rtp"')).toBeLessThan(MARKUP.indexOf('id="rof"'));
  });

  it("says in the hint of the panel which side is positive and that the centreline is the default", () => {
    const hint =
      /<details class="sub" open data-sub="reach-h">[\s\S]*?<p class="hint">([\s\S]*?)<\/p>/.exec(
        MARKUP,
      )?.[1];
    expect(hint).toContain("measured from the transducer");
    expect(hint).toContain("scanned side");
    expect(hint).not.toContain("from the centreline of the boat where the transducer is");
  });
});

describe("the reach of the rod tip, drawn", () => {
  it("draws the boat from behind: a water line above a bottom, the boat, the angler and the rod tip", () => {
    const { html } = rig(10);
    expect(html).toContain("Vertical jigging / rod tip reach");
    for (const part of ["water", "waterline", "bottom", "boat", "angler", "rod", "tip"]) {
      expect(html).toContain(`data-part="${part}"`);
    }
    const water = num(html, "waterline", "y1");
    const bottom = num(html, "bottom", "y1");
    expect(num(html, "waterline", "y2")).toBe(water);
    expect(num(html, "bottom", "y2")).toBe(bottom);
    expect(water).toBeLessThan(bottom);
    // Both run from the centreline to the far edge of the scale.
    expect(num(html, "waterline", "x1")).toBe(24);
    expect(num(html, "waterline", "x2")).toBe(296);
    expect(num(html, "bottom", "x1")).toBe(24);
    expect(num(html, "bottom", "x2")).toBe(296);
    // The boat is in the water, the angler stands in it and the rod tip is above the water.
    const hull = points(html, "boat");
    const gunwale = Math.min(...hull.map((p) => p[1] ?? 0));
    const keel = Math.max(...hull.map((p) => p[1] ?? 0));
    expect(gunwale).toBeLessThan(water);
    expect(keel).toBeGreaterThan(water);
    expect(keel).toBeLessThan(bottom);
    expect(num(html, "angler", "cy")).toBeLessThan(gunwale);
    expect(num(html, "tip", "cy")).toBeLessThan(water);
    expect(num(html, "rod", "y1")).toBe(num(html, "tip", "cy"));
    // The hull is as wide as the boat width field says, to the scale of the picture.
    expect(Math.max(...hull.map((p) => p[0] ?? 0))).toBeCloseTo(24 + 1.5 * rig(10).s, 1);
    // The angler stands at the standing offset and the rod runs level out to the tip.
    expect(num(html, "angler", "cx")).toBeCloseTo(24 + 1 * rig(10).s, 1);
    // The blank of the rod starts at the end of the handle, 20 px from the angler, at the height of the tip.
    expect(num(html, "rod", "x1")).toBeCloseTo(num(html, "angler", "cx") + 20, 2);
    expect(num(html, "rod", "x2")).toBe(num(html, "tip", "cx"));
  });

  it("puts the border of Zone 1 and Zone 2 0.75 times the depth from the centreline, as a line to the bottom", () => {
    for (const H of [1, 3, 5, 10, 40, 12000]) {
      const { html, s } = rig(H);
      const expected = 24 + 0.75 * H * s;
      expect(num(html, "border", "x1")).toBeCloseTo(expected, 1);
      expect(num(html, "border", "x2")).toBeCloseTo(expected, 1);
      expect(num(html, "border", "y1")).toBe(num(html, "waterline", "y1"));
      expect(num(html, "border", "y2")).toBeGreaterThanOrEqual(num(html, "bottom", "y1"));
      // The rod tip is drawn to the same scale.
      expect(num(html, "tip", "cx")).toBeCloseTo(24 + (1 + NINE_FEET) * s, 1);
    }
  });

  it("marks Zone 1 from the centreline to the border and Zone 2 from the border on, on the bottom", () => {
    for (const H of [1, 3, 5, 10, 40, 12000]) {
      const { html } = rig(H);
      const border = num(html, "border", "x1");
      expect(num(html, "zone1", "x")).toBe(24);
      expect(num(html, "zone1", "x") + num(html, "zone1", "width")).toBeCloseTo(border, 1);
      expect(num(html, "zone2", "x")).toBeCloseTo(border, 1);
      expect(num(html, "zone2", "x") + num(html, "zone2", "width")).toBeCloseTo(296, 1);
      // Zone 2 always has a stretch of its own to show, also in deep water.
      expect(num(html, "zone2", "width")).toBeGreaterThan(10);
      expect(num(html, "zone1", "y")).toBeGreaterThanOrEqual(num(html, "bottom", "y1"));
      expect(num(html, "zone2", "y")).toBeGreaterThanOrEqual(num(html, "bottom", "y1"));
    }
  });

  it("names each zone by its rule, Zone 2 by the smaller error of the horizontal distance and not as what lies beyond Zone 1", () => {
    const texts = textSpans(rig(10).html).map((t) => t.text);
    expect(ZONE1_LABEL).toBe("Zone 1: paper-fold error is the smaller");
    expect(ZONE2_LABEL).toBe("Zone 2: horizontal error is the smaller");
    expect(texts).toContain("Zone 1: paper-fold error is the smaller");
    expect(texts).toContain("Zone 2: horizontal error is the smaller");
    expect(texts.indexOf(ZONE1_LABEL)).toBeLessThan(texts.indexOf(ZONE2_LABEL));
    expect(texts.join(" ")).not.toMatch(/beyond Zone 1/);
    // Each label has the colour of its zone beside it.
    const { html } = rig(10);
    expect(num(html, "key1", "y")).toBeLessThan(num(html, "key2", "y"));
    expect(fill(html, "key1")).toBe(fill(html, "zone1"));
    expect(fill(html, "key2")).toBe(fill(html, "zone2"));
    expect(fill(html, "zone1")).not.toBe(fill(html, "zone2"));
  });

  it("draws the rod tip outside Zone 1 in shallow water and inside it in deep water", () => {
    const tipOf = (H: number): number => num(rig(H).html, "tip", "cx");
    const borderOf = (H: number): number => num(rig(H).html, "border", "x1");
    // The tip is 3.74 m out: past the border below 5.0 m of water, short of it above.
    for (const H of [1, 3, 4.9]) expect(tipOf(H)).toBeGreaterThan(borderOf(H));
    for (const H of [5.1, 10, 40, 12000]) expect(tipOf(H)).toBeLessThan(borderOf(H));
    // The rod tip is drawn on the line of the drop to the bottom.
    expect(num(rig(3).html, "tip-drop", "x1")).toBe(tipOf(3));
  });

  it("says that the picture is not to scale down and writes the tip's figure in the unit of the page", () => {
    const texts = textSpans(rig(10).html).map((t) => t.text);
    expect(texts).toContain("down: not to scale");
    expect(texts).not.toContain("depth not to scale");
    expect(texts).toContain("rod tip 3.7 m");
    expect(texts).toContain("border 7.5 m");
    const feet = textSpans(rig(10, imperial).html).map((t) => t.text);
    expect(feet).toContain("rod tip 12.3 ft");
    expect(feet).toContain("border 24.6 ft");
  });

  it("escapes every text it writes into the markup", () => {
    const odd = { ...metric, m: () => '<i a="b">&' };
    const r = reach(10, 3, 1, NINE_FEET);
    if (!r) throw new Error("no reach");
    const html = reachSvg(odd, 3, 1, r);
    expect(html).not.toContain("<i ");
    expect(html).toContain("rod tip &lt;i a=");
    expect(html).toContain("border &lt;i a=");
    expect(html).toContain("&amp;");
  });

  it("is named in the markup as a picture of the boat from behind, in a frame as high as the picture", () => {
    const tag = /<svg[^>]*id="reach-svg"[^>]*>/.exec(MARKUP)?.[0] ?? "";
    expect(tag).toContain('viewBox="0 0 320 190"');
    expect(tag).toContain("seen from behind");
    expect(tag).toContain("Zone 1 and Zone 2");
    expect(tag).not.toContain("from above");
  });

  it("says in the label for screen readers that the picture is not to scale down and that the depth is written in it (SPEC 5.3)", () => {
    const tag = /<svg[^>]*id="reach-svg"[^>]*>/.exec(MARKUP)?.[0] ?? "";
    expect(tag).toContain("to one scale across, not to scale down");
    expect(tag).toContain("the depth written in it");
    expect(tag).not.toContain("depth not to scale");
  });

  describe("the depth in the picture (SPEC 5.3)", () => {
    /** The attributes of the `<text>` whose text is this one, as the picture writes it (the text is escaped). */
    function textTag(html: string, text: string): string {
      const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const m = new RegExp(`<text ([^>]*)>${escaped}</text>`).exec(html);
      if (!m) throw new Error(`no text ${text}`);
      return m[1] ?? "";
    }

    it("draws a line in the left margin from the water line to the bottom, 1 px wide, in the foreground colour", () => {
      const tag = element(rig(12).html, "depth-line");
      expect(tag.startsWith("<line")).toBe(true);
      expect([attr(tag, "x1"), attr(tag, "x2")]).toEqual([12, 12]);
      expect([attr(tag, "y1"), attr(tag, "y2")]).toEqual([72, 132]);
      expect(attrText(tag, "stroke")).toBe("var(--fg)");
      expect(attrText(tag, "stroke-width")).toBe("1");
    });

    it("draws an arrowhead at each end, a filled triangle 5 px long and 6 px wide with its point on the water line and on the bottom line", () => {
      const html = rig(12).html;
      expect(points(html, "depth-top")).toEqual([
        [9, 77],
        [15, 77],
        [12, 72],
      ]);
      expect(points(html, "depth-bottom")).toEqual([
        [9, 127],
        [15, 127],
        [12, 132],
      ]);
      expect(fill(html, "depth-top")).toBe("var(--fg)");
      expect(fill(html, "depth-bottom")).toBe("var(--fg)");
    });

    it("writes the depth in the unit of the page, 4 px in from the left end of the frame with its baseline 4 px above the bottom line, with the halo of the other labels", () => {
      const m = textTag(rig(12).html, "depth 12.0 m");
      expect(m).toContain('x="28"');
      expect(m).toContain('y="128"');
      expect(m).toContain('stroke="var(--surface)"');
      expect(m).toContain('paint-order="stroke"');
      expect(m).not.toContain("text-anchor");
      const ft = textTag(rig(12, imperial).html, "depth 39.4 ft");
      expect(ft).toContain('x="28"');
      expect(ft).toContain('y="128"');
    });

    it("writes the depth in the label font at 10.5 px in the foreground colour (SPEC 5.3)", () => {
      const tag = textTag(rig(12).html, "depth 12.0 m");
      expect(tag).toContain('font-family="var(--font-data)"');
      expect(tag).toContain('font-size="10.5"');
      expect(tag).toContain('fill="var(--fg)"');
      expect(tag).not.toContain("var(--muted)");
    });

    it("draws the text of the depth after every line of the picture, so that its halo clears the lines it crosses (SPEC 5.3)", () => {
      for (const H of [0.5, 1, 12, 40]) {
        const html = rig(H).html;
        const at = html.indexOf("depth ");
        expect(at).toBeGreaterThan(-1);
        expect(html.lastIndexOf("<line")).toBeGreaterThan(-1);
        expect(html.lastIndexOf("<line")).toBeLessThan(at);
        expect(html.indexOf('data-part="tip-drop"')).toBeLessThan(at);
        expect(html.indexOf('data-part="centreline"')).toBeLessThan(at);
      }
    });

    it("escapes the text of the depth like every other text of the picture", () => {
      const odd = { ...metric, m: () => '<i a="b">&' };
      const r = reach(10, 3, 1, NINE_FEET);
      if (!r) throw new Error("no reach");
      const html = reachSvg(odd, 3, 1, r);
      expect(html).toContain("depth &lt;i a=");
      expect(html).not.toContain("depth <i ");
    });

    it("starts the text 5 px right of the border line when it would end past 5 px before the border and fits to the right of it", () => {
      const html = rig(1).html;
      const border = num(html, "border", "x1");
      expect(border).toBeLessThan(28 + "depth 1.0 m".length * LABEL_CHAR_PX + 5);
      const tag = textTag(html, "depth 1.0 m");
      expect(tag).toContain(`x="${c2(border + 5)}"`);
      expect(tag).toContain('y="128"');
    });

    it("follows the rule of the spec for every depth, rod, width and unit of a sweep: left unless it would run over the border and fits to its right", () => {
      const wrong: string[] = [];
      let moved = 0;
      let stayed = 0;
      for (const f of [metric, imperial]) {
        for (let H = 0.5; H <= 60; H += 0.37) {
          for (const [w, o, rod, p] of [
            [3, 1, 2.74, 0],
            [3, 1, 10, 0],
            [30, 15, 10, 15],
            [3, -1, 0.5, 1],
          ] as const) {
            const html = rig(H, f, w, o, rod, p).html;
            const text = `depth ${f.m(H)}`;
            const len = text.length * LABEL_CHAR_PX;
            const border = num(html, "border", "x1");
            const runsOver = 28 + len > border - 5;
            const fitsRight = border + 5 + len <= 320 - 6;
            const wantX = runsOver && fitsRight ? c2(border + 5) : 28;
            if (wantX === 28) stayed += 1;
            else moved += 1;
            if (!textTag(html, text).includes(`x="${wantX}"`))
              wrong.push(`${f.unit} depth ${H} width ${w} rod ${rod}: wanted x ${wantX}`);
          }
        }
      }
      expect(wrong).toEqual([]);
      expect(moved).toBeGreaterThan(20); // the sweep reaches both places
      expect(stayed).toBeGreaterThan(20);
    });

    it("moves to the right of the border only while the text ends within 6 px of the right edge of the picture, to a tenth of a pixel", () => {
      const long = { ...metric, m: () => "9".repeat(30) }; // the text "depth 999...", 36 characters, 226.8 px
      const base = reach(10, 3, 1, NINE_FEET);
      if (!base) throw new Error("no reach");
      // The scale is 27.2 px to the metre from x = 24, so a Zone 1 of 2.136 m puts the border at 82.1 and 2.1434 m at 82.3,
      // and the text ends at 314.0 when the border is at 82.2.
      const fits = reachSvg(long, 3, 1, { ...base, zone1: 2.136 });
      const border = num(fits, "border", "x1");
      expect(border).toBe(82.1);
      expect(textTag(fits, `depth ${"9".repeat(30)}`)).toContain(`x="${c2(border + 5)}"`);
      const past = reachSvg(long, 3, 1, { ...base, zone1: 2.1434 });
      expect(num(past, "border", "x1")).toBe(82.3);
      expect(textTag(past, `depth ${"9".repeat(30)}`)).toContain('x="28"');
    });

    it("keeps the text at the left when it fits in neither place", () => {
      const long = { ...metric, m: () => "9".repeat(30) };
      const r = reach(10, 3, 1, NINE_FEET);
      if (!r) throw new Error("no reach");
      const html = reachSvg(long, 3, 1, r);
      const border = num(html, "border", "x1");
      const len = `depth ${"9".repeat(30)}`.length * LABEL_CHAR_PX;
      expect(28 + len).toBeGreaterThan(border - 5); // it would run over the border
      expect(border + 5 + len).toBeGreaterThan(314); // and does not fit to its right
      expect(textTag(html, `depth ${"9".repeat(30)}`)).toContain('x="28"');
    });

    it("is drawn whenever the figure is drawn, once, and not when no figure is", () => {
      for (const [H, w, o, rod, p] of [
        [0.5, 3, 1, 2.74, 0],
        [12, 3, 1, 2.74, 0],
        [40, 30, 15, 10, -15],
        [12000, 3, 1, 2.74, 0],
      ] as const) {
        const html = rig(H, metric, w, o, rod, p).html;
        expect(elements(html, "depth-line").length).toBe(1);
        expect(elements(html, "depth-top").length).toBe(1);
        expect(elements(html, "depth-bottom").length).toBe(1);
        expect(textTag(html, `depth ${metric.m(H)}`)).toContain('y="128"');
      }
      const empty = mythView({ settings: { dep: 0 }, local: localOf(), fmt: metric });
      expect(empty["reach-svg"]).toEqual({ html: "" });
    });
  });

  it("keeps the picture inside its frame for a deep Zone 1 and for a long rod", () => {
    for (const [H, w, o, rod] of [
      [40, 3, 1, 2.7],
      [1, 3, 1, 9],
      [10, 8, 4, 3],
      [12000, 3, 1, 2.7],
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
        for (const rod of [0.5, 1.5, 2.74, 4, 6, 9, 10]) cases.push([f, H, 3, 1, rod]);
      }
      // Deep water, up to the 12 000 m the depth field accepts, where the border is figures of four and five digits.
      for (const H of [100, 999.9, 5000, 12000]) cases.push([f, H, 3, 1, NINE_FEET]);
    }
    const outside: string[] = [];
    for (const [f, H, w, o, rod] of cases) {
      const r = reach(H, w, o, rod);
      if (!r) throw new Error("no reach");
      const spans = textSpans(reachSvg(f, w, o, r));
      // The title, the rod tip, the border, the centreline, the transducer, the two zones, the depth and the note on the scale down.
      expect(spans.length).toBe(9);
      for (const t of spans) {
        if (t.start < 0 || t.end > 320)
          outside.push(`${f.unit} depth ${H} rod ${rod}: "${t.text}" ${t.start} to ${t.end}`);
      }
    }
    expect(outside).toEqual([]);
  });
});

/** A coordinate to a hundredth, as the picture writes it. */
const c2 = (v: number): number => Math.round(v * 100) / 100;

/** The picture for a rod tip `tip` metres out of an angler on the centreline, at one pixel to the metre: the angler's x is 24 and the tip's is 24 + tip. */
function onePixel(tip: number): string {
  // A tip of up to 100 m is a layout case, not a rod the panel takes (10 m at most), so the reach is made by hand.
  const base = reach(272, 2, 0, 1);
  if (!base) throw new Error("no reach");
  const r = {
    ...base,
    tip,
    beyond: Math.max(0, base.zone1 - tip),
    under: base.zone1 <= tip,
    until: tip / (base.zone1 / base.depth),
  };
  return reachSvg(metric, 2, 0, r);
}

/** A tolerance of the hundredth the picture's coordinates are rounded to. */
const HUNDREDTH = 0.011;

describe("the angler and the rod", () => {
  const A = 24;

  it("draws the angler as a figure and a rod, not a line and a dot: every part is there, the old body line is not", () => {
    const { html } = rig(10);
    const counts: [string, number][] = [
      ["angler", 1],
      ["torso", 1],
      ["legs", 2],
      ["arms", 3],
      ["handle", 1],
      ["rod", 1],
      ["guide", 3],
      ["reel", 1],
      ["tip", 1],
    ];
    for (const [part, n] of counts) expect([part, elements(html, part).length]).toEqual([part, n]);
    expect(elements(html, "body")).toEqual([]);
  });

  it("draws the head as an outlined circle, the torso as an outlined shape and the legs and arms as lines, in the foreground colour with the surface inside", () => {
    const { html } = rig(10);
    const a = num(html, "angler", "cx");
    const head = elements(html, "angler")[0] ?? "";
    expect(head.startsWith("<circle")).toBe(true);
    expect(num(html, "angler", "cy")).toBe(37);
    expect(num(html, "angler", "r")).toBe(4.5);
    expect(attrText(head, "fill")).toBe("var(--surface)");
    expect(attrText(head, "stroke")).toBe("var(--fg)");
    expect(attrText(head, "stroke-width")).toBe("1.6");
    const torso = elements(html, "torso")[0] ?? "";
    expect(torso.startsWith("<path")).toBe(true);
    expect(attrText(torso, "d")).toBe(
      `M ${c2(a - 6.5)} 61 L ${c2(a - 5.5)} 47 Q ${c2(a)} 42.5 ${c2(a + 5.5)} 47 L ${c2(a + 6.5)} 61 Z`,
    );
    expect(attrText(torso, "fill")).toBe("var(--surface)");
    expect(attrText(torso, "stroke")).toBe("var(--fg)");
    expect(attrText(torso, "stroke-width")).toBe("1.6");
    expect(attrText(torso, "stroke-linejoin")).toBe("round");
    for (const tag of [...elements(html, "legs"), ...elements(html, "arms")]) {
      expect(attrText(tag, "stroke")).toBe("var(--fg)");
      expect(attrText(tag, "stroke-width")).toBe("1.6");
      expect(attrText(tag, "stroke-linecap")).toBe("round");
    }
  });

  it("puts every part where option C has it, relative to the angler's x and the tip's x", () => {
    for (const H of [4, 10]) {
      const { html } = rig(H);
      const a = num(html, "angler", "cx");
      const t = num(html, "tip", "cx");
      const near = (actual: number, expected: number): void => {
        expect(Math.abs(actual - expected)).toBeLessThanOrEqual(HUNDREDTH);
      };
      const [legL, legR] = elements(html, "legs");
      for (const [tag, sign] of [
        [legL ?? "", -1],
        [legR ?? "", 1],
      ] as const) {
        near(attr(tag, "x1"), a + sign * 2.5);
        expect(attr(tag, "y1")).toBe(61);
        near(attr(tag, "x2"), a + sign * 3.5);
        expect(attr(tag, "y2")).toBe(74);
      }
      const [nearArm, farUpper, farLower] = elements(html, "arms");
      const arm = (tag: string | undefined, x1: number, y1: number, x2: number, y2: number) => {
        near(attr(tag ?? "", "x1"), a + x1);
        expect(attr(tag ?? "", "y1")).toBe(y1);
        near(attr(tag ?? "", "x2"), a + x2);
        expect(attr(tag ?? "", "y2")).toBe(y2);
      };
      arm(nearArm, 5, 48, 13, 51);
      arm(farUpper, -5, 48, 2, 54);
      arm(farLower, 2, 54, 11, 52);
      // The handle is the muted colour, 4 wide, from 9 to 20 px of the angler, at the height of the hands.
      const handle = elements(html, "handle")[0] ?? "";
      near(attr(handle, "x1"), a + 9);
      near(attr(handle, "x2"), a + 20);
      expect(attr(handle, "y1")).toBe(51);
      expect(attr(handle, "y2")).toBe(51);
      expect(attrText(handle, "stroke")).toBe("var(--muted)");
      expect(attrText(handle, "stroke-width")).toBe("4");
      expect(attrText(handle, "stroke-linecap")).toBe("round");
      // The blank runs from the end of the handle to the tip, thin, in the foreground colour.
      const blank = elements(html, "rod")[0] ?? "";
      near(attr(blank, "x1"), a + 20);
      near(attr(blank, "x2"), t);
      expect(attr(blank, "y1")).toBe(51);
      expect(attr(blank, "y2")).toBe(51);
      expect(attrText(blank, "stroke")).toBe("var(--fg)");
      expect(attrText(blank, "stroke-width")).toBe("1.5");
      // Three guides at 0.35, 0.6 and 0.82 of the blank, under it.
      const guides = elements(html, "guide");
      expect(guides.length).toBe(3);
      [0.35, 0.6, 0.82].forEach((k, i) => {
        const tag = guides[i] ?? "";
        near(attr(tag, "cx"), a + 20 + (t - a - 20) * k);
        expect(attr(tag, "cy")).toBe(52.6);
        expect(attr(tag, "r")).toBe(1.1);
        expect(attrText(tag, "fill")).toBe("none");
        expect(attrText(tag, "stroke")).toBe("var(--fg)");
        expect(attrText(tag, "stroke-width")).toBe("0.9");
      });
      // The reel under the handle.
      const reel = elements(html, "reel")[0] ?? "";
      near(attr(reel, "cx"), a + 14);
      expect(attr(reel, "cy")).toBe(55.5);
      expect(attr(reel, "r")).toBe(2.8);
      expect(attrText(reel, "fill")).toBe("var(--surface)");
      expect(attrText(reel, "stroke")).toBe("var(--fg)");
      expect(attrText(reel, "stroke-width")).toBe("1.3");
      // The dot of the tip, in the accent colour, at the height of the hands.
      const tip = elements(html, "tip")[0] ?? "";
      expect(attr(tip, "cy")).toBe(51);
      expect(attr(tip, "r")).toBe(3);
      expect(attrText(tip, "fill")).toBe("var(--accent)");
    }
  });

  it("holds the rod to the right of the angler: the torso, head, legs and far arm are to either side of him and the hands, handle, reel and rod to the right", () => {
    const { html } = rig(10);
    const a = num(html, "angler", "cx");
    const torso = across(elements(html, "torso")[0] ?? "");
    expect(torso.lo).toBeCloseTo(a - 6.5, 1);
    expect(torso.hi).toBeCloseTo(a + 6.5, 1);
    const farArm = across(elements(html, "arms")[1] ?? "");
    expect(farArm.lo).toBeCloseTo(a - 5, 1);
    for (const part of ["handle", "reel", "rod", "guide"]) {
      for (const tag of elements(html, part)) expect(across(tag).lo).toBeGreaterThan(a);
    }
    const [legL, legR] = elements(html, "legs").map(across);
    expect(legL?.hi ?? 0).toBeLessThan(a);
    expect(legR?.lo ?? 0).toBeGreaterThan(a);
  });

  it("stands the feet at the feet line and the head above the gunwale, and the rod, with its handle, reel and guides, is above the water", () => {
    const { html } = rig(10);
    const gunwale = Math.min(...points(html, "boat").map((p) => p[1] ?? 0));
    for (const tag of elements(html, "legs")) expect(attr(tag, "y2")).toBe(74);
    expect(num(html, "angler", "cy") + num(html, "angler", "r")).toBeLessThan(gunwale);
    // The feet are in the boat: below the gunwale and above the keel.
    const keel = Math.max(...points(html, "boat").map((p) => p[1] ?? 0));
    for (const tag of elements(html, "legs")) {
      expect(attr(tag, "y2")).toBeGreaterThan(gunwale);
      expect(attr(tag, "y2")).toBeLessThan(keel);
    }
    for (const part of ["handle", "rod", "guide", "reel", "tip"]) {
      for (const tag of elements(html, part)) {
        const ys = ["y1", "y2", "cy"].flatMap((n) => {
          const m = new RegExp(`(?:^|\\s)${n}="(-?[\\d.]+)"`).exec(tag);
          return m ? [Number(m[1])] : [];
        });
        for (const y of ys) expect(y).toBeLessThan(num(html, "waterline", "y1"));
      }
    }
  });

  it("is one size whatever the depth: only the tip moves with the scale", () => {
    // Everything of the figure that is not the rod's far end, as offsets from the angler's x.
    const shape = (html: string): unknown => {
      const a = num(html, "angler", "cx");
      const rel = (n: number): number => Math.round((n - a) * 100) / 100;
      const parts = ["torso", "legs", "arms"].map((name) =>
        elements(html, name).map((tag) => {
          if (tag.startsWith("<path")) {
            const nums = (attrText(tag, "d").match(/-?[\d.]+/g) ?? []).map(Number);
            return nums.map((n, i) => (i % 2 === 0 ? rel(n) : n));
          }
          return [rel(attr(tag, "x1")), attr(tag, "y1"), rel(attr(tag, "x2")), attr(tag, "y2")];
        }),
      );
      const head = elements(html, "angler")[0] ?? "";
      return [parts, attr(head, "cy"), attr(head, "r")];
    };
    const shapes = [4, 10, 40, 12000].map((H) => shape(rig(H).html));
    for (const one of shapes) expect(one).toEqual(shapes[0]);
    // The angler is not at the same x at each depth, so the figure is compared by its offsets and the scale does move.
    expect(num(rig(4).html, "angler", "cx")).not.toBe(num(rig(40).html, "angler", "cx"));
    // The handle, reel and guides are the same size at every depth where they are drawn.
    for (const H of [4, 10]) {
      const { html } = rig(H);
      const handle = across(elements(html, "handle")[0] ?? "");
      expect(handle.hi - handle.lo).toBeCloseTo(11, 1);
      expect(attr(elements(html, "reel")[0] ?? "", "r")).toBe(2.8);
    }
  });

  it("draws only what fits before the tip on a short rod, at one pixel to the metre", () => {
    const parts = (T: number) => {
      const html = onePixel(T);
      return {
        html,
        t: A + T,
        handle: elements(html, "handle"),
        reel: elements(html, "reel"),
        blank: elements(html, "rod"),
        guides: elements(html, "guide"),
        tip: elements(html, "tip"),
      };
    };
    const near = (actual: number, expected: number): void => {
      expect(Math.abs(actual - expected)).toBeLessThanOrEqual(HUNDREDTH);
    };
    // Under the hands: no handle, no reel, no blank, no guide; the dot of the tip stays where the tip is.
    for (const T of [0.06, 2, 8.9]) {
      const p = parts(T);
      expect([T, p.handle.length, p.reel.length, p.blank.length, p.guides.length]).toEqual([
        T,
        0,
        0,
        0,
        0,
      ]);
      near(attr(p.tip[0] ?? "", "cx"), A + T);
    }
    // 12 px: the handle begins at 9 and ends at the tip; the reel (its right edge at 17.45) does not fit.
    {
      const p = parts(12);
      near(attr(p.handle[0] ?? "", "x1"), A + 9);
      near(attr(p.handle[0] ?? "", "x2"), p.t);
      expect([p.reel.length, p.blank.length, p.guides.length]).toEqual([0, 0, 0]);
    }
    // 17 px: the reel's right edge, 17.45, is past the tip: no reel. 18 px: it fits.
    expect(parts(17).reel.length).toBe(0);
    {
      const p = parts(18);
      expect(p.reel.length).toBe(1);
      near(attr(p.handle[0] ?? "", "x2"), p.t);
      expect([p.blank.length, p.guides.length]).toEqual([0, 0]);
    }
    // 20 px: the whole handle and nothing past it.
    {
      const p = parts(20);
      near(attr(p.handle[0] ?? "", "x2"), A + 20);
      expect([p.reel.length, p.blank.length, p.guides.length]).toEqual([1, 0, 0]);
    }
    // 21 px: a blank of one pixel, ending at the tip; the guides are hidden under the dot of the tip.
    {
      const p = parts(21);
      near(attr(p.blank[0] ?? "", "x1"), A + 20);
      near(attr(p.blank[0] ?? "", "x2"), p.t);
      expect(p.guides.length).toBe(0);
    }
    // 28 px: a blank of 8 px. The first guide would be at 2.8 px from the end of the handle, on its round end (2 px) with the guide's own reach (1.55 px): it is left off, and the others are hidden under the dot of the tip.
    {
      const p = parts(28);
      near(attr(p.blank[0] ?? "", "x2"), p.t);
      expect(p.guides.length).toBe(0);
    }
    // 40 px: a blank of 20 px; the guides at 0.35 and 0.6 clear the dot of the tip (3 px) and the one at 0.82 does not.
    {
      const p = parts(40);
      expect(p.guides.length).toBe(2);
      near(attr(p.guides[0] ?? "", "cx"), A + 20 + 20 * 0.35);
      near(attr(p.guides[1] ?? "", "cx"), A + 20 + 20 * 0.6);
    }
    // 100 px: all three.
    expect(parts(100).guides.length).toBe(3);
  });

  it("draws no part of the rod past the tip, nor any part outside the frame, for depths 1 to 12000 m and rods of 0.5, 2.74 and 9 m, for the angler at the centreline, at the middle and at half the boat width", () => {
    const outside: string[] = [];
    const rodParts = ["handle", "rod", "guide", "reel"];
    const figure = ["angler", "torso", "legs", "arms", ...rodParts, "tip"];
    // [boat width, standing offset]: the defaults, the angler on the centreline (nearest x = 0), at half the boat width
    // (the far end of the scale for a short rod, nearest x = 320) and on a wide boat.
    const boats = [
      [3, 1],
      [3, 0],
      [3, 1.5],
      [8, 4],
      [10, 5],
    ] as const;
    for (const [w, o] of boats) {
      for (const H of [1, 3, 4, 5, 10, 40, 12000]) {
        for (const rod of [0.01, 0.5, 2.74, 9]) {
          const where = `width ${w} offset ${o} depth ${H} rod ${rod}`;
          const html = rig(H, metric, w, o, rod).html;
          const t = num(html, "tip", "cx");
          for (const part of rodParts) {
            for (const tag of elements(html, part)) {
              const { hi, half } = across(tag);
              if (hi > t + half + 1e-9) outside.push(`${part} past the tip at ${where}`);
            }
          }
          for (const part of figure) {
            for (const tag of elements(html, part)) {
              const { lo, hi, half } = across(tag);
              if (lo - half < 0 || hi + half > 320)
                outside.push(`${part} outside the frame at ${where}`);
            }
          }
          expect(elements(html, "tip").length).toBe(1);
          expect(elements(html, "angler").length).toBe(1);
        }
      }
    }
    expect(outside).toEqual([]);
  });

  it("keeps that for every depth and rod of a fine sweep, and leaves the text inside the frame", () => {
    const outside: string[] = [];
    for (let H = 1; H <= 60; H += 0.7) {
      for (const rod of [0.5, 1.5, 2.74, 4, 6, 9, 10]) {
        const html = rig(H, metric, 3, 1, rod).html;
        const t = num(html, "tip", "cx");
        for (const part of ["handle", "rod", "guide", "reel"]) {
          for (const tag of elements(html, part)) {
            if (across(tag).hi > t + across(tag).half + 1e-9)
              outside.push(`${part} past the tip at depth ${H} rod ${rod}`);
          }
        }
        for (const s of textSpans(html)) if (s.start < 0 || s.end > 320) outside.push(s.text);
      }
    }
    expect(outside).toEqual([]);
  });

  it("leaves the figure empty, with no part of it, when a field or the depth fails", () => {
    const failing = [
      mythView({ settings: { dep: 10 }, local: localOf({ rbw: 0 }), fmt: metric }),
      mythView({ settings: { dep: 10 }, local: localOf({ rof: 2 }), fmt: metric }),
      mythView({ settings: { dep: 10 }, local: localOf({ rrod: 0 }), fmt: metric }),
      mythView({ settings: { dep: Number.NaN }, local: localOf(), fmt: metric }),
    ];
    for (const view of failing) {
      expect(view["reach-svg"]).toEqual({ html: "" });
    }
    const good = mythView({ settings: { dep: 10 }, local: localOf(), fmt: metric });
    expect(good["reach-svg"]?.html).toContain('data-part="torso"');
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
    expect(view["reach-svg"]?.html).toBe(rig(10).html);
    expect(view["reach-svg"]?.html).toContain('data-part="border"');
    const rows = view["reach-res"]?.html ?? "";
    expect(rows).toContain("3.7 m");
    expect(rows).toContain("7.5 m");
    expect(rows).toContain("5.0 m");
    expect(rows).toContain("<dt>Border of Zone 1 and Zone 2 (0.75 × depth)</dt><dd>7.5 m</dd>");
    expect(view["reach-note"]?.text).toBe(
      "At 10.0 m deep, the border between Zone 1 and Zone 2 is 7.5 m from the transducer; your rod tip reaches 3.7 m, inside Zone 1, so the last 3.8 m of Zone 1 is beyond your rod tip.",
    );
  });

  it("says that Zone 1 is all under the rod tip and the tip is in Zone 2 in shallow water", () => {
    const view = mythView(input(4, localOf({ ssR: 6 })));
    expect(view["reach-note"]?.text).toBe(
      "At 4.0 m deep, the border between Zone 1 and Zone 2 is 3.0 m from the transducer: your rod tip (3.7 m) is past it, in Zone 2, so all of Zone 1 is under your rod tip.",
    );
    expect(view["reach-res"]?.html).toContain("none");
  });

  it("decides under and beyond on the figures shown, so that no sentence names 0.0 as a shortfall", () => {
    // Rod tip 3.7432 m, shown 3.7 m; Zone 1 at 5.0 m deep ends at 3.75 m, shown 3.8 m.
    const five = mythView(input(5, localOf({ ssR: 6 })));
    expect(five["reach-note"]?.text).toBe(
      "At 5.0 m deep, the border between Zone 1 and Zone 2 is 3.8 m from the transducer; your rod tip reaches 3.7 m, inside Zone 1, so the last 0.1 m of Zone 1 is beyond your rod tip.",
    );
    expect(five["reach-res"]?.html).toContain("<dd>0.1 m</dd>");
    // At 4.995 m Zone 1 ends at 3.746 m, past the tip by 0.003 m, but both are shown as 3.7 m.
    const edge = mythView(input(4.995, localOf({ ssR: 6 })));
    // The figures are equal, so the sentence says neither "past it, in Zone 2" nor "inside Zone 1".
    expect(edge["reach-note"]?.text).toBe(
      "At 5.0 m deep, the border between Zone 1 and Zone 2 is 3.7 m from the transducer: your rod tip (3.7 m) is at it, so all of Zone 1 is under your rod tip.",
    );
    expect(edge["reach-note"]?.text).not.toContain("in Zone 2");
    expect(edge["reach-note"]?.text).not.toContain("inside Zone 1");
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
    expect(view["reach-note"]?.text).toContain("is 12.3 ft from the transducer");
    expect(view["reach-note"]?.text).toContain("your rod tip (12.3 ft) is at it, so all of Zone 1");
    expect(view["reach-note"]?.text).not.toContain("in Zone 2");
    expect(view["reach-res"]?.html).toContain("<dd>none</dd>");
  });

  it("says the tip is at the border, not in Zone 2, at the default 5.0 m deep shown in feet", () => {
    // 5.0 m is 16.4 ft. The tip, 3.7432 m, and the border, 3.75 m, are both shown as 12.3 ft.
    const view = mythView(input(5, localOf({ ssR: 6 }), imperial));
    expect(view["reach-note"]?.text).toBe(
      "At 16.4 ft deep, the border between Zone 1 and Zone 2 is 12.3 ft from the transducer: your rod tip (12.3 ft) is at it, so all of Zone 1 is under your rod tip.",
    );
    expect(view["reach-res"]?.html).toContain("<dd>none</dd>");
  });

  it("says past it, in Zone 2, only where the figure shown for the tip is more than the one for the border", () => {
    const shown = (H: number, f = metric) =>
      mythView(input(H, localOf({ ssR: 6 }), f))["reach-note"]?.text ?? "";
    // 4.9 m: border 3.675 m, shown 3.7 m; the tip is shown 3.7 m too, so it is at the border.
    expect(shown(4.9)).toContain("is at it");
    // 4.8 m: border 3.6 m, tip 3.7 m: past it.
    expect(shown(4.8)).toContain("your rod tip (3.7 m) is past it, in Zone 2");
    // 5.1 m: border 3.8 m, tip 3.7 m: the tip is inside Zone 1.
    expect(shown(5.1)).toContain("inside Zone 1");
    expect(shown(5.1)).not.toContain("is at it");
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

  it("names the stretch past the rod tip in a locale whose digits are not ASCII", () => {
    const arabic = createFormatter("ar-EG", "metric");
    // The same three cases as in English, the figures in the digits of the locale.
    expect(mythView(input(5, localOf({ ssR: 6 }), arabic))["reach-note"]?.text).toBe(
      "At ٥٫٠ m deep, the border between Zone 1 and Zone 2 is ٣٫٨ m from the transducer; your rod tip reaches ٣٫٧ m, inside Zone 1, so the last ٠٫١ m of Zone 1 is beyond your rod tip.",
    );
    const long = mythView(input(10, localOf(), arabic));
    expect(long["reach-note"]?.text).toBe(
      "At ١٠٫٠ m deep, the border between Zone 1 and Zone 2 is ٧٫٥ m from the transducer; your rod tip reaches ٣٫٧ m, inside Zone 1, so the last ٣٫٨ m of Zone 1 is beyond your rod tip.",
    );
    expect(long["reach-res"]?.html).toContain("<dt>Zone 1 beyond your rod tip</dt><dd>٣٫٨ m</dd>");
    expect(long["reach-cast"]?.text).toBe(
      "Your reading is ١٧٫٣ m from the transducer: cast ١٣٫٦ m past your rod tip.",
    );
    // Equal figures still say "at it", and a tip past the border still says "Zone 2".
    expect(mythView(input(4.995, localOf({ ssR: 6 }), arabic))["reach-note"]?.text).toContain(
      "is at it, so all of Zone 1",
    );
    expect(mythView(input(4, localOf({ ssR: 6 }), arabic))["reach-note"]?.text).toContain(
      "is past it, in Zone 2",
    );
  });

  it("names the stretch past the rod tip with the decimal comma of sv-SE and de-DE, in feet too", () => {
    for (const locale of ["sv-SE", "de-DE"]) {
      const comma = mythView(input(10, localOf(), createFormatter(locale, "metric")));
      expect(comma["reach-note"]?.text).toContain(
        "so the last 3,8 m of Zone 1 is beyond your rod tip.",
      );
      expect(comma["reach-cast"]?.text).toBe(
        "Your reading is 17,3 m from the transducer: cast 13,6 m past your rod tip.",
      );
    }
    const feet = mythView(input(10, localOf(), createFormatter("ar-EG", "imperial")));
    // 17.3 m is 56.8 ft and the tip 3.7 m is 12.3 ft, as the page shows them.
    expect(feet["reach-cast"]?.text).toBe(
      "Your reading is ٥٦٫٨ ft from the transducer: cast ٤٤٫٥ ft past your rod tip.",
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

describe("the limits of the reach panel: a boat up to 30 m wide and a rod up to 10 m", () => {
  const MAX = Number.MAX_VALUE;
  const WIDTH_M = "Enter a boat width of 30 m or less.";
  const WIDTH_FT = "Enter a boat width of 98 ft or less.";
  const ROD_M = "Enter a rod length of 10 m or less.";
  const ROD_FT = "Enter a rod length of 32 ft or less.";

  /** Every text and every piece of markup a view writes, for a search for what must not be there. */
  function written(view: SectionView): string {
    return Object.values(view)
      .map((patch) => `${patch.html ?? ""}${patch.text ?? ""}`)
      .join("\n");
  }

  function viewOf(
    H: number,
    rbw: number,
    rof: number,
    rtp: number,
    rrod: number,
    fmt: Formatter = metric,
  ): SectionView {
    return mythView({
      settings: { dep: H },
      local: { ssR: 20, rbw, rtp, rof, rrod },
      fmt,
    });
  }

  it("accepts the largest boat and the longest rod, and draws them with no NaN and no Infinity", () => {
    expect(reachError(30, 15, 10, -15)).toBe("");
    const view = viewOf(10, 30, 15, -15, 10);
    expect(view["reach-err"]).toEqual({ text: "", hidden: true });
    expect(view["reach-svg"]?.html).toContain('data-part="torso"');
    expect(written(view)).not.toMatch(/NaN|Infinity/);
  });

  it("refuses a boat wider than 30 m, in metres and in whole feet rounded down", () => {
    expect(reachError(30.001, 0, 2)).toBe(WIDTH_M);
    expect(reachError(30.001, 0, 2, 0, "m")).toBe(WIDTH_M);
    expect(reachError(30.001, 0, 2, 0, "ft")).toBe(WIDTH_FT);
    const view = viewOf(10, 31, 0, 0, 2);
    expect(view["reach-err"]).toEqual({ text: WIDTH_M, hidden: false });
    expect(view["reach-svg"]).toEqual({ html: "" });
    expect(view["reach-res"]).toEqual({ html: "" });
    expect(viewOf(10, 31, 0, 0, 2, imperial)["reach-err"]).toEqual({
      text: WIDTH_FT,
      hidden: false,
    });
  });

  it("refuses a rod longer than 10 m, in metres and in whole feet rounded down", () => {
    expect(reachError(3, 1, 10.001)).toBe(ROD_M);
    expect(reachError(3, 1, 10.001, 0, "ft")).toBe(ROD_FT);
    const view = viewOf(10, 3, 1, 0, 11);
    expect(view["reach-err"]).toEqual({ text: ROD_M, hidden: false });
    expect(view["reach-svg"]).toEqual({ html: "" });
    expect(view["reach-res"]).toEqual({ html: "" });
    expect(viewOf(10, 3, 1, 0, 11, imperial)["reach-err"]).toEqual({ text: ROD_FT, hidden: false });
  });

  it("names the figure it accepts: 98 ft of boat and 32 ft of rod are within the limits", () => {
    expect(reachError(98 * 0.3048, 0, 32 * 0.3048)).toBe("");
  });

  it("still names the first field that fails: a width of 0 or above 30 m before the positions and the rod", () => {
    expect(reachError(0, 0, 11)).toBe("The boat width must be a number above 0.");
    expect(reachError(40, 25, 11)).toBe(WIDTH_M);
    expect(reachError(3, 1.6, 11)).toBe(
      "The standing offset cannot be more than half the boat width.",
    );
    expect(reachError(3, 1, 0)).toBe("The rod length must be a number above 0.");
  });

  it("gives the width message before any message of the positions, and the rod message for a rod of the largest number", () => {
    expect(reachError(40, 0, 2, Number.NaN)).toBe(WIDTH_M);
    expect(reachError(40, 0, 2, 25)).toBe(WIDTH_M);
    expect(reachError(40, Number.NaN, 2)).toBe(WIDTH_M);
    // A rod whose tip is past 1.35e308 m on a usual boat: the message, no figure, and no "none" in a row.
    expect(reachError(3, 1, MAX)).toBe(ROD_M);
    expect(reachError(3, 1, MAX, 0, "ft")).toBe(ROD_FT);
    const view = viewOf(10, 3, 1, 0, MAX);
    expect(view["reach-err"]).toEqual({ text: ROD_M, hidden: false });
    expect(view["reach-svg"]).toEqual({ html: "" });
    expect(view["reach-res"]).toEqual({ html: "" });
  });

  it("writes no NaN and no Infinity for any mix of the largest values, and a message whenever it draws no figure", () => {
    const sizes = [0.5, 3, 30, 31, 1e100, 1e300, MAX / 2, MAX];
    const shares = [-0.5, 0, 0.5];
    const gaps: string[] = [];
    let drawn = 0;
    for (const H of [10, 12000]) {
      for (const w of sizes) {
        for (const so of shares) {
          for (const sp of shares) {
            for (const rod of [0.5, 3, 10, 11, 1e300, MAX]) {
              const view = viewOf(H, w, so * w, sp * w, rod);
              const html = view["reach-svg"]?.html ?? "";
              const name = `H=${H} w=${w} offset=${so * w} position=${sp * w} rod=${rod}`;
              if (/NaN|Infinity/.test(written(view))) gaps.push(`${name}: NaN or Infinity`);
              else if (html === "" && view["reach-err"]?.text === "")
                gaps.push(`${name}: no figure, no message`);
              else if (html !== "" && (w > 30 || rod > 10))
                gaps.push(`${name}: drawn over a limit`);
              if (html !== "") drawn += 1;
            }
          }
        }
      }
    }
    expect(gaps).toEqual([]);
    expect(drawn).toBeGreaterThan(100); // the check does not refuse the sizes the page is used with
  });

  it("writes no NaN and no Infinity for a depth far past the limit of Settings, which has its own message", () => {
    for (const H of [1e300, MAX]) {
      for (const view of [viewOf(H, 3, 1, 0, 2.74), viewOf(H, 30, 15, 7, 10)]) {
        expect(written(view)).not.toMatch(/NaN|Infinity/);
      }
    }
  });

  it("draws no figure when the fields are within the limits but the depth added to them is past the largest number", () => {
    expect(reach(MAX, 30, 15, 10, -15)).toBeNull();
    const view = viewOf(MAX, 30, 15, -15, 10);
    expect(view["reach-svg"]).toEqual({ html: "" });
    expect(written(view)).not.toMatch(/NaN|Infinity/);
    // The same fields with a depth of the page's own size are drawn.
    expect(reach(10, 30, 15, 10, -15)).not.toBeNull();
  });

  it("is reached by typing: texts of 308 and 309 digits are numbers of the fields, and the saved state hands over the same texts", () => {
    const width = `1${"0".repeat(308)}`;
    const offset = `5${"0".repeat(307)}`;
    const rod = `17${"0".repeat(307)}`;
    expect([fieldNumber(width), fieldNumber(offset), fieldNumber(rod)]).toEqual([
      1e308, 5e307, 1.7e308,
    ]);
    for (const [id, text] of [
      ["rbw", width],
      ["rof", offset],
      ["rrod", rod],
    ]) {
      expect(restoreField({ [id as string]: text }, id as string, false)).toEqual({ value: text });
    }
    const view = viewOf(10, fieldNumber(width), fieldNumber(offset), 0, fieldNumber(rod));
    expect(view["reach-err"]).toEqual({ text: WIDTH_M, hidden: false });
    expect(written(view)).not.toMatch(/NaN|Infinity/);
  });
});
