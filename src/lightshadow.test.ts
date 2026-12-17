/**
 * Light and shadow against the earlier page (legacy/src/p2.js, lines 1357 to
 * 1492), in two ways. The expected values of the first part were printed by
 * those lines themselves, run unchanged in Node against a stand-in for the
 * page's elements, once in en-US and once in sv-SE. The second part compares
 * what the view writes with what the earlier page wrote when it was recorded
 * in a browser (`fixtures/legacy/`), in every scenario of the set.
 */
import { createFormatter, rad, textWidth } from "./format";
import {
  type Fish,
  KEYS,
  lightShadowView,
  lsBottom,
  lsCast,
  lsClasses,
  lsRays,
  SCR_BOX,
} from "./lightshadow";
import { ownEntry } from "./own";
import { equipment, num, parseSettings } from "./settings";
import { combined, livePreset, namesOf, THICKNESS } from "./transducers";
import type { ElementPatch, Point, RawFields, SavedValue, SectionView, UiState } from "./types";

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

// ---------------------------------------------------------------------------
// What a test gives the module and how it reads what comes back
// ---------------------------------------------------------------------------

/** FNV-1a, 32 bit, over bytes, as eight hex digits (the digest of fixtures/README.md). */
function fnv1aOf(bytes: Iterable<number>): string {
  let h = 0x811c9dc5;
  for (const byte of bytes) h = Math.imul(h ^ byte, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
}

/** The digest of a text: of its UTF-8 bytes. */
const fnv1a = (text: string): string => fnv1aOf(new TextEncoder().encode(text));

/** The colour of the lit beam in the light theme of the page (`--s4`). */
const LIGHT_S4 = "#c98500";

/**
 * The fields of the page as it starts, for the given transducers, with some
 * changed: each angle field holds its preset's angle (legacy lines 209 to 220).
 */
function fieldsOf(over: RawFields = {}, first = "lowrance"): RawFields {
  const p = combined(first, "");
  const l = livePreset("at2");
  const fields: Record<string, SavedValue> = {
    "img-p": first,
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
    lsfx: "12",
    lsfh: "3",
  };
  for (const [i, c] of p.cone.entries()) fields[`cone${i}`] = String(c.a);
  for (const [i, c] of p.down.entries()) fields[`down${i}`] = String(c.a);
  for (const [i, c] of p.side.entries()) fields[`side${i}`] = String(c.a);
  return { ...fields, ...over };
}

/** The number fields of the section's own, which the shell reads as `num()` does. */
const LOCAL_NUMBERS = ["lsfx", "lsfh"] as const;

/** What the view gets for a page with the given fields and view state. */
function inputOf(
  fields: RawFields,
  ui: Pick<UiState, "lsB" | "lsA">,
  locale: string,
  s4: string | undefined,
) {
  const first = String(fields["img-p"]);
  const live = String(fields["live-p"]);
  const local: Record<string, number> = {};
  for (const id of LOCAL_NUMBERS) {
    const text = fields[id];
    local[id] = num(typeof text === "string" ? text : undefined);
  }
  return {
    settings: parseSettings(fields, combined(first, String(fields["img-s"]))),
    eq: equipment(fields, livePreset(live)),
    ui,
    names: namesOf(first, live),
    local,
    theme: { colours: (s4 === undefined ? {} : { "--s4": s4 }) as Record<string, string> },
    fmt: createFormatter(locale),
  };
}

/**
 * The views computed so far, by everything the view is given. A view costs about half a second under Jest
 * (the rays and the classes, run in a context where `Math` is a slow global), and the 226 recordings of the
 * section hold 54 different inputs (light and dark are two), so each is computed once and compared with every
 * recording it stands for. A key tells -0, NaN and the infinities apart, as the digits of JSON would not.
 */
const computed = new Map<string, SectionView>();
function viewOfInput(input: ReturnType<typeof inputOf>, locale: string): SectionView {
  const key = `${locale}|${JSON.stringify(input, (_name, value: unknown) =>
    typeof value === "number" && (!Number.isFinite(value) || Object.is(value, -0))
      ? `number ${Object.is(value, -0) ? "-0" : String(value)}`
      : value,
  )}`;
  let view = computed.get(key);
  if (view === undefined) {
    view = lightShadowView(input);
    computed.set(key, view);
  }
  return view;
}

/** What a row changes of the page as it starts. */
interface Over {
  locale?: string;
  /** The depth, as the field holds it. */
  dep?: string;
  /** The bottom and the beam angle the visitor chose: `ui.lsB` and `ui.lsA`. */
  lsB?: string;
  lsA?: string;
  /** The fish distance and height, as their fields hold them. */
  lsfx?: string;
  lsfh?: string;
  /** The colour of the lit beam. */
  s4?: string;
}

/** The view of the page as it starts, with the changes of a row. */
function viewOf(o: Over = {}): SectionView {
  const fields = fieldsOf({
    dep: o.dep ?? "10",
    lsfx: o.lsfx ?? "12",
    lsfh: o.lsfh ?? "3",
  });
  const ui = { lsB: o.lsB ?? "rock", lsA: o.lsA ?? "low" };
  const locale = o.locale ?? "en-US";
  return viewOfInput(inputOf(fields, ui, locale, o.s4 ?? LIGHT_S4), locale);
}

/** A result list as "term=value" for each row, when the html is nothing else. */
function rows(html: string): string[] | undefined {
  const found = [...html.matchAll(/<div><dt>([^<]*)<\/dt><dd>([^<]*)<\/dd><\/div>/g)];
  if (found.length === 0 || found.map(([row]) => row).join("") !== html) return undefined;
  return found.map(([, term, value]) => `${term}=${value}`);
}

/** The texts a picture shows, in the order they stand in its html. */
const textsOf = (html: string): string[] =>
  [...html.matchAll(/>([^<]*)<\/text>/g)].map(([, text]) => String(text));

/** From this length an html is told as its digest and length, with the texts it shows. */
const LONG = 160;

/** What stands for an element the view does not write. */
const NOT = "(not written)";

/**
 * What was written to one element, as one line: `t:` its text, `r:` the rows
 * of a result list, `h:` any other html (a long one as its digest and length,
 * and after `x:` the texts it shows), whether it is hidden, and its attributes.
 */
function told(p: ElementPatch | undefined): string {
  if (p === undefined) return NOT;
  const parts: string[] = [];
  if (p.text !== undefined) parts.push(`t:${p.text}`);
  if (p.html !== undefined) {
    const list = rows(p.html);
    if (list) parts.push(`r:${list.join("|")}`);
    else if (p.html.length > LONG) {
      parts.push(`h:${fnv1a(p.html)}:${p.html.length} x:${textsOf(p.html).join("|")}`);
    } else parts.push(`h:${p.html}`);
  }
  if (p.hidden !== undefined) parts.push(p.hidden ? "[hidden]" : "[shown]");
  if (p.attrs !== undefined) {
    const attrs = Object.entries(p.attrs).sort(([a], [b]) => (a < b ? -1 : 1));
    parts.push(`{${attrs.map(([name, value]) => `${name}=${value}`).join(",")}}`);
  }
  return parts.join(" ");
}

/**
 * The picture of the beam without what ties it to the pings (docs/SPEC.md 2.4, decision of 2026-12-07): the
 * outline of the beam, the arcs with their distances and the pill are each written in a group `<g class="tie">`,
 * which holds no other group, and nothing else of the picture changed. Without them the picture is the one the
 * digests below pin, as the page drew it before the tie.
 */
const withoutTie = (html: string): string => html.replace(/<g class="tie">.*?<\/g>/g, "");

/** An element's patch with the tie of the beam picture taken out of its html. */
const noTie = (p: ElementPatch | undefined): ElementPatch | undefined =>
  p?.html === undefined ? p : { ...p, html: withoutTie(p.html) };

/** The elements a readable row tells, in the order of its expected values. */
const TOLD = ["ls-err", "ls-svg", "ls-scr", "ls-res"] as const;

/** What the view writes to each of the elements of `TOLD`, as `told` tells it (the beam picture without its tie). */
const toldOf = (view: SectionView): string[] =>
  TOLD.map((key) => told(key === "ls-svg" ? noTie(view[key]) : view[key]));

/** The length and digest of the html a view wrote to an element. */
const sumOf = (p: ElementPatch | undefined): string =>
  p?.html === undefined ? NOT : `${fnv1a(p.html)}:${p.html.length}`;

/**
 * What the view writes as one line: the message and whether it is shown, the
 * `viewBox` of the picture, and the digest and length of the picture, of the
 * strip and of the results.
 */
function gist(view: SectionView): string {
  const err = view["ls-err"];
  return [
    err ? `${err.text}${err.hidden ? " [hidden]" : " [shown]"}` : NOT,
    view["ls-svg"]?.attrs?.viewBox ?? NOT,
    sumOf(noTie(view["ls-svg"])),
    sumOf(view["ls-scr"]),
    sumOf(view["ls-res"]),
  ].join(" | ");
}

/** A number as the expected values write it: every digit, and the sign of a negative zero. */
const show = (v: number | undefined): string => (Object.is(v, -0) ? "-0" : String(v ?? Number.NaN));

/** The digest of a bottom: every point with every digit. */
const bottomDigest = (pts: readonly Point[]): string =>
  fnv1a(pts.map(([x, z]) => `${show(x)},${show(z)}`).join(";"));

/**
 * The strip of the rows below was pinned as the earlier page wrote it: one strip, told by its digest and
 * length. The picture now writes five (decision of 2026-12-05, 00:15), so each row keeps the digest and length
 * of the earlier strip, as printed by the earlier lines, and this table gives the digest and length of the
 * picture written now for the same input (as one continuous view with the key, decision of 2026-12-06); a row
 * that is not in the table (an emptied strip) is as it was.
 * What the five strips hold is pinned apart: the middle one against the earlier strip, cell for cell, in
 * the rows of "what one ping draws on the screen" and against every recording.
 */
const STRIP_NOW: Readonly<Record<string, string>> = {
  "06852fd7:17943": "11f75f0a:91069",
  "09809f03:1462": "5d8a97c8:7253",
  "09fbd7e7:10812": "7a3a970f:54795",
  "0a439b4c:18363": "0b7f88f2:91655",
  "0bd5a780:10995": "c5d418e5:55103",
  "0fa754a3:15390": "b9e3d597:79703",
  "0fe19d4d:14818": "066fef09:79127",
  "127f068f:1394": "0f74c98d:6902",
  "16f908cb:4486": "3d824168:77585",
  "1b4cc30e:18219": "3b237c80:91214",
  "1cb4eee9:17944": "7963629a:91070",
  "1d027de2:10531": "290df1c7:52752",
  "1d84c1b6:16238": "021382fc:80563",
  "1e0c6bd6:17944": "ed15ebe3:91070",
  "1e7eca42:17945": "0c37ecc5:91071",
  "204a7c60:18417": "1507e604:91695",
  "234d9b31:17778": "ff0ca501:90770",
  "2c1c04a6:1463": "25be8e01:7254",
  "2dc9a630:1462": "e99c49d9:7253",
  "2df53b2f:9978": "0687a7d8:52230",
  "2ecb7ea8:11071": "cc4b0720:55219",
  "2ed45958:10347": "c75b94e3:52443",
  "30fadaf1:10584": "e82a743a:52806",
  "31c568e2:17943": "beed08f5:91069",
  "360442ff:15890": "730ab828:88852",
  "36aef151:9953": "7435f8a7:83111",
  "3c9ae11f:1461": "22b4870e:7252",
  "3f52716a:1462": "02dbca8f:7253",
  "3f54a6b6:1534": "dbe8c136:7624",
  "42868ccf:18125": "86b47037:91356",
  "429ea0ea:1534": "ee958eca:7624",
  "42de7f27:17779": "e968a1b1:90771",
  "4a95d54c:17575": "db8d8a6b:90857",
  "4ba94791:1938": "0663beba:7620",
  "4c9bf56b:16576": "53b890f1:89824",
  "4dc37118:15381": "655e6268:79697",
  "513adf02:1461": "497891f9:7252",
  "5310dc4e:18788": "80ea3bb3:92079",
  "5644a56b:16575": "95d94e50:89551",
  "57910541:1394": "974fd3af:6902",
  "5df6e6a0:16238": "3c5a2b9f:80563",
  "604b0442:1464": "71d7c567:7255",
  "6446e43a:15749": "2aaee34e:79909",
  "65afc71f:17864": "7834f32e:90854",
  "6790c14b:15246": "89b3d1f0:79557",
  "67d54557:17944": "a113c670:91070",
  "69cf5dd0:14337": "1ba1b524:87277",
  "6ae504c6:14749": "f0c5ec0a:79057",
  "6b5b857f:1463": "3752ffb6:7254",
  "6b68a597:962": "6aafd053:73903",
  "6ed0a6fb:15723": "203ada53:80041",
  "6f12bfcf:18350": "06c26e4b:91354",
  "6f568685:17724": "6650bfe3:91005",
  "70fd64ea:15802": "2b8b39ec:80121",
  "729a6a93:10811": "899e5077:54794",
  "73add612:15749": "519bf106:79909",
  "745155dc:15382": "c0a5f49e:79698",
  "7576e245:1650": "4ca237c9:7605",
  "7621b232:15529": "f5182dc3:79844",
  "7967d49a:9505": "09766773:73752",
  "79776e3a:1462": "729896bb:7253",
  "7a6acd0e:15380": "2b49ea35:79696",
  "7ab28954:16165": "ecca8f0f:80489",
  "7c85ac8c:9489": "928454e2:51731",
  "84513b7f:17872": "cac59c88:90704",
  "867d7e4e:11571": "190bef37:55734",
  "88476ac2:15946": "20411646:80267",
  "8a1c7dff:17724": "70bacd20:91005",
  "918004fc:10825": "e0c76380:53093",
  "92b55dc0:16017": "fb286463:89254",
  "94097c78:17945": "e7bf6937:91071",
  "9459a851:13883": "6296f182:86834",
  "957aab68:17778": "c2025958:90770",
  "9661da4d:15749": "6c35ce77:79909",
  "985a663e:15933": "6d3c3785:80218",
  "99202f1c:13891": "aecce610:78183",
  "9a3261f2:15811": "00217b07:89064",
  "9a970061:15748": "22e1b053:79908",
  "9d3db9ef:17944": "e9ed7be4:91070",
  "9f1ee6e6:18489": "91beb21d:91789",
  "a0fb0f8d:18422": "c0776bb1:91720",
  "a0fb459d:15750": "9b815e67:79910",
  "a56b224a:11073": "3a42ce3a:55221",
  "aac41878:17871": "543df50b:90703",
  "b4840700:11002": "815cd316:55146",
  "b82b2393:15877": "bd52c553:80200",
  "ba0a10df:15927": "3ac6708b:80212",
  "bc6aafe6:10811": "7d9de4d4:54794",
  "be89ce68:15380": "abf5771e:79696",
  "c00b21f2:10347": "041ca831:52443",
  "c61bac78:1461": "e9ae2fe7:7252",
  "c7d2af70:16155": "13ef4ec8:80483",
  "c8c119f1:15381": "82abcd51:79697",
  "c9e41d5a:17779": "77b037dc:90771",
  "cad687bc:14878": "05137d80:88103",
  "ce3ee890:18218": "650a336c:91450",
  "d12bcf2f:15748": "dd4faaa1:79908",
  "d24e233c:16929": "fcfd2a5a:89910",
  "d3068a95:13152": "66b2bb1a:55410",
  "d5cf39d5:1935": "1353b4af:7898",
  "d9d33a45:10811": "c91d9d41:54794",
  "da486e4a:17866": "469e92d5:90856",
  "e1cd5c6f:17872": "9523a9a8:90704",
  "ea295641:16796": "2850600c:90044",
  "ec9c2743:15521": "66801812:79839",
  "ecab586f:1462": "b1b47c14:7253",
  "ecacfb06:15512": "78a81bcd:88742",
  "f0958065:17780": "61cdf785:90772",
  "f54765e2:16227": "84b683a5:80559",
  "f9501c43:18348": "53d9ad7d:91644",
  "fb6193cc:17944": "38512285:91070",
  "fc160e3d:15380": "6d02a35b:79696",
  "fd1a80a4:11511": "d6321b9c:55662",
  "fea2a303:17872": "2ba9e10c:90704",
};

/**
 * The same strips as the picture of 2026-12-06 wrote them (the values of `STRIP_NOW`), as the picture writes them
 * now that it carries the pill that names the beam in its head line and the distances under the strips in place of
 * the line "0 → N m from the transducer" (decision of 2026-12-07, 00:08): the digest and length of each. Keys are
 * the values of `STRIP_NOW`.
 */
const TIE_NOW: Readonly<Record<string, string>> = {
  "00217b07:89064": "59572e9f:90370",
  "021382fc:80563": "c1e94469:81872",
  "02dbca8f:7253": "b4e11a04:8562",
  "041ca831:52443": "57d4ffcc:53752",
  "05137d80:88103": "64989261:89408",
  "0663beba:7620": "2bd962d5:8929",
  "066fef09:79127": "96933455:80433",
  "0687a7d8:52230": "49fed9eb:53539",
  "06c26e4b:91354": "8d6afe5e:92663",
  "09766773:73752": "0cd674ba:75057",
  "0b7f88f2:91655": "84f388ed:92960",
  "0c37ecc5:91071": "0092d031:92384",
  "0f74c98d:6902": "2d9f2d92:8211",
  "11f75f0a:91069": "e5778579:92374",
  "1353b4af:7898": "afd385f2:9207",
  "13ef4ec8:80483": "60edfc85:81792",
  "1507e604:91695": "df5b07c9:93004",
  "190bef37:55734": "479c6cd6:57043",
  "1ba1b524:87277": "50ab5d51:88586",
  "203ada53:80041": "92aad35c:81348",
  "20411646:80267": "5957ca93:81576",
  "22b4870e:7252": "cc1614ab:8557",
  "22e1b053:79908": "68ebceac:81215",
  "25be8e01:7254": "e559f3a3:8564",
  "2850600c:90044": "74d22e83:91353",
  "290df1c7:52752": "98b59746:54061",
  "2aaee34e:79909": "6f1df0e5:81218",
  "2b49ea35:79696": "60a44ff8:81005",
  "2b8b39ec:80121": "3306f8f1:81430",
  "2ba9e10c:90704": "74187a1f:92013",
  "3752ffb6:7254": "898783bb:8567",
  "38512285:91070": "a82b6664:92379",
  "3a42ce3a:55221": "c4e61865:56529",
  "3ac6708b:80212": "6373c742:81521",
  "3b237c80:91214": "660eb0b3:92523",
  "3c5a2b9f:80563": "132779dc:81872",
  "3d824168:77585": "10a712cd:78891",
  "469e92d5:90856": "41fc3640:92165",
  "497891f9:7252": "31ff95ba:8557",
  "4ca237c9:7605": "213b2e46:8914",
  "519bf106:79909": "e552ebf7:81218",
  "53b890f1:89824": "3a614628:91133",
  "53d9ad7d:91644": "520fb030:92953",
  "543df50b:90703": "cc9acf82:92010",
  "5d8a97c8:7253": "1112886d:8562",
  "61cdf785:90772": "44502037:92086",
  "6296f182:86834": "9b7c8ce5:88139",
  "650a336c:91450": "487cc6eb:92757",
  "655e6268:79697": "44e2544a:81007",
  "6650bfe3:91005": "52a1b9d0:92314",
  "66801812:79839": "df479d8b:81148",
  "66b2bb1a:55410": "9cb5442d:56718",
  "6aafd053:73903": "92e01cec:75212",
  "6c35ce77:79909": "84fbd8b2:81217",
  "6d02a35b:79696": "5bc6e33e:81005",
  "6d3c3785:80218": "d7ce7b78:81527",
  "70bacd20:91005": "516cdbc1:92314",
  "71d7c567:7255": "75371765:8569",
  "729896bb:7253": "213d4e30:8561",
  "730ab828:88852": "7b665caf:90160",
  "7435f8a7:83111": "517684bc:84420",
  "77b037dc:90771": "a6d618b1:92084",
  "7834f32e:90854": "0ae9b621:92163",
  "78a81bcd:88742": "ec6d5ade:90051",
  "7963629a:91070": "c6ca30bb:92379",
  "7a3a970f:54795": "e407c77d:56106",
  "7d9de4d4:54794": "151e2d77:56103",
  "80ea3bb3:92079": "4725078e:93385",
  "815cd316:55146": "3dcb7919:56455",
  "82abcd51:79697": "6ccac212:81010",
  "84b683a5:80559": "575f844a:81868",
  "86b47037:91356": "f8033c0a:92665",
  "899e5077:54794": "53c547a4:56103",
  "89b3d1f0:79557": "b75ecc49:80866",
  "91beb21d:91789": "021d3f60:93097",
  "928454e2:51731": "4baa1427:53040",
  "9523a9a8:90704": "e0ddeb8d:92013",
  "95d94e50:89551": "98a050bc:90857",
  "974fd3af:6902": "e538aeb4:8211",
  "9b815e67:79910": "2d2ebc81:81220",
  "a113c670:91070": "9bea31fd:92379",
  "abf5771e:79696": "792d181b:81004",
  "aecce610:78183": "716fd9b9:79492",
  "b1b47c14:7253": "1284275b:8562",
  "b9e3d597:79703": "61b05e88:81012",
  "bd52c553:80200": "4b7ea6ae:81509",
  "beed08f5:91069": "c1561f3b:92374",
  "c0776bb1:91720": "c32ea6e0:93029",
  "c0a5f49e:79698": "478388d0:81012",
  "c2025958:90770": "8032eaf3:92079",
  "c5d418e5:55103": "b072d2a2:56412",
  "c75b94e3:52443": "42dbbeea:53752",
  "c91d9d41:54794": "cd472592:56103",
  "cac59c88:90704": "98f24f3c:92013",
  "cc4b0720:55219": "31b74b45:56528",
  "d6321b9c:55662": "2180529b:56971",
  "db8d8a6b:90857": "22891ecc:92166",
  "dbe8c136:7624": "4f45cc3e:8930",
  "dd4faaa1:79908": "9627d31a:81215",
  "e0c76380:53093": "9ef66d69:54402",
  "e7bf6937:91071": "8541d618:92384",
  "e82a743a:52806": "fe8a83c2:54112",
  "e968a1b1:90771": "703e7af3:92081",
  "e99c49d9:7253": "272fe5af:8559",
  "e9ae2fe7:7252": "65426ea0:8559",
  "e9ed7be4:91070": "57cd34cc:92378",
  "ecca8f0f:80489": "91d2647c:81798",
  "ed15ebe3:91070": "e7754f64:92378",
  "ee958eca:7624": "123d84af:8931",
  "f0c5ec0a:79057": "15a9dd1e:80363",
  "f5182dc3:79844": "c685e8be:81153",
  "fb286463:89254": "e2d2675a:90563",
  "fcfd2a5a:89910": "4e3272c4:91216",
  "ff0ca501:90770": "62299648:92078",
};

/** The distances under the strips (the texts after the names of the pings) of the rows that `told` tells with their texts, by the same keys. */
const TIE_TICKS: Readonly<Record<string, string>> = {
  "0687a7d8:52230": "0 m|10.0|20.0|30.0|40.0|50.0",
  "0f74c98d:6902": "0 m|10.0|20.0|30.0|40.0|50.0",
  "20411646:80267": "0 m|10.0|20.0|30.0|40.0|50.0",
  "22e1b053:79908": "0 m|0,40|0,80|1,2|1,6|2,0",
  "2aaee34e:79909": "0 m|10.0|20.0|30.0|40.0|50.0",
  "38512285:91070": "0 m|11.0|22.0|33.0|44.0|55.0",
  "3ac6708b:80212": "0 m|10.0|20.0|30.0|40.0|50.0",
  "53b890f1:89824": "0 m|10.0|20.0|30.0|40.0|50.0",
  "543df50b:90703": "0 m|0.40|0.80|1.2|1.6|2.0",
  "6d02a35b:79696": "0 m|10.0|20.0|30.0|40.0|50.0",
  "7435f8a7:83111": "0 m|10.0|20.0|30.0|40.0|50.0",
  "82abcd51:79697": "0 m|100.0|200.0|300.0|400.0|500.0",
  "a113c670:91070": "0 m|10,0|20,0|30,0|40,0|50,0",
  "b1b47c14:7253": "0 m|10.0|20.0|30.0|40.0|50.0",
  "bd52c553:80200": "0 m|10,0|20,0|30,0|40,0|50,0",
  "c2025958:90770": "0 m|10.0|20.0|30.0|40.0|50.0",
  "cc4b0720:55219": "0 m|10.0|20.0|30.0|40.0|50.0",
  "db8d8a6b:90857": "0 m|10.0|20.0|30.0|40.0|50.0",
  "dd4faaa1:79908": "0 m|0.40|0.80|1.2|1.6|2.0",
  "e9ae2fe7:7252": "0 m|0.40|0.80|1.2|1.6|2.0",
  "e9ed7be4:91070": "0 m|9.7|19.4|29.1|38.8|48.5",
  "ed15ebe3:91070": "0 m|8.0|16.0|24.0|32.0|40.0",
};

/**
 * The pill's name, the line above the strips, and the five names of the pings, as the strip's texts list them: the
 * name in the pill, the line, the names, then the distances under the strips and the key.
 */
const BEAM_NAME = "right-side beam";
const HEAD_TEXT = "distance from the boat →";
const PING_NAMES = "ping 1|ping 2|ping 3|ping 4|ping 5";

/** The digest and length of the strip of a row as the picture now writes it, from the earlier strip's: through `STRIP_NOW`, then `TIE_NOW`. */
function stripNow(was: string): string | undefined {
  const before = ownEntry(STRIP_NOW, was);
  return before === undefined ? undefined : ownEntry(TIE_NOW, before);
}

/** A row of `gist` as the picture now writes it: the digest and length of its strip are those of the picture of five pings with its tie. */
function gistNow(row: string): string {
  const parts = row.split(" | ");
  const was = parts[3] ?? "";
  parts[3] = stripNow(was) ?? was;
  return parts.join(" | ");
}

/**
 * An element as `told` tells it, with the strip as the picture now writes it: the digest and length, and its
 * texts. The earlier texts are the names of the annotations and the range line last; now the name in the pill
 * and the line above the strips come first, then the names of the pings, then the distances under the strips (by
 * `TIE_TICKS`), then the names of what the key lists (the same names, so the earlier ones say which are drawn).
 */
function toldNow(item: string): string {
  return item.replace(/^h:([0-9a-f]{8}:\d+) x:(.*)$/, (all, was: string, texts: string) => {
    const now = stripNow(was);
    if (now === undefined) return all;
    const ticks = ownEntry(TIE_TICKS, ownEntry(STRIP_NOW, was) ?? "") ?? "(no distances listed)";
    const list = texts.split("|");
    return `h:${now} x:${[BEAM_NAME, HEAD_TEXT, PING_NAMES, ticks, ...list.slice(0, -1)].join("|")}`;
  });
}

// ---------------------------------------------------------------------------
// The first part: against the earlier lines run in Node
// ---------------------------------------------------------------------------

describe("what the module names", () => {
  it("lists the elements the view writes", () => {
    expect(KEYS).toEqual(["ls-err", "ls-svg", "ls-leg", "ls-scr", "ls-res"]);
  });
});

describe("lsBottom", () => {
  /** The points of the bottom the table reads: the first, one in the flat part, one in the step, one beyond, the last. */
  const PICK = [0, 100, 308, 400, 700];

  const cases: readonly (readonly [
    string,
    number,
    number,
    number,
    string,
    readonly (readonly [number, number, number])[],
  ])[] = [
    [
      "flat",
      10,
      50,
      701,
      "31ee568c",
      [
        [0, 0, 10],
        [100, 7.142857142857143, 10],
        [308, 22, 10],
        [400, 28.571428571428573, 10],
        [700, 50, 10],
      ],
    ],
    [
      "up",
      10,
      50,
      701,
      "3b96f282",
      [
        [0, 0, 10],
        [100, 7.142857142857143, 10],
        [308, 22, 8.833333333333334],
        [400, 28.571428571428573, 7.397722060252672],
        [700, 50, 5.5],
      ],
    ],
    [
      "down",
      10,
      50,
      701,
      "c4cd8340",
      [
        [0, 0, 10],
        [100, 7.142857142857143, 10],
        [308, 22, 11.555555555555555],
        [400, 28.571428571428573, 13.469703919663104],
        [700, 50, 16],
      ],
    ],
    [
      "drop",
      10,
      50,
      701,
      "6b4150c8",
      [
        [0, 0, 10],
        [100, 7.142857142857143, 10],
        [308, 22, 10],
        [400, 28.571428571428573, 17],
        [700, 50, 17],
      ],
    ],
    [
      "wave",
      10,
      50,
      701,
      "f3551ca1",
      [
        [0, 0, 10],
        [100, 7.142857142857143, 9.85372447902724],
        [308, 22, 8.69097726024042],
        [400, 28.571428571428573, 11.325378174375928],
        [700, 50, 8.847822587748881],
      ],
    ],
    [
      "rock",
      10,
      50,
      701,
      "f00586cb",
      [
        [0, 0, 10],
        [100, 7.142857142857143, 10],
        [308, 22, 8.2],
        [400, 28.571428571428573, 10],
        [700, 50, 10],
      ],
    ],
    [
      "foo",
      10,
      50,
      701,
      "31ee568c",
      [
        [0, 0, 10],
        [100, 7.142857142857143, 10],
        [308, 22, 10],
        [400, 28.571428571428573, 10],
        [700, 50, 10],
      ],
    ],
    [
      "flat",
      3.3,
      16.5,
      701,
      "1f9a128c",
      [
        [0, 0, 3.3],
        [100, 2.357142857142857, 3.3],
        [308, 7.26, 3.3],
        [400, 9.428571428571429, 3.3],
        [700, 16.5, 3.3],
      ],
    ],
    [
      "up",
      3.3,
      16.5,
      701,
      "6a482cdf",
      [
        [0, 0, 3.3],
        [100, 2.357142857142857, 3.3],
        [308, 7.26, 2.9149999999999996],
        [400, 9.428571428571429, 2.4412482798833812],
        [700, 16.5, 1.815],
      ],
    ],
    [
      "down",
      3.3,
      16.5,
      701,
      "96d27607",
      [
        [0, 0, 3.3],
        [100, 2.357142857142857, 3.3],
        [308, 7.26, 3.8133333333333335],
        [400, 9.428571428571429, 4.445002293488824],
        [700, 16.5, 5.279999999999999],
      ],
    ],
    [
      "drop",
      3.3,
      16.5,
      701,
      "56ef2ad5",
      [
        [0, 0, 3.3],
        [100, 2.357142857142857, 3.3],
        [308, 7.26, 3.3],
        [400, 9.428571428571429, 5.609999999999999],
        [700, 16.5, 5.609999999999999],
      ],
    ],
    [
      "wave",
      3.3,
      16.5,
      701,
      "0c524247",
      [
        [0, 0, 3.3],
        [100, 2.357142857142857, 3.251729078078989],
        [308, 7.26, 2.8680224958793383],
        [400, 9.428571428571429, 3.737374797544056],
        [700, 16.5, 2.9197814539571305],
      ],
    ],
    [
      "rock",
      3.3,
      16.5,
      701,
      "2f3b6981",
      [
        [0, 0, 3.3],
        [100, 2.357142857142857, 3.3],
        [308, 7.26, 2.7059999999999995],
        [400, 9.428571428571429, 3.3],
        [700, 16.5, 3.3],
      ],
    ],
    [
      "foo",
      3.3,
      16.5,
      701,
      "1f9a128c",
      [
        [0, 0, 3.3],
        [100, 2.357142857142857, 3.3],
        [308, 7.26, 3.3],
        [400, 9.428571428571429, 3.3],
        [700, 16.5, 3.3],
      ],
    ],
    [
      "flat",
      100,
      500,
      701,
      "32f7cb41",
      [
        [0, 0, 100],
        [100, 71.42857142857143, 100],
        [308, 220, 100],
        [400, 285.7142857142857, 100],
        [700, 500, 100],
      ],
    ],
    [
      "up",
      100,
      500,
      701,
      "b509f88f",
      [
        [0, 0, 100],
        [100, 71.42857142857143, 100],
        [308, 220, 88.33333333333333],
        [400, 285.7142857142857, 73.97722060252673],
        [700, 500, 55],
      ],
    ],
    [
      "down",
      100,
      500,
      701,
      "47513146",
      [
        [0, 0, 100],
        [100, 71.42857142857143, 100],
        [308, 220, 115.55555555555556],
        [400, 285.7142857142857, 134.69703919663104],
        [700, 500, 160],
      ],
    ],
    [
      "drop",
      100,
      500,
      701,
      "803be467",
      [
        [0, 0, 100],
        [100, 71.42857142857143, 100],
        [308, 220, 100],
        [400, 285.7142857142857, 170],
        [700, 500, 170],
      ],
    ],
    [
      "wave",
      100,
      500,
      701,
      "11a88c5d",
      [
        [0, 0, 100],
        [100, 71.42857142857143, 98.53724479027241],
        [308, 220, 86.90977260240419],
        [400, 285.7142857142857, 113.25378174375929],
        [700, 500, 88.47822587748878],
      ],
    ],
    [
      "rock",
      100,
      500,
      701,
      "96f4657b",
      [
        [0, 0, 100],
        [100, 71.42857142857143, 100],
        [308, 220, 82],
        [400, 285.7142857142857, 100],
        [700, 500, 100],
      ],
    ],
    [
      "foo",
      100,
      500,
      701,
      "32f7cb41",
      [
        [0, 0, 100],
        [100, 71.42857142857143, 100],
        [308, 220, 100],
        [400, 285.7142857142857, 100],
        [700, 500, 100],
      ],
    ],
    [
      "flat",
      0.05,
      0.25,
      701,
      "a704b567",
      [
        [0, 0, 0.05],
        [100, 0.03571428571428571, 0.05],
        [308, 0.11, 0.05],
        [400, 0.14285714285714285, 0.05],
        [700, 0.25, 0.05],
      ],
    ],
    [
      "up",
      0.05,
      0.25,
      701,
      "31933f77",
      [
        [0, 0, 0.05],
        [100, 0.03571428571428571, 0.05],
        [308, 0.11, 0.04416666666666667],
        [400, 0.14285714285714285, 0.03698861030126337],
        [700, 0.25, 0.0275],
      ],
    ],
    [
      "down",
      0.05,
      0.25,
      701,
      "8f6bd204",
      [
        [0, 0, 0.05],
        [100, 0.03571428571428571, 0.05],
        [308, 0.11, 0.05777777777777778],
        [400, 0.14285714285714285, 0.06734851959831552],
        [700, 0.25, 0.08],
      ],
    ],
    [
      "drop",
      0.05,
      0.25,
      701,
      "7c8c6585",
      [
        [0, 0, 0.05],
        [100, 0.03571428571428571, 0.05],
        [308, 0.11, 0.05],
        [400, 0.14285714285714285, 0.08499999999999999],
        [700, 0.25, 0.08499999999999999],
      ],
    ],
    [
      "wave",
      0.05,
      0.25,
      701,
      "1a7c7eb6",
      [
        [0, 0, 0.05],
        [100, 0.03571428571428571, 0.049268622395136207],
        [308, 0.11, 0.0434548863012021],
        [400, 0.14285714285714285, 0.056626890871879644],
        [700, 0.25, 0.044239112938744406],
      ],
    ],
    [
      "rock",
      0.05,
      0.25,
      701,
      "5e159514",
      [
        [0, 0, 0.05],
        [100, 0.03571428571428571, 0.05],
        [308, 0.11, 0.041],
        [400, 0.14285714285714285, 0.05],
        [700, 0.25, 0.05],
      ],
    ],
    [
      "foo",
      0.05,
      0.25,
      701,
      "a704b567",
      [
        [0, 0, 0.05],
        [100, 0.03571428571428571, 0.05],
        [308, 0.11, 0.05],
        [400, 0.14285714285714285, 0.05],
        [700, 0.25, 0.05],
      ],
    ],
    // Depths of the page's own fields at which the order of the arithmetic shows in the last digit: 0.12 * H
    // against 0.12 / (1 / H) in the drop (found by a round of arithmetic mutants), and 0.14 * H and 1.3 * H in the wave.
    [
      "drop",
      3.7,
      18.5,
      701,
      "97c2441e",
      [
        [0, 0, 3.7],
        [100, 2.642857142857143, 3.7],
        [308, 8.14, 3.7],
        [400, 10.571428571428571, 6.29],
        [700, 18.5, 6.29],
      ],
    ],
    [
      "wave",
      6.3,
      31.5,
      701,
      "5b22dfb8",
      [
        [0, 0, 6.3],
        [100, 4.5, 6.207846421787162],
        [308, 13.86, 5.475315673951464],
        [400, 18, 7.134988249856835],
        [700, 31.5, 5.574128230281796],
      ],
    ],
  ];

  it.each(cases)(
    "%s, depth %s, width %s: 701 points, with every digit",
    (kind, H, X, n, digest, picks) => {
      const pts = lsBottom(kind, H, X);
      expect(pts).toHaveLength(n);
      expect(bottomDigest(pts)).toBe(digest);
      expect(PICK.map((i) => [i, pts[i]?.[0], pts[i]?.[1]])).toEqual(picks);
    },
  );

  // The edge of the rock at a depth of 10 m: two points are exactly as far
  // from its centre as its radius, and `Math.abs(dx) < r` leaves them on the flat bottom.
  it("leaves the two points that are a radius from the rock's centre on the flat bottom", () => {
    const pts = lsBottom("rock", 10, 50);
    expect(pts[280]).toEqual([20, 10]);
    expect(pts[281]?.[1]).toBeLessThan(10);
    expect(pts[335]?.[1]).toBeLessThan(10);
    expect(pts[336]).toEqual([24, 10]);
  });

  const odd: readonly (readonly [
    string,
    number,
    number,
    number,
    string,
    readonly (readonly [number, string, string])[],
  ])[] = [
    [
      "rock",
      0,
      0,
      701,
      "c664176b",
      [
        [0, "0", "0"],
        [1, "0", "0"],
        [700, "0", "0"],
      ],
    ],
    [
      "wave",
      -1,
      -5,
      701,
      "3e7066bd",
      [
        [0, "-0", "-1"],
        [1, "-0.007142857142857143", "-1"],
        [700, "-5", "-0.8847822587748881"],
      ],
    ],
    [
      "up",
      10,
      0,
      701,
      "399c3a48",
      [
        [0, "0", "10"],
        [1, "0", "10"],
        [700, "0", "10"],
      ],
    ],
    [
      "flat",
      10,
      -50,
      701,
      "6350b2e3",
      [
        [0, "-0", "10"],
        [1, "-0.07142857142857142", "10"],
        [700, "-50", "10"],
      ],
    ],
    [
      "up",
      Number.NaN,
      Number.NaN,
      701,
      "1405c7a3",
      [
        [0, "NaN", "NaN"],
        [1, "NaN", "NaN"],
        [700, "NaN", "NaN"],
      ],
    ],
    [
      "drop",
      Number.POSITIVE_INFINITY,
      Number.POSITIVE_INFINITY,
      701,
      "369a6433",
      [
        [0, "NaN", "NaN"],
        [1, "Infinity", "NaN"],
        [700, "Infinity", "NaN"],
      ],
    ],
  ];

  it.each(odd)(
    "%s with a depth of %s and a width of %s (nothing is checked): the same 701 points",
    (kind, H, X, n, digest, picks) => {
      const pts = lsBottom(kind, H, X);
      expect(pts).toHaveLength(n);
      expect(bottomDigest(pts)).toBe(digest);
      expect([0, 1, 700].map((i) => [i, show(pts[i]?.[0]), show(pts[i]?.[1])] as const)).toEqual(
        picks,
      );
    },
  );
});

describe("lsCast", () => {
  const BOTTOMS: Readonly<Record<string, readonly Point[]>> = {
    flat4: [
      [0, 5],
      [4, 5],
      [8, 5],
      [12, 5],
    ],
    slope: [
      [0, 2],
      [10, 6],
    ],
    kink: [
      [0, 4],
      [3, 4],
      [6, 7],
    ],
    kink1: [
      [0, 1],
      [1, 1],
      [2, 3],
    ],
    back: [
      [10, 5],
      [0, 5],
    ],
    left: [
      [-10, 5],
      [0, 5],
    ],
    one: [[0, 5]],
    empty: [],
    rock10: lsBottom("rock", 10, 50),
    drop10: lsBottom("drop", 10, 50),
    wave10: lsBottom("wave", 10, 50),
    wide: [
      [-1, 5],
      [1, 5],
    ],
    "short 9e-13": [
      [0, 5],
      [9e-13, 5],
    ],
    "short 1e-12": [
      [0, 5],
      [1e-12, 5],
    ],
    "short 1.1e-12": [
      [0, 5],
      [1.1e-12, 5],
    ],
    "z 1e-6": [
      [-1, 1e-6],
      [1, 1e-6],
    ],
    "z 1.0000000000000002e-6": [
      [-1, 1.0000000000000002e-6],
      [1, 1.0000000000000002e-6],
    ],
  };

  const RAYS: Readonly<Record<string, readonly [number, number]>> = {
    down: [0, 1],
    "0.6/0.8": [0.6, 0.8],
    "45": [Math.cos(Math.PI / 4), Math.sin(Math.PI / 4)],
    horizontal: [1, 0],
    "1/1": [1 / Math.sqrt(2), 1 / Math.sqrt(2)],
    "1/3": [1 / Math.sqrt(10), 3 / Math.sqrt(10)],
    up: [0, -1],
    "6 degrees": [Math.cos(rad(6)), Math.sin(rad(6))],
    "55 degrees": [Math.cos(rad(55)), Math.sin(rad(55))],
    "60 degrees": [Math.cos(rad(60)), Math.sin(rad(60))],
    "90 degrees": [Math.cos(rad(90)), Math.sin(rad(90))],
  };

  const FISH: Readonly<Record<string, Fish | null>> = {
    none: null,
    ahead: { x: 12, z: 6.736, a: 0.6, b: 0.264 },
    tangent: { x: 3, z: 1, a: 1, b: 1 },
    around: { x: 0, z: 0, a: 1, b: 1 },
    behind: { x: -5, z: 0, a: 1, b: 1 },
    near: { x: 4, z: 3, a: 1, b: 1 },
    far: { x: 12, z: 8, a: 1, b: 1 },
    inFront: { x: 2.4, z: 3.2, a: 0.5, b: 0.5 },
    beyond: { x: 7.2, z: 9.6, a: 0.5, b: 0.5 },
    centre: { x: 5, z: 5, a: 1.5, b: 0.4 },
  };

  /** What a cast gives: the distance, what was met, which segment of the bottom, and how square-on. */
  type Expected = { t: number; k?: string; i?: number; c?: number };

  const cases: readonly (readonly [string, string, string, string, number, Expected])[] = [
    ["flat4, down, fish none, R 100", "flat4", "down", "none", 100, { t: 5, k: "bot", i: 0, c: 1 }],
    [
      "flat4, 0.6/0.8, fish none, R 100",
      "flat4",
      "0.6/0.8",
      "none",
      100,
      { t: 6.25, k: "bot", i: 0, c: 0.8 },
    ],
    [
      "flat4, 45, fish none, R 100",
      "flat4",
      "45",
      "none",
      100,
      { t: 7.0710678118654755, k: "bot", i: 1, c: 0.7071067811865475 },
    ],
    [
      "flat4, horizontal, fish none, R 100",
      "flat4",
      "horizontal",
      "none",
      100,
      { t: 100, k: "none", c: 0 },
    ],
    [
      "short 9e-13, down, fish none, R 100",
      "short 9e-13",
      "down",
      "none",
      100,
      { t: 100, k: "none", c: 0 },
    ],
    [
      "short 1e-12, down, fish none, R 100",
      "short 1e-12",
      "down",
      "none",
      100,
      { t: 5, k: "bot", i: 0, c: 1 },
    ],
    [
      "short 1.1e-12, down, fish none, R 100",
      "short 1.1e-12",
      "down",
      "none",
      100,
      { t: 5, k: "bot", i: 0, c: 1 },
    ],
    ["z 1e-6, down, fish none, R 100", "z 1e-6", "down", "none", 100, { t: 100, k: "none", c: 0 }],
    [
      "z 1.0000000000000002e-6, down, fish none, R 100",
      "z 1.0000000000000002e-6",
      "down",
      "none",
      100,
      { t: 1.0000000000000002e-6, k: "bot", i: 0, c: 1 },
    ],
    ["flat4, up, fish none, R 100", "flat4", "up", "none", 100, { t: 100, k: "none", c: 0 }],
    [
      "slope, down, fish none, R 100",
      "slope",
      "down",
      "none",
      100,
      { t: 2, k: "bot", i: 0, c: 0.9284766908852592 },
    ],
    [
      "slope, 1/1, fish none, R 100",
      "slope",
      "1/1",
      "none",
      100,
      { t: 4.714045207910317, k: "bot", i: 0, c: 0.3939192985791676 },
    ],
    [
      "slope, 1/3, fish none, R 100",
      "slope",
      "1/3",
      "none",
      100,
      { t: 2.4325212770525995, k: "bot", i: 0, c: 0.7633862853691143 },
    ],
    [
      "kink, 0.6/0.8, fish none, R 100",
      "kink",
      "0.6/0.8",
      "none",
      100,
      { t: 4.999999999999999, k: "bot", i: 0, c: 0.8 },
    ],
    ["kink, down, fish none, R 100", "kink", "down", "none", 100, { t: 4, k: "bot", i: 0, c: 1 }],
    [
      "kink1, 1/1, fish none, R 100",
      "kink1",
      "1/1",
      "none",
      100,
      { t: Math.SQRT2, k: "bot", i: 0, c: 0.7071067811865475 },
    ],
    ["back, down, fish none, R 100", "back", "down", "none", 100, { t: 5, k: "bot", i: 0, c: 0 }],
    [
      "back, 0.6/0.8, fish none, R 100",
      "back",
      "0.6/0.8",
      "none",
      100,
      { t: 6.25, k: "bot", i: 0, c: 0 },
    ],
    ["left, down, fish none, R 100", "left", "down", "none", 100, { t: 5, k: "bot", i: 0, c: 1 }],
    ["wide, down, fish none, R 5", "wide", "down", "none", 5, { t: 5, k: "bot", i: 0, c: 1 }],
    [
      "wide, down, fish none, R 4.999999999999999",
      "wide",
      "down",
      "none",
      4.999999999999999,
      { t: 4.999999999999999, k: "none", c: 0 },
    ],
    ["one, down, fish none, R 100", "one", "down", "none", 100, { t: 100, k: "none", c: 0 }],
    ["empty, down, fish none, R 100", "empty", "down", "none", 100, { t: 100, k: "none", c: 0 }],
    ["flat4, down, fish none, R 5", "flat4", "down", "none", 5, { t: 5, k: "bot", i: 0, c: 1 }],
    [
      "flat4, down, fish none, R 4.999999999999999",
      "flat4",
      "down",
      "none",
      4.999999999999999,
      { t: 4.999999999999999, k: "none", c: 0 },
    ],
    [
      "flat4, down, fish none, R Infinity",
      "flat4",
      "down",
      "none",
      Number.POSITIVE_INFINITY,
      { t: 5, k: "bot", i: 0, c: 1 },
    ],
    [
      "one, down, fish none, R Infinity",
      "one",
      "down",
      "none",
      Number.POSITIVE_INFINITY,
      { t: Number.POSITIVE_INFINITY },
    ],
    [
      "empty, down, fish none, R Infinity",
      "empty",
      "down",
      "none",
      Number.POSITIVE_INFINITY,
      { t: Number.POSITIVE_INFINITY },
    ],
    [
      "rock10, 6 degrees, fish none, R 50",
      "rock10",
      "6 degrees",
      "none",
      50,
      { t: 50, k: "none", c: 0 },
    ],
    [
      "rock10, 55 degrees, fish none, R 50",
      "rock10",
      "55 degrees",
      "none",
      50,
      { t: 12.20774588761456, k: "bot", i: 98, c: 0.8191520442889918 },
    ],
    [
      "rock10, 60 degrees, fish none, R 50",
      "rock10",
      "60 degrees",
      "none",
      50,
      { t: 11.547005383792516, k: "bot", i: 80, c: 0.8660254037844386 },
    ],
    [
      "rock10, 90 degrees, fish none, R 50",
      "rock10",
      "90 degrees",
      "none",
      50,
      { t: 10, k: "bot", i: 0, c: 1 },
    ],
    [
      "drop10, 6 degrees, fish none, R 50",
      "drop10",
      "6 degrees",
      "none",
      50,
      { t: 50, k: "none", c: 0 },
    ],
    [
      "drop10, 60 degrees, fish none, R 50",
      "drop10",
      "60 degrees",
      "none",
      50,
      { t: 11.547005383792516, k: "bot", i: 80, c: 0.8660254037844386 },
    ],
    [
      "wave10, 6 degrees, fish none, R 50",
      "wave10",
      "6 degrees",
      "none",
      50,
      { t: 50, k: "none", c: 0 },
    ],
    [
      "wave10, 45, fish none, R 50",
      "wave10",
      "45",
      "none",
      50,
      { t: 12.835094757761684, k: "bot", i: 127, c: 0.9107348937763959 },
    ],
    [
      "rock10, 45, fish ahead, R 50",
      "rock10",
      "45",
      "ahead",
      50,
      { t: 14.142135623730951, k: "bot", i: 140, c: 0.7071067811865475 },
    ],
    [
      "rock10, 6 degrees, fish ahead, R 50",
      "rock10",
      "6 degrees",
      "ahead",
      50,
      { t: 50, k: "none", c: 0 },
    ],
    [
      "flat4, horizontal, fish tangent, R 100",
      "flat4",
      "horizontal",
      "tangent",
      100,
      { t: 3, k: "fish", c: 1 },
    ],
    [
      "flat4, horizontal, fish around, R 100",
      "flat4",
      "horizontal",
      "around",
      100,
      { t: 100, k: "none", c: 0 },
    ],
    [
      "flat4, horizontal, fish behind, R 100",
      "flat4",
      "horizontal",
      "behind",
      100,
      { t: 100, k: "none", c: 0 },
    ],
    [
      "flat4, 0.6/0.8, fish near, R 100",
      "flat4",
      "0.6/0.8",
      "near",
      100,
      { t: 6.25, k: "bot", i: 0, c: 0.8 },
    ],
    [
      "flat4, 0.6/0.8, fish far, R 100",
      "flat4",
      "0.6/0.8",
      "far",
      100,
      { t: 6.25, k: "bot", i: 0, c: 0.8 },
    ],
    ["flat4, down, fish near, R 100", "flat4", "down", "near", 100, { t: 5, k: "bot", i: 0, c: 1 }],
    ["flat4, 0.6/0.8, fish near, R 3", "flat4", "0.6/0.8", "near", 3, { t: 3, k: "none", c: 0 }],
    [
      "flat4, 0.6/0.8, fish tangent, R 100",
      "flat4",
      "0.6/0.8",
      "tangent",
      100,
      { t: 6.25, k: "bot", i: 0, c: 0.8 },
    ],
    [
      "flat4, 0.6/0.8, fish inFront, R 100",
      "flat4",
      "0.6/0.8",
      "inFront",
      100,
      { t: 3.5, k: "fish", c: 1 },
    ],
    [
      "flat4, 0.6/0.8, fish beyond, R 100",
      "flat4",
      "0.6/0.8",
      "beyond",
      100,
      { t: 6.25, k: "bot", i: 0, c: 0.8 },
    ],
    [
      "flat4, 45, fish centre, R 100",
      "flat4",
      "45",
      "centre",
      100,
      { t: 6.524482789456347, k: "fish", c: 1 },
    ],
    [
      "flat4, down, fish centre, R 100",
      "flat4",
      "down",
      "centre",
      100,
      { t: 5, k: "bot", i: 0, c: 1 },
    ],
    [
      "flat4, 0.6/0.8, fish inFront, R 3",
      "flat4",
      "0.6/0.8",
      "inFront",
      3,
      { t: 3, k: "none", c: 0 },
    ],
  ];

  it.each(cases)("%s", (_label, bottom, ray, fish, R, expected) => {
    const B = BOTTOMS[bottom];
    const r = RAYS[ray];
    const f = FISH[fish];
    expect(B).toBeDefined();
    expect(r).toBeDefined();
    expect(f).toBeDefined();
    if (B === undefined || r === undefined || f === undefined) return;
    expect(lsCast(r[0], r[1], B, f, R)).toEqual(expected);
  });
});

describe("lsRays", () => {
  const R = 50;
  const FISH: Readonly<Record<string, Fish | null>> = {
    none: null,
    fish: { x: 12, z: 6.736, a: 0.6, b: 0.264 },
    fishLow: { x: 30, z: 9.5, a: 1.2, b: 0.5 },
  };
  const ANGLES: Readonly<Record<string, readonly [number, number]>> = {
    low: [rad(6), rad(60)],
    steep: [rad(55), rad(90)],
  };

  /** One ray as one text, with every digit. */
  const flat = (r: ReturnType<typeof lsRays>[number]): string =>
    `${show(r.dx)},${show(r.dz)},${r.h.k},${show(r.h.t)},${show(r.h.c)},${r.g.k},${show(r.g.t)},${show(r.g.c)}`;

  const cases: readonly (readonly [
    string,
    string,
    string,
    number,
    string,
    readonly number[],
    readonly string[],
  ])[] = [
    [
      "flat",
      "low",
      "none",
      1401,
      "e70c2515",
      [],
      [
        "0.9945218953682733,0.10452846326765346,none,50,0,none,50,0",
        "0.838670567945424,0.544639035015027,bot,18.360784587766634,0.544639035015027,bot,18.360784587766634,0.544639035015027",
        "0.5000000000000001,0.8660254037844386,bot,11.547005383792516,0.8660254037844386,bot,11.547005383792516,0.8660254037844386",
      ],
    ],
    [
      "flat",
      "low",
      "fish",
      1401,
      "cebea608",
      [81, 565, 645],
      [
        "0.9945218953682733,0.10452846326765346,none,50,0,none,50,0",
        "0.838670567945424,0.544639035015027,bot,18.360784587766634,0.544639035015027,bot,18.360784587766634,0.544639035015027",
        "0.5000000000000001,0.8660254037844386,bot,11.547005383792516,0.8660254037844386,bot,11.547005383792516,0.8660254037844386",
      ],
    ],
    [
      "flat",
      "low",
      "fishLow",
      1401,
      "367e7824",
      [56, 273, 328],
      [
        "0.9945218953682733,0.10452846326765346,none,50,0,none,50,0",
        "0.838670567945424,0.544639035015027,bot,18.360784587766634,0.544639035015027,bot,18.360784587766634,0.544639035015027",
        "0.5000000000000001,0.8660254037844386,bot,11.547005383792516,0.8660254037844386,bot,11.547005383792516,0.8660254037844386",
      ],
    ],
    [
      "flat",
      "steep",
      "none",
      1401,
      "8eb3d184",
      [],
      [
        "0.573576436351046,0.8191520442889918,bot,12.20774588761456,0.8191520442889918,bot,12.20774588761456,0.8191520442889918",
        "0.3007057995042733,0.9537169507482268,bot,10.485291251408107,0.9537169507482268,bot,10.485291251408107,0.9537169507482268",
        "6.123233995736766e-17,1,bot,10,1,bot,10,1",
      ],
    ],
    [
      "rock",
      "low",
      "none",
      1401,
      "3c756f85",
      [],
      [
        "0.9945218953682733,0.10452846326765346,none,50,0,none,50,0",
        "0.838670567945424,0.544639035015027,bot,18.360784587766634,0.544639035015027,bot,18.360784587766634,0.544639035015027",
        "0.5000000000000001,0.8660254037844386,bot,11.547005383792516,0.8660254037844386,bot,11.547005383792516,0.8660254037844386",
      ],
    ],
    [
      "rock",
      "low",
      "fish",
      1401,
      "731c20f8",
      [81, 565, 645],
      [
        "0.9945218953682733,0.10452846326765346,none,50,0,none,50,0",
        "0.838670567945424,0.544639035015027,bot,18.360784587766634,0.544639035015027,bot,18.360784587766634,0.544639035015027",
        "0.5000000000000001,0.8660254037844386,bot,11.547005383792516,0.8660254037844386,bot,11.547005383792516,0.8660254037844386",
      ],
    ],
    [
      "rock",
      "low",
      "fishLow",
      1401,
      "e9210bb0",
      [56, 273, 328],
      [
        "0.9945218953682733,0.10452846326765346,none,50,0,none,50,0",
        "0.838670567945424,0.544639035015027,bot,18.360784587766634,0.544639035015027,bot,18.360784587766634,0.544639035015027",
        "0.5000000000000001,0.8660254037844386,bot,11.547005383792516,0.8660254037844386,bot,11.547005383792516,0.8660254037844386",
      ],
    ],
    [
      "up",
      "low",
      "none",
      1401,
      "e37f7237",
      [],
      [
        "0.9945218953682733,0.10452846326765346,none,50,0,none,50,0",
        "0.838670567945424,0.544639035015027,bot,18.10171536695808,0.6139115942344523,bot,18.10171536695808,0.6139115942344523",
        "0.5000000000000001,0.8660254037844386,bot,11.547005383792516,0.8660254037844386,bot,11.547005383792516,0.8660254037844386",
      ],
    ],
    [
      "up",
      "low",
      "fish",
      1401,
      "4cdb876b",
      [81, 565, 645],
      [
        "0.9945218953682733,0.10452846326765346,none,50,0,none,50,0",
        "0.838670567945424,0.544639035015027,bot,18.10171536695808,0.6139115942344523,bot,18.10171536695808,0.6139115942344523",
        "0.5000000000000001,0.8660254037844386,bot,11.547005383792516,0.8660254037844386,bot,11.547005383792516,0.8660254037844386",
      ],
    ],
    [
      "down",
      "low",
      "none",
      1401,
      "e47e3bfd",
      [],
      [
        "0.9945218953682733,0.10452846326765346,none,50,0,none,50,0",
        "0.838670567945424,0.544639035015027,bot,18.848085144375172,0.42897329713009685,bot,18.848085144375172,0.42897329713009685",
        "0.5000000000000001,0.8660254037844386,bot,11.547005383792516,0.8660254037844386,bot,11.547005383792516,0.8660254037844386",
      ],
    ],
    [
      "down",
      "low",
      "fish",
      1401,
      "24b2e95f",
      [81, 565, 645],
      [
        "0.9945218953682733,0.10452846326765346,none,50,0,none,50,0",
        "0.838670567945424,0.544639035015027,bot,18.848085144375172,0.42897329713009685,bot,18.848085144375172,0.42897329713009685",
        "0.5000000000000001,0.8660254037844386,bot,11.547005383792516,0.8660254037844386,bot,11.547005383792516,0.8660254037844386",
      ],
    ],
    [
      "down",
      "low",
      "fishLow",
      1401,
      "8032c392",
      [56, 273, 328],
      [
        "0.9945218953682733,0.10452846326765346,none,50,0,none,50,0",
        "0.838670567945424,0.544639035015027,bot,18.848085144375172,0.42897329713009685,bot,18.848085144375172,0.42897329713009685",
        "0.5000000000000001,0.8660254037844386,bot,11.547005383792516,0.8660254037844386,bot,11.547005383792516,0.8660254037844386",
      ],
    ],
    [
      "drop",
      "low",
      "none",
      1401,
      "f62d2001",
      [],
      [
        "0.9945218953682733,0.10452846326765346,none,50,0,none,50,0",
        "0.838670567945424,0.544639035015027,bot,18.360784587766634,0.544639035015027,bot,18.360784587766634,0.544639035015027",
        "0.5000000000000001,0.8660254037844386,bot,11.547005383792516,0.8660254037844386,bot,11.547005383792516,0.8660254037844386",
      ],
    ],
    [
      "drop",
      "low",
      "fish",
      1401,
      "12172bb4",
      [81, 565, 645],
      [
        "0.9945218953682733,0.10452846326765346,none,50,0,none,50,0",
        "0.838670567945424,0.544639035015027,bot,18.360784587766634,0.544639035015027,bot,18.360784587766634,0.544639035015027",
        "0.5000000000000001,0.8660254037844386,bot,11.547005383792516,0.8660254037844386,bot,11.547005383792516,0.8660254037844386",
      ],
    ],
    [
      "drop",
      "low",
      "fishLow",
      1401,
      "286f382a",
      [56, 273, 328],
      [
        "0.9945218953682733,0.10452846326765346,none,50,0,none,50,0",
        "0.838670567945424,0.544639035015027,bot,18.360784587766634,0.544639035015027,bot,18.360784587766634,0.544639035015027",
        "0.5000000000000001,0.8660254037844386,bot,11.547005383792516,0.8660254037844386,bot,11.547005383792516,0.8660254037844386",
      ],
    ],
    [
      "wave",
      "low",
      "none",
      1401,
      "e5444bcb",
      [],
      [
        "0.9945218953682733,0.10452846326765346,none,50,0,none,50,0",
        "0.838670567945424,0.544639035015027,bot,20.61418196240289,0.7827962643981339,bot,20.61418196240289,0.7827962643981339",
        "0.5000000000000001,0.8660254037844386,bot,11.615965586480927,0.8782757863107652,bot,11.615965586480927,0.8782757863107652",
      ],
    ],
    [
      "wave",
      "low",
      "fish",
      1401,
      "91a317e1",
      [81, 565, 645],
      [
        "0.9945218953682733,0.10452846326765346,none,50,0,none,50,0",
        "0.838670567945424,0.544639035015027,bot,20.61418196240289,0.7827962643981339,bot,20.61418196240289,0.7827962643981339",
        "0.5000000000000001,0.8660254037844386,bot,11.615965586480927,0.8782757863107652,bot,11.615965586480927,0.8782757863107652",
      ],
    ],
    [
      "wave",
      "low",
      "fishLow",
      1401,
      "04ff6538",
      [56, 273, 328],
      [
        "0.9945218953682733,0.10452846326765346,none,50,0,none,50,0",
        "0.838670567945424,0.544639035015027,bot,20.61418196240289,0.7827962643981339,bot,20.61418196240289,0.7827962643981339",
        "0.5000000000000001,0.8660254037844386,bot,11.615965586480927,0.8782757863107652,bot,11.615965586480927,0.8782757863107652",
      ],
    ],
    [
      "wave",
      "steep",
      "none",
      1401,
      "aaf0acde",
      [],
      [
        "0.573576436351046,0.8191520442889918,bot,12.097648867538668,0.9368249150383681,bot,12.097648867538668,0.9368249150383681",
        "0.3007057995042733,0.9537169507482268,bot,10.485291251408107,0.9537169507482268,bot,10.485291251408107,0.9537169507482268",
        "6.123233995736766e-17,1,bot,10,1,bot,10,1",
      ],
    ],
  ];

  it.each(cases)(
    "%s bottom, %s beam, fish %s: 1401 rays, every digit",
    (kind, angles, fishName, n, digest, hits, picks) => {
      const a = ANGLES[angles];
      const fish = FISH[fishName];
      expect(a).toBeDefined();
      expect(fish).toBeDefined();
      if (a === undefined || fish === undefined) return;
      const rays = lsRays(a[0], a[1], lsBottom(kind, 10, 50), fish, R);
      expect(rays).toHaveLength(n);
      expect(fnv1a(rays.map(flat).join(";"))).toBe(digest);
      const fishHits = rays.flatMap((r, i) => (r.h.k === "fish" ? [i] : []));
      expect(fishHits.length === 0 ? [] : [fishHits.length, fishHits[0], fishHits.at(-1)]).toEqual(
        hits,
      );
      expect(
        [0, 700, 1400].map((i) => {
          const ray = rays[i];
          return ray === undefined ? NOT : flat(ray);
        }),
      ).toEqual(picks);
    },
  );

  // The fish of typed fields (distance and height of the page's own fields, on a flat bottom) at depths other
  // than 10, as the page builds it (`a` is half the length, `b` is 0.22 of it): the fish ellipse is not scale
  // free, so the order of its arithmetic shows in the last digit of some of the rays at these depths and not at
  // 10 (found by a round of arithmetic mutants: the squares of `fish.a` and `fish.b`, `ox * ox`, the divisions).
  const typed: readonly (readonly [
    string,
    string,
    number,
    Fish,
    number,
    string,
    readonly number[],
  ])[] = [
    [
      "flat, low beam, depth 1.5, fish 0.6 out and 0.5 up",
      "flat",
      1.5,
      { x: 0.6, z: 0.824, a: 0.4, b: 0.17600000000000002 },
      1401,
      "5b406c96",
      [574, 827, 1400],
    ],
    [
      "flat, low beam, depth 1.5, fish 1.8 out and 0.5 up",
      "flat",
      1.5,
      { x: 1.8, z: 0.824, a: 0.4, b: 0.17600000000000002 },
      1401,
      "05466301",
      [353, 325, 677],
    ],
    [
      "flat, low beam, depth 7.3, fish 2.9 out and 2.2 up",
      "flat",
      7.3,
      { x: 2.9, z: 4.90728, a: 0.438, b: 0.19272 },
      1401,
      "d486e70f",
      [114, 1287, 1400],
    ],
    [
      "flat, low beam, depth 8.1, fish 3.2 out and 2.4 up",
      "flat",
      8.1,
      { x: 3.2, z: 5.486159999999999, a: 0.486, b: 0.21384 },
      1401,
      "10eee6a3",
      [105, 1296, 1400],
    ],
    [
      "flat, low beam, depth 0.5, fish 0.8 out and 0.1 up",
      "flat",
      0.5,
      { x: 0.8, z: 0.224, a: 0.4, b: 0.17600000000000002 },
      1401,
      "a60750ed",
      [741, 0, 740],
    ],
  ];

  it.each(typed)("%s: 1401 rays, every digit", (_label, kind, H, fish, n, digest, hits) => {
    const rays = lsRays(rad(6), rad(60), lsBottom(kind, H, 5 * H), fish, 5 * H);
    expect(rays).toHaveLength(n);
    expect(fnv1a(rays.map(flat).join(";"))).toBe(digest);
    const fishHits = rays.flatMap((r, i) => (r.h.k === "fish" ? [i] : []));
    expect([fishHits.length, fishHits[0], fishHits.at(-1)]).toEqual(hits);
  });
});

describe("lsClasses", () => {
  const R = 50;
  const H = 10;
  const FISH: Readonly<Record<string, Fish | null>> = {
    none: null,
    fish: { x: 12, z: 6.736, a: 0.6, b: 0.264 },
    fishLow: { x: 30, z: 9.5, a: 1.2, b: 0.5 },
  };
  const ANGLES: Readonly<Record<string, readonly [number, number]>> = {
    low: [rad(6), rad(60)],
    steep: [rad(55), rad(90)],
  };

  const cases: readonly (readonly [
    string,
    string,
    string,
    number,
    string,
    Record<string, number>,
  ])[] = [
    ["flat", "low", "none", 701, "91aa1cef", { out: 96, lit: 605 }],
    ["flat", "low", "fish", 701, "d7f5b91f", { out: 96, lit: 573, fish: 32 }],
    ["flat", "low", "fishLow", 701, "be342fdd", { out: 96, lit: 547, fish: 58 }],
    ["flat", "steep", "none", 701, "2b4bd189", { lit: 99, out: 602 }],
    ["rock", "low", "none", 701, "1929d0fb", { out: 96, lit: 542, terr: 63 }],
    ["rock", "low", "fish", 701, "af1fe5ab", { out: 96, lit: 510, fish: 32, terr: 63 }],
    ["rock", "low", "fishLow", 701, "ab58bd89", { out: 96, lit: 484, terr: 63, fish: 58 }],
    ["up", "low", "none", 701, "442b5439", { out: 86, lit: 615 }],
    ["up", "low", "fish", 701, "4978daab", { out: 86, lit: 591, fish: 24 }],
    ["down", "low", "none", 701, "4c8d21be", { out: 118, lit: 583 }],
    ["down", "low", "fish", 701, "e738c3ed", { out: 118, lit: 524, fish: 59 }],
    ["down", "low", "fishLow", 701, "84d82511", { out: 118, lit: 582, fish: 1 }],
    ["drop", "low", "none", 701, "16c0f22a", { out: 123, lit: 363, terr: 215 }],
    ["drop", "low", "fish", 701, "b759e81a", { out: 123, lit: 331, fish: 32, terr: 215 }],
    ["wave", "low", "none", 701, "5fae9576", { out: 93, lit: 406, terr: 202 }],
    ["wave", "low", "fish", 701, "8352177c", { out: 93, lit: 390, fish: 16, terr: 202 }],
    ["wave", "low", "fishLow", 701, "1ab853f0", { out: 93, lit: 386, terr: 202, fish: 20 }],
    ["wave", "steep", "none", 701, "2375eae5", { lit: 98, out: 603 }],
  ];

  it.each(cases)(
    "%s bottom, %s beam, fish %s: the class and the brightness of each of 701 points",
    (kind, angles, fishName, n, digest, counts) => {
      const a = ANGLES[angles];
      const fish = FISH[fishName];
      expect(a).toBeDefined();
      expect(fish).toBeDefined();
      if (a === undefined || fish === undefined) return;
      const classes = lsClasses(lsBottom(kind, H, 50), a[0], a[1], R, H, fish);
      expect(classes).toHaveLength(n);
      const flat = (c: (typeof classes)[number]): string =>
        `${c.s}${c.s === "out" ? "" : show(c.c)}`;
      expect(fnv1a(classes.map(flat).join(";"))).toBe(digest);
      const tally: Record<string, number> = {};
      for (const c of classes) tally[c.s] = (tally[c.s] ?? 0) + 1;
      expect(tally).toEqual(counts);
    },
  );
});

/** The first two elements of a readable row's text for the viewBox are told with `told`. */
type Told = readonly [string, Over, readonly string[]];

describe("what the section writes, element by element", () => {
  const readable: readonly Told[] = [
    [
      "flat, low",
      { lsB: "flat", lsA: "low" },
      [
        "t: [hidden]",
        "h:657f5483:138574 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 201}",
        "h:4a95d54c:17575 x:first bottom echo|fish|fish shadow|0 → 50.0 m from the transducer",
        "r:Fish echo on the screen=13.2 m from the transducer (really 12.0 m out, 3.0 m above the bottom)|Its shadow on the bottom=16.7 to 18.9 m out (2.2 m long)|Shadow on the screen=19.5 to 21.4 m; the gap after the fish echo is 6.3 m|Bottom hidden by the bottom itself=none: every part of the bottom inside the beam faces the light|Bottom lit=from 5.8 to 16.6 m out, from 19.0 to 48.9 m out",
      ],
    ],
    [
      "flat, steep",
      { lsB: "flat", lsA: "steep" },
      [
        "t: [hidden]",
        "h:162715b0:139029 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 201}",
        "h:ecab586f:1462 x:first bottom echo|0 → 50.0 m from the transducer",
        "r:Fish=outside the beam, or hidden behind the bottom: no echo, no shadow. This beam reaches the bottom only out to 7.0 m; move the fish closer|Bottom hidden by the bottom itself=none: every part of the bottom inside the beam faces the light|Bottom lit=from 0.00 to 7.0 m out",
      ],
    ],
    [
      "rock, low",
      { lsB: "rock", lsA: "low" },
      [
        "t: [hidden]",
        "h:bf0ba12c:138700 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 201}",
        "h:fc160e3d:15380 x:first bottom echo|fish|fish shadow|0 → 50.0 m from the transducer",
        "r:Fish echo on the screen=13.2 m from the transducer (really 12.0 m out, 3.0 m above the bottom)|Its shadow on the bottom=16.7 to 18.9 m out (2.2 m long)|Shadow on the screen=19.5 to 21.4 m; the gap after the fish echo is 6.3 m|Bottom hidden by the bottom itself=22.9 to 27.3 m out (black on the screen)|Bottom lit=from 5.8 to 16.6 m out, from 19.0 to 22.8 m out, from 27.4 to 48.9 m out",
      ],
    ],
    [
      "rock, steep",
      { lsB: "rock", lsA: "steep" },
      [
        "t: [hidden]",
        "h:2f17075b:139029 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 201}",
        "h:ecab586f:1462 x:first bottom echo|0 → 50.0 m from the transducer",
        "r:Fish=outside the beam, or hidden behind the bottom: no echo, no shadow. This beam reaches the bottom only out to 7.0 m; move the fish closer|Bottom hidden by the bottom itself=none: every part of the bottom inside the beam faces the light|Bottom lit=from 0.00 to 7.0 m out",
      ],
    ],
    [
      "up, low",
      { lsB: "up", lsA: "low" },
      [
        "t: [hidden]",
        "h:04176a5b:138523 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 201}",
        "h:957aab68:17778 x:first bottom echo|fish|fish shadow|0 → 50.0 m from the transducer",
        "r:Fish echo on the screen=13.2 m from the transducer (really 12.0 m out, 3.0 m above the bottom)|Its shadow on the bottom=16.4 to 18.0 m out (1.6 m long)|Shadow on the screen=19.0 to 20.4 m; the gap after the fish echo is 5.8 m|Bottom hidden by the bottom itself=none: every part of the bottom inside the beam faces the light|Bottom lit=from 5.8 to 16.3 m out, from 18.1 to 49.6 m out",
      ],
    ],
    [
      "up, steep",
      { lsB: "up", lsA: "steep" },
      [
        "t: [hidden]",
        "h:d3a88969:139029 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 201}",
        "h:ecab586f:1462 x:first bottom echo|0 → 50.0 m from the transducer",
        "r:Fish=outside the beam, or hidden behind the bottom: no echo, no shadow. This beam reaches the bottom only out to 7.0 m; move the fish closer|Bottom hidden by the bottom itself=none: every part of the bottom inside the beam faces the light|Bottom lit=from 0.00 to 7.0 m out",
      ],
    ],
    [
      "down, low",
      { lsB: "down", lsA: "low" },
      [
        "t: [hidden]",
        "h:686b0c5b:138700 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 298}",
        "h:4c9bf56b:16576 x:first bottom echo|fish|fish shadow|0 → 50.0 m from the transducer",
        "r:Fish echo on the screen=13.2 m from the transducer (really 12.0 m out, 3.0 m above the bottom)|Its shadow on the bottom=17.6 to 21.8 m out (4.1 m long)|Shadow on the screen=20.6 to 24.7 m; the gap after the fish echo is 7.4 m|Bottom hidden by the bottom itself=none: every part of the bottom inside the beam faces the light|Bottom lit=from 5.8 to 17.6 m out, from 21.9 to 47.4 m out",
      ],
    ],
    [
      "down, steep",
      { lsB: "down", lsA: "steep" },
      [
        "t: [hidden]",
        "h:19ef92fd:139029 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 298}",
        "h:ecab586f:1462 x:first bottom echo|0 → 50.0 m from the transducer",
        "r:Fish=outside the beam, or hidden behind the bottom: no echo, no shadow. This beam reaches the bottom only out to 7.0 m; move the fish closer|Bottom hidden by the bottom itself=none: every part of the bottom inside the beam faces the light|Bottom lit=from 0.00 to 7.0 m out",
      ],
    ],
    [
      "drop, low",
      { lsB: "drop", lsA: "low" },
      [
        "t: [hidden]",
        "h:411afd05:139085 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 314}",
        "h:2df53b2f:9978 x:first bottom echo|fish|fish shadow|0 → 50.0 m from the transducer",
        "r:Fish echo on the screen=13.2 m from the transducer (really 12.0 m out, 3.0 m above the bottom)|Its shadow on the bottom=16.7 to 18.9 m out (2.2 m long)|Shadow on the screen=19.5 to 21.4 m; the gap after the fish echo is 6.3 m|Bottom hidden by the bottom itself=22.1 to 37.4 m out (black on the screen)|Bottom lit=from 5.8 to 16.6 m out, from 19.0 to 22.0 m out, from 37.4 to 47.0 m out",
      ],
    ],
    [
      "drop, steep",
      { lsB: "drop", lsA: "steep" },
      [
        "t: [hidden]",
        "h:e466387c:139029 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 314}",
        "h:ecab586f:1462 x:first bottom echo|0 → 50.0 m from the transducer",
        "r:Fish=outside the beam, or hidden behind the bottom: no echo, no shadow. This beam reaches the bottom only out to 7.0 m; move the fish closer|Bottom hidden by the bottom itself=none: every part of the bottom inside the beam faces the light|Bottom lit=from 0.00 to 7.0 m out",
      ],
    ],
    [
      "wave, low",
      { lsB: "wave", lsA: "low" },
      [
        "t: [hidden]",
        "h:52152e88:138990 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 223}",
        "h:2ecb7ea8:11071 x:first bottom echo|fish|fish shadow|0 → 50.0 m from the transducer",
        "r:Fish echo on the screen=12.9 m from the transducer (really 12.0 m out, 3.0 m above the bottom)|Its shadow on the bottom=19.1 to 20.1 m out (1.1 m long)|Shadow on the screen=21.6 to 22.3 m; the gap after the fish echo is 8.7 m|Bottom hidden by the bottom itself=24.0 to 30.4 m out, 36.6 to 44.5 m out (black on the screen)|Bottom lit=from 5.9 to 19.0 m out, from 20.2 to 23.9 m out, from 30.4 to 36.5 m out, from 44.6 to 49.2 m out",
      ],
    ],
    [
      "wave, steep",
      { lsB: "wave", lsA: "steep" },
      [
        "t: [hidden]",
        "h:75a02f35:139032 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 223}",
        "h:127f068f:1394 x:first bottom echo|0 → 50.0 m from the transducer",
        "r:Fish=outside the beam, or hidden behind the bottom: no echo, no shadow. This beam reaches the bottom only out to 6.9 m; move the fish closer|Bottom hidden by the bottom itself=none: every part of the bottom inside the beam faces the light|Bottom lit=from 0.00 to 6.9 m out",
      ],
    ],
    [
      "depth 0.4, rock, low",
      { dep: "0.4", lsB: "rock", lsA: "low", lsfx: "0.48", lsfh: "0.12" },
      [
        "t:That puts the fish above the surface; lower the height. [shown]",
        "h:1b187f34:138390 x:transducer (the flashlight)|0.40 m deep · 2.0 m across · depth ×2.5 {viewBox=0 0 340 200}",
        "h:d12bcf2f:15748 x:first bottom echo|0 → 2.0 m from the transducer",
        "r:Bottom hidden by the bottom itself=0.91 to 1.1 m out (black on the screen)|Bottom lit=from 0.23 to 0.91 m out, from 1.1 to 2.0 m out",
      ],
    ],
    [
      "depth 0.4, drop, steep",
      { dep: "0.4", lsB: "drop", lsA: "steep", lsfx: "0.48", lsfh: "0.12" },
      [
        "t:That puts the fish above the surface; lower the height. [shown]",
        "h:fad38728:138924 x:transducer (the flashlight)|0.40 m deep · 2.0 m across · depth ×2.5 {viewBox=0 0 340 314}",
        "h:c61bac78:1461 x:first bottom echo|0 → 2.0 m from the transducer",
        "r:Bottom hidden by the bottom itself=none: every part of the bottom inside the beam faces the light|Bottom lit=from 0.00 to 0.28 m out",
      ],
    ],
    [
      "depth 0.4, up, low",
      { dep: "0.4", lsB: "up", lsA: "low", lsfx: "0.48", lsfh: "0.12" },
      [
        "t:That puts the fish above the surface; lower the height. [shown]",
        "h:2416099e:138229 x:transducer (the flashlight)|0.40 m deep · 2.0 m across · depth ×2.5 {viewBox=0 0 340 200}",
        "h:aac41878:17871 x:first bottom echo|0 → 2.0 m from the transducer",
        "r:Bottom hidden by the bottom itself=none: every part of the bottom inside the beam faces the light|Bottom lit=from 0.23 to 2.0 m out",
      ],
    ],
    [
      "depth 100, rock, low",
      { dep: "100", lsB: "rock", lsA: "low", lsfx: "120", lsfh: "30" },
      [
        "t: [hidden]",
        "h:d32ba475:138702 x:transducer (the flashlight)|100.0 m deep · 500.0 m across · depth ×2.5 {viewBox=0 0 340 200}",
        "h:c8c119f1:15381 x:first bottom echo|fish|fish shadow|0 → 500.0 m from the transducer",
        "r:Fish echo on the screen=132.2 m from the transducer (really 120.0 m out, 30.0 m above the bottom)|Its shadow on the bottom=167.1 to 189.3 m out (22.1 m long)|Shadow on the screen=194.8 to 214.5 m; the gap after the fish echo is 62.6 m|Bottom hidden by the bottom itself=228.6 to 272.9 m out (black on the screen)|Bottom lit=from 57.9 to 166.4 m out, from 190.0 to 227.9 m out, from 273.6 to 489.3 m out",
      ],
    ],
    [
      'fish distance "0"',
      { lsfx: "0" },
      [
        "t: [hidden]",
        "h:1d0bfc85:138494 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 201}",
        "h:6446e43a:15749 x:first bottom echo|0 → 50.0 m from the transducer",
        "r:Fish=outside the beam, or hidden behind the bottom: no echo, no shadow|Bottom hidden by the bottom itself=22.9 to 27.3 m out (black on the screen)|Bottom lit=from 5.8 to 22.8 m out, from 27.4 to 48.9 m out",
      ],
    ],
    [
      'fish distance "50"',
      { lsfx: "50" },
      [
        "t: [hidden]",
        "h:6380aace:138720 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 201}",
        "h:ba0a10df:15927 x:first bottom echo|fish|0 → 50.0 m from the transducer",
        "r:Fish echo on the screen=49.9 m from the transducer (really 50.0 m out, 3.0 m above the bottom)|Its shadow=lands beyond the beam's reach, so the screen shows the fish but no shadow|Bottom hidden by the bottom itself=22.9 to 27.3 m out (black on the screen)|Bottom lit=from 5.8 to 22.8 m out, from 27.4 to 48.9 m out",
      ],
    ],
    [
      'fish distance "50.00000000000001"',
      { lsfx: "50.00000000000001" },
      [
        "t:Enter a fish distance from 0 to 50.0 m (5 × the depth). [shown]",
        "h:0b914826:138391 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 201}",
        "h:6446e43a:15749 x:first bottom echo|0 → 50.0 m from the transducer",
        "r:Bottom hidden by the bottom itself=22.9 to 27.3 m out (black on the screen)|Bottom lit=from 5.8 to 22.8 m out, from 27.4 to 48.9 m out",
      ],
    ],
    [
      'fish distance "-0.01"',
      { lsfx: "-0.01" },
      [
        "t:Enter a fish distance from 0 to 50.0 m (5 × the depth). [shown]",
        "h:0b914826:138391 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 201}",
        "h:6446e43a:15749 x:first bottom echo|0 → 50.0 m from the transducer",
        "r:Bottom hidden by the bottom itself=22.9 to 27.3 m out (black on the screen)|Bottom lit=from 5.8 to 22.8 m out, from 27.4 to 48.9 m out",
      ],
    ],
    [
      'fish distance "abc"',
      { lsfx: "abc" },
      [
        "t:Enter a fish distance from 0 to 50.0 m (5 × the depth). [shown]",
        "h:0b914826:138391 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 201}",
        "h:6446e43a:15749 x:first bottom echo|0 → 50.0 m from the transducer",
        "r:Bottom hidden by the bottom itself=22.9 to 27.3 m out (black on the screen)|Bottom lit=from 5.8 to 22.8 m out, from 27.4 to 48.9 m out",
      ],
    ],
    [
      'fish height "0"',
      { lsfh: "0" },
      [
        "t: [hidden]",
        "h:d28abbb6:138755 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 201}",
        "h:88476ac2:15946 x:first bottom echo|fish|fish shadow|0 → 50.0 m from the transducer",
        "r:Fish echo on the screen=15.0 m from the transducer (really 12.0 m out, 0.00 m above the bottom)|Its shadow on the bottom=11.6 to 13.0 m out (1.4 m long)|Shadow on the screen=15.3 to 16.4 m; the gap after the fish echo is 0.38 m|Bottom hidden by the bottom itself=22.9 to 27.3 m out (black on the screen)|Bottom lit=from 5.8 to 11.6 m out, from 13.1 to 22.8 m out, from 27.4 to 48.9 m out",
      ],
    ],
    [
      'fish height "9.496"',
      { lsfh: "9.496" },
      [
        "t:That puts the fish above the surface; lower the height. [shown]",
        "h:0b914826:138391 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 201}",
        "h:6446e43a:15749 x:first bottom echo|0 → 50.0 m from the transducer",
        "r:Bottom hidden by the bottom itself=22.9 to 27.3 m out (black on the screen)|Bottom lit=from 5.8 to 22.8 m out, from 27.4 to 48.9 m out",
      ],
    ],
    [
      'fish height "-0.01"',
      { lsfh: "-0.01" },
      [
        "t:Enter a height of 0 m or more. [shown]",
        "h:0b914826:138391 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 201}",
        "h:6446e43a:15749 x:first bottom echo|0 → 50.0 m from the transducer",
        "r:Bottom hidden by the bottom itself=22.9 to 27.3 m out (black on the screen)|Bottom lit=from 5.8 to 22.8 m out, from 27.4 to 48.9 m out",
      ],
    ],
    [
      'fish height "x"',
      { lsfh: "x" },
      [
        "t:Enter a height of 0 m or more. [shown]",
        "h:0b914826:138391 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 201}",
        "h:6446e43a:15749 x:first bottom echo|0 → 50.0 m from the transducer",
        "r:Bottom hidden by the bottom itself=22.9 to 27.3 m out (black on the screen)|Bottom lit=from 5.8 to 22.8 m out, from 27.4 to 48.9 m out",
      ],
    ],
    [
      "fish at the limit of the surface, depth 8, height 7.5968",
      { dep: "8", lsB: "flat", lsfh: "7.5968", lsfx: "10" },
      [
        "t:That puts the fish above the surface; lower the height. [shown]",
        "h:7ad0aca6:138264 x:transducer (the flashlight)|8.0 m deep · 40.0 m across · depth ×2.5 {viewBox=0 0 340 200}",
        "h:1e0c6bd6:17944 x:first bottom echo|0 → 40.0 m from the transducer",
        "r:Bottom hidden by the bottom itself=none: every part of the bottom inside the beam faces the light|Bottom lit=from 4.6 to 39.1 m out",
      ],
    ],
    [
      "fish at the limit of the surface, depth 8, height 7.596799999999999",
      { dep: "8", lsB: "flat", lsfh: "7.596799999999999", lsfx: "10" },
      [
        "t: [hidden]",
        "h:dea2e09a:138367 x:transducer (the flashlight)|8.0 m deep · 40.0 m across · depth ×2.5 {viewBox=0 0 340 200}",
        "h:1e0c6bd6:17944 x:first bottom echo|0 → 40.0 m from the transducer",
        "r:Fish=outside the beam, or hidden behind the bottom: no echo, no shadow|Bottom hidden by the bottom itself=none: every part of the bottom inside the beam faces the light|Bottom lit=from 4.6 to 39.1 m out",
      ],
    ],
    [
      "fish at the limit of the surface, depth 8, height 7.596800000000001",
      { dep: "8", lsB: "flat", lsfh: "7.596800000000001", lsfx: "10" },
      [
        "t:That puts the fish above the surface; lower the height. [shown]",
        "h:7ad0aca6:138264 x:transducer (the flashlight)|8.0 m deep · 40.0 m across · depth ×2.5 {viewBox=0 0 340 200}",
        "h:1e0c6bd6:17944 x:first bottom echo|0 → 40.0 m from the transducer",
        "r:Bottom hidden by the bottom itself=none: every part of the bottom inside the beam faces the light|Bottom lit=from 4.6 to 39.1 m out",
      ],
    ],
    [
      "fish at the limit of the surface, depth 9.7, height 9.21112",
      { dep: "9.7", lsB: "flat", lsfh: "9.21112", lsfx: "10" },
      [
        "t:That puts the fish above the surface; lower the height. [shown]",
        "h:720b02d1:138264 x:transducer (the flashlight)|9.7 m deep · 48.5 m across · depth ×2.5 {viewBox=0 0 340 200}",
        "h:9d3db9ef:17944 x:first bottom echo|0 → 48.5 m from the transducer",
        "r:Bottom hidden by the bottom itself=none: every part of the bottom inside the beam faces the light|Bottom lit=from 5.6 to 47.5 m out",
      ],
    ],
    [
      "sv-SE, rock, low, 12,5, 3,5",
      { locale: "sv-SE", lsB: "rock", lsA: "low", lsfx: "12,5", lsfh: "3,5" },
      [
        "t: [hidden]",
        "h:6582e64b:138677 x:transducer (the flashlight)|10,0 m deep · 50,0 m across · depth ×2,5 {viewBox=0 0 340 201}",
        "h:b82b2393:15877 x:first bottom echo|fish|fish shadow|0 → 50,0 m from the transducer",
        "r:Fish echo on the screen=13,4 m from the transducer (really 12,5 m out, 3,5 m above the bottom)|Its shadow on the bottom=18,9 to 20,1 m out (1,2 m long)|Shadow on the screen=21,3 to 22,4 m; the gap after the fish echo is 7,9 m|Bottom hidden by the bottom itself=22,9 to 27,3 m out (black on the screen)|Bottom lit=from 5,8 to 18,8 m out, from 20,1 to 22,8 m out, from 27,4 to 48,9 m out",
      ],
    ],
    [
      "sv-SE, flat, low, abc, 3",
      { locale: "sv-SE", lsB: "flat", lsA: "low", lsfx: "abc", lsfh: "3" },
      [
        "t:Enter a fish distance from 0 to 50,0 m (5 × the depth). [shown]",
        "h:6cd5cfc9:138265 x:transducer (the flashlight)|10,0 m deep · 50,0 m across · depth ×2,5 {viewBox=0 0 340 201}",
        "h:67d54557:17944 x:first bottom echo|0 → 50,0 m from the transducer",
        "r:Bottom hidden by the bottom itself=none: every part of the bottom inside the beam faces the light|Bottom lit=from 5,8 to 48,9 m out",
      ],
    ],
    [
      "sv-SE, flat, low, 0,5, -1",
      { locale: "sv-SE", lsB: "flat", lsA: "low", lsfx: "0,5", lsfh: "-1" },
      [
        "t:Enter a height of 0 m or more. [shown]",
        "h:6cd5cfc9:138265 x:transducer (the flashlight)|10,0 m deep · 50,0 m across · depth ×2,5 {viewBox=0 0 340 201}",
        "h:67d54557:17944 x:first bottom echo|0 → 50,0 m from the transducer",
        "r:Bottom hidden by the bottom itself=none: every part of the bottom inside the beam faces the light|Bottom lit=from 5,8 to 48,9 m out",
      ],
    ],
    [
      "sv-SE, depth 0,4",
      { locale: "sv-SE", dep: "0,4", lsfx: "2", lsfh: "0,1" },
      [
        "t:That puts the fish above the surface; lower the height. [shown]",
        "h:e439bc4a:138390 x:transducer (the flashlight)|0,40 m deep · 2,0 m across · depth ×2,5 {viewBox=0 0 340 200}",
        "h:9a970061:15748 x:first bottom echo|0 → 2,0 m from the transducer",
        "r:Bottom hidden by the bottom itself=0,91 to 1,1 m out (black on the screen)|Bottom lit=from 0,23 to 0,91 m out, from 1,1 to 2,0 m out",
      ],
    ],
    [
      'depth "0"',
      { dep: "0" },
      ["t:Fix the depth in Settings. [shown]", "h: {viewBox=0 0 340 220}", "h:", "h:"],
    ],
    [
      'depth "abc"',
      { dep: "abc" },
      ["t:Fix the depth in Settings. [shown]", "h: {viewBox=0 0 340 220}", "h:", "h:"],
    ],
    // Rows added after a mutation round: each is an input some changed copy of the module did not tell apart.
    [
      "fish touching the transducer, depth 11, height 10.4192",
      { dep: "11", lsB: "flat", lsA: "low", lsfx: "0", lsfh: "10.4192" },
      [
        "t: [hidden]",
        "h:125af3cb:138367 x:transducer (the flashlight)|11.0 m deep · 55.0 m across · depth ×2.5 {viewBox=0 0 340 200}",
        "h:fb6193cc:17944 x:first bottom echo|0 → 55.0 m from the transducer",
        "r:Fish=outside the beam, or hidden behind the bottom: no echo, no shadow|Bottom hidden by the bottom itself=none: every part of the bottom inside the beam faces the light|Bottom lit=from 6.4 to 53.8 m out",
      ],
    ],
    [
      "fish just under the surface above the transducer, height 9.4",
      { lsB: "flat", lsA: "low", lsfx: "0", lsfh: "9.4" },
      [
        "t: [hidden]",
        "h:54013ee7:136709 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 201}",
        "h:36aef151:9953 x:first bottom echo|fish|fish shadow|0 → 50.0 m from the transducer",
        "r:Fish echo on the screen=0.08 m from the transducer (really 0.00 m out, 9.4 m above the bottom)|Its shadow on the bottom=5.8 to 28.9 m out (23.1 m long)|Shadow on the screen=11.5 to 30.5 m; the gap after the fish echo is 11.5 m|Bottom hidden by the bottom itself=none: every part of the bottom inside the beam faces the light|Bottom lit=from 28.9 to 48.9 m out",
      ],
    ],
    [
      "steep beam, fish at the end of the lit stretch, 7 m out",
      { lsB: "flat", lsA: "steep", lsfx: "7", lsfh: "3" },
      [
        "t: [hidden]",
        "h:becdc9cd:139029 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 201}",
        "h:ecab586f:1462 x:first bottom echo|0 → 50.0 m from the transducer",
        "r:Fish=outside the beam, or hidden behind the bottom: no echo, no shadow|Bottom hidden by the bottom itself=none: every part of the bottom inside the beam faces the light|Bottom lit=from 0.00 to 7.0 m out",
      ],
    ],
    [
      "unknown bottom and angle",
      { lsB: "foo", lsA: "other" },
      [
        "t: [hidden]",
        "h:657f5483:138574 x:transducer (the flashlight)|10.0 m deep · 50.0 m across · depth ×2.5 {viewBox=0 0 340 201}",
        "h:4a95d54c:17575 x:first bottom echo|fish|fish shadow|0 → 50.0 m from the transducer",
        "r:Fish echo on the screen=13.2 m from the transducer (really 12.0 m out, 3.0 m above the bottom)|Its shadow on the bottom=16.7 to 18.9 m out (2.2 m long)|Shadow on the screen=19.5 to 21.4 m; the gap after the fish echo is 6.3 m|Bottom hidden by the bottom itself=none: every part of the bottom inside the beam faces the light|Bottom lit=from 5.8 to 16.6 m out, from 19.0 to 48.9 m out",
      ],
    ],
  ];

  it.each(readable)("%s", (_label, over, expected) => {
    const view = viewOf(over);
    expect(toldOf(view)).toEqual(expected.map(toldNow));
    expect(Object.keys(view).filter((key) => !(KEYS as readonly string[]).includes(key))).toEqual(
      [],
    );
  });
});

// The lit bottom is listed stretch by stretch, so the row leaves out the stretches that are not lit, the fish's shadow and
// the bottom's own shadow, which the lines above it tell (decision of 2026-12-02; the earlier page wrote one span from
// the start of the first lit stretch to the end of the last).
describe("the lit span of the results", () => {
  it.each([
    [
      "rock, low beam, fish 20 m out and 0.5 m up",
      { lsB: "rock", lsA: "low", lsfx: "20", lsfh: "0.5" },
      "Its shadow on the bottom=20.1 to 20.3 m out (0.21 m long)",
      "Bottom hidden by the bottom itself=22.9 to 27.3 m out (black on the screen)",
      "Bottom lit=from 5.8 to 20.0 m out, from 20.4 to 22.8 m out, from 27.4 to 48.9 m out",
    ],
    [
      "wave, low beam, fish 30 m out and 2 m up",
      { lsB: "wave", lsA: "low", lsfx: "30", lsfh: "2" },
      "Its shadow on the bottom=32.4 to 33.0 m out (0.64 m long)",
      "Bottom hidden by the bottom itself=24.0 to 30.4 m out, 36.6 to 44.5 m out (black on the screen)",
      "Bottom lit=from 5.9 to 23.9 m out, from 30.4 to 32.3 m out, from 33.1 to 36.5 m out, from 44.6 to 49.2 m out",
    ],
  ])("%s", (_label, over, shadow, hidden, lit) => {
    const list = rows(viewOf(over)["ls-res"]?.html ?? "");
    expect(list).toContain(shadow);
    expect(list).toContain(hidden);
    expect(list?.at(-1)).toBe(lit);
  });
});

describe("the legend", () => {
  const LEGEND = (s4: string): string =>
    `<span><i style="border-top:8px solid ${s4};opacity:0.6"></i>lit by the beam</span><span><i style="border-top:8px solid var(--fg);opacity:0.3"></i>in the beam, but in shadow</span><span><i style="border-top:3px solid var(--fg)"></i>bottom in shadow</span><span><i style="border-top:3px solid ${s4}"></i>bottom lit (brighter = more square-on)</span>`;

  it.each([["#c98500"], ["#123456"]])("names the colour of the lit beam, %p", (s4) => {
    expect(viewOf({ s4 })["ls-leg"]).toEqual({ html: LEGEND(s4) });
  });

  it("writes valid css for the lit beam when the theme has no colour for it", () => {
    const html = viewOf({ s4: "" })["ls-leg"]?.html ?? "";
    expect(html).toBe(LEGEND("currentcolor"));
    expect(html).not.toMatch(/solid ;/);
    expect(html).not.toMatch(/solid\s*(;|")/);
  });

  it("is written whatever the fish, and is empty while the depth fails", () => {
    expect(viewOf({ lsfx: "abc" })["ls-leg"]).toEqual({ html: LEGEND(LIGHT_S4) });
    expect(viewOf({ dep: "0" })["ls-leg"]).toEqual({ html: "" });
  });

  it("takes the colour from the theme, and writes the text colour when the theme gives none", () => {
    const fields = fieldsOf();
    const input = inputOf(fields, { lsB: "rock", lsA: "low" }, "en-US", undefined);
    expect(lightShadowView(input)["ls-leg"]).toEqual({ html: LEGEND("currentcolor") });
  });
});

describe("the colour of the lit parts of the picture", () => {
  /** What the picture writes of the style's colour for the lit beam: the lit polygon, the two edge lines and the lit bottom. */
  const picture = (s4: string): string => viewOf({ s4 })["ls-svg"]?.html ?? "";
  const count = (html: string, part: string): number => html.split(part).length - 1;

  it("writes the text colour for the lit polygon, the two edges and the lit bottom when the theme has no colour for the lit beam", () => {
    const html = picture("");
    expect(html).not.toMatch(/(?:fill|stroke)=""/);
    expect(count(html, '" fill="currentcolor" fill-opacity="0.38"/></g>')).toBe(1);
    expect(count(html, 'stroke="currentcolor" stroke-width="1.2" stroke-dasharray="5 3"/>')).toBe(
      2,
    );
    expect(count(html, 'stroke="currentcolor" stroke-opacity="')).toBeGreaterThan(0);
  });

  it("writes the same as a theme that gives the text colour itself", () => {
    expect(viewOf({ s4: "" })["ls-svg"]).toEqual(viewOf({ s4: "currentcolor" })["ls-svg"]);
  });

  it("writes the same when the style has no such property at all", () => {
    const fields = fieldsOf({ dep: "10", lsfx: "12", lsfh: "3" });
    const view = viewOfInput(
      inputOf(fields, { lsB: "rock", lsA: "low" }, "en-US", undefined),
      "en-US",
    );
    expect(view["ls-svg"]).toEqual(viewOf({ s4: "" })["ls-svg"]);
  });

  it("writes the colour of the theme in the same four places when it has one", () => {
    const html = picture("#123456");
    expect(html).not.toMatch(/(?:fill|stroke)=""/);
    expect(html).not.toContain("currentcolor");
    expect(count(html, '" fill="#123456" fill-opacity="0.38"/></g>')).toBe(1);
    expect(count(html, 'stroke="#123456" stroke-width="1.2" stroke-dasharray="5 3"/>')).toBe(2);
    expect(count(html, 'stroke="#123456" stroke-opacity="')).toBeGreaterThan(0);
  });

  it("leaves the strip and the results as they are whatever the colour", () => {
    const withColour = viewOf({ s4: "#123456" });
    const without = viewOf({ s4: "" });
    expect(without["ls-scr"]).toEqual(withColour["ls-scr"]);
    expect(without["ls-res"]).toEqual(withColour["ls-res"]);
    expect(without["ls-err"]).toEqual(withColour["ls-err"]);
  });
});

describe("what the section writes, as one line for each row", () => {
  // The digest of the results of seven rows is that of results that say a short stretch is not listed (decision of
  // 2026-12-04, "apyr on 1-5"): the six "steep, fish 6 out and 2 up" rows (one for each bottom) and "drop, low, fish 20
  // out and 1 up". The pictures and the strips of those rows are as they were.
  const bulk: readonly (readonly [string, Over, string])[] = [
    [
      "depth 0.05, rock, low",
      { dep: "0.05", lsB: "rock", lsA: "low", lsfx: "0.06", lsfh: "0.02" },
      "That puts the fish above the surface; lower the height. [shown] | 0 0 340 200 | 5e6cb9b4:138391 | 73add612:15749 | fbf160f5:190",
    ],
    [
      "depth 0.05, drop, steep",
      { dep: "0.05", lsB: "drop", lsA: "steep", lsfx: "0.06", lsfh: "0.02" },
      "That puts the fish above the surface; lower the height. [shown] | 0 0 340 314 | 7a85e838:138925 | 09809f03:1462 | 369ecc9c:187",
    ],
    [
      "depth 0.05, up, low",
      { dep: "0.05", lsB: "up", lsA: "low", lsfx: "0.06", lsfh: "0.02" },
      "That puts the fish above the surface; lower the height. [shown] | 0 0 340 200 | 6f105292:138230 | fea2a303:17872 | 29b71100:187",
    ],
    [
      "depth 1, rock, low",
      { dep: "1", lsB: "rock", lsA: "low", lsfx: "1.2", lsfh: "0.3" },
      " [hidden] | 0 0 340 200 | f25bf83d:138257 | 7967d49a:9505 | 1f1daf69:507",
    ],
    [
      "depth 1, drop, steep",
      { dep: "1", lsB: "drop", lsA: "steep", lsfx: "1.2", lsfh: "0.3" },
      " [hidden] | 0 0 340 314 | 9ef1169f:139029 | 3c9ae11f:1461 | 0264ffbb:356",
    ],
    [
      "depth 1, up, low",
      { dep: "1", lsB: "up", lsA: "low", lsfx: "1.2", lsfh: "0.3" },
      " [hidden] | 0 0 340 200 | 72966298:137963 | 9459a851:13883 | cb024d44:513",
    ],
    [
      "depth 2.5, rock, low",
      { dep: "2.5", lsB: "rock", lsA: "low", lsfx: "3", lsfh: "0.75" },
      " [hidden] | 0 0 340 201 | c46df273:138626 | 6ae504c6:14749 | c1a3ec64:510",
    ],
    [
      "depth 2.5, drop, steep",
      { dep: "2.5", lsB: "drop", lsA: "steep", lsfx: "3", lsfh: "0.75" },
      " [hidden] | 0 0 340 314 | eae3be30:139030 | 2dc9a630:1462 | aeaa9281:354",
    ],
    [
      "depth 2.5, up, low",
      { dep: "2.5", lsB: "up", lsA: "low", lsfx: "3", lsfh: "0.75" },
      " [hidden] | 0 0 340 201 | 73188381:138481 | 5644a56b:16575 | c5213fda:511",
    ],
    [
      "depth 3, rock, low",
      { dep: "3", lsB: "rock", lsA: "low", lsfx: "3.6", lsfh: "0.9" },
      " [hidden] | 0 0 340 200 | 710c81ec:138648 | 0fe19d4d:14818 | f4cfa6d0:510",
    ],
    [
      "depth 3, drop, steep",
      { dep: "3", lsB: "drop", lsA: "steep", lsfx: "3.6", lsfh: "0.9" },
      " [hidden] | 0 0 340 314 | af7f1bcd:139028 | 3f54a6b6:1534 | 22469779:354",
    ],
    [
      "depth 3, up, low",
      { dep: "3", lsB: "up", lsA: "low", lsfx: "3.6", lsfh: "0.9" },
      " [hidden] | 0 0 340 200 | 19364806:138491 | d24e233c:16929 | 292ce3eb:511",
    ],
    [
      "depth 7.3, rock, low",
      { dep: "7.3", lsB: "rock", lsA: "low", lsfx: "8.76", lsfh: "2.19" },
      " [hidden] | 0 0 340 200 | 90892eaa:138699 | be89ce68:15380 | b6cf0be6:519",
    ],
    [
      "depth 7.3, drop, steep",
      { dep: "7.3", lsB: "drop", lsA: "steep", lsfx: "8.76", lsfh: "2.19" },
      " [hidden] | 0 0 340 314 | 3cd8ddea:139028 | 79776e3a:1462 | 09960019:354",
    ],
    [
      "depth 7.3, up, low",
      { dep: "7.3", lsB: "up", lsA: "low", lsfx: "8.76", lsfh: "2.19" },
      " [hidden] | 0 0 340 200 | 473cae56:138522 | 234d9b31:17778 | 37d356da:516",
    ],
    [
      "depth 33.3, rock, low",
      { dep: "33.3", lsB: "rock", lsA: "low", lsfx: "39.96", lsfh: "9.99" },
      " [hidden] | 0 0 340 200 | 322e7f37:138701 | 4dc37118:15381 | 13105a30:525",
    ],
    [
      "depth 33.3, drop, steep",
      { dep: "33.3", lsB: "drop", lsA: "steep", lsfx: "39.96", lsfh: "9.99" },
      " [hidden] | 0 0 340 314 | dccd5c21:139030 | 2c1c04a6:1463 | ef9c3101:356",
    ],
    [
      "depth 33.3, up, low",
      { dep: "33.3", lsB: "up", lsA: "low", lsfx: "39.96", lsfh: "9.99" },
      " [hidden] | 0 0 340 200 | 40c24075:138524 | 42de7f27:17779 | 5b5ca501:522",
    ],
    [
      "depth 100, drop, steep",
      { dep: "100", lsB: "drop", lsA: "steep", lsfx: "120", lsfh: "30" },
      " [hidden] | 0 0 340 314 | 6b02e81a:139031 | 6b5b857f:1463 | 8e8d75af:356",
    ],
    [
      "depth 100, up, low",
      { dep: "100", lsB: "up", lsA: "low", lsfx: "120", lsfh: "30" },
      " [hidden] | 0 0 340 200 | 854e4fab:138525 | c9e41d5a:17779 | d86c8bfb:531",
    ],
    [
      "depth 250, rock, low",
      { dep: "250", lsB: "rock", lsA: "low", lsfx: "300", lsfh: "75" },
      " [hidden] | 0 0 340 200 | 2ab20f37:138703 | 745155dc:15382 | e339d772:541",
    ],
    [
      "depth 250, drop, steep",
      { dep: "250", lsB: "drop", lsA: "steep", lsfx: "300", lsfh: "75" },
      " [hidden] | 0 0 340 314 | 3684b949:139032 | 604b0442:1464 | 9bc03bb5:358",
    ],
    [
      "depth 250, up, low",
      { dep: "250", lsB: "up", lsA: "low", lsfx: "300", lsfh: "75" },
      " [hidden] | 0 0 340 200 | 2dd388a9:138526 | f0958065:17780 | fe043dc5:534",
    ],
    [
      'fish distance "0.5"',
      { lsfx: "0.5" },
      " [hidden] | 0 0 340 201 | 3f268b8d:138495 | 6446e43a:15749 | 6762310a:287",
    ],
    [
      'fish distance "5"',
      { lsfx: "5" },
      " [hidden] | 0 0 340 201 | 462f5a33:138769 | c7d2af70:16155 | 24d1dbea:515",
    ],
    [
      'fish distance "10"',
      { lsfx: "10" },
      " [hidden] | 0 0 340 201 | c2f6fb42:138696 | ec9c2743:15521 | 97e9d507:521",
    ],
    [
      'fish distance "22"',
      { lsfx: "22" },
      " [hidden] | 0 0 340 201 | cd14299d:138829 | 99202f1c:13891 | 9564bd47:522",
    ],
    [
      'fish distance "35"',
      { lsfx: "35" },
      " [hidden] | 0 0 340 201 | a9d116ad:138720 | 985a663e:15933 | 9d104bc1:423",
    ],
    [
      'fish distance "-1e-17"',
      { lsfx: plain("-1e-17") },
      "Enter a fish distance from 0 to 50.0 m (5 × the depth). [shown] | 0 0 340 201 | 0b914826:138391 | 6446e43a:15749 | b95c3cba:189",
    ],
    [
      'fish distance ""',
      { lsfx: "" },
      "Enter a fish distance from 0 to 50.0 m (5 × the depth). [shown] | 0 0 340 201 | 0b914826:138391 | 6446e43a:15749 | b95c3cba:189",
    ],
    [
      'fish distance " "',
      { lsfx: " " },
      "Enter a fish distance from 0 to 50.0 m (5 × the depth). [shown] | 0 0 340 201 | 0b914826:138391 | 6446e43a:15749 | b95c3cba:189",
    ],
    [
      'fish distance "10"',
      { lsfx: "10" },
      " [hidden] | 0 0 340 201 | c2f6fb42:138696 | ec9c2743:15521 | 97e9d507:521",
    ],
    // A field takes plain decimals only: the earlier page read "1e1" as 10 and "0x10" as 16.
    [
      'fish distance "1e1" is no number',
      { lsfx: "1e1" },
      "Enter a fish distance from 0 to 50.0 m (5 × the depth). [shown] | 0 0 340 201 | 0b914826:138391 | 6446e43a:15749 | b95c3cba:189",
    ],
    [
      'fish distance "12,5"',
      { lsfx: "12,5" },
      " [hidden] | 0 0 340 201 | b707e430:138704 | 7a6acd0e:15380 | d03fbfc0:521",
    ],
    [
      'fish distance "Infinity"',
      { lsfx: "Infinity" },
      "Enter a fish distance from 0 to 50.0 m (5 × the depth). [shown] | 0 0 340 201 | 0b914826:138391 | 6446e43a:15749 | b95c3cba:189",
    ],
    [
      'fish distance "16"',
      { lsfx: "16" },
      " [hidden] | 0 0 340 201 | b750cf74:138742 | 7ab28954:16165 | 2ec48780:522",
    ],
    [
      'fish distance "0x10" is no number',
      { lsfx: "0x10" },
      "Enter a fish distance from 0 to 50.0 m (5 × the depth). [shown] | 0 0 340 201 | 0b914826:138391 | 6446e43a:15749 | b95c3cba:189",
    ],
    [
      'fish height "0.5"',
      { lsfh: "0.5" },
      " [hidden] | 0 0 340 201 | b4a1c4e9:138757 | 70fd64ea:15802 | 4a16ac1f:522",
    ],
    [
      'fish height "9"',
      { lsfh: "9" },
      " [hidden] | 0 0 340 201 | b651ba6d:138494 | 6446e43a:15749 | 6762310a:287",
    ],
    [
      'fish height "9.4"',
      { lsfh: "9.4" },
      " [hidden] | 0 0 340 201 | cd160600:138494 | 6446e43a:15749 | 6762310a:287",
    ],
    [
      'fish height "9.49"',
      { lsfh: "9.49" },
      " [hidden] | 0 0 340 201 | 758ddfdf:138494 | 6446e43a:15749 | 6762310a:287",
    ],
    [
      'fish height "9.495999999999999"',
      { lsfh: "9.495999999999999" },
      " [hidden] | 0 0 340 201 | b872c7c4:138494 | 6446e43a:15749 | 6762310a:287",
    ],
    [
      'fish height "9.5"',
      { lsfh: "9.5" },
      "That puts the fish above the surface; lower the height. [shown] | 0 0 340 201 | 0b914826:138391 | 6446e43a:15749 | b95c3cba:189",
    ],
    [
      'fish height "10"',
      { lsfh: "10" },
      "That puts the fish above the surface; lower the height. [shown] | 0 0 340 201 | 0b914826:138391 | 6446e43a:15749 | b95c3cba:189",
    ],
    [
      'fish height "-0"',
      { lsfh: "-0" },
      " [hidden] | 0 0 340 201 | d28abbb6:138755 | 88476ac2:15946 | eb31df06:523",
    ],
    [
      'fish height ""',
      { lsfh: "" },
      "Enter a height of 0 m or more. [shown] | 0 0 340 201 | 0b914826:138391 | 6446e43a:15749 | b95c3cba:189",
    ],
    [
      'fish height "1e-9"',
      { lsfh: plain("1e-9") },
      " [hidden] | 0 0 340 201 | d28abbb6:138755 | 88476ac2:15946 | eb31df06:523",
    ],
    [
      'fish height "1e-9" typed as an exponent is no number',
      { lsfh: "1e-9" },
      "Enter a height of 0 m or more. [shown] | 0 0 340 201 | 0b914826:138391 | 6446e43a:15749 | b95c3cba:189",
    ],
    [
      "fish at the edge of the range, depth 8, distance 40",
      { dep: "8", lsfx: "40", lsfh: "0" },
      " [hidden] | 0 0 340 200 | 89fc0435:138495 | 9661da4d:15749 | 797f49dd:358",
    ],
    [
      "fish at the edge of the range, depth 8, distance 40.00000000000001",
      { dep: "8", lsfx: "40.00000000000001", lsfh: "0" },
      "Enter a fish distance from 0 to 40.0 m (5 × the depth). [shown] | 0 0 340 200 | ad518657:138390 | 9661da4d:15749 | 133cd583:189",
    ],
    [
      "fish at the edge of the range, depth 33.3, distance 166.5",
      { dep: "33.3", lsfx: "166.5", lsfh: "0" },
      " [hidden] | 0 0 340 200 | 4009bbd5:138497 | a0fb459d:15750 | 7528d4de:361",
    ],
    [
      "fish at the edge of the range, depth 33.3, distance 166.50000000000003",
      { dep: "33.3", lsfx: "166.50000000000003", lsfh: "0" },
      "Enter a fish distance from 0 to 166.5 m (5 × the depth). [shown] | 0 0 340 200 | f92272d1:138392 | a0fb459d:15750 | 1333e9c9:191",
    ],
    [
      "fish at the edge of the range, depth 0.4, distance 2",
      { dep: "0.4", lsfx: "2", lsfh: "0" },
      " [hidden] | 0 0 340 200 | 974e1823:138718 | 6ed0a6fb:15723 | 75fed036:491",
    ],
    [
      "flat, low, fish 20 out and 1 up",
      { lsB: "flat", lsA: "low", lsfx: "20", lsfh: "1" },
      " [hidden] | 0 0 340 201 | 89c191c2:138648 | 8a1c7dff:17724 | d6685257:518",
    ],
    [
      "flat, low, fish 30 out and 0 up",
      { lsB: "flat", lsA: "low", lsfx: "30", lsfh: "0" },
      " [hidden] | 0 0 340 201 | 09dad754:138652 | 6f568685:17724 | 3276a45d:520",
    ],
    [
      "flat, low, fish 6 out and 2 up",
      { lsB: "flat", lsA: "low", lsfx: "6", lsfh: "2" },
      " [hidden] | 0 0 340 201 | 83fd8bc4:138635 | a0fb0f8d:18422 | e76e80d1:512",
    ],
    [
      "flat, low, fish 45 out and 6 up",
      { lsB: "flat", lsA: "low", lsfx: "45", lsfh: "6" },
      " [hidden] | 0 0 340 201 | 3bbefdb3:138369 | 1cb4eee9:17944 | 3e37789e:284",
    ],
    [
      "flat, steep, fish 20 out and 1 up",
      { lsB: "flat", lsA: "steep", lsfx: "20", lsfh: "1" },
      " [hidden] | 0 0 340 201 | 8d676949:139030 | ecab586f:1462 | 47103a81:354",
    ],
    [
      "flat, steep, fish 30 out and 0 up",
      { lsB: "flat", lsA: "steep", lsfx: "30", lsfh: "0" },
      " [hidden] | 0 0 340 201 | 56108944:139030 | ecab586f:1462 | 47103a81:354",
    ],
    [
      "flat, steep, fish 6 out and 2 up",
      { lsB: "flat", lsA: "steep", lsfx: "6", lsfh: "2" },
      " [hidden] | 0 0 340 201 | acf49336:139251 | d5cf39d5:1935 | b447be27:531",
    ],
    [
      "flat, steep, fish 45 out and 6 up",
      { lsB: "flat", lsA: "steep", lsfx: "45", lsfh: "6" },
      " [hidden] | 0 0 340 201 | 6438bfca:139029 | ecab586f:1462 | 47103a81:354",
    ],
    [
      "rock, low, fish 20 out and 1 up",
      { lsB: "rock", lsA: "low", lsfx: "20", lsfh: "1" },
      " [hidden] | 0 0 340 201 | 7c012773:138734 | 1d84c1b6:16238 | bff83e1b:523",
    ],
    [
      "rock, low, fish 30 out and 0 up",
      { lsB: "rock", lsA: "low", lsfx: "30", lsfh: "0" },
      " [hidden] | 0 0 340 201 | adfb9137:138778 | 7621b232:15529 | 3a4890a3:523",
    ],
    [
      "rock, low, fish 6 out and 2 up",
      { lsB: "rock", lsA: "low", lsfx: "6", lsfh: "2" },
      " [hidden] | 0 0 340 201 | a760f331:138761 | f54765e2:16227 | c5f9f9e5:515",
    ],
    [
      "rock, low, fish 45 out and 6 up",
      { lsB: "rock", lsA: "low", lsfx: "45", lsfh: "6" },
      " [hidden] | 0 0 340 201 | 12c5a0aa:138495 | 6446e43a:15749 | 6762310a:287",
    ],
    [
      "rock, steep, fish 20 out and 1 up",
      { lsB: "rock", lsA: "steep", lsfx: "20", lsfh: "1" },
      " [hidden] | 0 0 340 201 | e518039c:139030 | ecab586f:1462 | 47103a81:354",
    ],
    [
      "rock, steep, fish 30 out and 0 up",
      { lsB: "rock", lsA: "steep", lsfx: "30", lsfh: "0" },
      " [hidden] | 0 0 340 201 | 34ab394d:139030 | ecab586f:1462 | 47103a81:354",
    ],
    [
      "rock, steep, fish 6 out and 2 up",
      { lsB: "rock", lsA: "steep", lsfx: "6", lsfh: "2" },
      " [hidden] | 0 0 340 201 | 3b91556d:139251 | d5cf39d5:1935 | b447be27:531",
    ],
    [
      "rock, steep, fish 45 out and 6 up",
      { lsB: "rock", lsA: "steep", lsfx: "45", lsfh: "6" },
      " [hidden] | 0 0 340 201 | 76a0399d:139029 | ecab586f:1462 | 47103a81:354",
    ],
    [
      "up, low, fish 20 out and 1 up",
      { lsB: "up", lsA: "low", lsfx: "20", lsfh: "1" },
      " [hidden] | 0 0 340 201 | b3eeed9a:138597 | da486e4a:17866 | f0d104fd:518",
    ],
    [
      "up, low, fish 30 out and 0 up",
      { lsB: "up", lsA: "low", lsfx: "30", lsfh: "0" },
      " [hidden] | 0 0 340 201 | 524d6e89:138599 | 65afc71f:17864 | dfa50ca2:520",
    ],
    [
      "up, low, fish 6 out and 2 up",
      { lsB: "up", lsA: "low", lsfx: "6", lsfh: "2" },
      " [hidden] | 0 0 340 201 | fdaaf352:138600 | 6f12bfcf:18350 | d43aed67:512",
    ],
    [
      "up, low, fish 45 out and 6 up",
      { lsB: "up", lsA: "low", lsfx: "45", lsfh: "6" },
      "That puts the fish above the surface; lower the height. [shown] | 0 0 340 201 | 75075d65:138230 | e1cd5c6f:17872 | 084982c8:186",
    ],
    [
      "up, steep, fish 20 out and 1 up",
      { lsB: "up", lsA: "steep", lsfx: "20", lsfh: "1" },
      " [hidden] | 0 0 340 201 | 3511432c:139030 | ecab586f:1462 | 47103a81:354",
    ],
    [
      "up, steep, fish 30 out and 0 up",
      { lsB: "up", lsA: "steep", lsfx: "30", lsfh: "0" },
      " [hidden] | 0 0 340 201 | 9db24df3:139030 | ecab586f:1462 | 47103a81:354",
    ],
    [
      "up, steep, fish 6 out and 2 up",
      { lsB: "up", lsA: "steep", lsfx: "6", lsfh: "2" },
      " [hidden] | 0 0 340 201 | 695a9bc7:139251 | d5cf39d5:1935 | b447be27:531",
    ],
    [
      "up, steep, fish 45 out and 6 up",
      { lsB: "up", lsA: "steep", lsfx: "45", lsfh: "6" },
      "That puts the fish above the surface; lower the height. [shown] | 0 0 340 201 | 17741a77:138925 | ecab586f:1462 | 50865e4b:186",
    ],
    [
      "down, low, fish 20 out and 1 up",
      { lsB: "down", lsA: "low", lsfx: "20", lsfh: "1" },
      " [hidden] | 0 0 340 298 | e7e7fddc:138816 | 92b55dc0:16017 | 29a3b46d:518",
    ],
    [
      "down, low, fish 30 out and 0 up",
      { lsB: "down", lsA: "low", lsfx: "30", lsfh: "0" },
      " [hidden] | 0 0 340 298 | e8e159bb:138784 | ea295641:16796 | 51809c01:520",
    ],
    [
      "down, low, fish 6 out and 2 up",
      { lsB: "down", lsA: "low", lsfx: "6", lsfh: "2" },
      " [hidden] | 0 0 340 298 | e7ffeefa:138707 | 204a7c60:18417 | 9bb6c0eb:512",
    ],
    [
      "down, low, fish 45 out and 6 up",
      { lsB: "down", lsA: "low", lsfx: "45", lsfh: "6" },
      " [hidden] | 0 0 340 298 | 34e264c2:138666 | 42868ccf:18125 | 38a920ce:420",
    ],
    [
      "down, steep, fish 20 out and 1 up",
      { lsB: "down", lsA: "steep", lsfx: "20", lsfh: "1" },
      " [hidden] | 0 0 340 298 | cb68a2cc:139030 | ecab586f:1462 | 47103a81:354",
    ],
    [
      "down, steep, fish 30 out and 0 up",
      { lsB: "down", lsA: "steep", lsfx: "30", lsfh: "0" },
      " [hidden] | 0 0 340 298 | 3f4e1dc5:139030 | ecab586f:1462 | 47103a81:354",
    ],
    [
      "down, steep, fish 6 out and 2 up",
      { lsB: "down", lsA: "steep", lsfx: "6", lsfh: "2" },
      " [hidden] | 0 0 340 298 | c41a46ff:139251 | d5cf39d5:1935 | b447be27:531",
    ],
    [
      "down, steep, fish 45 out and 6 up",
      { lsB: "down", lsA: "steep", lsfx: "45", lsfh: "6" },
      " [hidden] | 0 0 340 298 | d08818b1:139030 | ecab586f:1462 | 47103a81:354",
    ],
    [
      "drop, low, fish 20 out and 1 up",
      { lsB: "drop", lsA: "low", lsfx: "20", lsfh: "1" },
      " [hidden] | 0 0 340 314 | 9995aa85:139197 | 7c85ac8c:9489 | c34c7e2d:557",
    ],
    [
      "drop, low, fish 30 out and 0 up",
      { lsB: "drop", lsA: "low", lsfx: "30", lsfh: "0" },
      " [hidden] | 0 0 340 314 | 0a6b26ab:138881 | 2ed45958:10347 | 14234ca7:287",
    ],
    [
      "drop, low, fish 6 out and 2 up",
      { lsB: "drop", lsA: "low", lsfx: "6", lsfh: "2" },
      " [hidden] | 0 0 340 314 | 49075246:139146 | 918004fc:10825 | 15e64b80:515",
    ],
    [
      "drop, low, fish 45 out and 6 up",
      { lsB: "drop", lsA: "low", lsfx: "45", lsfh: "6" },
      " [hidden] | 0 0 340 314 | 41f19393:139105 | 1d027de2:10531 | e2448997:423",
    ],
    [
      "drop, steep, fish 20 out and 1 up",
      { lsB: "drop", lsA: "steep", lsfx: "20", lsfh: "1" },
      " [hidden] | 0 0 340 314 | add06771:139030 | ecab586f:1462 | 47103a81:354",
    ],
    [
      "drop, steep, fish 30 out and 0 up",
      { lsB: "drop", lsA: "steep", lsfx: "30", lsfh: "0" },
      " [hidden] | 0 0 340 314 | 60bc21e0:139030 | ecab586f:1462 | 47103a81:354",
    ],
    [
      "drop, steep, fish 6 out and 2 up",
      { lsB: "drop", lsA: "steep", lsfx: "6", lsfh: "2" },
      " [hidden] | 0 0 340 314 | 243b83ee:139251 | d5cf39d5:1935 | b447be27:531",
    ],
    [
      "drop, steep, fish 45 out and 6 up",
      { lsB: "drop", lsA: "steep", lsfx: "45", lsfh: "6" },
      " [hidden] | 0 0 340 314 | a386bfcd:139030 | ecab586f:1462 | 47103a81:354",
    ],
    [
      "wave, low, fish 20 out and 1 up",
      { lsB: "wave", lsA: "low", lsfx: "20", lsfh: "1" },
      " [hidden] | 0 0 340 223 | a6638725:139067 | b4840700:11002 | 4dcbeca1:567",
    ],
    [
      "wave, low, fish 30 out and 0 up",
      { lsB: "wave", lsA: "low", lsfx: "30", lsfh: "0" },
      " [hidden] | 0 0 340 223 | 3db7b5ef:139053 | fd1a80a4:11511 | 9b022262:544",
    ],
    [
      "wave, low, fish 6 out and 2 up",
      { lsB: "wave", lsA: "low", lsfx: "6", lsfh: "2" },
      " [hidden] | 0 0 340 223 | c9c18550:139072 | 867d7e4e:11571 | 5048f51b:560",
    ],
    [
      "wave, low, fish 45 out and 6 up",
      { lsB: "wave", lsA: "low", lsfx: "45", lsfh: "6" },
      " [hidden] | 0 0 340 223 | 0e9f588d:138816 | d9d33a45:10811 | 103ee4d9:332",
    ],
    [
      "wave, steep, fish 20 out and 1 up",
      { lsB: "wave", lsA: "steep", lsfx: "20", lsfh: "1" },
      " [hidden] | 0 0 340 223 | 639fc264:139033 | 127f068f:1394 | f846d489:354",
    ],
    [
      "wave, steep, fish 30 out and 0 up",
      { lsB: "wave", lsA: "steep", lsfx: "30", lsfh: "0" },
      " [hidden] | 0 0 340 223 | b8b833ef:139033 | 127f068f:1394 | f846d489:354",
    ],
    [
      "wave, steep, fish 6 out and 2 up",
      { lsB: "wave", lsA: "steep", lsfx: "6", lsfh: "2" },
      " [hidden] | 0 0 340 223 | 35bf3c6d:139256 | 4ba94791:1938 | 8ed4d184:531",
    ],
    [
      "wave, steep, fish 45 out and 6 up",
      { lsB: "wave", lsA: "steep", lsfx: "45", lsfh: "6" },
      " [hidden] | 0 0 340 223 | c13ad2a6:139032 | 127f068f:1394 | f846d489:354",
    ],
    [
      "sv-SE, wave, steep, 20, 1",
      { locale: "sv-SE", lsB: "wave", lsA: "steep", lsfx: "20", lsfh: "1" },
      " [hidden] | 0 0 340 223 | 362518c6:139033 | 57910541:1394 | 585295cb:354",
    ],
    [
      "sv-SE, drop, low, 30, 0",
      { locale: "sv-SE", lsB: "drop", lsA: "low", lsfx: "30", lsfh: "0" },
      " [hidden] | 0 0 340 314 | cfd554d9:138881 | c00b21f2:10347 | ce141edb:287",
    ],
    [
      'depth "-1"',
      { dep: "-1" },
      "Fix the depth in Settings. [shown] | 0 0 340 220 | 811c9dc5:0 | 811c9dc5:0 | 811c9dc5:0",
    ],
    [
      'depth ""',
      { dep: "" },
      "Fix the depth in Settings. [shown] | 0 0 340 220 | 811c9dc5:0 | 811c9dc5:0 | 811c9dc5:0",
    ],
    [
      'depth "1e-320"',
      { dep: plain("1e-320") },
      // Was "0 0 340 Infinity"; then drawn with a height worked out from the ratio of the depth and the width.
      // Since 2026-12-06 a depth under 1 micrometre is refused, like any depth that fails.
      "Fix the depth in Settings. [shown] | 0 0 340 220 | 811c9dc5:0 | 811c9dc5:0 | 811c9dc5:0",
    ],
    [
      "empty bottom",
      { lsB: "", lsA: "" },
      " [hidden] | 0 0 340 201 | 657f5483:138574 | 4a95d54c:17575 | 76e5dc16:518",
    ],
    [
      "steep in capitals",
      { lsA: "STEEP" },
      " [hidden] | 0 0 340 201 | bf0ba12c:138700 | fc160e3d:15380 | e1b2fcd0:521",
    ],
    [
      "theme colour #123456",
      { s4: "#123456" },
      " [hidden] | 0 0 340 201 | fb752bcc:138700 | fc160e3d:15380 | e1b2fcd0:521",
    ],
    // The picture of this row was digest 469a55c6:135109 while it wrote `fill=""` and `stroke=""` for the lit parts; it now
    // writes `currentcolor` there (the strip and the results are as they were).
    [
      "theme colour empty",
      { s4: "" },
      " [hidden] | 0 0 340 201 | 02bd7636:141265 | fc160e3d:15380 | e1b2fcd0:521",
    ],
    [
      "theme colour in the steep beam",
      { s4: "#123456", lsA: "steep" },
      " [hidden] | 0 0 340 201 | 7526c7fb:139029 | ecab586f:1462 | 47103a81:354",
    ],
    // Rows added after a mutation round: each is an input some changed copy of the module did not tell apart.
    // Depths under 0.01 m, at which the tolerance eps = 0.004 * H + 1e-6 of the classes (the 1e-6, the sign
    // and the 0.004) changes the class of a point of the wave bottom, and so the picture. The fish is lost at
    // these depths (the page's own messages); the results read 0.00 m throughout.
    [
      "depth 0.00001, wave, low beam",
      { dep: "0.00001", lsB: "wave", lsA: "low" },
      "Enter a fish distance from 0 to 0.00 m (5 × the depth). [shown] | 0 0 340 223 | 3a14cc23:138684 | bc6aafe6:10811 | e4665112:235",
    ],
    [
      "depth 0.00015, wave, low beam",
      { dep: "0.00015", lsB: "wave", lsA: "low" },
      "Enter a fish distance from 0 to 0.00 m (5 × the depth). [shown] | 0 0 340 223 | 58c82c78:138712 | bc6aafe6:10811 | e4665112:235",
    ],
    [
      "depth 0.001, wave, low beam, fish 0.005 m out and 9.4 m up",
      { dep: "0.001", lsB: "wave", lsA: "low", lsfx: "0.005", lsfh: "9.4" },
      "That puts the fish above the surface; lower the height. [shown] | 0 0 340 223 | c6e1ca27:138712 | 729a6a93:10811 | e4665112:235",
    ],
    // A depth at which the scale of the picture, (W - 2 * pad) / Xw, and its reciprocal form differ in the last
    // digit and a coordinate of the picture lands on the other side of a rounding to one decimal.
    [
      "depth 18.6, flat, low beam, fish 9.3 m out and 3.7 m up",
      { dep: "18.6", lsB: "flat", lsA: "low", lsfx: "9.3", lsfh: "3.7" },
      " [hidden] | 0 0 340 200 | 58f9d3d2:138631 | f9501c43:18348 | 7a95eaa5:493",
    ],
    // A depth at which the half-length of the fish times the scale, fish.a * sc, differs from its reciprocal form in
    // a coordinate of the fish ellipse.
    [
      "depth 6.4, wave, low beam, fish 7.7 m out and 1.9 m up",
      { dep: "6.4", lsB: "wave", lsA: "low", lsfx: "7.7", lsfh: "1.9" },
      " [hidden] | 0 0 340 223 | c6f54419:138986 | a56b224a:11073 | ca7e50cc:565",
    ],
    [
      "fish touching the transducer, steep beam",
      { dep: "11", lsB: "flat", lsA: "steep", lsfx: "0", lsfh: "10.4192" },
      " [hidden] | 0 0 340 200 | f97ddbe2:139027 | 3f52716a:1462 | 30317aa8:284",
    ],
    [
      "fish just under the surface, 0.5 m out, height 9.4",
      { lsB: "flat", lsA: "low", lsfx: "0.5", lsfh: "9.4" },
      " [hidden] | 0 0 340 201 | 66954251:136556 | 6b68a597:962 | bbac180a:433",
    ],
    [
      "steep beam, fish at 7 m, rock",
      { lsB: "rock", lsA: "steep", lsfx: "7", lsfh: "1" },
      " [hidden] | 0 0 340 201 | 81c64eab:139029 | ecab586f:1462 | d21b695b:284",
    ],
    [
      "steep beam, fish 5.8 m out, 1 m up",
      { lsB: "flat", lsA: "steep", lsfx: "5.8", lsfh: "1" },
      " [hidden] | 0 0 340 201 | 7f84ec0a:139279 | 7576e245:1650 | 1b15aca9:490",
    ],
    [
      "rock, low, fish on the step of the rock, 22.2 out",
      { lsB: "rock", lsA: "low", lsfx: "22.2", lsfh: "0" },
      " [hidden] | 0 0 340 201 | eed2752a:138796 | 6790c14b:15246 | 853905ec:518",
    ],
    [
      "rock, low, fish 22.6 out",
      { lsB: "rock", lsA: "low", lsfx: "22.6", lsfh: "0" },
      " [hidden] | 0 0 340 201 | a96e83db:138796 | 0fa754a3:15390 | 66f06d63:518",
    ],
    [
      "drop, low, fish on the step, 22.6 out",
      { lsB: "drop", lsA: "low", lsfx: "22.6", lsfh: "0" },
      " [hidden] | 0 0 340 314 | d766af84:138881 | 2ed45958:10347 | 14234ca7:287",
    ],
    [
      "up, low, fish on the slope, 21.5 out",
      { lsB: "up", lsA: "low", lsfx: "21.5", lsfh: "6" },
      " [hidden] | 0 0 340 201 | fd40daa3:138771 | 69cf5dd0:14337 | 5851d60a:519",
    ],
    [
      "wave, low, fish at the end of the range, 49.99 out",
      { lsB: "wave", lsA: "low", lsfx: "49.99", lsfh: "0" },
      " [hidden] | 0 0 340 223 | dae7f76c:138817 | d9d33a45:10811 | 60d2f585:403",
    ],
    [
      "wave, low, fish 49.5 out, 3 up",
      { lsB: "wave", lsA: "low", lsfx: "49.5", lsfh: "3" },
      " [hidden] | 0 0 340 223 | 85d05f40:139039 | 0bd5a780:10995 | 5bfa94e2:468",
    ],
    [
      "rock, low, fish 20 out, 0.5 up",
      { lsB: "rock", lsA: "low", lsfx: "20", lsfh: "0.5" },
      " [hidden] | 0 0 340 201 | c4cc0886:138728 | 5df6e6a0:16238 | 539961e2:524",
    ],
    [
      "up, low, fish 45 out, 0.5 up",
      { lsB: "up", lsA: "low", lsfx: "45", lsfh: "0.5" },
      " [hidden] | 0 0 340 201 | bb90450d:138554 | 1b4cc30e:18219 | 62276242:495",
    ],
    // Review round 2: the order of the arithmetic of the printed coordinates. A search over typed depths (two
    // decimals, 0.01 to 200) on every bottom and both beams, and typed fish distances and heights, wrote the
    // expression of every coordinate in every order of its operations (scale `(W - 2 * pad) / Xw` and `sc * 2.5`
    // written into the product, factors in each order, `a / b` as `a * (1 / b)` and the like, the sum
    // `top + z * sz + 22` in each grouping) and kept each typed view in which some order prints a different digit
    // or a different height; these rows are the fewest views that tell apart every such order. Each expected
    // value was printed by the legacy lines, and, for the first two (the review's own), also by the legacy lines
    // with the order changed: `cy` as `top + fish.z * sc * DEPTH_STRETCH` prints 5a420046 for the first and
    // `cx` as `pad + (fish.x * (W - 2 * pad)) / Xw` prints 88e30a1c for the second.
    [
      "depth 5.76, up, low beam, fish 24.5 m out and 0 m up",
      { dep: "5.76", lsB: "up", lsA: "low", lsfx: "24.5", lsfh: "0" },
      " [hidden] | 0 0 340 201 | ecd40f35:138698 | 360442ff:15890 | 905d9b01:520",
    ],
    [
      "depth 8.64, flat, low beam, fish 4.3 m out and 1 m up",
      { dep: "8.64", lsB: "flat", lsA: "low", lsfx: "4.3", lsfh: "1" },
      " [hidden] | 0 0 340 200 | b2ad33ef:138610 | 9f1ee6e6:18489 | 692711b5:490",
    ],
    [
      "depth 0.64, flat, low beam, fish 0 m out and 0 m up",
      { dep: "0.64", lsB: "flat", lsA: "low", lsfx: "0", lsfh: "0" },
      " [hidden] | 0 0 340 200 | cd20a7a1:138467 | 5310dc4e:18788 | c5feed78:496",
    ],
    [
      "depth 0.72, flat, low beam, fish 0.4 m out and 0.09 m up",
      { dep: "0.72", lsB: "flat", lsA: "low", lsfx: "0.4", lsfh: "0.09" },
      " [hidden] | 0 0 340 201 | cddf9a42:137875 | 9a3261f2:15811 | 93468815:492",
    ],
    [
      "depth 1.92, flat, low beam, fish 0 m out and 0 m up",
      { dep: "1.92", lsB: "flat", lsA: "low", lsfx: "0", lsfh: "0" },
      " [hidden] | 0 0 340 200 | ed497a93:138368 | 06852fd7:17943 | fa9219df:283",
    ],
    [
      "depth 1.36, flat, low beam, fish 0.7 m out and 0.13 m up",
      { dep: "1.36", lsB: "flat", lsA: "low", lsfx: "0.7", lsfh: "0.13" },
      " [hidden] | 0 0 340 200 | e03daffa:138731 | 0a439b4c:18363 | 4f49db56:491",
    ],
    [
      "depth 1.04, flat, low beam, fish 0.5 m out and 0.37 m up",
      { dep: "1.04", lsB: "flat", lsA: "low", lsfx: "0.5", lsfh: "0.37" },
      " [hidden] | 0 0 340 200 | c8782407:137861 | cad687bc:14878 | 0e1120d2:491",
    ],
    [
      "depth 1.28, flat, low beam, fish 0 m out and 0 m up",
      { dep: "1.28", lsB: "flat", lsA: "low", lsfx: "0", lsfh: "0" },
      " [hidden] | 0 0 340 200 | 072f22c1:138368 | 31c568e2:17943 | 21f6e6fa:284",
    ],
    [
      "depth 1.6, drop, steep beam, fish 7.9 m out and 1.4 m up",
      { dep: "1.6", lsB: "drop", lsA: "steep", lsfx: "7.9", lsfh: "1.4" },
      " [hidden] | 0 0 340 314 | 33a47edf:139030 | 513adf02:1461 | 65677a39:354",
    ],
    [
      "depth 0.13, up, low beam, fish 12 m out and 3 m up",
      { dep: "0.13", lsB: "up", lsA: "low", lsfx: "12", lsfh: "3" },
      "Enter a fish distance from 0 to 0.65 m (5 × the depth). [shown] | 0 0 340 200 | 45bf6b51:138230 | 84513b7f:17872 | 3ceaeb53:187",
    ],
    [
      "depth 0.24, down, low beam, fish 1.1 m out and 0.01 m up",
      { dep: "0.24", lsB: "down", lsA: "low", lsfx: "1.1", lsfh: "0.01" },
      " [hidden] | 0 0 340 298 | 2d54ae7a:138771 | ecacfb06:15512 | 13b10146:493",
    ],
    [
      "depth 0.48, down, low beam, fish 2.3 m out and 0.1 m up",
      { dep: "0.48", lsB: "down", lsA: "low", lsfx: "2.3", lsfh: "0.1" },
      " [hidden] | 0 0 340 298 | 9a33d8f4:138667 | ce3ee890:18218 | 4bbbf22e:419",
    ],
    [
      "depth 3.52, rock, steep beam, fish 16 m out and 2 m up",
      { dep: "3.52", lsB: "rock", lsA: "steep", lsfx: "16", lsfh: "2" },
      " [hidden] | 0 0 340 200 | 3ecdf3b2:139028 | 429ea0ea:1534 | 93f701a1:354",
    ],
    [
      "depth 0.32, drop, low beam, fish 1.5 m out and 0.2 m up",
      { dep: "0.32", lsB: "drop", lsA: "low", lsfx: "1.5", lsfh: "0.2" },
      " [hidden] | 0 0 340 314 | d4d1bb41:139038 | d3068a95:13152 | 913f6578:420",
    ],
    [
      "depth 43.2, wave, low beam, fish 14.5 m out and 1.8 m up",
      { dep: "43.2", lsB: "wave", lsA: "low", lsfx: "14.5", lsfh: "1.8" },
      " [hidden] | 0 0 340 223 | 4437fb62:138817 | 09fbd7e7:10812 | cd62f7f9:342",
    ],
    [
      "depth 0.88, drop, low beam, fish 4.2 m out and 0.11 m up",
      { dep: "0.88", lsB: "drop", lsA: "low", lsfx: "4.2", lsfh: "0.11" },
      " [hidden] | 0 0 340 314 | b35b5a3f:139106 | 30fadaf1:10584 | 7e03ee30:418",
    ],
    // The surface limit of the fish, `fishZ > fl * 0.2`, with `fl = 0.12 * H` written `(H * 12) / 100` and the like (the
    // review's depth 186.25 and height 176.863): the heights at which the limit is hit to the last bit have three
    // decimals; no height of one or two decimals does, for any depth of two decimals.
    [
      "depth 186.25, flat, low beam, fish 0 m out and 176.863 m up",
      { dep: "186.25", lsB: "flat", lsA: "low", lsfx: "0", lsfh: "176.863" },
      " [hidden] | 0 0 340 200 | b4ef85bf:138369 | 1e7eca42:17945 | ba65f500:287",
    ],
    [
      "depth 133.75, flat, low beam, fish 0 m out and 127.009 m up",
      { dep: "133.75", lsB: "flat", lsA: "low", lsfx: "0", lsfh: "127.009" },
      "That puts the fish above the surface; lower the height. [shown] | 0 0 340 200 | 54237877:138267 | 94097c78:17945 | b0cce987:188",
    ],
    // Depths so large that the earlier page's arithmetic overflows (legacy defect 3). The page accepts a depth up to
    // 12,000 m; these rows were a picture ("0 0 340 NaN" and the like) and are now the message.
    [
      'depth "1e154"',
      { dep: plain("1e154") },
      "Fix the depth in Settings. [shown] | 0 0 340 220 | 811c9dc5:0 | 811c9dc5:0 | 811c9dc5:0",
    ],
    [
      'depth "1e155"',
      { dep: plain("1e155") },
      "Fix the depth in Settings. [shown] | 0 0 340 220 | 811c9dc5:0 | 811c9dc5:0 | 811c9dc5:0",
    ],
    [
      'depth "1e300"',
      { dep: plain("1e300") },
      "Fix the depth in Settings. [shown] | 0 0 340 220 | 811c9dc5:0 | 811c9dc5:0 | 811c9dc5:0",
    ],
    [
      'depth "1e308"',
      { dep: plain("1e308") },
      "Fix the depth in Settings. [shown] | 0 0 340 220 | 811c9dc5:0 | 811c9dc5:0 | 811c9dc5:0",
    ],
    // The forms of the range and the width of the picture, `5 * H` (the page writes both as `5 * H`). At depth 0.59
    // the range is 2.9499999999999997, which the strip's caption writes as 2.9; `H * 50 / 10`, `H * 25 / 5`,
    // `H * 100 / 20` and `H * 1000 / 200` are 2.95 and the caption reads 3.0.
    [
      "depth 0.59, flat, low beam, fish 1 m out and 0.1 m up",
      { dep: "0.59", lsB: "flat", lsA: "low", lsfx: "1", lsfh: "0.1" },
      " [hidden] | 0 0 340 200 | d693f7c2:138452 | 16f908cb:4486 | 3ac1e5d3:492",
    ],
    // At 2e307 the page's `5 * H` is 1e308 and `H * 10 / 2` overflows to Infinity on the way. At 5e-324, the least
    // number there is, `5 * H` is 5 steps and `H * 0.5 * 10`, `H * 2.5 * 2` and `H * 1.25 * 4` round on the way;
    // that depth is now refused before the view draws.
    [
      'depth "2e307"',
      { dep: plain("2e307") },
      "Fix the depth in Settings. [shown] | 0 0 340 220 | 811c9dc5:0 | 811c9dc5:0 | 811c9dc5:0",
    ],
    [
      'depth "5e-324"',
      { dep: plain("5e-324") },
      "Fix the depth in Settings. [shown] | 0 0 340 220 | 811c9dc5:0 | 811c9dc5:0 | 811c9dc5:0",
    ],
  ];

  it.each(bulk)("%s", (_label, over, expected) => {
    expect(gist(viewOf(over))).toBe(gistNow(expected));
  });
});

describe("what the view leaves alone", () => {
  it("writes the five elements of KEYS whatever the fish and whether the depth passes or fails", () => {
    for (const over of [
      {},
      { lsfx: "abc" },
      { lsfh: "-1" },
      { lsB: "drop", lsA: "steep" },
      { dep: "0" },
      { dep: "-3" },
      { dep: "" },
      { dep: "x" },
    ]) {
      expect(Object.keys(viewOf(over)).sort()).toEqual([...KEYS].sort());
    }
  });

  // The shell gives a field as `num` reads it (a number or NaN). The view is not told anything else, but a
  // field that is not a finite number is no number to it, as in the earlier page's `num` (line 11): the
  // view is the one of a field that holds NaN, whose messages and pictures the rows above pin.
  const noDistance = "Enter a fish distance from 0 to 50.0 m (5 × the depth).";
  const noHeight = "Enter a height of 0 m or more.";
  it.each([
    ["a distance given as a text", { lsfx: "12", lsfh: 3 }, { lsfx: "abc" }, noDistance],
    ["a distance that is not given", { lsfh: 3 }, { lsfx: "abc" }, noDistance],
    [
      "an infinite distance",
      { lsfx: Number.POSITIVE_INFINITY, lsfh: 3 },
      { lsfx: "abc" },
      noDistance,
    ],
    ["a height given as a text", { lsfx: 12, lsfh: "3" }, { lsfh: "abc" }, noHeight],
    ["a height that is not given", { lsfx: 12 }, { lsfh: "abc" }, noHeight],
    ["an infinite height", { lsfx: 12, lsfh: Number.POSITIVE_INFINITY }, { lsfh: "abc" }, noHeight],
    [
      "a negative infinite height",
      { lsfx: 12, lsfh: Number.NEGATIVE_INFINITY },
      { lsfh: "abc" },
      noHeight,
    ],
  ])("takes %s for no number", (_label, local, nan, message) => {
    const input = inputOf(fieldsOf({ dep: "10" }), { lsB: "rock", lsA: "low" }, "en-US", LIGHT_S4);
    const view = lightShadowView({ ...input, local });
    expect(view["ls-err"]).toEqual({ text: message, hidden: false });
    expect(view).toEqual(viewOf(nan));
  });

  it("takes finite numbers as they are", () => {
    const input = inputOf(fieldsOf({ dep: "10" }), { lsB: "rock", lsA: "low" }, "en-US", LIGHT_S4);
    const view = lightShadowView({ ...input, local: { lsfx: 12, lsfh: 3 } });
    expect(view).toEqual(viewOf());
    expect(view["ls-err"]).toEqual({ text: "", hidden: true });
  });

  it("does not write whether the section is open, or which bottom and angle button is pressed (the shell)", () => {
    const view = viewOf();
    expect(Object.keys(view).some((key) => key.startsWith("l") && key.includes(">"))).toBe(false);
    expect(view["ls-svg"]?.hidden).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// The second part: the recorded page (fixtures/README.md)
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

/** The section of the page Light and shadow is recorded in. */
const SECTION_FILE = "ls";

/** A long html as the recorder holds it in a scenario that is not a base: its digest and its length. */
interface Digest {
  fnv1a: string;
  length: number;
}

/** How the earlier page left one element. */
interface RecordedPatch {
  text?: string;
  html?: string | Digest;
  hidden?: boolean;
  attrs?: Record<string, string | null>;
}

/** A value that is held in the same section of another scenario and scheme. */
interface Same {
  same: string;
}

/** What a recording started from, as far as this test reads it. */
interface RecordedScenario {
  name: string;
  locale: string;
  fields: Record<string, string | boolean>;
  ui: UiState;
  theme: Record<string, string>;
}

interface RecordedFile {
  scenario: RecordedScenario;
  patches: Record<string, RecordedPatch | Same>;
}

interface RecordedIndex {
  schemes: string[];
  scenarios: { name: string; locale: string }[];
  omitted: Record<string, string>;
}

const files = new Map<string, unknown>();
function read<T>(path: string): T {
  if (!files.has(path)) files.set(path, JSON.parse(readFileSync(`${RECORDED}/${path}`, "utf8")));
  return files.get(path) as T;
}
const index = read<RecordedIndex>("index.json");

/**
 * The section file of a scenario and scheme (`<scenario>/<scheme>`), or the
 * file the index says it equals; none when the page wrote nothing in the
 * section in that scenario.
 */
function sectionFile(at: string): RecordedFile | undefined {
  let path = `${at}/${SECTION_FILE}.json`;
  for (let equal = index.omitted[path]; equal !== undefined; equal = index.omitted[path])
    path = equal;
  return existsSync(`${RECORDED}/${path}`) ? read<RecordedFile>(path) : undefined;
}

/** The patch of one element. */
function recorded(at: string, key: string): RecordedPatch | undefined {
  let value = sectionFile(at)?.patches[key];
  for (let hops = 0; value !== undefined && "same" in value; hops += 1) {
    if (hops > 2) throw new Error(`${at}, ${key}: more than two "same" in a row`);
    value = sectionFile(value.same)?.patches[key];
  }
  return value;
}

/** What a recording started from, read from a file of its own: one a section equals holds another scenario. */
function scenarioOf(name: string): RecordedScenario {
  const own = ["page", "set"]
    .map((section) => `${name}/light/${section}.json`)
    .find((path) => existsSync(`${RECORDED}/${path}`));
  if (own === undefined) throw new Error(`${name}: no file of its own to read the scenario from`);
  return plainFields(read<RecordedFile>(own).scenario);
}

/**
 * The texts that the earlier page read as numbers and this page does not
 * (decision of 2026-12-02: a field takes plain decimals only), with the plain
 * decimal of the same number. The recording `dep-exponent` typed two of them,
 * the depth `1e1` and the speed `0x2`. A check against the recording reads them
 * as the plain decimals, which is the page the recording shows; what the page
 * does with the typed texts is pinned in the rows of `settings.test.ts`.
 */
const PLAIN_OF_RECORDED: Readonly<Record<string, string>> = { "1e1": "10", "0x2": "2" };

/** A recorded scenario with the texts of `PLAIN_OF_RECORDED` written as their plain decimals. */
function plainFields<T extends { fields: Record<string, string | boolean> }>(scenario: T): T {
  const fields = Object.fromEntries(
    Object.entries(scenario.fields).map(([id, value]) => [
      id,
      typeof value === "string" ? (PLAIN_OF_RECORDED[value] ?? value) : value,
    ]),
  );
  return { ...scenario, fields };
}

/**
 * An html as the browser gives it back: the script writes an empty element as
 * `<line …/>`, and `innerHTML` reads it as `<line …></line>`.
 */
const asRead = (html: string): string =>
  html.replace(/<([a-z]+)((?:\s[^<>]*?)?)\/>/g, "<$1$2></$1>");

/** A text as `innerHTML` gives it back. */
const escaped = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * A patch of the view as the recorder holds it (fixtures/README.md): a content
 * that was written is held as text and as html, whichever way it was written;
 * and an attribute is held under the name the element has it by, in that
 * name's own case, with its value, so the `viewBox` the view sets on the SVG
 * chart is compared with the recorded one, name and value. An html the
 * recorder holds as its digest is held so here too.
 */
function asRecorded(patch: ElementPatch, digested: boolean): RecordedPatch {
  const out: RecordedPatch = {};
  if (patch.text !== undefined) {
    out.text = patch.text;
    out.html = escaped(patch.text);
  }
  if (patch.html !== undefined) {
    const html = asRead(patch.html);
    out.html = digested ? { fnv1a: fnv1a(html), length: html.length } : html;
    out.text = html.replace(/<[^>]*>/g, "");
  }
  if (patch.hidden !== undefined) out.hidden = patch.hidden;
  if (patch.attrs !== undefined) out.attrs = { ...patch.attrs };
  return out;
}

// The lit bottom is now listed stretch by stretch (decision of 2026-12-02), where the earlier page wrote one span from the
// start of the first lit stretch to the end of the last. Each row is the earlier page's text of the "Bottom lit" row, the
// text now written, and the scenarios whose recording has it; everything else in the results is as recorded.
const BOTTOM_LIT_NOW: readonly (readonly [string, string, readonly string[]])[] = [
  [
    "from 5.8 to 48.9 m out",
    "from 5.8 to 16.6 m out, from 19.0 to 22.8 m out, from 27.4 to 48.9 m out",
    [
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
      "eq-none",
      "eq-ss",
      "eq-ds",
      "eq-ss-ds",
      "eq-2d",
      "eq-ss-2d",
      "eq-ds-2d",
      "eq-ss-ds-2d",
      "eq-at",
      "eq-ss-at",
      "eq-ds-at",
      "eq-ss-ds-at",
      "eq-2d-at",
      "eq-ss-2d-at",
      "eq-ds-2d-at",
      "speed-kmh",
      "dep-exponent",
      "sog-zero",
      "sog-small",
      "ssr-zero",
      "ssr-small",
      "atr-zero",
      "atr-small",
      "zt-negative",
      "zt-zero",
      "cone-zero",
      "cone-120",
      "cone-edges",
      "down-zero",
      "down-150",
      "down-edges",
      "dst-zero",
      "dst-30",
      "dst-edge",
      "side-zero",
      "side-91",
      "side-90",
      "sso-negative",
      "sso-over",
      "sst-zero",
      "sst-30",
      "sst-edge",
      "align-center",
      "atw-zero",
      "atw-180",
      "atw-181",
      "att-zero",
      "att-90",
      "att-edge",
      "atsb-negative",
      "atsb-zero",
      "atsb-90",
      "atsb-edge",
      "atfa-negative",
      "atfa-zero",
      "atfa-90",
      "atfa-91",
      "many-invalid",
      "many-invalid-ss-off",
      "many-invalid-ss-2d-off",
      "many-invalid-only-at",
      "off-ss-invalid",
      "off-2d-invalid",
      "off-ds-invalid",
      "off-at-invalid",
      "cards-closed",
    ],
  ],
  ["from 0.01 to 0.05 m out", "from 0.01 to 0.02 m out, from 0.03 to 0.05 m out", ["dep-small"]],
  ["from 5.8 to 48.9 m out", "from 5.8 to 16.6 m out, from 19.0 to 48.9 m out", ["ls-flat-low"]],
  ["from 5.8 to 49.6 m out", "from 5.8 to 16.3 m out, from 18.1 to 49.6 m out", ["ls-up-low"]],
  ["from 5.8 to 47.4 m out", "from 5.8 to 17.6 m out, from 21.9 to 47.4 m out", ["ls-down-low"]],
  [
    "from 5.8 to 47.0 m out",
    "from 5.8 to 16.6 m out, from 19.0 to 22.0 m out, from 37.4 to 47.0 m out",
    ["ls-drop-low"],
  ],
  [
    "from 5.9 to 49.2 m out",
    "from 5.9 to 19.0 m out, from 20.2 to 23.9 m out, from 30.4 to 36.5 m out, from 44.6 to 49.2 m out",
    ["ls-wave-low"],
  ],
  [
    "from 5.8 to 48.9 m out",
    "from 5.8 to 22.8 m out, from 27.4 to 48.9 m out",
    [
      "ls-fish-negative",
      "ls-fish-zero",
      "ls-fish-50",
      "ls-fish-over",
      "ls-height-negative",
      "ls-above-surface",
    ],
  ],
  [
    "from 5.8 to 48.9 m out",
    "from 5.8 to 11.6 m out, from 13.1 to 22.8 m out, from 27.4 to 48.9 m out",
    ["ls-height-zero"],
  ],
  [
    "from 7,2 to 61,2 m out",
    "from 7,2 to 15,2 m out, from 17,6 to 28,5 m out, from 34,2 to 61,2 m out",
    ["locale-sv-se"],
  ],
  [
    "from 5,8 to 48,9 m out",
    "from 5,8 to 16,6 m out, from 19,0 to 22,8 m out, from 27,4 to 48,9 m out",
    ["locale-sv-se-defaults"],
  ],
];
/** The recording of a scenario with its "Bottom lit" row as now written, and the earlier text required to be there. */
function litNow(name: string, ls: RecordedPatch | undefined): RecordedPatch | undefined {
  const row = BOTTOM_LIT_NOW.find(([, , names]) => names.includes(name));
  if (row === undefined || ls === undefined) return ls;
  const [was, now] = row;
  if (typeof ls.html !== "string")
    throw new Error(`${name}: the recorded results are held as a digest`);
  expect(ls.html).toContain(`<dd>${was}</dd>`);
  return {
    ...ls,
    html: ls.html.replace(`<dd>${was}</dd>`, `<dd>${now}</dd>`),
    text: ls.text?.replace(was, now),
  };
}

/** What a depth that fails writes besides its message, as the recorder holds it: the picture has the `viewBox` of the markup. */
const DEPTH_BLANKED: Record<string, RecordedPatch> = {
  "ls-svg": { text: "", html: "", attrs: { viewBox: "0 0 340 220" } },
  "ls-leg": { text: "", html: "" },
  "ls-scr": { text: "", html: "" },
  "ls-res": { text: "", html: "" },
};

// ---------------------------------------------------------------------------
// Reading the picture of what one ping draws on the screen (the strips of the pictures and of the recordings)
// ---------------------------------------------------------------------------

/** The colour of a cell of the fish's echo, and of the background of a strip. */
const FISH_CELL = "rgb(255,245,225)";
const BACKGROUND = "#0b1118";

/** The texts that stand this far under the strips or lower are the key's; the distances stand above that. */
const KEY_BELOW = 15;

const openTags = (html: string, name: string): string[] =>
  [...html.matchAll(new RegExp(`<${name}\\s[^<>]*>`, "g"))].map(([tag]) => tag);
const attrOf = (tag: string, name: string): string =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? "";
const numberOf = (tag: string, name: string): number => Number(attrOf(tag, name));

/** A box of the picture: from and to across, from and to down. */
interface Box {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}
interface Strip extends Box {
  /** Each cell as its bin, its width and its colour. */
  readonly cells: string[];
}
interface Label extends Box {
  readonly text: string;
}

/**
 * The strips of a picture: a background rect, and the cells that stand at its height, each as its bin
 * (the cell's distance from the strip's edge in bins: 320 bins fill a strip, and a cell's `x` is written to
 * two decimals, which would put the same cell a hundredth off from one place across to another), its width
 * and its colour. The single strip of a recording is read the same way, from its html as a browser gives it back.
 */
function stripsOf(html: string): Strip[] {
  const rects = openTags(html, "rect");
  const strips: Strip[] = [];
  for (const rect of rects) {
    if (attrOf(rect, "fill") !== BACKGROUND) continue;
    const x0 = numberOf(rect, "x");
    const y0 = numberOf(rect, "y");
    const bin = numberOf(rect, "width") / 320;
    const cells: string[] = [];
    for (const cell of rects) {
      if (!attrOf(cell, "fill").startsWith("rgb(") || numberOf(cell, "y") !== y0) continue;
      cells.push(
        `${Math.round((numberOf(cell, "x") - x0) / bin)}|${attrOf(cell, "width")}|${attrOf(cell, "fill")}`,
      );
    }
    strips.push({
      x0,
      x1: x0 + numberOf(rect, "width"),
      y0,
      y1: y0 + numberOf(rect, "height"),
      cells,
    });
  }
  return strips;
}

/** The texts of a picture, each with the box its characters take (`textWidth`, as the page's labels are boxed). */
function labelsOf(html: string): Label[] {
  return [...html.matchAll(/<text\s([^<>]*)>([^<]*)<\/text>/g)].map(([, attrs = "", text = ""]) => {
    const tag = ` ${attrs}`;
    const size = numberOf(tag, "font-size");
    const width = textWidth(text.length, size);
    const x = numberOf(tag, "x");
    const anchor = attrOf(tag, "text-anchor");
    const x0 = anchor === "end" ? x - width : anchor === "middle" ? x - width / 2 : x;
    const y = numberOf(tag, "y");
    return { text, x0, x1: x0 + width, y0: y - 0.8 * size, y1: y + 0.25 * size };
  });
}

/** The lines that lead from a strip to a label: the muted, thin, upright ones, with their distance from the strip's left edge. */
const leadersOf = (html: string): { x: number; y0: number; y1: number }[] =>
  openTags(html, "line")
    .filter(
      (tag) => attrOf(tag, "stroke") === "var(--muted)" && attrOf(tag, "x1") === attrOf(tag, "x2"),
    )
    .map((tag) => ({
      x: numberOf(tag, "x1"),
      y0: Math.min(numberOf(tag, "y1"), numberOf(tag, "y2")),
      y1: Math.max(numberOf(tag, "y1"), numberOf(tag, "y2")),
    }));

/**
 * What the earlier page's single strip says apart from where it stands in the picture: its cells, the distance
 * of each leader and of the box of the shadow from the strip's left edge, and the texts of the annotations and
 * of the range line. A distance is written to a tenth, which the strip's offset moves a hundredth in a few
 * places, so a distance is compared to the nearest tenth and a half.
 */
interface EarlierSays {
  readonly cells: string[];
  readonly leaders: number[];
  readonly shadow: [number, number] | undefined;
  readonly texts: string[];
}

function earlierSays(html: string): EarlierSays {
  const strip = stripsOf(html)[0];
  if (strip === undefined) throw new Error("no strip to read");
  const at0 = strip.x0;
  const box = openTags(html, "rect").find((r) => attrOf(r, "stroke-dasharray") === "3 2");
  return {
    cells: strip.cells,
    leaders: leadersOf(html).map((l) => l.x - at0),
    shadow: box === undefined ? undefined : [numberOf(box, "x") - at0, numberOf(box, "width")],
    texts: labelsOf(html)
      .map((l) => l.text)
      .filter((t) => !t.startsWith("ping ")),
  };
}

/**
 * What the picture says now of what the earlier strip said: the cells of the middle strip, the distance of the
 * coloured line across the strips (the first bottom echo), the left edge and width of the outline of the fish
 * and the left edge and width of the dashed outline of the shadow, all from the strip's left edge, and the
 * words of the key in the order it lists them. The outlines and the line are read by their colour and place:
 * the key's own swatches stand under the strips.
 */
interface NowSays {
  readonly cells: string[];
  readonly echoLine: number | undefined;
  readonly fish: [number, number] | undefined;
  readonly shadow: [number, number] | undefined;
  readonly key: string[];
}

function nowSays(html: string): NowSays {
  const strips = stripsOf(html);
  const strip = strips[2];
  const last = strips[strips.length - 1];
  if (strip === undefined || last === undefined) throw new Error("no strip to read");
  const at0 = strip.x0;
  const inStrips = (tag: string): boolean => numberOf(tag, "y") < last.y1;
  const rects = openTags(html, "rect").filter((r) => r.includes("stroke=") && inStrips(r));
  const fish = rects.find((r) => attrOf(r, "stroke") === "var(--s5)" && !r.includes("dasharray"));
  const shadow = rects.find((r) => attrOf(r, "stroke-dasharray") === "3 2");
  const line = openTags(html, "line").find((l) => attrOf(l, "stroke") === "var(--accent)");
  return {
    cells: strip.cells,
    echoLine: line === undefined ? undefined : numberOf(line, "x1") - at0,
    fish: fish === undefined ? undefined : [numberOf(fish, "x") - at0, numberOf(fish, "width")],
    shadow:
      shadow === undefined ? undefined : [numberOf(shadow, "x") - at0, numberOf(shadow, "width")],
    // the key stands under the distances, which stand just under the strips
    key: labelsOf(html)
      .filter((l) => l.y0 >= last.y1 + KEY_BELOW)
      .map((l) => l.text),
  };
}

/**
 * Whether the picture now says what the earlier strip said: the same cells, the same names (now the key's),
 * the line where the first leader stood, the outline of the fish starting where the fish's leader stood
 * (within the width of a bin and its outline) and the shadow's box where it was.
 */
function sameSays(now: NowSays, was: EarlierSays): void {
  expect(now.cells).toEqual(was.cells);
  expect(now.key).toEqual(was.texts.filter((t) => !t.startsWith("0 → ")));
  const at = (name: string): number => was.texts.indexOf(name);
  expect(now.echoLine === undefined).toBe(at("first bottom echo") < 0);
  if (now.echoLine !== undefined) {
    expect(
      Math.abs(now.echoLine - (was.leaders[at("first bottom echo")] ?? Number.NaN)),
    ).toBeLessThan(0.15);
  }
  expect(now.fish === undefined).toBe(at("fish") < 0);
  if (now.fish !== undefined) {
    const gap = (was.leaders[at("fish")] ?? Number.NaN) - now.fish[0];
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(2);
  }
  expect(now.shadow === undefined).toBe(was.shadow === undefined);
  if (now.shadow !== undefined && was.shadow !== undefined) {
    expect(Math.abs(now.shadow[0] - was.shadow[0])).toBeLessThan(0.15);
    expect(Math.abs(now.shadow[1] - was.shadow[1])).toBeLessThan(0.15);
  }
}

const SCENARIOS = index.scenarios.map((scenario) => scenario.name);
const PAIRS = SCENARIOS.flatMap((name) =>
  index.schemes.map((scheme): [string, string] => [name, scheme]),
);

/** Whether the earlier page rendered the section: it is open (line 1812), whatever is ticked. */
const isRendered = (s: RecordedScenario): boolean => s.ui.open.ls === true;

/** Whether the depth passes its check in Settings (line 253). */
const hasDepth = (s: RecordedScenario): boolean => num(String(s.fields.dep)) > 0;

describe("against the recorded page", () => {
  it("reads every scenario, in light and dark, two of them in sv-SE", () => {
    expect(SCENARIOS).toHaveLength(168);
    expect(index.schemes).toEqual(["light", "dark"]);
    expect(
      index.scenarios.filter((scenario) => scenario.locale !== "en-US").map((s) => s.locale),
    ).toEqual(["sv-SE", "sv-SE"]);
  });

  it("has recordings with the section rendered and without, with the depth failing and passing", () => {
    const rendered = PAIRS.filter(([name]) => isRendered(scenarioOf(name)));
    const drawn = rendered.filter(([name]) => hasDepth(scenarioOf(name)));
    expect([PAIRS.length, rendered.length, drawn.length]).toEqual([336, 226, 218]);
  });

  it("has recordings of every message of the section, of every bottom and of both beams", () => {
    const seen = new Set<string>();
    const shapes = new Set<string>();
    for (const [name, scheme] of PAIRS) {
      const text = recorded(`${name}/${scheme}`, "ls-err")?.text;
      if (text !== undefined) seen.add(text.replace(/\d.*$/, "…"));
      const s = scenarioOf(name);
      if (isRendered(s)) shapes.add(`${s.ui.lsB} ${s.ui.lsA}`);
    }
    expect([...seen].sort()).toEqual([
      "",
      "Enter a fish distance from …",
      "Enter a height of …",
      "Fix the depth in Settings.",
      "That puts the fish above the surface; lower the height.",
    ]);
    expect([...shapes].sort()).toEqual([
      "down low",
      "down steep",
      "drop low",
      "drop steep",
      "flat low",
      "flat steep",
      "rock low",
      "rock steep",
      "up low",
      "up steep",
      "wave low",
      "wave steep",
    ]);
  });

  describe.each(PAIRS)("%s, %s", (name, scheme) => {
    const at = `${name}/${scheme}`;
    const scenario = scenarioOf(name);
    const was: Record<string, RecordedPatch> = {};
    for (const key of KEYS) {
      const patch = recorded(at, key);
      if (patch !== undefined) was[key] = patch;
    }

    if (!isRendered(scenario)) {
      it("did not render the section: no element of KEYS was written", () => {
        expect(scenario.name).toBe(name);
        expect(Object.keys(was)).toEqual([]);
      });
      return;
    }

    it("leaves the elements of KEYS as the earlier page left them, and writes no other", () => {
      expect(scenario.name).toBe(name);
      const view = viewOfInput(
        inputOf(
          scenario.fields,
          { lsB: scenario.ui.lsB, lsA: scenario.ui.lsA },
          scenario.locale,
          scenario.theme["--s4"],
        ),
        scenario.locale,
      );
      const left: Record<string, RecordedPatch> = {};
      // The picture of the beam is the earlier page's, with what ties it to the pings added (decision of 2026-12-07,
      // 00:08): without those groups it is the recorded picture, byte for byte.
      for (const [key, patch] of Object.entries(view)) {
        const earlier = key === "ls-svg" ? (noTie(patch) ?? patch) : patch;
        left[key] = asRecorded(earlier, typeof was[key]?.html === "object");
      }
      // A depth that fails now also empties the picture, legend, strip and results, which the earlier page left standing.
      const lit = litNow(name, was["ls-res"]);
      const now = lit === undefined ? was : { ...was, "ls-res": lit };
      const expected =
        was["ls-err"]?.text === "Fix the depth in Settings." ? { ...was, ...DEPTH_BLANKED } : now;
      expect(Object.keys(left).sort()).toEqual(Object.keys(expected).sort());
      // The strip is five pings now, where the earlier page drew the one: the middle ping says what the
      // recorded strip said (its cells, its first bottom echo, its fish and its shadow, now told by a line, an
      // outline and the key in place of leaders and labels), and the other four have no fish (decisions of
      // 2026-12-05, 00:15, and 2026-12-06, option C). The rest of the recording is as it was.
      const scrWas = expected["ls-scr"];
      const scrNow = left["ls-scr"];
      if (typeof scrWas?.html === "string" && scrWas.html !== "") {
        expect(typeof scrNow?.html).toBe("string");
        const html = typeof scrNow?.html === "string" ? scrNow.html : "";
        sameSays(nowSays(html), earlierSays(scrWas.html));
        const rows = stripsOf(html).map((s) => s.cells);
        expect(rows).toHaveLength(5);
        for (const k of [1, 3, 4]) expect(rows[k]).toEqual(rows[0]);
        expect((rows[0] ?? []).some((c) => c.endsWith(FISH_CELL))).toBe(false);
        const aside = (r: Record<string, RecordedPatch>): Record<string, RecordedPatch> =>
          Object.fromEntries(Object.entries(r).filter(([key]) => key !== "ls-scr"));
        expect(aside(left)).toEqual(aside(expected));
      } else {
        expect(left).toEqual(expected);
      }
      expect(Object.keys(view).filter((key) => !(KEYS as readonly string[]).includes(key))).toEqual(
        [],
      );
    });
  });
});

// ---------------------------------------------------------------------------
// The lit bottom is listed stretch by stretch (decision of 2026-12-02)
// ---------------------------------------------------------------------------

describe("the row of the lit bottom names each lit stretch", () => {
  const rowOf = (view: SectionView, term: string): string | undefined =>
    rows(view["ls-res"]?.html ?? "")
      ?.find((row) => row.startsWith(`${term}=`))
      ?.slice(term.length + 1);

  /** The stretches a row writes, `a to b m out` or `from a to b m out`, as pairs of numbers (the page's comma read as a point). */
  const stretches = (text: string | undefined): [number, number][] =>
    [...(text ?? "").matchAll(/(?:from )?([\d,.]+) to ([\d,.]+) m out/g)].map(([, a, b]) => [
      Number(String(a).replace(",", ".")),
      Number(String(b).replace(",", ".")),
    ]);

  it("lists the two lit stretches either side of the hidden one, where it said one stretch from the first start to the last end", () => {
    // the fish, 12 m out, is outside the beam's reach, so its shadow does not divide the bottom
    const view = viewOf({ lsfx: "0" });
    expect(rowOf(view, "Bottom hidden by the bottom itself")).toBe(
      "22.9 to 27.3 m out (black on the screen)",
    );
    expect(rowOf(view, "Bottom lit")).toBe("from 5.8 to 22.8 m out, from 27.4 to 48.9 m out");
  });

  it("lists three lit stretches for a wave with two hidden ones", () => {
    const view = viewOf({ lsB: "wave", lsfx: "0", lsfh: "2" });
    expect(rowOf(view, "Bottom hidden by the bottom itself")).toBe(
      "24.0 to 30.4 m out, 36.6 to 44.5 m out (black on the screen)",
    );
    expect(rowOf(view, "Bottom lit")).toBe(
      "from 5.9 to 23.9 m out, from 30.4 to 36.5 m out, from 44.6 to 49.2 m out",
    );
  });

  it("lists the stretches a fish's shadow divides, too", () => {
    const view = viewOf();
    expect(rowOf(view, "Its shadow on the bottom")).toBe("16.7 to 18.9 m out (2.2 m long)");
    expect(rowOf(view, "Bottom lit")).toBe(
      "from 5.8 to 16.6 m out, from 19.0 to 22.8 m out, from 27.4 to 48.9 m out",
    );
  });

  it("keeps the text of a single lit stretch as it was", () => {
    const view = viewOf({ lsB: "flat", lsfx: "0" });
    expect(rowOf(view, "Bottom hidden by the bottom itself")).toBe(
      "none: every part of the bottom inside the beam faces the light",
    );
    expect(rowOf(view, "Bottom lit")).toMatch(/^from [\d.]+ to [\d.]+ m out$/);
    expect(stretches(rowOf(view, "Bottom lit"))).toHaveLength(1);
  });

  it("holds no hidden stretch and no shadow of the fish inside a lit stretch, for every bottom and both beams", () => {
    for (const lsB of ["rock", "wave", "flat"]) {
      for (const lsA of ["low", "steep"]) {
        for (const lsfx of ["0", "12", "20", "30"]) {
          const view = viewOf({ lsB, lsA, lsfx, lsfh: "0.5" });
          const lit = stretches(rowOf(view, "Bottom lit"));
          const dark = [
            ...stretches(rowOf(view, "Bottom hidden by the bottom itself")),
            ...stretches(rowOf(view, "Its shadow on the bottom")),
          ];
          // a stretch lies outside every dark one, to the spacing of the samples
          for (const [a, b] of lit) {
            for (const [c, d] of dark) expect(Math.min(b, d) - Math.max(a, c)).toBeLessThan(0.2);
          }
          // and the lit stretches are in order and apart
          lit.slice(1).forEach(([a], i) => {
            expect(a).toBeGreaterThan(lit[i]?.[1] ?? Number.POSITIVE_INFINITY);
          });
        }
      }
    }
  });

  it("writes the page's comma in sv-SE", () => {
    const view = viewOf({ locale: "sv-SE", lsfx: "0" });
    expect(rowOf(view, "Bottom lit")).toBe("from 5,8 to 22,8 m out, from 27,4 to 48,9 m out");
  });
});

// ---------------------------------------------------------------------------
// A stretch shorter than 2 per cent of the depth is left off the rows, and the row says so
// (decision of 2026-12-04, "apyr on 1-5": keep the cut-off and say so on the page)
// ---------------------------------------------------------------------------

describe("the rows say where a short stretch is left off", () => {
  const NOTE = "a stretch shorter than 2 percent of the depth is not listed";
  const ONLY = "only a stretch shorter than 2 percent of the depth, which is not listed";

  const rowOf = (view: SectionView, term: string): string | undefined =>
    rows(view["ls-res"]?.html ?? "")
      ?.find((row) => row.startsWith(`${term}=`))
      ?.slice(term.length + 1);

  const SHADOW = "Its shadow on the bottom";
  const HIDDEN = "Bottom hidden by the bottom itself";
  const LIT = "Bottom lit";

  it("names the cut-off after the lit stretches of a row that has a short one left off", () => {
    // a lit stretch of 0.14 m between the hidden bottom and the fish's shadow, in a depth of 10 m
    const view = viewOf({ dep: "10", lsB: "wave", lsA: "low", lsfx: "30", lsfh: "0.5" });
    expect(rowOf(view, LIT)).toBe(
      `from 5.9 to 23.9 m out, from 31.4 to 36.5 m out, from 44.6 to 49.2 m out; ${NOTE}`,
    );
  });

  it("leaves the other rows of that view as they were, where nothing is left off them", () => {
    const view = viewOf({ dep: "10", lsB: "wave", lsA: "low", lsfx: "30", lsfh: "0.5" });
    expect(rowOf(view, SHADOW)).toBe("30.6 to 31.4 m out (0.71 m long)");
    expect(rowOf(view, HIDDEN)).toBe(
      "24.0 to 30.4 m out, 36.6 to 44.5 m out (black on the screen)",
    );
  });

  it("names the cut-off after the fish's shadow where it has one stretch listed and one left off", () => {
    const view = viewOf({ dep: "10", lsB: "drop", lsA: "low", lsfx: "20", lsfh: "1" });
    expect(rowOf(view, SHADOW)).toBe(`37.4 to 40.6 m out (3.1 m long); ${NOTE}`);
  });

  it("gives the fish's shadow a row of its own where its only stretch is left off", () => {
    // the shadow on the bottom is under 0.6 m of 30 m: the row was not there, and the echo and the screen say there is a shadow
    const view = viewOf({ dep: "30", lsB: "flat", lsA: "steep", lsfx: "20", lsfh: "3" });
    expect(rowOf(view, SHADOW)).toBe(ONLY);
    expect(rowOf(view, "Shadow on the screen")).toBeDefined();
    expect(rowOf(view, HIDDEN)).toBe(
      "none: every part of the bottom inside the beam faces the light",
    );
    expect(rowOf(view, LIT)).toBe("from 0.00 to 20.6 m out");
  });

  it("gives the lit bottom a row of its own where its only stretch is left off", () => {
    // a depth of 1 m, the fish's shadow covers the beam's bottom but a lit stretch under 0.02 m
    const view = viewOf({ dep: "1", lsB: "down", lsA: "low", lsfx: "0.3", lsfh: "0.5" });
    expect(rowOf(view, LIT)).toBe(ONLY);
  });

  it("writes the note once in every row, never twice in one", () => {
    const view = viewOf({ dep: "10", lsB: "drop", lsA: "low", lsfx: "20", lsfh: "1" });
    for (const row of rows(view["ls-res"]?.html ?? "") ?? []) {
      expect(row.split("percent of the depth").length - 1).toBeLessThanOrEqual(1);
    }
  });

  it("writes no note where nothing is left off, for the page as it starts and for a single stretch", () => {
    for (const over of [{}, { lsB: "flat", lsfx: "0" }, { lsfx: "0" }]) {
      expect(rows(viewOf(over)["ls-res"]?.html ?? "")?.join("|")).not.toContain("percent");
    }
  });

  it("writes the numbers of the row in sv-SE and the note as it is", () => {
    const view = viewOf({
      dep: "10",
      lsB: "wave",
      lsA: "low",
      lsfx: "30",
      lsfh: "0.5",
      locale: "sv-SE",
    });
    expect(rowOf(view, LIT)).toBe(
      `from 5,9 to 23,9 m out, from 31,4 to 36,5 m out, from 44,6 to 49,2 m out; ${NOTE}`,
    );
  });

  it("writes the note in feet as it is, with no unit of its own", () => {
    const input = inputOf(
      fieldsOf({ dep: "10", lsfx: "30", lsfh: "0.5" }),
      { lsB: "wave", lsA: "low" },
      "en-US",
      LIGHT_S4,
    );
    const view = lightShadowView({ ...input, fmt: createFormatter("en-US", "imperial") });
    const lit = rowOf(view, LIT);
    expect(lit).toBe(
      `from 19.2 to 78.5 ft out, from 103.1 to 119.8 ft out, from 146.2 to 161.5 ft out; ${NOTE}`,
    );
    expect(NOTE).not.toMatch(/\b(m|ft)\b/);
  });
});

// ---------------------------------------------------------------------------
// What one ping draws on the screen: five consecutive pings, the middle one with the fish
// (decision of 2026-12-05, 00:15, in chat)
// ---------------------------------------------------------------------------

describe("what one ping draws on the screen", () => {
  const share = (a: Box, b: Box): boolean =>
    a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  const pings = (html: string): string[] => labelsOf(html).map((l) => l.text);

  /** The `viewBox` of the picture in the page's markup, as its width and height. */
  function markupBox(): readonly [number, number] {
    const markup = readFileSync(`${__dirname}/../index.html`, "utf8");
    const box = /<svg[^>]*id="ls-scr"[^>]*viewBox="0 0 (\d+) (\d+)"/.exec(markup);
    return [Number(box?.[1]), Number(box?.[2])];
  }

  const scr = (over: Over = {}): string => viewOf(over)["ls-scr"]?.html ?? "";
  const DEFAULT = scr();

  it("draws five strips, one under the other, of one size and one place across, each touching the one above", () => {
    const strips = stripsOf(DEFAULT);
    expect(strips).toHaveLength(5);
    for (const s of strips) {
      expect([s.x0, s.x1, s.y1 - s.y0]).toEqual([
        strips[0]?.x0,
        strips[0]?.x1,
        (strips[0]?.y1 ?? 0) - (strips[0]?.y0 ?? 0),
      ]);
    }
    strips.slice(1).forEach((s, i) => {
      expect(s.y0).toBe(strips[i]?.y1);
    });
  });

  it("separates the pings by a thin dotted horizontal line at each of the four joins, across the width of the strips", () => {
    const strips = stripsOf(DEFAULT);
    const dotted = openTags(DEFAULT, "line").filter(
      (l) => attrOf(l, "y1") === attrOf(l, "y2") && attrOf(l, "stroke-dasharray") !== "",
    );
    expect(dotted).toHaveLength(4);
    dotted.forEach((l, i) => {
      expect(numberOf(l, "y1")).toBe(strips[i]?.y1);
      expect(numberOf(l, "x1")).toBe(strips[0]?.x0);
      expect(numberOf(l, "x2")).toBe(strips[0]?.x1);
      expect(attrOf(l, "stroke")).toBe("var(--muted)");
      expect(numberOf(l, "stroke-width")).toBeLessThanOrEqual(1);
    });
  });

  it("names the pings ping 1 to ping 5 in the left margin, each beside its strip and in order", () => {
    const strips = stripsOf(DEFAULT);
    const names = labelsOf(DEFAULT).filter((l) => l.text.startsWith("ping "));
    expect(names.map((l) => l.text)).toEqual(["ping 1", "ping 2", "ping 3", "ping 4", "ping 5"]);
    names.forEach((l, i) => {
      const s = strips[i];
      expect(s).toBeDefined();
      if (s === undefined) return;
      expect(l.x1).toBeLessThanOrEqual(s.x0 - 2);
      expect(l.x0).toBeGreaterThanOrEqual(0);
      expect((l.y0 + l.y1) / 2).toBeGreaterThan(s.y0);
      expect((l.y0 + l.y1) / 2).toBeLessThan(s.y1);
    });
  });

  it("draws in the middle ping the strip the page drew before, cell for cell (the page as it starts, a drop-off, a fish off the beam)", () => {
    // each digest is that of the cells of the single strip the earlier page recorded for the same input
    // (fixtures/legacy: all-open, ls-drop-low, ls-wave-steep), as distance from the strip's edge, width and colour
    const rows: readonly (readonly [string, Over, number, string])[] = [
      ["rock, low, fish 12 m out", {}, 204, "018a3004"],
      ["drop, low, fish 12 m out", { lsB: "drop" }, 128, "0bea7ede"],
      ["wave, steep, fish outside the beam", { lsB: "wave", lsA: "steep" }, 14, "6c9a1f1c"],
    ];
    for (const [, over, count, digest] of rows) {
      const middle = stripsOf(scr(over))[2]?.cells ?? [];
      expect(middle).toHaveLength(count);
      expect(fnv1a(middle.join(";"))).toBe(digest);
    }
  });

  it("puts the fish's echo and its shadow in the middle ping only", () => {
    const strips = stripsOf(DEFAULT);
    const fishCells = strips.map((s) => s.cells.filter((c) => c.endsWith(FISH_CELL)).length);
    expect(fishCells).toEqual([0, 0, 6, 0, 0]);
    const middle = strips[2];
    const last = strips[4];
    // the outlines stand in the strips; the key's swatches, which are outlines too, stand under them
    const inStrips = (r: string): boolean => numberOf(r, "y") < (last?.y1 ?? 0);
    const boxes = openTags(DEFAULT, "rect").filter(
      (r) => attrOf(r, "stroke-dasharray") === "3 2" && inStrips(r),
    );
    expect(boxes).toHaveLength(1);
    const outlines = openTags(DEFAULT, "rect").filter(
      (r) => attrOf(r, "stroke") === "var(--s5)" && inStrips(r),
    );
    expect(outlines).toHaveLength(2);
    for (const o of outlines) {
      // each lies inside the middle strip, so it touches neither the ping above nor the one below
      expect(numberOf(o, "y")).toBeGreaterThanOrEqual(middle?.y0 ?? Number.POSITIVE_INFINITY);
      expect(numberOf(o, "y") + numberOf(o, "height")).toBeLessThanOrEqual(
        middle?.y1 ?? Number.NEGATIVE_INFINITY,
      );
    }
  });

  it("outlines the fish's cells in the middle ping in the fish's colour, solid, with every cell of the echo inside", () => {
    const strips = stripsOf(DEFAULT);
    const middle = strips[2];
    const outline = openTags(DEFAULT, "rect").find(
      (r) => attrOf(r, "stroke") === "var(--s5)" && !r.includes("stroke-dasharray"),
    );
    expect(outline).toBeDefined();
    if (outline === undefined || middle === undefined) return;
    expect(attrOf(outline, "fill")).toBe("none");
    const left = numberOf(outline, "x");
    const right = left + numberOf(outline, "width");
    const bin = (middle.x1 - middle.x0) / 320;
    const fishBins = middle.cells
      .filter((c) => c.endsWith(FISH_CELL))
      .map((c) => Number(c.split("|")[0]));
    expect(fishBins).toHaveLength(6);
    expect(left).toBeLessThanOrEqual(middle.x0 + Math.min(...fishBins) * bin);
    expect(right).toBeGreaterThanOrEqual(middle.x0 + (Math.max(...fishBins) + 1) * bin);
    // and not far round them
    expect(right - left).toBeLessThan(
      (Math.max(...fishBins) - Math.min(...fishBins) + 1) * bin + 4,
    );
  });

  it("draws the first bottom echo as one coloured line across all five strips, at the place of its first cell", () => {
    const strips = stripsOf(DEFAULT);
    // the key's swatch for it is a short line of the same colour, under the strips
    const lines = openTags(DEFAULT, "line").filter(
      (l) => attrOf(l, "stroke") === "var(--accent)" && numberOf(l, "y1") < (strips[4]?.y1 ?? 0),
    );
    expect(lines).toHaveLength(1);
    const line = lines[0] ?? "";
    expect(numberOf(line, "x1")).toBe(numberOf(line, "x2"));
    expect(numberOf(line, "y1")).toBeLessThanOrEqual(strips[0]?.y0 ?? Number.NEGATIVE_INFINITY);
    expect(numberOf(line, "y2")).toBeGreaterThanOrEqual(strips[4]?.y1 ?? Number.POSITIVE_INFINITY);
    // the first cell of a ping with no fish is the first bottom echo; the line stands in that cell
    const first = Number((strips[0]?.cells[0] ?? "").split("|")[0]);
    const bin = ((strips[0]?.x1 ?? 0) - (strips[0]?.x0 ?? 0)) / 320;
    const across = numberOf(line, "x1") - (strips[0]?.x0 ?? 0);
    expect(across).toBeGreaterThanOrEqual(first * bin - 0.06);
    expect(across).toBeLessThanOrEqual((first + 1) * bin + 0.06);
  });

  it("draws no leader line and no label hanging under a ping", () => {
    for (const over of [{}, { lsB: "drop" }, { lsfx: "abc" }]) {
      const html = scr(over);
      const strips = stripsOf(html);
      // a thin upright line in the picture's muted colour that starts above the last strip's end (the ticks start at it)
      expect(
        openTags(html, "line").filter(
          (l) =>
            attrOf(l, "stroke") === "var(--muted)" &&
            attrOf(l, "x1") === attrOf(l, "x2") &&
            numberOf(l, "y1") < (strips[4]?.y1 ?? 0),
        ),
      ).toEqual([]);
      // every text but the key and the range line stands beside a strip or above them all
      for (const l of labelsOf(html)) {
        const under = l.y0 >= (strips[4]?.y1 ?? 0);
        const beside = strips.some((s) => l.x1 <= s.x0 && l.y0 >= s.y0 && l.y1 <= s.y1);
        const head = l.y1 <= (strips[0]?.y0 ?? 0);
        expect([over, l.text, under || beside || head]).toEqual([over, l.text, true]);
      }
    }
  });

  it("draws the other four pings as the bottom's echo with no fish in the beam: the same four cell for cell", () => {
    const strips = stripsOf(DEFAULT);
    const [first, second, middle, fourth, fifth] = strips.map((s) => s.cells);
    expect(second).toEqual(first);
    expect(fourth).toEqual(first);
    expect(fifth).toEqual(first);
    expect(middle).not.toEqual(first);
  });

  it("draws each of the four as the picture of the same input with the fish taken out", () => {
    // a fish distance that fails writes the pictures without the fish (the earlier page's own way of having none)
    const without = stripsOf(scr({ lsfx: "abc" }));
    expect(without).toHaveLength(5);
    for (const s of without) expect(s.cells).toEqual(without[0]?.cells);
    const withFish = stripsOf(DEFAULT);
    for (const k of [0, 1, 3, 4]) expect(withFish[k]?.cells).toEqual(without[0]?.cells);
  });

  it("shows the fish's shadow as bottom echo that the other pings have and the middle one lacks", () => {
    const strips = stripsOf(DEFAULT);
    expect(strips).toHaveLength(5);
    const first = strips[0]?.cells ?? [];
    const middle = (strips[2]?.cells ?? []).filter((c) => !c.endsWith(FISH_CELL));
    // everything the middle ping draws of the bottom, the others draw too
    for (const c of middle) expect(first).toContain(c);
    // and the others draw more: the stretch of the bottom the fish hides from the middle one
    expect(first.length).toBeGreaterThan(middle.length + 5);
  });

  it("draws no fish and no shadow anywhere where there is no fish (a fish off the beam, a distance that fails)", () => {
    for (const over of [{ lsfx: "abc" }, { lsfx: "-1" }, { lsB: "flat", lsA: "steep" }]) {
      const html = scr(over);
      expect(stripsOf(html)).toHaveLength(5);
      expect(pings(html)).toEqual(expect.arrayContaining(["ping 1", "ping 3", "ping 5"]));
      expect(html).not.toContain(FISH_CELL);
      expect(html).not.toContain('stroke-dasharray="3 2"');
      expect(html).not.toContain('stroke="var(--s5)"');
      expect(pings(html)).not.toContain("fish");
      expect(pings(html)).not.toContain("fish shadow");
      expect(pings(html)).toContain("first bottom echo");
      expect(nowSays(html).key).toEqual(["first bottom echo"]);
    }
  });

  it("lists in the key only what is drawn: all three, the first echo and the fish with no shadow, and the first echo alone", () => {
    expect(nowSays(DEFAULT).key).toEqual(["first bottom echo", "fish", "fish shadow"]);
    // a fish whose shadow lands beyond the beam's reach has an echo and no shadow
    const noShadow = scr({ lsfx: "50" });
    expect(nowSays(noShadow).fish).toBeDefined();
    expect(nowSays(noShadow).shadow).toBeUndefined();
    expect(nowSays(noShadow).key).toEqual(["first bottom echo", "fish"]);
    expect(nowSays(scr({ lsfx: "abc" })).key).toEqual(["first bottom echo"]);
  });

  it("writes the key once, as one line under the strips: a swatch of what it names, then its words, in one order", () => {
    const strips = stripsOf(DEFAULT);
    const last = strips[4]?.y1 ?? Number.POSITIVE_INFINITY;
    const key = labelsOf(DEFAULT).filter((l) =>
      ["first bottom echo", "fish", "fish shadow"].includes(l.text),
    );
    expect(key.map((l) => l.text)).toEqual(["first bottom echo", "fish", "fish shadow"]);
    // one line: one baseline, each text to the right of the one before, each under the strips
    expect(new Set(key.map((l) => l.y1)).size).toBe(1);
    key.forEach((l, i) => {
      expect(l.y0).toBeGreaterThanOrEqual(last);
      if (i > 0) expect(l.x0).toBeGreaterThan(key[i - 1]?.x1 ?? Number.POSITIVE_INFINITY);
    });
    // a swatch before each text: the line of the first echo, the outline of the fish, the dashed one of its shadow
    const under = (tag: string): boolean =>
      numberOf(tag, "y") >= last || numberOf(tag, "y1") >= last;
    const echo = openTags(DEFAULT, "line").filter(
      (l) => attrOf(l, "stroke") === "var(--accent)" && under(l),
    );
    const solid = openTags(DEFAULT, "rect").filter(
      (r) => attrOf(r, "stroke") === "var(--s5)" && !r.includes("dasharray") && under(r),
    );
    const dashed = openTags(DEFAULT, "rect").filter(
      (r) => attrOf(r, "stroke-dasharray") === "3 2" && under(r),
    );
    expect([echo.length, solid.length, dashed.length]).toEqual([1, 1, 1]);
    expect(numberOf(echo[0] ?? "", "x1")).toBeLessThan(key[0]?.x0 ?? 0);
    expect(numberOf(solid[0] ?? "", "x") + numberOf(solid[0] ?? "", "width")).toBeLessThanOrEqual(
      key[1]?.x0 ?? 0,
    );
    expect(numberOf(dashed[0] ?? "", "x") + numberOf(dashed[0] ?? "", "width")).toBeLessThanOrEqual(
      key[2]?.x0 ?? 0,
    );
    expect(numberOf(solid[0] ?? "", "x")).toBeGreaterThan(key[0]?.x1 ?? Number.POSITIVE_INFINITY);
    expect(numberOf(dashed[0] ?? "", "x")).toBeGreaterThan(key[1]?.x1 ?? Number.POSITIVE_INFINITY);
  });

  it("has the same words and swatches for every picture: the key changes only in which of them it lists", () => {
    const words = (html: string): string[] => nowSays(html).key;
    const all = words(DEFAULT);
    for (const over of [
      {},
      { lsB: "drop" },
      { lsB: "wave", lsfx: "30", lsfh: "2" },
      { lsfx: "abc" },
    ]) {
      const listed = words(scr(over));
      expect(listed.every((t) => all.includes(t))).toBe(true);
      expect(listed).toEqual(all.filter((t) => listed.includes(t)));
    }
  });

  it("writes the line above the strips: the boat dot at the strips' left edge, then the pill, then the words ending at the strips' right edge", () => {
    const strips = stripsOf(DEFAULT);
    const dot = openTags(DEFAULT, "circle")[0] ?? "";
    expect(numberOf(dot, "cx")).toBe(strips[0]?.x0);
    expect(numberOf(dot, "cy")).toBeLessThan(strips[0]?.y0 ?? 0);
    const head = labelsOf(DEFAULT).filter((l) => l.text === "distance from the boat →");
    expect(head).toHaveLength(1);
    expect(head[0]?.x1).toBe(strips[0]?.x1);
    expect(head[0]?.y1).toBeLessThanOrEqual(strips[0]?.y0 ?? 0);
    const pill = openTags(DEFAULT, "rect").find((r) => r.includes('rx="'));
    expect(pill).toBeDefined();
    const [left, right] = [
      numberOf(pill ?? "", "x"),
      numberOf(pill ?? "", "x") + numberOf(pill ?? "", "width"),
    ];
    expect(left).toBeGreaterThan(numberOf(dot, "cx") + numberOf(dot, "r"));
    expect(right).toBeLessThan(head[0]?.x0 ?? 0);
    expect(numberOf(pill ?? "", "y") + numberOf(pill ?? "", "height")).toBeLessThanOrEqual(
      strips[0]?.y0 ?? 0,
    );
    // the old words are gone
    expect(DEFAULT).not.toContain("right side only");
  });

  it("writes no line of the range ('0 → N m from the transducer'): the distances under the strips say it", () => {
    expect(labelsOf(DEFAULT).filter((l) => l.text.includes("from the transducer"))).toEqual([]);
    expect(labelsOf(DEFAULT).filter((l) => l.text.startsWith("0 →"))).toEqual([]);
  });

  it("draws every colour of what it adds as a colour of the page's style, and no hex colour but the strips' background", () => {
    const hex = [...DEFAULT.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map(([h]) => h);
    expect(new Set(hex)).toEqual(new Set([BACKGROUND]));
    for (const colour of ["var(--accent)", "var(--s5)", "var(--muted)"]) {
      expect(DEFAULT).toContain(`"${colour}"`);
    }
  });

  it("keeps every text clear of the others, of every strip and of the swatches and the boat dot", () => {
    const [width, height] = markupBox();
    const views: readonly Over[] = [
      {},
      { lsB: "drop" },
      { lsB: "wave", lsfx: "30", lsfh: "2" },
      { lsB: "flat", lsA: "steep", lsfx: "4", lsfh: "3" },
      { lsfx: "0", lsfh: "0" },
      { lsfx: "45", lsfh: "0.5" },
      { lsB: "up", lsfx: "20" },
      { lsfx: "30", lsfh: "0" },
      { lsfx: "abc" },
      { dep: "1", lsfx: "1.2", lsfh: "0.3" },
      { dep: "100", lsfx: "120", lsfh: "30" },
      { dep: "1000", lsfx: "1200", lsfh: "300" },
      { dep: "12000", lsfx: "20000", lsfh: "100" },
    ];
    for (const over of views) {
      const html = scr(over);
      const strips = stripsOf(html);
      const labels = labelsOf(html);
      const place = JSON.stringify(over);
      labels.forEach((a, i) => {
        expect([place, a.text, a.x0 >= 0 && a.x1 <= width && a.y0 >= 0 && a.y1 <= height]).toEqual([
          place,
          a.text,
          true,
        ]);
        for (const b of labels.slice(i + 1)) {
          expect([place, a.text, b.text, share(a, b)]).toEqual([place, a.text, b.text, false]);
        }
        for (const s of strips)
          expect([place, a.text, share(a, s)]).toEqual([place, a.text, false]);
      });
      // the swatches (the rects with an outline and the short line of the key) and the boat dot take the room of no text
      const things: Box[] = [
        ...openTags(html, "rect")
          .filter((r) => r.includes("stroke=") && numberOf(r, "y") >= (strips[4]?.y1 ?? 0))
          .map((r) => ({
            x0: numberOf(r, "x"),
            x1: numberOf(r, "x") + numberOf(r, "width"),
            y0: numberOf(r, "y"),
            y1: numberOf(r, "y") + numberOf(r, "height"),
          })),
        ...openTags(html, "line")
          .filter(
            (l) => attrOf(l, "x1") === attrOf(l, "x2") && numberOf(l, "y1") >= (strips[4]?.y1 ?? 0),
          )
          .map((l) => ({
            x0: numberOf(l, "x1"),
            x1: numberOf(l, "x1"),
            y0: numberOf(l, "y1"),
            y1: numberOf(l, "y2"),
          })),
        ...openTags(html, "circle").map((c) => ({
          x0: numberOf(c, "cx") - numberOf(c, "r"),
          x1: numberOf(c, "cx") + numberOf(c, "r"),
          y0: numberOf(c, "cy") - numberOf(c, "r"),
          y1: numberOf(c, "cy") + numberOf(c, "r"),
        })),
      ];
      for (const a of labels) {
        for (const t of things) {
          expect([place, a.text, share(a, t)]).toEqual([place, a.text, false]);
        }
      }
    }
  });

  it("is shorter than the picture with the labels under the fish's ping was, and has no room reserved for them", () => {
    const [, height] = markupBox();
    expect(height).toBeLessThan(214);
    const strips = stripsOf(DEFAULT);
    // the strips, the range line and the key, and nothing between the strips
    expect(height).toBeLessThanOrEqual((strips[4]?.y1 ?? 0) + 40);
  });

  it("draws the picture inside the frame the page's markup gives it", () => {
    const [width, height] = markupBox();
    expect([width, height]).toEqual([...SCR_BOX]);
    expect(width).toBeGreaterThan(340);
    const html = scr();
    const strips = stripsOf(html);
    expect(Math.max(...strips.map((s) => s.x1))).toBeLessThanOrEqual(width);
    expect(Math.max(...strips.map((s) => s.y1))).toBeLessThan(height);
    expect(Math.max(...labelsOf(html).map((l) => l.y1))).toBeLessThanOrEqual(height);
  });

  it("says what the picture shows in the page's markup, and what the rows are under it", () => {
    const markup = readFileSync(`${__dirname}/../index.html`, "utf8");
    const label = /<svg[^>]*id="ls-scr"[^>]*aria-label="([^"]*)"/.exec(markup)?.[1] ?? "";
    expect(label).toMatch(/^Five consecutive pings, one under the other/);
    expect(label).toContain("one continuous view");
    expect(label).toContain("ping 3");
    expect(label).toContain("fish");
    expect(label).toContain("first bottom echo");
    expect(label).toMatch(
      /when there is a fish in the beam and its shadow falls within the range$/,
    );
    expect(markup).toMatch(
      /id="ls-scr"[^>]*><\/svg>\s*<p class="hint">Each row is one ping; bright is a strong echo, dark is none\.<\/p>/,
    );
  });

  it("writes only the picture's html to the strip, as before", () => {
    expect(Object.keys(viewOf()["ls-scr"] ?? {})).toEqual(["html"]);
  });
});

// ---------------------------------------------------------------------------
// The tie of the ping picture to the beam picture above it (decision of 2026-12-07, 00:08, in chat)
// ---------------------------------------------------------------------------

describe("the tie of the ping picture to the beam picture", () => {
  const svg = (over: Over = {}): string => viewOf(over)["ls-svg"]?.html ?? "";
  const scr = (over: Over = {}): string => viewOf(over)["ls-scr"]?.html ?? "";
  const metres = createFormatter("en-US");
  const share = (a: Box, b: Box): boolean =>
    a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

  /** The beam picture's scales for a depth: across, and down (the depth is drawn 2.5 times as tall), and the range. */
  const scale = (over: Over = {}): { H: number; R: number; sc: number; sz: number } => {
    const H = Number(over.dep ?? "10");
    return { H, R: 5 * H, sc: (340 - 2 * 8) / (5 * H), sz: (2.5 * (340 - 2 * 8)) / (5 * H) };
  };

  /** The pills of a picture: each rounded rect, with its box. */
  const pillsOf = (html: string): { tag: string; box: Box }[] =>
    openTags(html, "rect")
      .filter((r) => r.includes('rx="'))
      .map((tag) => ({
        tag,
        box: {
          x0: numberOf(tag, "x"),
          x1: numberOf(tag, "x") + numberOf(tag, "width"),
          y0: numberOf(tag, "y"),
          y1: numberOf(tag, "y") + numberOf(tag, "height"),
        },
      }));

  interface Arc {
    readonly x0: number;
    readonly y0: number;
    readonly rx: number;
    readonly ry: number;
    readonly x1: number;
    readonly y1: number;
  }

  /** The dashed arcs of a beam picture, as their path says them. */
  const arcsOf = (html: string): Arc[] =>
    openTags(html, "path")
      .filter((p) => attrOf(p, "stroke-dasharray") === "4 3")
      .map((p) => {
        const n =
          [
            ...attrOf(p, "d").matchAll(
              /M ([\d.]+),([\d.]+) A ([\d.]+) ([\d.]+) 0 0 1 ([\d.]+),([\d.]+)/g,
            ),
          ][0]
            ?.slice(1)
            .map(Number) ?? [];
        return {
          x0: n[0] ?? Number.NaN,
          y0: n[1] ?? Number.NaN,
          rx: n[2] ?? Number.NaN,
          ry: n[3] ?? Number.NaN,
          x1: n[4] ?? Number.NaN,
          y1: n[5] ?? Number.NaN,
        };
      });

  /** The angle below horizontal, in degrees, of a point of the picture as seen from the transducer in true scale. */
  const angleOf = (x: number, y: number, over: Over = {}): number => {
    const { sc, sz } = scale(over);
    return (Math.atan2((y - 16) / sz, (x - 8) / sc) * 180) / Math.PI;
  };

  /** The distance from the transducer of a point of the picture, in metres, in true scale. */
  const distanceOf = (x: number, y: number, over: Over = {}): number => {
    const { sc, sz } = scale(over);
    return Math.hypot((x - 8) / sc, (y - 16) / sz);
  };

  /** The ticks under the strips of a ping picture: where each stands across, from the strips' left edge, as a share of their width. */
  const ticksOf = (html: string): number[] => {
    const strips = stripsOf(html);
    const end = strips[4]?.y1 ?? 0;
    const width = (strips[0]?.x1 ?? 0) - (strips[0]?.x0 ?? 0);
    return openTags(html, "line")
      .filter((l) => attrOf(l, "x1") === attrOf(l, "x2") && numberOf(l, "y1") === end)
      .map((l) => (numberOf(l, "x1") - (strips[0]?.x0 ?? 0)) / width);
  };

  const SHAPES: readonly (readonly [string, string])[] = [
    "flat",
    "up",
    "down",
    "drop",
    "wave",
    "rock",
  ].flatMap((b) => [[b, "low"] as const, [b, "steep"] as const]);

  it("names the beam by one pill in each picture, with the same name and the same colour", () => {
    const flash = pillsOf(svg());
    const pings = pillsOf(scr());
    expect(flash).toHaveLength(1);
    expect(pings).toHaveLength(1);
    // the same rounded box in the same colours: the tags differ only in where they stand
    const bare = (tag: string): string => tag.replace(/ [xy]="[^"]*"/g, "");
    expect(bare(flash[0]?.tag ?? "")).toBe(bare(pings[0]?.tag ?? ""));
    for (const tag of [flash[0]?.tag ?? "", pings[0]?.tag ?? ""]) {
      expect(attrOf(tag, "fill")).toBe("var(--s1)");
      expect(attrOf(tag, "stroke")).toBe("var(--s1)");
    }
    // the same name in both, inside its pill
    for (const [html, pill] of [
      [svg(), flash[0]],
      [scr(), pings[0]],
    ] as const) {
      const names = labelsOf(html).filter((l) => l.text === "right-side beam");
      expect(names).toHaveLength(1);
      const name = names[0];
      expect(name?.x0).toBeGreaterThanOrEqual((pill?.box.x0 ?? 0) + 2);
      expect(name?.x1).toBeLessThanOrEqual((pill?.box.x1 ?? 0) - 2);
      expect(name?.y0).toBeGreaterThanOrEqual(pill?.box.y0 ?? 0);
      expect(name?.y1).toBeLessThanOrEqual(pill?.box.y1 ?? 0);
    }
  });

  it("gives the pill a colour of the page's style that none of the key's colours is, in the light theme and in the dark one", () => {
    const pill = attrOf(pillsOf(scr())[0]?.tag ?? "", "stroke");
    expect(["var(--accent)", "var(--s5)", "var(--s4)"]).not.toContain(pill);
    // the page gives `--s1` to the SideScan beams, in the light style and in both dark ones
    const markup = readFileSync(`${__dirname}/../index.html`, "utf8");
    expect([...markup.matchAll(/--s1: #[0-9a-f]{6};/g)]).toHaveLength(3);
    expect(readFileSync(`${__dirname}/beams.ts`, "utf8")).toContain('col: "var(--s1)"');
  });

  it("outlines the beam in the pill's colour, over the lit fill, which is as it was", () => {
    const html = svg();
    const outline = openTags(html, "polygon").find((p) => attrOf(p, "stroke") === "var(--s1)");
    expect(outline).toBeDefined();
    expect(attrOf(outline ?? "", "fill")).toBe("none");
    expect(Number(attrOf(outline ?? "", "stroke-width"))).toBeLessThanOrEqual(1.5);
    const points = attrOf(outline ?? "", "points").split(" ");
    expect(points[0]).toBe("8.0,16.0");
    expect(points).toHaveLength(1 + 1401);
    // the lit polygon keeps its fill, and comes before the outline
    expect(html).toContain(`" fill="${LIGHT_S4}" fill-opacity="0.38"/></g>`);
    expect(html.indexOf('fill-opacity="0.38"')).toBeLessThan(html.indexOf('stroke="var(--s1)"'));
  });

  it("draws every added mark in a group of its own that holds no other group, and the fish over them", () => {
    for (const over of [{}, { lsfx: "abc" }, { lsB: "drop", lsA: "steep" }]) {
      const html = svg(over);
      const groups = [...html.matchAll(/<g class="tie">(.*?)<\/g>/g)];
      expect(groups).toHaveLength(2);
      for (const [, inner] of groups) expect(inner).not.toContain("<g");
      expect(html.match(/<g /g)?.length).toBe(1 + 2);
      const hex =
        groups
          .map(([, inner]) => inner)
          .join("")
          .match(/#[0-9a-fA-F]{3,8}\b/g) ?? [];
      expect(hex).toEqual([]);
      if (html.includes("<ellipse")) {
        expect(html.indexOf("<ellipse")).toBeGreaterThan(html.lastIndexOf('<g class="tie">'));
      }
    }
  });

  it("draws an arc for each of 0.2, 0.4, 0.6 and 0.8 of the range, as the ellipse of that distance from the transducer", () => {
    const over: Over = { lsB: "flat", lsA: "low" };
    const { H, R, sc } = scale(over);
    const arcs = arcsOf(svg(over));
    expect(arcs).toHaveLength(4);
    arcs.forEach((a, i) => {
      const d = (i + 1) * 0.2 * R;
      // the radii are the distance in the two scales, the stretched one 2.5 times the other
      expect(a.rx).toBeCloseTo(d * sc, 0);
      expect(a.ry / a.rx).toBeCloseTo(2.5, 2);
      // both ends lie on that ellipse about the transducer
      for (const [x, y] of [
        [a.x0, a.y0],
        [a.x1, a.y1],
      ] as const) {
        expect(((x - 8) / a.rx) ** 2 + ((y - 16) / a.ry) ** 2).toBeCloseTo(1, 2);
        expect(distanceOf(x, y, over)).toBeCloseTo(d, 1);
      }
      // it starts at the beam's upper edge, 6 degrees below horizontal, and ends where it meets the bottom (the
      // beam's lower edge, 60 degrees, for the distance of the depth, which the bottom does not reach)
      expect(angleOf(a.x0, a.y0, over)).toBeCloseTo(6, 0);
      const end = i === 0 ? 60 : (Math.asin(H / d) * 180) / Math.PI;
      expect(angleOf(a.x1, a.y1, over)).toBeCloseTo(end, 0);
    });
  });

  it("draws the arcs only where the beam reaches them: the steep beam over a flat bottom reaches one", () => {
    const over: Over = { lsB: "flat", lsA: "steep" };
    const arcs = arcsOf(svg(over));
    expect(arcs).toHaveLength(1);
    expect(angleOf(arcs[0]?.x0 ?? 0, arcs[0]?.y0 ?? 0, over)).toBeCloseTo(55, 0);
    expect(angleOf(arcs[0]?.x1 ?? 0, arcs[0]?.y1 ?? 0, over)).toBeGreaterThan(89);
    expect(
      labelsOf(svg(over))
        .filter((l) => /^\d+\.\d m$/.test(l.text))
        .map((l) => l.text),
    ).toEqual(["10.0 m"]);
  });

  it.each(SHAPES)(
    "draws, over a %s bottom with the %s beam, one arc for each stretch of the beam that reaches a distance, from where it starts to where it stops",
    (lsB, lsA) => {
      // the beam is cast again here, with the fish taken out: an arc is the stretch of rays, one after another, whose
      // bottom is as far as the distance (or farther), from the first of them to the last
      const over: Over = { lsB, lsA };
      const { H, R, sc } = scale(over);
      const [a1, a2] = lsA === "steep" ? [55, 90] : [6, 60];
      const rays = lsRays(rad(a1), rad(a2), lsBottom(lsB, H, R), null, R);
      const last = rays.length - 1;
      const want: [number, number, number][] = [];
      for (const share of [0.2, 0.4, 0.6, 0.8]) {
        const d = share * R;
        let from = -1;
        for (let k = 0; k <= rays.length; k++) {
          const reach = k <= last && (rays[k]?.g.t ?? 0) >= d * (1 - 1e-9);
          if (reach && from < 0) from = k;
          if (!reach && from >= 0) {
            if (k - 1 > from) {
              want.push([d, a1 + ((a2 - a1) * from) / last, a1 + ((a2 - a1) * (k - 1)) / last]);
            }
            from = -1;
          }
        }
      }
      const got = arcsOf(svg(over)).map((a): [number, number, number] => [
        a.rx / sc,
        angleOf(a.x0, a.y0, over),
        angleOf(a.x1, a.y1, over),
      ]);
      expect(got).toHaveLength(want.length);
      want.forEach(([d, from, to], i) => {
        const [gd, gf, gt] = got[i] ?? [Number.NaN, Number.NaN, Number.NaN];
        expect([lsB, lsA, i, Math.abs(gd - d) < 0.002 * d]).toEqual([lsB, lsA, i, true]);
        expect([lsB, lsA, i, Math.abs(gf - from) < 0.08]).toEqual([lsB, lsA, i, true]);
        expect([lsB, lsA, i, Math.abs(gt - to) < 0.08]).toEqual([lsB, lsA, i, true]);
        // inside the beam
        expect(gf).toBeGreaterThanOrEqual(a1 - 0.1);
        expect(gt).toBeLessThanOrEqual(a2 + 0.1);
      });
    },
  );

  it("writes each arc's distance in the page's length format, beside its start, outside the beam", () => {
    const over: Over = { lsB: "flat", lsA: "low" };
    const { R } = scale(over);
    const arcs = arcsOf(svg(over));
    const labels = labelsOf(svg(over)).filter((l) => /^\d+\.\d m$/.test(l.text));
    expect(labels.map((l) => l.text)).toEqual([0.2, 0.4, 0.6, 0.8].map((s) => metres.m(s * R)));
    labels.forEach((l, i) => {
      const a = arcs[i];
      // within reach of the arc's start, and clear of the beam: all four corners are above its upper edge
      expect(Math.abs((l.x0 + l.x1) / 2 - (a?.x0 ?? 0))).toBeLessThan(45);
      for (const [x, y] of [
        [l.x0, l.y0],
        [l.x1, l.y0],
        [l.x0, l.y1],
        [l.x1, l.y1],
      ] as const) {
        expect(angleOf(x, y, over)).toBeLessThan(6);
      }
    });
  });

  it("writes the same distances under the strips, as ticks at the same shares of the range, with 0 at the left edge and the range at the right edge", () => {
    const html = scr();
    const strips = stripsOf(html);
    expect(ticksOf(html).map((s) => Math.round(s * 1000) / 1000)).toEqual([
      0, 0.2, 0.4, 0.6, 0.8, 1,
    ]);
    const under = labelsOf(html).filter(
      (l) => l.y0 >= (strips[4]?.y1 ?? 0) && l.y0 < (strips[4]?.y1 ?? 0) + KEY_BELOW,
    );
    // the numbers of the page's length format, the unit once, after the 0
    expect(under.map((l) => l.text)).toEqual(["0 m", "10.0", "20.0", "30.0", "40.0", "50.0"]);
    // the 0 is centred on the strips' left edge, the unit after it; the range's number ends at their right edge
    expect((under[0]?.x0 ?? 0) + textWidth(1, 11) / 2).toBeCloseTo(strips[0]?.x0 ?? 0, 1);
    expect(under.at(-1)?.x1).toBeCloseTo(strips[0]?.x1 ?? 0, 1);
    // each number between stands centred under its tick
    const x0 = strips[0]?.x0 ?? 0;
    const width = (strips[0]?.x1 ?? 0) - x0;
    under.slice(1, -1).forEach((l, i) => {
      expect(((l.x0 + l.x1) / 2 - x0) / width).toBeCloseTo(ticksOf(html)[i + 1] ?? 0, 2);
    });
  });

  it.each([
    ["1 m deep", { dep: "1" }],
    ["10 m deep", { dep: "10" }],
    ["30 m deep", { dep: "30", lsfx: "70", lsfh: "5" }],
  ] as const)(
    "marks one distance with an arc above and a tick below, the same in both pictures (%s)",
    (_label, over) => {
      const { R, sc } = scale(over);
      const arcs = arcsOf(svg(over));
      const ticks = ticksOf(scr(over));
      expect(arcs.length).toBeGreaterThan(0);
      for (const a of arcs) {
        const d = a.rx / sc;
        const tick = ticks.map((s) => s * R).find((t) => Math.abs(t - d) < 0.005 * R);
        expect(tick).toBeDefined();
      }
      // and the words: an arc's distance reads as the number of the tick's under the strips
      const above = labelsOf(svg(over))
        .filter((l) => /^\d+(\.\d+)? m$/.test(l.text))
        .map((l) => l.text.replace(/ m$/, ""));
      const below = labelsOf(scr(over)).map((l) => l.text);
      expect(above.length).toBeGreaterThan(0);
      for (const text of above) expect(below).toContain(text);
    },
  );

  it("writes every distance under the strips at depths with long numbers, as far as they do not touch, keeps every tick, and always writes 0 and the range", () => {
    const strips = (html: string): string[] => {
      const s = stripsOf(html);
      return labelsOf(html)
        .filter((l) => l.y0 >= (s[4]?.y1 ?? 0) && l.y0 < (s[4]?.y1 ?? 0) + KEY_BELOW)
        .map((l) => l.text);
    };
    // 500 m of range and 5 characters a number: all six
    const deep = scr({ dep: "100", lsfx: "120", lsfh: "30" });
    expect(strips(deep)).toEqual(["0 m", "100.0", "200.0", "300.0", "400.0", "500.0"]);
    // 60000 m of range and 7 characters: the number at 0.8 would touch the range's
    const deepest = scr({ dep: "12000", lsfx: "20000", lsfh: "100" });
    expect(strips(deepest)).toEqual(["0 m", "12000.0", "24000.0", "36000.0", "60000.0"]);
    expect(ticksOf(deepest)).toHaveLength(6);
    // the arc above has room for its text
    expect(labelsOf(svg({ dep: "12000" })).map((l) => l.text)).toContain("48000.0 m");
  });

  it("puts a fish drawn in the beam picture and its echo in the ping picture between the same arcs and ticks", () => {
    // [depth, fish distance, fish height, the number of the arcs at or before the fish: the fish is past that many]
    const cases: readonly (readonly [string, string, string, number])[] = [
      ["10", "14", "1", 1],
      ["10", "25", "3", 2],
      ["10", "35", "3", 3],
      ["10", "45", "2", 4],
      ["30", "70", "5", 2],
      ["30", "130", "8", 4],
      ["1", "2.5", "0.2", 2],
    ];
    for (const [dep, lsfx, lsfh, past] of cases) {
      const over: Over = { dep, lsfx, lsfh, lsB: "flat", lsA: "low" };
      const { H, R, sc } = scale(over);
      const place = JSON.stringify(over);
      // where the beam picture draws the fish: its centre, as a distance from the transducer in true scale
      const fish = openTags(svg(over), "ellipse")[0] ?? "";
      const centre = distanceOf(numberOf(fish, "cx"), numberOf(fish, "cy"), over);
      const fl = Math.max(0.8, 0.12 * H);
      expect([
        place,
        Math.abs(centre - Math.hypot(Number(lsfx), H - Number(lsfh) - fl * 0.22)) < 0.1,
      ]).toEqual([place, true]);
      const arcs = arcsOf(svg(over)).map((a) => a.rx / sc);
      expect(arcs).toHaveLength(4);
      const inPicture = arcs.filter((d) => d <= centre).length;
      // where the ping picture draws its echo: the fish's cells in the middle strip, as a distance from the strips' left edge
      const html = scr(over);
      const strips = stripsOf(html);
      const bins = (strips[2]?.cells ?? [])
        .filter((c) => c.endsWith(FISH_CELL))
        .map((c) => Number(c.split("|")[0]));
      expect([place, bins.length > 0]).toEqual([place, true]);
      const echo = ((bins.reduce((s, b) => s + b, 0) / bins.length + 0.5) / 320) * R;
      const inStrips = ticksOf(html)
        .slice(1, 5)
        .filter((s) => s * R <= echo).length;
      expect([place, inPicture, inStrips]).toEqual([place, past, past]);
    }
  });

  it("keeps every text of the beam picture and its pill clear of the others, of the arcs, of the transducer and of the picture's edge, and outside the beam", () => {
    for (const [lsB, lsA] of SHAPES) {
      for (const dep of ["1", "10", "100"]) {
        for (const fish of [{}, { lsfx: "abc" }]) {
          const over: Over = { lsB, lsA, dep, ...fish };
          const view = viewOf(over);
          const html = view["ls-svg"]?.html ?? "";
          const [, , width, height] = (view["ls-svg"]?.attrs?.viewBox ?? "0 0 0 0")
            .split(" ")
            .map(Number);
          const place = JSON.stringify(over);
          const pill = pillsOf(html);
          expect([place, pill.length]).toEqual([place, 1]);
          // the pill's name stands inside the pill's box: the box stands for both
          const boxes: [string, Box][] = [
            ...labelsOf(html)
              .filter((l) => l.text !== "right-side beam")
              .map((l): [string, Box] => [l.text, l]),
            ["pill", pill[0]?.box ?? { x0: 0, x1: 0, y0: 0, y1: 0 }],
          ];
          // the words the picture had stay where they were: the pill and the distances are clear of them
          boxes.forEach(([a, boxA], i) => {
            expect([
              place,
              a,
              boxA.x0 >= 0 && boxA.x1 <= (width ?? 0) && boxA.y0 >= 0 && boxA.y1 <= (height ?? 0),
            ]).toEqual([place, a, true]);
            for (const [b, boxB] of boxes.slice(i + 1)) {
              expect([place, a, b, share(boxA, boxB)]).toEqual([place, a, b, false]);
            }
          });
          // the transducer's dot and the arcs take the room of no text and no pill
          const dot = openTags(html, "circle")[0] ?? "";
          const things: Box[] = [
            {
              x0: numberOf(dot, "cx") - 4,
              x1: numberOf(dot, "cx") + 4,
              y0: numberOf(dot, "cy") - 4,
              y1: numberOf(dot, "cy") + 4,
            },
          ];
          for (const a of arcsOf(html)) {
            for (let k = 0; k <= 40; k++) {
              const t =
                (angleOf(a.x0, a.y0, over) +
                  ((angleOf(a.x1, a.y1, over) - angleOf(a.x0, a.y0, over)) * k) / 40) *
                (Math.PI / 180);
              const x = 8 + a.rx * Math.cos(t);
              const y = 16 + a.ry * Math.sin(t);
              things.push({ x0: x, x1: x, y0: y, y1: y });
            }
          }
          for (const [a, boxA] of boxes.filter(
            ([text]) => text !== "transducer (the flashlight)" && !text.includes(" deep · "),
          )) {
            for (const t of things) expect([place, a, share(boxA, t)]).toEqual([place, a, false]);
            // outside the beam: every corner of the box is off the beam's wedge, on the side of the upper edge
            for (const [x, y] of [
              [boxA.x0, boxA.y0],
              [boxA.x1, boxA.y0],
              [boxA.x0, boxA.y1],
              [boxA.x1, boxA.y1],
            ] as const) {
              expect([place, a, angleOf(x, y, over) < (lsA === "steep" ? 55 : 6)]).toEqual([
                place,
                a,
                true,
              ]);
            }
          }
        }
      }
    }
  });

  it("keeps the fish's drawing clear of the pill and the distances in the page as it starts", () => {
    const html = svg();
    const fish = openTags(html, "ellipse")[0] ?? "";
    const box: Box = {
      x0: numberOf(fish, "cx") - numberOf(fish, "rx"),
      x1: numberOf(fish, "cx") + numberOf(fish, "rx"),
      y0: numberOf(fish, "cy") - numberOf(fish, "ry"),
      y1: numberOf(fish, "cy") + numberOf(fish, "ry"),
    };
    for (const l of labelsOf(html)) expect([l.text, share(box, l)]).toEqual([l.text, false]);
    expect(share(box, pillsOf(html)[0]?.box ?? box)).toBe(false);
  });

  it("is the same arcs at every depth, and one pill of one size, the picture being drawn in shares of the depth", () => {
    for (const [lsB, lsA] of SHAPES) {
      const at = (dep: string): string[] => [
        ...arcsOf(svg({ lsB, lsA, dep })).map((a) => JSON.stringify(a)),
        ...pillsOf(svg({ lsB, lsA, dep })).map(
          (p) => `${Math.round(p.box.x1 - p.box.x0)}x${Math.round(p.box.y1 - p.box.y0)}`,
        ),
      ];
      expect(at("1")).toEqual(at("10"));
      expect(at("100")).toEqual(at("10"));
    }
  });

  it("writes none of it while the depth fails", () => {
    const view = viewOf({ dep: "0" });
    expect(view["ls-svg"]?.html).toBe("");
    expect(view["ls-scr"]?.html).toBe("");
  });
});
