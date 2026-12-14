/**
 * The preset data against the earlier page's (legacy/src/p2.js, lines 41 to 121
 * and 168 to 169). Every expected value here was printed by those lines
 * themselves, run unchanged in Node; a long text is held as its digest and its
 * length. The texts themselves are compared, in full, with the recorded page in
 * `transducers.test.ts`.
 */
import { EX, HB_SRC, IBR, IMG, LBR, LIVE } from "./presets";
import type { ConeData, LiveData, PresetData } from "./types";

/** FNV-1a, 32 bit, over the UTF-8 bytes, as eight hex digits (the digest of fixtures/README.md). */
function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) {
    h = Math.imul(h ^ byte, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** A text as the expected values hold it: its digest and its length. */
const digest = (text: string): [string, number] => [fnv1a(text), text.length];

/** One frequency as a line: name (`-` when it has none), frequency, angle, depth or range (empty when it has none). */
const line = (c: ConeData): string =>
  [c.n === undefined ? "-" : c.n, c.f, c.a, c.r === undefined ? "" : c.r].join("|");

/** The source texts of a preset's frequencies, in the order 2D, down, side. */
const sources = (p: PresetData): string =>
  [...p.cone, ...p.down, ...p.side].map((c) => c.src).join("\n");

interface ExpectedImaging {
  label: string;
  names: { side: string; down: string };
  edge: number;
  edgeSrc: string;
  note: [string, number];
  cone: string[];
  down: string[];
  side: string[];
  src: [string, number];
}

const LOWRANCE_NAMES = { side: "SideScan", down: "DownScan" };
const HUMMINBIRD_NAMES = { side: "Side Imaging", down: "Down Imaging" };
const HB_CHIRP = ["CHIRP Wide|140–200 kHz|42|", "CHIRP Narrow|180–240 kHz|25|"];
const EDGE_FAN = "Not published; set so the fan reaches straight down";
const EDGE_WIDEST = "Not published; set so the widest fan reaches straight down";

const IMAGING: Record<string, ExpectedImaging> = {
  lowrance: {
    label: "Lowrance Active Imaging HD 3-in-1 (Medium/High)",
    names: LOWRANCE_NAMES,
    edge: 5,
    edgeSrc: "An example",
    // The earlier page's was ["f54cdc0f", 497]: the note now says "as far as could be found" before "Lowrance publishes no beam angles".
    note: ["a64a8ae0", 523],
    cone: ["Medium CHIRP|83 kHz|50|305", "High CHIRP|200 kHz|20|305"],
    down: ["-|700 kHz CHIRP|51|46", "-|1200 kHz CHIRP|30|27"],
    side: ["-|455 kHz CHIRP|85|91", "-|1075 kHz CHIRP|36|46"],
    src: ["fb22af8f", 432],
  },
  lowrance_nose: {
    label: "Lowrance Active Imaging 3-in-1 (Recon nosecone)",
    names: LOWRANCE_NAMES,
    edge: 5,
    edgeSrc: "An example",
    // The earlier page's was ["9b7ea9a4", 445]: the same qualifier as above.
    note: ["d385c64b", 471],
    cone: ["Medium CHIRP|83 kHz|50|305", "High CHIRP|200 kHz|20|305"],
    down: ["-|455 kHz|75|91", "-|800 kHz|45|91"],
    side: ["-|455 kHz|85|91", "-|800 kHz|48|46"],
    src: ["495b85ab", 417],
  },
  hb_xm9hw: {
    label: "Humminbird XM 9 HW MSI T",
    names: HUMMINBIRD_NAMES,
    edge: 4,
    edgeSrc: EDGE_FAN,
    note: ["5cccc963", 406],
    cone: HB_CHIRP,
    down: ["-|455 kHz|75|122", "-|800 kHz|45|38", "-|MEGA Imaging+|75|61"],
    side: ["-|455 kHz|86|244", "-|800 kHz|86|76", "-|MEGA Imaging+|86|122"],
    src: ["b90cb14d", 575],
  },
  hb_xm14hw: {
    label: "Humminbird XM 14 HW MSI T",
    names: HUMMINBIRD_NAMES,
    edge: 4,
    edgeSrc: EDGE_WIDEST,
    note: ["5cccc963", 406],
    cone: HB_CHIRP,
    down: ["-|455 kHz|75|122", "-|800 kHz|45|38", "-|MEGA Imaging+|75|76"],
    side: ["-|455 kHz|86|244", "-|800 kHz|55|76", "-|MEGA Imaging+|86|152"],
    src: ["b90cb14d", 575],
  },
  hb_xm14cmsi: {
    label: "Humminbird XM 14 HW CMSI T",
    names: HUMMINBIRD_NAMES,
    edge: 15,
    edgeSrc: EDGE_FAN,
    note: ["aab6ebd3", 484],
    cone: HB_CHIRP,
    down: ["-|455 kHz|75|122", "-|MEGA Imaging+|70|61"],
    side: ["-|455 kHz|75|244", "-|MEGA Imaging+|75|122"],
    src: ["4495088d", 431],
  },
  hb_xnt9hw150: {
    label: "Humminbird XNT 9 HW MSI 150 T (HELIX 7)",
    names: HUMMINBIRD_NAMES,
    edge: 15,
    edgeSrc: EDGE_FAN,
    note: ["5cccc963", 406],
    cone: HB_CHIRP,
    down: ["-|455 kHz|75|38", "-|MEGA Imaging|75|23"],
    side: ["-|455 kHz|75|146", "-|MEGA Imaging|75|76"],
    src: ["4495088d", 431],
  },
  hb_xm920: {
    label: "Humminbird XM 9 20 MSI T",
    names: HUMMINBIRD_NAMES,
    edge: 4,
    edgeSrc: EDGE_WIDEST,
    note: ["e2bafad7", 267],
    cone: ["|83 kHz|60|", "|200 kHz|20|"],
    down: ["-|455 kHz|75|122", "-|800 kHz|45|38", "-|MEGA Imaging|75|38"],
    side: ["-|455 kHz|86|244", "-|800 kHz|55|76", "-|MEGA Imaging|86|76"],
    src: ["b90cb14d", 575],
  },
  other: {
    label: "Other imaging transducer (Garmin or anything else: enter your own)",
    names: { side: "Side imaging", down: "Down imaging" },
    edge: 5,
    edgeSrc: "Example",
    // The earlier page's was ["e0a5bc98", 148]: the note said that Garmin does not list ClearVü or SideVü beam angles; it now says what Garmin publishes and that there is no preset.
    note: ["155fbf28", 225],
    cone: ["|Low|50|", "|High|20|"],
    down: ["-|Low|75|", "-|High|45|"],
    side: ["-|Low|85|", "-|High|55|"],
    src: ["f34cedd5", 47],
  },
};

interface ExpectedLive {
  label: string;
  names: { live: string; flat: string; wide: string };
  dual: boolean;
  w: number;
  t: number;
  srcW: [string, number];
  srcT: [string, number];
}

/** What the page says of where each LiveScope 2 figure comes from (Garmin's installation instructions). */
const LS2_MANUAL = "Garmin LiveScope 2 installation instructions (LVS42, LVS44)";
const LS2_NOTE =
  "the manual does not say which number is the thickness, so the 20° is taken as it, as for the LVS34";
const LS2_W_LVS2_FORWARD = `${LS2_MANUAL}: 20 x 165 degrees in Forward mode`;
const LS2_W_LVS2_DOWN = `${LS2_MANUAL}: 20 x 180 degrees in Down and Perspective mode`;
const LS2_W_LVS2_PERSPECTIVE = LS2_W_LVS2_DOWN;
const LS2_T_LVS2_FORWARD = `${LS2_W_LVS2_FORWARD}; ${LS2_NOTE}`;
const LS2_T_LVS2_DOWN = `${LS2_W_LVS2_DOWN}; ${LS2_NOTE}`;
const LS2_T_LVS2_PERSPECTIVE = LS2_T_LVS2_DOWN;

const PINGLIVE_SRC = "Accuphy support, email, October 2026";
const PINGLIVE_MINI_SRC = "Accuphy support, email 2026-10-27, citing its product specifications";

const LIVE_SONARS: Record<string, ExpectedLive> = {
  at2: {
    label: "Lowrance ActiveTarget 2",
    names: { live: "ActiveTarget 2", flat: "Scout", wide: "Scout Wide" },
    dual: true,
    w: 135,
    t: 18,
    // The earlier page's was ["48d26de8", 73]: the same qualifier as above.
    srcW: ["7979bcc1", 99],
    srcT: ["df71cf90", 138],
  },
  at2xl: {
    label: "Lowrance ActiveTarget 2 XL",
    names: { live: "ActiveTarget 2 XL", flat: "Scout XL", wide: "Scout XL 360" },
    dual: true,
    w: 180,
    t: 20,
    srcW: ["b92ee40d", 110],
    srcT: ["ef13f23b", 58],
  },
  lvs34: {
    label: "Garmin LiveScope Plus (LVS34)",
    names: { live: "LiveScope Plus", flat: "Perspective", wide: "" },
    dual: false,
    w: 135,
    t: 20,
    srcW: ["2eb31ee6", 58],
    srcT: ["f6a0bd17", 56],
  },
  lvs2_forward: {
    label: "Garmin LiveScope 2 (LVS42, LVS44), Forward mode",
    names: { live: "LiveScope 2", flat: "Perspective", wide: "" },
    dual: false,
    w: 165,
    t: 20,
    srcW: digest(LS2_W_LVS2_FORWARD),
    srcT: digest(LS2_T_LVS2_FORWARD),
  },
  lvs2_down: {
    label: "Garmin LiveScope 2 (LVS42, LVS44), Down mode",
    names: { live: "LiveScope 2", flat: "Perspective", wide: "" },
    dual: false,
    w: 180,
    t: 20,
    srcW: digest(LS2_W_LVS2_DOWN),
    srcT: digest(LS2_T_LVS2_DOWN),
  },
  lvs2_perspective: {
    label: "Garmin LiveScope 2 (LVS42, LVS44), Perspective mode",
    names: { live: "LiveScope 2", flat: "Perspective", wide: "" },
    dual: false,
    w: 180,
    t: 20,
    srcW: digest(LS2_W_LVS2_PERSPECTIVE),
    srcT: digest(LS2_T_LVS2_PERSPECTIVE),
  },
  ml2: {
    label: "Humminbird MEGA Live 2",
    names: { live: "MEGA Live 2", flat: "Landscape", wide: "" },
    dual: false,
    w: 120,
    t: 20,
    srcW: ["14db907b", 47],
    srcT: ["e4d4de18", 35],
  },
  pinglive: {
    label: "Accuphy PingLive",
    names: { live: "PingLive", flat: "Flat mode", wide: "" },
    dual: false,
    w: 135,
    t: 20,
    srcW: digest(PINGLIVE_SRC),
    srcT: digest(PINGLIVE_SRC),
  },
  pinglive_mini: {
    label: "Accuphy PingLive Mini",
    names: { live: "PingLive Mini", flat: "Flat mode", wide: "" },
    dual: false,
    w: 39,
    t: 20,
    srcW: digest(PINGLIVE_MINI_SRC),
    srcT: digest(PINGLIVE_MINI_SRC),
  },
  other: {
    label: "Other live sonar (enter your own)",
    names: { live: "Live sonar", flat: "Flat mode", wide: "" },
    dual: false,
    w: 135,
    t: 20,
    srcW: ["12931341", 7],
    srcT: ["12931341", 7],
  },
};

describe("the two texts several presets share", () => {
  it("are the earlier page's", () => {
    expect(HB_SRC).toBe("Humminbird help article on Side Imaging transducers, measured at −10 dB");
    expect(EX).toBe("Not published; an example");
  });
});

describe("IMG: the imaging transducers", () => {
  const presets: Readonly<Record<string, PresetData>> = IMG;

  it("lists them in the order the page offers them", () => {
    expect(Object.keys(IMG)).toEqual([
      "lowrance",
      "lowrance_nose",
      "hb_xm9hw",
      "hb_xm14hw",
      "hb_xm14cmsi",
      "hb_xnt9hw150",
      "hb_xm920",
      "other",
    ]);
    expect(Object.keys(IMAGING)).toEqual(Object.keys(IMG));
  });

  it.each(Object.entries(IMAGING))(
    "%s has the earlier page's figures and texts",
    (key, expected) => {
      const preset = presets[key];
      expect(preset).toBeDefined();
      if (preset === undefined) return;
      expect({
        label: preset.label,
        names: preset.names,
        edge: preset.edge,
        edgeSrc: preset.edgeSrc,
        note: digest(preset.note),
        cone: preset.cone.map(line),
        down: preset.down.map(line),
        side: preset.side.map(line),
        src: digest(sources(preset)),
      }).toEqual(expected);
    },
  );

  it("holds nothing but the preset's own data: no confidence level, source key or brand yet", () => {
    for (const preset of Object.values(presets)) {
      expect(Object.keys(preset).sort()).toEqual([
        "cone",
        "down",
        "edge",
        "edgeSrc",
        "label",
        "names",
        "note",
        "side",
      ]);
      for (const c of [...preset.cone, ...preset.down, ...preset.side]) {
        expect(["a", "f", "n", "r", "src"]).toEqual(expect.arrayContaining(Object.keys(c)));
      }
    }
  });

  it("gives the Humminbird frequencies the one Humminbird source text", () => {
    for (const key of ["hb_xm9hw", "hb_xm14hw", "hb_xm14cmsi", "hb_xnt9hw150", "hb_xm920"]) {
      const preset = presets[key];
      expect(preset).toBeDefined();
      expect([...new Set(sources(preset ?? IMG.other).split("\n"))]).toEqual([HB_SRC]);
    }
  });
});

describe("LIVE: the live sonars", () => {
  const presets: Readonly<Record<string, LiveData>> = LIVE;

  it("lists them in the order the page offers them", () => {
    expect(Object.keys(LIVE)).toEqual([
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
    ]);
    expect(Object.keys(LIVE_SONARS)).toEqual(Object.keys(LIVE));
  });

  it.each(Object.entries(LIVE_SONARS))(
    "%s has the earlier page's figures and texts",
    (key, expected) => {
      const preset = presets[key];
      expect(preset).toBeDefined();
      if (preset === undefined) return;
      expect({
        label: preset.label,
        names: preset.names,
        dual: preset.dual,
        w: preset.w,
        t: preset.t,
        srcW: digest(preset.srcW),
        srcT: digest(preset.srcT),
      }).toEqual(expected);
      expect(Object.keys(preset).sort()).toEqual([
        "dual",
        "label",
        "names",
        "srcT",
        "srcW",
        "t",
        "w",
      ]);
    },
  );
});

describe("LIVE: Garmin LiveScope 2, one preset for each mode", () => {
  const presets: Readonly<Record<string, LiveData>> = LIVE;

  it("gives the Forward mode 165° wide and the Down and Perspective modes 180° wide, each 20° thick", () => {
    expect(
      ["lvs2_forward", "lvs2_down", "lvs2_perspective"].map((k) => [presets[k]?.w, presets[k]?.t]),
    ).toEqual([
      [165, 20],
      [180, 20],
      [180, 20],
    ]);
  });

  it("names the mode in the label and the manual in each source text, in full", () => {
    expect(presets.lvs2_forward?.label).toBe("Garmin LiveScope 2 (LVS42, LVS44), Forward mode");
    expect(presets.lvs2_down?.label).toBe("Garmin LiveScope 2 (LVS42, LVS44), Down mode");
    expect(presets.lvs2_perspective?.label).toBe(
      "Garmin LiveScope 2 (LVS42, LVS44), Perspective mode",
    );
    expect(presets.lvs2_forward?.srcW).toBe(
      "Garmin LiveScope 2 installation instructions (LVS42, LVS44): 20 x 165 degrees in Forward mode",
    );
    expect(presets.lvs2_down?.srcT).toBe(
      "Garmin LiveScope 2 installation instructions (LVS42, LVS44): 20 x 180 degrees in Down and Perspective mode; the manual does not say which number is the thickness, so the 20° is taken as it, as for the LVS34",
    );
  });

  it("is not a preset for two transducers and names its modes as the LiveScope Plus does", () => {
    for (const key of ["lvs2_forward", "lvs2_down", "lvs2_perspective"]) {
      expect(presets[key]?.dual).toBe(false);
      expect(presets[key]?.names).toEqual({ live: "LiveScope 2", flat: "Perspective", wide: "" });
    }
  });
});

describe("LIVE: Accuphy PingLive and PingLive Mini", () => {
  const presets: Readonly<Record<string, LiveData>> = LIVE;

  it("gives the PingLive a fan 135° wide and 20° thick, from Accuphy's support mail of October 2026", () => {
    expect(presets.pinglive).toEqual({
      label: "Accuphy PingLive",
      names: { live: "PingLive", flat: "Flat mode", wide: "" },
      dual: false,
      w: 135,
      t: 20,
      srcW: "Accuphy support, email, October 2026",
      srcT: "Accuphy support, email, October 2026",
    });
  });

  it("gives the Mini a fan 39° wide and 20° thick, from the support mail of 2026-10-27 citing the product specifications", () => {
    expect(presets.pinglive_mini).toEqual({
      label: "Accuphy PingLive Mini",
      names: { live: "PingLive Mini", flat: "Flat mode", wide: "" },
      dual: false,
      w: 39,
      t: 20,
      srcW: "Accuphy support, email 2026-10-27, citing its product specifications",
      srcT: "Accuphy support, email 2026-10-27, citing its product specifications",
    });
  });

  it("names no person and no address in the sources", () => {
    for (const key of ["pinglive", "pinglive_mini"]) {
      for (const text of [presets[key]?.srcW, presets[key]?.srcT]) {
        expect(text).not.toMatch(/@|https?:/);
      }
    }
  });
});

describe("the brand maps", () => {
  it("IBR gives each imaging transducer its brand and its short name", () => {
    expect(IBR).toEqual({
      lowrance: ["lowrance", "transom HD"],
      lowrance_nose: ["lowrance", "nosecone"],
      hb_xm9hw: ["humminbird", "XM 9 HW"],
      hb_xm14hw: ["humminbird", "XM 14 HW"],
      hb_xm14cmsi: ["humminbird", "XM 14 CMSI"],
      hb_xnt9hw150: ["humminbird", "XNT 9 HW"],
      hb_xm920: ["humminbird", "XM 9 20"],
      other: ["other", "other"],
    });
    expect(Object.keys(IBR)).toEqual(Object.keys(IMG));
  });

  it("LBR gives each live sonar its brand", () => {
    expect(LBR).toEqual({
      at2: "lowrance",
      at2xl: "lowrance",
      lvs34: "garmin",
      lvs2_forward: "garmin",
      lvs2_down: "garmin",
      lvs2_perspective: "garmin",
      ml2: "humminbird",
      pinglive: "accuphy",
      pinglive_mini: "accuphy",
      other: "other",
    });
    expect(Object.keys(LBR)).toEqual(Object.keys(LIVE));
  });
});
