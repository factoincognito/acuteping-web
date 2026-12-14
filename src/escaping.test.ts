/**
 * Every text the page puts into html is escaped. A name, a label, a note or a
 * source text that holds one of the characters html reads (`<`, `>`, `&`, `"`
 * or `'`) is written as a text, never as markup. The page's own texts hold
 * none of `<`, `>` and `&` (the last tests read every one of them), so for
 * them the escaping changes nothing a visitor reads or the html a view returns.
 */
import { chipGroups, drawnLegend } from "./chips";
import { createFormatter, escAttr, escText } from "./format";
import { helpPicture } from "./help";
import { IMG, LIVE } from "./presets";
import { parseSettings } from "./settings";
import { CONF, IMG_RATED, LIVE_RATED, SRC } from "./sources";
import {
  anglesView,
  combined,
  liveAnglesView,
  livePreset,
  liveView,
  primaryView,
  secondaryView,
  TRANSDUCERS,
} from "./transducers";
import type { Cone, Equipment, LivePreset, Preset, RawFields } from "./types";

// The project's TypeScript does not load the Node types (tsconfig `types`), so the two things
// this test needs from Node are described here.
declare const __dirname: string;
interface FileSystem {
  readdirSync(path: string): string[];
  readFileSync(path: string, encoding: "utf8"): string;
}
const { readdirSync, readFileSync } = jest.requireActual<FileSystem>("node:fs");

/** A text with all five characters, and an element that would show if it were written as markup. */
const HOSTILE = `<u data-x="1">&amp; it's</u>`;
/** What an element's text reads as, when the text is written escaped. */
const AS_TEXT = `&lt;u data-x="1"&gt;&amp;amp; it's&lt;/u&gt;`;
/** What an attribute's value reads as. */
const AS_VALUE = `&lt;u data-x=&quot;1&quot;&gt;&amp;amp; it's&lt;/u&gt;`;

/** Nothing a view returns holds the element `HOSTILE` stands for. */
const noElement = (html: string): void => {
  expect(html).not.toContain("<u");
};

describe("escText and escAttr", () => {
  it("escape the three characters of a text, and a double quote in a value, in this order", () => {
    expect(escText(`&<>"'`)).toBe(`&amp;&lt;&gt;"'`);
    expect(escAttr(`&<>"'`)).toBe(`&amp;&lt;&gt;&quot;'`);
    expect(escText("&amp;")).toBe("&amp;amp;");
    expect(escAttr(HOSTILE)).toBe(AS_VALUE);
    expect(escText(HOSTILE)).toBe(AS_TEXT);
  });

  it("write a value that is no text as its text", () => {
    expect(escText(5)).toBe("5");
    expect(escAttr(undefined)).toBe("undefined");
    expect(escAttr(-0.5)).toBe("-0.5");
  });

  it("leave a single quote: no module of the page writes an attribute in single quotes", () => {
    const sources = readdirSync(__dirname).filter(
      (name) => name.endsWith(".ts") && !name.endsWith(".test.ts"),
    );
    expect(sources.length).toBeGreaterThan(20);
    for (const name of sources) {
      const text = readFileSync(`${__dirname}/${name}`, "utf8");
      // An attribute written in single quotes: a name, `=` and a quote in a string of html.
      expect([name, text.match(/[ "][a-zA-Z][a-zA-Z-]*='/g)]).toEqual([name, null]);
    }
  });
});

/** Takes a property of a preset away for the length of a test and gives it back. */
const labelled = <T extends object, K extends keyof T>(o: T, key: K, value: T[K]): void => {
  jest.replaceProperty(o, key, value);
};

describe("the lists of transducers", () => {
  afterEach(() => jest.restoreAllMocks());

  it("write a label as a text and a key as a value", () => {
    const key = `k"<u>&'`;
    const preset = { ...TRANSDUCERS.lowrance, label: HOSTILE };
    Object.defineProperty(TRANSDUCERS, key, {
      value: preset,
      enumerable: true,
      configurable: true,
    });
    try {
      const html = primaryView()["img-p"]?.html ?? "";
      noElement(html);
      expect(html).toContain(`<option value="k&quot;&lt;u&gt;&amp;'">${AS_TEXT}</option>`);
    } finally {
      Reflect.deleteProperty(TRANSDUCERS, key);
    }
  });

  it("write the label of a second transducer as a text", () => {
    labelled(TRANSDUCERS.lowrance_nose, "label", HOSTILE);
    const html = secondaryView("lowrance", "")["img-s"]?.html ?? "";
    noElement(html);
    expect(html).toContain(`<option value="lowrance_nose">${AS_TEXT}</option>`);
  });

  it("write the label of a live sonar as a text", () => {
    labelled(livePreset("at2"), "label", HOSTILE);
    const html = liveView("lowrance", "at2")["live-p"]?.html ?? "";
    noElement(html);
    expect(html).toContain(`<option value="at2">${AS_TEXT}</option>`);
  });
});

/** A frequency with a hostile name, frequency and source. */
const cone = (a: number): Cone => ({ f: HOSTILE, n: HOSTILE, a, src: HOSTILE, c: 3, s: "" });

describe("the angle rows of a transducer", () => {
  const preset: Preset = {
    label: HOSTILE,
    names: { side: HOSTILE, down: HOSTILE },
    note: HOSTILE,
    cone: [cone(20)],
    down: [cone(30)],
    side: [cone(40)],
    edge: 10,
    edgeSrc: HOSTILE,
  };
  const html = anglesView(preset, "inner")["ang-img"]?.html ?? "";

  it("write the note, the names, the labels and the sources as texts", () => {
    noElement(html);
    expect(html).toContain(`<p class="hint" style="color:var(--fg)">${AS_TEXT}</p>`);
    expect(html).toContain(`<h3>${AS_TEXT}</h3>`);
    expect(html).toContain(`<h3>${AS_TEXT}, each side</h3>`);
    expect(html).toContain(`<label for="cone0">${AS_TEXT}, ${AS_TEXT}</label>`);
    expect(html).toContain(`<label for="down0">${AS_TEXT}, fan side to side</label>`);
    expect(html).toContain(`<label for="side0">${AS_TEXT}, fan width</label>`);
    expect(html).toContain(`data-src="cone0">${AS_TEXT} · confidence 3/5</p>`);
    expect(html).toContain(`data-src="sso">${AS_TEXT} · confidence 1/5</p>`);
  });

  it("write the live sonar's name and sources as texts", () => {
    const live: LivePreset = {
      ...livePreset("at2"),
      names: { live: HOSTILE, flat: HOSTILE, wide: HOSTILE },
      srcW: HOSTILE,
      srcT: HOSTILE,
    };
    const liveHtml = liveAnglesView(live)["ang-live"]?.html ?? "";
    noElement(liveHtml);
    expect(liveHtml).toContain(`<h3>${AS_TEXT}</h3>`);
    expect(liveHtml).toContain(`data-src="atw">${AS_TEXT}`);
    expect(liveHtml).toContain(`data-src="att">${AS_TEXT}`);
  });
});

describe("the chips and the legend", () => {
  const beam = (id: string, eq: string, name: string) => ({
    id,
    eq,
    name,
    col: "red",
    dash: null,
  });
  const names = { side: HOSTILE, down: "Down", live: "Live" };

  it("write a beam's name and a group's heading as texts", () => {
    const groups = chipGroups(
      names,
      [beam("side0", "ss", `${HOSTILE} one`), beam("down0", "ds", HOSTILE)],
      { side0: true },
    );
    const html = JSON.stringify(groups);
    expect(groups.map((g) => g.heading)).toEqual([AS_TEXT, "Down"]);
    expect(groups[0]?.items[0]?.html).toContain(`<span>one</span>`);
    expect(groups[1]?.items[0]?.html).toContain(`<span>${AS_TEXT}</span>`);
    expect(html).not.toContain("<u");
  });

  it("write a beam's name in the chip as a text where it does not start with its group's name", () => {
    const [group] = chipGroups(names, [beam("side0", "ss", HOSTILE)], {});
    expect(group?.items[0]?.html).toContain(`<span>${AS_TEXT}</span>`);
  });

  it("write the names of the beams shown in the legend as texts", () => {
    const eq: Equipment = { ss: true, ds: true, d2: true, at: true } as unknown as Equipment;
    const beams = [beam("side0", "ss", HOSTILE)];
    const legend = drawnLegend(beams, beams, eq);
    noElement(legend.html);
    expect(legend.html).toContain(`</span>${AS_TEXT}</span>`);
  });
});

describe("the help pictures", () => {
  const fields: RawFields = {
    "img-p": "lowrance",
    "img-s": "",
    "live-p": "at2",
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
  const input = {
    settings: parseSettings(fields, combined("lowrance", "")),
    names: { side: "Side", down: "Down", flat: HOSTILE },
    local: {},
    fmt: createFormatter("en-US"),
  };

  it.each([
    ["atsb", `from the side, ${AS_TEXT} aimed ahead`],
    ["at-n", `from above, ${AS_TEXT} view, boat heading up`],
    ["atw", `it stands on edge, in ${AS_TEXT} it lies flat`],
  ])("write the name of the flat transducer in the picture of %s as a text", (key, text) => {
    const picture = helpPicture(key, key, input) ?? "";
    noElement(picture);
    expect(picture).toContain(text);
  });
});

/** Every string of a registry, with the path to it. */
function strings(value: unknown, path: string, out: [string, string][] = []): [string, string][] {
  if (typeof value === "string") out.push([path, value]);
  else if (value !== null && typeof value === "object")
    for (const [key, inner] of Object.entries(value)) strings(inner, `${path}.${key}`, out);
  return out;
}

describe("the page's own texts", () => {
  const own = [
    ...strings(IMG, "IMG"),
    ...strings(LIVE, "LIVE"),
    ...strings(IMG_RATED, "IMG_RATED"),
    ...strings(LIVE_RATED, "LIVE_RATED"),
    ...strings(SRC, "SRC"),
    ...strings(CONF, "CONF"),
  ];

  it("hold no <, > or & in any label, name, note, source text or address", () => {
    expect(own.length).toBeGreaterThan(500);
    expect(own.filter(([, text]) => /[<>&]/.test(text))).toEqual([]);
  });

  it("are written unchanged by escText, and by escAttr where they hold no double quote", () => {
    for (const [path, text] of own) {
      expect([path, escText(text)]).toEqual([path, text]);
      if (!text.includes('"')) expect([path, escAttr(text)]).toEqual([path, text]);
    }
  });

  it("hold a double quote only in a source text, which an element's text writes as it is", () => {
    const quoted = own.filter(([, text]) => text.includes('"')).map(([path]) => path);
    expect(quoted.filter((path) => !/\.src$/.test(path))).toEqual([]);
  });
});
