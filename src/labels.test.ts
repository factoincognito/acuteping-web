/**
 * No two labels overlap, at every depth and range the page accepts (decision of
 * 2026-12-02: labels thin out so none overlap, up to 12,000 m). The numbers on
 * the axes of the graphs, the depth marks of the 2D and DownScan screens, the
 * plates of the four ActiveTarget screens and the numbers under the beams are
 * put into boxes, and no two boxes of a picture may share an area.
 *
 * A box is the label as the page draws it, with the widths of `textWidth`: a
 * text of `n` characters in the page's monospaced figures is `n * CHAR_WIDTH`
 * ems wide, and its height is its font size (a graph's numbers, a beam's) or
 * the plate under it (a screen's). The graphs are read from the html the
 * section writes, the screens' plates from the calls of the painters on a
 * recording canvas, and the layouts that `activetarget.ts` exports, from which
 * the painters draw, over the whole grid; each layout is also compared with what
 * a painter draws.
 */
import {
  activeTargetView,
  type BeamCaptions,
  beamCaptionLayout,
  beamCaptions,
  beamLayout,
  downLayout,
  flatLayout,
  forwardLayout,
  paintBeam,
  paintDown,
  paintFlat,
  paintForward,
  paintWide,
  plateBox,
} from "./activetarget";
import { coverageView, paintScreen2d, paintScreenDs } from "./coverage";
import { CHAR_WIDTH, createFormatter, type Span, textWidth } from "./format";
import { equipment, num, parseSettings } from "./settings";
import { UI_DEFAULTS } from "./state";
import { combined, livePreset, namesOf, THICKNESS } from "./transducers";
import type { Ctx2D, RawFields, SavedValue, Surface, UnitSystem } from "./types";

// ---------------------------------------------------------------------------
// The input
// ---------------------------------------------------------------------------

const FONT_DATA = "'JetBrains Mono', ui-monospace, 'SFMono-Regular', Menlo, monospace";
const THEME = { "--font-data": FONT_DATA };

/** The depths and the ranges of the grid, in metres: 5 mm to the limit of the page, with the page's own values among them. */
const LENGTHS = [0.005, 1, 10, 10.5, 30, 100, 200, 305, 1000, 12000] as const;

/** The pictures' systems of units and the two locales whose text can differ in width. */
const SYSTEMS: readonly UnitSystem[] = ["metric", "imperial"];
const LOCALES = ["en-US", "sv-SE"] as const;

/** The fields of the page as it starts, for a depth and a range, with some changed. */
function fieldsOf(over: RawFields = {}): RawFields {
  const p = combined("lowrance", "");
  const l = livePreset("at2");
  const fields: Record<string, SavedValue> = {
    "img-p": "lowrance",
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
    dst: String(THICKNESS.dst),
    sso: String(p.edge),
    sst: String(THICKNESS.sst),
    ssalign: "inner",
    atw: String(l.w),
    att: String(l.t),
    z: "8",
    x: "2",
    zf: "6",
    y: "0",
    scrT: "20",
    fx: "15",
    fz: "5",
    fy: "1.5",
    sr: "20",
  };
  for (const [i, c] of p.cone.entries()) fields[`cone${i}`] = String(c.a);
  for (const [i, c] of p.down.entries()) fields[`down${i}`] = String(c.a);
  for (const [i, c] of p.side.entries()) fields[`side${i}`] = String(c.a);
  return { ...fields, ...over };
}

/** The number fields of the two sections' own. */
const LOCAL_NUMBERS = ["z", "x", "zf", "y", "scrT", "fx", "fz", "fy", "sr"] as const;

function inputOf(fields: RawFields, system: UnitSystem = "metric", locale = "en-US") {
  const local: Record<string, number | string> = {};
  for (const id of LOCAL_NUMBERS) {
    const text = fields[id];
    local[id] = num(typeof text === "string" ? text : undefined);
  }
  local["img-p"] = "lowrance";
  local["img-s"] = "";
  return {
    settings: parseSettings(fields, combined("lowrance", "")),
    eq: equipment(fields, livePreset("at2")),
    ui: { ...UI_DEFAULTS, sub: {} },
    names: namesOf("lowrance", "at2"),
    local,
    theme: { colours: THEME },
    fmt: createFormatter(locale, system),
  };
}

/** A length in metres as the text of a field in plain decimals. */
const text = (metres: number): string => String(metres);

// ---------------------------------------------------------------------------
// Boxes
// ---------------------------------------------------------------------------

/** A label's box: where it starts across and down, and its width and height. */
interface Box {
  readonly of: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** The pairs of boxes that share an area; boxes that touch share none. */
function overlapping(boxes: readonly Box[]): string[] {
  const found: string[] = [];
  for (const [i, a] of boxes.entries()) {
    for (const b of boxes.slice(i + 1)) {
      if (a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6) {
        if (a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6) found.push(`${a.of} | ${b.of}`);
      }
      if (found.length >= 3) return found;
    }
  }
  return found;
}

/**
 * The numbers and the labels in the figures' font that an html of an `svg`
 * writes, as boxes: a text of `n` characters at `font-size` `s` is `textWidth`
 * wide and `s` high, standing on its baseline `y`, from `x` or to it or about
 * it by its `text-anchor`. A caption or a word in the page's text font is not
 * a label of a scale and is not in them.
 */
function svgBoxes(html: string): Box[] {
  const found: Box[] = [];
  const pattern =
    /<text x="([^"]+)" y="([^"]+)"(?: text-anchor="(\w+)")? font-family="var\(--font-data\)" font-size="(\d+)"[^>]*>([^<]*)<\/text>/g;
  for (const [, x, y, anchor, size, content] of html.matchAll(pattern)) {
    const w = textWidth((content ?? "").length, Number(size));
    let from = Number(x);
    if (anchor === "end") from -= w;
    else if (anchor === "middle") from -= w / 2;
    found.push({
      of: content ?? "",
      x: from,
      y: Number(y) - Number(size),
      w,
      h: Number(size),
    });
  }
  return found;
}

/** The count of the numbers along the two axes of a graph. */
function axisCounts(html: string): { across: number; up: number } {
  const boxes = svgBoxes(html);
  return {
    across: boxes.filter((b) => b.y > 180).length,
    up: boxes.filter((b) => b.y <= 180).length,
  };
}

/** A recording canvas: its log, which measures a text as `textWidth` has it. */
function recordingSurface(width: number, height: number): { surface: Surface; log: unknown[][] } {
  const log: unknown[][] = [];
  const set: Record<string, unknown> = { font: "10px sans-serif" };
  const ctx = new Proxy({} as Ctx2D, {
    set(_target, property, value) {
      set[String(property)] = value;
      log.push([`=${String(property)}`, value]);
      return true;
    },
    get(_target, property) {
      const name = String(property);
      if (name in set) return set[name];
      return (...args: unknown[]) => {
        log.push([name, ...args]);
        if (name === "createImageData") {
          return {
            width: Number(args[0]),
            data: new Uint8ClampedArray(Number(args[0]) * Number(args[1]) * 4),
          };
        }
        if (name === "measureText") {
          const size = Number.parseFloat(String(set.font));
          return { width: textWidth(String(args[0]).length, size) };
        }
        return undefined;
      };
    },
  });
  const surface: Surface = {
    width,
    height,
    ctx,
    resize: () => {
      throw new Error("not resized here");
    },
  };
  return { surface, log };
}

/**
 * The plates a painter draws, as boxes: each `fillRect` under a fill that is a plate's, joined with
 * the text written on it (a text may be wider than its plate: a mark of four digits is).
 */
function plateBoxes(log: readonly unknown[][]): Box[] {
  const plates = new Set(["rgba(0,0,0,0.6)", "rgba(0,0,0,0.65)"]);
  const found: Box[] = [];
  let fill = "";
  const label = "";
  let align = "left";
  let size = 10;
  for (const entry of log) {
    if (entry[0] === "=fillStyle") fill = String(entry[1]);
    if (entry[0] === "=textAlign") align = String(entry[1]);
    if (entry[0] === "=font") size = Number.parseFloat(String(entry[1]));
    if (entry[0] === "fillRect" && plates.has(fill)) {
      const [, x, y, w, h] = entry as number[];
      found.push({ of: label, x: x ?? 0, y: y ?? 0, w: w ?? 0, h: h ?? 0 });
    }
    if (entry[0] === "fillText" && found.length > 0) {
      const last = found[found.length - 1];
      if (last && last.of === "") {
        const text = String(entry[1]);
        const width = textWidth(text.length, size);
        const at = Number(entry[2]);
        const from = align === "right" ? at - width : align === "center" ? at - width / 2 : at;
        const x = Math.min(last.x, from);
        found[found.length - 1] = {
          ...last,
          of: text,
          x,
          w: Math.max(last.x + last.w, from + width) - x,
        };
      }
    }
  }
  return found;
}

/** The boxes of a beam's captions: each starts at 4 across, "ahead →" ends 2 from the right edge. */
function captionBoxes(captions: BeamCaptions, width: number): Box[] {
  const box = (of: string, span: Span, x: number): Box => ({
    of,
    x,
    y: span[0],
    w: textWidth(of.length, 10),
    h: span[1] - span[0],
  });
  const aheadW = textWidth("ahead →".length, 10);
  return [
    box("side view", captions.side, 4),
    ...(captions.top ? [box("top view", captions.top, 4)] : []),
    box("ahead →", captions.ahead, width - 2 - aheadW),
  ];
}

/** The boxes of the numbers under a beam: each centred on its mark, in a font of `size`. */
function tickBoxes(marks: readonly { value: number; at: number }[], R: number, W: number): Box[] {
  const s = (W - 8) / (2 * R);
  return marks.map(({ value, at }) => {
    const w = textWidth(`${value}`.length, 10);
    return { of: `${value}`, x: 4 + (at + R) * s - w / 2, y: 0, w, h: 10 };
  });
}

// ---------------------------------------------------------------------------
// The width of a character
// ---------------------------------------------------------------------------

describe("the width of a character", () => {
  it("is the stated 0.604 em, over the widest monospaced font's 1233/2048 em and the 0.6031 em that Chromium measures for the widest label", () => {
    expect(CHAR_WIDTH).toBe(0.604);
    expect(CHAR_WIDTH).toBeGreaterThan(1233 / 2048);
    expect(textWidth(5, 11)).toBeCloseTo(5 * 0.604 * 11, 10);
  });
});

// ---------------------------------------------------------------------------
// 2D and DownScan
// ---------------------------------------------------------------------------

describe("the graphs of 2D and DownScan, at every depth", () => {
  const rows = LENGTHS.flatMap((d) =>
    SYSTEMS.flatMap((system) =>
      LOCALES.map((locale): [number, UnitSystem, string] => [d, system, locale]),
    ),
  );

  it.each(rows)(
    "write no two numbers over each other: a depth of %s m, %s, %s",
    (d, system, locale) => {
      const view = coverageView(
        inputOf(fieldsOf({ dep: text(d), zf: text(d / 2) }), system, locale),
      );
      for (const key of ["cov-graph", "off-graph", "cov-svg"]) {
        const html = view[key]?.html ?? "";
        expect(html).not.toBe("");
        expect(overlapping(svgBoxes(html))).toEqual([]);
      }
      const { across, up } = axisCounts(view["cov-graph"]?.html ?? "");
      expect(across).toBeGreaterThanOrEqual(2);
      expect(up).toBeGreaterThanOrEqual(2);
    },
  );
});

describe("the screens of 2D and DownScan, at every depth", () => {
  const rows = LENGTHS.flatMap((d) => SYSTEMS.map((system): [number, UnitSystem] => [d, system]));
  const fish: [string, RawFields][] = [
    ["a fish under the boat", { y: "0" }],
    ["a fish outside the beam", { y: "1000" }],
    ["no fish", { zf: "0" }],
  ];

  it.each(rows)("draw no two plates over each other: a depth of %s m, %s", (d, system) => {
    for (const [what, over] of fish) {
      const fields = fieldsOf({ dep: text(d), zf: text(d / 2), ...over });
      for (const paint of [paintScreen2d, paintScreenDs]) {
        const made = recordingSurface(360, 230);
        paint(made.surface, inputOf(fields, system));
        const boxes = plateBoxes(made.log);
        expect([what, boxes.length > 0]).toEqual([what, true]);
        expect([what, overlapping(boxes)]).toEqual([what, []]);
      }
    }
  });

  it.each(rows)(
    "draw no two plates over each other with the fish at a mark's depth: a depth of %s m, %s",
    (d, system) => {
      const base = fieldsOf({ dep: text(d), zf: text(d / 2), y: "1000" });
      for (const paint of [paintScreen2d, paintScreenDs]) {
        const first = recordingSurface(360, 230);
        paint(first.surface, inputOf(base, system));
        // The numbers of the marks written, and the shown depth of those of four digits or more.
        const wide = first.log
          .filter((entry) => entry[0] === "fillText" && /^\d{4,}$/.test(String(entry[1])))
          .map((entry) => Number(entry[1]))
          .slice(0, 6);
        for (const mark of wide) {
          const metres = system === "metric" ? mark : mark * 0.3048;
          if (!(metres < d)) continue;
          const made = recordingSurface(360, 230);
          paint(made.surface, inputOf({ ...base, zf: text(metres) }, system));
          expect([mark, overlapping(plateBoxes(made.log))]).toEqual([mark, []]);
        }
      }
    },
  );
});

// ---------------------------------------------------------------------------
// ActiveTarget
// ---------------------------------------------------------------------------

/** The sizes of the canvases of the Forward and the Down screen, as the page's markup has them. */
const SCREEN_SIZES = {
  forward: { width: 360, height: 260 },
  down: { width: 360, height: 230 },
} as const;
const BEAM_WIDTH = 240;

/** The fish of a picture, by where it is: all fish are inside the depth and the range. */
const FISH: readonly [string, (depth: number, range: number) => RawFields][] = [
  [
    "a fish on the aim line",
    (d, r) => ({ fx: text(r * 0.4), fz: text(0.5 + d * 0.4), fy: "0", sr: text(r / 2) }),
  ],
  [
    "a fish just above the bottom",
    (d, r) => ({ fx: text(r * 0.2), fz: text(0.5 + d * 0.97), fy: "0", sr: text(r / 2) }),
  ],
  [
    "a fish far to the side",
    (d, r) => ({ fx: text(r * 0.1), fz: text(0.5 + d * 0.3), fy: text(r * 0.3), sr: text(r / 2) }),
  ],
  [
    "a fish near the surface",
    (d, r) => ({ fx: text(r * 0.7), fz: text(0.5 + d * 0.05), fy: "0", sr: text(r / 2) }),
  ],
  ["a wrong fish", () => ({ fx: "-1" })],
];

describe("the screens and the beams of ActiveTarget, at every depth and range", () => {
  const rows = LENGTHS.flatMap((d) =>
    LENGTHS.flatMap((r) =>
      SYSTEMS.flatMap((system) =>
        LOCALES.map((locale): [number, number, UnitSystem, string] => [d, r, system, locale]),
      ),
    ),
  );

  it.each(rows)(
    "draw no two labels over each other: a depth of %s m, a range of %s m, %s, %s",
    (d, r, system, locale) => {
      for (const [what, fishAt] of FISH) {
        const input = inputOf(
          fieldsOf({ dep: text(d), atr: text(r), zt: text(0.5), ...fishAt(d, r) }),
          system,
          locale,
        );
        const plates = (
          layout: readonly { plate: Parameters<typeof plateBox>[0] | null }[],
          rest: (Parameters<typeof plateBox>[0] | null)[],
        ) =>
          [...layout.map((ring) => ring.plate), ...rest]
            .flatMap((plate) => (plate ? [plate] : []))
            .map((plate) => ({ of: plate.text, ...plateBox(plate) }));
        const forward = forwardLayout(SCREEN_SIZES.forward, input);
        const down = downLayout(SCREEN_SIZES.down, input);
        const flat = flatLayout(360, input, false);
        const wide = flatLayout(360, input, true);
        expect([
          what,
          forward && overlapping(plates(forward.rings, [forward.fish, forward.bottom])),
        ]).toEqual([what, []]);
        expect([
          what,
          down && overlapping(plates([], [down.fish, down.bottom, down.port, down.starboard])),
        ]).toEqual([what, []]);
        expect([what, flat && overlapping(plates(flat.rings, [flat.fish, flat.bottom]))]).toEqual([
          what,
          [],
        ]);
        expect([what, wide && overlapping(plates(wide.rings, [wide.fish, wide.bottom]))]).toEqual([
          what,
          [],
        ]);
      }
      const beam = beamLayout(
        BEAM_WIDTH,
        inputOf(fieldsOf({ dep: text(d), atr: text(r) }), system, locale),
      );
      expect(beam && overlapping(tickBoxes(beam, r, BEAM_WIDTH))).toEqual([]);
      const captions = beamCaptionLayout(
        BEAM_WIDTH,
        inputOf(fieldsOf({ dep: text(d), atr: text(r) }), system, locale),
      );
      expect(captions && overlapping(captionBoxes(captions, BEAM_WIDTH))).toEqual([]);
    },
  );

  it("keeps rings, and some labels, at every range: no picture is thinned to nothing", () => {
    // A range under 5 m (the least step of the rings) has no ring, as the earlier page has none.
    for (const r of LENGTHS.filter((range) => range >= 10)) {
      const input = inputOf(fieldsOf({ atr: text(r), dep: "10" }));
      const forward = forwardLayout(SCREEN_SIZES.forward, input);
      expect(forward?.rings.length).toBeGreaterThan(0);
      expect(beamLayout(BEAM_WIDTH, input)?.length).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("what the layouts say, against what the painters draw", () => {
  const sets: [string, RawFields][] = [
    ["the page as it starts", {}],
    ["a range of 305 m", { atr: "305", dep: "100" }],
    [
      "a range of 1,000 m, a fish near the bottom",
      { atr: "1000", dep: "200", fx: "100", fz: "190", fy: "0" },
    ],
  ];

  it.each(sets)(
    "draws the plates of the layouts, in their order, and no other: %s",
    (_what, over) => {
      const input = inputOf(fieldsOf(over));
      const texts = (log: readonly unknown[][]): string[] =>
        log.filter((e) => e[0] === "fillText").map((e) => String(e[1]));
      const painters = [
        [paintForward, 360, 260, forwardLayout(SCREEN_SIZES.forward, input)],
        [paintDown, 360, 230, downLayout(SCREEN_SIZES.down, input)],
      ] as const;
      for (const [paint, w, h, layout] of painters) {
        const made = recordingSurface(w, h);
        paint(made.surface, input);
        const drawn = texts(made.log);
        const wanted = [
          ...(layout && "rings" in layout ? layout.rings.map((ring) => ring.plate) : []),
          ...(layout && "port" in layout ? [layout.port, layout.starboard] : []),
          layout?.bottom,
          layout?.fish,
        ].flatMap((plate) => (plate ? [plate.text] : []));
        expect([...drawn].sort()).toEqual([...wanted].sort());
      }
      for (const [paint, wide] of [
        [paintFlat, false],
        [paintWide, true],
      ] as const) {
        const layout = flatLayout(360, input, wide);
        const made = recordingSurface(360, layout?.height ?? 0);
        paint(made.surface, input);
        const wanted = [
          ...(layout?.rings.map((ring) => ring.plate) ?? []),
          layout?.bottom,
          layout?.fish,
        ].flatMap((plate) => (plate ? [plate.text] : []));
        expect(texts(made.log).sort()).toEqual([...wanted].sort());
      }
    },
  );

  it("writes the section's texts as before: the view is not a label", () => {
    expect(activeTargetView(inputOf(fieldsOf()))["at-serr"]).toEqual({ text: "", hidden: true });
  });
});

// ---------------------------------------------------------------------------
// The ends of the rules: the least room that keeps the labels, and a little less
// ---------------------------------------------------------------------------

describe("the end values of the thinning", () => {
  /** The depth marks a screen of `height` writes: the texts of its marks, without "now" and the plates of the fish and the bottom. */
  const markTexts = (height: number): string[] => {
    const made = recordingSurface(360, height);
    paintScreen2d(made.surface, inputOf(fieldsOf({ dep: "305", zf: "150" })));
    return made.log
      .filter((entry) => entry[0] === "fillText" && /^\d+$/.test(String(entry[1])))
      .map((entry) => String(entry[1]));
  };

  it("the marks of a screen for 305 m stand 14 px apart, the height of a mark's plate, on a canvas 246 px high: the step of 25 stays", () => {
    // The range is 400 m, a metre is (246 - 22) / 400 px, and a step of 25 m is 14 px.
    const texts = markTexts(246);
    expect(texts.slice(0, 3)).toEqual(["25", "50", "75"]);
    expect(texts).toHaveLength(15);
  });

  it("the marks of the same screen on a canvas 245 px high would be 13.97 px apart: they thin to a step of 50", () => {
    const texts = markTexts(245);
    expect(texts).toEqual(["50", "100", "150", "200", "250", "300", "350"]);
  });

  it("the rings of the flat screen for 320 m stand 15 px apart, the height of a plate, on a canvas 464 px wide: the step of 20 stays", () => {
    const rings = flatLayout(464, inputOf(fieldsOf({ atr: "320", dep: "10" })), false)?.rings ?? [];
    expect(rings).toHaveLength(16);
    expect(rings.slice(0, 3).map((ring) => ring.value)).toEqual([20, 40, 60]);
    // Two rings that have their labels stand one plate's height apart: the least that the rule allows.
    const gaps = rings.flatMap((ring, i) => {
      const [a, b] = [ring.plate, rings[i + 1]?.plate];
      return a && b ? [Math.abs(plateBox(a).y - plateBox(b).y)] : [];
    });
    expect(gaps.length).toBeGreaterThan(0);
    for (const gap of gaps) expect(gap).toBeCloseTo(15, 9);
  });

  it("the rings of the same screen, one pixel narrower, are 14.98 px apart: they thin to the page's step of 100", () => {
    const rings = flatLayout(463, inputOf(fieldsOf({ atr: "320", dep: "10" })), false)?.rings ?? [];
    expect(rings.map((ring) => ring.value)).toEqual([100, 200, 300]);
  });

  it("the numbers under a beam of 100 m stand 21.2 px apart, over the 21.14 px of the half-widths of -100 and -80, on a beam 220 px wide: the step of 20 stays", () => {
    const input = inputOf(fieldsOf({ atr: "100", dep: "10" }));
    expect(beamLayout(220, input)?.map((mark) => mark.value)).toEqual([
      -100, -80, -60, -40, -20, 0, 20, 40, 60, 80, 100,
    ]);
    expect(beamLayout(219, input)?.map((mark) => mark.value)).toEqual([-100, 0, 100]);
  });

  it("the beam painter writes the numbers the layout has", () => {
    const input = inputOf(fieldsOf({ atr: "100", dep: "10" }));
    for (const mode of ["F", "D", "S"] as const) {
      const made = recordingSurface(219, 100);
      const surface = { ...made.surface, resize: () => made.surface.ctx };
      paintBeam(mode, surface, { ...input, theme: { colours: THEME } });
      const numbers = made.log
        .filter((entry) => entry[0] === "fillText" && /^-?\d+$/.test(String(entry[1])))
        .map((entry) => Number(entry[1]));
      expect(numbers).toEqual(beamLayout(219, input)?.map((mark) => mark.value));
    }
  });
});

describe("the order of the plates of a screen: the fish's text first, the bottom's after it, the rings last", () => {
  const share = (a: Parameters<typeof plateBox>[0], b: Parameters<typeof plateBox>[0]): boolean => {
    const p = plateBox(a);
    const q = plateBox(b);
    return p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
  };
  const near = (over: RawFields) => inputOf(fieldsOf({ dep: "10", atr: "30", ...over }));

  it("Forward: a fish at the bottom keeps its text and the bottom's text is not written", () => {
    const layout = forwardLayout(SCREEN_SIZES.forward, near({ fx: "20", fz: "9.5", fy: "0" }));
    expect(layout?.fish?.text).toBe("fish 20.0 m ahead, 9.5 m deep");
    expect(layout?.bottom).toBeNull();
  });

  it("Forward: a fish over a ring keeps its text, and the ring is drawn without its label", () => {
    const layout = forwardLayout(SCREEN_SIZES.forward, near({ fx: "0", fz: "2", fy: "0" }));
    expect(layout?.fish?.text).toBe("fish 0.00 m ahead, 2.0 m deep");
    const bare = layout?.rings.filter((ring) => ring.plate === null) ?? [];
    expect(bare).toHaveLength(2);
    for (const ring of layout?.rings ?? []) expect(typeof ring.value).toBe("number");
  });

  it("Down: a fish at the bottom's text keeps its own, the sides stay, and the bottom's is not written", () => {
    const layout = downLayout(SCREEN_SIZES.down, near({ fx: "0", fz: "9", fy: "0" }));
    expect(layout?.fish).not.toBeNull();
    expect(layout?.bottom).toBeNull();
    expect(layout?.port).not.toBeNull();
    expect(layout?.starboard).not.toBeNull();
  });

  it("Flat: a fish over the bottom's text keeps its own, and the rings it covers lose their labels", () => {
    const flat = flatLayout(360, near({ fx: "20", fz: "5", fy: "0" }), false);
    expect(flat?.fish).not.toBeNull();
    expect(flat?.bottom).toBeNull();
    const over = flatLayout(360, near({ fx: "5", fz: "2", fy: "0" }), false);
    const fish = over?.fish;
    const bare = over?.rings.filter((ring) => ring.plate === null) ?? [];
    expect(bare).toHaveLength(1);
    expect(fish).toBeTruthy();
  });

  it("every plate that is not written was over a plate that is (a plate is never dropped for nothing)", () => {
    // A ring whose plate is not written, if it were, would stand over the fish's or the bottom's.
    const cases: [number, number, number][] = [
      [0, 2, 0],
      [5, 2, 0],
      [0, 5, 0],
    ];
    for (const [fx, fz, fy] of cases) {
      const input = near({ fx: String(fx), fz: String(fz), fy: String(fy) });
      const layout = forwardLayout(SCREEN_SIZES.forward, input);
      const kept = [layout?.fish, layout?.bottom].flatMap((plate) => (plate ? [plate] : []));
      const shown = layout?.rings.flatMap((ring) => (ring.plate ? [ring.plate] : [])) ?? [];
      for (const a of shown) for (const b of kept) expect(share(a, b)).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// The captions of a beam, and the marks of four digits
// ---------------------------------------------------------------------------

describe("the captions of a beam", () => {
  const texts = (log: readonly unknown[][]): string[] =>
    log.filter((e) => e[0] === "fillText").map((e) => String(e[1]));
  const drawn = (mode: "F" | "D" | "S" | "W", fields: RawFields): string[] => {
    const made = recordingSurface(BEAM_WIDTH, 100);
    const surface = { ...made.surface, resize: () => made.surface.ctx };
    paintBeam(mode, surface, { ...inputOf(fieldsOf(fields)), theme: { colours: THEME } });
    return texts(made.log);
  };

  it("stand 4 under the view from the side: touching is allowed, one pixel less is an overlap and the second caption goes", () => {
    expect(beamCaptions(6).top).toEqual([10, 20]);
    expect(beamCaptions(5).top).toBeNull();
    expect(beamCaptions(5).side).toEqual([0, 10]);
    expect(beamCaptions(5).ahead).toEqual([9, 19]);
    expect(beamCaptions(40).top).toEqual([44, 54]);
  });

  // The pictures that are flat: a depth of 5 mm with a range of 305 m, 0.5 m with 640 m, 33 m with 12,000 m.
  const flat: [string, RawFields][] = [
    ["5 mm and 305 m", { dep: "0.005", atr: "305", zt: "0.001" }],
    ["0.5 m and 640 m", { dep: "0.5", atr: "640", zt: "0.1" }],
    ["33 m and 12,000 m", { dep: "33", atr: "12000", zt: "0.5" }],
  ];
  it.each(flat)(
    "a flat beam, %s: its picture is drawn with 'side view' and without 'top view'",
    (_what, fields) => {
      const captions = beamCaptionLayout(BEAM_WIDTH, inputOf(fieldsOf(fields)));
      expect(captions?.top).toBeNull();
      for (const mode of ["F", "D", "S", "W"] as const) {
        const written = drawn(mode, fields);
        expect(written).toContain("side view");
        expect(written).not.toContain("top view");
        expect(written).toContain("ahead →");
      }
      expect(captions && overlapping(captionBoxes(captions, BEAM_WIDTH))).toEqual([]);
    },
  );

  it("an ordinary beam keeps both captions, as the layout says", () => {
    const captions = beamCaptionLayout(BEAM_WIDTH, inputOf(fieldsOf({})));
    expect(captions?.top).not.toBeNull();
    for (const mode of ["F", "D", "S", "W"] as const) {
      expect(drawn(mode, {})).toEqual(expect.arrayContaining(["side view", "top view"]));
    }
  });

  // The picture of a beam 240 wide, a range of 0.5 m, a depth of 10 m, the transducer 0.5 m down and
  // a slice of 18 degrees, at 232 pixels to a metre. Only the Forward view from above is wider than
  // the range, so only the Forward picture is higher, and only where the whole frame is over the most
  // a picture is high (1,064 at 240) is a frame cut by mode.
  //  - The others: the view from the side is the 0.5 m of the range with 0.5 m above the transducer
  //    and 1.5 m under the beam, 3 m or 696 pixels, and 4 more: 700. The view from above is 236
  //    (the range both ways, 232, and 4), so the picture is 700 + 22 + 236 + 16 = 974, under the
  //    most: the whole frame stays, and the second caption stands 4 under 700.
  //  - Forward: the view from above has the 2 m to each side, 464 pixels and 4 more, so the
  //    whole picture is 1,670 and is cut. The water above the transducer keeps its 1 m (232 pixels,
  //    for it is cut only at 240 pixels times the factor, which is over 1), the 1.5 m under the
  //    beam and the 2 m to the side are cut at 180 and 240 pixels times a factor g, and the
  //    greatest g that keeps the picture within 1,064 is where the sum of the two views, rounded
  //    up, reaches 1,064 - 42: ceil(348 + 180 g) + ceil(480 g) = 1,018, which is g = 487/480
  //    (531 + 487). The view from the side is then 531 + 4 = 535 high.
  const CUT = { dep: "10", atr: "0.5", zt: "0.5", att: "18" };

  it("the layout is that of the Side beam by default, and its second caption stands 4 under a view from the side of 700", () => {
    const captions = beamCaptionLayout(BEAM_WIDTH, inputOf(fieldsOf(CUT)));
    expect(captions?.side).toEqual([0, 10]);
    expect(captions?.top).toEqual([704, 714]);
    expect(captions?.ahead).toEqual([704, 714]);
  });

  it.each([
    ["S", [704, 714]],
    ["D", [704, 714]],
    ["W", [704, 714]],
    ["F", [539, 549]],
  ] as const)(
    "a frame that is cut is cut by the mode asked for: %s puts the second caption at %j",
    (mode, row) => {
      const captions = beamCaptionLayout(BEAM_WIDTH, inputOf(fieldsOf(CUT)), mode);
      expect(captions?.side).toEqual([0, 10]);
      expect(captions?.top).toEqual(row);
      expect(captions?.ahead).toEqual(row);
    },
  );

  it("the mode changes nothing where the whole frame is no higher than the most", () => {
    const input = inputOf(fieldsOf({}));
    const standard = beamCaptionLayout(BEAM_WIDTH, input);
    expect(standard?.top).not.toBeNull();
    for (const mode of ["F", "D", "S", "W"] as const) {
      expect(beamCaptionLayout(BEAM_WIDTH, input, mode)).toEqual(standard);
    }
  });

  it.each(["F", "D", "S", "W"] as const)(
    "the layout for %s is where the painter of that mode writes 'top view': on the line of its bottom edge",
    (mode) => {
      const made = recordingSurface(BEAM_WIDTH, 100);
      const surface = { ...made.surface, resize: () => made.surface.ctx };
      const input = inputOf(fieldsOf(CUT));
      paintBeam(mode, surface, { ...input, theme: { colours: THEME } });
      const top = beamCaptionLayout(BEAM_WIDTH, input, mode)?.top;
      const written = made.log.find((e) => e[0] === "fillText" && e[1] === "top view");
      expect(top).toEqual(mode === "F" ? [539, 549] : [704, 714]);
      expect(written?.[3]).toBe(top?.[1]);
    },
  );
});

describe("the marks of four digits on a screen", () => {
  it("a fish outside the beam at the depth of a mark of four digits keeps its text, and the mark keeps its line and loses its number", () => {
    const fields = fieldsOf({ dep: "1500", zf: "1400", y: "5000" });
    for (const paint of [paintScreen2d, paintScreenDs]) {
      const made = recordingSurface(360, 230);
      paint(made.surface, inputOf(fields));
      const written = made.log.filter((e) => e[0] === "fillText").map((e) => String(e[1]));
      expect(written).toContain("fish outside the beam");
      expect(written).toContain("1200");
      expect(written).not.toContain("1400");
      expect(overlapping(plateBoxes(made.log))).toEqual([]);
      // The line of the mark at 1400 m is still drawn.
      const lines = made.log.filter((e) => e[0] === "lineTo" && e[1] === 334).length;
      expect(lines).toBeGreaterThan(written.filter((t) => /^\d+$/.test(t)).length);
    }
  });

  it("a mark of three digits at the fish's depth keeps its number: its box is its plate, clear of the fish's text", () => {
    const made = recordingSurface(360, 230);
    paintScreen2d(made.surface, inputOf(fieldsOf({ dep: "500", zf: "400", y: "5000" })));
    const written = made.log.filter((e) => e[0] === "fillText").map((e) => String(e[1]));
    expect(written).toEqual(expect.arrayContaining(["fish outside the beam", "400"]));
    expect(overlapping(plateBoxes(made.log))).toEqual([]);
  });
});
