/**
 * The help pictures against the earlier page (legacy/src/p2.js, lines 1569 to
 * 1768), in two ways. The expected values of the first part were printed by
 * those lines themselves, run unchanged in Node against a stand-in for the
 * page's elements and its `document`; the two click handlers of lines 1743 and
 * 1757 were driven with stand-in events, in en-US and in sv-SE. A picture is
 * long, so each row holds the digest and the length of what the handler wrote
 * (FNV-1a of the UTF-8 bytes, as `fixtures/README.md` does): its title, the
 * line under it, the picture, the explanation and the note, together; a few
 * are in full. The second part compares the "?" buttons of the earlier page's
 * preset cards, as they were recorded in a browser (`fixtures/legacy/`), with
 * the topics the module has.
 *
 * Exception to the earlier page: its dimension arrow (`hdim`, line 1588) wrote
 * the points of its two arrowheads unrounded; the module writes them to one
 * decimal, as the other helpers do. Every digest below of a picture, or of a
 * view that holds one, with such an arrow is the digest of the earlier page's
 * text with those points rounded (checked, for each of the pictures and views
 * these rows build, by comparing the earlier lines' text with its points
 * rounded to the module's text); 106 digests changed this way.
 */
import { dataRows } from "./datacards";
import { createFormatter } from "./format";
import {
  figureHelpView,
  HELP_KEYS,
  hasHelp,
  helpExplanation,
  helpKey,
  helpPicture,
  helpTitle,
  KEYS,
  settingHelpView,
} from "./help";
import { parseSettings } from "./settings";
import { combined, livePreset, namesOf } from "./transducers";
import type { Names, RawFields, SavedValue, SectionView } from "./types";

/**
 * The plain decimal of a number written with an exponent, such as "1e9" or
 * "2.5e-323". A field takes plain decimals only, so a test that wants a huge or
 * a tiny number types its digits.
 */
function plain(exponent: string): string {
  const [mantissa = "", power = "0"] = exponent.split("e");
  const sign = mantissa.startsWith("-") ? "-" : "";
  const [whole = "", fraction = ""] = mantissa.replace("-", "").split(".");
  const digits = whole + fraction;
  const point = whole.length + Number(power);
  if (point <= 0) return `${sign}0.${"0".repeat(-point)}${digits}`;
  if (point >= digits.length) return `${sign}${digits}${"0".repeat(point - digits.length)}`;
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}

// The "?" pictures name the figures of the cards by their number, and every expected value was
// printed by the earlier page, which had neither the Garmin LiveScope 2 presets nor the Accuphy
// presets (they would shift the numbers of the figures after them), nor the Blue Bottle figures
// at confidence 2. The data below is the registry as the earlier page had it; the new presets
// are pinned, against the real registry, in `datacards-presets.test.ts` and
// `datacards-accuphy.test.ts`.
// The earlier page named the two Other presets "Other (Garmin or anything else: enter your own)"
// and "Other (enter your own)"; the real registry names them apart, and `presets.test.ts` pins
// those names. The data below carries the earlier names.
jest.mock("./sources", () => {
  const real = jest.requireActual<typeof import("./sources")>("./sources");
  const nose = real.IMG_RATED.lowrance_nose;
  return {
    ...real,
    IMG_RATED: {
      ...real.IMG_RATED,
      other: { ...real.IMG_RATED.other, label: "Other (Garmin or anything else: enter your own)" },
      lowrance_nose: { ...nose, down: nose.down.map((c) => ({ ...c, c: 3 })) },
    },
    LIVE_RATED: Object.fromEntries(
      Object.entries(real.LIVE_RATED)
        .filter(([key]) => !key.startsWith("lvs2_") && !key.startsWith("pinglive"))
        .map(([key, preset]) => [
          key,
          key === "other" ? { ...preset, label: "Other (enter your own)" } : preset,
        ]),
    ),
  };
});

/** FNV-1a, 32 bit, over bytes, as eight hex digits (fixtures/README.md). */
function fnv1aOf(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (const byte of bytes) h = Math.imul(h ^ byte, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
}

/** A text as its digest and its length in characters, which is how the expected values hold a long one. */
const dig = (text: string): string => `${fnv1aOf(new TextEncoder().encode(text))}:${text.length}`;

// ---------------------------------------------------------------------------
// What a test gives the module
// ---------------------------------------------------------------------------

/** The fields of the page for chosen transducers, with some changed; `null` takes a field away (legacy lines 209 to 220). */
function fieldsOf(
  img: string,
  sec: string,
  live: string,
  over: Readonly<Record<string, SavedValue | null>>,
): RawFields {
  const p = combined(img, sec);
  const l = livePreset(live);
  const fields: Record<string, SavedValue> = {
    "img-p": img,
    "img-s": sec,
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
    dst: "3",
    sso: String(p.edge),
    sst: "2",
    ssalign: "inner",
    atw: String(l.w),
    att: String(l.t),
  };
  for (const [i, c] of p.cone.entries()) fields[`cone${i}`] = String(c.a);
  for (const [i, c] of p.down.entries()) fields[`down${i}`] = String(c.a);
  for (const [i, c] of p.side.entries()) fields[`side${i}`] = String(c.a);
  for (const [id, value] of Object.entries(over)) {
    if (value === null) delete fields[id];
    else fields[id] = value;
  }
  return fields;
}

/** What the module reads of a section's input, for a page with the given fields. */
function inputOf(fields: RawFields, locale: string) {
  const first = String(fields["img-p"]);
  const second = String(fields["img-s"]);
  const live = String(fields["live-p"]);
  const align = fields.ssalign;
  return {
    settings: parseSettings(fields, combined(first, second)),
    names: namesOf(first, live),
    local: typeof align === "string" ? { ssalign: align } : {},
    fmt: createFormatter(locale),
  };
}

type Set = readonly [
  name: string,
  img: string,
  sec: string,
  live: string,
  over: Readonly<Record<string, SavedValue | null>>,
  locale: string,
];

const BLANKS: Readonly<Record<string, SavedValue>> = {
  dep: " ",
  sog: " ",
  ssr: " ",
  atr: " ",
  zt: " ",
  dst: " ",
  sso: " ",
  sst: " ",
  atw: " ",
  att: " ",
  atsb: " ",
  atfa: " ",
  cone0: " ",
  cone1: " ",
  down0: " ",
  down1: " ",
  side0: " ",
  side1: " ",
};

/** The pages the pictures are drawn for: transducers, fields changed, locale. */
const SETS: readonly Set[] = [
  ["base", "lowrance", "", "at2", {}, "en-US"],
  ["base-sv", "lowrance", "", "at2", {}, "sv-SE"],
  ["hb3", "hb_xm9hw", "", "at2xl", {}, "en-US"],
  ["second", "hb_xm9hw", "hb_xm14hw", "ml2", {}, "en-US"],
  ["other", "other", "", "other", {}, "en-US"],
  ["lvs34", "lowrance_nose", "", "lvs34", {}, "en-US"],
  [
    "deep",
    "lowrance",
    "",
    "at2",
    {
      dep: "300",
      sog: "12",
      ssr: "150",
      atr: "100",
      zt: "2.5",
      dst: "10",
      sso: "20",
      sst: "10",
      atw: "90",
      att: "45",
      atsb: "60",
      atfa: "70",
      cone0: "90",
      down0: "100",
      side0: "60",
    },
    "en-US",
  ],
  [
    "shallow",
    "lowrance",
    "",
    "at2",
    {
      dep: "0.5",
      sog: "0.3",
      ssr: "5",
      atr: "3",
      zt: "0",
      dst: "0.5",
      sso: "0",
      sst: "0.5",
      atw: "20",
      att: "5",
      atsb: "0",
      atfa: "0",
      cone0: "10",
      down0: "10",
      side0: "10",
    },
    "en-US",
  ],
  [
    "zero",
    "lowrance",
    "",
    "at2",
    {
      dep: "0",
      sog: "0",
      ssr: "0",
      atr: "0",
      zt: "0",
      dst: "0",
      sso: "0",
      sst: "0",
      atw: "0",
      att: "0",
      atsb: "0",
      atfa: "0",
      cone0: "0",
      cone1: "0",
      down0: "0",
      down1: "0",
      side0: "0",
      side1: "0",
    },
    "en-US",
  ],
  [
    "negative",
    "lowrance",
    "",
    "at2",
    {
      dep: "-5",
      sog: "-1",
      ssr: "-40",
      atr: "-3",
      zt: "-0.5",
      dst: "-3",
      sso: "-5",
      sst: "-2",
      atw: "-135",
      att: "-18",
      atsb: "-20",
      atfa: "-45",
      cone0: "-50",
      cone1: "-20",
      down0: "-51",
      down1: "-30",
      side0: "-85",
      side1: "-36",
    },
    "en-US",
  ],
  ["blank", "lowrance", "", "at2", BLANKS, "en-US"],
  [
    "huge",
    "lowrance",
    "",
    "at2",
    {
      dep: plain("1e308"),
      sog: plain("1e300"),
      ssr: plain("1e9"),
      atr: plain("1e6"),
      zt: plain("1e5"),
      dst: plain("1e3"),
      sso: plain("1e3"),
      sst: plain("1e3"),
      atw: plain("1e3"),
      att: plain("1e3"),
      atsb: plain("1e3"),
      atfa: plain("1e3"),
      cone0: plain("1e3"),
      cone1: plain("1e3"),
      down0: plain("1e3"),
      down1: plain("1e3"),
      side0: plain("1e3"),
      side1: plain("1e3"),
    },
    "en-US",
  ],
  [
    "tiny",
    "lowrance",
    "",
    "at2",
    {
      dep: plain("1e-9"),
      sog: plain("1e-9"),
      ssr: plain("1e-9"),
      atr: plain("1e-9"),
      zt: plain("1e-9"),
      dst: plain("1e-9"),
      sso: plain("1e-9"),
      sst: plain("1e-9"),
      atw: plain("1e-9"),
      att: plain("1e-9"),
      atsb: plain("1e-9"),
      atfa: plain("1e-9"),
      cone0: plain("1e-9"),
      down0: plain("1e-9"),
      side0: plain("1e-9"),
    },
    "en-US",
  ],
  [
    "edge",
    "lowrance",
    "",
    "at2",
    {
      cone0: "119.9",
      cone1: "120",
      down0: "149.9",
      down1: "150",
      side0: "91",
      side1: "90",
      sso: "90",
      sst: "29.9",
      atw: "180",
      att: "89.9",
      atfa: "90",
      atsb: "89.9",
      atr: "10.1",
      dep: "10",
      zt: "0.5",
    },
    "en-US",
  ],
  ["kmh", "lowrance", "", "at2", { sogu: "kmh", sog: "30" }, "en-US"],
  ["center", "lowrance", "", "at2", { ssalign: "center" }, "en-US"],
  ["no-align", "lowrance", "", "at2", { ssalign: null }, "en-US"],
  [
    "decimals-sv",
    "hb_xm920",
    "",
    "at2",
    {
      dep: "7,5",
      sog: "3,6",
      sst: "2,5",
      dst: "4,5",
      sso: "3,5",
      atw: "120,5",
      att: "17,5",
      atsb: "12,5",
      atfa: "33,3",
      cone0: "45,5",
      down0: "40,5",
      side0: "70,5",
    },
    "sv-SE",
  ],
  // The earlier page read sog "0x10" and ssr "1e3" as numbers; a field takes plain decimals only now, so the
  // same numbers are typed as 16 and 1000, which is what the recorded pictures show.
  [
    "text",
    "lowrance",
    "",
    "at2",
    {
      dep: "abc",
      sog: "16",
      ssr: "1000",
      atr: "",
      zt: "Infinity",
      dst: "3 ",
      sso: " 5",
      sst: "--2",
      atw: "135",
      att: "x",
    },
    "en-US",
  ],
];

/** The ids of the fields a "?" button can name, and some it cannot (nothing: no topic; maxd: a topic without a field). */
const IDS = [
  "dep",
  "sog",
  "ssr",
  "atr",
  "zt",
  "atsb",
  "atfa",
  "at-n",
  "dst",
  "sso",
  "sst",
  "ssalign",
  "atw",
  "att",
  "cone0",
  "cone1",
  "cone2",
  "down0",
  "down1",
  "down2",
  "down3",
  "side0",
  "side1",
  "side2",
  "side5",
  "nothing",
  "maxd",
] as const;

/** The text of the label a button sits in, with the white space the earlier page trims. */
const labelOf = (id: string): string => `  Label of ${id} \n `;

/** What the earlier page's dialog holds after a click, in one shape for both handlers; null when nothing was written. */
function canon(view: SectionView | undefined): unknown {
  if (view === undefined) return null;
  return {
    h: view["help-h"]?.text,
    sub: view["help-sub"]?.text,
    subHidden: view["help-sub"]?.hidden,
    fig: view["help-fig"]?.html,
    x: view["help-x"]?.html,
    note: view["help-note"]?.text,
  };
}

// ---------------------------------------------------------------------------
// The expected values, printed by the earlier lines
// ---------------------------------------------------------------------------

/** The digest and the length of what the handler of a "?" button in Settings writes, by set, for each of `IDS`. */
const SETTING: Readonly<Record<string, readonly string[]>> = {
  base: [
    "5492821a:1593",
    "ad948a5c:1957",
    "eeb7b797:2580",
    "47465332:1543",
    "742ab914:1294",
    "0496c421:2202",
    "c89445cb:2261",
    "9b04fcf9:2169",
    "ff3a8776:2023",
    "0b0586d4:1977",
    "2cba6289:1493",
    "0eaebacc:2742",
    "8eb2789d:1526",
    "2ffbc9d3:1586",
    "e337facc:2402",
    "c5157d72:2402",
    "185e90af:2402",
    "502b8376:2160",
    "396a8440:2160",
    "014ba6c5:2160",
    "352dedac:2160",
    "32ad98e4:1596",
    "5b83645b:1598",
    "00709a61:1598",
    "03c62676:1598",
    "77074ba4:4",
    "5b2ac57d:1918",
  ],
  "base-sv": [
    "a039bbf0:1593",
    "a7a85b6c:1957",
    "28a92371:2580",
    "21fd76e0:1543",
    "df4d4a8e:1294",
    "0496c421:2202",
    "c89445cb:2261",
    "9b04fcf9:2169",
    "4bd082f0:2023",
    "f801daa6:1977",
    "f54709eb:1493",
    "0eaebacc:2742",
    "8eb2789d:1526",
    "2ffbc9d3:1586",
    "e1289cde:2402",
    "c63ac2f0:2402",
    "a6ad2d35:2402",
    "502b8376:2160",
    "396a8440:2160",
    "014ba6c5:2160",
    "352dedac:2160",
    "32ad98e4:1596",
    "5b83645b:1598",
    "00709a61:1598",
    "03c62676:1598",
    "77074ba4:4",
    "ad1d89ff:1918",
  ],
  hb3: [
    "5492821a:1593",
    "ad948a5c:1957",
    "8b00be43:2584",
    "47465332:1543",
    "742ab914:1294",
    "3493eda6:2212",
    "9476956a:2259",
    "b7a28689:2189",
    "77a5e75f:2027",
    "ad18a14e:1981",
    "1ac9ee68:1497",
    "21d70a8d:2741",
    "bba32dc9:1540",
    "03ec74a5:1587",
    "5a8b164e:2402",
    "3a873023:2402",
    "185e90af:2402",
    "7bd0c9c5:2164",
    "48c5bec4:2168",
    "dda4cca3:2164",
    "344f19de:2168",
    "343948d7:1600",
    "8f915a76:1600",
    "9dcc58b5:1600",
    "01a5651b:1602",
    "77074ba4:4",
    "5b2ac57d:1918",
  ],
  second: [
    "5492821a:1593",
    "ad948a5c:1957",
    "8b00be43:2584",
    "47465332:1543",
    "742ab914:1294",
    "5338005d:2215",
    "0ca73433:2262",
    "c04444f0:2172",
    "77a5e75f:2027",
    "ad18a14e:1981",
    "1ac9ee68:1497",
    "21d70a8d:2741",
    "7328f767:1531",
    "03ec74a5:1587",
    "5a8b164e:2402",
    "3a873023:2402",
    "611cd1bc:2402",
    "7bd0c9c5:2164",
    "48c5bec4:2168",
    "dda4cca3:2164",
    "4fc175fe:2164",
    "343948d7:1600",
    "8f915a76:1600",
    "9dcc58b5:1600",
    "5f14baaa:1600",
    "77074ba4:4",
    "5b2ac57d:1918",
  ],
  other: [
    "5492821a:1593",
    "ad948a5c:1957",
    "156a799c:2584",
    "47465332:1543",
    "742ab914:1294",
    "d7b60a50:2215",
    "c89445cb:2261",
    "335b5c29:2177",
    "70b9e3bf:2027",
    "c224c5ef:1981",
    "d9cf9048:1497",
    "0eaebacc:2742",
    "0fae1f09:1534",
    "03ec74a5:1587",
    "e337facc:2402",
    "c5157d72:2402",
    "185e90af:2402",
    "922046c5:2164",
    "df0d1e84:2168",
    "ce126167:2168",
    "05b527de:2168",
    "0212bea9:1600",
    "73f65401:1609",
    "0b833664:1602",
    "188806fb:1602",
    "77074ba4:4",
    "5b2ac57d:1918",
  ],
  lvs34: [
    "5492821a:1593",
    "ad948a5c:1957",
    "eeb7b797:2580",
    "47465332:1543",
    "742ab914:1294",
    "4b27e9b0:2221",
    "c89445cb:2261",
    "614ebab9:2181",
    "ff3a8776:2023",
    "0b0586d4:1977",
    "2cba6289:1493",
    "0eaebacc:2742",
    "e104d431:1538",
    "03ec74a5:1587",
    "e337facc:2402",
    "c5157d72:2402",
    "185e90af:2402",
    "1925ffbf:2156",
    "da0e1b9a:2160",
    "014ba6c5:2160",
    "352dedac:2160",
    "32ad98e4:1596",
    "93ac38f7:1605",
    "00709a61:1598",
    "03c62676:1598",
    "77074ba4:4",
    "5b2ac57d:1918",
  ],
  deep: [
    "4507cff8:1594",
    "f9efc659:1958",
    "b723b3ca:2591",
    "ab47ec60:1552",
    "f2db6979:1300",
    "f49d3ec9:2208",
    "22f2c88d:2266",
    "fe7c3241:2148",
    "30e1bb1a:2024",
    "0f87de07:1999",
    "5dcba3a5:1517",
    "7fb4732e:2753",
    "33044e82:1521",
    "737ef434:1592",
    "adecbff6:2392",
    "ee83a7ec:2404",
    "044cc3b5:2404",
    "4135db89:2152",
    "396a8440:2160",
    "014ba6c5:2160",
    "352dedac:2160",
    "3cda8163:1623",
    "f69a2c87:1629",
    "1b14cfe3:1613",
    "5d995ac2:1613",
    "77074ba4:4",
    "5b2ac57d:1918",
  ],
  shallow: [
    "621871de:1593",
    "4526b5f3:1990",
    "897d2852:2543",
    "c4b57e12:1557",
    "742ab914:1294",
    "cced6c4a:2174",
    "1b774b57:2239",
    "a6362e8b:2130",
    "2d3f058a:2023",
    "07956442:1986",
    "1f7c2a71:1493",
    "80091626:2719",
    "d261425b:1517",
    "7ecc36e8:1569",
    "8ec8a391:2403",
    "cca9e711:2403",
    "aa7169d6:2403",
    "d4a54b36:2160",
    "396a8440:2160",
    "014ba6c5:2160",
    "352dedac:2160",
    "4f7a88f6:1618",
    "5a9b4553:1601",
    "2236541a:1605",
    "cc8103fb:1605",
    "77074ba4:4",
    "5b2ac57d:1918",
  ],
  zero: [
    "5492821a:1593",
    // The picture of the speed: changed on purpose (2026-12-15), it no longer reads
    // "0.00 kn = 1.00 m every second" but "Speed is 0; the picture shows 1.00 m every second".
    "4784db0a:1978",
    "7371a054:2579",
    "47465332:1543",
    "742ab914:1294",
    "39bcf702:2170",
    "b8532764:2260",
    "9b04fcf9:2169",
    "ff3a8776:2023",
    "7730a6b9:1991",
    "2cba6289:1493",
    "8f7fd4ba:2741",
    "2b2f14d7:1516",
    "7d00a2c0:1566",
    "519a3029:2402",
    "c5157d72:2402",
    "185e90af:2402",
    "dce86dd3:2160",
    "da0e1b9a:2160",
    "014ba6c5:2160",
    "352dedac:2160",
    "93edc90f:1613",
    "852b8ce4:1613",
    "39359635:1613",
    "0e98c138:1613",
    "77074ba4:4",
    "5b2ac57d:1918",
  ],
  negative: [
    "5492821a:1593",
    "efa86c07:1958",
    "7371a054:2579",
    "47465332:1543",
    "742ab914:1294",
    "14919e07:2207",
    "ff84d38e:2243",
    "9b04fcf9:2169",
    "ff3a8776:2023",
    "bc89b8f6:1992",
    "2cba6289:1493",
    "8f7fd4ba:2741",
    "89c42f3e:1527",
    "99290cac:1586",
    "519a3029:2402",
    "c5157d72:2402",
    "185e90af:2402",
    "dce86dd3:2160",
    "da0e1b9a:2160",
    "014ba6c5:2160",
    "352dedac:2160",
    "93edc90f:1613",
    "852b8ce4:1613",
    "39359635:1613",
    "0e98c138:1613",
    "77074ba4:4",
    "5b2ac57d:1918",
  ],
  blank: [
    "5492821a:1593",
    "2c373e37:1955",
    "7371a054:2579",
    "47465332:1543",
    "742ab914:1294",
    "0496c421:2202",
    "c89445cb:2261",
    "9b04fcf9:2169",
    "ff3a8776:2023",
    "21838d9e:1991",
    "2cba6289:1493",
    "8f7fd4ba:2741",
    "8eb2789d:1526",
    "2ffbc9d3:1586",
    "519a3029:2402",
    "c5157d72:2402",
    "185e90af:2402",
    "dce86dd3:2160",
    "da0e1b9a:2160",
    "014ba6c5:2160",
    "352dedac:2160",
    "93edc90f:1613",
    "852b8ce4:1613",
    "39359635:1613",
    "0e98c138:1613",
    "77074ba4:4",
    "5b2ac57d:1918",
  ],
  huge: [
    "2468e1a6:1900",
    "79f9d85a:2556",
    "401518fd:2605",
    "4589aa37:1574",
    "13492c37:1305",
    "a6adb022:2221",
    "7a7b3888:2267",
    "7520c942:2197",
    "9399cc42:2017",
    "27e7ffac:2016",
    "b2571990:1553",
    "af45c9d5:2730",
    "01af025a:1549",
    "a656bac6:1620",
    "b52cafdd:2389",
    "2986e608:2389",
    "8ef43889:2400",
    "d24ff066:2178",
    "5e057cf3:2178",
    "014ba6c5:2160",
    "352dedac:2160",
    "df2dd189:1607",
    "465d1f9e:1607",
    "616bfacf:1606",
    "febc9bb4:1606",
    "77074ba4:4",
    "5b2ac57d:1918",
  ],
  tiny: [
    "a0bc1ce9:1593",
    "9faeddcd:1993",
    "ae64ccb5:2586",
    "782f18fb:1523",
    "c6012200:1303",
    "776ab90f:2175",
    "3ac9d01e:2239",
    "30e3d57f:2128",
    "7c608f82:2023",
    "d161a0a1:1986",
    "429de042:1493",
    "6afd7623:2701",
    "2b2f14d7:1516",
    "7d00a2c0:1566",
    "f6a5a5eb:2402",
    "6976c060:2403",
    "f54cd727:2403",
    "4857a978:2159",
    "396a8440:2160",
    "014ba6c5:2160",
    "352dedac:2160",
    "a119d53f:1613",
    "f40d45bc:1594",
    "5f10f2c6:1605",
    "0021b4c3:1605",
    "77074ba4:4",
    "5b2ac57d:1918",
  ],
  edge: [
    "5492821a:1593",
    "ad948a5c:1957",
    "c44d3b3b:2583",
    "e32573c9:1543",
    "742ab914:1294",
    "b12fc104:2206",
    "a3226375:2267",
    "830043d3:2183",
    "ff3a8776:2023",
    "d9f4cbdf:2005",
    "ad766092:1539",
    "3160a303:2721",
    "fe760a91:1534",
    "53dc53c4:1601",
    "9e1131e2:2396",
    "46d417f0:2396",
    "185e90af:2402",
    "0254620f:2162",
    "434a521a:2162",
    "014ba6c5:2160",
    "352dedac:2160",
    "72e4fe3f:1596",
    "a2cb4c8a:1596",
    "a48a9325:1599",
    "de410598:1599",
    "77074ba4:4",
    "5b2ac57d:1918",
  ],
  kmh: [
    "5492821a:1593",
    "1bf7fdcb:1960",
    "eeb7b797:2580",
    "47465332:1543",
    "742ab914:1294",
    "0496c421:2202",
    "c89445cb:2261",
    "9b04fcf9:2169",
    "ff3a8776:2023",
    "0b0586d4:1977",
    "2cba6289:1493",
    "0eaebacc:2742",
    "8eb2789d:1526",
    "2ffbc9d3:1586",
    "e337facc:2402",
    "c5157d72:2402",
    "185e90af:2402",
    "502b8376:2160",
    "396a8440:2160",
    "014ba6c5:2160",
    "352dedac:2160",
    "32ad98e4:1596",
    "5b83645b:1598",
    "00709a61:1598",
    "03c62676:1598",
    "77074ba4:4",
    "5b2ac57d:1918",
  ],
  center: [
    "5492821a:1593",
    "ad948a5c:1957",
    "eeb7b797:2580",
    "47465332:1543",
    "742ab914:1294",
    "0496c421:2202",
    "c89445cb:2261",
    "9b04fcf9:2169",
    "ff3a8776:2023",
    "0b0586d4:1977",
    "2cba6289:1493",
    "0eaebacc:2742",
    "8eb2789d:1526",
    "2ffbc9d3:1586",
    "e337facc:2402",
    "c5157d72:2402",
    "185e90af:2402",
    "502b8376:2160",
    "396a8440:2160",
    "014ba6c5:2160",
    "352dedac:2160",
    "32ad98e4:1596",
    "e610b739:1631",
    "a03c9dc7:1613",
    "a4f56262:1613",
    "77074ba4:4",
    "5b2ac57d:1918",
  ],
  "no-align": [
    "5492821a:1593",
    "ad948a5c:1957",
    "eeb7b797:2580",
    "47465332:1543",
    "742ab914:1294",
    "0496c421:2202",
    "c89445cb:2261",
    "9b04fcf9:2169",
    "ff3a8776:2023",
    "0b0586d4:1977",
    "2cba6289:1493",
    "0eaebacc:2742",
    "8eb2789d:1526",
    "2ffbc9d3:1586",
    "e337facc:2402",
    "c5157d72:2402",
    "185e90af:2402",
    "502b8376:2160",
    "396a8440:2160",
    "014ba6c5:2160",
    "352dedac:2160",
    "32ad98e4:1596",
    "5b83645b:1598",
    "00709a61:1598",
    "03c62676:1598",
    "77074ba4:4",
    "5b2ac57d:1918",
  ],
  "decimals-sv": [
    "c3c1bb1f:1592",
    "e8ac350b:1957",
    "ac7ab7e3:2590",
    "21fd76e0:1543",
    "df4d4a8e:1294",
    "b33c7321:2191",
    "8c6cfbeb:2264",
    "85c31fb3:2164",
    "857f6603:2027",
    "e1b28c0f:1994",
    "6b1cca0d:1498",
    "de31b1a6:2741",
    "2d804d42:1523",
    "5bfadb7d:1586",
    "9d8a2541:2402",
    "594a1332:2402",
    "a7b881eb:2402",
    "3ce808e7:2168",
    "48c5bec4:2168",
    "dda4cca3:2164",
    "344f19de:2168",
    "66bc5573:1621",
    "637bb155:1623",
    "047ff254:1614",
    "4e8f3f2f:1617",
    "77074ba4:4",
    "ad1d89ff:1918",
  ],
  text: [
    "5492821a:1593",
    "0c913b10:1958",
    "8e711d15:2582",
    "47465332:1543",
    "742ab914:1294",
    "0496c421:2202",
    "c89445cb:2261",
    "9b04fcf9:2169",
    "ff3a8776:2023",
    "0b0586d4:1977",
    "2cba6289:1493",
    "0eaebacc:2742",
    "8eb2789d:1526",
    "2ffbc9d3:1586",
    "e337facc:2402",
    "c5157d72:2402",
    "185e90af:2402",
    "502b8376:2160",
    "396a8440:2160",
    "014ba6c5:2160",
    "352dedac:2160",
    "32ad98e4:1596",
    "5b83645b:1598",
    "00709a61:1598",
    "03c62676:1598",
    "77074ba4:4",
    "5b2ac57d:1918",
  ],
};

/**
 * The digest and the length of what the handler of a "?" button in the cards
 * writes for every figure of the cards, together (120 figures, those without a
 * button as nothing), by set.
 */
const FIGURES: Readonly<Record<string, string>> = {
  base: "7e043c7c:242819",
  "base-sv": "abc71bf8:242819",
  hb3: "631abdeb:243146",
  second: "cac10ad9:243156",
  other: "cf2d4ebc:243195",
  lvs34: "cd1d094c:242879",
  deep: "c2d6d5c1:242818",
  shallow: "83d188d0:242505",
  zero: "efd44383:242935",
  negative: "efd44383:242935",
  blank: "efd44383:242935",
  huge: "c02398b1:242654",
  tiny: "2a686048:242334",
  edge: "72770d62:242865",
  kmh: "7e043c7c:242819",
  center: "a6aa7204:242989",
  "no-align": "7e043c7c:242819",
  "decimals-sv": "b8022d03:243390",
  text: "7e043c7c:242819",
};

/** The topics, in the order the earlier page lists them (line 1601). */
const TOPICS = [
  "dep",
  "sog",
  "ssr",
  "atr",
  "zt",
  "atsb",
  "atfa",
  "at-n",
  "maxd",
  "cone",
  "down",
  "dst",
  "side",
  "sso",
  "sst",
  "ssalign",
  "atw",
  "att",
] as const;

describe("what the module names", () => {
  it("writes the five elements of the dialog", () => {
    expect([...KEYS]).toEqual(["help-h", "help-sub", "help-fig", "help-x", "help-note"]);
  });

  it("has the 18 topics of the earlier page, in its order", () => {
    expect([...HELP_KEYS]).toEqual([...TOPICS]);
  });
});

describe("the topic of a field (helpKey and the test of addQM, lines 1734 to 1738)", () => {
  // [id, its topic, whether it has one]
  it.each([
    ["dep", "dep", true],
    ["sog", "sog", true],
    ["ssr", "ssr", true],
    ["atr", "atr", true],
    ["zt", "zt", true],
    ["atsb", "atsb", true],
    ["atfa", "atfa", true],
    ["at-n", "at-n", true],
    ["maxd", "maxd", true],
    ["cone", "cone", true],
    ["cone0", "cone", true],
    ["cone12", "cone", true],
    ["down", "down", true],
    ["down1", "down", true],
    ["dst", "dst", true],
    ["side0", "side", true],
    ["side", "side", true],
    ["sso", "sso", true],
    ["sst", "sst", true],
    ["ssalign", "ssalign", true],
    ["atw", "atw", true],
    ["att", "att", true],
    ["", "", false],
    ["x", "x", false],
    ["cone1x", "cone1x", false],
    ["1cone", "1cone", false],
    ["eq-ss", "eq-ss", false],
    ["img-p", "img-p", false],
    ["live-p", "live-p", false],
    ["ang-reset", "ang-reset", false],
    ["ssalign2", "ssalign2", false],
    ["side10", "side", true],
    ["Cone0", "Cone0", false],
    [" cone0", " cone0", false],
    ["cone0 ", "cone0 ", false],
    ["down2a", "down2a", false],
    ["sidex", "sidex", false],
    ["sd0", "sd0", false],
  ])("the field %j has the topic %j; a button for it: %s", (id, key, has) => {
    expect(helpKey(id)).toBe(key);
    expect(hasHelp(id)).toBe(has);
  });
});

describe("the title and the explanation of a topic (the fields t and x of HELP)", () => {
  // The names of the first imaging transducer and the live sonar, for five choices of transducers.
  const NAMES: readonly (readonly [string, string, string, string[]])[] = [
    [
      "lowrance",
      "",
      "at2",
      [
        "Depth under the transducer",
        "Speed over ground",
        "SideScan range per side",
        "Live sonar range",
        "Live sonar transducer below the surface",
        "Scout beam center, below horizontal",
        "Forward fan center, below horizontal",
        "One or two live sonar transducers",
        "Maximum depth",
        "2D cone width",
        "DownScan fan width, side to side",
        "DownScan fan thickness, front to back",
        "SideScan fan width",
        "Upper edge of the widest SideScan fan",
        "SideScan fan thickness, front to back",
        "How the narrower fans are aimed",
        "Live sonar fan width",
        "Live sonar slice thickness",
      ],
    ],
    [
      "hb_xm9hw",
      "",
      "ml2",
      [
        "Depth under the transducer",
        "Speed over ground",
        "Side Imaging range per side",
        "Live sonar range",
        "Live sonar transducer below the surface",
        "Landscape beam center, below horizontal",
        "Forward fan center, below horizontal",
        "One or two live sonar transducers",
        "Maximum depth",
        "2D cone width",
        "Down Imaging fan width, side to side",
        "Down Imaging fan thickness, front to back",
        "Side Imaging fan width",
        "Upper edge of the widest Side Imaging fan",
        "Side Imaging fan thickness, front to back",
        "How the narrower fans are aimed",
        "Live sonar fan width",
        "Live sonar slice thickness",
      ],
    ],
    [
      "lowrance_nose",
      "",
      "lvs34",
      [
        "Depth under the transducer",
        "Speed over ground",
        "SideScan range per side",
        "Live sonar range",
        "Live sonar transducer below the surface",
        "Perspective beam center, below horizontal",
        "Forward fan center, below horizontal",
        "One or two live sonar transducers",
        "Maximum depth",
        "2D cone width",
        "DownScan fan width, side to side",
        "DownScan fan thickness, front to back",
        "SideScan fan width",
        "Upper edge of the widest SideScan fan",
        "SideScan fan thickness, front to back",
        "How the narrower fans are aimed",
        "Live sonar fan width",
        "Live sonar slice thickness",
      ],
    ],
    [
      "other",
      "",
      "other",
      [
        "Depth under the transducer",
        "Speed over ground",
        "Side imaging range per side",
        "Live sonar range",
        "Live sonar transducer below the surface",
        "Flat mode beam center, below horizontal",
        "Forward fan center, below horizontal",
        "One or two live sonar transducers",
        "Maximum depth",
        "2D cone width",
        "Down imaging fan width, side to side",
        "Down imaging fan thickness, front to back",
        "Side imaging fan width",
        "Upper edge of the widest Side imaging fan",
        "Side imaging fan thickness, front to back",
        "How the narrower fans are aimed",
        "Live sonar fan width",
        "Live sonar slice thickness",
      ],
    ],
    [
      "lowrance",
      "",
      "at2xl",
      [
        "Depth under the transducer",
        "Speed over ground",
        "SideScan range per side",
        "Live sonar range",
        "Live sonar transducer below the surface",
        "Scout XL beam center, below horizontal",
        "Forward fan center, below horizontal",
        "One or two live sonar transducers",
        "Maximum depth",
        "2D cone width",
        "DownScan fan width, side to side",
        "DownScan fan thickness, front to back",
        "SideScan fan width",
        "Upper edge of the widest SideScan fan",
        "SideScan fan thickness, front to back",
        "How the narrower fans are aimed",
        "Live sonar fan width",
        "Live sonar slice thickness",
      ],
    ],
  ];

  const namesOfSet = (img: string, live: string): Names => namesOf(img, live);

  it.each(NAMES)(
    "%s, %s, %s: the 18 titles take the names of the transducers",
    (img, _sec, live, titles) => {
      const names = namesOfSet(img, live);
      expect(TOPICS.map((key) => helpTitle(key, names))).toEqual(titles);
    },
  );

  it("has no title and no explanation for a key that is no topic", () => {
    const names = namesOfSet("lowrance", "at2");
    expect(helpTitle("nothing", names)).toBeUndefined();
    expect(helpExplanation("nothing", names)).toBeUndefined();
    expect(helpTitle("", names)).toBeUndefined();
  });

  it("explains the topics that name no transducer in the same words for every choice of transducers", () => {
    const PLAIN = [
      "From the transducer face straight down to the bottom. If your display adds an offset to show depth from the surface or the keel, take it off first.",
      "Your speed over the bottom, as the GPS shows it (not through the water). Used for how fast marks move across 2D and DownScan screens and for distance behind the boat.",
      "How far out the screen reaches on each side, measured along the beam from the transducer (the straight-line, slant distance), not horizontally. With the bottom in the way, the horizontal reach on the bottom is shorter.",
      "The range you have set on the live sonar screen: how far from the transducer it draws, along the beam.",
      "How far below the surface the live sonar transducer sits. Only used in the live sonar section, where fish depths are given below the surface.",
      "How far below horizontal the middle of the Forward fan points. The fan spreads out to both sides of this line; the part that would point above the surface is left out.",
      "The depth down to which the manufacturer says this frequency still finds the bottom, in good conditions. Real reach depends on the bottom, the water and your settings. The calculator stops the beam there.",
      "The full width of the cone, edge to edge (not half of it), as seen from behind the boat. The cone is round, so it is the same seen from the side.",
      "How thick the fan is along the keel. It decides how long a strip of bottom each ping covers front to back, and how sharp things look along the track.",
      "The width of one side's fan, from its upper edge down to its inner edge. There is one such fan on each side of the boat.",
      "How far below horizontal the top edge of the widest fan points. Together with the fan width it decides whether the fan reaches straight down under the boat (upper edge + width = 90°).",
      "How thick the widest fan is along the keel, seen from above. The strip of bottom it covers each ping gets wider the farther out it is. Narrower fans are scaled in proportion.",
      "Not published. Aimed down to the inner edge, a narrow high-frequency fan still covers the bottom straight under the boat. Aimed around the center, it leaves a gap under the boat. If objects straight under the boat show on both sides at every frequency, the inner-edge choice matches your unit.",
      "How thick the fan is, seen edge-on. Targets anywhere inside this slice are drawn on the screen, so the slice gets thicker the farther out it reaches.",
    ];
    const KEYS_PLAIN = [
      "dep",
      "sog",
      "ssr",
      "atr",
      "zt",
      "atfa",
      "maxd",
      "cone",
      "dst",
      "side",
      "sso",
      "sst",
      "ssalign",
      "att",
    ];
    for (const [img, , live] of NAMES) {
      const names = namesOfSet(img, live);
      expect(KEYS_PLAIN.map((key) => helpExplanation(key, names))).toEqual(PLAIN);
    }
  });

  it.each([
    ["lowrance", "at2", "Scout", "DownScan"],
    ["hb_xm9hw", "ml2", "Landscape", "Down Imaging"],
    ["lowrance_nose", "lvs34", "Perspective", "DownScan"],
    ["other", "other", "Flat mode", "Down imaging"],
    ["lowrance", "at2xl", "Scout XL", "DownScan"],
  ])(
    "%s with %s: the explanations that name a transducer carry its names (%s, %s)",
    (img, live, flat, down) => {
      const names = namesOfSet(img, live);
      expect(helpExplanation("atsb", names)).toBe(
        `How far below horizontal the center of the <span data-n="flat">${flat}</span> slice points, set by how the transducer is tilted on its mount. Measure to the center of the beam, not its lower or upper edge.`,
      );
      expect(helpExplanation("at-n", names)).toBe(
        `Two units splayed apart, each with its own fan, double how far around the boat <span data-n="flat">${flat}</span> sees.`,
      );
      expect(helpExplanation("down", names)).toBe(
        `The full width of the thin <span data-n="down">${down}</span> fan across the boat, edge to edge. From the side it is only a few degrees thick (next setting).`,
      );
      expect(helpExplanation("atw", names)).toBe(
        `The full width of the live sonar fan, edge to edge. In Forward and Down it is the picture you see on the screen; in <span data-n="flat">${flat}</span> it is how far around you see.`,
      );
    },
  );

  it("leaves the text of a name's span as it is when the name is empty, and escapes what a name holds", () => {
    const names: Names = { side: "S", down: "", live: "L", flat: "A&B <c>", wide: "W" };
    expect(helpExplanation("down", names)).toContain('<span data-n="down">DownScan</span>');
    expect(helpExplanation("atsb", names)).toContain(
      '<span data-n="flat">A&amp;B &lt;c&gt;</span>',
    );
  });

  it("writes a no-break space of a name as the entity, as a text node is written into html", () => {
    // Added after the module was written (commit 356fa91), for a survivor of the mutation round.
    // Not recorded: the earlier page puts the name in with `textContent`, and html writes a text node so.
    const names: Names = { side: "S", down: "D D", live: "L", flat: "F", wide: "W" };
    expect(helpExplanation("down", names)).toContain('<span data-n="down">D&nbsp;D</span>');
  });
});

describe("the picture of a topic, from the fields of Settings (the handler of the buttons of Settings, lines 1757 to 1768)", () => {
  describe.each(SETS)("%s", (name, img, sec, live, over, locale) => {
    const input = inputOf(fieldsOf(img, sec, live, over), locale);
    const expected = SETTING[name] ?? [];

    it.each(IDS.map((id, i) => [id, expected[i]] as const))(
      "writes for %s what the earlier page wrote",
      (id, digest) => {
        const view = settingHelpView(input, id, labelOf(id));
        expect(dig(JSON.stringify(canon(view)))).toBe(digest);
      },
    );
  });

  it("has a row for every set and every id", () => {
    expect(Object.keys(SETTING).sort()).toEqual(SETS.map((s) => s[0]).sort());
    for (const set of SETS) expect(SETTING[set[0]]).toHaveLength(IDS.length);
  });

  const base = inputOf(fieldsOf("lowrance", "", "at2", {}), "en-US");

  it("writes the picture of the depth as the earlier page did", () => {
    expect(helpPicture("dep", "dep", base)).toBe(
      '<svg class="fig" viewBox="0 0 340 196" role="img"><line x1="4.0" y1="22.0" x2="336.0" y2="22.0" stroke="var(--water)" stroke-width="1.4"/><text x="334.0" y="18.0" text-anchor="end" font-size="11" fill="var(--muted)">surface</text><path d="M 116 14 L 174 14 L 186 8 L 180 25 L 116 25 Z" fill="var(--fg)" fill-opacity="0.8"/><circle cx="150" cy="30" r="3.5" fill="var(--fg)"/><rect x="4" y="170" width="332" height="8" fill="var(--ground)"/><line x1="4.0" y1="170.0" x2="336.0" y2="170.0" stroke="var(--muted)" stroke-width="1.2"/><text x="334.0" y="190.0" text-anchor="end" font-size="11" fill="var(--muted)">bottom</text><line x1="210.0" y1="30.0" x2="210.0" y2="170.0" stroke="var(--accent)" stroke-width="1.6"/><polygon points="210.0,30.0 207.7,35.5 212.3,35.5" fill="var(--accent)"/><polygon points="210.0,170.0 212.3,164.5 207.7,164.5" fill="var(--accent)"/><text x="236.0" y="104.0" text-anchor="middle" font-size="12" font-weight="600" fill="var(--accent)">10.0 m</text><line x1="150.0" y1="30.0" x2="210.0" y2="30.0" stroke="var(--muted)" stroke-width="0.8" stroke-dasharray="2 3"/><text x="158.0" y="46.0" text-anchor="start" font-size="11" fill="var(--muted)">transducer face</text></svg>',
    );
  });

  it("writes the picture of the speed as the earlier page did, in knots", () => {
    expect(helpPicture("sog", "sog", base)).toBe(
      '<svg class="fig" viewBox="0 0 340 124" role="img"><text x="8.0" y="16.0" text-anchor="start" font-size="11" fill="var(--muted)">seen from above, one mark per second</text><circle cx="20.0" cy="60" r="3" fill="var(--accent)"/><text x="20.0" y="82.0" text-anchor="middle" font-size="10" font-family="var(--font-data)" fill="var(--muted)">0 s</text><circle cx="80.0" cy="60" r="3" fill="var(--accent)"/><text x="80.0" y="82.0" text-anchor="middle" font-size="10" font-family="var(--font-data)" fill="var(--muted)">1 s</text><circle cx="140.0" cy="60" r="3" fill="var(--accent)"/><text x="140.0" y="82.0" text-anchor="middle" font-size="10" font-family="var(--font-data)" fill="var(--muted)">2 s</text><circle cx="200.0" cy="60" r="3" fill="var(--accent)"/><text x="200.0" y="82.0" text-anchor="middle" font-size="10" font-family="var(--font-data)" fill="var(--muted)">3 s</text><circle cx="260.0" cy="60" r="3" fill="var(--accent)"/><text x="260.0" y="82.0" text-anchor="middle" font-size="10" font-family="var(--font-data)" fill="var(--muted)">4 s</text><circle cx="320.0" cy="60" r="0" fill="var(--accent)"/><text x="320.0" y="82.0" text-anchor="middle" font-size="10" font-family="var(--font-data)" fill="var(--muted)">5 s</text><line x1="20.0" y1="60.0" x2="320.0" y2="60.0" stroke="var(--accent)" stroke-width="1" stroke-dasharray="3 3"/><path d="M 318 50 L 336 60 L 318 70 Z" fill="var(--fg)"/><text x="170.0" y="110.0" text-anchor="middle" font-size="12" fill="var(--fg)">2.0 kn = 1.03 m every second</text></svg>',
    );
  });

  it("writes the arrowheads of the dimension arrow of the depth to one decimal", () => {
    const picture = helpPicture("dep", "dep", base) ?? "";
    expect(picture).toContain(
      '<polygon points="210.0,30.0 207.7,35.5 212.3,35.5" fill="var(--accent)"/>',
    );
    expect(picture).toContain(
      '<polygon points="210.0,170.0 212.3,164.5 207.7,164.5" fill="var(--accent)"/>',
    );
  });

  it("writes every point of every picture of the topics to one decimal", () => {
    let seen = 0;
    for (const id of IDS) {
      const picture = helpPicture(helpKey(id), id, base) ?? "";
      for (const list of picture.matchAll(/ points="([^"]*)"/g)) {
        for (const number of (list[1] ?? "").split(/[ ,]/)) {
          expect(number).toMatch(/^-?\d+\.\d$/);
          seen += 1;
        }
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  it("has no picture for a key that is no topic", () => {
    expect(helpPicture("nothing", "nothing", base)).toBeUndefined();
  });

  it("has no dialog for a field that has no topic", () => {
    expect(settingHelpView(base, "nothing", "Label")).toBeUndefined();
    expect(settingHelpView(base, "eq-ss", "Label")).toBeUndefined();
  });

  it("writes the five elements of the dialog, and nothing else", () => {
    const view = settingHelpView(base, "cone0", "Label");
    expect(Object.keys(view ?? {}).sort()).toEqual([...KEYS].sort());
    expect(view?.["help-note"]).toEqual({ text: "Drawn with your current settings." });
    expect(Object.keys(view?.["help-fig"] ?? {})).toEqual(["html"]);
    expect(Object.keys(view?.["help-x"] ?? {})).toEqual(["html"]);
  });

  describe("the line under the title (lines 1762 and 1763)", () => {
    // [id, the text of the label, the line, whether it is hidden]
    it.each([
      ["cone0", "  2D, Medium  \n", "Setting: 2D, Medium", false],
      ["cone0", "", "", true],
      ["cone0", "   ", "", true],
      ["dep", "Depth", "", true],
      ["dep", "", "", true],
      ["side1", "A & B <c>", "Setting: A & B <c>", false],
      ["down2", "x", "Setting: x", false],
    ])("for %s with the label %j: %j, hidden: %s", (id, label, line, hidden) => {
      const view = settingHelpView(base, id, label);
      expect(view?.["help-sub"]).toEqual({ text: line, hidden });
    });
  });

  it("names the transducers in the explanation of the dialog", () => {
    const hb = inputOf(fieldsOf("hb_xm9hw", "", "ml2", {}), "en-US");
    expect(settingHelpView(hb, "at-n", "L")?.["help-x"]).toEqual({
      html: 'Two units splayed apart, each with its own fan, double how far around the boat <span data-n="flat">Landscape</span> sees.',
    });
    expect(settingHelpView(hb, "down0", "L")?.["help-h"]).toEqual({
      text: "Down Imaging fan width, side to side",
    });
  });
});

describe("the picture of a figure of the cards (the handler of the buttons of the cards, lines 1743 to 1756)", () => {
  describe.each(SETS)("%s", (name, img, sec, live, over, locale) => {
    const fields = fieldsOf(img, sec, live, over);
    const input = inputOf(fields, locale);
    const rows = dataRows({
      local: { "img-p": img, "img-s": sec, "live-p": live },
      fmt: createFormatter(locale),
    });

    it("writes for each of the 120 figures what the earlier page wrote", () => {
      expect(rows).toHaveLength(120);
      const all = rows.map((row) => canon(figureHelpView(input, row)));
      expect(dig(JSON.stringify(all))).toBe(FIGURES[name]);
    });
  });

  const base = inputOf(fieldsOf("lowrance", "", "at2", {}), "en-US");
  const rows = dataRows({
    local: { "img-p": "lowrance", "img-s": "", "live-p": "at2" },
    fmt: createFormatter("en-US"),
  });
  const NOTE =
    "Drawn with this preset figure; everything else in the picture uses your current settings.";

  // The earlier page set `a.sso`, `a.atw` and `a.att` to the figure as well (line 1748); the
  // pictures of those three topics read the figure through `HOV` only (line 1600), so the number of
  // Settings for the same field is of no use to them and the port does not set it.
  it.each(["sso", "atw", "att"])(
    "draws the picture of a figure of the topic %s with the figure, whatever Settings holds for that field",
    (key) => {
      const of = rows.filter((row) => row.helpKey === key);
      expect(of.length).toBeGreaterThan(0);
      const other = {
        ...base,
        settings: { ...base.settings, sso: 77, atw: 88, att: 99, atsb: 66 },
      };
      for (const row of of) {
        expect(figureHelpView(other, row)).toEqual(figureHelpView(base, row));
      }
    },
  );

  it("has no dialog for the figure without a button, the list of frequencies", () => {
    expect(figureHelpView(base, rows[0] as (typeof rows)[number])).toBeUndefined();
  });

  // [the figure, the title, the line under it, the digest of the picture, of the explanation]
  it.each([
    [
      1,
      "2D cone width",
      "Lowrance Active Imaging HD 3-in-1 (Medium/High): 2D Medium CHIRP 83 kHz, cone width, 50°",
      "e115e7dd:1987",
      "03345779:145",
    ],
    [
      2,
      "Maximum depth",
      "Lowrance Active Imaging HD 3-in-1 (Medium/High): 2D Medium CHIRP 83 kHz, max depth, 305 m",
      "3b3e4192:1499",
      "301f617f:204",
    ],
    [
      9,
      "SideScan fan width",
      "Lowrance Active Imaging HD 3-in-1 (Medium/High): SideScan 455 kHz CHIRP, fan width, 85°",
      "ae249f3d:1277",
      "0d9503a9:120",
    ],
    [
      10,
      "SideScan range per side",
      "Lowrance Active Imaging HD 3-in-1 (Medium/High): SideScan 455 kHz CHIRP, max range per side, 91 m",
      "98caefa5:2145",
      "4983b59b:218",
    ],
    [
      11,
      "SideScan fan width",
      "Lowrance Active Imaging HD 3-in-1 (Medium/High): SideScan 1075 kHz CHIRP, fan width, 36°",
      "04d7de77:1279",
      "0d9503a9:120",
    ],
    [
      13,
      "Upper edge of the widest SideScan fan",
      "Lowrance Active Imaging HD 3-in-1 (Medium/High): SideScan upper fan edge, 5°",
      "2cb39bbc:1564",
      "903381c0:183",
    ],
    [
      105,
      "SideScan fan width",
      "Other (Garmin or anything else: enter your own): Side imaging Low, fan width, 85°",
      "ae249f3d:1277",
      "0d9503a9:120",
    ],
    [
      112,
      "Live sonar fan width",
      "Garmin LiveScope Plus (LVS34): Fan width, 135°",
      "54dffa3b:1183",
      "b6af5cc8:178",
    ],
    [
      113,
      "Live sonar slice thickness",
      "Garmin LiveScope Plus (LVS34): Slice thickness, 20°",
      "070dcb18:1255",
      "51ae3c96:149",
    ],
    [
      116,
      "Live sonar fan width",
      "Other (enter your own): Fan width, 135°",
      "54dffa3b:1183",
      "b6af5cc8:178",
    ],
    [
      118,
      "DownScan fan thickness, front to back",
      "All imaging transducers: DownScan fan thickness, front to back, 3°",
      "43f7d39f:1638",
      "2053315a:149",
    ],
    [
      119,
      "SideScan fan thickness, front to back",
      "All imaging transducers: SideScan fan thickness, front to back, 2°",
      "df5cac26:1139",
      "42de03a7:174",
    ],
  ])(
    "figure %d: its topic's title, the figure named under it, and the figure drawn",
    (i, title, line, figure, explanation) => {
      const view = figureHelpView(base, rows[i] as (typeof rows)[number]);
      expect(view?.["help-h"]).toEqual({ text: title });
      expect(view?.["help-sub"]).toEqual({ text: line, hidden: false });
      expect(view?.["help-note"]).toEqual({ text: NOTE });
      expect(dig(view?.["help-fig"]?.html ?? "")).toBe(figure);
      expect(dig(view?.["help-x"]?.html ?? "")).toBe(explanation);
    },
  );

  it("draws the depth of the figure, not the depth of the fields, for the maximum depth", () => {
    const view = figureHelpView(base, rows[2] as (typeof rows)[number]);
    expect(view?.["help-fig"]?.html).toContain(">305.0 m</text>");
    expect(view?.["help-fig"]?.html).toContain('viewBox="0 0 340 218"');
  });

  it("draws the cone width of the figure with the depth of the fields: 50 degrees, 9.3 m wide at 10 m", () => {
    const view = figureHelpView(base, rows[1] as (typeof rows)[number]);
    const html = view?.["help-fig"]?.html ?? "";
    expect([...html.matchAll(/>([^<]*)<\/text>/g)].map((m) => m[1])).toEqual([
      "surface",
      "bottom",
      "50°",
      "9.3 m",
    ]);
    expect(html.startsWith('<svg class="fig" viewBox="0 0 340 216" role="img">')).toBe(true);
  });
});
// ---------------------------------------------------------------------------
// Rows added after the module was written (review round 1)
// ---------------------------------------------------------------------------

/**
 * A key that every object has (`constructor`, `toString`, `__proto__` ...) is no topic: the earlier
 * page found it with `HELP[k]` on a plain object and gave it a button and a dialog (a title that is
 * nothing, no picture, the word `undefined`); the page looks topics up among its own now.
 */
describe("a key that every object has is no topic", () => {
  const base = inputOf(fieldsOf("lowrance", "", "at2", {}), "en-US");
  const INHERITED = ["constructor", "toString", "__proto__", "hasOwnProperty", "valueOf"] as const;
  const [row1] = dataRows({
    local: { "img-p": "lowrance", "img-s": "", "live-p": "at2" },
    fmt: createFormatter("en-US"),
  }).slice(1);

  it.each(INHERITED)('has no "?" button for the field %s', (id) => {
    expect(helpKey(id)).toBe(id);
    expect(hasHelp(id)).toBe(false);
  });

  it("does not add them to the list of the topics", () => {
    expect(HELP_KEYS).toHaveLength(18);
    for (const id of INHERITED) expect(HELP_KEYS).not.toContain(id);
  });

  it.each(INHERITED)("opens no dialog for the button of %s in Settings", (id) => {
    expect(settingHelpView(base, id, "  Label ")).toBeUndefined();
  });

  it.each(INHERITED)("opens no dialog for a figure whose topic is %s", (hk) => {
    if (row1 === undefined) throw new Error("no row");
    const row = { ...row1, who: "W&<", name: "Nm", val: "5°", helpKey: hk, helpValue: 5 };
    expect(figureHelpView(base, row)).toBeUndefined();
  });

  it("has no title, no explanation and no picture for them", () => {
    for (const id of INHERITED) {
      expect(helpTitle(id, base.names)).toBeUndefined();
      expect(helpExplanation(id, base.names)).toBeUndefined();
      expect(helpPicture(id, id, base)).toBeUndefined();
    }
  });

  it("still has no topic for a key the object does not have", () => {
    expect(hasHelp("nothing")).toBe(false);
    expect(hasHelp("constructor1")).toBe(false);
    expect(helpPicture("nothing", "nothing", base)).toBeUndefined();
  });

  it.each(INHERITED)(
    "draws a field named %s with the number of Settings, not with a property of the override",
    (id) => {
      // The override holds the figure of the topic `cone` only; a field whose own topic is none
      // finds nothing there, though every object has a property of that name.
      const withOverride = helpPicture("cone", id, base, { key: "cone", value: 50 });
      expect(withOverride).toBe(helpPicture("cone", id, base));
    },
  );

  it("still draws a field with the figure of the override of its topic", () => {
    expect(helpPicture("cone", "cone0", base, { key: "cone", value: 33 })).not.toBe(
      helpPicture("cone", "cone0", base),
    );
  });
});

describe("a transducer's name in the text of a picture (lines 1642, 1661 and 1722)", () => {
  const base = inputOf(fieldsOf("lowrance", "", "at2", {}), "en-US");
  const odd = { ...base, names: { ...base.names, flat: 'F<b>&"' } };

  // The earlier page writes the name into the `text` of the picture with no escape; the page now
  // writes it as a text, as it writes it in the explanation (the decision of 2026-12-02).
  it.each([
    ["atsb", 'from the side, F&lt;b&gt;&amp;" aimed ahead</text>'],
    ["at-n", 'from above, F&lt;b&gt;&amp;" view, boat heading up</text>'],
    [
      "atw",
      'the fan face-on (in Forward it stands on edge, in F&lt;b&gt;&amp;" it lies flat)</text>',
    ],
  ])("writes it escaped into the picture of %s", (id, text) => {
    expect(helpPicture(id, id, odd)).toContain(`fill="var(--muted)">${text}`);
  });

  it("escapes it in the explanation", () => {
    expect(helpExplanation("atsb", odd.names)).toContain(
      '<span data-n="flat">F&lt;b&gt;&amp;"</span>',
    );
  });
});

describe("a number typed into a field, in the pictures (the order of the arithmetic)", () => {
  // The rows of this describe were added after the module was written, for the mutation round of
  // review round 1: a picture prints some numbers in full (the height of the `viewBox` of the
  // pictures drawn to a scale, the arrow of the speed), so a change of the order of a product or a
  // quotient (`a / b` as `a * (1 / b)`, `a * b * c` as `a * (b * c)`) changes the page for some
  // numbers a person types, and for none of the numbers the other rows use. Each row types one
  // number into one field of a page (the set, and the field with the text typed), and holds the
  // digest and the length of the picture the earlier page's lines drew for it (printed by them).
  // [the set, the field, the text typed, the unit of the speed, the field whose picture, the digest]
  const ROWS: readonly (readonly [string, string, string, string, string, string])[] = [
    ["base", "sog", "0.21", "kn", "sog", "b880d898:1525"],
    ["base", "dep", "0.9", "kn", "cone0", "41b29c35:1988"],
    ["base", "dep", "0.9", "kn", "dst", "43f7d39f:1638"],
    ["base", "sog", "0.09", "kn", "sog", "31e1343d:1516"],
    ["base", "atr", "3.53", "kn", "atr", "b00a1f7a:1245"],
    ["base", "sog", "0.7", "kn", "sog", "89ed23bd:1518"],
    ["base", "atr", "39.5", "kn", "atr", "808173e5:1246"],
    ["base", "zt", "0.63", "kn", "zt", "122d974c:927"],
    ["deep", "cone0", "180", "kn", "cone0", "a7d21faf:3080"],
    ["base", "ssr", "0.1", "kn", "ssr", "0fe7ece3:2152"],
    ["base", "dep", "107.3", "kn", "down0", "656808bf:1733"],
    ["base", "sso", "2.5", "kn", "ssr", "6ddfa9e9:2105"],
    ["base", "sog", "0.27", "kn", "sog", "b972734d:1527"],
    ["base", "sog", "1.4", "kn", "sog", "ac490259:1517"],
    ["base", "sog", "2.7", "kn", "sog", "f3c601c1:1517"],
    ["base", "sog", "2.8", "kn", "sog", "f9061e40:1517"],
    ["base", "sog", "2.9", "kn", "sog", "681fd728:1517"],
    ["base", "sog", "5.4", "kn", "sog", "00919821:1517"],
    ["base", "sog", "1.1", "kmh", "sog", "dae7c879:1519"],
    ["base", "sog", "2.2", "kmh", "sog", "33063ebc:1519"],
    ["base", "sog", "4.4", "kmh", "sog", "23441970:1519"],
    ["base", "sog", "5.9", "kmh", "sog", "03b85d1e:1519"],
    ["base", "ssr", "10.5", "kn", "ssr", "183d86ae:2152"],
    ["base", "ssr", "1.1", "kn", "ssr", "415e70e1:2106"],
    ["base", "ssr", "1.2", "kn", "ssr", "8763bd46:2106"],
    ["base", "ssr", "1.6", "kn", "ssr", "c71ba445:2151"],
    ["base", "ssr", "1.7", "kn", "ssr", "2f434fb3:2106"],
    ["base", "ssr", "1.8", "kn", "ssr", "0eb4d418:2106"],
    ["base", "atr", "55", "kn", "atr", "0f00de22:1246"],
    ["base", "atr", "110", "kn", "atr", "2e5f8992:1247"],
    ["base", "atr", "123", "kn", "atr", "96408da8:1247"],
    ["base", "atr", "27.5", "kn", "atr", "0b1b7a44:1246"],
    ["base", "atr", "1.8", "kn", "atr", "06a2a45d:1245"],
    ["base", "atr", "3.6", "kn", "atr", "72b82911:1245"],
    ["base", "atr", "6.3", "kn", "atr", "5ca7ee9d:1245"],
    ["base", "atr", "56.1", "kn", "atr", "c045cff4:1246"],
    ["base", "atr", "106.3", "kn", "atr", "09a931c0:1247"],
    ["base", "atr", "112.2", "kn", "atr", "18a5bdc2:1247"],
    ["base", "dep", "55", "kn", "dst", "43f7d39f:1638"],
    ["base", "dep", "110", "kn", "dst", "43f7d39f:1638"],
    ["base", "dep", "123", "kn", "dst", "43f7d39f:1638"],
    ["base", "dep", "220", "kn", "dst", "43f7d39f:1638"],
    ["base", "dep", "246", "kn", "dst", "43f7d39f:1638"],
    ["base", "dep", "249", "kn", "dst", "43f7d39f:1638"],
    ["base", "dep", "253", "kn", "dst", "43f7d39f:1638"],
  ];

  it.each(ROWS)(
    "%s page, %s typed as %s (%s): the picture of %s is the earlier page's",
    (set, field, text, unit, id, digest) => {
      const found = SETS.find((s) => s[0] === set);
      if (found === undefined) throw new Error(`no set ${set}`);
      const [, img, sec, live, over, locale] = found;
      const input = inputOf(
        fieldsOf(img, sec, live, { ...over, sogu: unit, [field]: text }),
        locale,
      );
      const picture = helpPicture(helpKey(id), id, input);
      expect(dig(picture ?? "")).toBe(digest);
    },
  );
});

describe("two numbers typed into two fields, in the pictures (the order of the arithmetic, dense grids)", () => {
  // The rows of this describe were added after the module was written, for review round 2
  // (findings 1 and 2, and the mutants of the sums and products of three terms): the sum
  // `o + w - v` of the `side` picture (both alignments), the sum of the `atsb` picture, and
  // others of the same kind, change the printed `viewBox` height or an arrow for some pairs of
  // typed numbers and for none of the numbers of the rows above (a pair is needed: the width of
  // the widest fan, the thickness, the depth). Each row types one or two numbers into the fields
  // of the default page (Lowrance, ActiveTarget 2, en-US), sets the speed unit and the alignment
  // of the SideScan fans, and holds the digest and the length of the picture the earlier page's
  // lines drew (printed by them). The rows from "side0: 1.3" to "atsb: 2.2" are the examples of
  // the review, the last row was found by a grid of 300,000 pairs; the rows before them are a
  // greedy set cover of the mutants that dense random grids (80,000 pairs of one- and
  // two-decimal numbers per picture) reached.
  // [the fields typed, the speed unit, the alignment, the field whose picture, the digest]
  const ROWS: readonly (readonly [
    Readonly<Record<string, string>>,
    string,
    string,
    string,
    string,
  ])[] = [
    [{ sog: "57.2" }, "kn", "inner", "sog", "b23f347f:1519"],
    [{ side0: "81.4", side1: "6.66" }, "kn", "center", "sso", "00b4f970:1578"],
    [{ atr: "154.78", atw: "171.9" }, "kmh", "center", "atr", "852096d2:1247"],
    [{ cone0: "15.6", dep: "93.3" }, "kn", "inner", "cone0", "88161535:1988"],
    [{ sog: "0.27" }, "kn", "inner", "sog", "b972734d:1527"],
    [{ side0: "19.3", side1: "60.9" }, "kn", "inner", "side0", "2d9b1681:1320"],
    [{ side0: "27.8", side1: "31.69" }, "kmh", "center", "side0", "8bce61a2:1278"],
    [{ atr: "41.3", atfa: "-54" }, "kmh", "center", "atr", "ce77764e:1246"],
    [{ att: "3.37", atsb: "1.5" }, "kmh", "inner", "atsb", "aa6a90e5:1715"],
    [{ att: "15.26", atsb: "-6.7" }, "kn", "center", "atsb", "0041927d:1720"],
    [{ atr: "232.7", atw: "92.2" }, "kn", "inner", "atr", "af88f012:1247"],
    [{ side0: "59.6", sso: "27.08" }, "kmh", "inner", "sso", "caec3747:1581"],
    [{ atr: "259.81", atfa: "-86.5" }, "kmh", "center", "atr", "c87496c4:1262"],
    [{ atw: "97.75" }, "kn", "center", "at-n", "9d105f7e:1834"],
    [{ side0: "1.3", side1: "1.1" }, "kn", "inner", "side1", "bd685c18:1260"],
    [{ side0: "1.3", side1: "1.1" }, "kn", "inner", "side0", "8bbd7f28:1260"],
    [{ side0: "1.3", side1: "1.1" }, "kn", "center", "side1", "2d58b5a1:1261"],
    [{ side0: "54.4" }, "kn", "center", "side0", "0082a983:1293"],
    [{ atsb: "1.3", att: "1.0" }, "kn", "inner", "atsb", "b68f698b:1715"],
    [{ atsb: "2.2", att: "1.0" }, "kn", "inner", "atsb", "ac26423d:1715"],
    [{ side0: "0.6", side1: "1.05" }, "kn", "center", "sso", "4f1616e7:1556"],
    // A cone of 180 degrees has a half-width of tan(90 degrees), about 1.6e16, where a product
    // of two numbers is rounded to a multiple of 2: the picture shows the order of `2 * H * tan`
    // and of `H * sc` (the depth of the fan) for a depth of 0.9, and for none of the depths the
    // rows above type with it. Found by a sweep of 3,284,400 pictures of one typed number.
    [{ cone0: "180", dep: "0.9" }, "kn", "inner", "cone0", "352055c6:3078"],
  ];

  it.each(ROWS)(
    "%j (%s, %s): the picture of %s is the earlier page's",
    (typed, unit, align, id, digest) => {
      const input = inputOf(
        fieldsOf("lowrance", "", "at2", { ...typed, sogu: unit, ssalign: align }),
        "en-US",
      );
      expect(dig(helpPicture(helpKey(id), id, input) ?? "")).toBe(digest);
    },
  );
});

// ---------------------------------------------------------------------------
// Against the recorded page
// ---------------------------------------------------------------------------

declare const __dirname: string;
interface FileSystem {
  existsSync(path: string): boolean;
  readFileSync(path: string, encoding: "utf8"): string;
}
const { existsSync, readFileSync } = jest.requireActual<FileSystem>("node:fs");

const RECORDED = `${__dirname}/../fixtures/legacy`;

/** The section of the page the preset cards of Settings are recorded in. */
const SECTION_FILE = "set";

interface RecordedPatch {
  html?: string | { fnv1a: string; length: number };
}

interface Same {
  same: string;
}

interface RecordedFile {
  patches: Record<string, RecordedPatch | Same>;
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

/** The section file of a scenario and scheme (`<scenario>/<scheme>`), or the file the index says it equals. */
function sectionFile(at: string): RecordedFile | undefined {
  let path = `${at}/${SECTION_FILE}.json`;
  for (let equal = index.omitted[path]; equal !== undefined; equal = index.omitted[path])
    path = equal;
  return existsSync(`${RECORDED}/${path}`) ? read<RecordedFile>(path) : undefined;
}

/** The html of every element of a section that the earlier page wrote, read where a `same` says it is. */
function htmls(at: string): string[] {
  const out: string[] = [];
  const file = sectionFile(at);
  if (file === undefined) return out;
  for (const key of Object.keys(file.patches)) {
    let value: RecordedPatch | Same | undefined = file.patches[key];
    for (let hops = 0; value !== undefined && "same" in value; hops += 1) {
      if (hops > 2) throw new Error(`${at}, ${key}: more than two "same" in a row`);
      value = sectionFile(value.same)?.patches[key];
    }
    if (value !== undefined && "html" in value && typeof value.html === "string") {
      out.push(value.html);
    }
  }
  return out;
}

const PAIRS = index.scenarios.flatMap((scenario) =>
  index.schemes.map((scheme): [string, string] => [scenario.name, scheme]),
);

describe("against the recorded page: the '?' buttons of Settings", () => {
  const BUTTON = /<button type="button" class="qm" data-help="([^"]+)"/g;
  const LABEL = /<label for="([^"]+)">(.*?)<\/label>/g;

  it("has a topic for every button the earlier page put in a label, in every scenario", () => {
    const seen = new Set<string>();
    for (const [name, scheme] of PAIRS) {
      for (const html of htmls(`${name}/${scheme}`)) {
        for (const match of html.matchAll(BUTTON)) seen.add(String(match[1]));
      }
    }
    expect(seen.size).toBe(26);
    for (const id of seen) expect(hasHelp(id)).toBe(true);
  });

  it("has a button in each label of the two preset cards exactly when the module has a topic for its field", () => {
    let labels = 0;
    for (const [name, scheme] of PAIRS) {
      const file = sectionFile(`${name}/${scheme}`);
      if (file === undefined) continue;
      for (const html of htmls(`${name}/${scheme}`)) {
        for (const match of html.matchAll(LABEL)) {
          labels += 1;
          const id = String(match[1]);
          expect(String(match[2]).includes(`data-help="${id}"`)).toBe(hasHelp(id));
        }
      }
    }
    expect(labels).toBe(4100);
  });
});

describe("the picture of the speed with no data from a provider", () => {
  const fields = fieldsOf("lowrance", "", "at2", {});
  const typed = inputOf(fields, "en-US");
  const text = (picture: string | undefined): string =>
    (picture ?? "")
      .replace(/<[^>]*>/g, "|")
      .split("|")
      .filter(Boolean)
      .join(" ");

  it("says No data for the speed, with the example it draws, and never a dash or the old value", () => {
    // A speed with no data reaches Settings as an empty field, so the picture draws its example of 1 m/s.
    const empty = inputOf({ ...fields, sog: "" }, "en-US");
    const nodata = { ...empty, sources: { depth: "settings", sog: "nodata" } } as const;
    const said = text(helpPicture("sog", "sog", nodata));
    expect(said).toContain("No data; the picture shows 1.00 m every second");
    expect(said).not.toContain("kn =");
  });

  it("says Speed is 0, with the example it draws, for a typed 0 and for a live 0, never 0 kn = 1.00 m", () => {
    const zero = inputOf({ ...fields, sog: "0" }, "en-US");
    const typedZero = text(helpPicture("sog", "sog", zero));
    expect(typedZero).toContain("Speed is 0; the picture shows 1.00 m every second");
    expect(typedZero).not.toContain("kn =");
    const liveZero = { ...zero, sources: { depth: "settings", sog: "live" } } as const;
    expect(text(helpPicture("sog", "sog", liveZero))).toContain(
      "Speed is 0; the picture shows 1.00 m every second",
    );
    // In km/h too: the example is the same metre a second.
    const kmh = inputOf({ ...fields, sog: "0", sogu: "km/h" }, "en-US");
    expect(text(helpPicture("sog", "sog", kmh))).toContain(
      "Speed is 0; the picture shows 1.00 m every second",
    );
  });

  it("keeps today's text for a live speed, a typed one, and a call without sources", () => {
    const line = "2.0 kn = 1.03 m every second";
    expect(text(helpPicture("sog", "sog", typed))).toContain(line);
    const live = { ...typed, sources: { depth: "settings", sog: "live" } } as const;
    expect(text(helpPicture("sog", "sog", live))).toContain(line);
    const same = { ...typed, sources: { depth: "settings", sog: "settings" } } as const;
    expect(text(helpPicture("sog", "sog", same))).toContain(line);
  });
});

/**
 * What the dialog writes for a topic, for every input a caller can pass. The dialog looks the topic
 * up first and refuses a key that is none, so its title, its explanation and its picture are
 * written only for one of the eighteen, and no picture of them throws: the rows below pin both, so
 * that the code that once wrote an empty title, the word `undefined` or an empty picture for a key
 * that is no topic, or for a picture that threw, is not there to keep.
 */
describe("the dialog of a topic, for every input a caller can pass", () => {
  // The titles of the eighteen topics for the Lowrance preset with the live sonar at2.
  const TITLES = [
    "Depth under the transducer",
    "Speed over ground",
    "SideScan range per side",
    "Live sonar range",
    "Live sonar transducer below the surface",
    "Scout beam center, below horizontal",
    "Forward fan center, below horizontal",
    "One or two live sonar transducers",
    "Maximum depth",
    "2D cone width",
    "DownScan fan width, side to side",
    "DownScan fan thickness, front to back",
    "SideScan fan width",
    "Upper edge of the widest SideScan fan",
    "SideScan fan thickness, front to back",
    "How the narrower fans are aimed",
    "Live sonar fan width",
    "Live sonar slice thickness",
  ] as const;
  const FIELD_OF: Readonly<Record<string, string>> = {
    cone: "cone0",
    down: "down0",
    side: "side0",
  };
  const fieldOf = (key: string): string => FIELD_OF[key] ?? key;
  const base = inputOf(fieldsOf("lowrance", "", "at2", {}), "en-US");
  const first = dataRows({
    local: { "img-p": "lowrance", "img-s": "", "live-p": "at2" },
    fmt: createFormatter("en-US"),
  })[1];
  const isPicture = (p: string | undefined): boolean =>
    typeof p === "string" &&
    p.startsWith('<svg class="fig" viewBox="0 0 340 ') &&
    p.endsWith("</svg>");

  it("has a title for each of the eighteen topics", () => {
    expect(TITLES).toHaveLength(TOPICS.length);
  });

  it.each(TOPICS.map((key, i) => [key, TITLES[i]] as const))(
    "%s: the dialog of the button in Settings holds the title, the explanation and the picture of the topic",
    (key, title) => {
      const view = settingHelpView(base, fieldOf(key), "Label");
      expect(view?.["help-h"]).toEqual({ text: title });
      const explanation = view?.["help-x"]?.html;
      expect(explanation).toBe(helpExplanation(key, base.names));
      expect(explanation).not.toBe("");
      expect(explanation).not.toBe("undefined");
      expect(isPicture(view?.["help-fig"]?.html)).toBe(true);
      expect(view?.["help-fig"]?.html).toBe(helpPicture(key, fieldOf(key), base));
    },
  );

  it.each(TOPICS.map((key, i) => [key, TITLES[i]] as const))(
    "%s: the dialog of the button of a figure holds the title, the explanation and the picture of the topic",
    (key, title) => {
      if (first === undefined) throw new Error("no row");
      const row = { ...first, who: "W", name: "Nm", val: "5°", helpKey: key, helpValue: 5 };
      const view = figureHelpView(base, row);
      expect(view?.["help-h"]).toEqual({ text: title });
      const explanation = view?.["help-x"]?.html;
      expect(explanation).toBe(helpExplanation(key, base.names));
      expect(explanation).not.toBe("");
      expect(explanation).not.toBe("undefined");
      expect(isPicture(view?.["help-fig"]?.html)).toBe(true);
    },
  );

  it.each([
    "",
    "undefined",
    "null",
    "nothing",
    "Dep",
    "dep ",
    "cone1x",
    "constructor",
    "__proto__",
    "toString",
    "hasOwnProperty",
    "valueOf",
  ])("refuses the name %j in every way a caller asks for a topic", (name) => {
    if (first === undefined) throw new Error("no row");
    expect(hasHelp(name)).toBe(false);
    expect(helpTitle(name, base.names)).toBeUndefined();
    expect(helpExplanation(name, base.names)).toBeUndefined();
    expect(helpPicture(name, name, base)).toBeUndefined();
    expect(helpPicture(name, name, base, { key: name, value: 5 })).toBeUndefined();
    expect(settingHelpView(base, name, "Label")).toBeUndefined();
    expect(figureHelpView(base, { ...first, helpKey: name, helpValue: 5 })).toBeUndefined();
  });

  it("refuses a figure that has no topic at all", () => {
    if (first === undefined) throw new Error("no row");
    expect(
      figureHelpView(base, { ...first, helpKey: undefined, helpValue: undefined }),
    ).toBeUndefined();
    expect(figureHelpView(base, { ...first, helpKey: undefined, helpValue: 5 })).toBeUndefined();
  });

  describe("no picture of a topic throws, and each is drawn whole, for the numbers a field or a figure can hold", () => {
    const NUMBERS = [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      0,
      -0,
      -1,
      5e-324,
      1e-300,
      1e300,
      Number.MAX_VALUE,
      3.7,
    ] as const;
    const FIELDS = [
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
      "ms",
      "swmax",
    ] as const;
    const listOf = (a: number) => [
      { f: "x", a, def: a },
      { f: "y", a, def: a },
      { f: "z", a, def: a },
    ];
    const everything = (v: number) => ({
      ...base.settings,
      ...Object.fromEntries(FIELDS.map((f) => [f, v])),
      cone: listOf(v),
      down: listOf(v),
      side: listOf(v),
    });
    // Every field of Settings alone at the number, all of them at it, and each unit of the speed.
    const SETTINGS = [
      ...NUMBERS.flatMap((v) => [
        ...FIELDS.map((f) => ({ ...base.settings, [f]: v })),
        everything(v),
        { ...base.settings, cone: listOf(v), down: listOf(v), side: listOf(v) },
      ]),
      ...["kn", "mph", "km/h", "", "nope"].map((sogu) => ({ ...base.settings, sogu })),
    ];
    const FORMATTERS = [
      createFormatter("en-US"),
      createFormatter("sv-SE"),
      createFormatter("en-US", "imperial"),
    ];
    const IDS_OF_TOPICS = [
      ...TOPICS.map(fieldOf),
      "cone7",
      "down7",
      "side7",
      "cone99999999999999999999",
    ];

    it("draws the fields of Settings whole, with every number in every field", () => {
      const bad: string[] = [];
      let drawn = 0;
      for (const settings of SETTINGS) {
        for (const fmt of FORMATTERS) {
          const input = { ...base, settings, fmt };
          for (const id of IDS_OF_TOPICS) {
            const key = helpKey(id);
            try {
              if (!isPicture(helpPicture(key, id, input))) bad.push(`${id}: not a picture`);
              const view = settingHelpView(input, id, "Label");
              if (!isPicture(view?.["help-fig"]?.html)) bad.push(`${id}: no picture in the dialog`);
              if (!view?.["help-h"]?.text) bad.push(`${id}: no title in the dialog`);
            } catch (error) {
              bad.push(`${id}: ${String(error)}`);
            }
            drawn += 1;
          }
        }
      }
      expect(bad.slice(0, 5)).toEqual([]);
      expect(drawn).toBe(SETTINGS.length * FORMATTERS.length * IDS_OF_TOPICS.length);
    });

    it("draws the figures of the cards whole, with every number as the figure", () => {
      if (first === undefined) throw new Error("no row");
      const bad: string[] = [];
      let drawn = 0;
      for (const value of [...NUMBERS, undefined]) {
        for (const fmt of FORMATTERS) {
          const input = { ...base, fmt };
          for (const key of TOPICS) {
            try {
              const over = { key, value };
              if (!isPicture(helpPicture(key, fieldOf(key), input, over))) {
                bad.push(`${key}: not a picture`);
              }
              const row = { ...first, helpKey: key, helpValue: value };
              const view = figureHelpView(input, row);
              if (!isPicture(view?.["help-fig"]?.html))
                bad.push(`${key}: no picture in the dialog`);
              if (!view?.["help-h"]?.text) bad.push(`${key}: no title in the dialog`);
            } catch (error) {
              bad.push(`${key}: ${String(error)}`);
            }
            drawn += 1;
          }
        }
      }
      expect(bad.slice(0, 5)).toEqual([]);
      expect(drawn).toBe((NUMBERS.length + 1) * FORMATTERS.length * TOPICS.length);
    });

    it("draws whole with any names, any choice of the aim and any state of the speed", () => {
      const NAMES = [
        { side: "", down: "", flat: "" },
        { side: 'S<&"', down: "D d", flat: "F>&amp;" },
        { side: "x".repeat(10000), down: "y", flat: "z" },
      ];
      const bad: string[] = [];
      for (const names of NAMES) {
        for (const ssalign of [undefined, "inner", "center", "other"]) {
          for (const sog of ["settings", "live", "nodata"] as const) {
            for (const id of IDS_OF_TOPICS) {
              const input = { ...base, names, local: { ssalign }, sources: { sog } };
              try {
                const view = settingHelpView(input, id, "Label");
                if (!isPicture(view?.["help-fig"]?.html)) bad.push(`${id}: no picture`);
                if (typeof view?.["help-x"]?.html !== "string") bad.push(`${id}: no explanation`);
              } catch (error) {
                bad.push(`${id}: ${String(error)}`);
              }
            }
          }
        }
      }
      expect(bad.slice(0, 5)).toEqual([]);
    });
  });
});
