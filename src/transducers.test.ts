/**
 * The choice of transducers against the earlier page (legacy/src/p2.js, lines
 * 167 and 170 to 222), in two ways. The expected values of the first part were
 * printed by those lines themselves, run unchanged in Node against a stand-in
 * for the page's elements; a long text is held as its digest and its length.
 * The second part compares what the functions write with what the earlier page
 * wrote when it was recorded in a browser (`fixtures/legacy/`).
 */
import { asEarlier } from "./earlier-wording";
import { IMG, LIVE } from "./presets";
import { parseSettings } from "./settings";
import { LIVE_RATED } from "./sources";
import {
  alignOf,
  anglesView,
  combined,
  coneLabel,
  frequencyChoice,
  KEYS,
  liveAnglesView,
  livePreset,
  liveView,
  merged,
  nameFor,
  namesOf,
  namesView,
  primary,
  primaryView,
  secondary,
  secondaryView,
  THICKNESS,
  TRANSDUCERS,
} from "./transducers";
import type { Cone, ImagingPreset, Preset, SavedValue, SectionView, UiState } from "./types";

// The earlier page named the two Other presets "Other (Garmin or anything else: enter your own)"
// and "Other (enter your own)"; the real registry names them apart, and `presets.test.ts` pins
// those names. The earlier note said Garmin does not list ClearVü or SideVü beam angles; the real
// note says what Garmin publishes. The data below carries the earlier names and the earlier note.
jest.mock("./sources", () => {
  const real = jest.requireActual<typeof import("./sources")>("./sources");
  return {
    ...real,
    IMG_RATED: {
      ...real.IMG_RATED,
      other: {
        ...real.IMG_RATED.other,
        label: "Other (Garmin or anything else: enter your own)",
        note: "Example figures to replace with your transducer's. Garmin doesn't list ClearVü or SideVü beam angles on its product pages, as far as could be found.",
      },
    },
    LIVE_RATED: {
      ...real.LIVE_RATED,
      other: { ...real.LIVE_RATED.other, label: "Other (enter your own)" },
    },
  };
});

/** FNV-1a, 32 bit, over the UTF-8 bytes, as eight hex digits (the digest of fixtures/README.md). */
function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) {
    h = Math.imul(h ^ byte, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/**
 * A text of the page now as the expected values hold it, with three texts of the presets put back
 * as the earlier page wrote them (`earlier-wording.ts`): its digest and its length.
 */
const digest = (page: string): [string, number] => {
  const text = asEarlier(page);
  return [fnv1a(text), text.length];
};

/** A value as the lines below hold it: nothing for one that is not there. */
const shown = (v: number | string | undefined): string => (v === undefined ? "" : String(v));

/** One frequency as a line: name (`-`: none), frequency, angle, depth, the rating, and `sec` when a second transducer adds it. */
const coneLine = (c: Cone): string =>
  [
    c.n === undefined ? "-" : c.n,
    c.f,
    c.a,
    shown(c.r),
    shown(c.c),
    shown(c.s),
    shown(c.rc),
    shown(c.rs),
    c.sec ? "sec" : "",
  ].join("|");

/** A preset as the expected values hold it; the order of the keys is the order of the digest. */
const presetLines = (p: Preset) => ({
  label: p.label,
  names: p.names,
  note: digest(p.note),
  edge: p.edge,
  edgeSrc: p.edgeSrc,
  cone: p.cone.map(coneLine),
  down: p.down.map(coneLine),
  side: p.side.map(coneLine),
  keys: Object.keys(p).join(","),
});

/** The html a view writes to an element, or a text that equals nothing when it writes none. */
const htmlOf = (view: SectionView, key: string): string => view[key]?.html ?? `no html for ${key}`;

const IMAGING_KEYS = Object.keys(IMG);
const LIVE_KEYS = Object.keys(LIVE);
/** Every imaging key, no key, and a key that names nothing. */
const ANY_IMAGING = [...IMAGING_KEYS, "", "nope"];
const ANY_LIVE = [...LIVE_KEYS, "", "nope"];
const HUMMINBIRD = ["hb_xm9hw", "hb_xm14hw", "hb_xm14cmsi", "hb_xnt9hw150", "hb_xm920"];
const transducers: Readonly<Record<string, ImagingPreset>> = TRANSDUCERS;

/** The closing sentence of the note of two transducers with no frequency in common, and of two with one. */
const NOTE_ADDED = "Only the frequencies the second transducer adds are listed for it.";
const NOTE_SHARED =
  "Every frequency of the second transducer is listed for it, marked with its name. A frequency both transducers have is listed once for each, marked with the name of its transducer, with its own angle and range.";

describe("TRANSDUCERS: the imaging presets as the page offers them", () => {
  it("gives each its brand and its short name", () => {
    expect(
      Object.entries(transducers).map(([key, p]) => `${key} brand=${p.brand} short=${p.short}`),
    ).toEqual([
      "lowrance brand=lowrance short=transom HD",
      "lowrance_nose brand=lowrance short=nosecone",
      "hb_xm9hw brand=humminbird short=XM 9 HW",
      "hb_xm14hw brand=humminbird short=XM 14 HW",
      "hb_xm14cmsi brand=humminbird short=XM 14 CMSI",
      "hb_xnt9hw150 brand=humminbird short=XNT 9 HW",
      "hb_xm920 brand=humminbird short=XM 9 20",
      "other brand=other short=other",
    ]);
  });

  it("keeps everything a rated preset has", () => {
    for (const p of Object.values(transducers)) {
      expect(Object.keys(p)).toEqual([
        "label",
        "names",
        "note",
        "cone",
        "down",
        "side",
        "edge",
        "edgeSrc",
        "fc",
        "fs",
        "brand",
        "short",
      ]);
    }
    expect(presetLines(TRANSDUCERS.lowrance).cone).toEqual([
      "Medium CHIRP|83 kHz|50|305|2|ht1|5|aihd|",
      "High CHIRP|200 kHz|20|305|2|ht1|5|aihd|",
    ]);
  });
});

describe("THICKNESS: the fan thicknesses the page starts with", () => {
  it("is 3 degrees for down imaging and 2 for side imaging", () => {
    expect(THICKNESS).toEqual({ dst: 3, sst: 2 });
  });
});

describe("primaryView: the list of imaging transducers", () => {
  it("offers every preset, in order, by its label", () => {
    const html = htmlOf(primaryView(), "img-p");
    expect(digest(html)).toEqual(["b32bc4ad", 561]);
    expect(
      html.startsWith(
        '<option value="lowrance">Lowrance Active Imaging HD 3-in-1 (Medium/High)</option>',
      ),
    ).toBe(true);
    expect(
      html.endsWith(
        '<option value="other">Other (Garmin or anything else: enter your own)</option>',
      ),
    ).toBe(true);
    expect(Object.keys(primaryView())).toEqual(["img-p"]);
  });
});

/** The names that every object has: none is a key of the page's presets or of its names. */
const INHERITED = ["constructor", "toString", "__proto__", "hasOwnProperty", "valueOf"] as const;

describe("primary: the chosen imaging transducer", () => {
  it.each(IMAGING_KEYS)("is the preset of the key %s", (key) => {
    expect(primary(key)).toBe(transducers[key]);
  });

  it("is the first Lowrance preset when nothing, or nothing known, is chosen", () => {
    expect(primary("")).toBe(TRANSDUCERS.lowrance);
    expect(primary("nope")).toBe(TRANSDUCERS.lowrance);
  });

  it.each(INHERITED)(
    "is the first Lowrance preset for the name %s, which every object has",
    (key) => {
      expect(primary(key)).toBe(TRANSDUCERS.lowrance);
      expect(combined(key, "")).toBe(TRANSDUCERS.lowrance);
      expect(namesOf(key, "at2").side).toBe("SideScan");
    },
  );
});

describe("livePreset: the chosen live sonar", () => {
  const live: Readonly<Record<string, unknown>> = LIVE_RATED;

  it.each(LIVE_KEYS)("is the preset of the key %s", (key) => {
    expect(livePreset(key)).toBe(live[key]);
  });

  it("is ActiveTarget 2 when nothing, or nothing known, is chosen", () => {
    expect(livePreset("")).toBe(LIVE_RATED.at2);
    expect(livePreset("nope")).toBe(LIVE_RATED.at2);
  });

  it.each(INHERITED)("is ActiveTarget 2 for the name %s, which every object has", (key) => {
    expect(livePreset(key)).toBe(LIVE_RATED.at2);
    expect(namesOf("lowrance", key).live).toBe("ActiveTarget 2");
  });
});

describe("secondary: the second imaging transducer", () => {
  it("is the chosen preset itself", () => {
    expect(secondary("lowrance", "lowrance_nose")).toBe(TRANSDUCERS.lowrance_nose);
  });

  // Only a preset the list of second transducers offers is taken: another preset of the
  // first one's brand. The brand "other" has none, and with no or an unknown first transducer the
  // fallback (the first Lowrance preset) is the first one, so it is not its own second.
  const BRAND_OF: Readonly<Record<string, string[]>> = {
    lowrance: ["lowrance", "lowrance_nose"],
    lowrance_nose: ["lowrance", "lowrance_nose"],
    hb_xm9hw: HUMMINBIRD,
    hb_xm14hw: HUMMINBIRD,
    hb_xm14cmsi: HUMMINBIRD,
    hb_xnt9hw150: HUMMINBIRD,
    hb_xm920: HUMMINBIRD,
    other: [],
    "": ["lowrance", "lowrance_nose"],
    nope: ["lowrance", "lowrance_nose"],
  };
  // What the page calculates the first one as: the key itself, or the fallback.
  const asFirst = (first: string): string =>
    first in BRAND_OF && first !== "nope" && first !== "" ? first : "lowrance";

  it.each(ANY_IMAGING)(
    "with the first transducer %j: only another preset of its brand",
    (first) => {
      for (const second of ANY_IMAGING) {
        const taken = (BRAND_OF[first] ?? []).includes(second) && second !== asFirst(first);
        expect(secondary(first, second)).toBe(taken ? transducers[second] : null);
      }
    },
  );

  it.each([
    ["a Humminbird beside a Lowrance", "lowrance", "hb_xm9hw"],
    ["a Lowrance beside a Humminbird", "hb_xm9hw", "lowrance"],
    ["anything beside the brand other", "other", "lowrance"],
    ["the brand other beside a Lowrance", "lowrance", "other"],
    ["the fallback beside no first transducer", "", "lowrance"],
    ["the fallback beside an unknown first transducer", "nope", "lowrance"],
    ["the first transducer itself", "hb_xm9hw", "hb_xm9hw"],
  ])("takes no second transducer for %s", (_name, first, second) => {
    expect(secondary(first, second)).toBeNull();
  });

  it.each([
    ["no first transducer", ""],
    ["an unknown first transducer", "nope"],
  ])(
    "takes the nosecone as the second one of %s, as it does beside the fallback",
    (_name, first) => {
      expect(secondary(first, "lowrance_nose")).toBe(TRANSDUCERS.lowrance_nose);
      expect(combined(first, "lowrance").label).toBe(TRANSDUCERS.lowrance.label);
    },
  );
});

describe("secondaryView: the list of second transducers", () => {
  // first transducer, the presets offered, whether the field is hidden, digest and length of the html
  const expected: [string, string[], boolean, string, number][] = [
    ["lowrance", ["lowrance_nose"], false, "04e0dae2", 116],
    ["lowrance_nose", ["lowrance"], false, "e5da1e3b", 111],
    ["hb_xm9hw", ["hb_xm14hw", "hb_xm14cmsi", "hb_xnt9hw150", "hb_xm920"], false, "6c6dd146", 288],
    ["hb_xm14hw", ["hb_xm9hw", "hb_xm14cmsi", "hb_xnt9hw150", "hb_xm920"], false, "bd96d996", 286],
    ["hb_xm14cmsi", ["hb_xm9hw", "hb_xm14hw", "hb_xnt9hw150", "hb_xm920"], false, "cef00942", 283],
    ["hb_xnt9hw150", ["hb_xm9hw", "hb_xm14hw", "hb_xm14cmsi", "hb_xm920"], false, "2ec5cb78", 269],
    ["hb_xm920", ["hb_xm9hw", "hb_xm14hw", "hb_xm14cmsi", "hb_xnt9hw150"], false, "5da62a16", 288],
    ["other", [], true, "6440cc54", 30],
    // No first transducer, or an unknown one: the first one is the fallback, so the list is that of the fallback.
    ["", ["lowrance_nose"], false, "04e0dae2", 116],
    ["nope", ["lowrance_nose"], false, "04e0dae2", 116],
  ];

  it.each(expected)(
    "for %j offers the other presets of its brand",
    (first, offered, hidden, fnv, length) => {
      for (const current of ANY_IMAGING) {
        const view = secondaryView(first, current);
        expect(Object.keys(view)).toEqual(["img-s", "img-s-f"]);
        expect(digest(htmlOf(view, "img-s"))).toEqual([fnv, length]);
        expect(view["img-s-f"]).toEqual({ hidden });
        // The choice stays when it is still offered, and is None otherwise.
        expect(view["img-s"]?.value).toBe(offered.includes(current) ? current : "");
      }
    },
  );

  it("writes None first, then one option for each preset", () => {
    expect(secondaryView("lowrance", "")["img-s"]).toEqual({
      html: '<option value="">None</option><option value="lowrance_nose">Lowrance Active Imaging 3-in-1 (Recon nosecone)</option>',
      value: "",
    });
    expect(secondaryView("other", "lowrance")).toEqual({
      "img-s": { html: '<option value="">None</option>', value: "" },
      "img-s-f": { hidden: true },
    });
  });
});

describe("liveView: the list of live sonars", () => {
  const LOWRANCE: [string[], string, number] = [["at2", "at2xl", "other"], "c725ab84", 162];
  const HB: [string[], string, number] = [["ml2", "other"], "4ec0cae5", 104];
  // first transducer, the live sonars offered, digest and length of the html
  const expected: [string, string[], string, number][] = [
    ["lowrance", ...LOWRANCE],
    ["lowrance_nose", ...LOWRANCE],
    ...HUMMINBIRD.map((key): [string, string[], string, number] => [key, ...HB]),
    [
      "other",
      [
        "at2",
        "at2xl",
        "lvs34",
        "lvs2_forward",
        "lvs2_down",
        "lvs2_perspective",
        "ml2",
        "pinglive",
        "pinglive_mini",
        "other",
      ],
      "879afb17",
      640,
    ],
    ["", ...LOWRANCE],
    ["nope", ...LOWRANCE],
  ];

  it.each(expected)(
    "for %j offers the live sonars of its brand, and Other",
    (first, offered, fnv, length) => {
      for (const current of ANY_LIVE) {
        const view = liveView(first, current);
        expect(Object.keys(view)).toEqual(["live-p"]);
        expect(digest(htmlOf(view, "live-p"))).toEqual([fnv, length]);
        // The choice stays when it is still offered, and is the first of the list otherwise.
        expect(view["live-p"]?.value).toBe(offered.includes(current) ? current : offered[0]);
      }
    },
  );

  it("writes one option for each live sonar", () => {
    expect(liveView("hb_xm920", "at2")).toEqual({
      "live-p": {
        html: '<option value="ml2">Humminbird MEGA Live 2</option><option value="other">Other (enter your own)</option>',
        value: "ml2",
      },
    });
  });
});

describe("combined: the transducer the page calculates with", () => {
  it.each(IMAGING_KEYS)(
    "is the first transducer %s itself without a second, or with itself as the second",
    (key) => {
      expect(combined(key, "")).toBe(transducers[key]);
      expect(combined(key, "nope")).toBe(transducers[key]);
      expect(combined(key, key)).toBe(transducers[key]);
    },
  );

  // first, second, digest of the combined preset as `presetLines` gives it. A frequency both have is
  // listed once for each transducer (the decision of 2026-12-02); the earlier page listed it once.
  it.each([
    ["hb_xm9hw", "hb_xm14hw", "f2c8fbc1"],
    ["hb_xm9hw", "hb_xm14cmsi", "67be117a"],
    ["hb_xm9hw", "hb_xnt9hw150", "515590ab"],
    ["hb_xm9hw", "hb_xm920", "6d8b4d77"],
    ["hb_xm14hw", "hb_xm9hw", "7152bf76"],
    ["hb_xm14hw", "hb_xm14cmsi", "431cd305"],
    ["hb_xm14hw", "hb_xnt9hw150", "9aa40e72"],
    ["hb_xm14hw", "hb_xm920", "06e52074"],
    ["hb_xm14cmsi", "hb_xm9hw", "c390542f"],
    ["hb_xm14cmsi", "hb_xm14hw", "566cd8d1"],
    ["hb_xm14cmsi", "hb_xnt9hw150", "b60a5524"],
    ["hb_xm14cmsi", "hb_xm920", "bc77ca98"],
    ["hb_xnt9hw150", "hb_xm9hw", "ae4d0944"],
    ["hb_xnt9hw150", "hb_xm14hw", "97222806"],
    ["hb_xnt9hw150", "hb_xm14cmsi", "4018b177"],
    ["hb_xnt9hw150", "hb_xm920", "8db6b922"],
    ["hb_xm920", "hb_xm9hw", "1ff623b2"],
    ["hb_xm920", "hb_xm14hw", "2067e288"],
    ["hb_xm920", "hb_xm14cmsi", "79a37908"],
    ["hb_xm920", "hb_xnt9hw150", "fac12a86"],
  ])(
    "%s with %s is the earlier page's combination, a shared frequency listed for each transducer",
    (first, second, fnv) => {
      expect(fnv1a(JSON.stringify(presetLines(combined(first, second))))).toBe(fnv);
    },
  );

  // The earlier page's combination, except that the Blue Bottle figures of the nosecone are at confidence 2 (they were 3)
  // and a shared frequency (83 and 200 kHz of 2D, 455 kHz to the side) is listed for each transducer.
  it.each([
    ["lowrance", "lowrance_nose", "3dcf4635"],
    ["lowrance_nose", "lowrance", "6ad0f301"],
  ])(
    "%s with %s is the earlier page's combination, with the Blue Bottle figures at confidence 2 and a shared frequency listed for each transducer",
    (first, second, fnv) => {
      expect(fnv1a(JSON.stringify(presetLines(combined(first, second))))).toBe(fnv);
    },
  );

  // A pair of two brands is no combination the page offers, and the second one is not taken.
  // `merged` still joins any two presets, as the earlier page's `PC` did, and these are its digests. The two pairs
  // with no frequency in common (the XM 9 20 with Other, Other with the Lowrance) keep the earlier page's digest.
  it.each([
    ["lowrance", "hb_xm9hw", "5dda6757"],
    ["hb_xm920", "other", "291f2f8d"],
    ["other", "lowrance", "0a0ec692"],
    // The only pairs with a frequency of the same text under two names (83 and 200 kHz).
    ["lowrance", "hb_xm920", "297dbb0b"],
    ["hb_xm920", "lowrance", "f9788d4b"],
    // The nosecone's Blue Bottle figures are at confidence 2 (the earlier page's digest of this pair was 24593a1e).
    ["lowrance_nose", "hb_xm920", "4967c372"],
    ["hb_xm920", "lowrance_nose", "e9b1bd26"],
  ])(
    "%s merged with %s is the earlier page's combination, a shared frequency listed for each transducer",
    (first, second, fnv) => {
      const [p, s] = [transducers[first], transducers[second]];
      if (!p || !s) throw new Error("no such preset");
      expect(fnv1a(JSON.stringify(presetLines(merged(p, s))))).toBe(fnv);
      // The page takes none of these as a second transducer: it calculates with the first alone.
      expect(combined(first, second)).toBe(p);
    },
  );

  it.each(["", "nope"])(
    "with the first transducer %j: the fallback is not its own second",
    (first) => {
      expect(combined(first, "lowrance")).toBe(TRANSDUCERS.lowrance);
      // Its partner of the same brand is taken, as beside the fallback itself.
      expect(combined(first, "lowrance_nose")).toEqual(combined("lowrance", "lowrance_nose"));
    },
  );

  it("takes a frequency of the second for another when its name differs, though the frequency is the same", () => {
    const m = (a: string, b: string): Preset => {
      const [p, s] = [transducers[a], transducers[b]];
      if (!p || !s) throw new Error("no such preset");
      return merged(p, s);
    };
    // 83 and 200 kHz: Medium CHIRP and High CHIRP on the Lowrance, no name on the Humminbird XM 9 20.
    expect(presetLines(m("lowrance", "hb_xm920")).cone).toEqual([
      "Medium CHIRP|83 kHz|50|305|2|ht1|5|aihd|",
      "High CHIRP|200 kHz|20|305|2|ht1|5|aihd|",
      "|83 kHz (XM 9 20)|60||5|hbart|||sec",
      "|200 kHz (XM 9 20)|20||5|hbart|||sec",
    ]);
    expect(presetLines(m("hb_xm920", "lowrance")).cone).toEqual([
      "|83 kHz|60||5|hbart|||",
      "|200 kHz|20||5|hbart|||",
      "Medium CHIRP|83 kHz (transom HD)|50|305|2|ht1|5|aihd|sec",
      "High CHIRP|200 kHz (transom HD)|20|305|2|ht1|5|aihd|sec",
    ]);
    expect(presetLines(m("lowrance_nose", "hb_xm920")).cone).toEqual([
      "Medium CHIRP|83 kHz|50|305|2|ht1|5|nose|",
      "High CHIRP|200 kHz|20|305|2|ht1|5|nose|",
      "|83 kHz (XM 9 20)|60||5|hbart|||sec",
      "|200 kHz (XM 9 20)|20||5|hbart|||sec",
    ]);
    expect(presetLines(m("hb_xm920", "lowrance_nose")).cone).toEqual([
      "|83 kHz|60||5|hbart|||",
      "|200 kHz|20||5|hbart|||",
      "Medium CHIRP|83 kHz (nosecone)|50|305|2|ht1|5|nose|sec",
      "High CHIRP|200 kHz (nosecone)|20|305|2|ht1|5|nose|sec",
    ]);
  });

  it("lists a frequency both transducers have once for each, marked with its transducer; CHIRP in a frequency does not make it another", () => {
    // The 2D frequencies 83 and 200 kHz and the side frequency 455 kHz are shared; the rest of the lists is not.
    expect(presetLines(combined("lowrance", "lowrance_nose"))).toEqual({
      label:
        "Lowrance Active Imaging HD 3-in-1 (Medium/High) + Lowrance Active Imaging 3-in-1 (Recon nosecone)",
      names: { side: "SideScan", down: "DownScan" },
      note: digest(
        `${TRANSDUCERS.lowrance.note} Second transducer, ${TRANSDUCERS.lowrance_nose.label}: ${TRANSDUCERS.lowrance_nose.note} ${NOTE_SHARED}`,
      ),
      edge: 5,
      edgeSrc: "An example",
      cone: [
        "Medium CHIRP|83 kHz (transom HD)|50|305|2|ht1|5|aihd|",
        "High CHIRP|200 kHz (transom HD)|20|305|2|ht1|5|aihd|",
        "Medium CHIRP|83 kHz (nosecone)|50|305|2|ht1|5|nose|sec",
        "High CHIRP|200 kHz (nosecone)|20|305|2|ht1|5|nose|sec",
      ],
      down: [
        "-|700 kHz CHIRP|51|46|2|bbm|5|aihd|",
        "-|1200 kHz CHIRP|30|27|2|bbm|5|aihd|",
        "-|455 kHz (nosecone)|75|91|2|bbm|5|nose|sec",
        "-|800 kHz (nosecone)|45|91|2|bbm|5|nose|sec",
      ],
      side: [
        "-|455 kHz CHIRP (transom HD)|85|91|1|ht58|5|aihd|",
        "-|1075 kHz CHIRP|36|46|1||5|aihd|",
        "-|800 kHz (nosecone)|48|46|1||5|nose|sec",
        "-|455 kHz (nosecone)|85|91|1|ht58|5|nose|sec",
      ],
      keys: "label,names,note,cone,down,side,edge,edgeSrc",
    });
  });

  it("lists a frequency the transducers share once for each, with its own angle and range", () => {
    // 800 kHz to the side: 86° on the first, 55° on the second.
    expect(presetLines(combined("hb_xm9hw", "hb_xm14hw"))).toEqual({
      label: "Humminbird XM 9 HW MSI T + Humminbird XM 14 HW MSI T",
      names: { side: "Side Imaging", down: "Down Imaging" },
      note: digest(
        `${TRANSDUCERS.hb_xm9hw.note} Second transducer, ${TRANSDUCERS.hb_xm14hw.label}: ${TRANSDUCERS.hb_xm14hw.note} ${NOTE_SHARED}`,
      ),
      edge: 4,
      edgeSrc: "Not published; set so the fan reaches straight down",
      cone: [
        "CHIRP Wide|140–200 kHz (XM 9 HW)|42||5|hbart|||",
        "CHIRP Narrow|180–240 kHz (XM 9 HW)|25||5|hbart|||",
        "CHIRP Wide|140–200 kHz (XM 14 HW)|42||5|hbart|||sec",
        "CHIRP Narrow|180–240 kHz (XM 14 HW)|25||5|hbart|||sec",
      ],
      down: [
        "-|455 kHz (XM 9 HW)|75|122|5|hbart|5|hbart|",
        "-|800 kHz (XM 9 HW)|45|38|5|hbart|5|hbart|",
        "-|MEGA Imaging+ (XM 9 HW)|75|61|5|hbart|5|hbart|",
        "-|455 kHz (XM 14 HW)|75|122|5|hbart|5|hbart|sec",
        "-|800 kHz (XM 14 HW)|45|38|5|hbart|5|hbart|sec",
        "-|MEGA Imaging+ (XM 14 HW)|75|76|5|hbart|5|hbart|sec",
      ],
      side: [
        "-|455 kHz (XM 9 HW)|86|244|5|hbart|5|hbart|",
        "-|800 kHz (XM 9 HW)|86|76|5|hbart|5|hbart|",
        "-|MEGA Imaging+ (XM 9 HW)|86|122|5|hbart|5|hbart|",
        "-|455 kHz (XM 14 HW)|86|244|5|hbart|5|hbart|sec",
        "-|800 kHz (XM 14 HW)|55|76|5|hbart|5|hbart|sec",
        "-|MEGA Imaging+ (XM 14 HW)|86|152|5|hbart|5|hbart|sec",
      ],
      keys: "label,names,note,cone,down,side,edge,edgeSrc",
    });
  });

  it("gives 800 kHz to the side one row at 86° and one at 55°, each named by its transducer", () => {
    const rows = combined("hb_xm9hw", "hb_xm14hw").side.filter((c) => c.f.startsWith("800 kHz"));
    expect(rows.map((c) => [c.f, c.a, c.r, c.sec ?? false])).toEqual([
      ["800 kHz (XM 9 HW)", 86, 76, false],
      ["800 kHz (XM 14 HW)", 55, 76, true],
    ]);
    // The other way round, the first transducer's row comes first.
    expect(
      combined("hb_xm14hw", "hb_xm9hw")
        .side.filter((c) => c.f.startsWith("800 kHz"))
        .map((c) => [c.f, c.a]),
    ).toEqual([
      ["800 kHz (XM 14 HW)", 55],
      ["800 kHz (XM 9 HW)", 86],
    ]);
  });

  it("keeps the note of a pair with no frequency in common, and the first's rows that are not shared as they are", () => {
    const [p, s] = [TRANSDUCERS.hb_xm920, TRANSDUCERS.other];
    const both = merged(p, s);
    expect(both.note).toBe(`${p.note} Second transducer, ${s.label}: ${s.note} ${NOTE_ADDED}`);
    for (const list of ["cone", "down", "side"] as const) {
      p[list].forEach((c, i) => {
        expect(both[list][i]).toBe(c);
      });
      expect(both[list]).toHaveLength(p[list].length + s[list].length);
    }
    // In a pair that shares frequencies, the first's row that is not shared is the preset's own row.
    const nose = combined("lowrance", "lowrance_nose");
    expect(nose.down[0]).toBe(TRANSDUCERS.lowrance.down[0]);
    expect(nose.side[1]).toBe(TRANSDUCERS.lowrance.side[1]);
    expect(nose.side[0]).not.toBe(TRANSDUCERS.lowrance.side[0]);
  });

  it("does not offer a transducer as its own second, so no frequency is listed twice for one transducer", () => {
    for (const key of IMAGING_KEYS) {
      expect(secondaryView(key, key)["img-s"]?.value).toBe("");
      expect(secondary(key, key)).toBeNull();
    }
  });

  it("gives an added frequency every key, also those the second transducer leaves out", () => {
    const added = merged(TRANSDUCERS.hb_xm920, TRANSDUCERS.other).down.find((c) => c.sec);
    expect(added).toBeDefined();
    expect(Object.keys(added ?? {})).toEqual([
      "f",
      "n",
      "a",
      "r",
      "src",
      "c",
      "s",
      "rc",
      "rs",
      "sec",
    ]);
    expect(presetLines(merged(TRANSDUCERS.hb_xm920, TRANSDUCERS.other)).cone).toEqual([
      "|83 kHz|60||5|hbart|||",
      "|200 kHz|20||5|hbart|||",
      "|Low (other)|50||1||||sec",
      "|High (other)|20||1||||sec",
    ]);
  });

  it("keeps the first transducer's names, edge and edge source, and leaves the presets as they are", () => {
    const before = JSON.stringify(TRANSDUCERS);
    const both = combined("hb_xm14cmsi", "hb_xm920");
    expect(both.names).toBe(TRANSDUCERS.hb_xm14cmsi.names);
    expect([both.edge, both.edgeSrc]).toEqual([
      15,
      "Not published; set so the fan reaches straight down",
    ]);
    expect(JSON.stringify(TRANSDUCERS)).toBe(before);
  });
});

describe("combined: a state saved with the earlier lists keeps its rows", () => {
  /** The earlier page's merge (`PC`, lines 190 to 193), written here again and not taken from `merged`: the first's rows, then the second's rows the first has no frequency for. */
  const keyOf = (c: Cone): string => `${c.n || ""}|${c.f.replace(/ CHIRP$/, "")}`;
  const earlierRows = (a: readonly Cone[], b: readonly Cone[], short: string): Cone[] => {
    const have = new Set(a.map(keyOf));
    return a.concat(
      b
        .filter((c) => !have.has(keyOf(c)))
        .map((c) => ({ ...c, f: `${c.f} (${short})`, sec: true })),
    );
  };
  const earlierPair = (first: string, second: string): Preset => {
    const p = primary(first);
    const s = secondary(first, second);
    if (s === null) throw new Error("not a pair the page offers");
    return {
      ...p,
      cone: earlierRows(p.cone, s.cone, s.short),
      down: earlierRows(p.down, s.down, s.short),
      side: earlierRows(p.side, s.side, s.short),
    };
  };

  /** Every pair of transducers the page offers: a first and a second the list of second transducers shows. */
  const PAIRS = Object.keys(TRANSDUCERS).flatMap((first) =>
    Object.keys(TRANSDUCERS)
      .filter((second) => secondary(first, second) !== null)
      .map((second): [string, string] => [first, second]),
  );

  /** The rows of the angles, by field id, each as the html the page writes (label, default, source). */
  const rowsOf = (p: Preset): Map<string, string> => {
    const html = anglesView(p, "inner")["ang-img"]?.html ?? "";
    const rows = html.matchAll(
      /<div class="arow"><label for="((?:cone|down|side)\d+)">.*?<\/p><\/div>/g,
    );
    return new Map(Array.from(rows, (m) => [m[1] ?? "", m[0]]));
  };

  /** The saved values of a state the earlier page wrote: a different number in every angle field. */
  const savedFields = (p: Preset): Record<string, string> => {
    const fields: Record<string, string> = {};
    for (const [kind, list] of [
      ["cone", p.cone],
      ["down", p.down],
      ["side", p.side],
    ] as const) {
      for (const [i] of list.entries()) fields[`${kind}${i}`] = String(20 + i + kind.length);
    }
    return fields;
  };

  it("has 22 pairs the page offers", () => {
    expect(PAIRS).toHaveLength(22);
  });

  it.each(PAIRS)(
    "%s with %s: every row of the earlier lists is at its earlier place, the rows of a shared frequency are after them",
    (first, second) => {
      const [now, before] = [combined(first, second), earlierPair(first, second)];
      const mark = ` (${primary(first).short})`;
      for (const kind of ["cone", "down", "side"] as const) {
        const [rows, was] = [now[kind], before[kind]];
        // The earlier rows, in their places: the same figures and the same frequency, and the first's name on a shared one.
        expect(rows.length).toBeGreaterThanOrEqual(was.length);
        for (const [i, c] of was.entries()) {
          expect([`${kind}${i}`, { ...rows[i], f: rows[i]?.f.replace(mark, "") }]).toEqual([
            `${kind}${i}`,
            c,
          ]);
        }
        // What follows is the second's rows of a frequency the first has.
        const first_ = new Set(was.filter((c) => !c.sec).map(keyOf));
        for (const c of rows.slice(was.length)) {
          expect(c.sec).toBe(true);
          expect(
            first_.has(
              keyOf({ ...c, f: c.f.replace(` (${secondary(first, second)?.short})`, "") }),
            ),
          ).toBe(true);
        }
      }
    },
  );

  it.each(PAIRS)(
    "%s with %s: the angles, the frequencies and the beams of a state saved by the earlier page load on the same rows",
    (first, second) => {
      const [now, before] = [combined(first, second), earlierPair(first, second)];
      const mark = ` (${primary(first).short})`;
      // The fields of the angles: the row of each earlier field id is the same row, field for field.
      const [rowsNow, rowsBefore] = [rowsOf(now), rowsOf(before)];
      for (const [id, html] of rowsBefore) {
        expect([id, rowsNow.get(id)?.replaceAll(mark, "")]).toEqual([id, html]);
      }
      // The saved numbers: each earlier field id gives its number to the same frequency.
      const fields = savedFields(before);
      const [loadedNow, loadedBefore] = [parseSettings(fields, now), parseSettings(fields, before)];
      for (const kind of ["cone", "down", "side"] as const) {
        for (const [i, c] of loadedBefore[kind].entries()) {
          const got = loadedNow[kind][i];
          expect([`${kind}${i}`, { ...got, f: got?.f.replace(mark, "") }]).toEqual([
            `${kind}${i}`,
            c,
          ]);
        }
      }
      // The chosen frequencies: every saved choice of a row the earlier page listed is kept, and it is that row.
      for (const [kind, key] of [
        ["cone", "f2d"],
        ["down", "fds"],
        ["side", "ssf"],
      ] as const) {
        for (let i = 0; i < before[kind].length; i++) {
          const chosen = frequencyChoice({ f2d: String(i), fds: String(i), ssf: String(i) }, now);
          expect([kind, i, chosen[key]]).toEqual([kind, i, String(i)]);
        }
      }
    },
  );

  it("loads the state of the earlier page for XM 14 CMSI with XM 14 HW on 800 kHz: side2 is 55, and the choices of 800 kHz are the third", () => {
    const now = combined("hb_xm14cmsi", "hb_xm14hw");
    const fields = { side2: "55" };
    const loaded = parseSettings(fields, now);
    expect(loaded.side[2]).toEqual({ f: "800 kHz (XM 14 HW)", r: 76, a: 55, def: 55 });
    // The earlier page's 800 kHz of the second transducer: the third choice of down and of side imaging.
    expect(now.down[2]?.f).toBe("800 kHz (XM 14 HW)");
    expect(now.side[2]?.f).toBe("800 kHz (XM 14 HW)");
    expect(frequencyChoice({ f2d: "1", fds: "2", ssf: "2" }, now)).toEqual({
      f2d: "1",
      fds: "2",
      ssf: "2",
    });
    // The 455 kHz of the second transducer, listed for it now, comes after the rows of the earlier page.
    expect(now.side[3]?.f).toBe("455 kHz (XM 14 HW)");
    expect(now.side[3]?.a).toBe(86);
    expect(now.side).toHaveLength(5);
  });
});

describe("namesOf: the names the page shows", () => {
  const SCOUT = { live: "ActiveTarget 2", flat: "Scout", wide: "Scout Wide" };

  it.each([
    ["at2", SCOUT],
    ["at2xl", { live: "ActiveTarget 2 XL", flat: "Scout XL", wide: "Scout XL 360" }],
    ["lvs34", { live: "LiveScope Plus", flat: "Perspective", wide: "Perspective Wide" }],
    ["ml2", { live: "MEGA Live 2", flat: "Landscape", wide: "Landscape Wide" }],
    ["other", { live: "Live sonar", flat: "Flat mode", wide: "Flat mode Wide" }],
    ["", SCOUT],
    ["nope", SCOUT],
  ])(
    "takes the live names of %j, with a wide mode named after the flat one where it has none",
    (key, names) => {
      expect(namesOf("lowrance", key)).toEqual({ side: "SideScan", down: "DownScan", ...names });
    },
  );

  it.each([
    ["lowrance", "SideScan", "DownScan"],
    ["lowrance_nose", "SideScan", "DownScan"],
    ...HUMMINBIRD.map((key) => [key, "Side Imaging", "Down Imaging"]),
    ["other", "Side imaging", "Down imaging"],
    ["", "SideScan", "DownScan"],
    ["nope", "SideScan", "DownScan"],
  ])("takes the imaging names of %j", (key, side, down) => {
    expect(namesOf(key, "at2")).toEqual({ side, down, ...SCOUT });
  });

  it("has the keys side, down, live, flat and wide, in that order", () => {
    expect(Object.keys(namesOf("other", "other"))).toEqual([
      "side",
      "down",
      "live",
      "flat",
      "wide",
    ]);
  });
});

describe("namesView: the label of the choice of two live transducers", () => {
  it.each([
    ["at2", "Two, for Scout Wide"],
    ["at2xl", "Two, for Scout XL 360"],
    ["lvs34", "Two, for Perspective Wide"],
    ["ml2", "Two, for Landscape Wide"],
    ["other", "Two, for Flat mode Wide"],
  ])("for %s names the wide mode", (key, text) => {
    expect(namesView(namesOf("lowrance", key))).toEqual({ "at-n2": { text } });
  });
});

describe("nameFor: the name an element marked with a name key shows", () => {
  const names = namesOf("lowrance", "at2");

  it.each([
    ["side", "SideScan"],
    ["down", "DownScan"],
    ["live", "ActiveTarget 2"],
    ["flat", "Scout"],
    ["wide", "Scout Wide"],
  ])("is the name of the key %s", (key, name) => {
    expect(nameFor(names, key)).toBe(name);
  });

  it("is nothing for a key that is no name, so that the element keeps its text", () => {
    expect(nameFor(names, "nope")).toBeUndefined();
    expect(nameFor(names, "")).toBeUndefined();
  });

  it.each(INHERITED)("is nothing for the name %s, which every object has", (key) => {
    expect(nameFor(names, key)).toBeUndefined();
  });
});

describe("coneLabel: how a 2D frequency is labelled", () => {
  it("puts the name before the frequency, and leaves out a name that is empty or not there", () => {
    expect(coneLabel({ n: "Medium CHIRP", f: "83 kHz" })).toBe("Medium CHIRP, 83 kHz");
    expect(coneLabel({ n: "", f: "83 kHz" })).toBe("83 kHz");
    expect(coneLabel({ f: "Low" })).toBe("Low");
  });
});

describe("alignOf and anglesView: how the narrower side fans are aimed", () => {
  const INNER = ['<option value="inner" selected>', '<option value="center">'];
  const CENTER = ['<option value="inner">', '<option value="center" selected>'];

  // the field's value (null: the field is not there yet), the saved value, the options as written
  const cases: [string | null, SavedValue | undefined, string[]][] = [
    [null, undefined, INNER],
    [null, "inner", INNER],
    [null, "center", CENTER],
    [null, "", INNER],
    [null, true, INNER],
    [null, "other", INNER],
    ["inner", "center", INNER],
    ["center", undefined, CENTER],
    ["center", "inner", CENTER],
    ["", "center", INNER],
  ];

  it.each(cases)("field %j, saved %j", (field, saved, options) => {
    const html = htmlOf(anglesView(TRANSDUCERS.lowrance, alignOf(field, saved)), "ang-img");
    const written =
      /<select id="ssalign"[^>]*>(<option value="inner"[^>]*>)[^<]*<\/option>(<option value="center"[^>]*>)/.exec(
        html,
      );
    expect(written?.slice(1)).toEqual(options);
  });

  it("alignOf takes the field's value when the field is there, else the saved one, else inner", () => {
    expect(alignOf("center", "inner")).toBe("center");
    expect(alignOf("", "center")).toBe("");
    expect(alignOf(null, "center")).toBe("center");
    expect(alignOf(null, true)).toBe(true);
    expect(alignOf(null, "")).toBe("inner");
    expect(alignOf(null, false)).toBe("inner");
    expect(alignOf(null, undefined)).toBe("inner");
  });
});

describe("anglesView: the angles of the imaging transducer", () => {
  // first, second, digest and length of the html, with the narrower fans aimed at the inner edge
  it.each([
    ["lowrance", "", "2d5ad2ec", 4317],
    ["lowrance", "lowrance_nose", "467ec61d", 7153],
    ["lowrance_nose", "", "2064f85c", 4224],
    ["lowrance_nose", "lowrance", "0af79986", 7159],
    ["hb_xm9hw", "", "6a0b1219", 4944],
    ["hb_xm9hw", "hb_xm14hw", "d86bc4cb", 8492],
    ["hb_xm9hw", "hb_xm14cmsi", "2a28c2f4", 7866],
    ["hb_xm9hw", "hb_xnt9hw150", "07b3c90a", 7767],
    ["hb_xm9hw", "hb_xm920", "e9a14e8f", 8267],
    ["hb_xm14hw", "", "894d1f85", 4951],
    ["hb_xm14hw", "hb_xm9hw", "f69ed445", 8498],
    ["hb_xm14hw", "hb_xm14cmsi", "dc45d5fc", 7879],
    ["hb_xm14hw", "hb_xnt9hw150", "d17daf4e", 7778],
    ["hb_xm14hw", "hb_xm920", "75c2e37b", 8278],
    ["hb_xm14cmsi", "", "bc50d41d", 4349],
    ["hb_xm14cmsi", "hb_xm9hw", "5cbf8403", 7886],
    ["hb_xm14cmsi", "hb_xm14hw", "eb50f9ad", 7895],
    ["hb_xm14cmsi", "hb_xnt9hw150", "f2ad0178", 7184],
    ["hb_xm14cmsi", "hb_xm920", "5c1921d7", 7658],
    ["hb_xnt9hw150", "", "1a4492a5", 4269],
    ["hb_xnt9hw150", "hb_xm9hw", "6b94163b", 7772],
    ["hb_xnt9hw150", "hb_xm14hw", "367d03d5", 7781],
    ["hb_xnt9hw150", "hb_xm14cmsi", "2da82a88", 7175],
    ["hb_xnt9hw150", "hb_xm920", "0bb844ad", 7596],
    ["hb_xm920", "", "49664a6c", 4775],
    ["hb_xm920", "hb_xm9hw", "d396a43e", 8274],
    ["hb_xm920", "hb_xm14hw", "7805e864", 8283],
    ["hb_xm920", "hb_xm14cmsi", "94ff7a75", 7657],
    ["hb_xm920", "hb_xnt9hw150", "acf5c64d", 7598],
    ["other", "", "ddfacb25", 3516],
  ])("%s with %j writes the earlier page's html", (first, second, fnv, length) => {
    const view = anglesView(combined(first, second), "inner");
    expect(Object.keys(view)).toEqual(["ang-img"]);
    expect(digest(htmlOf(view, "ang-img"))).toEqual([fnv, length]);
  });

  it.each([
    ["lowrance", "", "7c73ede0", 4317],
    ["lowrance", "lowrance_nose", "2f0f136d", 7153],
  ])(
    "%s with %j, aimed around the center line, writes the earlier page's html",
    (first, second, fnv, length) => {
      expect(digest(htmlOf(anglesView(combined(first, second), "center"), "ang-img"))).toEqual([
        fnv,
        length,
      ]);
    },
  );

  it("ends with the choice of how the narrower fans are aimed and the place of the side imaging message", () => {
    const html = htmlOf(anglesView(TRANSDUCERS.lowrance, "inner"), "ang-img");
    expect(/<div class="field".*$/.exec(html)?.[0]).toBe(
      '<div class="field" style="padding-top:0.4rem"><label for="ssalign">Narrower fans are aimed</label><select id="ssalign" class="sel" data-save><option value="inner" selected>Down to the same inner edge as the widest (no extra gap)</option><option value="center">Around the same center line (opens a gap under the boat)</option></select><p class="hint">Not published. Objects straight under the boat showing on both sides at every frequency means the inner-edge choice matches your unit. Thickness scales with width either way.</p></div><p class="err" id="ass-err" hidden></p></div>',
    );
  });
});

describe("frequencyChoice: the chosen frequencies after the transducer changed", () => {
  /** A saved view state as it comes out of storage, which may hold anything. */
  const saved = (json: string): UiState => JSON.parse(json);

  // The first transducer; the saved choice; the choice it leaves. Lowrance has two
  // frequencies of each kind; the Humminbird XM 9 HW two of 2D and three of the others.
  it.each([
    ["lowrance", '{"f2d":"0","fds":"0","ssf":"0"}', '{"f2d":"0","fds":"0","ssf":"0"}'],
    ["lowrance", '{"f2d":"1","fds":"1","ssf":"1"}', '{"f2d":"1","fds":"1","ssf":"1"}'],
    ["lowrance", '{"f2d":"2","fds":"2","ssf":"2"}', '{"f2d":"0","fds":"0","ssf":"0"}'],
    ["lowrance", '{"f2d":"3","fds":"3","ssf":"3"}', '{"f2d":"0","fds":"0","ssf":"0"}'],
    // Only the text of one of the buttons is a choice.
    ["lowrance", '{"f2d":"","fds":"x","ssf":"-1"}', '{"f2d":"0","fds":"0","ssf":"0"}'],
    ["lowrance", '{"f2d":"1.5","fds":" 1 ","ssf":"1e0"}', '{"f2d":"0","fds":"0","ssf":"0"}'],
    ["lowrance", '{"f2d":1,"fds":null,"ssf":true}', '{"f2d":"0","fds":"0","ssf":"0"}'],
    ["lowrance", '{"f2d":"01","fds":"00","ssf":"+1"}', '{"f2d":"0","fds":"0","ssf":"0"}'],
    ["lowrance", '{"f2d":"1","fds":"01","ssf":"1 "}', '{"f2d":"1","fds":"0","ssf":"0"}'],
    ["lowrance", '{"f2d":["1"],"fds":{"1":1},"ssf":"1"}', '{"f2d":"0","fds":"0","ssf":"1"}'],
    ["lowrance", "{}", '{"f2d":"0","fds":"0","ssf":"0"}'],
    ["hb_xm9hw", '{"f2d":"0","fds":"0","ssf":"0"}', '{"f2d":"0","fds":"0","ssf":"0"}'],
    ["hb_xm9hw", '{"f2d":"1","fds":"1","ssf":"1"}', '{"f2d":"1","fds":"1","ssf":"1"}'],
    ["hb_xm9hw", '{"f2d":"2","fds":"2","ssf":"2"}', '{"f2d":"0","fds":"2","ssf":"2"}'],
    ["hb_xm9hw", '{"f2d":"3","fds":"3","ssf":"3"}', '{"f2d":"0","fds":"0","ssf":"0"}'],
    ["hb_xm9hw", '{"f2d":"","fds":"x","ssf":"-1"}', '{"f2d":"0","fds":"0","ssf":"0"}'],
    ["hb_xm9hw", '{"f2d":"1.5","fds":" 1 ","ssf":"1e0"}', '{"f2d":"0","fds":"0","ssf":"0"}'],
    ["hb_xm9hw", '{"f2d":1,"fds":null,"ssf":true}', '{"f2d":"0","fds":"0","ssf":"0"}'],
    ["hb_xm9hw", '{"f2d":"01","fds":"02","ssf":"2"}', '{"f2d":"0","fds":"0","ssf":"2"}'],
    ["hb_xm9hw", "{}", '{"f2d":"0","fds":"0","ssf":"0"}'],
  ])("%s, saved %s", (first, before, after) => {
    expect(JSON.stringify(frequencyChoice(saved(before), combined(first, "")))).toBe(after);
  });

  it("counts the frequencies a second transducer lists, a shared one for each transducer", () => {
    // Lowrance with the nosecone: four of 2D, four of down imaging, four of side imaging.
    const both = combined("lowrance", "lowrance_nose");
    expect(frequencyChoice(saved('{"f2d":"2","fds":"3","ssf":"2"}'), both)).toEqual({
      f2d: "2",
      fds: "3",
      ssf: "2",
    });
    expect(frequencyChoice(saved('{"f2d":"4","fds":"4","ssf":"4"}'), both)).toEqual({
      f2d: "0",
      fds: "0",
      ssf: "0",
    });
  });

  it("returns the three choices and leaves the saved state as it is", () => {
    const ui = saved('{"f2d":"9","fds":"9","ssf":"9","db":"ss"}');
    expect(Object.keys(frequencyChoice(ui, TRANSDUCERS.lowrance))).toEqual(["f2d", "fds", "ssf"]);
    expect(JSON.stringify(ui)).toBe('{"f2d":"9","fds":"9","ssf":"9","db":"ss"}');
  });
});

describe("liveAnglesView: the angles of the live sonar", () => {
  // the live sonar, digest and length of the html
  it.each([
    ["at2", "1087d0d9", 801],
    ["at2xl", "60e33d58", 761],
    ["lvs34", "dd0046fc", 704],
    ["ml2", "fb8693c0", 669],
    ["other", "b8605882", 600],
    ["", "1087d0d9", 801],
    ["nope", "1087d0d9", 801],
  ])("%j writes the earlier page's html", (key, fnv, length) => {
    const view = liveAnglesView(livePreset(key));
    expect(Object.keys(view)).toEqual(["ang-live"]);
    expect(digest(htmlOf(view, "ang-live"))).toEqual([fnv, length]);
  });

  it("writes a row for the width and one for the thickness, each with its source and confidence", () => {
    expect(liveAnglesView(LIVE_RATED.at2)).toEqual({
      "ang-live": {
        html: '<div class="agrp"><h3>ActiveTarget 2</h3><div class="arow"><label for="atw">Fan width</label><div class="ain"><input id="atw" type="text" inputmode="decimal" autocomplete="off" value="135" data-save data-def="135"><span>°</span></div><p class="src" data-src="atw">Bass Pro Shops article on ActiveTarget 2 (Scout); as far as could be found, Lowrance publishes none · confidence 3/5</p></div><div class="arow"><label for="att">Slice thickness</label><div class="ain"><input id="att" type="text" inputmode="decimal" autocomplete="off" value="18" data-save data-def="18"><span>°</span></div><p class="src" data-src="att">Third-party figure for the first ActiveTarget (The Idaho Fisherman), repeated for ActiveTarget 2 by other blogs; not published by Lowrance · confidence 2/5</p></div><p class="err" id="aat-err" hidden></p></div>',
      },
    });
  });
});

// ---------------------------------------------------------------------------
// The recorded page (fixtures/README.md)
// ---------------------------------------------------------------------------

// The project's TypeScript does not load the Node types (tsconfig `types`), so
// the two things this test needs from Node are described here.
declare const __dirname: string;
interface FileSystem {
  existsSync(path: string): boolean;
  readFileSync(path: string, encoding: "utf8"): string;
}
const { existsSync, readFileSync } = jest.requireActual<FileSystem>("node:fs");

const RECORDED = `${__dirname}/../fixtures/legacy`;
/** The section of the page that holds the choice of transducers. */
const SECTION = "set";

/** A text the recording holds in full, or as its digest and length. */
type RecordedText = string | { fnv1a: string; length: number };

/** How the earlier page left one element, as far as this test reads it. */
interface RecordedPatch {
  text?: RecordedText;
  html?: RecordedText;
  hidden?: boolean;
  value?: string;
}

/** What a recording started from, as far as this test reads it. */
interface RecordedScenario {
  name: string;
  seed: { v?: Record<string, SavedValue> } | null;
  steps: unknown;
  fields: Record<string, string | boolean>;
  ui: UiState;
}

interface RecordedFile {
  scenario: RecordedScenario;
  patches: Record<string, RecordedPatch | { same: string }>;
}

interface RecordedIndex {
  schemes: string[];
  scenarios: { name: string }[];
  omitted: Record<string, string>;
}

const read = <T>(path: string): T => JSON.parse(readFileSync(`${RECORDED}/${path}`, "utf8"));
const index = read<RecordedIndex>("index.json");

/** A section file of a scenario and scheme (`<scenario>/<scheme>`), or the file the index says it equals. */
function sectionFile(at: string): RecordedFile {
  let path = `${at}/${SECTION}.json`;
  for (let equal = index.omitted[path]; equal !== undefined; equal = index.omitted[path])
    path = equal;
  return read<RecordedFile>(path);
}

/** The patch of one element, read where a `same` says it is. */
function recorded(at: string, key: string): RecordedPatch | undefined {
  let patch = sectionFile(at).patches[key];
  for (let hops = 0; patch !== undefined && "same" in patch; hops += 1) {
    if (hops > 2) throw new Error(`${at}, ${key}: more than two "same" in a row`);
    patch = sectionFile(patch.same).patches[key];
  }
  return patch;
}

/** What a recording started from, read from a file of its own: one a section equals holds another scenario. */
function scenarioOf(name: string): RecordedScenario {
  const own = ["page", SECTION]
    .map((section) => `${name}/light/${section}.json`)
    .find((path) => existsSync(`${RECORDED}/${path}`));
  if (own === undefined) throw new Error(`${name}: no file of its own to read the scenario from`);
  return read<RecordedFile>(own).scenario;
}

/**
 * The html the script wrote, from the html the browser gave back: the browser
 * writes an attribute without a value as `name=""`, and the shell has added a
 * "?" button to each label (legacy lines 1735 to 1742, which stay in the shell).
 */
const asWritten = (html: string): string =>
  html
    .replace(
      /<button type="button" class="qm" data-help="[^"]*" aria-label="Show what this setting means">\?<\/button>/g,
      "",
    )
    .replace(/ (data-save|hidden|selected)=""/g, " $1");

/** A text the view writes against the recorded one. */
function expectText(
  written: string,
  was: RecordedText | undefined,
  normalise: (text: string) => string,
): void {
  if (typeof was !== "string") throw new Error("the recording does not hold this text in full");
  expect(written).toBe(normalise(was));
}

/** The live sonars the earlier page had: those of the Garmin LiveScope 2 and the two Accuphy ones are newer. */
const EARLIER_LIVE_KEYS = LIVE_KEYS.filter(
  (key) => !key.startsWith("lvs2_") && !key.startsWith("pinglive"),
);

/** The list of live sonars as the earlier page wrote it: without the options of the newer ones. */
const earlierLiveList = (html: string): string =>
  html.replace(/<option value="(?:lvs2_|pinglive)[a-z_0-9]*">[^<]*<\/option>/g, "");

/**
 * A preset as the earlier page had it: the Blue Bottle figures of the nosecone
 * (the dealer guide, which the earlier page rated 3) at confidence 3 again.
 */
const earlierPreset = (p: Preset): Preset => {
  const dealer = (c: Preset["down"][number]): boolean =>
    c.s === "bbm" &&
    c.c === 2 &&
    (c.src.startsWith("Blue Bottle Marine") || c.src === "Same dealer guide");
  const earlier = (list: Preset["down"]): Preset["down"] =>
    list.map((c) => (dealer(c) ? { ...c, c: 3 } : c));
  return { ...p, down: earlier(p.down) };
};

/**
 * The combination of two transducers as the earlier page made it, taken from
 * the combination the page makes now (the one difference of the decision of
 * 2026-12-02): a frequency both have is listed once, with the first one's
 * figures and no mark, and the second one's row for it (one of the last rows of the list) is left out; the note
 * ends with the earlier sentence. Nothing else is changed, so the recording
 * still holds every other figure, label and order of the lists.
 */
function earlierCombination(first: string, second: string): Preset {
  const p = combined(first, second);
  const [a, b] = [primary(first), secondary(first, second)];
  if (b === null) return p;
  const unmarked = (c: Cone, short: string): string => c.f.replace(` (${short})`, "");
  const key = (c: Cone, short: string): string =>
    `${c.n || ""}|${unmarked(c, short).replace(/ CHIRP$/, "")}`;
  const list = (rows: readonly Cone[]): Cone[] => {
    const shared = new Set(
      rows.filter((c) => !c.sec && c.f.endsWith(` (${a.short})`)).map((c) => key(c, a.short)),
    );
    return rows
      .filter((c) => !(c.sec && shared.has(key(c, b.short))))
      .map((c) => (c.sec || !shared.has(key(c, a.short)) ? c : { ...c, f: unmarked(c, a.short) }));
  };
  const note = p.note.endsWith(NOTE_SHARED)
    ? `${p.note.slice(0, -NOTE_SHARED.length)}${NOTE_ADDED}`
    : p.note;
  return { ...p, note, cone: list(p.cone), down: list(p.down), side: list(p.side) };
}

/** The scenarios that choose transducers, and the two the others refer to. */
const CHOSEN = index.scenarios
  .map((scenario) => scenario.name)
  .filter(
    (name) =>
      /^(preset|second|live)-/.test(name) ||
      ["defaults", "all-open", "align-center"].includes(name),
  );

describe("against the recorded page", () => {
  it("reads the scenarios that choose a transducer, in light and dark", () => {
    expect(CHOSEN).toEqual([
      "defaults",
      "all-open",
      "preset-lowrance-nose",
      "preset-hb-xm9hw",
      "preset-hb-xm14hw",
      "preset-hb-xm14cmsi",
      "preset-hb-xnt9hw150",
      "preset-hb-xm920",
      "preset-other",
      "second-lowrance-with-lowrance-nose",
      "second-lowrance-nose-with-lowrance",
      "second-hb-xm9hw-with-hb-xm14hw",
      "second-hb-xm14hw-with-hb-xm14cmsi",
      "second-hb-xm14cmsi-with-hb-xnt9hw150",
      "second-hb-xnt9hw150-with-hb-xm920",
      "second-hb-xm920-with-hb-xm9hw",
      "live-at2-single",
      "live-at2xl",
      "live-at2xl-single",
      "live-other",
      "live-lvs34",
      "live-ml2",
      "live-at2-with-other",
      "align-center",
    ]);
    expect(index.schemes).toEqual(["light", "dark"]);
  });

  it("covers every imaging preset, seven pairs, every live sonar and both ways of aiming", () => {
    const scenarios = CHOSEN.map(scenarioOf);
    const chosen = (field: string) =>
      [...new Set(scenarios.map((s) => String(s.fields[field])))].sort();
    expect(chosen("img-p")).toEqual([...IMAGING_KEYS].sort());
    expect(chosen("live-p")).toEqual([...EARLIER_LIVE_KEYS].sort());
    expect(chosen("ssalign")).toEqual(["center", "inner"]);
    expect(scenarios.filter((s) => s.fields["img-s"] !== "")).toHaveLength(7);
  });

  describe.each(
    CHOSEN.flatMap((name) => index.schemes.map((scheme): [string, string] => [name, scheme])),
  )("%s, %s", (name, scheme) => {
    const scenario = scenarioOf(name);
    const field = (id: string): string => String(scenario.fields[id]);
    const first = field("img-p");
    const second = field("img-s");
    const live = field("live-p");
    // The angles are written while the page loads, before the field of the aim exists: from the saved value.
    const view: SectionView = {
      ...primaryView(),
      ...secondaryView(first, second),
      ...liveView(first, live),
      ...namesView(namesOf(first, live)),
      ...anglesView(
        earlierPreset(earlierCombination(first, second)),
        alignOf(null, scenario.seed?.v?.ssalign),
      ),
      ...liveAnglesView(livePreset(live)),
    };

    it("starts from a saved state alone, so that the fields say what the functions were given", () => {
      expect(scenario.name).toBe(name);
      expect(scenario.steps).toBeNull();
    });

    it("writes the keys of KEYS, and the recording has them all", () => {
      expect(Object.keys(view).sort()).toEqual([...KEYS].sort());
      for (const key of KEYS) expect(recorded(`${name}/${scheme}`, key)).toBeDefined();
    });

    it.each([...KEYS])("leaves %s as the earlier page left it", (key) => {
      const patch = { ...(view[key] ?? {}) };
      if (key === "live-p" && patch.html !== undefined) patch.html = earlierLiveList(patch.html);
      const was = recorded(`${name}/${scheme}`, key) ?? {};
      expect(Object.keys(patch).length).toBeGreaterThan(0);
      // Three texts of the presets are put back as the recordings hold them (`earlier-wording.ts`).
      if (patch.html !== undefined) expectText(asEarlier(patch.html), was.html, asWritten);
      if (patch.text !== undefined) expectText(asEarlier(patch.text), was.text, (text) => text);
      if (patch.value !== undefined) expect(patch.value).toBe(was.value);
      if (patch.hidden !== undefined) expect(patch.hidden).toBe(was.hidden);
      expect(
        Object.keys(patch).filter((facet) => !["html", "text", "value", "hidden"].includes(facet)),
      ).toEqual([]);
    });

    it("leaves the chosen frequencies the page saved as they are", () => {
      const { f2d, fds, ssf } = scenario.ui;
      expect(frequencyChoice(scenario.ui, combined(first, second))).toEqual({ f2d, fds, ssf });
    });
  });
});
