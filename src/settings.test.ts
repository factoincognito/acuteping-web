/**
 * Settings against the earlier page (legacy/src/p2.js, lines 11 and 235 to
 * 273), in two ways. The expected values of the first part were printed by
 * those lines themselves, run unchanged in Node against a stand-in for the
 * page's elements. The second part compares what the functions write with what
 * the earlier page wrote when it was recorded in a browser (`fixtures/legacy/`),
 * in every scenario of the set.
 */

import { createFormatter } from "./format";
import {
  checkSettings,
  equipment,
  equipmentView,
  hiddenFor,
  isModified,
  KEYS,
  KNOTS,
  NO_DATA,
  num,
  parseSettings,
  SPEED_IS_ZERO,
  settingsView,
  sideAnglesFit,
  speedFromMs,
  speedLabel,
} from "./settings";
import { livePreset, merged, primary, THICKNESS, TRANSDUCERS } from "./transducers";
import type {
  Cone,
  Equipment,
  RawFields,
  SavedValue,
  SectionView,
  Settings,
  SettingsMessages,
} from "./types";

/** FNV-1a, 32 bit, over the UTF-8 bytes, as eight hex digits (the digest of fixtures/README.md). */
function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) {
    h = Math.imul(h ^ byte, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** A number as the expected values hold it: JSON has no NaN, no infinity and no minus zero. */
const shown = (v: number): string => (Object.is(v, -0) ? "-0" : String(v));

/** Settings as JSON, with the numbers JSON cannot hold as `shown` writes them. */
const asJson = (a: Settings): string =>
  JSON.stringify(a, (_key, v: unknown) =>
    typeof v === "number" && (!Number.isFinite(v) || Object.is(v, -0)) ? shown(v) : v,
  );

const NUMBERS = [
  "dep",
  "sog",
  "ssr",
  "atr",
  "zt",
  "dst",
  "sso",
  "sst",
  "atw",
  "att",
  "atsb",
  "atfa",
] as const;

/** Settings on one line: the twelve numbers, the unit, the speed in m/s, the angles and the widest side fan. */
function line(a: Settings): string {
  const angles = (list: Settings["cone"]): string => list.map((c) => shown(c.a)).join(",");
  return `${NUMBERS.map((k) => shown(a[k])).join("|")} ${a.sogu} ms=${shown(a.ms)} cone=${angles(
    a.cone,
  )} down=${angles(a.down)} side=${angles(a.side)} swmax=${shown(a.swmax)}`;
}

/**
 * The first transducer joined with any second one, as the earlier page's `PC` joins them: also a
 * second of another brand. The page itself takes only a second of the first one's brand;
 * the digests below are of the joined presets, so they hold for any pair.
 */
function combined(first: string, second: string): ReturnType<typeof merged> {
  const s = Object.entries(TRANSDUCERS).find(([key]) => key === second)?.[1];
  return s && second !== first ? merged(primary(first), s) : primary(first);
}

/**
 * The fields of the page as it starts, for the given transducers, with some
 * changed: each angle field holds its preset's angle (legacy lines 209 to 220).
 */
function fieldsOf(over: RawFields = {}, first = "lowrance", second = "", live = "at2"): RawFields {
  const p = combined(first, second);
  const l = livePreset(live);
  const fields: Record<string, SavedValue> = {
    "img-p": first,
    "img-s": second,
    "live-p": live,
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
    atw: String(l.w),
    att: String(l.t),
  };
  for (const [i, c] of p.cone.entries()) fields[`cone${i}`] = String(c.a);
  for (const [i, c] of p.down.entries()) fields[`down${i}`] = String(c.a);
  for (const [i, c] of p.side.entries()) fields[`side${i}`] = String(c.a);
  return { ...fields, ...over };
}

/** The settings and the equipment of a page with the given fields. */
const settingsOf = (fields: RawFields): Settings =>
  parseSettings(fields, combined(String(fields["img-p"]), String(fields["img-s"])));
const equipmentOf = (fields: RawFields): Equipment =>
  equipment(fields, livePreset(String(fields["live-p"])));
const messagesOf = (fields: RawFields): SettingsMessages =>
  checkSettings(settingsOf(fields), equipmentOf(fields));

/** The flags of an equipment as six digits, in the order of its keys. */
const flags = (eq: Equipment): string =>
  Object.values(eq)
    .map((on) => (on === true ? "1" : on === false ? "0" : "?"))
    .join("");

const OFF = {
  ss: { "eq-ss": false },
  "2d": { "eq-2d": false },
  ds: { "eq-ds": false },
  at: { "eq-at": false },
} as const;

/** A no-break space, which a field's text is trimmed of like any other white space. */
const NBSP = String.fromCharCode(0xa0);

describe('num: a field\'s text as a number (docs/SPEC.md 3.1, "Input parsing")', () => {
  // the text of the field, the number as `shown` writes it
  it.each([
    ["10", "10"],
    [" 10 ", "10"],
    ["\t7\n", "7"],
    ["0.5", "0.5"],
    [".5", "0.5"],
    ["5.", "5"],
    ["0,5", "0.5"],
    [",5", "0.5"],
    ["5,", "5"],
    ["0,", "0"],
    ["-5", "-5"],
    ["-0", "-0"],
    ["-.5", "-0.5"],
    ["-0,5", "-0.5"],
    ["-5.", "-5"],
    ["0", "0"],
    ["007", "7"],
    ["00.50", "0.5"],
    ["-007,5", "-7.5"],
    // the true minus sign (U+2212) that sv-SE prints before a negative number
    ["−5", "-5"],
    ["−0,5", "-0.5"],
    ["−5.25", "-5.25"],
    ["−.5", "-0.5"],
    ["−5,", "-5"],
    ["−0", "-0"],
    ["−007,5", "-7.5"],
    [` −5${NBSP}`, "-5"],
    ["12345678901234567890", "12345678901234567000"],
    [`${NBSP}5${NBSP}`, "5"],
  ])("%j is a number: %s", (text, number) => {
    expect(shown(num(text))).toBe(number);
  });

  // error paths: text that is no number gets the field's message
  it.each([
    ["1,5e1"],
    ["1e3"],
    ["1E3"],
    ["1e1"],
    ["1e-2"],
    ["1e+2"],
    ["1e308"],
    ["1e309"],
    ["0x10"],
    ["0X1f"],
    ["0b11"],
    ["0o17"],
    ["+5"],
    ["+1"],
    ["+0"],
    ["1,234,5"],
    ["1.234,5"],
    ["1,,2"],
    ["1..2"],
    ["1.2.3"],
    ["1.5,5"],
    ["1 000"],
    ["1_000"],
    ["--5"],
    ["- 5"],
    ["5-"],
    ["1-1"],
    ["-"],
    ["-."],
    ["-,"],
    ["."],
    [","],
    [""],
    [" "],
    ["   "],
    ["abc"],
    ["5m"],
    ["12abc"],
    ["NaN"],
    ["Infinity"],
    ["-Infinity"],
    ["true"],
    ["on"],
    ["null"],
    ["١"],
    ["５"],
    // the true minus sign counts only as the first character: after it, doubled, or alone it is no number
    ["5\u2212"],
    ["1\u22121"],
    ["1\u22125,5"],
    ["\u2212\u22125"],
    ["-\u22125"],
    ["\u2212-5"],
    ["\u2212 5"],
    ["\u2212"],
    ["\u2212,"],
    ["\u2212."],
    ["+\u22125"],
    ["\u22121e3"],
    [`1${"0".repeat(400)}`],
  ])("%j is no number", (text) => {
    expect(num(text)).toBeNaN();
  });

  it("is no number for a field that is not there", () => {
    expect(num(undefined)).toBeNaN();
  });

  it("reads a comma decimal as the number of the point decimal, and what sv-SE prints reads back", () => {
    const sv = createFormatter("sv-SE");
    expect([num("12,5"), num("12.5"), num("-0,25")]).toEqual([12.5, 12.5, -0.25]);
    expect([sv.num(12.5, 1), sv.num(0.05, 2), sv.num(1234.5, 1)]).toEqual([
      "12,5",
      "0,05",
      "1234,5",
    ]);
    expect([num(sv.num(12.5, 1)), num(sv.num(0.05, 2)), num(sv.num(1234.5, 1))]).toEqual([
      12.5, 0.05, 1234.5,
    ]);
  });

  it("reads a negative number that sv-SE prints back as that number", () => {
    const sv = createFormatter("sv-SE");
    expect(sv.num(-5.5, 1)).toBe("−5,5");
    expect([num(sv.num(-5.5, 1)), num(sv.num(-0.05, 2)), num(sv.num(-1234.5, 1))]).toEqual([
      -5.5, -0.05, -1234.5,
    ]);
  });
});

describe("equipment: which sonars the boat has (lines 236 to 239)", () => {
  const TICKS = ["eq-ss", "eq-2d", "eq-ds", "eq-at"] as const;

  // the live sonar, the choice of one or two transducers, `dual` and `atw` when the live sonar is ticked
  it.each([
    ["at2", "2", "11"],
    ["at2", "1", "10"],
    ["at2", "", "10"],
    ["at2", " 2", "10"],
    ["at2", "02", "10"],
    ["at2", "2.0", "10"],
    ["at2xl", "2", "11"],
    ["at2xl", "1", "10"],
    ["at2xl", "", "10"],
    ["at2xl", " 2", "10"],
    ["lvs34", "2", "00"],
    ["lvs34", "1", "00"],
    ["lvs34", "", "00"],
    ["ml2", "2", "00"],
    ["ml2", "1", "00"],
    ["ml2", "", "00"],
    ["other", "2", "00"],
    ["other", "1", "00"],
    ["other", "", "00"],
    ["", "2", "11"],
    ["", "1", "10"],
    ["", "", "10"],
    ["nope", "2", "11"],
    ["nope", "1", "10"],
    ["nope", "", "10"],
  ])("live sonar %j with %j transducers: every combination of ticks", (live, n, tail) => {
    for (let bits = 0; bits < 16; bits += 1) {
      const ticks: Record<string, SavedValue> = {};
      for (const [i, id] of TICKS.entries()) ticks[id] = Boolean(bits & (8 >> i));
      const fields = fieldsOf({ ...ticks, "live-p": live, "at-n": n });
      // The four ticks pass through; `dual` and `atw` need the live sonar ticked.
      const expected = TICKS.map((id) => (ticks[id] ? "1" : "0")).join("");
      expect(flags(equipmentOf(fields))).toBe(expected + (ticks["eq-at"] ? tail : "00"));
    }
  });

  it("has the keys ss, 2d, ds, at, dual and atw, in that order", () => {
    expect(Object.keys(equipmentOf(fieldsOf()))).toEqual(["ss", "2d", "ds", "at", "dual", "atw"]);
  });

  it("reads a tick box that is not there as not ticked", () => {
    // Not from the earlier page, which always has the tick boxes and throws without
    // one: with no element to read, the port reads none as ticked.
    expect(equipment({}, livePreset("at2"))).toEqual({
      ss: false,
      "2d": false,
      ds: false,
      at: false,
      dual: false,
      atw: false,
    });
  });
});

describe("parseSettings: the fields as numbers (lines 240 to 248)", () => {
  it("reads the page as it starts", () => {
    expect(asJson(settingsOf(fieldsOf()))).toBe(
      '{"dep":10,"sog":2,"ssr":40,"atr":30,"zt":0.5,"dst":3,"sso":5,"sst":2,"atw":135,"att":18,"atsb":20,"atfa":45,"sogu":"kn","ms":1.028888888888889,"cone":[{"f":"83 kHz","n":"Medium CHIRP","r":305,"a":50,"def":50},{"f":"200 kHz","n":"High CHIRP","r":305,"a":20,"def":20}],"down":[{"f":"700 kHz CHIRP","r":46,"a":51,"def":51},{"f":"1200 kHz CHIRP","r":27,"a":30,"def":30}],"side":[{"f":"455 kHz CHIRP","r":91,"a":85,"def":85},{"f":"1075 kHz CHIRP","r":46,"a":36,"def":36}],"swmax":85}',
    );
  });

  it("has the twelve numbers, the unit, the speed, the three lists and the widest fan, in that order", () => {
    const a = settingsOf(fieldsOf());
    expect(Object.keys(a)).toEqual([...NUMBERS, "sogu", "ms", "cone", "down", "side", "swmax"]);
    // Only a 2D frequency carries its name.
    expect(a.cone.map((c) => Object.keys(c).join(","))).toEqual(["f,n,r,a,def", "f,n,r,a,def"]);
    expect(a.down.map((c) => Object.keys(c).join(","))).toEqual(["f,r,a,def", "f,r,a,def"]);
    expect(a.side.map((c) => Object.keys(c).join(","))).toEqual(["f,r,a,def", "f,r,a,def"]);
  });

  // first, second, digest and length of the settings as JSON, each angle field at its preset's angle.
  // A frequency both transducers have is listed for each (the decision of 2026-12-02), so the pairs
  // that share one have more rows than the earlier page's; the XM 9 20 with Other shares none.
  it.each([
    ["lowrance", "", "35aea82b", 478],
    ["lowrance_nose", "", "1ba45c33", 452],
    ["hb_xm9hw", "", "63e93432", 538],
    ["hb_xm14hw", "", "36fbdcc9", 538],
    ["hb_xm14cmsi", "", "aa8e5dc6", 461],
    ["hb_xnt9hw150", "", "e685efdd", 457],
    ["hb_xm920", "", "7b0aaaa9", 504],
    ["other", "", "e137cbcb", 366],
    ["lowrance", "lowrance_nose", "eff57aa2", 854],
    ["lowrance_nose", "lowrance", "9c851438", 860],
    ["hb_xm9hw", "hb_xm14hw", "7e1b0426", 1063],
    ["hb_xm920", "hb_xm9hw", "7a6be850", 981],
    ["hb_xnt9hw150", "hb_xm920", "69478cc3", 904],
    ["hb_xm920", "other", "14bb9667", 737],
    ["", "", "35aea82b", 478],
    ["nope", "nope", "35aea82b", 478],
  ])("%j with %j gives the earlier page's settings", (first, second, fnv, length) => {
    const json = asJson(settingsOf(fieldsOf({}, first, second)));
    expect([fnv1a(json), json.length]).toEqual([fnv, length]);
  });

  // what is tested, the fields changed, the settings as `line` writes them
  const cases: [string, RawFields, string][] = [
    [
      "the defaults",
      {},
      "10|2|40|30|0.5|3|5|2|135|18|20|45 kn ms=1.028888888888889 cone=50,20 down=51,30 side=85,36 swmax=85",
    ],
    [
      "speed in km/h",
      { sogu: "kmh", sog: "7.2" },
      "10|7.2|40|30|0.5|3|5|2|135|18|20|45 kmh ms=2 cone=50,20 down=51,30 side=85,36 swmax=85",
    ],
    [
      "a unit that is neither is km/h",
      { sogu: "mps", sog: "7.2" },
      "10|7.2|40|30|0.5|3|5|2|135|18|20|45 mps ms=2 cone=50,20 down=51,30 side=85,36 swmax=85",
    ],
    [
      "no unit is km/h",
      { sogu: "", sog: "7.2" },
      "10|7.2|40|30|0.5|3|5|2|135|18|20|45  ms=2 cone=50,20 down=51,30 side=85,36 swmax=85",
    ],
    [
      "one knot",
      { sog: "1" },
      "10|1|40|30|0.5|3|5|2|135|18|20|45 kn ms=0.5144444444444445 cone=50,20 down=51,30 side=85,36 swmax=85",
    ],
    [
      "knots, a speed that is no number",
      { sog: "abc" },
      "10|NaN|40|30|0.5|3|5|2|135|18|20|45 kn ms=NaN cone=50,20 down=51,30 side=85,36 swmax=85",
    ],
    [
      "km/h, a blank speed",
      { sogu: "kmh", sog: " " },
      "10|NaN|40|30|0.5|3|5|2|135|18|20|45 kmh ms=NaN cone=50,20 down=51,30 side=85,36 swmax=85",
    ],
    [
      "commas, a trailing point and a leading comma",
      {
        dep: "12,5",
        sog: "2",
        ssr: "100",
        atr: " 30 ",
        zt: ",5",
        dst: "2,5",
        sso: "5,0",
        sst: "2",
        atw: "135",
        att: "18.",
        atsb: "20",
        atfa: "45,0",
      },
      "12.5|2|100|30|0.5|2.5|5|2|135|18|20|45 kn ms=1.028888888888889 cone=50,20 down=51,30 side=85,36 swmax=85",
    ],
    [
      "leading zeros are numbers",
      { dep: "007", sog: "02,0", zt: "00,5", atw: "0135" },
      "7|2|40|30|0.5|3|5|2|135|18|20|45 kn ms=1.028888888888889 cone=50,20 down=51,30 side=85,36 swmax=85",
    ],
    [
      "exponents, hex, binary, octal and a plus sign are no numbers",
      {
        dep: "1e1",
        sog: "0x2",
        ssr: "1e2",
        atr: "0b11",
        zt: "0o17",
        dst: "+2",
        sso: "1E3",
        sst: "+0",
        atw: "1.35e2",
        att: "-",
        atsb: "0x14",
        atfa: ".",
      },
      "NaN|NaN|NaN|NaN|NaN|NaN|NaN|NaN|NaN|NaN|NaN|NaN kn ms=NaN cone=50,20 down=51,30 side=85,36 swmax=85",
    ],
    [
      "an angle of a frequency typed as an exponent or hex is no number, and the widest fan is none",
      { cone0: "5e1", down0: "0x33", side0: "8.5e1" },
      "10|2|40|30|0.5|3|5|2|135|18|20|45 kn ms=1.028888888888889 cone=NaN,20 down=NaN,30 side=NaN,36 swmax=NaN",
    ],
    [
      "every number blank",
      {
        dep: "",
        sog: "",
        ssr: "",
        atr: "",
        zt: "",
        dst: "",
        sso: "",
        sst: "",
        atw: "",
        att: "",
        atsb: "",
        atfa: "",
        cone0: "",
        cone1: "",
        down0: "",
        down1: "",
        side0: "",
        side1: "",
      },
      "NaN|NaN|NaN|NaN|NaN|NaN|NaN|NaN|NaN|NaN|NaN|NaN kn ms=NaN cone=NaN,NaN down=NaN,NaN side=NaN,NaN swmax=NaN",
    ],
    [
      "one side fan no number: no widest fan",
      { side1: "x" },
      "10|2|40|30|0.5|3|5|2|135|18|20|45 kn ms=1.028888888888889 cone=50,20 down=51,30 side=85,NaN swmax=NaN",
    ],
    [
      "the second side fan the widest",
      { side0: "30", side1: "70" },
      "10|2|40|30|0.5|3|5|2|135|18|20|45 kn ms=1.028888888888889 cone=50,20 down=51,30 side=30,70 swmax=70",
    ],
    [
      "negative and zero angles",
      { cone0: "-5", down1: "0", side0: "-0" },
      "10|2|40|30|0.5|3|5|2|135|18|20|45 kn ms=1.028888888888889 cone=-5,20 down=51,0 side=-0,36 swmax=36",
    ],
    [
      "one comma or point only is a decimal separator",
      { dep: "1,234,5", sog: "1.234,5", ssr: "1,5e1" },
      "NaN|NaN|NaN|30|0.5|3|5|2|135|18|20|45 kn ms=NaN cone=50,20 down=51,30 side=85,36 swmax=85",
    ],
  ];

  it.each(cases)("%s", (_about, over, expected) => {
    expect(line(settingsOf(fieldsOf(over)))).toBe(expected);
  });

  it("reads a field that is not there as no number", () => {
    const { cone1: _cone1, side0: _side0, dep: _dep, atfa: _atfa, ...fields } = fieldsOf();
    expect(line(settingsOf(fields))).toBe(
      "NaN|2|40|30|0.5|3|5|2|135|18|20|NaN kn ms=1.028888888888889 cone=50,NaN down=51,30 side=NaN,36 swmax=NaN",
    );
  });

  it("reads a page without the unit field as one with no unit, which is km/h", () => {
    // Not from the earlier page, which always has the field and throws without it.
    const { sogu: _sogu, ...fields } = fieldsOf({ sog: "7.2" });
    expect(line(settingsOf(fields))).toBe(
      "10|7.2|40|30|0.5|3|5|2|135|18|20|45  ms=2 cone=50,20 down=51,30 side=85,36 swmax=85",
    );
  });

  it("reads a tick box where a number is asked as no number", () => {
    expect(line(settingsOf(fieldsOf({ dep: true, cone0: false })))).toBe(
      "NaN|2|40|30|0.5|3|5|2|135|18|20|45 kn ms=1.028888888888889 cone=NaN,20 down=51,30 side=85,36 swmax=85",
    );
  });

  it("has minus infinity as the widest fan of a transducer without side frequencies", () => {
    // No preset is without them; this is what the earlier page's `Math.max.apply(null, [])` gives.
    const a = parseSettings(fieldsOf(), { ...TRANSDUCERS.lowrance, side: [] });
    expect(a.side).toEqual([]);
    expect(a.swmax).toBe(Number.NEGATIVE_INFINITY);
  });

  it("names the unit that is knots", () => {
    expect(KNOTS).toBe("kn");
  });
});

/** Every message of Settings, word for word, by the key of its check. */
const MESSAGES: SettingsMessages = {
  dep: "Enter a depth greater than 0 m.",
  sog: "Enter a speed greater than 0.",
  ssr: "Enter a range greater than 0 m.",
  atr: "Enter a range greater than 0 m.",
  zt: "Enter 0 m or more.",
  a2d: "Cone angles must be from 0.1° to under 120°.",
  ads: "Fan angles must be from 0.1° to under 150°, the thickness from 0.1° to under 30°.",
  ass: "Each fan must be 0.1° or more, the upper edge 0° or more, the upper edge plus the widest fan within 90° (straight down), and the thickness from 0.1° to under 30°.",
  aat: "Fan width from 0.1° to 180°, slice thickness from 0.1° to under 90°.",
  mnt: "The forward fan center must be from 0° to 90° below horizontal, the flat beam center from 0° to under 90°.",
};

/**
 * The messages of the earlier page that this page words differently
 * (decision of 2026-12-02: a message names the real limit and agrees with its
 * check at the end values; decision of 2026-12-06: an angle is at least 0.1°),
 * by the recorded text. A check against the
 * recording reads each as its new wording; what each check accepts and refuses
 * is the same as in the recording.
 */
const REWORDED: Readonly<Record<string, string>> = {
  "Cone angles must be between 0° and 120°.": MESSAGES.a2d,
  "Fan angles must be between 0° and 150°, the thickness between 0° and 30°.": MESSAGES.ads,
  "The upper edge plus the widest fan must stay within 90° (straight down), and the thickness between 0° and 30°.":
    MESSAGES.ass,
  "Fan width 0–180°, slice thickness 0–90°.": MESSAGES.aat,
  "Both mount angles must be from 0° to 90° below horizontal.": MESSAGES.mnt,
};

/** A recorded message as this page words it. */
const asReworded = (recordedText: unknown): unknown =>
  typeof recordedText === "string" ? (REWORDED[recordedText] ?? recordedText) : recordedText;
const NO_SONAR = "Tick at least one sonar to see its sections.";
const CHECKS = Object.keys(MESSAGES);

/** The checks that have a message, as "dep sog". */
const failing = (messages: SettingsMessages): string =>
  Object.entries(messages)
    .filter(([, message]) => message !== "")
    .map(([key]) => key)
    .join(" ");

/** The messages of the given checks, and an empty text for every other. */
function messagesFor(keys: string): SettingsMessages {
  const set = keys === "" ? [] : keys.split(" ");
  const of = (key: keyof SettingsMessages): string => (set.includes(key) ? MESSAGES[key] : "");
  return {
    dep: of("dep"),
    sog: of("sog"),
    ssr: of("ssr"),
    atr: of("atr"),
    zt: of("zt"),
    a2d: of("a2d"),
    ads: of("ads"),
    ass: of("ass"),
    aat: of("aat"),
    mnt: of("mnt"),
  };
}

/** Every check fails, when its sonar is ticked. */
const ALL_BAD: RawFields = {
  dep: "0",
  sog: "0",
  ssr: "0",
  atr: "0",
  zt: "-1",
  cone0: "0",
  down0: "0",
  side0: "0",
  atw: "0",
  atsb: "90",
};

describe("checkSettings: the validation messages (lines 249 to 263)", () => {
  // The check a row is about, what it tests, the fields changed, the checks that then have a message.
  // Every range has both its edges, valid and invalid, and each check its sonar not ticked.
  const matrix: [string, string, RawFields, string][] = [
    ["", "the defaults", {}, ""],
    // dep: over 0
    ["dep", "0", { dep: "0" }, "dep"],
    ["dep", "just over 0", { dep: "0.01" }, ""],
    ["dep", "negative", { dep: "-3" }, "dep"],
    ["dep", "minus zero", { dep: "-0" }, "dep"],
    ["dep", "blank", { dep: "" }, "dep"],
    ["dep", "a space", { dep: " " }, "dep"],
    ["dep", "text", { dep: "abc" }, "dep"],
    ["dep", "a comma decimal", { dep: "0,5" }, ""],
    ["dep", "a plain number", { dep: "1000" }, ""],
    ["dep", "an exponent is no number", { dep: "1e3" }, "dep"],
    ["dep", "a plus sign is no number", { dep: "+3" }, "dep"],
    ["dep", "a leading zero", { dep: "007" }, ""],
    ["dep", "a lone minus", { dep: "-" }, "dep"],
    ["dep", "a lone point", { dep: "." }, "dep"],
    ["dep", "a lone comma", { dep: "," }, "dep"],
    // The limits of 12,000 m and 200 kn are in src/limits.test.ts.
    ["dep", "a plain number at the limit", { dep: "12000" }, ""],
    ["dep", "an exponent at the limit is no number", { dep: "1.2e4" }, "dep"],
    ["dep", "too large to be a number", { dep: "1e309" }, "dep"],
    // sog: over 0
    ["sog", "0", { sog: "0" }, "sog"],
    ["sog", "just over 0", { sog: "0.01" }, ""],
    ["sog", "negative", { sog: "-1" }, "sog"],
    ["sog", "blank", { sog: "" }, "sog"],
    ["sog", "hex is no number", { sog: "0x2" }, "sog"],
    ["sog", "a plus sign is no number", { sog: "+2" }, "sog"],
    ["sog", "a leading zero", { sog: "02" }, ""],
    ["sog", "0 in km/h", { sog: "0", sogu: "kmh" }, "sog"],
    // ssr: over 0, with side imaging
    ["ssr", "0", { ssr: "0" }, "ssr"],
    ["ssr", "just over 0", { ssr: "0.01" }, ""],
    ["ssr", "negative", { ssr: "-1" }, "ssr"],
    ["ssr", "blank", { ssr: "" }, "ssr"],
    ["ssr", "0, side imaging not ticked", { ssr: "0", ...OFF.ss }, ""],
    // atr: over 0, with live sonar
    ["atr", "0", { atr: "0" }, "atr"],
    ["atr", "just over 0", { atr: "0.01" }, ""],
    ["atr", "negative", { atr: "-1" }, "atr"],
    ["atr", "blank", { atr: "" }, "atr"],
    ["atr", "0, live sonar not ticked", { atr: "0", ...OFF.at }, ""],
    // zt: 0 or more, with live sonar
    ["zt", "0", { zt: "0" }, ""],
    ["zt", "minus zero", { zt: "-0" }, ""],
    ["zt", "just under 0", { zt: "-0.01" }, "zt"],
    ["zt", "blank", { zt: "" }, "zt"],
    ["zt", "negative, live sonar not ticked", { zt: "-1", ...OFF.at }, ""],
    // a2d: every 2D angle from 0.1 and under 120, with 2D
    ["a2d", "first angle 0", { cone0: "0" }, "a2d"],
    ["a2d", "first angle at 0.1", { cone0: "0.1" }, ""],
    ["a2d", "first angle just under 0.1", { cone0: "0.0999" }, "a2d"],
    ["a2d", "first angle just under 120", { cone0: "119.99" }, ""],
    ["a2d", "first angle 120", { cone0: "120" }, "a2d"],
    ["a2d", "second angle 120", { cone1: "120" }, "a2d"],
    ["a2d", "second angle 0", { cone1: "0" }, "a2d"],
    ["a2d", "second angle just under 120", { cone1: "119.99" }, ""],
    ["a2d", "an angle blank", { cone1: "" }, "a2d"],
    ["a2d", "an angle negative", { cone0: "-1" }, "a2d"],
    ["a2d", "0, 2D not ticked", { cone0: "0", ...OFF["2d"] }, ""],
    // ads: every down angle from 0.1 and under 150, the thickness from 0.1 and under 30, with down imaging
    ["ads", "first angle 0", { down0: "0" }, "ads"],
    ["ads", "first angle at 0.1", { down0: "0.1" }, ""],
    ["ads", "first angle just under 0.1", { down0: "0.0999" }, "ads"],
    ["ads", "first angle just under 150", { down0: "149.99" }, ""],
    ["ads", "first angle 150", { down0: "150" }, "ads"],
    ["ads", "second angle 150", { down1: "150" }, "ads"],
    ["ads", "second angle 0", { down1: "0" }, "ads"],
    ["ads", "an angle blank", { down1: "" }, "ads"],
    ["ads", "thickness 0", { dst: "0" }, "ads"],
    ["ads", "thickness at 0.1", { dst: "0.1" }, ""],
    ["ads", "thickness just under 0.1", { dst: "0.0999" }, "ads"],
    ["ads", "thickness just under 30", { dst: "29.99" }, ""],
    ["ads", "thickness 30", { dst: "30" }, "ads"],
    ["ads", "thickness blank", { dst: "" }, "ads"],
    [
      "ads",
      "angle and thickness 0, down imaging not ticked",
      { down0: "0", dst: "0", ...OFF.ds },
      "",
    ],
    // ass: every side angle 0.1 or more, the edge 0 or more, the edge plus the widest fan 90 at
    // most (which also keeps each fan under 91), the thickness over 0 and under 30, with side imaging
    ["ass", "a fan 0", { side1: "0" }, "ass"],
    ["ass", "a fan at 0.1", { side1: "0.1" }, ""],
    ["ass", "a fan just under 0.1", { side1: "0.0999" }, "ass"],
    ["ass", "a fan negative", { side1: "-1" }, "ass"],
    ["ass", "a fan blank", { side1: "" }, "ass"],
    ["ass", "widest fan 90 with the edge at 0", { side0: "90", sso: "0" }, ""],
    ["ass", "widest fan just over 90 with the edge at 0", { side0: "90.01", sso: "0" }, "ass"],
    ["ass", "widest fan 90.99 with the edge at 0", { side0: "90.99", sso: "0" }, "ass"],
    ["ass", "widest fan 91 with the edge at 0", { side0: "91", sso: "0" }, "ass"],
    ["ass", "edge 0", { sso: "0" }, ""],
    ["ass", "edge minus zero", { sso: "-0" }, ""],
    ["ass", "edge just under 0", { sso: "-0.01" }, "ass"],
    ["ass", "edge negative with a narrow fan", { sso: "-1", side0: "40" }, "ass"],
    ["ass", "edge plus widest fan exactly 90", { sso: "5", side0: "85" }, ""],
    ["ass", "edge plus widest fan just over 90", { sso: "5.01", side0: "85" }, "ass"],
    [
      "ass",
      "the second fan the widest, past 90 with the edge",
      { side0: "30", side1: "86" },
      "ass",
    ],
    ["ass", "edge 4.9 and fan 85.1", { sso: "4.9", side0: "85.1" }, ""],
    ["ass", "edge 0.1 and fan 89.9", { sso: "0.1", side0: "89.9" }, ""],
    ["ass", "edge 30.3 and fan 59.7", { sso: "30.3", side0: "59.7" }, ""],
    ["ass", "edge blank", { sso: "" }, "ass"],
    ["ass", "thickness 0", { sst: "0" }, "ass"],
    ["ass", "thickness at 0.1", { sst: "0.1" }, ""],
    ["ass", "thickness just under 0.1", { sst: "0.0999" }, "ass"],
    ["ass", "thickness just under 30", { sst: "29.99" }, ""],
    ["ass", "thickness 30", { sst: "30" }, "ass"],
    ["ass", "a fan 0, side imaging not ticked", { side1: "0", ...OFF.ss }, ""],
    // aat: the width 0.1 or more and 180 at most, the thickness 0.1 or more and under 90, with live sonar
    ["aat", "width 0", { atw: "0" }, "aat"],
    ["aat", "width at 0.1", { atw: "0.1" }, ""],
    ["aat", "width just under 0.1", { atw: "0.0999" }, "aat"],
    ["aat", "width 180", { atw: "180" }, ""],
    ["aat", "width just over 180", { atw: "180.01" }, "aat"],
    ["aat", "width blank", { atw: "" }, "aat"],
    ["aat", "thickness 0", { att: "0" }, "aat"],
    ["aat", "thickness at 0.1", { att: "0.1" }, ""],
    ["aat", "thickness just under 0.1", { att: "0.0999" }, "aat"],
    ["aat", "thickness just under 90", { att: "89.99" }, ""],
    ["aat", "thickness 90", { att: "90" }, "aat"],
    ["aat", "thickness blank", { att: "" }, "aat"],
    ["aat", "width 0, live sonar not ticked", { atw: "0", ...OFF.at }, ""],
    // mnt: the flat mount 0 or more and under 90, the forward mount 0 to 90, with live sonar
    ["mnt", "flat mount 0", { atsb: "0" }, ""],
    ["mnt", "flat mount just under 0", { atsb: "-0.01" }, "mnt"],
    ["mnt", "flat mount just under 90", { atsb: "89.99" }, ""],
    ["mnt", "flat mount 90", { atsb: "90" }, "mnt"],
    ["mnt", "flat mount blank", { atsb: "" }, "mnt"],
    ["mnt", "forward mount 0", { atfa: "0" }, ""],
    ["mnt", "forward mount just under 0", { atfa: "-0.01" }, "mnt"],
    ["mnt", "forward mount 90", { atfa: "90" }, ""],
    ["mnt", "forward mount just over 90", { atfa: "90.01" }, "mnt"],
    ["mnt", "forward mount blank", { atfa: "" }, "mnt"],
    ["mnt", "flat mount 90, live sonar not ticked", { atsb: "90", ...OFF.at }, ""],
    // several at once
    ["", "everything invalid", ALL_BAD, "dep sog ssr atr zt a2d ads ass aat mnt"],
    [
      "",
      "everything invalid, no sonar ticked",
      { ...ALL_BAD, ...OFF.ss, ...OFF["2d"], ...OFF.ds, ...OFF.at },
      "dep sog",
    ],
    [
      "",
      "everything invalid, only side imaging ticked",
      { ...ALL_BAD, ...OFF["2d"], ...OFF.ds, ...OFF.at },
      "dep sog ssr ass",
    ],
    [
      "",
      "everything invalid, only 2D ticked",
      { ...ALL_BAD, ...OFF.ss, ...OFF.ds, ...OFF.at },
      "dep sog a2d",
    ],
    [
      "",
      "everything invalid, only down imaging ticked",
      { ...ALL_BAD, ...OFF.ss, ...OFF["2d"], ...OFF.at },
      "dep sog ads",
    ],
    [
      "",
      "everything invalid, only live sonar ticked",
      { ...ALL_BAD, ...OFF.ss, ...OFF["2d"], ...OFF.ds },
      "dep sog atr zt aat mnt",
    ],
    [
      "",
      "range and angles invalid",
      { ssr: "0", atr: "0", cone0: "0", down0: "0" },
      "ssr atr a2d ads",
    ],
  ];

  it.each(matrix)("%s: %s", (_check, _about, over, keys) => {
    expect(messagesOf(fieldsOf(over))).toEqual(messagesFor(keys));
  });

  it("has a valid and an invalid row for every check, and a row with its sonar not ticked", () => {
    for (const check of CHECKS) {
      const rows = matrix.filter(([key]) => key === check);
      expect(rows.some(([, , , keys]) => keys === check)).toBe(true);
      expect(rows.some(([, , , keys]) => keys === "")).toBe(true);
      if (check !== "dep" && check !== "sog")
        expect(rows.some(([, about]) => about.endsWith("not ticked"))).toBe(true);
    }
  });

  // A transducer with three or four frequencies of a kind: the last one alone at an edge.
  it.each<[string, string, RawFields, string]>([
    ["hb_xm9hw", "", { down2: "150" }, "ads"],
    ["hb_xm9hw", "", { side2: "0" }, "ass"],
    ["hb_xm9hw", "", { down2: "149.99", side2: "86" }, ""],
    ["hb_xm920", "hb_xm9hw", { cone3: "120" }, "a2d"],
    ["hb_xm920", "hb_xm9hw", { cone3: "119.99" }, ""],
    // A frequency both have is a field for each transducer, and each is checked.
    ["hb_xm9hw", "hb_xm14hw", { side1: "0" }, "ass"],
    ["hb_xm9hw", "hb_xm14hw", { side4: "0" }, "ass"],
    ["hb_xm9hw", "hb_xm14hw", { side4: "55", down5: "75" }, ""],
    ["hb_xm9hw", "hb_xm14hw", { down5: "150" }, "ads"],
    ["hb_xm9hw", "hb_xm14hw", { cone3: "120" }, "a2d"],
  ])("%s with %j checks every frequency: %j", (first, second, over, keys) => {
    expect(failing(messagesOf(fieldsOf(over, first, second, "ml2")))).toBe(keys);
  });

  // A live sonar that takes one transducer (its preset is not dual): ticked, it is
  // checked like any other. The check, what is tested, the fields changed, the live
  // sonar, the checks that then have a message.
  it.each<[string, string, RawFields, string, string]>([
    ["atr", "range 0", { atr: "0" }, "ml2", "atr"],
    ["zt", "transducer just under 0", { zt: "-0.01" }, "lvs34", "zt"],
    ["aat", "width 0", { atw: "0" }, "other", "aat"],
    ["mnt", "flat mount 90, one transducer chosen", { atsb: "90", "at-n": "1" }, "ml2", "mnt"],
    ["mnt", "forward mount just over 90", { atfa: "90.01" }, "lvs34", "mnt"],
    ["", "nothing invalid", {}, "ml2", ""],
  ])(
    "%s: %s (%j), with the live sonar %s ticked, which takes one transducer",
    (_check, _about, over, live, keys) => {
      const fields = fieldsOf(over, "lowrance", "", live);
      expect(flags(equipmentOf(fields))).toBe("111100");
      expect(messagesOf(fields)).toEqual(messagesFor(keys));
    },
  );

  it("writes every message word for word", () => {
    expect(messagesOf(fieldsOf(ALL_BAD))).toEqual(MESSAGES);
  });

  it("has a text for each of the ten checks, in the earlier page's order", () => {
    expect(Object.keys(messagesOf(fieldsOf()))).toEqual([
      "dep",
      "sog",
      "ssr",
      "atr",
      "zt",
      "a2d",
      "ads",
      "ass",
      "aat",
      "mnt",
    ]);
  });
});

describe("checkSettings: a message names what fails, and agrees with its check at the end values", () => {
  // The message of a check, the field values that make it fail, and the words of the message
  // that name the condition that failed. Each row also has its neighbour that passes below.
  const naming: [keyof SettingsMessages, string, RawFields, string][] = [
    ["ass", "a fan of 0", { side1: "0" }, "Each fan must be 0.1° or more"],
    ["ass", "a fan of 0.0999", { side1: "0.0999" }, "Each fan must be 0.1° or more"],
    ["ass", "a blank fan", { side1: "" }, "Each fan must be 0.1° or more"],
    ["ass", "a negative fan", { side1: "-1" }, "Each fan must be 0.1° or more"],
    ["ass", "an upper edge under 0", { sso: "-0.01" }, "the upper edge 0° or more"],
    ["ass", "a blank upper edge", { sso: "" }, "the upper edge 0° or more"],
    [
      "ass",
      "the edge plus the widest fan over 90",
      { sso: "5.01", side0: "85" },
      "the upper edge plus the widest fan within 90° (straight down)",
    ],
    ["ass", "a thickness of 0", { sst: "0" }, "the thickness from 0.1° to under 30°"],
    ["ass", "a thickness of 0.0999", { sst: "0.0999" }, "the thickness from 0.1° to under 30°"],
    ["ass", "a thickness of 30", { sst: "30" }, "the thickness from 0.1° to under 30°"],
    ["aat", "a width of 0", { atw: "0" }, "Fan width from 0.1° to 180°"],
    ["aat", "a width of 0.0999", { atw: "0.0999" }, "Fan width from 0.1° to 180°"],
    ["aat", "a width over 180", { atw: "180.01" }, "Fan width from 0.1° to 180°"],
    ["aat", "a thickness of 0", { att: "0" }, "slice thickness from 0.1° to under 90°"],
    ["aat", "a thickness of 0.0999", { att: "0.0999" }, "slice thickness from 0.1° to under 90°"],
    ["aat", "a thickness of 90", { att: "90" }, "slice thickness from 0.1° to under 90°"],
    ["a2d", "a cone angle of 0", { cone0: "0" }, "Cone angles must be from 0.1° to under 120°"],
    [
      "a2d",
      "a cone angle of 0.0999",
      { cone0: "0.0999" },
      "Cone angles must be from 0.1° to under 120°",
    ],
    ["a2d", "a cone angle of 120", { cone0: "120" }, "Cone angles must be from 0.1° to under 120°"],
    [
      "ads",
      "a down angle of 0.0999",
      { down0: "0.0999" },
      "Fan angles must be from 0.1° to under 150°",
    ],
    ["ads", "a down angle of 150", { down0: "150" }, "Fan angles must be from 0.1° to under 150°"],
    ["ads", "a thickness of 0.0999", { dst: "0.0999" }, "the thickness from 0.1° to under 30°"],
    ["ads", "a thickness of 30", { dst: "30" }, "the thickness from 0.1° to under 30°"],
    ["mnt", "a flat mount of 90", { atsb: "90" }, "the flat beam center from 0° to under 90°"],
    ["mnt", "a flat mount under 0", { atsb: "-1" }, "the flat beam center from 0° to under 90°"],
    [
      "mnt",
      "a forward mount over 90",
      { atfa: "90.01" },
      "The forward fan center must be from 0° to 90°",
    ],
    [
      "mnt",
      "a forward mount under 0",
      { atfa: "-1" },
      "The forward fan center must be from 0° to 90°",
    ],
  ];

  it.each(naming)("%s: %s is refused with a message that names it", (key, _about, over, words) => {
    const message = messagesOf(fieldsOf(over))[key];
    expect(message).not.toBe("");
    expect(message).toContain(words);
  });

  // The end value each message names as the last or first one the page takes, and its neighbour on
  // the other side: the message says the end value is taken exactly where the check takes it.
  const ends: [keyof SettingsMessages, string, RawFields, string][] = [
    ["ass", "a fan of 90 with the edge at 0 is taken", { side0: "90", sso: "0" }, ""],
    ["ass", "a fan of 90.01 with the edge at 0 is refused", { side0: "90.01", sso: "0" }, "ass"],
    ["ass", "an upper edge of 0 is taken", { sso: "0" }, ""],
    ["ass", "a thickness of 29.99 is taken", { sst: "29.99" }, ""],
    ["ass", "a thickness of 30 is refused", { sst: "30" }, "ass"],
    ["ass", "a thickness of 0.1 is taken", { sst: "0.1" }, ""],
    ["ass", "a thickness of 0.0999 is refused", { sst: "0.0999" }, "ass"],
    ["ass", "a fan of 0.1 is taken", { side0: "0.1", sso: "0" }, ""],
    ["ass", "a fan of 0.0999 is refused", { side0: "0.0999", sso: "0" }, "ass"],
    ["a2d", "a cone angle of 0.1 is taken", { cone0: "0.1" }, ""],
    ["a2d", "a cone angle of 0.0999 is refused", { cone0: "0.0999" }, "a2d"],
    ["ads", "a down angle of 0.1 is taken", { down0: "0.1" }, ""],
    ["ads", "a down angle of 0.0999 is refused", { down0: "0.0999" }, "ads"],
    ["ads", "a thickness of 0.1 is taken", { dst: "0.1" }, ""],
    ["ads", "a thickness of 0.0999 is refused", { dst: "0.0999" }, "ads"],
    ["aat", "a width of 180 is taken", { atw: "180" }, ""],
    ["aat", "a width of 0.1 is taken", { atw: "0.1" }, ""],
    ["aat", "a width of 0.0999 is refused", { atw: "0.0999" }, "aat"],
    ["aat", "a width of 0 is refused", { atw: "0" }, "aat"],
    ["aat", "a thickness of 0.1 is taken", { att: "0.1" }, ""],
    ["aat", "a thickness of 0.0999 is refused", { att: "0.0999" }, "aat"],
    ["aat", "a thickness of 89.99 is taken", { att: "89.99" }, ""],
    ["aat", "a thickness of 90 is refused", { att: "90" }, "aat"],
    ["mnt", "a forward mount of 90 is taken", { atfa: "90" }, ""],
    ["mnt", "a flat mount of 89.99 is taken", { atsb: "89.99" }, ""],
    ["mnt", "a flat mount of 90 is refused", { atsb: "90" }, "mnt"],
    ["mnt", "both mounts of 0 are taken", { atsb: "0", atfa: "0" }, ""],
  ];

  it.each(ends)("%s: %s", (key, _about, over, keys) => {
    expect(messagesOf(fieldsOf(over))[key] !== "").toBe(keys !== "");
  });

  it("takes a valid neighbour of each end value with no message", () => {
    expect(failing(messagesOf(fieldsOf({ side1: "0.1", sso: "0", sst: "0.1", atw: "0.1" })))).toBe(
      "",
    );
    expect(failing(messagesOf(fieldsOf({ att: "0.1", atsb: "0", atfa: "90" })))).toBe("");
  });

  // The limit 91 of a side fan never decides: a fan that fails it fails the edge plus the widest
  // fan first, and a fan that passes the sum is under 91, so the sum alone is the limit.
  it("has no limit of a side fan other than the one the edge plus the widest fan sets", () => {
    for (const edge of ["0", "5", "30"]) {
      for (const fan of ["0.1", "45", String(90 - Number(edge)), String(90.01 - Number(edge))]) {
        const sum = Number(edge) + Number(fan);
        const refused = messagesOf(fieldsOf({ sso: edge, side0: fan })).ass !== "";
        expect([edge, fan, refused]).toEqual([edge, fan, sum > 90 + 1e-9]);
      }
    }
  });
});

describe("sideAnglesFit: the angles of side imaging that Settings accepts, without the thickness", () => {
  const side = (...angles: number[]): Pick<Settings, "side" | "sso" | "swmax"> => ({
    side: angles.map((a) => ({ f: "", r: 0, a, def: a })),
    sso: 0,
    swmax: Math.max(...angles),
  });

  it.each<[string, Pick<Settings, "side" | "sso" | "swmax">, boolean]>([
    ["fans of 36 and 85, the edge at 0", side(36, 85), true],
    ["a fan of 90, the edge at 0", side(90), true],
    ["a fan of 90.01, the edge at 0", side(90.01), false],
    ["a fan of 200", side(200), false],
    ["a fan of 0", side(36, 0), false],
    ["a fan under 0", side(-1), false],
    ["a fan that is no number", side(Number.NaN, 36), false],
    ["the edge under 0", { ...side(36), sso: -0.01 }, false],
    ["the edge plus the widest fan at 90", { ...side(85), sso: 5 }, true],
    ["the edge plus the widest fan over 90", { ...side(85), sso: 5.01 }, false],
    ["the edge that is no number", { ...side(36), sso: Number.NaN }, false],
  ])("%s: %s", (_about, angles, fits) => {
    expect(sideAnglesFit(angles)).toBe(fits);
  });
});

describe("settingsView: where the messages go (line 264)", () => {
  it("shows each message in its element", () => {
    expect(settingsView(messagesOf(fieldsOf(ALL_BAD)))).toEqual({
      "dep-err": { text: MESSAGES.dep, hidden: false },
      "sog-err": { text: MESSAGES.sog, hidden: false },
      "ssr-err": { text: MESSAGES.ssr, hidden: false },
      "atr-err": { text: MESSAGES.atr, hidden: false },
      "zt-err": { text: MESSAGES.zt, hidden: false },
      "a2d-err": { text: MESSAGES.a2d, hidden: false },
      "ads-err": { text: MESSAGES.ads, hidden: false },
      "ass-err": { text: MESSAGES.ass, hidden: false },
      "aat-err": { text: MESSAGES.aat, hidden: false },
      "mnt-err": { text: MESSAGES.mnt, hidden: false },
    });
  });

  it("empties and hides the element of a check that passes", () => {
    const view = settingsView(messagesOf(fieldsOf()));
    expect(Object.keys(view)).toEqual(CHECKS.map((key) => `${key}-err`));
    for (const patch of Object.values(view)) expect(patch).toEqual({ text: "", hidden: true });
  });

  it("recovers: a message goes when its field is valid again", () => {
    const bad = settingsView(messagesOf(fieldsOf({ dep: "0", cone0: "120" })));
    expect(bad["dep-err"]).toEqual({ text: MESSAGES.dep, hidden: false });
    expect(bad["a2d-err"]).toEqual({ text: MESSAGES.a2d, hidden: false });
    const good = settingsView(messagesOf(fieldsOf({ dep: "0.01", cone0: "119.99" })));
    expect(good["dep-err"]).toEqual({ text: "", hidden: true });
    expect(good["a2d-err"]).toEqual({ text: "", hidden: true });
  });
});

describe("isModified: the mark on the source line of a changed angle (line 265)", () => {
  // the field's text, the text of the preset's angle (null: the field has none), marked
  it.each<[string, string | null, boolean]>([
    ["50", "50", false],
    ["50.0", "50", false],
    ["50,0", "50", false],
    [" 50 ", "50", false],
    ["5e1", "50", true],
    ["0x32", "50", true],
    ["+50", "50", true],
    ["050", "50", false],
    ["51", "50", true],
    ["49.99", "50", true],
    ["", "50", true],
    [" ", "50", true],
    ["abc", "50", true],
    ["0", "0", false],
    ["-0", "0", false],
    ["0", null, false],
    ["", null, true],
    ["5", null, true],
    ["0", "", false],
    ["5", "", true],
    ["5", "abc", true],
    ["abc", "abc", true],
    ["5", " 5 ", false],
    ["5", "5,0", true],
    ["1000", "1e3", false],
  ])("field %j, preset %j: %j", (value, def, marked) => {
    expect(isModified(value, def)).toBe(marked);
  });

  it("marks the changed rows of the page, and no other", () => {
    const marks = (over: RawFields): string => {
      const fields = fieldsOf(over);
      const p = combined("lowrance", "");
      const l = livePreset("at2");
      // The rows of the angle cards and the preset's angle of each (legacy lines 209 to 220).
      const rows: [string, number][] = [
        ...p.cone.map((c, i): [string, number] => [`cone${i}`, c.a]),
        ...p.down.map((c, i): [string, number] => [`down${i}`, c.a]),
        ["dst", THICKNESS.dst],
        ...p.side.map((c, i): [string, number] => [`side${i}`, c.a]),
        ["sso", p.edge],
        ["sst", THICKNESS.sst],
        ["atw", l.w],
        ["att", l.t],
      ];
      return rows
        .filter(([id, def]) => isModified(String(fields[id]), String(def)))
        .map(([id]) => id)
        .join(" ");
    };
    expect(marks({})).toBe("");
    expect(marks({ cone0: "50.0", down1: "31", sso: "", atw: "135,0", att: "18.5" })).toBe(
      "down1 sso att",
    );
  });
});

/** An equipment from its six digits, in the order of its keys. */
function equipmentFrom(digits: string): Equipment {
  const on = (i: number): boolean => digits[i] === "1";
  return { ss: on(0), "2d": on(1), ds: on(2), at: on(3), dual: on(4), atw: on(5) };
}

// The equipment as six digits; whether an element is hidden, one digit for each
// value of `data-eq` in TOKENS; whether All beams compared is hidden. Every
// equipment the page can have.
const TOKENS = [
  "ss",
  "2d",
  "ds",
  "at",
  "dual",
  "atw",
  "ss ds",
  "2d ds",
  "ss 2d ds",
  "ss at",
  "at atw",
  "ds 2d ss at",
  "nope",
  "",
  "ss  nope",
  " ",
  "SS",
  "nope 2d",
];
const BY_EQUIPMENT: [string, string, boolean][] = [
  ["000000", "111111111111111111", true],
  ["000111", "111000111000111111", false],
  ["001000", "110111000110111111", false],
  ["001111", "110000000000111111", false],
  ["010000", "101111100110111110", false],
  ["010111", "101000100000111110", false],
  ["011000", "100111000110111110", false],
  ["011111", "100000000000111110", false],
  ["100000", "011111010010110111", false],
  ["100111", "011000010000110111", false],
  ["101000", "010111000010110111", false],
  ["101111", "010000000000110111", false],
  ["110000", "001111000010110110", false],
  ["110111", "001000000000110110", false],
  ["111000", "000111000010110110", false],
  ["111111", "000000000000110110", false],
  ["000110", "111001111000111111", false],
  ["001110", "110001000000111111", false],
  ["010110", "101001100000111110", false],
  ["011110", "100001000000111110", false],
  ["100110", "011001010000110111", false],
  ["101110", "010001000000110111", false],
  ["110110", "001001000000110110", false],
  ["111110", "000001000000110110", false],
  ["000100", "111011111000111111", false],
  ["001100", "110011000000111111", false],
  ["010100", "101011100000111110", false],
  ["011100", "100011000000111110", false],
  ["100100", "011011010000110111", false],
  ["101100", "010011000000110111", false],
  ["110100", "001011000000110110", false],
  ["111100", "000011000000110110", false],
];

describe("hiddenFor: what an element marked with sonars does (line 269)", () => {
  it.each(BY_EQUIPMENT)("equipment %s hides %s", (digits, hidden) => {
    const eq = equipmentFrom(digits);
    expect(TOKENS.map((tokens) => (hiddenFor(eq, tokens) ? "1" : "0")).join("")).toBe(hidden);
  });

  it("shows an element when one of its sonars is ticked, and hides it for a name that is no sonar", () => {
    const eq = equipmentFrom("100000");
    expect(hiddenFor(eq, "ss")).toBe(false);
    expect(hiddenFor(eq, "ds ss")).toBe(false);
    expect(hiddenFor(eq, "ds")).toBe(true);
    expect(hiddenFor(eq, "nope")).toBe(true);
    expect(hiddenFor(eq, "")).toBe(true);
  });

  it.each(["constructor", "toString", "__proto__", "hasOwnProperty", "valueOf"])(
    "hides an element marked only with %s, a name every object has, and shows it for a sonar that is ticked beside it",
    (name) => {
      expect(hiddenFor(equipmentFrom("000000"), name)).toBe(true);
      expect(hiddenFor(equipmentFrom("100000"), name)).toBe(true);
      expect(hiddenFor(equipmentFrom("100000"), `${name} ss`)).toBe(false);
      expect(hiddenFor(equipmentFrom("000000"), `${name} ss`)).toBe(true);
    },
  );
});

describe("equipmentView: with and without a sonar (lines 270 to 272)", () => {
  it.each(BY_EQUIPMENT)("equipment %s", (digits, _hidden, none) => {
    expect(equipmentView(equipmentFrom(digits))).toEqual({
      "sec-cmp": { hidden: none },
      "eq-err": { text: none ? NO_SONAR : "", hidden: !none },
    });
  });

  it("asks for a sonar when none is ticked, and recovers when one is", () => {
    expect(
      equipmentView(equipmentOf(fieldsOf({ ...OFF.ss, ...OFF["2d"], ...OFF.ds, ...OFF.at }))),
    ).toEqual({
      "sec-cmp": { hidden: true },
      "eq-err": { text: "Tick at least one sonar to see its sections.", hidden: false },
    });
    expect(equipmentView(equipmentOf(fieldsOf({ ...OFF.ss, ...OFF["2d"], ...OFF.at })))).toEqual({
      "sec-cmp": { hidden: false },
      "eq-err": { text: "", hidden: true },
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

/** A text the recording holds in full, or as its digest and length. */
type RecordedText = string | { fnv1a: string; length: number };

/** How the earlier page left one element, as far as this test reads it. */
interface RecordedPatch {
  text?: RecordedText;
  html?: RecordedText;
  hidden?: boolean;
}

/** What a recording started from, as far as this test reads it. */
interface RecordedScenario {
  name: string;
  fields: Record<string, string | boolean>;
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

const files = new Map<string, unknown>();
function read<T>(path: string): T {
  if (!files.has(path)) files.set(path, JSON.parse(readFileSync(`${RECORDED}/${path}`, "utf8")));
  return files.get(path) as T;
}
const index = read<RecordedIndex>("index.json");

/** A section file of a scenario and scheme (`<scenario>/<scheme>`), or the file the index says it equals. */
function sectionFile(at: string, section: string): RecordedFile {
  let path = `${at}/${section}.json`;
  for (let equal = index.omitted[path]; equal !== undefined; equal = index.omitted[path])
    path = equal;
  return read<RecordedFile>(path);
}

/** The patch of one element, read where a `same` says it is. */
function recorded(at: string, section: string, key: string): RecordedPatch | undefined {
  let patch = sectionFile(at, section).patches[key];
  for (let hops = 0; patch !== undefined && "same" in patch; hops += 1) {
    if (hops > 2) throw new Error(`${at}, ${key}: more than two "same" in a row`);
    patch = sectionFile(patch.same, section).patches[key];
  }
  return patch;
}

/**
 * The texts that the earlier page read as numbers and this page does not
 * (decision of 2026-12-02: a field takes plain decimals only), with the plain
 * decimal of the same number. The recording `dep-exponent` typed two of them,
 * the depth `1e1` and the speed `0x2`. A check against the recording reads
 * them as the plain decimals, which is the page the recording shows; what the
 * page does with the typed texts is pinned in its own rows below.
 */
const PLAIN_OF_RECORDED: Readonly<Record<string, string>> = { "1e1": "10", "0x2": "2" };

/** A recorded scenario with the texts of `PLAIN_OF_RECORDED` written as their plain decimals. */
function plainFields(scenario: RecordedScenario): RecordedScenario {
  const fields = Object.fromEntries(
    Object.entries(scenario.fields).map(([id, value]) => [
      id,
      typeof value === "string" ? (PLAIN_OF_RECORDED[value] ?? value) : value,
    ]),
  );
  return { ...scenario, fields };
}

/** What a recording started from, read from a file of its own: one a section equals holds another scenario. */
function scenarioOf(name: string): RecordedScenario {
  const own = ["page", "set"]
    .map((section) => `${name}/light/${section}.json`)
    .find((path) => existsSync(`${RECORDED}/${path}`));
  if (own === undefined) throw new Error(`${name}: no file of its own to read the scenario from`);
  return plainFields(read<RecordedFile>(own).scenario);
}

/** The html of an element the recording holds in full. */
function recordedHtml(at: string, section: string, key: string): string {
  const html = recorded(at, section, key)?.html;
  if (typeof html !== "string") throw new Error(`${at}, ${key}: no html in full`);
  return html;
}

/** The elements of KEYS that are in the page's markup, and the section each is recorded in. */
const IN_MARKUP: [(typeof KEYS)[number], string][] = [
  ["dep-err", "set"],
  ["sog-err", "set"],
  ["ssr-err", "set"],
  ["atr-err", "set"],
  ["zt-err", "set"],
  ["mnt-err", "set"],
  ["eq-err", "set"],
  ["sec-cmp", "cmp"],
];

/**
 * The elements of KEYS that the script makes, inside the angle cards: the
 * recording has no patch for them, they are in the html of their card.
 */
const IN_CARD: [(typeof KEYS)[number], string][] = [
  ["a2d-err", "ang-img"],
  ["ads-err", "ang-img"],
  ["ass-err", "ang-img"],
  ["aat-err", "ang-live"],
];

const SCENARIOS = index.scenarios.map((scenario) => scenario.name);

/**
 * The combination of two transducers as the earlier page made it, taken from
 * the combination the page makes now (the one difference of the decision of
 * 2026-12-02): a frequency both have is listed once, with the first one's
 * figures and no mark, and the second one's row for it (one of the last rows of the list) is left out. The
 * recording holds a field for each row of the earlier lists only.
 */
function earlierCombination(first: string, second: string): ReturnType<typeof merged> {
  const p = combined(first, second);
  const [a, b] = [primary(first), Object.entries(TRANSDUCERS).find(([key]) => key === second)?.[1]];
  if (b === undefined || second === first) return p;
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
  return { ...p, cone: list(p.cone), down: list(p.down), side: list(p.side) };
}

/** The messages of a recorded scenario, from the settings its fields give for the earlier lists. */
const earlierMessagesOf = (fields: RawFields): SettingsMessages =>
  checkSettings(
    parseSettings(fields, earlierCombination(String(fields["img-p"]), String(fields["img-s"]))),
    equipmentOf(fields),
  );

/** What the functions write for a recorded scenario. */
function viewOf(scenario: RecordedScenario): SectionView {
  return {
    ...settingsView(earlierMessagesOf(scenario.fields)),
    ...equipmentView(equipmentOf(scenario.fields)),
  };
}

describe("against the recorded page", () => {
  it("reads every scenario, in light and dark", () => {
    expect(SCENARIOS).toHaveLength(168);
    expect(index.schemes).toEqual(["light", "dark"]);
    expect([...IN_MARKUP, ...IN_CARD].map(([key]) => key).sort()).toEqual([...KEYS].sort());
  });

  it("shows every message of Settings in a scenario, each compared below", () => {
    const seen = new Set<string>();
    for (const name of SCENARIOS) {
      for (const [key, patch] of Object.entries(viewOf(scenarioOf(name)))) {
        if (patch.text) seen.add(`${key}: ${patch.text}`);
      }
    }
    expect([...seen].sort()).toEqual(
      [
        ...Object.entries(MESSAGES).map(([key, message]) => `${key}-err: ${message}`),
        `eq-err: ${NO_SONAR}`,
      ].sort(),
    );
  });

  describe.each(
    SCENARIOS.flatMap((name) => index.schemes.map((scheme): [string, string] => [name, scheme])),
  )("%s, %s", (name, scheme) => {
    const at = `${name}/${scheme}`;
    const scenario = scenarioOf(name);
    const view = viewOf(scenario);
    const eq = equipmentOf(scenario.fields);

    it("writes the keys of KEYS", () => {
      expect(scenario.name).toBe(name);
      expect(Object.keys(view).sort()).toEqual([...KEYS].sort());
    });

    it.each(IN_MARKUP)("leaves %s as the earlier page left it", (key, section) => {
      const patch = view[key] ?? {};
      const was = recorded(at, section, key);
      expect(was).toBeDefined();
      expect(Object.keys(patch).length).toBeGreaterThan(0);
      if (patch.text !== undefined) {
        expect(patch.text).toBe(asReworded(was?.text));
        // A message has no markup: the element's html is its text.
        expect(patch.text).toBe(asReworded(was?.html));
      }
      if (patch.hidden !== undefined) expect(patch.hidden).toBe(was?.hidden);
      expect(Object.keys(patch).filter((facet) => !["text", "hidden"].includes(facet))).toEqual([]);
    });

    it.each(IN_CARD)("leaves %s, inside %s, as the earlier page left it", (key, card) => {
      const patch = view[key] ?? {};
      const written = new RegExp(`<p class="err" id="${key}"( hidden="")?>([^<]*)</p>`).exec(
        recordedHtml(at, "set", card),
      );
      expect(written).not.toBeNull();
      expect(Object.keys(patch).sort()).toEqual(["hidden", "text"]);
      expect(patch.hidden).toBe(written?.[1] !== undefined);
      expect(patch.text).toBe(asReworded(written?.[2]));
    });

    it("marks the source lines of the changed angles, and no other", () => {
      const html = recordedHtml(at, "set", "ang-img") + recordedHtml(at, "set", "ang-live");
      const rows = [
        ...html.matchAll(
          /<input id="([^"]+)"[^>]* data-def="([^"]*)"><span>°<\/span><\/div><p class="src( mod)?" data-src="([^"]+)">/g,
        ),
      ];
      // Every source line of the two cards is one of the rows.
      expect(rows).toHaveLength(html.split(" data-src=").length - 1);
      expect(rows.length).toBeGreaterThanOrEqual(11);
      for (const [, id = "", def = "", mod, source] of rows) {
        expect(source).toBe(id);
        const value = scenario.fields[id];
        expect(typeof value).toBe("string");
        expect([id, isModified(String(value), def)]).toEqual([id, mod !== undefined]);
      }
    });

    it("hides the angles of the sonars that are not ticked", () => {
      const groups = [
        ...recordedHtml(at, "set", "ang-img").matchAll(
          /<div class="agrp" data-eq="([^"]*)"( hidden="")?>/g,
        ),
      ];
      expect(groups.map(([, tokens]) => tokens)).toEqual(["2d", "ds", "ss"]);
      for (const [, tokens = "", hidden] of groups) {
        expect([tokens, hiddenFor(eq, tokens)]).toEqual([tokens, hidden !== undefined]);
      }
    });
  });
});

describe("the speed in miles per hour and the way back from metres a second", () => {
  const parse = (sog: string, sogu: string): Settings =>
    parseSettings(fieldsOf({ sog, sogu }), combined("lowrance", ""));

  it("reads mph as 0.44704 m/s, kn as 1852/3600 and anything else as km/h", () => {
    expect(parse("10", "mph").ms).toBeCloseTo(4.4704, 12);
    expect(parse("2", "kn").ms).toBeCloseTo((2 * 1852) / 3600, 12);
    expect(parse("3.6", "kmh").ms).toBeCloseTo(1, 12);
    expect(parse("3.6", "").ms).toBeCloseTo(1, 12);
  });

  it("gives the number back that was read, for every unit", () => {
    for (const sogu of ["kn", "mph", "kmh"]) {
      for (const sog of [0.5, 1, 2, 3.7, 12, 40]) {
        expect(speedFromMs(parse(String(sog), sogu).ms, sogu)).toBeCloseTo(sog, 10);
      }
    }
  });

  it("names the unit written after a speed", () => {
    expect(speedLabel("kn")).toBe("kn");
    expect(speedLabel("mph")).toBe("mph");
    expect(speedLabel("kmh")).toBe("km/h");
    expect(speedLabel("")).toBe("km/h");
  });

  it("says each message of Settings in the unit of length it is given", () => {
    const a = parse("2", "kn");
    const zero = { ...a, dep: 0, ssr: 0, atr: 0, zt: -1 };
    const eq = { ss: true, "2d": true, ds: true, at: true } as Equipment;
    expect(checkSettings(zero, eq).dep).toBe("Enter a depth greater than 0 m.");
    expect(checkSettings(zero, eq, "ft").dep).toBe("Enter a depth greater than 0 ft.");
    expect(checkSettings(zero, eq, "ft").ssr).toBe("Enter a range greater than 0 ft.");
    expect(checkSettings(zero, eq, "ft").atr).toBe("Enter a range greater than 0 ft.");
    expect(checkSettings(zero, eq, "ft").zt).toBe("Enter 0 ft or more.");
  });
});

describe("the recording dep-exponent, typed as the earlier page was given it", () => {
  // The earlier page took the depth `1e1` and the speed `0x2` as numbers. This page does not:
  // each field gets its message. The checks above read the same page typed as `10` and `2`.
  const typed = {
    ...scenarioOf("dep-exponent"),
    fields: { ...scenarioOf("dep-exponent").fields, dep: "1e1", sog: "0x2" },
  };

  it("was recorded with no message on the depth or the speed", () => {
    expect(recorded("dep-exponent/light", "set", "dep-err")?.hidden).toBe(true);
    expect(recorded("dep-exponent/light", "set", "sog-err")?.hidden).toBe(true);
  });

  it("gives the depth and the speed their messages", () => {
    const view = viewOf(typed);
    expect(view["dep-err"]).toEqual({ text: MESSAGES.dep, hidden: false });
    expect(view["sog-err"]).toEqual({ text: MESSAGES.sog, hidden: false });
  });

  it("gives no message once they are typed as plain decimals", () => {
    const view = viewOf(scenarioOf("dep-exponent"));
    expect(view["dep-err"]).toEqual({ text: "", hidden: true });
    expect(view["sog-err"]).toEqual({ text: "", hidden: true });
  });
});

describe("checkSettings: a field whose source is a provider (docs/design/live-data-providers.md 2, 3.3)", () => {
  const all = { ss: true, "2d": true, ds: true, at: true } as Equipment;
  const a = (dep: string, sog: string, sogu = "kn"): Settings =>
    parseSettings(fieldsOf({ dep, sog, sogu }), combined("lowrance", ""));
  const typed = { depth: "settings", sog: "settings" } as const;

  it("defines the two texts once", () => {
    expect(NO_DATA).toBe("No data");
    expect(SPEED_IS_ZERO).toBe("Speed is 0.");
  });

  it("is as before for a typed field, with the fourth parameter absent or settings", () => {
    const bad = a("0", "0");
    expect(checkSettings(bad, all, "m", typed)).toEqual(checkSettings(bad, all, "m"));
    expect(checkSettings(bad, all, "m").dep).toBe("Enter a depth greater than 0 m.");
    expect(checkSettings(bad, all, "m").sog).toBe("Enter a speed greater than 0.");
  });

  it("says No data for a failing field whose source is a provider with no data", () => {
    const bad = a("", "");
    const m = checkSettings(bad, all, "m", { depth: "nodata", sog: "nodata" });
    expect(m.dep).toBe(NO_DATA);
    expect(m.sog).toBe(NO_DATA);
  });

  it("says Speed is 0. for a live speed of 0, and nothing for a live depth and speed that pass", () => {
    const zero = a("5", "0");
    const m = checkSettings(zero, all, "m", { depth: "live", sog: "live" });
    expect(m.sog).toBe(SPEED_IS_ZERO);
    expect(m.dep).toBe("");
    const ok = checkSettings(a("5", "2"), all, "m", { depth: "live", sog: "live" });
    expect(ok.dep).toBe("");
    expect(ok.sog).toBe("");
  });

  it("changes only the field of the data point that is provider-sourced", () => {
    const bad = a("0", "0");
    const m = checkSettings(bad, all, "m", { depth: "nodata", sog: "settings" });
    expect(m.dep).toBe(NO_DATA);
    expect(m.sog).toBe("Enter a speed greater than 0.");
    const n = checkSettings(bad, all, "m", { depth: "settings", sog: "nodata" });
    expect(n.dep).toBe("Enter a depth greater than 0 m.");
    expect(n.sog).toBe(NO_DATA);
  });

  it("leaves every other message as it was", () => {
    const bad = { ...a("", ""), ssr: 0, atr: 0 };
    const typedM = checkSettings(bad, all, "m");
    const live = checkSettings(bad, all, "m", { depth: "nodata", sog: "nodata" });
    expect({ ...live, dep: "", sog: "" }).toEqual({ ...typedM, dep: "", sog: "" });
  });
});
