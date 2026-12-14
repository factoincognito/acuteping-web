/**
 * The texts that the lists of the compared views and the confidence pips put into html are
 * escaped by the helper that fits their place: a beam's name as the text of a result list, the
 * scale's words as the text of an element and as the value of a title. A text that holds
 * `<`, `>`, `&`, `"` or `'` is written as a text, never as markup; the page's own texts hold no
 * `<`, `>` or `&`, so for them the html is what it was.
 */
import { behindView, footprintView, sideView } from "./beams";
import { dataView, pips } from "./datacards";
import { createFormatter, escAttr, escText } from "./format";
import { equipment, parseSettings } from "./settings";
import { CONF } from "./sources";
import { anglesView, combined, livePreset, namesOf, TRANSDUCERS } from "./transducers";
import type { RawFields, SectionView, Settings } from "./types";

/** A text with all five characters, and an element that would show if it were written as markup. */
const HOSTILE = `<u data-x="1">&amp; it's</u>`;
/** What an element's text reads as, when the text is written escaped. */
const AS_TEXT = `&lt;u data-x="1"&gt;&amp;amp; it's&lt;/u&gt;`;
/** What an attribute's value reads as. */
const AS_VALUE = `&lt;u data-x=&quot;1&quot;&gt;&amp;amp; it's&lt;/u&gt;`;

const fields: RawFields = {
  "img-p": "lowrance",
  "img-s": "lowrance_nose",
  "live-p": "at2",
  "eq-ss": true,
  "eq-2d": true,
  "eq-ds": true,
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
  sso: "10",
  sst: "2",
  atw: "135",
  att: "18",
};

const settings: Settings = parseSettings(fields, combined("lowrance", "lowrance_nose"));
const eq = equipment(fields, livePreset("at2"));
const fmt = createFormatter("en-US");

/** Every beam the page lists is ticked. */
const behind: Record<string, boolean> = Object.fromEntries(
  [
    "side0",
    "side1",
    "side2",
    "cone0",
    "cone1",
    "down0",
    "down1",
    "down2",
    "live",
    "livel",
    "livef",
    "lives",
    "livew",
  ].map((id) => [id, true]),
);

/** The input of the three views, with the names of the sonars and the 2D cones given. */
function inputOf(name: string, cone: Partial<Settings["cone"][number]> = {}) {
  const odd: Settings = {
    ...settings,
    cone: settings.cone.map((c) => ({ ...c, ...cone })),
  };
  return {
    settings: odd,
    eq,
    ui: { behind },
    names: { side: name, down: name, live: name, flat: name, wide: name },
    local: {},
    fmt,
  };
}

/** The terms of the result list of an element, as written. */
function terms(view: SectionView, key: string): string[] {
  const html = view[key]?.html ?? "";
  return [...html.matchAll(/<dt>(.*?)<\/dt>/g)].map(([, term]) => String(term));
}

const VIEWS = [
  ["the footprints", footprintView, "fp-res"],
  ["the view from behind", behindView, "allb-res"],
  ["the view from the side", sideView, "side-res"],
] as const;

describe.each(VIEWS)("the result list of %s", (_title, view, key) => {
  it("writes a beam's name as a text, for a name of every kind of beam", () => {
    const input = inputOf(HOSTILE, { n: HOSTILE, f: HOSTILE });
    const html = view(input)[key]?.html ?? "";
    expect(html).not.toContain("<u");
    const list = terms(view(input), key);
    expect(list.length).toBeGreaterThan(5);
    for (const term of list) expect(term).toContain(AS_TEXT);
  });

  it("writes the names of the page's own beams as it did", () => {
    const list = terms(view(inputOf("A name")), key);
    expect(list.length).toBeGreaterThan(5);
    for (const term of list) expect(term).toMatch(/^(A name|2D [^<>&]*)/);
    expect(list.join("")).not.toMatch(/&amp;|&lt;|&gt;/);
  });

  it("writes the names of the sonars that an element's text writes with a quote as they are", () => {
    const list = terms(view(inputOf(`5" '4'`, { n: `5" '4'`, f: `5" '4'` })), key);
    expect(list.length).toBeGreaterThan(5);
    expect(list.filter((term) => !term.includes(`5" '4'`))).toEqual([]);
  });
});

describe("the confidence pips", () => {
  afterEach(() => jest.restoreAllMocks());

  it("write the scale's words in the title as the value of an attribute", () => {
    jest.replaceProperty(CONF, 3, HOSTILE);
    const html = pips(3);
    expect(html).not.toContain("<u");
    expect(html).toContain(`title="Confidence 3 of 5: ${AS_VALUE}"`);
    expect(html).toContain("<b>3/5</b>");
  });

  it("write the scale's words in the list of levels as the text of an element", () => {
    jest.replaceProperty(CONF, 2, HOSTILE);
    const view = dataView({ fmt, local: {} });
    const scale = view["cf-scale"]?.html ?? "";
    expect(scale).not.toContain("<u");
    expect(scale).toContain(`margin-left:12px">${AS_TEXT}</dd>`);
    expect(scale).toContain(`title="Confidence 2 of 5: ${AS_VALUE}"`);
  });

  it("write the words of the scale that the page has, a single quote included, as they are", () => {
    const view = dataView({ fmt, local: {} });
    const scale = view["cf-scale"]?.html ?? "";
    expect(scale).toContain(`margin-left:12px">${CONF[2]}</dd>`);
    expect(CONF[2]).toContain("can't");
    expect(escText(CONF[2])).toBe(CONF[2]);
    expect(escAttr(CONF[2])).toBe(CONF[2]);
    expect(pips(2)).toContain(`title="Confidence 2 of 5: ${CONF[2]}"`);
  });

  it("write the number of a level as its digit", () => {
    for (const c of [1, 2, 3, 4, 5] as const) expect(pips(c)).toContain(`<b>${c}/5</b>`);
  });
});

/**
 * The input of the view from behind with side fans that have an angle, and the depth and ranges
 * given: the page's own presets leave the angle of a side fan empty and reach the bottom with
 * every other beam, so those rows are written only with these settings.
 */
function behindInput(over: Partial<Settings>, range?: number, name = HOSTILE) {
  const input = inputOf(name, { n: name, f: name });
  const spread = <T extends { r?: number }>(list: readonly T[]) =>
    list.map((c) => (range === undefined ? c : { ...c, r: range }));
  return {
    ...input,
    settings: {
      ...input.settings,
      swmax: 30,
      side: input.settings.side.map((c) => ({ ...c, a: 30 })),
      cone: spread(input.settings.cone),
      down: spread(input.settings.down),
      ...over,
    },
  };
}

describe("the rows of the view from behind that the page's own settings do not write", () => {
  /** The rows of the list, each as its term and its value. */
  const rowsOf = (input: ReturnType<typeof behindInput>): [string, string][] => {
    const html = behindView(input)["allb-res"]?.html ?? "";
    expect(html).not.toContain("<u");
    return [...html.matchAll(/<div><dt>(.*?)<\/dt><dd>(.*?)<\/dd><\/div>/g)].map(
      ([, term, value]): [string, string] => [String(term), String(value)],
    );
  };

  /** The rows whose value says what a kind of row says, which must exist and hold the name as a text. */
  const expectKind = (
    rows: readonly [string, string][],
    kind: (term: string, value: string) => boolean,
    least: number,
  ): void => {
    const found = rows.filter(([term, value]) => kind(term, value));
    expect(found.length).toBeGreaterThanOrEqual(least);
    for (const [term] of found) expect(term).toContain(AS_TEXT);
  };

  const shallow = behindInput({ dep: 10 }, 5);
  const deep = behindInput({ dep: 500 });

  it("write the name of a side fan with a strip of bottom as a text", () => {
    expectKind(rowsOf(shallow), (_t, value) => value.includes(" of bottom: from "), 3);
  });

  it("write the name of a cone or a fan that does not reach the bottom as a text", () => {
    expectKind(rowsOf(shallow), (_t, value) => value.startsWith("max depth 5 m · doesn't"), 5);
  });

  it("write the name of a side fan that does not reach the bottom as a text", () => {
    expectKind(rowsOf(deep), (_t, value) => value.startsWith("range 40 m · doesn't"), 3);
  });

  it("write the name of a live sonar's mode that does not reach the bottom as a text", () => {
    expectKind(
      rowsOf(deep),
      (term, value) => value.startsWith("range 30 m · doesn't") && !term.includes("Down, fan"),
      3,
    );
  });

  it("write the names of those rows as they are for ordinary names", () => {
    for (const [dep, range] of [
      [10, 5],
      [500, undefined],
    ] as const) {
      const rows = rowsOf(behindInput({ dep }, range, "A name"));
      expect(rows.length).toBeGreaterThan(10);
      expect(rows.filter(([term]) => !term.includes("A name"))).toEqual([]);
      expect(rows.map(([term]) => term)).toContain("A name 455 kHz CHIRP (transom HD)");
    }
  });
});

describe("the texts of the page that keep a quote in an element's text", () => {
  const presets = Object.values(TRANSDUCERS);

  it("write the eight notes with a single quote as they are", () => {
    const quoted = presets.filter((p) => p.note.includes("'"));
    expect(quoted).toHaveLength(8);
    for (const p of quoted) {
      expect(anglesView(p, "inner")["ang-img"]?.html).toContain(
        `<p class="hint" style="color:var(--fg)">${p.note}</p>`,
      );
    }
  });

  it("write the three source texts with a double quote as they are", () => {
    const cones = presets.flatMap((p) => [...p.cone, ...p.down, ...p.side]);
    const quoted = new Set(cones.map((c) => c.src).filter((src) => src.includes('"')));
    expect(cones.filter((c) => quoted.has(c.src))).toHaveLength(3);
    for (const p of presets) {
      const html = anglesView(p, "inner")["ang-img"]?.html ?? "";
      for (const c of [...p.cone, ...p.down, ...p.side])
        if (quoted.has(c.src)) expect(html).toContain(`>${c.src} · confidence `);
    }
  });

  it("write no name of a sonar differently from the helpers of the page", () => {
    const names = namesOf("lowrance", "at2");
    for (const text of [names.side, names.down, names.live, names.flat, names.wide])
      expect(escText(text)).toBe(text);
  });
});
