/**
 * The compared views against the earlier page (legacy/src/p2.js, lines 973 to
 * 1356), in two ways. The expected values of the first part were printed by
 * those lines themselves, run unchanged in Node against a stand-in for the
 * page's elements, its style and the canvas, in en-US and in sv-SE. The second
 * part compares what the views write and what the painter draws with what the
 * earlier page wrote and drew when it was recorded in a browser
 * (`fixtures/legacy/`), in every scenario of the set.
 *
 * The recording browser (Chromium 153) rounds `Math.sin`, `Math.cos`,
 * `Math.tan`, `Math.atan`, `Math.asin` and `Math.acos` correctly, which Node 22
 * does not always do: of the 3,702 calls of the first four that the earlier
 * lines make in the recorded scenarios, 94 give another last bit in Node 22.
 * The numbers the views write are not rounded (the lines of a footprint, the
 * coordinates of a polygon), so a test of them depends on that bit. Every test
 * of this file therefore runs with those six functions replaced by correctly
 * rounded ones (`browserMath`), as the expected values were printed; the
 * module itself uses `Math` as the engine has it.
 */

import {
  type AtGeometry,
  atFootTxt,
  atGeo,
  beamList,
  beamRays,
  behindView,
  bRange,
  buildScene,
  cmpList,
  compareView,
  fanTriangles,
  footprintView,
  KEYS,
  paintScene,
  rtag,
  sideView,
} from "./beams";
import { createFormatter, DASH_DOTTED, lineStyle } from "./format";
import { equipment, parseSettings } from "./settings";
import { livePreset, merged, namesOf, primary, THICKNESS, TRANSDUCERS } from "./transducers";
import type {
  Cone,
  Ctx2D,
  RawFields,
  SavedValue,
  Scene3d,
  Scene3dState,
  SectionView,
  Surface,
} from "./types";

// ---------------------------------------------------------------------------
// The browser's rounding of the functions of Math that the earlier lines use
// ---------------------------------------------------------------------------

/** Bits after the point of the fixed-point numbers the rounding is worked in. */
const FIXED_BITS = 320n;
const ONE = 1n << FIXED_BITS;

/** arctan(1/n) in fixed point, for a whole number n. */
function atanInverse(n: bigint): bigint {
  const n2 = n * n;
  let term = ONE / n;
  let sum = term;
  for (let k = 1n; term !== 0n; k++) {
    term /= n2;
    const part = term / (2n * k + 1n);
    sum += k % 2n === 1n ? -part : part;
  }
  return sum;
}

/** Pi in fixed point, by Machin's formula. */
const PI_FIXED = 4n * (4n * atanInverse(5n) - atanInverse(239n));
const HALF_PI_FIXED = PI_FIXED >> 1n;

/** A finite number as a fixed-point whole number, exactly. */
function toFixed(x: number): bigint {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  const bits = view.getBigUint64(0);
  const sign = bits >> 63n ? -1n : 1n;
  const exponent = Number((bits >> 52n) & 0x7ffn);
  let mantissa = bits & ((1n << 52n) - 1n);
  let power = -1074;
  if (exponent !== 0) {
    mantissa |= 1n << 52n;
    power = exponent - 1075;
  }
  const shift = BigInt(power) + FIXED_BITS;
  return sign * (shift >= 0n ? mantissa << shift : mantissa >> -shift);
}

/** A fixed-point number as the nearest number. */
const fromFixed = (v: bigint): number => Number(v) / 2 ** Number(FIXED_BITS);

/** Sine and cosine of a fixed-point number between -pi/4 and pi/4. */
function sinCosSmall(r: bigint): [bigint, bigint] {
  const r2 = (r * r) >> FIXED_BITS;
  let s = 0n;
  let term = r;
  for (let m = 0n; term !== 0n; m++) {
    s += m % 2n === 0n ? term : -term;
    term = (term * r2) >> FIXED_BITS;
    term /= (2n * m + 2n) * (2n * m + 3n);
  }
  let c = 0n;
  term = ONE;
  for (let m = 0n; term !== 0n; m++) {
    c += m % 2n === 0n ? term : -term;
    term = (term * r2) >> FIXED_BITS;
    term /= (2n * m + 1n) * (2n * m + 2n);
  }
  return [s, c];
}

/** The quarter turns nearest to a fixed-point number, and what is left of it. */
function quarters(fx: bigint): [bigint, bigint] {
  const half = HALF_PI_FIXED >> 1n;
  const q = fx < 0n ? -((-fx + half) / HALF_PI_FIXED) : (fx + half) / HALF_PI_FIXED;
  return [q, fx - q * HALF_PI_FIXED];
}

/** Sine and cosine of a number, correctly rounded. */
function crSinCos(x: number): [number, number] {
  const [q, r] = quarters(toFixed(x));
  const [s, c] = sinCosSmall(r);
  const turn = ((q % 4n) + 4n) % 4n;
  const pick: [bigint, bigint] =
    turn === 0n ? [s, c] : turn === 1n ? [c, -s] : turn === 2n ? [-s, -c] : [-c, s];
  return [fromFixed(pick[0]), fromFixed(pick[1])];
}

/** Integer square root. */
function isqrt(n: bigint): bigint {
  if (n < 2n) return n;
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

/** Arctangent of a fixed-point number. */
function atanFixed(v: bigint): bigint {
  if (v < 0n) return -atanFixed(-v);
  if (v > ONE) return HALF_PI_FIXED - atanFixed((ONE << FIXED_BITS) / v);
  let halvings = 0n;
  let x = v;
  while (x > ONE >> 6n) {
    x = (x << FIXED_BITS) / (ONE + isqrt(ONE * ONE + x * x));
    halvings++;
  }
  const x2 = (x * x) >> FIXED_BITS;
  let sum = 0n;
  let term = x;
  for (let k = 0n; term !== 0n; k++) {
    const part = term / (2n * k + 1n);
    sum += k % 2n === 0n ? part : -part;
    term = (term * x2) >> FIXED_BITS;
  }
  return sum << halvings;
}

/** Arcsine of a fixed-point number from -1 to 1. */
function asinFixed(fx: bigint): bigint {
  if (fx === ONE) return HALF_PI_FIXED;
  if (fx === -ONE) return -HALF_PI_FIXED;
  return atanFixed((fx << FIXED_BITS) / isqrt(ONE * ONE - fx * fx));
}

const crSin = (x: number): number => crSinCos(x)[0];
const crCos = (x: number): number => crSinCos(x)[1];

function crTan(x: number): number {
  const [q, r] = quarters(toFixed(x));
  const [s, c] = sinCosSmall(r);
  const [top, bottom] = q % 2n === 0n ? [s, c] : [-c, s];
  return fromFixed((top << FIXED_BITS) / bottom);
}

const crAtan = (x: number): number => fromFixed(atanFixed(toFixed(x)));
const crAsin = (x: number): number =>
  Math.abs(x) <= 1 ? fromFixed(asinFixed(toFixed(x))) : Number.NaN;
const crAcos = (x: number): number =>
  Math.abs(x) <= 1 ? fromFixed(HALF_PI_FIXED - asinFixed(toFixed(x))) : Number.NaN;

/** A function of one number that is worked out once for each number it is given; 0, NaN and the infinities are the engine's. */
function remembered(
  own: (x: number) => number,
  engine: (x: number) => number,
): (x: number) => number {
  const seen = new Map<number, number>();
  return (x) => {
    if (x === 0 || !Number.isFinite(x)) return engine(x);
    let v = seen.get(x);
    if (v === undefined) {
      v = own(x);
      seen.set(x, v);
    }
    return v;
  };
}

const ENGINE = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  atan: Math.atan,
  asin: Math.asin,
  acos: Math.acos,
};

beforeAll(() => {
  Math.sin = remembered(crSin, ENGINE.sin);
  Math.cos = remembered(crCos, ENGINE.cos);
  Math.tan = remembered(crTan, ENGINE.tan);
  Math.atan = remembered(crAtan, ENGINE.atan);
  Math.asin = remembered(crAsin, ENGINE.asin);
  Math.acos = remembered(crAcos, ENGINE.acos);
});

afterAll(() => {
  Object.assign(Math, ENGINE);
});

describe("the browser's rounding that the tests run with", () => {
  it("gives the numbers Chromium 153 gave where Node 22 gives another last bit", () => {
    // Each row was asked of Chromium 153 and of Node 22: the browser's number, then Node's.
    const cases: [string, number, number, number][] = [
      ["sin", 2.0943951023931957, 0.8660254037844385, 0.8660254037844386],
      ["sin", -2.1598449493429825, -0.8314696123025455, -0.8314696123025453],
      ["cos", -0.9890199094634535, 0.5495089780708059, 0.549508978070806],
      ["cos", 0.7417649320975901, 0.737277336810124, 0.7372773368101241],
      ["atan", 3.666060555964672, 1.3045023096767137, 1.3045023096767139],
    ];
    for (const [fn, x, browser] of cases) {
      const f = Math[fn as "sin" | "cos" | "atan"];
      expect(f(x)).toBe(browser);
    }
  });

  it("keeps the sign of zero and passes on what is not finite", () => {
    expect(Object.is(Math.sin(-0), -0)).toBe(true);
    expect(Math.cos(0)).toBe(1);
    expect(Math.tan(Number.NaN)).toBeNaN();
    expect(Math.asin(2)).toBeNaN();
    expect(Math.acos(-2)).toBeNaN();
    expect(Math.atan(Number.POSITIVE_INFINITY)).toBe(Math.PI / 2);
  });
});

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

/** The custom properties of the page's root in the light scheme, as the recorder resolved them. */
const LIGHT: Readonly<Record<string, string>> = {
  "--accent": "#9a5a00",
  "--accent-soft": "#f5e7d0",
  "--bad": "#a8261d",
  "--bg": "#eef2f1",
  "--c": "",
  "--c2d": "#2a78d6",
  "--cds": "#eb6834",
  "--fg": "#14201e",
  "--font-body": "'Barlow', system-ui, -apple-system, 'Segoe UI', sans-serif",
  "--font-data": "'JetBrains Mono', ui-monospace, 'SFMono-Regular', Menlo, monospace",
  "--font-display": "'Barlow Semi Condensed', 'Arial Narrow', 'Helvetica Neue', sans-serif",
  "--ground": "#d9d2c3",
  "--line": "#c8d2cf",
  "--muted": "#56645f",
  "--s1": "#2a78d6",
  "--s2": "#eb6834",
  "--s3": "#1baf7a",
  "--s4": "#c98500",
  "--s5": "#d55181",
  "--s6": "#4a3aa7",
  "--s7": "#e34948",
  "--s8": "#008300",
  "--surface": "#ffffff",
  "--water": "#2f6f86",
};

/** The 3D view as the page starts with it. */
const START_3D = { yaw: -0.6, pitch: 0.45, zoom: 1, zx: 1 };

/** The ids of the beams the page can list, in the order it lists them. */
const BEAM_IDS = [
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
] as const;

/** Which beams are ticked when a first visitor opens the section: all but the second and third side fan. */
const TICKED_AT_START: Readonly<Record<string, boolean>> = Object.fromEntries(
  BEAM_IDS.map((id) => [id, !/^side[12]/.test(id)]),
);

const ALL: Readonly<Record<string, boolean>> = Object.fromEntries(BEAM_IDS.map((id) => [id, true]));
const NONE: Readonly<Record<string, boolean>> = Object.fromEntries(
  BEAM_IDS.map((id) => [id, false]),
);
const only = (...ids: string[]): Record<string, boolean> => ({
  ...NONE,
  ...Object.fromEntries(ids.map((id) => [id, true])),
});

/**
 * The first transducer joined with any second one, as the earlier page's `PC` joins them: also a
 * second of another brand. The page itself takes only a second of the first one's brand;
 * the numbers below are of the joined presets, so they hold for any pair.
 */
function combined(first: string, second: string): ReturnType<typeof merged> {
  const s = Object.entries(TRANSDUCERS).find(([key]) => key === second)?.[1];
  return s && second !== first ? merged(primary(first), s) : primary(first);
}

/**
 * The combination of two transducers as the earlier page made it, taken from
 * the combination the page makes now (the one difference of the decision of
 * 2026-12-02): a frequency both have is listed once, with the first one's
 * figures and no mark, and the second one's row for it (one of the last rows of the list) is left out. The
 * recording holds the earlier lists, and so the earlier beams.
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

/**
 * The fields of the page as it starts, for the given transducers, with some
 * changed: each angle field holds its preset's angle (legacy lines 209 to 220).
 * `earlier`: the lists are those of the earlier page (`earlierCombination`).
 */
function fieldsOf(
  over: RawFields,
  first: string,
  second: string,
  live: string,
  earlier = false,
): RawFields {
  const p = (earlier ? earlierCombination : combined)(first, second);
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
    ssalign: "inner",
    atw: String(l.w),
    att: String(l.t),
  };
  for (const [i, c] of p.cone.entries()) fields[`cone${i}`] = String(c.a);
  for (const [i, c] of p.down.entries()) fields[`down${i}`] = String(c.a);
  for (const [i, c] of p.side.entries()) fields[`side${i}`] = String(c.a);
  return { ...fields, ...over };
}

/** What a case of the first part sets: the transducers, the fields that differ, the beams ticked and the locale. */
interface Case {
  readonly name: string;
  readonly first?: string;
  readonly second?: string;
  readonly live?: string;
  readonly over?: RawFields;
  readonly behind?: Readonly<Record<string, boolean>>;
  readonly locale?: string;
}

const CASES: readonly Case[] = [
  { name: "start" },
  { name: "all beams ticked", behind: ALL },
  { name: "none ticked", behind: NONE },
  { name: "sv-SE", locale: "sv-SE", behind: ALL },
  { name: "deep water, 60 m", over: { dep: "60" }, behind: ALL },
  { name: "shallow water, 0.4 m", over: { dep: "0.4" }, behind: ALL },
  { name: "side range under the depth", over: { ssr: "5" }, behind: ALL },
  {
    name: "side range 100, over the 91 m of the first frequency",
    over: { ssr: "100" },
    behind: ALL,
  },
  { name: "live range under the depth", over: { atr: "8" }, behind: ALL },
  { name: "live range equal to the depth", over: { atr: "10" }, behind: ALL },
  {
    name: "live range the next number over the depth",
    over: { atr: "10.000000000000002" },
    behind: ALL,
  },
  { name: "live fan 180 degrees", over: { atw: "180" }, behind: ALL },
  { name: "live fan just under 180 degrees", over: { atw: "179.999999999" }, behind: ALL },
  {
    name: "live fan 179.99999994, just short of a ring",
    over: { atw: "179.99999994" },
    behind: ALL,
  },
  { name: "live fan 179.99999995, just a ring", over: { atw: "179.99999995" }, behind: ALL },
  { name: "live fan 20 degrees, slice 5", over: { atw: "20", att: "5" }, behind: ALL },
  { name: "live mounts at the edges", over: { atsb: "0", atfa: "90" }, behind: ALL },
  { name: "live mounts steep", over: { atsb: "89.5", atfa: "0" }, behind: ALL },
  { name: "live slice 89.9 degrees", over: { att: "89.9" }, behind: ALL },
  { name: "side fans aimed at the center line", over: { ssalign: "center" }, behind: ALL },
  { name: "side upper edge 0", over: { sso: "0" }, behind: ALL },
  { name: "only the side fans", behind: only("side0", "side1") },
  {
    name: "Humminbird pair, MEGA Live 2",
    first: "hb_xm9hw",
    second: "hb_xm14hw",
    live: "ml2",
    behind: ALL,
  },
  {
    name: "Humminbird single, one live transducer",
    first: "hb_xm920",
    live: "ml2",
    over: { "at-n": "1" },
    behind: ALL,
  },
  { name: "other preset", first: "other", live: "other", behind: ALL },
  {
    name: "Lowrance nose cone, two live transducers",
    first: "lowrance_nose",
    live: "at2xl",
    behind: ALL,
  },
  { name: "sonars not equipped", over: { "eq-ss": false, "eq-ds": false }, behind: ALL },
  {
    name: "only live sonar equipped",
    over: { "eq-ss": false, "eq-ds": false, "eq-2d": false },
    behind: ALL,
  },
  {
    name: "depth 305 m, the 2D cones' own limit",
    over: { dep: "305" },
    behind: only("cone0", "cone1"),
  },
  {
    name: "depth the next number over 305",
    over: { dep: "305.00000000000006" },
    behind: only("cone0", "cone1"),
  },
  {
    name: "depth the next number under 305",
    over: { dep: "304.99999999999994" },
    behind: only("cone0", "cone1"),
  },
  {
    name: "a depth under the cones' limit, 304",
    over: { dep: "304" },
    behind: only("cone0", "cone1"),
  },
  {
    name: "depth equal to a down fan's limit, 46",
    over: { dep: "46", ssr: "100" },
    behind: ALL,
  },
  { name: "invalid depth", over: { dep: "0" }, behind: ALL },
  { name: "invalid side angles", over: { side0: "200" }, behind: ALL },
  { name: "invalid cone angle", over: { cone0: "130" }, behind: ALL },
  { name: "invalid down angles", over: { down0: "160" }, behind: ALL },
  { name: "invalid live settings", over: { atw: "0" }, behind: ALL },
  { name: "invalid live range", over: { atr: "-1" }, behind: ALL },
  { name: "invalid mount", over: { atsb: "95" }, behind: ALL },
];

/** The cases a view draws: those the page does not stop at a message of Settings. */
const INVALID = new Set([
  "invalid depth",
  "invalid side angles",
  "invalid cone angle",
  "invalid down angles",
  "invalid live settings",
  "invalid live range",
  "invalid mount",
]);
const DRAWN = CASES.filter((c) => !INVALID.has(c.name));

const caseNamed = (name: string): Case => {
  const found = CASES.find((c) => c.name === name);
  if (found === undefined) throw new Error(`no case ${name}`);
  return found;
};

/**
 * What the views get for a case. `earlier`: the transducers have the earlier
 * page's lists, for the values that the earlier lines printed (the order of
 * the arithmetic, `expectSection`).
 */
function inputOf(c: Case, colours: Readonly<Record<string, string>> = LIGHT, earlier = false) {
  const first = c.first ?? "lowrance";
  const second = c.second ?? "";
  const live = c.live ?? "at2";
  const fields = fieldsOf(c.over ?? {}, first, second, live, earlier);
  return inputFromFields(
    fields,
    { ...TICKED_AT_START, ...c.behind },
    c.locale ?? "en-US",
    colours,
    earlier,
  );
}

/** What the views get for the fields of a page and its ticked beams. */
function inputFromFields(
  fields: RawFields,
  behind: Readonly<Record<string, boolean>>,
  locale: string,
  colours: Readonly<Record<string, string>>,
  earlier = false,
) {
  const first = String(fields["img-p"]);
  const live = String(fields["live-p"]);
  const local: Record<string, number | string> = {};
  if (typeof fields.ssalign === "string") local.ssalign = fields.ssalign;
  return {
    settings: parseSettings(
      fields,
      (earlier ? earlierCombination : combined)(first, String(fields["img-s"])),
    ),
    eq: equipment(fields, livePreset(live)),
    ui: { behind },
    names: namesOf(first, live),
    local,
    theme: { colours },
    scene3d: START_3D,
    fmt: createFormatter(locale),
  };
}

/** A result list as "term=value" for each row, when the html is nothing else. */
function rows(html: string): { list: string[]; count: number } | undefined {
  const found = [...html.matchAll(/<div><dt>([^<]*)<\/dt><dd>([^<]*)<\/dd><\/div>/g)];
  if (found.length === 0 || found.map(([row]) => row).join("") !== html) return undefined;
  return { list: found.map(([, term, value]) => `${term}=${value}`), count: found.length };
}

/** The texts a picture shows, in the order they stand in its html. */
const textsOf = (html: string): string[] =>
  [...html.matchAll(/>([^<]*)<\/text>/g)].map(([, text]) => String(text));

/** From this length an html is told as its digest and length. */
const LONG = 160;

/**
 * What was written to one element, as one line: `t:` its text, `r:` the rows
 * of a result list (all of them with `full`, else their number and the digest
 * of the html), `h:` any other html (a long one as its digest and length, and
 * with `full` after `x:` the texts it shows), whether it is hidden, and its
 * attributes.
 */
function told(p: SectionView[string], full: boolean): string {
  const parts: string[] = [];
  if (p.text !== undefined) parts.push(`t:${p.text}`);
  if (p.html !== undefined) {
    const list = rows(p.html);
    if (list) parts.push(full ? `r:${list.list.join("|")}` : `r:${list.count}:${fnv1a(p.html)}`);
    else if (p.html.length > LONG) {
      parts.push(
        `h:${fnv1a(p.html)}:${p.html.length}${full ? ` x:${textsOf(p.html).join("|")}` : ""}`,
      );
    } else parts.push(`h:${p.html}`);
  }
  if (p.hidden !== undefined) parts.push(p.hidden ? "[hidden]" : "[shown]");
  if (p.attrs !== undefined) {
    const attrs = Object.entries(p.attrs).sort(([a], [b]) => (a < b ? -1 : 1));
    parts.push(`{${attrs.map(([name, value]) => `${name}=${value}`).join(",")}}`);
  }
  return parts.join(" ");
}

/** What stands for an element the view does not write. */
const NOT = "(not written)";

/** The cases whose result rows are told in full. */
const FULL_ROWS = new Set([
  "start",
  "all beams ticked",
  "sv-SE",
  "deep water, 60 m",
  "shallow water, 0.4 m",
  "side range 100, over the 91 m of the first frequency",
  "Humminbird pair, MEGA Live 2",
  "depth the next number under 305",
  "depth the next number over 305",
  "none ticked",
]);

/** What a view writes to some elements, as `told` tells it. */
const toldOf = (view: SectionView, keys: readonly string[], full: boolean): string[] =>
  keys.map((key) => {
    const patch = view[key];
    return patch ? told(patch, full) : NOT;
  });

// ---------------------------------------------------------------------------
// The first part: against the earlier lines run in Node
// ---------------------------------------------------------------------------

describe("the beams of the page (beamList, lines 975 to 986)", () => {
  /** A beam as the earlier lines made it, written out. */
  const asJson = (list: readonly object[]): string[] => list.map((b) => JSON.stringify(b));
  const listOf = (name: string) => {
    const input = inputOf(caseNamed(name));
    return asJson(beamList(input.settings, input.names));
  };

  it("lists a Lowrance transducer with ActiveTarget 2, the first side fan dotted", () => {
    expect(listOf("start")).toEqual([
      '{"id":"side0","eq":"ss","name":"SideScan 455 kHz CHIRP","maxr":91,"kf":1,"col":"var(--s1)","dash":"2 3"}',
      '{"id":"side1","eq":"ss","name":"SideScan 1075 kHz CHIRP","maxr":46,"kf":0.4235294117647059,"col":"var(--s1)","dash":"6 4"}',
      '{"id":"cone0","eq":"2d","name":"2D Medium CHIRP 83 kHz","maxr":305,"kind":"cone","ang":50,"col":"var(--s3)","dash":""}',
      '{"id":"cone1","eq":"2d","name":"2D High CHIRP 200 kHz","maxr":305,"kind":"cone","ang":20,"col":"var(--s2)","dash":""}',
      '{"id":"down0","eq":"ds","name":"DownScan 700 kHz CHIRP","maxr":46,"kind":"fan","ang":51,"th":3,"col":"var(--s4)","dash":"6 4"}',
      '{"id":"down1","eq":"ds","name":"DownScan 1200 kHz CHIRP","maxr":27,"kind":"fan","ang":30,"th":3,"col":"var(--s5)","dash":"6 4"}',
      '{"id":"live","eq":"at","name":"ActiveTarget 2 Down, fan across","kind":"at","ang":135,"th":18,"rot":false,"col":"var(--s7)","dash":"10 3 2 3"}',
      '{"id":"livel","eq":"at","name":"ActiveTarget 2 Down, fan along keel","kind":"at","ang":135,"th":18,"rot":true,"col":"var(--s8)","dash":"10 3 2 3"}',
      '{"id":"livef","eq":"at","name":"ActiveTarget 2 Forward","kind":"at","mode":"F","ang":135,"th":18,"col":"var(--s2)","dash":"10 3 2 3"}',
      '{"id":"lives","eq":"at","name":"Scout","kind":"at","mode":"S","ang":135,"th":18,"col":"var(--s5)","dash":"10 3 2 3"}',
      '{"id":"livew","eq":"atw","name":"Scout Wide (two units)","kind":"at","mode":"W","ang":135,"th":18,"col":"var(--s6)","dash":"10 3 2 3"}',
    ]);
  });

  it("lists two Humminbird transducers with a side fan, cone and down fan for each frequency of each, the shared ones named by their transducer", () => {
    expect(listOf("Humminbird pair, MEGA Live 2")).toEqual([
      '{"id":"side0","eq":"ss","name":"Side Imaging 455 kHz (XM 9 HW)","maxr":244,"kf":1,"col":"var(--s1)","dash":"2 3"}',
      '{"id":"side1","eq":"ss","name":"Side Imaging 800 kHz (XM 9 HW)","maxr":76,"kf":1,"col":"var(--s1)","dash":"6 4"}',
      '{"id":"side2","eq":"ss","name":"Side Imaging MEGA Imaging+ (XM 9 HW)","maxr":122,"kf":1,"col":"var(--s1)","dash":"2 3"}',
      '{"id":"side3","eq":"ss","name":"Side Imaging 455 kHz (XM 14 HW)","maxr":244,"kf":1,"col":"var(--s1)","dash":"2 3"}',
      '{"id":"side4","eq":"ss","name":"Side Imaging 800 kHz (XM 14 HW)","maxr":76,"kf":0.6395348837209303,"col":"var(--s1)","dash":"2 3"}',
      '{"id":"side5","eq":"ss","name":"Side Imaging MEGA Imaging+ (XM 14 HW)","maxr":152,"kf":1,"col":"var(--s1)","dash":"2 3"}',
      '{"id":"cone0","eq":"2d","name":"2D CHIRP Wide 140–200 kHz (XM 9 HW)","kind":"cone","ang":42,"col":"var(--s3)","dash":""}',
      '{"id":"cone1","eq":"2d","name":"2D CHIRP Narrow 180–240 kHz (XM 9 HW)","kind":"cone","ang":25,"col":"var(--s2)","dash":""}',
      '{"id":"cone2","eq":"2d","name":"2D CHIRP Wide 140–200 kHz (XM 14 HW)","kind":"cone","ang":42,"col":"var(--s6)","dash":""}',
      '{"id":"cone3","eq":"2d","name":"2D CHIRP Narrow 180–240 kHz (XM 14 HW)","kind":"cone","ang":25,"col":"var(--s3)","dash":""}',
      '{"id":"down0","eq":"ds","name":"Down Imaging 455 kHz (XM 9 HW)","maxr":122,"kind":"fan","ang":75,"th":3,"col":"var(--s4)","dash":"6 4"}',
      '{"id":"down1","eq":"ds","name":"Down Imaging 800 kHz (XM 9 HW)","maxr":38,"kind":"fan","ang":45,"th":3,"col":"var(--s5)","dash":"6 4"}',
      '{"id":"down2","eq":"ds","name":"Down Imaging MEGA Imaging+ (XM 9 HW)","maxr":61,"kind":"fan","ang":75,"th":3,"col":"var(--s6)","dash":"2 3"}',
      '{"id":"down3","eq":"ds","name":"Down Imaging 455 kHz (XM 14 HW)","maxr":122,"kind":"fan","ang":75,"th":3,"col":"var(--s6)","dash":"6 4"}',
      '{"id":"down4","eq":"ds","name":"Down Imaging 800 kHz (XM 14 HW)","maxr":38,"kind":"fan","ang":45,"th":3,"col":"var(--s6)","dash":"6 4"}',
      '{"id":"down5","eq":"ds","name":"Down Imaging MEGA Imaging+ (XM 14 HW)","maxr":76,"kind":"fan","ang":75,"th":3,"col":"var(--s6)","dash":"6 4"}',
      '{"id":"live","eq":"at","name":"MEGA Live 2 Down, fan across","kind":"at","ang":120,"th":20,"rot":false,"col":"var(--s7)","dash":"10 3 2 3"}',
      '{"id":"livel","eq":"at","name":"MEGA Live 2 Down, fan along keel","kind":"at","ang":120,"th":20,"rot":true,"col":"var(--s8)","dash":"10 3 2 3"}',
      '{"id":"livef","eq":"at","name":"MEGA Live 2 Forward","kind":"at","mode":"F","ang":120,"th":20,"col":"var(--s2)","dash":"10 3 2 3"}',
      '{"id":"lives","eq":"at","name":"Landscape","kind":"at","mode":"S","ang":120,"th":20,"col":"var(--s5)","dash":"10 3 2 3"}',
      '{"id":"livew","eq":"atw","name":"Landscape Wide (two units)","kind":"at","mode":"W","ang":120,"th":20,"col":"var(--s6)","dash":"10 3 2 3"}',
    ]);
  });

  it("lists the other preset without a greatest range, and its second fan as a share of the first", () => {
    expect(listOf("other preset")).toEqual([
      '{"id":"side0","eq":"ss","name":"Side imaging Low","kf":1,"col":"var(--s1)","dash":"2 3"}',
      '{"id":"side1","eq":"ss","name":"Side imaging High","kf":0.6470588235294118,"col":"var(--s1)","dash":"6 4"}',
      '{"id":"cone0","eq":"2d","name":"2D Low","kind":"cone","ang":50,"col":"var(--s3)","dash":""}',
      '{"id":"cone1","eq":"2d","name":"2D High","kind":"cone","ang":20,"col":"var(--s2)","dash":""}',
      '{"id":"down0","eq":"ds","name":"Down imaging Low","kind":"fan","ang":75,"th":3,"col":"var(--s4)","dash":"6 4"}',
      '{"id":"down1","eq":"ds","name":"Down imaging High","kind":"fan","ang":45,"th":3,"col":"var(--s5)","dash":"6 4"}',
      '{"id":"live","eq":"at","name":"Live sonar Down, fan across","kind":"at","ang":135,"th":20,"rot":false,"col":"var(--s7)","dash":"10 3 2 3"}',
      '{"id":"livel","eq":"at","name":"Live sonar Down, fan along keel","kind":"at","ang":135,"th":20,"rot":true,"col":"var(--s8)","dash":"10 3 2 3"}',
      '{"id":"livef","eq":"at","name":"Live sonar Forward","kind":"at","mode":"F","ang":135,"th":20,"col":"var(--s2)","dash":"10 3 2 3"}',
      '{"id":"lives","eq":"at","name":"Flat mode","kind":"at","mode":"S","ang":135,"th":20,"col":"var(--s5)","dash":"10 3 2 3"}',
      '{"id":"livew","eq":"atw","name":"Flat mode Wide (two units)","kind":"at","mode":"W","ang":135,"th":20,"col":"var(--s6)","dash":"10 3 2 3"}',
    ]);
  });
});

describe("the range of a beam and its tag (bRange line 1089, rtag lines 1094 to 1098)", () => {
  // what is tested, then for each beam: its id, its range in metres and its tag
  const cases: [string, string[]][] = [
    [
      "start",
      [
        "side0:40:range 40 m · ",
        "side1:40:range 40 m · ",
        "cone0:305:max depth 305 m · ",
        "cone1:305:max depth 305 m · ",
        "down0:46:max depth 46 m · ",
        "down1:27:max depth 27 m · ",
        "live:30:range 30 m · ",
        "livel:30:range 30 m · ",
        "livef:30:range 30 m · ",
        "lives:30:range 30 m · ",
        "livew:30:range 30 m · ",
      ],
    ],
    [
      "side range 100, over the 91 m of the first frequency",
      [
        "side0:91:range 91 m (frequency max) · ",
        "side1:46:range 46 m (frequency max) · ",
        "cone0:305:max depth 305 m · ",
        "cone1:305:max depth 305 m · ",
        "down0:46:max depth 46 m · ",
        "down1:27:max depth 27 m · ",
        "live:30:range 30 m · ",
        "livel:30:range 30 m · ",
        "livef:30:range 30 m · ",
        "lives:30:range 30 m · ",
        "livew:30:range 30 m · ",
      ],
    ],
    [
      "live range under the depth",
      [
        "side0:40:range 40 m · ",
        "side1:40:range 40 m · ",
        "cone0:305:max depth 305 m · ",
        "cone1:305:max depth 305 m · ",
        "down0:46:max depth 46 m · ",
        "down1:27:max depth 27 m · ",
        "live:8:range 8 m · ",
        "livel:8:range 8 m · ",
        "livef:8:range 8 m · ",
        "lives:8:range 8 m · ",
        "livew:8:range 8 m · ",
      ],
    ],
    [
      "Humminbird pair, MEGA Live 2",
      [
        "side0:40:range 40 m · ",
        "side1:40:range 40 m · ",
        "side2:40:range 40 m · ",
        "side3:40:range 40 m · ",
        "side4:40:range 40 m · ",
        "side5:40:range 40 m · ",
        "cone0:10000:",
        "cone1:10000:",
        "cone2:10000:",
        "cone3:10000:",
        "down0:122:max depth 122 m · ",
        "down1:38:max depth 38 m · ",
        "down2:61:max depth 61 m · ",
        "down3:122:max depth 122 m · ",
        "down4:38:max depth 38 m · ",
        "down5:76:max depth 76 m · ",
        "live:30:range 30 m · ",
        "livel:30:range 30 m · ",
        "livef:30:range 30 m · ",
        "lives:30:range 30 m · ",
        "livew:30:range 30 m · ",
      ],
    ],
    [
      "other preset",
      [
        "side0:40:range 40 m · ",
        "side1:40:range 40 m · ",
        "cone0:10000:",
        "cone1:10000:",
        "down0:10000:",
        "down1:10000:",
        "live:30:range 30 m · ",
        "livel:30:range 30 m · ",
        "livef:30:range 30 m · ",
        "lives:30:range 30 m · ",
        "livew:30:range 30 m · ",
      ],
    ],
  ];

  it.each(cases)("%s", (name, expected) => {
    const input = inputOf(caseNamed(name));
    const list = beamList(input.settings, input.names);
    expect(
      list.map((b) => `${b.id}:${bRange(input.settings, b)}:${rtag(input.fmt, input.settings, b)}`),
    ).toEqual(expected);
  });

  it("gives a side fan the range of Settings unless its frequency stops sooner, and 10,000 m to a beam without a limit", () => {
    const a = { ssr: 40, atr: 30 };
    expect(bRange(a, { kf: 0.5, maxr: 91 })).toBe(40);
    expect(bRange(a, { kf: 0.5, maxr: 20 })).toBe(20);
    expect(bRange(a, { kf: 0.5 })).toBe(40);
    expect(bRange(a, { kind: "at", maxr: 5 })).toBe(30);
    expect(bRange(a, { kind: "cone", maxr: 305 })).toBe(305);
    expect(bRange(a, { kind: "cone" })).toBe(1e4);
    expect(bRange(a, { kind: "cone", maxr: 0 })).toBe(1e4);
  });

  it("treats a share of zero or not a number as no side fan, as the earlier lines do (a falsy kf)", () => {
    const a = { ssr: 40, atr: 30 };
    expect(bRange(a, { kf: 0, maxr: 20, kind: "cone" })).toBe(20);
    expect(bRange(a, { kf: Number.NaN, kind: "at" })).toBe(30);
  });

  it("says a range is the frequency's own only where it is under the range of Settings", () => {
    const f = createFormatter("en-US");
    const a = { ssr: 40, atr: 30 };
    expect(rtag(f, a, { kf: 1, maxr: 40 })).toBe("range 40 m · ");
    expect(rtag(f, a, { kf: 1, maxr: 39.99 })).toBe("range 40 m (frequency max) · ");
    expect(rtag(f, a, { kf: 1, maxr: 39.4 })).toBe("range 39.4 m (frequency max) · ");
    expect(rtag(f, a, { kind: "at" })).toBe("range 30 m · ");
    expect(rtag(f, a, { maxr: 305 })).toBe("max depth 305 m · ");
    expect(rtag(f, a, {})).toBe("");
  });
});

describe("the beams that are drawn (cmpList, line 1099)", () => {
  // the case, then the ids of the beams drawn
  const cases: [string, string][] = [
    ["start", "side0 cone0 cone1 down0 down1 live livel livef lives livew"],
    ["all beams ticked", "side0 side1 cone0 cone1 down0 down1 live livel livef lives livew"],
    ["none ticked", ""],
    ["only the side fans", "side0 side1"],
    [
      "Humminbird pair, MEGA Live 2",
      "side0 side1 side2 cone0 cone1 down0 down1 down2 live livel livef lives",
    ],
    ["other preset", "side0 side1 cone0 cone1 down0 down1 live livel livef lives"],
    ["sonars not equipped", "cone0 cone1 live livel livef lives livew"],
    ["only live sonar equipped", "live livel livef lives livew"],
    ["depth 305 m, the 2D cones' own limit", "cone0 cone1"],
  ];

  it.each(cases)("%s", (name, expected) => {
    const input = inputOf(caseNamed(name));
    const ids = cmpList(input.settings, input.names, input.eq, input.ui.behind).map((b) => b.id);
    expect(ids.join(" ")).toBe(expected);
  });

  it("leaves out a beam whose tick is missing from the saved state", () => {
    const input = inputOf(caseNamed("all beams ticked"));
    const ids = cmpList(input.settings, input.names, input.eq, { cone0: true }).map((b) => b.id);
    expect(ids).toEqual(["cone0"]);
  });
});

/** The geometry of the live sonar's beam as one digest and the counts, as the tests of it tell it. */
function geoSummary(g: AtGeometry): string {
  const json = JSON.stringify({
    R: g.R,
    dirs: g.dirs.map((d) => [d.v[0], d.v[1], d.v[2], d.c, d.az ?? null]),
    pts: g.pts,
    foot: g.foot ?? null,
    fx: g.fx ?? null,
    ring: g.ring ? [g.ring.h1, g.ring.h2, g.ring.span, g.ring.azs] : null,
    rays: g.rays.map((r) => [r.p[0], r.p[1], r.p[2], r.c, r.az ?? null]),
    xr: g.xr ?? null,
    yr: g.yr ?? null,
  });
  return `${fnv1a(json)} ${g.dirs.length}/${g.pts.length}/${g.rays.length}/${g.foot ? (g.foot[0]?.length ?? 0) : 0}`;
}

describe("the live sonar's beam on the bottom (atGeo, lines 988 to 1029, and atFootTxt, lines 1030 to 1035)", () => {
  // what is tested, then for the forward, the flat and the wide beam: the digest of the geometry,
  // the numbers of directions, points, rays and corners of the footprint, and the text
  const cases: [string, string[]][] = [
    [
      "start",
      [
        "ce9e8f6a 129/369/129/82 | range 30 m · bottom from 4.1 m behind to 28.3 m ahead, up to 8.5 m wide",
        "f403acae 296/518/296/148 | range 30 m · a band of bottom across 135°, 18.0 to 28.3 m out (horizontally)",
        "d0c31cba 304/532/304/152 | range 30 m · a band of bottom across 270°, 18.0 to 28.3 m out (horizontally)",
      ],
    ],
    [
      "sv-SE",
      [
        "ce9e8f6a 129/369/129/82 | range 30 m · bottom from 4,1 m behind to 28,3 m ahead, up to 8,5 m wide",
        "f403acae 296/518/296/148 | range 30 m · a band of bottom across 135°, 18,0 to 28,3 m out (horizontally)",
        "d0c31cba 304/532/304/152 | range 30 m · a band of bottom across 270°, 18,0 to 28,3 m out (horizontally)",
      ],
    ],
    [
      "deep water, 60 m",
      [
        "96dc4c43 123/0/123/0 | range 30 m · doesn't reach the bottom",
        "844c8bfb 222/0/222/0 | range 30 m · doesn't reach the bottom",
        "28ebd8bb 228/0/228/0 | range 30 m · doesn't reach the bottom",
      ],
    ],
    [
      "shallow water, 0.4 m",
      [
        "34832d79 129/369/129/82 | range 30 m · bottom from 0.17 m behind to 30.0 m ahead, up to 2.0 m wide",
        "04bb8ba7 222/518/222/148 | range 30 m · a band of bottom across 135°, 0.72 to 2.1 m out (horizontally)",
        "6675d7a7 228/532/228/152 | range 30 m · a band of bottom across 270°, 0.72 to 2.1 m out (horizontally)",
      ],
    ],
    [
      "live range under the depth",
      [
        "892b82cf 123/0/123/0 | range 8 m · doesn't reach the bottom",
        "48c281b5 222/0/222/0 | range 8 m · doesn't reach the bottom",
        "262665cb 228/0/228/0 | range 8 m · doesn't reach the bottom",
      ],
    ],
    [
      "live range equal to the depth",
      [
        "db11447a 123/0/123/0 | range 10 m · doesn't reach the bottom",
        "8c952619 222/0/222/0 | range 10 m · doesn't reach the bottom",
        "32acfa17 228/0/228/0 | range 10 m · doesn't reach the bottom",
      ],
    ],
    [
      "live range the next number over the depth",
      [
        "fb6ed12e 135/369/135/82 | range 10 m · bottom from 0.00 m behind to 0.00 m ahead, up to 0.00 m wide",
        "bea0f286 222/0/222/0 | range 10 m · doesn't reach the bottom",
        "de0f0838 228/0/228/0 | range 10 m · doesn't reach the bottom",
      ],
    ],
    [
      "live fan 180 degrees",
      [
        "17ef4f84 129/369/129/82 | range 30 m · bottom from 10.0 m behind to 28.3 m ahead, up to 8.3 m wide",
        "1d8b43f1 296/518/296/148 | range 30 m · a band of bottom across 180°, 18.0 to 28.3 m out (horizontally)",
        "4d23717f 304/532/304/152 | range 30 m · a ring of bottom all around, 18.0 to 28.3 m out",
      ],
    ],
    [
      "live fan just under 180 degrees",
      [
        "5aeb000b 129/369/129/82 | range 30 m · bottom from 10.0 m behind to 28.3 m ahead, up to 8.3 m wide",
        "7c099cd2 296/518/296/148 | range 30 m · a band of bottom across 180°, 18.0 to 28.3 m out (horizontally)",
        "08bae3ea 304/532/304/152 | range 30 m · a ring of bottom all around, 18.0 to 28.3 m out",
      ],
    ],
    [
      "live fan 179.99999994, just short of a ring",
      [
        "127c34ee 129/369/129/82 | range 30 m · bottom from 10.0 m behind to 28.3 m ahead, up to 8.3 m wide",
        "c1c852f7 296/518/296/148 | range 30 m · a band of bottom across 180°, 18.0 to 28.3 m out (horizontally)",
        "2dba9dea 304/532/304/152 | range 30 m · a band of bottom across 360°, 18.0 to 28.3 m out (horizontally)",
      ],
    ],
    [
      "live fan 179.99999995, just a ring",
      [
        "2d74ea76 129/369/129/82 | range 30 m · bottom from 10.0 m behind to 28.3 m ahead, up to 8.3 m wide",
        "15f529b5 296/518/296/148 | range 30 m · a band of bottom across 180°, 18.0 to 28.3 m out (horizontally)",
        "94391556 304/532/304/152 | range 30 m · a ring of bottom all around, 18.0 to 28.3 m out",
      ],
    ],
    [
      "live fan 20 degrees, slice 5",
      [
        "8430362c 123/369/123/82 | range 30 m · bottom from 7.0 m ahead to 14.3 m ahead, up to 1.5 m wide",
        "5a80d7c1 296/518/296/148 | range 30 m · a band of bottom across 20°, 24.1 to 28.3 m out (horizontally)",
        "a310001a 296/518/296/148 | range 30 m · a band of bottom across 40°, 24.1 to 28.3 m out (horizontally)",
      ],
    ],
    [
      "live mounts at the edges",
      [
        "c5afc679 123/369/123/82 | range 30 m · bottom from 24.1 m behind to 24.1 m ahead, up to 8.3 m wide",
        "4515a18d 222/0/222/0 | range 30 m · doesn't reach the bottom",
        "2eb85e8b 228/0/228/0 | range 30 m · doesn't reach the bottom",
      ],
    ],
    [
      "live mounts steep",
      [
        "921ce43c 129/369/129/82 | range 30 m · bottom from 4.1 m ahead to 28.3 m ahead, up to 9.0 m wide",
        "e33e2b55 222/1036/222/75 | range 30 m · a band of bottom across 135°, 0.00 to 1.7 m out ahead and 0.00 to 1.5 m out behind (horizontally)",
        "439ba4ba 228/1064/228/98 | range 30 m · a band of bottom across 270°, 0.00 to 1.7 m out ahead and 0.00 to 1.5 m out behind (horizontally)",
      ],
    ],
    [
      "live slice 89.9 degrees",
      [
        "a37ce8e4 129/369/129/82 | range 30 m · bottom from 4.1 m behind to 28.3 m ahead, up to 41.5 m wide",
        "ef44ef22 296/518/296/148 | range 30 m · a band of bottom across 135°, 4.7 to 28.3 m out (horizontally)",
        "d5ff17f5 304/532/304/152 | range 30 m · a band of bottom across 270°, 4.7 to 28.3 m out (horizontally)",
      ],
    ],
    [
      "Humminbird pair, MEGA Live 2",
      [
        "9e392eba 129/369/129/82 | range 30 m · bottom from 2.7 m behind to 28.3 m ahead, up to 9.6 m wide",
        "f269ee05 296/518/296/148 | range 30 m · a band of bottom across 120°, 17.3 to 28.3 m out (horizontally)",
        "6369f765 304/532/304/152 | range 30 m · a band of bottom across 240°, 17.3 to 28.3 m out (horizontally)",
      ],
    ],
    [
      "other preset",
      [
        "6d729608 129/369/129/82 | range 30 m · bottom from 4.1 m behind to 28.3 m ahead, up to 9.5 m wide",
        "c4abe6af 296/518/296/148 | range 30 m · a band of bottom across 135°, 17.3 to 28.3 m out (horizontally)",
        "78cf91e6 304/532/304/152 | range 30 m · a band of bottom across 270°, 17.3 to 28.3 m out (horizontally)",
      ],
    ],
    [
      "Lowrance nose cone, two live transducers",
      [
        "f82ca2f0 129/369/129/82 | range 30 m · bottom from 10.0 m behind to 28.3 m ahead, up to 9.3 m wide",
        "66a7c9ad 296/518/296/148 | range 30 m · a band of bottom across 180°, 17.3 to 28.3 m out (horizontally)",
        "23a863fa 304/532/304/152 | range 30 m · a ring of bottom all around, 17.3 to 28.3 m out",
      ],
    ],
    [
      "invalid depth",
      [
        "0fbd2528 123/369/123/82 | range 30 m · bottom from 0.00 m ahead to — m ahead, up to — m wide",
        "f7a829fb 222/0/222/0 | range 30 m · doesn't reach the bottom",
        "4a5e27b6 228/0/228/0 | range 30 m · doesn't reach the bottom",
      ],
    ],
    [
      "invalid live settings",
      [
        "a62561bb 123/0/123/0 | range 30 m · doesn't reach the bottom",
        "78d61a4d 292/511/292/146 | range 30 m · a band of bottom across 0°, 18.0 to 28.3 m out (horizontally)",
        "78d61a4d 292/511/292/146 | range 30 m · a band of bottom across 0°, 18.0 to 28.3 m out (horizontally)",
      ],
    ],
    [
      "invalid live range",
      [
        "6c45f0e8 123/0/123/0 | range -1 m · doesn't reach the bottom",
        "508e0487 222/0/222/0 | range -1 m · doesn't reach the bottom",
        "574e31f9 228/0/228/0 | range -1 m · doesn't reach the bottom",
      ],
    ],
    [
      "invalid mount",
      [
        "ce9e8f6a 129/369/129/82 | range 30 m · bottom from 4.1 m behind to 28.3 m ahead, up to 8.5 m wide",
        "9690ca3e 222/1036/222/75 | range 30 m · a band of bottom across 135°, 0.00 to 0.70 m out ahead and 0.00 to 2.5 m out behind (horizontally)",
        "d8ecb0ef 228/1064/228/98 | range 30 m · a band of bottom across 270°, 0.00 to 0.70 m out ahead and 0.00 to 2.5 m out behind (horizontally)",
      ],
    ],
  ];

  it.each(cases)("%s", (name, expected) => {
    const input = inputOf(caseNamed(name));
    const list = beamList(input.settings, input.names);
    const told3 = ["livef", "lives", "livew"].map((id) => {
      const b = list.find((x) => x.id === id);
      if (b === undefined) throw new Error(`no beam ${id}`);
      const g = atGeo(b, input.settings);
      return `${geoSummary(g)} | ${atFootTxt(input.fmt, b, input.settings, g)}`;
    });
    expect(told3).toEqual(expected);
  });
});

describe("the footprints seen from above (drawFootprint, lines 1100 to 1153)", () => {
  const KEYS = ["fp-svg", "fp-res"];

  // what is tested, the message of the TypeError if the earlier lines throw one, and the two elements
  const cases: [string, string | null, string[]][] = [
    [
      "start",
      null,
      [
        "h:93debd5c:12949 x:10 m|20 m|30 m|40 m|↑ heading|port|starboard|20 m|10.0 m deep",
        "r:SideScan 455 kHz CHIRP=range 40 m · 77.5 m wide strip of bottom: from under the boat out to 38.7 m each side; up to 1.4 m long front to back|2D Medium CHIRP 83 kHz=max depth 305 m · 9.3 m circle|2D High CHIRP 200 kHz=max depth 305 m · 3.5 m circle|DownScan 700 kHz CHIRP=max depth 46 m · 9.5 m wide × 0.52–0.58 m long|DownScan 1200 kHz CHIRP=max depth 27 m · 5.4 m wide × 0.52–0.54 m long|ActiveTarget 2 Down, fan across=range 30 m · 48.3 m wide × 3.2–8.3 m long|ActiveTarget 2 Down, fan along keel=range 30 m · 48.3 m long (front to back) × 3.2–8.3 m wide|ActiveTarget 2 Forward=range 30 m · bottom from 4.1 m behind to 28.3 m ahead, up to 8.5 m wide|Scout=range 30 m · a band of bottom across 135°, 18.0 to 28.3 m out (horizontally)|Scout Wide (two units)=range 30 m · a band of bottom across 270°, 18.0 to 28.3 m out (horizontally)",
      ],
    ],
    [
      "all beams ticked",
      null,
      [
        "h:0774f4e8:14667 x:10 m|20 m|30 m|40 m|↑ heading|port|starboard|20 m|10.0 m deep",
        "r:SideScan 455 kHz CHIRP=range 40 m · 77.5 m wide strip of bottom: from under the boat out to 38.7 m each side; up to 1.4 m long front to back|SideScan 1075 kHz CHIRP=range 40 m · 14.5 m wide strip of bottom: from under the boat out to 7.3 m each side; up to 0.18 m long front to back|2D Medium CHIRP 83 kHz=max depth 305 m · 9.3 m circle|2D High CHIRP 200 kHz=max depth 305 m · 3.5 m circle|DownScan 700 kHz CHIRP=max depth 46 m · 9.5 m wide × 0.52–0.58 m long|DownScan 1200 kHz CHIRP=max depth 27 m · 5.4 m wide × 0.52–0.54 m long|ActiveTarget 2 Down, fan across=range 30 m · 48.3 m wide × 3.2–8.3 m long|ActiveTarget 2 Down, fan along keel=range 30 m · 48.3 m long (front to back) × 3.2–8.3 m wide|ActiveTarget 2 Forward=range 30 m · bottom from 4.1 m behind to 28.3 m ahead, up to 8.5 m wide|Scout=range 30 m · a band of bottom across 135°, 18.0 to 28.3 m out (horizontally)|Scout Wide (two units)=range 30 m · a band of bottom across 270°, 18.0 to 28.3 m out (horizontally)",
      ],
    ],
    [
      "none ticked",
      null,
      [
        "h:6e79851a:852 x:↑ heading|port|starboard|1 m|10.0 m deep",
        "r:No beams selected=tap one above",
      ],
    ],
    [
      "sv-SE",
      null,
      [
        "h:386484b2:14667 x:10 m|20 m|30 m|40 m|↑ heading|port|starboard|20 m|10,0 m deep",
        "r:SideScan 455 kHz CHIRP=range 40 m · 77,5 m wide strip of bottom: from under the boat out to 38,7 m each side; up to 1,4 m long front to back|SideScan 1075 kHz CHIRP=range 40 m · 14,5 m wide strip of bottom: from under the boat out to 7,3 m each side; up to 0,18 m long front to back|2D Medium CHIRP 83 kHz=max depth 305 m · 9,3 m circle|2D High CHIRP 200 kHz=max depth 305 m · 3,5 m circle|DownScan 700 kHz CHIRP=max depth 46 m · 9,5 m wide × 0,52–0,58 m long|DownScan 1200 kHz CHIRP=max depth 27 m · 5,4 m wide × 0,52–0,54 m long|ActiveTarget 2 Down, fan across=range 30 m · 48,3 m wide × 3,2–8,3 m long|ActiveTarget 2 Down, fan along keel=range 30 m · 48,3 m long (front to back) × 3,2–8,3 m wide|ActiveTarget 2 Forward=range 30 m · bottom from 4,1 m behind to 28,3 m ahead, up to 8,5 m wide|Scout=range 30 m · a band of bottom across 135°, 18,0 to 28,3 m out (horizontally)|Scout Wide (two units)=range 30 m · a band of bottom across 270°, 18,0 to 28,3 m out (horizontally)",
      ],
    ],
    [
      "deep water, 60 m",
      null,
      [
        "h:13c93a1f:1871 x:10 m|20 m|30 m|↑ heading|port|starboard|10 m|60.0 m deep",
        "r:SideScan 455 kHz CHIRP=range 40 m · doesn't reach the bottom|SideScan 1075 kHz CHIRP=range 40 m · doesn't reach the bottom|2D Medium CHIRP 83 kHz=max depth 305 m · 56.0 m circle|2D High CHIRP 200 kHz=max depth 305 m · 21.2 m circle|DownScan 700 kHz CHIRP=max depth 46 m · doesn't reach the bottom|DownScan 1200 kHz CHIRP=max depth 27 m · doesn't reach the bottom|ActiveTarget 2 Down, fan across=range 30 m · doesn't reach the bottom|ActiveTarget 2 Down, fan along keel=range 30 m · doesn't reach the bottom|ActiveTarget 2 Forward=range 30 m · doesn't reach the bottom|Scout=range 30 m · doesn't reach the bottom|Scout Wide (two units)=range 30 m · doesn't reach the bottom",
      ],
    ],
    [
      "shallow water, 0.4 m",
      null,
      [
        "h:ba4b3ab2:14656 x:10 m|20 m|30 m|↑ heading|port|starboard|20 m|0.40 m deep",
        "r:SideScan 455 kHz CHIRP=range 40 m · 9.1 m wide strip of bottom: from under the boat out to 4.6 m each side; up to 0.16 m long front to back|SideScan 1075 kHz CHIRP=range 40 m · 0.58 m wide strip of bottom: from under the boat out to 0.29 m each side; up to 0.01 m long front to back|2D Medium CHIRP 83 kHz=max depth 305 m · 0.37 m circle|2D High CHIRP 200 kHz=max depth 305 m · 0.14 m circle|DownScan 700 kHz CHIRP=max depth 46 m · 0.38 m wide × 0.02–0.02 m long|DownScan 1200 kHz CHIRP=max depth 27 m · 0.21 m wide × 0.02–0.02 m long|ActiveTarget 2 Down, fan across=range 30 m · 1.9 m wide × 0.13–0.33 m long|ActiveTarget 2 Down, fan along keel=range 30 m · 1.9 m long (front to back) × 0.13–0.33 m wide|ActiveTarget 2 Forward=range 30 m · bottom from 0.17 m behind to 30.0 m ahead, up to 2.0 m wide|Scout=range 30 m · a band of bottom across 135°, 0.72 to 2.1 m out (horizontally)|Scout Wide (two units)=range 30 m · a band of bottom across 270°, 0.72 to 2.1 m out (horizontally)",
      ],
    ],
    ["side range under the depth", null, ["h:6312cfbb:10892", "r:11:8cb4201d"]],
    [
      "side range 100, over the 91 m of the first frequency",
      null,
      [
        "h:54794190:14873 x:20 m|40 m|60 m|80 m|↑ heading|port|starboard|50 m|10.0 m deep",
        "r:SideScan 455 kHz CHIRP=range 91 m (frequency max) · 180.9 m wide strip of bottom: from under the boat out to 90.4 m each side; up to 3.2 m long front to back|SideScan 1075 kHz CHIRP=range 46 m (frequency max) · 14.5 m wide strip of bottom: from under the boat out to 7.3 m each side; up to 0.18 m long front to back|2D Medium CHIRP 83 kHz=max depth 305 m · 9.3 m circle|2D High CHIRP 200 kHz=max depth 305 m · 3.5 m circle|DownScan 700 kHz CHIRP=max depth 46 m · 9.5 m wide × 0.52–0.58 m long|DownScan 1200 kHz CHIRP=max depth 27 m · 5.4 m wide × 0.52–0.54 m long|ActiveTarget 2 Down, fan across=range 30 m · 48.3 m wide × 3.2–8.3 m long|ActiveTarget 2 Down, fan along keel=range 30 m · 48.3 m long (front to back) × 3.2–8.3 m wide|ActiveTarget 2 Forward=range 30 m · bottom from 4.1 m behind to 28.3 m ahead, up to 8.5 m wide|Scout=range 30 m · a band of bottom across 135°, 18.0 to 28.3 m out (horizontally)|Scout Wide (two units)=range 30 m · a band of bottom across 270°, 18.0 to 28.3 m out (horizontally)",
      ],
    ],
    ["live range under the depth", null, ["h:e1262ae7:7722", "r:11:e11456b0"]],
    ["live range equal to the depth", null, ["h:4e9b1ff9:9930", "r:11:551dbe83"]],
    ["live range the next number over the depth", null, ["h:c46f2810:11034", "r:11:fed4ca43"]],
    ["live fan 180 degrees", null, ["h:d6181ea4:14684", "r:11:f1fec6b7"]],
    ["live fan just under 180 degrees", null, ["h:d6181ea4:14684", "r:11:f1fec6b7"]],
    ["live fan 179.99999994, just short of a ring", null, ["h:d6181ea4:14684", "r:11:ea06dcda"]],
    ["live fan 179.99999995, just a ring", null, ["h:d6181ea4:14684", "r:11:f1fec6b7"]],
    ["live fan 20 degrees, slice 5", null, ["h:e31c53ec:14530", "r:11:8a989e9b"]],
    ["live mounts at the edges", null, ["h:23a5b39a:11004", "r:11:8899ec78"]],
    ["live mounts steep", null, ["h:ea627bff:14328", "r:11:c73fab8f"]],
    ["live slice 89.9 degrees", null, ["h:d8846550:14666", "r:11:e86f2add"]],
    ["side fans aimed at the center line", null, ["h:803766e0:14663", "r:11:95a793b3"]],
    ["side upper edge 0", null, ["h:1b456efa:14665", "r:11:2c452655"]],
    ["only the side fans", null, ["h:03d6adf8:5307", "r:2:3517f607"]],
    [
      "Humminbird pair, MEGA Live 2",
      null,
      [
        "h:fdf623c4:15575 x:10 m|20 m|30 m|40 m|↑ heading|port|starboard|20 m|10.0 m deep",
        "r:Side Imaging 455 kHz (XM 9 HW)=range 40 m · 77.5 m wide strip of bottom: from under the boat out to 38.7 m each side; up to 1.4 m long front to back|Side Imaging 800 kHz (XM 9 HW)=range 40 m · 77.5 m wide strip of bottom: from under the boat out to 38.7 m each side; up to 1.4 m long front to back|Side Imaging MEGA Imaging+ (XM 9 HW)=range 40 m · 77.5 m wide strip of bottom: from under the boat out to 38.7 m each side; up to 1.4 m long front to back|2D CHIRP Wide 140–200 kHz (XM 9 HW)=7.7 m circle|2D CHIRP Narrow 180–240 kHz (XM 9 HW)=4.4 m circle|Down Imaging 455 kHz (XM 9 HW)=max depth 122 m · 15.3 m wide × 0.52–0.66 m long|Down Imaging 800 kHz (XM 9 HW)=max depth 38 m · 8.3 m wide × 0.52–0.57 m long|Down Imaging MEGA Imaging+ (XM 9 HW)=max depth 61 m · 15.3 m wide × 0.52–0.66 m long|MEGA Live 2 Down, fan across=range 30 m · 34.6 m wide × 3.5–7.1 m long|MEGA Live 2 Down, fan along keel=range 30 m · 34.6 m long (front to back) × 3.5–7.1 m wide|MEGA Live 2 Forward=range 30 m · bottom from 2.7 m behind to 28.3 m ahead, up to 9.6 m wide|Landscape=range 30 m · a band of bottom across 120°, 17.3 to 28.3 m out (horizontally)",
      ],
    ],
    ["Humminbird single, one live transducer", null, ["h:0e654c18:15609", "r:12:7a58fd88"]],
    ["other preset", null, ["h:93394f35:12811", "r:10:864c6de3"]],
    ["Lowrance nose cone, two live transducers", null, ["h:150a8521:14704", "r:11:d09027f0"]],
    ["sonars not equipped", null, ["h:f7b72499:8694", "r:7:b5a0e81a"]],
    ["only live sonar equipped", null, ["h:f42f5af6:8477", "r:5:0d267878"]],
    // The earlier page threw here (a circle of radius 0 has no outline) and wrote neither element.
    ["depth 305 m, the 2D cones' own limit", null, ["h:98bcccb7:1069", "r:2:9962076f"]],
    [
      "depth the next number over 305",
      null,
      [
        "h:6166055d:853 x:↑ heading|port|starboard|1 m|305.0 m deep",
        "r:2D Medium CHIRP 83 kHz=max depth 305 m · doesn't reach the bottom|2D High CHIRP 200 kHz=max depth 305 m · doesn't reach the bottom",
      ],
    ],
    [
      "depth the next number under 305",
      null,
      [
        "h:98bcccb7:1069 x:↑ heading|port|starboard|1 m|305.0 m deep",
        "r:2D Medium CHIRP 83 kHz=max depth 305 m · a point straight below the transducer (not drawn)|2D High CHIRP 200 kHz=max depth 305 m · a point straight below the transducer (not drawn)",
      ],
    ],
    ["a depth under the cones' limit, 304", null, ["h:d3db66c8:1622", "r:2:0ff199d3"]],
    // the 1075 kHz side fan's own range is 46 m: at this depth it reaches the bottom at one point (the earlier page gave "doesn't reach the bottom")
    ["depth equal to a down fan's limit, 46", null, ["h:76d3d52f:6625", "r:11:8a6e35fc"]],
  ];

  it.each(cases)("%s", (name, thrown, expected) => {
    const input = inputOf(caseNamed(name));
    if (thrown !== null) {
      expect(() => footprintView(input)).toThrow(new TypeError(thrown));
      return;
    }
    const view = footprintView(input);
    expect(Object.keys(view).sort()).toEqual([...KEYS].sort());
    expect(toldOf(view, KEYS, FULL_ROWS.has(name))).toEqual(expected);
  });

  it("covers every case the page draws", () => {
    expect(cases.map(([name]) => name).sort()).toEqual(DRAWN.map((c) => c.name).sort());
  });
});

describe("a depth equal to the greatest depth of a 2D cone: a circle of radius 0 (drawFootprint, lines 1121 to 1143)", () => {
  // The earlier lines draw a circle of radius 0 as a fan without an outline, and throw. The page now draws the
  // circle, which has no area, and the section's other views and the 3D view are written as for any other depth.
  const CONES = only("cone0", "cone1");
  const lowrance = (dep: string): ReturnType<typeof inputOf> =>
    inputOf({ name: "x", over: { dep }, behind: CONES });
  // Humminbird's "CHIRP Wide" and "CHIRP Narrow" cones have no greatest depth: the page takes 10,000 m.
  const humminbird = (dep: string): ReturnType<typeof inputOf> =>
    inputOf({ name: "x", first: "hb_xm9hw", live: "ml2", over: { dep }, behind: CONES });
  const circles = (view: SectionView): string[] =>
    (rows(view["fp-res"]?.html ?? "")?.list ?? []).map((row) => row.replace(/^[^=]*=(.*· )?/, ""));
  const circleTags = (view: SectionView): string[] =>
    [
      ...(view["fp-svg"]?.html ?? "").matchAll(/<circle cx="170" cy="170" r="([\d.]+)" fill="var/g),
    ].map(([, r]) => String(r));

  it.each([
    ["304.9 m, under the cones' greatest depth", "304.9", ["15.6 m circle", "15.6 m circle"]],
    [
      "305 m, equal to it",
      "305",
      [
        "a point straight below the transducer (not drawn)",
        "a point straight below the transducer (not drawn)",
      ],
    ],
    ["305.1 m, over it", "305.1", ["doesn't reach the bottom", "doesn't reach the bottom"]],
  ])("writes the footprints for %s and does not throw", (_name, dep, expected) => {
    const view = footprintView(lowrance(dep));
    expect(circles(view)).toEqual(expected);
    expect(view["fp-svg"]?.html).not.toMatch(/NaN|Infinity/);
  });

  it("draws the circle of radius 0 as an element of the picture, with its outline style", () => {
    const view = footprintView(lowrance("305"));
    expect(circleTags(view)).toEqual(["0.0", "0.0"]);
    expect(view["fp-svg"]?.html).toContain('<circle cx="170" cy="170" r="0.0" fill="var(--s3)"');
    expect(view["fp-svg"]?.html).toContain('<circle cx="170" cy="170" r="0.0" fill="var(--s2)"');
    expect(view["fp-svg"]?.html).toContain("305.0 m deep");
  });

  it.each([
    ["9,999.9 m, under it", "9999.9", ["89.4 m circle", "89.4 m circle"]],
    [
      "10,000 m, equal to it",
      "10000",
      [
        "a point straight below the transducer (not drawn)",
        "a point straight below the transducer (not drawn)",
      ],
    ],
  ])("does the same for a cone with no greatest depth, at %s", (_name, dep, expected) => {
    const view = footprintView(humminbird(dep));
    expect(circles(view).slice(0, 2)).toEqual(expected);
    expect(view["fp-svg"]?.html).not.toMatch(/NaN|Infinity/);
  });

  it.each(["304.9", "305", "305.1", "10000"])(
    "writes every view of the compared section, and paints the 3D view, at %s m",
    (dep) => {
      const input = dep === "10000" ? humminbird(dep) : lowrance(dep);
      const keys = ["fp-svg", "fp-res"];
      expect(Object.keys(compareView(input)).length).toBeGreaterThan(0);
      expect(Object.keys(behindView(input)).length).toBeGreaterThan(0);
      expect(Object.keys(footprintView(input)).sort()).toEqual([...keys].sort());
      expect(Object.keys(sideView(input)).length).toBeGreaterThan(0);
      expect(drawn(input).length).toBeGreaterThan(0);
    },
  );

  it("sorts a circle of radius 0 with the other circles, as a circle of its radius", () => {
    // The circles are drawn from the widest to the narrowest; one of radius 0 comes last.
    const input = inputOf({
      name: "x",
      first: "hb_xm9hw",
      live: "ml2",
      over: { dep: "10000" },
      behind: only("cone0", "cone1", "side0"),
    });
    const view = footprintView(input);
    expect(view["fp-svg"]?.html).not.toMatch(/NaN|Infinity/);
    expect(circleTags(view)).toEqual(["0.0", "0.0"]);
  });
});

describe("the footprints' rings and scale bar at the limits of their steps (drawFootprint, lines 1124 to 1131)", () => {
  // The rows of this describe were added after the module was written, for survivors of the mutation round
  // (commit c8a9275): changes of the ring step and of the scale bar that the other rows could not tell.
  // Only one beam is ticked, so that the picture reaches as far as the beam does: the first side fan reaches
  // the square root of (range squared less depth squared), so a depth and a range of a Pythagorean triple
  // give a reach in whole metres, and the next number up a reach just over it; the live sonar's forward
  // beam reaches about as far as its range. The rows are the picture's texts and what the rows say.
  const SIDE_ONLY = only("side0");
  const LIVE_ONLY = only("livef");
  const rowsOf: [string, Case, string[]][] = [
    [
      "side fan, reach 1.5",
      { name: "x", over: { dep: "2", ssr: "2.5" }, behind: SIDE_ONLY },
      [
        "h:22fad626:2832 x:1 m|↑ heading|port|starboard|1 m|2.0 m deep",
        "r:SideScan 455 kHz CHIRP=range 2.5 m · 3.0 m wide strip of bottom: from under the boat out to 1.5 m each side; up to 0.09 m long front to back",
      ],
    ],
    [
      "side fan, reach 3",
      { name: "x", over: { dep: "4", ssr: "5" }, behind: SIDE_ONLY },
      [
        "h:6bc273c0:3311 x:1 m|2 m|3 m|↑ heading|port|starboard|2 m|4.0 m deep",
        "r:SideScan 455 kHz CHIRP=range 5 m · 6.0 m wide strip of bottom: from under the boat out to 3.0 m each side; up to 0.17 m long front to back",
      ],
    ],
    [
      "side fan, reach 3, the next number up",
      { name: "x", over: { dep: "4", ssr: "5.000001" }, behind: SIDE_ONLY },
      [
        "h:d33b09d1:2832 x:2 m|↑ heading|port|starboard|2 m|4.0 m deep",
        "r:SideScan 455 kHz CHIRP=range 5 m · 6.0 m wide strip of bottom: from under the boat out to 3.0 m each side; up to 0.17 m long front to back",
      ],
    ],
    [
      "side fan, reach 5",
      { name: "x", over: { dep: "12", ssr: "13" }, behind: SIDE_ONLY },
      [
        "h:f3479267:2977 x:2 m|4 m|↑ heading|port|starboard|2 m|12.0 m deep",
        "r:SideScan 455 kHz CHIRP=range 13 m · 10.0 m wide strip of bottom: from under the boat out to 5.0 m each side; up to 0.45 m long front to back",
      ],
    ],
    [
      "side fan, reach 8",
      { name: "x", over: { dep: "6", ssr: "10" }, behind: SIDE_ONLY },
      [
        "h:89b91def:3423 x:2 m|4 m|6 m|8 m|↑ heading|port|starboard|5 m|6.0 m deep",
        "r:SideScan 455 kHz CHIRP=range 10 m · 16.0 m wide strip of bottom: from under the boat out to 8.0 m each side; up to 0.35 m long front to back",
      ],
    ],
    [
      "side fan, reach 8, the next number up",
      { name: "x", over: { dep: "6", ssr: "10.000001" }, behind: SIDE_ONLY },
      [
        "h:d776317f:2831 x:5 m|↑ heading|port|starboard|5 m|6.0 m deep",
        "r:SideScan 455 kHz CHIRP=range 10 m · 16.0 m wide strip of bottom: from under the boat out to 8.0 m each side; up to 0.35 m long front to back",
      ],
    ],
    [
      "side fan, reach 12",
      { name: "x", over: { dep: "5", ssr: "13" }, behind: SIDE_ONLY },
      [
        "h:f93151f6:3081 x:5 m|10 m|↑ heading|port|starboard|5 m|5.0 m deep",
        "r:SideScan 455 kHz CHIRP=range 13 m · 24.0 m wide strip of bottom: from under the boat out to 12.0 m each side; up to 0.45 m long front to back",
      ],
    ],
    [
      "side fan, reach 20",
      { name: "x", over: { dep: "21", ssr: "29" }, behind: SIDE_ONLY },
      [
        "h:4d82994e:3416 x:5 m|10 m|15 m|20 m|↑ heading|port|starboard|10 m|21.0 m deep",
        "r:SideScan 455 kHz CHIRP=range 29 m · 40.0 m wide strip of bottom: from under the boat out to 20.0 m each side; up to 1.0 m long front to back",
      ],
    ],
    [
      "side fan, reach 20, the next number up",
      { name: "x", over: { dep: "21", ssr: "29.000001" }, behind: SIDE_ONLY },
      [
        "h:87366673:3084 x:10 m|20 m|↑ heading|port|starboard|10 m|21.0 m deep",
        "r:SideScan 455 kHz CHIRP=range 29 m · 40.0 m wide strip of bottom: from under the boat out to 20.0 m each side; up to 1.0 m long front to back",
      ],
    ],
    [
      "side fan, reach 30",
      { name: "x", over: { dep: "16", ssr: "34" }, behind: SIDE_ONLY },
      [
        "h:51523785:3316 x:10 m|20 m|30 m|↑ heading|port|starboard|20 m|16.0 m deep",
        "r:SideScan 455 kHz CHIRP=range 34 m · 60.0 m wide strip of bottom: from under the boat out to 30.0 m each side; up to 1.2 m long front to back",
      ],
    ],
    [
      "side fan, reach 40",
      { name: "x", over: { dep: "9", ssr: "41" }, behind: SIDE_ONLY },
      [
        "h:19eecec7:3416 x:10 m|20 m|30 m|40 m|↑ heading|port|starboard|20 m|9.0 m deep",
        "r:SideScan 455 kHz CHIRP=range 41 m · 80.0 m wide strip of bottom: from under the boat out to 40.0 m each side; up to 1.4 m long front to back",
      ],
    ],
    [
      "side fan, reach 40, the next number up",
      { name: "x", over: { dep: "9", ssr: "41.000001" }, behind: SIDE_ONLY },
      [
        "h:80727efe:3081 x:20 m|40 m|↑ heading|port|starboard|20 m|9.0 m deep",
        "r:SideScan 455 kHz CHIRP=range 41 m · 80.0 m wide strip of bottom: from under the boat out to 40.0 m each side; up to 1.4 m long front to back",
      ],
    ],
    [
      "side fan, reach 60",
      { name: "x", over: { dep: "11", ssr: "61" }, behind: SIDE_ONLY },
      [
        "h:622be9b1:3313 x:20 m|40 m|60 m|↑ heading|port|starboard|20 m|11.0 m deep",
        "r:SideScan 455 kHz CHIRP=range 61 m · 120.0 m wide strip of bottom: from under the boat out to 60.0 m each side; up to 2.1 m long front to back",
      ],
    ],
    [
      "live range 143, the scale bar still 50 m",
      { name: "x", over: { dep: "10", atr: "143" }, behind: LIVE_ONLY },
      [
        "h:24078fe7:3738 x:20 m|40 m|60 m|80 m|100 m|120 m|140 m|↑ heading|port|starboard|50 m|10.0 m deep",
        "r:ActiveTarget 2 Forward=range 143 m · bottom from 4.1 m behind to 142.6 m ahead, up to 27.1 m wide",
      ],
    ],
    [
      "live range 144.5, the scale bar 100 m",
      { name: "x", over: { dep: "10", atr: "144.5" }, behind: LIVE_ONLY },
      [
        "h:9d2248b6:3766 x:20 m|40 m|60 m|80 m|100 m|120 m|140 m|↑ heading|port|starboard|100 m|10.0 m deep",
        "r:ActiveTarget 2 Forward=range 144.5 m · bottom from 4.1 m behind to 144.2 m ahead, up to 27.2 m wide",
      ],
    ],
    [
      "live range 150",
      { name: "x", over: { dep: "10", atr: "150" }, behind: LIVE_ONLY },
      [
        "h:6811a67f:4025 x:20 m|40 m|60 m|80 m|100 m|120 m|140 m|160 m|↑ heading|port|starboard|100 m|10.0 m deep",
        "r:ActiveTarget 2 Forward=range 150 m · bottom from 4.1 m behind to 149.7 m ahead, up to 27.8 m wide",
      ],
    ],
  ];

  it.each(rowsOf)("%s", (_name, c, expected) => {
    const view = footprintView(inputOf(c));
    expect(toldOf(view, ["fp-svg", "fp-res"], true)).toEqual(expected);
  });
});

describe("the side view in very shallow water (drawSide, lines 1178 to 1221)", () => {
  // The rows of this describe were added after the module was written, for survivors of the mutation round
  // (commit 69f853f): a change of the distance of "level with the transducer" that the other rows could not tell.
  // The depth under which the side view is scaled as if it were 0.1 m (line 1208), and the distance
  // under which a beam's first point on the bottom is "level with the transducer" (line 1186): at 0.15 m
  // the live sonar's forward beam starts 0.06 m behind, at 0.1 m and under it is level.
  const shallow: [string, string[]][] = [
    [
      "0.15",
      [
        "h:64214211:3785 x:← stern|bow →|0.15 m deep {viewBox=0 0 340 43}",
        "r:SideScan 455 kHz CHIRP=range 40 m · up to 0.06 m front to back on the bottom|SideScan 1075 kHz CHIRP=range 40 m · up to 0.00 m front to back on the bottom|Scout Wide (two units)=range 30 m · 1.3 m front to back on the bottom, from 0.55 m behind to 0.77 m ahead|Scout=range 30 m · 0.67 m front to back on the bottom, from 0.10 m ahead to 0.77 m ahead|ActiveTarget 2 Forward=range 30 m · 30.1 m front to back on the bottom, from 0.06 m behind to 30.0 m ahead|ActiveTarget 2 Down, fan along keel=range 30 m · up to 0.72 m front to back on the bottom|2D Medium CHIRP 83 kHz=max depth 305 m · up to 0.14 m front to back on the bottom|2D High CHIRP 200 kHz=max depth 305 m · up to 0.05 m front to back on the bottom|ActiveTarget 2 Down, fan across=range 30 m · up to 0.12 m front to back on the bottom|DownScan 700 kHz CHIRP=max depth 46 m · up to 0.01 m front to back on the bottom|DownScan 1200 kHz CHIRP=max depth 27 m · up to 0.01 m front to back on the bottom",
      ],
    ],
    [
      "0.1",
      [
        "h:c376f69c:3807 x:← stern|bow →|0.10 m deep {viewBox=0 0 340 43}",
        "r:SideScan 455 kHz CHIRP=range 40 m · up to 0.04 m front to back on the bottom|SideScan 1075 kHz CHIRP=range 40 m · up to 0.00 m front to back on the bottom|Scout Wide (two units)=range 30 m · 0.88 m front to back on the bottom, from 0.36 m behind to 0.51 m ahead|Scout=range 30 m · 0.45 m front to back on the bottom, from 0.07 m ahead to 0.51 m ahead|ActiveTarget 2 Forward=range 30 m · 30.0 m front to back on the bottom, from level with the transducer to 30.0 m ahead|ActiveTarget 2 Down, fan along keel=range 30 m · up to 0.48 m front to back on the bottom|2D Medium CHIRP 83 kHz=max depth 305 m · up to 0.09 m front to back on the bottom|2D High CHIRP 200 kHz=max depth 305 m · up to 0.04 m front to back on the bottom|ActiveTarget 2 Down, fan across=range 30 m · up to 0.08 m front to back on the bottom|DownScan 700 kHz CHIRP=max depth 46 m · up to 0.01 m front to back on the bottom|DownScan 1200 kHz CHIRP=max depth 27 m · up to 0.01 m front to back on the bottom",
      ],
    ],
    [
      "0.05",
      [
        "h:68d22944:3782 x:← stern|bow →|0.05 m deep {viewBox=0 0 340 43}",
        "r:SideScan 455 kHz CHIRP=range 40 m · up to 0.02 m front to back on the bottom|SideScan 1075 kHz CHIRP=range 40 m · up to 0.00 m front to back on the bottom|Scout Wide (two units)=range 30 m · 0.44 m front to back on the bottom, from 0.18 m behind to 0.26 m ahead|Scout=range 30 m · 0.22 m front to back on the bottom, from level with the transducer to 0.26 m ahead|ActiveTarget 2 Forward=range 30 m · 30.0 m front to back on the bottom, from level with the transducer to 30.0 m ahead|ActiveTarget 2 Down, fan along keel=range 30 m · up to 0.24 m front to back on the bottom|2D Medium CHIRP 83 kHz=max depth 305 m · up to 0.05 m front to back on the bottom|2D High CHIRP 200 kHz=max depth 305 m · up to 0.02 m front to back on the bottom|ActiveTarget 2 Down, fan across=range 30 m · up to 0.04 m front to back on the bottom|DownScan 700 kHz CHIRP=max depth 46 m · up to 0.00 m front to back on the bottom|DownScan 1200 kHz CHIRP=max depth 27 m · up to 0.00 m front to back on the bottom",
      ],
    ],
  ];

  it.each(shallow)("side view at a depth of %s m", (dep, expected) => {
    const view = sideView(inputOf({ name: "x", over: { dep }, behind: ALL }));
    expect(toldOf(view, ["side-svg", "side-res"], true)).toEqual(expected);
  });
});

describe("the 3D scene and its drawing: the least reach (build3D, line 1227)", () => {
  // The rows of this describe were added after the module was written, for a survivor of the mutation
  // round (commit 69f853f): a change of the scene's least reach that the other rows could not tell.
  // with no beam the scene reaches the least of 3 m (to 4 on the grid) in water under 5 m
  // what is tested, the depth, the scene, and the log of the canvas
  const least: [string, string, string][] = [
    ["1", "1/4/0/0 010c94de", "132:1f02c86c"],
    ["4.99", "4.99/4/0/0 010c94de", "132:48ab777f"],
    ["5", "5/4/0/0 010c94de", "132:e10fbe48"],
    ["5.5", "5.5/4/0/0 010c94de", "132:fac68add"],
  ];

  it.each(least)("no beam ticked at a depth of %s m", (dep, scene, log) => {
    const input = inputOf({ name: "x", over: { dep }, behind: NONE });
    expect(sceneSum(buildScene(input))).toBe(scene);
    expect(logSum(drawn(input))).toBe(log);
  });
});

/** The seven elements of the section, in the order the rows of the arithmetic describes tell them. */
const SECTION_KEYS = [
  "fp-svg",
  "fp-res",
  "ssb-all",
  "allb-res",
  "side-svg",
  "side-res",
  "cmp-serr",
] as const;

/** What a row of the arithmetic describes sets: the transducers and the fields that differ; all beams are ticked. */
type Spec = Pick<Case, "first" | "second" | "live" | "over" | "behind">;

/**
 * The whole section for one input: the scene and the canvas log as part 4 tells them, and each
 * element of the section (a long html as its digest and length, a list of rows as their number and digest).
 */
function expectSection(label: string, spec: Spec, scene: string, log: string, views: string[]) {
  const got = sectionOf(label, spec);
  expect(got.scene).toBe(scene);
  expect(got.log).toBe(log);
  expect(got.views).toEqual(views);
}

/** What `expectSection` compares for one input: the scene, the canvas log and the elements of the section. */
function sectionOf(label: string, spec: Spec) {
  const input = inputOf({ name: label, behind: ALL, ...spec }, LIGHT, true);
  return {
    scene: sceneSum(buildScene(input)),
    log: logSum(drawn(input)),
    views: toldOf(compareView(input), SECTION_KEYS, false),
  };
}

describe("the order of floating-point arithmetic at typed values (round 1 of the review of PR #82)", () => {
  // The rows of this describe were added after the module was written. A change of the order of the
  // operations of a formula (`a / b` as `a * (1 / b)`, `a * b * c` as `a * (b * c)`) that gives a value
  // one unit in the last place off passes every row above, and still changes a number the page writes
  // unrounded (the points of a picture, the scene's triangles) or a rounded one at a tie. Each row is an
  // input a visitor types (one or two decimals; two ranges are written in full) that shows one such
  // change of `beams.ts`: line 1137 (`ext * 1.1`, the scene's reach), line 1130 (the fan's angle on the
  // bottom in the scene) and line 558 (the same in the picture), line 786 (`top + H * s + 2`, the
  // height of the view from behind), and line 435 (`2 * r.span * 180 / Math.PI`, the width of a fan in
  // the text). Expected values are printed by the legacy lines run in Node, never by the port.
  const rows: [string, Spec, string, string, string[]][] = [
    [
      "depth 150, side range 8, live range 42.5",
      { over: { dep: "150", ssr: "8", atr: "42.5" } },
      "150/100/520/85 b27d5510",
      "5121:d400a176",
      [
        "h:13199bd0:1866",
        "r:11:4ca2df5d",
        "h:fa7e834b:7069 {viewBox=0 0 340 262}",
        "r:11:fa8cef90",
        "h:66b78326:3292 {viewBox=0 0 340 262}",
        "r:11:dfa0b9a7",
        "t: [hidden]",
      ],
    ],
    [
      "depth 45.05, a fan just under its limit",
      { over: { dep: "45.05" } },
      "45.05/44/600/86 ab4eb161",
      "5770:73d60c24",
      [
        "h:35c85140:2719",
        "r:11:3ef8c646",
        "h:7775819d:7258 {viewBox=0 0 340 220}",
        "r:11:1424e84b",
        "h:0ecbe903:3368 {viewBox=0 0 340 262}",
        "r:11:6a9fbd0c",
        "t: [hidden]",
      ],
    ],
    [
      "depth 40, both ranges 46",
      { over: { dep: "40", ssr: "46", atr: "46" } },
      "40/51/969/93 2c70bb9a",
      "8722:8586293e",
      [
        "h:62141762:9306",
        "r:11:3d91a67d",
        "h:ebb0f7d8:5770 {viewBox=0 0 340 179}",
        "r:11:1e7d12c1",
        "h:5f56d491:4012 {viewBox=0 0 340 179}",
        "r:11:c1de106a",
        "t: [hidden]",
      ],
    ],
    // The side range here equals the depth: the side fans reach the bottom at one point, so the scene, the
    // footprints, the view from behind and the side view's rows differ from what the earlier page printed
    // (it said "doesn't reach the bottom"); their values are the port's, set by that decision.
    [
      "depth 4.9, ranges 4.9 and the next number up",
      { over: { dep: "4.9", ssr: "4.9", atr: "4.900000000000001" } },
      "4.9/6/1038/94 be298da4",
      "9328:bffe73dc",
      [
        "h:93c372cd:10527",
        "r:11:c173c524",
        "h:947e9370:7380 {viewBox=0 0 340 200}",
        "r:11:1bd49ca3",
        "h:a812a1f6:3764 {viewBox=0 0 340 199}",
        "r:11:150edcad",
        "t: [hidden]",
      ],
    ],
    [
      "depth 0.45, side range the next number over 10",
      { over: { dep: "0.45", ssr: "10.000000000000002" } },
      "0.45/33/1346/96 1b9ca5f0",
      "11796:7ff04e7b",
      [
        "h:6a40b91a:14655",
        "r:11:fca85d1c",
        "h:c86aa19b:4302 {viewBox=0 0 340 56}",
        "r:11:170090a3",
        "h:fdc03ca1:3831 {viewBox=0 0 340 45}",
        "r:11:6e576969",
        "t: [hidden]",
      ],
    ],
    [
      "depth 0.05, the other live preset",
      { live: "other", over: { dep: "0.05" } },
      "0.05/33/1120/94 d777e84d",
      "9971:d70f64c9",
      [
        "h:a861cf56:12706",
        "r:10:5776a59b",
        "h:092f8e1b:4046 {viewBox=0 0 340 44}",
        "r:10:d4c5d742",
        "h:1f32c784:3535 {viewBox=0 0 340 43}",
        "r:10:42bd8be7",
        "t: [hidden]",
      ],
    ],
    // Not a pair the page offers now (the live sonar AT2 with a Humminbird first transducer). The row stays: its
    // views are the earlier lines' own numbers at this pair; at an offered pair they would be the port's.
    [
      "Humminbird 1400, MEGA fan 107.6, depth 46.8",
      { first: "hb_xm14hw", over: { dep: "46.8", down2: "107.6" } },
      "46.8/68/752/90 71c6f4ce",
      "6958:b060be13",
      [
        "h:fe2e7d55:4034",
        "r:13:7bba1a69",
        "h:2f8914f2:8472 {viewBox=0 0 340 162}",
        "r:13:bf9592cd",
        "h:f1348e15:3802 {viewBox=0 0 340 262}",
        "r:13:1aaf42b6",
        "t: [hidden]",
      ],
    ],
    [
      "live fan 5.5 degrees",
      { over: { atw: "5.5" } },
      "10/44/1338/96 0d75e14f",
      "11764:7d152b72",
      [
        "h:fdfa3d8d:14530",
        "r:11:6a031f9a",
        "h:5dd6b625:4421 {viewBox=0 0 340 82}",
        "r:11:4473de0a",
        "h:e03a8664:3826 {viewBox=0 0 340 96}",
        "r:11:5e63a7ac",
        "t: [hidden]",
      ],
    ],
    // The next ten rows come from the arithmetic round over the whole module (round 1 of the review): changes
    // of the order of operations of 34 formulas that passed every row above and change the page for typed
    // input. Each row is a page as a visitor sets it (all beams ticked, one or two decimals); ten of them
    // together show all 34 (found by drawing 3,000 such pages with each change and keeping a small cover).
    // Not a pair the page offers now (the live sonar AT2 with a Humminbird first transducer); kept, as the row above.
    [
      "typed input 1: hb_xm14hw and hb_xm9hw, at2, depth 3.7",
      {
        first: "hb_xm14hw",
        second: "hb_xm9hw",
        over: {
          dep: "3.7",
          ssr: "3.7",
          atr: "3.7",
          atw: "109.9",
          att: "20.8",
          atsb: "67.7",
          atfa: "62.7",
          sso: "3.2",
          sst: "4.3",
          dst: "4.9",
          zt: "0.4",
          ssalign: "inner",
        },
      },
      "3.7/5/992/93 de22dc2a",
      "8905:d6c44d91",
      [
        "h:920e74c5:7317",
        "r:13:d263d442",
        "h:693bf6d8:8403 {viewBox=0 0 340 200}",
        "r:13:c217c3cd",
        "h:a32adc77:4102 {viewBox=0 0 340 201}",
        "r:13:fcee704f",
        "t: [hidden]",
      ],
    ],
    // The earlier lines printed this row with the live sonar LiveScope Plus, which the page does not offer with a
    // Humminbird first transducer. With ML2, which it offers, the scene, the log and the first view are still the
    // earlier lines'; the hashes of the three live views (`r:12:`) are the port's own, not printed by the earlier lines.
    [
      "typed input 2: hb_xm920, ml2, depth 18.6",
      {
        first: "hb_xm920",
        live: "ml2",
        over: {
          dep: "18.6",
          ssr: "141.1",
          atr: "23.7",
          atw: "149.1",
          att: "77.6",
          atsb: "54.1",
          atfa: "6.3",
          sso: "6.6",
          sst: "4.2",
          dst: "4.7",
          zt: "0.2",
          ssalign: "inner",
          cone0: "67.3",
          cone1: "69.1",
          down0: "51.1",
          down1: "106.8",
          down2: "45.1",
          side0: "61.2",
          side1: "65.7",
          side2: "45.3",
        },
      },
      "18.6/105/1337/101 a3a76bff",
      "11801:20e1e0db",
      [
        "h:ecf81385:16107",
        "r:12:07c0fc47",
        "h:3f80fd03:5299 {viewBox=0 0 340 73}",
        "r:12:f2683442",
        "h:69791e35:4428 {viewBox=0 0 340 166}",
        "r:12:5eaff1e8",
        "t: [hidden]",
      ],
    ],
    [
      "typed input 3: hb_xm14cmsi, ml2, depth 29.8",
      {
        first: "hb_xm14cmsi",
        live: "ml2",
        over: {
          dep: "29.8",
          ssr: "41.15",
          atr: "55.68",
          atw: "170.74",
          att: "60.72",
          atsb: "17.84",
          atfa: "13.18",
          sso: "12.88",
          sst: "0.92",
          dst: "3.35",
          zt: "2.25",
          ssalign: "center",
        },
      },
      "29.8/62/1121/94 b3d64a99",
      "9946:2657eb17",
      [
        "h:6467bb30:12153",
        "r:10:8f816ee5",
        "h:06e37885:5220 {viewBox=0 0 340 127}",
        "r:10:a6e3016e",
        "h:e1c1ac4f:4060 {viewBox=0 0 340 126}",
        "r:10:89c5796b",
        "t: [hidden]",
      ],
    ],
    [
      "typed input 4: hb_xnt9hw150, ml2, depth 13.69",
      {
        first: "hb_xnt9hw150",
        live: "ml2",
        over: {
          dep: "13.69",
          ssr: "37.92",
          atr: "93.89",
          atw: "111.7",
          att: "31.53",
          atsb: "88.55",
          atfa: "41.36",
          sso: "4.47",
          sst: "4.97",
          dst: "2.99",
          zt: "1.82",
          ssalign: "center",
          cone0: "91.33",
          cone1: "47.43",
          down0: "27.27",
          down1: "69.92",
          side0: "46.35",
          side1: "30.78",
        },
      },
      "13.69/104/1120/95 de29f4a7",
      "10012:993ff8e9",
      [
        "h:7ed7947a:13354",
        "r:10:6c5c7f1c",
        "h:9664ef58:4733 {viewBox=0 0 340 99}",
        "r:10:39f2a355",
        "h:342da17d:3673 {viewBox=0 0 340 65}",
        "r:10:29008850",
        "t: [hidden]",
      ],
    ],
    [
      "typed input 5: lowrance, other, depth 0.8",
      {
        live: "other",
        over: {
          dep: "0.8",
          ssr: "0.8",
          atr: "0.8",
          atw: "131.7",
          att: "67.9",
          atsb: "28.2",
          atfa: "44.8",
          sso: "7.5",
          sst: "5.1",
          dst: "0.7",
          zt: "0",
          ssalign: "center",
          cone0: "71.1",
          cone1: "77",
          down0: "67.6",
          down1: "74.3",
          side0: "38.2",
          side1: "18.6",
        },
      },
      "0.8/4/765/88 9d9390fe",
      "7044:82d788b6",
      [
        "h:3734c405:5396",
        "r:10:89c29957",
        "h:987c1a98:6304 {viewBox=0 0 340 168}",
        "r:10:86f7b590",
        "h:e2e4bffb:3386 {viewBox=0 0 340 168}",
        "r:10:f98e7426",
        "t: [hidden]",
      ],
    ],
    [
      "typed input 6: hb_xnt9hw150, ml2, depth 5.12",
      {
        first: "hb_xnt9hw150",
        live: "ml2",
        over: {
          dep: "5.12",
          ssr: "3.81",
          atr: "73.62",
          atw: "166.61",
          att: "56.75",
          atsb: "69.06",
          atfa: "20.68",
          sso: "1.63",
          sst: "4.62",
          dst: "1.62",
          zt: "2.91",
          ssalign: "center",
        },
      },
      "5.12/81/992/91 425f69af",
      "8920:0a9a2a48",
      [
        "h:6a54b9c8:9642",
        "r:10:4129d279",
        "h:9bdd72ca:5573 {viewBox=0 0 340 61}",
        "r:10:d49c0baa",
        "h:725c5952:3276 {viewBox=0 0 340 53}",
        "r:10:973c3b6c",
        "t: [hidden]",
      ],
    ],
    // Not a pair the page offers now (a Lowrance second transducer and the live sonar AT2XL with a Humminbird first
    // transducer); kept, as the first row of this describe at such a pair.
    [
      "typed input 7: hb_xm14cmsi and lowrance, at2xl, depth 8",
      {
        first: "hb_xm14cmsi",
        second: "lowrance",
        live: "at2xl",
        over: {
          dep: "8",
          ssr: "27.97",
          atr: "8.98",
          atw: "93.51",
          att: "59.5",
          atsb: "54.72",
          atfa: "86.89",
          sso: "9.65",
          sst: "3.83",
          dst: "4.38",
          zt: "1.74",
          ssalign: "inner",
        },
      },
      "8/31/1564/102 cbfa6c7e",
      "13594:86376196",
      [
        "h:473af320:17146",
        "r:13:1a1458d2",
        "h:9bbc10a4:5817 {viewBox=0 0 340 88}",
        "r:13:c1aab3ca",
        "h:84c3f61c:4790 {viewBox=0 0 340 197}",
        "r:13:6b99b67b",
        "t: [hidden]",
      ],
    ],
    [
      "typed input 8: lowrance, at2xl, depth 67.7",
      {
        live: "at2xl",
        over: {
          dep: "67.7",
          ssr: "98.9",
          atr: "3.9",
          atw: "110.9",
          att: "68.4",
          atsb: "29.4",
          atfa: "66.4",
          sso: "0.3",
          sst: "3.4",
          dst: "5.6",
          zt: "2",
          ssalign: "center",
        },
      },
      "67.7/101/584/87 c4c5b305",
      "5651:d6dbc53f",
      [
        "h:4fd42f98:3550",
        "r:11:73f0ceff",
        "h:a4c5c60d:6884 {viewBox=0 0 340 159}",
        "r:11:640ac910",
        "h:66bbfd44:3339 {viewBox=0 0 340 262}",
        "r:11:c8c20d1b",
        "t: [hidden]",
      ],
    ],
    [
      "typed input 9: lowrance, at2, depth 43",
      {
        over: {
          dep: "43",
          ssr: "43",
          atr: "43",
          atw: "5.53",
          att: "27.48",
          atsb: "9.97",
          atfa: "12.2",
          sso: "1.98",
          sst: "4.22",
          dst: "4.98",
          zt: "1.88",
          ssalign: "inner",
        },
      },
      "43/48/758/88 7744d3af",
      "7052:3d639a8f",
      [
        "h:bd7ea488:4824",
        "r:11:07913cb7",
        "h:62b85ec2:7272 {viewBox=0 0 340 199}",
        "r:11:3961bf19",
        "h:f0b46703:3477 {viewBox=0 0 340 199}",
        "r:11:cfaa7c81",
        "t: [hidden]",
      ],
    ],
    // Not a pair the page offers now (the first transducer "other" offers no second one); kept, as the first row of
    // this describe at such a pair.
    [
      "typed input 10: other and lowrance_nose, ml2, depth 0.4",
      {
        first: "other",
        second: "lowrance_nose",
        live: "ml2",
        over: {
          dep: "0.4",
          ssr: "58.2",
          atr: "56",
          atw: "90.5",
          att: "16.1",
          atsb: "13.1",
          atfa: "54.9",
          sso: "2.6",
          sst: "3.8",
          dst: "5.9",
          zt: "0.5",
          ssalign: "center",
        },
      },
      "0.4/10/1335/100 3591052c",
      "11712:7ea0616d",
      [
        "h:e6a1be04:14906",
        "r:12:70110981",
        "h:b1350c26:4954 {viewBox=0 0 340 50}",
        "r:12:09e086ff",
        "h:494b2b14:4075 {viewBox=0 0 340 56}",
        "r:12:8cf0f10f",
        "t: [hidden]",
      ],
    ],
    // The next three rows were added in one round over the order of arithmetic of the whole module).
    // Rows 11 and 12 show `Math.tan(x)` written as `Math.sin(x) / Math.cos(x)` at the side fan's inner and outer edge
    // (lines 347, 505, 731 and 1171) and `Rf * Rf - d * d` as `(Rf - d) * (Rf + d)` (line 558); row 13 shows
    // `p[0] * s` of the side view's outline written as `p[0] / (1 / s)` (line 929), a coordinate at a tie of its
    // first decimal, with two beams ticked. Views are printed by the earlier lines; the scene and the log are the
    // port's, and equal the earlier lines' when the earlier fill (`fanTriangles`) is asked for.
    // Not a pair the page offers now (the live sonar AT2XL with a Humminbird first transducer); kept, as the first
    // row of this describe at such a pair.
    [
      "typed input 11: hb_xm9hw, at2xl, depth 8.69",
      {
        first: "hb_xm9hw",
        live: "at2xl",
        over: { dep: "8.69", sso: "12.6", side0: "24.3", side1: "12.3", side2: "23.3" },
      },
      "8.69/43/1561/102 ecd16350",
      "13603:0e854fa0",
      [
        "h:4573f435:17458",
        "r:13:7f6a58f5",
        "h:476be670:5347 {viewBox=0 0 340 78}",
        "r:13:fea1040c",
        "h:431b399b:4512 {viewBox=0 0 340 88}",
        "r:13:74e1724d",
        "t: [hidden]",
      ],
    ],
    // Not a pair the page offers now (the live sonar AT2 with a Humminbird first transducer); kept, as the first row
    // of this describe at such a pair.
    [
      "typed input 12: hb_xm14hw, at2, depth 16.58",
      {
        first: "hb_xm14hw",
        over: {
          dep: "16.58",
          atr: "99.37",
          atw: "177.54",
          att: "12.3",
          side0: "10.4",
          side2: "66.71",
        },
      },
      "16.58/110/1562/102 3e1491a9",
      "13610:abb5f568",
      [
        "h:ccd7ca1f:17815",
        "r:13:2f5c9405",
        "h:f0a9b34c:5805 {viewBox=0 0 340 69}",
        "r:13:40c933f5",
        "h:ed2b76a9:4548 {viewBox=0 0 340 69}",
        "r:13:605e7c72",
        "t: [hidden]",
      ],
    ],
    // Not a pair the page offers now (the second transducer lowrance_nose with a Humminbird first transducer); kept,
    // as the first row of this describe at such a pair.
    [
      "typed input 13: hb_xm920 and lowrance_nose, ml2, two beams, depth 40",
      {
        first: "hb_xm920",
        second: "lowrance_nose",
        live: "ml2",
        behind: only("side0", "lives"),
        over: {
          dep: "40",
          ssr: "120.30906552542001",
          atr: "9.3",
          atsb: "9.0",
          sso: "2.41",
          sst: "1.4",
        },
      },
      "40/133/185/5 23e3af1d",
      "1753:bb7ce3a8",
      [
        "h:242db6ff:4097",
        "r:2:6d915b05",
        "h:ac861ce6:1580 {viewBox=0 0 340 95}",
        "r:2:fb5f3495",
        "h:1c87f7c0:1151 {viewBox=0 0 340 262}",
        "r:2:56b7138b",
        "t: [hidden]",
      ],
    ],
  ];

  it.each(rows)("%s", (label, spec, scene, log, views) => {
    expectSection(label, spec, scene, log, views);
  });
});

describe("the order of floating-point arithmetic, rows added for the survivors of a mutation run (batch 1)", () => {
  // Each row is an input a visitor can type (one or two decimals, or a number written in full) that
  // shows one change of the order of the operations of a formula in `beams.ts` that the rows above
  // do not show: line 447 (`h1 + ((h2 - h1) * j) / 6`, a division as a product by the reciprocal),
  // line 488 (`2 * r.span`, the width of a ring's fan in the text), line 606
  // (`Math.sqrt(Rc * Rc - d * d)`, the reach of a cone: the difference of squares written as
  // `(Rc - d) * (Rc + d)`, and `d * d` as `d / (1 / d)`), line 741 (`Math.acos(H / R)`), line 1073
  // (the cross product of the fill of the 3D bottom, one product spread over a difference) and line
  // 1264 (`H * H` as `H / (1 / H)`). The values are the real source's own; the rows pin its current
  // numbers, not an independent oracle.
  const rows: [string, Spec, string, string, string[]][] = [
    [
      "depth 0.24, live range 1.13",
      { over: { dep: "0.24", atr: "1.13" } },
      "0.24/4/1346/96 b6a9152a",
      "11764:ca13e05a",
      [
        "h:9c128cde:14618",
        "r:11:af54933d",
        "h:af529476:4373 {viewBox=0 0 340 56}",
        "r:11:a0ad7a43",
        "h:2202240c:3984 {viewBox=0 0 340 76}",
        "r:11:d67a0feb",
        "t: [hidden]",
      ],
    ],
    [
      "depth 290.6",
      { over: { dep: "290.6" } },
      "290.6/192/520/85 fbb7b0ba",
      "5217:1767063c",
      [
        "h:d6109db0:2376",
        "r:11:5a811667",
        "h:c1e73411:7147 {viewBox=0 0 340 262}",
        "r:11:be750b06",
        "h:1eb48529:3169 {viewBox=0 0 340 262}",
        "r:11:9f7201a7",
        "t: [hidden]",
      ],
    ],
    [
      "depth 283.8",
      { over: { dep: "283.8" } },
      "283.8/188/520/85 f47f6935",
      "5217:b300226d",
      [
        "h:e5df49c1:2629",
        "r:11:a10465b5",
        "h:ed17684c:7057 {viewBox=0 0 340 262}",
        "r:11:8eb2e590",
        "h:18824c63:3171 {viewBox=0 0 340 262}",
        "r:11:353fdd89",
        "t: [hidden]",
      ],
    ],
    [
      "depth 1.4, live range 1.4000000000000001, live sonar other",
      { live: "other", over: { dep: "1.4", atr: "1.4000000000000001" } },
      "1.4/18/977/93 6b63aad0",
      "8817:1548e839",
      [
        "h:9cb31597:10781",
        "r:10:da31c688",
        "h:6ed8e9fd:4937 {viewBox=0 0 340 56}",
        "r:10:ca81725a",
        "h:501c92ac:3783 {viewBox=0 0 340 199}",
        "r:10:5b6589f1",
        "t: [hidden]",
      ],
    ],
    [
      "depth 305.00000000000006, live range 305.0000000000001, live sonar at2xl",
      { live: "at2xl", over: { dep: "305.00000000000006", atr: "305.0000000000001" } },
      "305.00000000000006/336/696/86 5d86cddf",
      "6826:a4b40071",
      [
        "h:42fbe1be:4630",
        "r:11:b038a966",
        "h:77e5eb6c:8408 {viewBox=0 0 340 199}",
        "r:11:db542418",
        "h:7abd9ea3:3276 {viewBox=0 0 340 199}",
        "r:11:5a55fcb7",
        "t: [hidden]",
      ],
    ],
    [
      "depth 302.52",
      { over: { dep: "302.52" } },
      "302.52/200/520/85 627355d8",
      "5249:eab9b1e0",
      [
        "h:b7772563:2124",
        "r:11:6d96ad7b",
        "h:87ca154e:7641 {viewBox=0 0 340 262}",
        "r:11:7a1684fa",
        "h:3f7bb025:3258 {viewBox=0 0 340 262}",
        "r:11:7bf799d3",
        "t: [hidden]",
      ],
    ],
    [
      "fan width 107.5",
      { over: { atw: "107.5" } },
      "10/44/1345/96 bda8ce67",
      "11821:5843276d",
      [
        "h:0a7b3965:14669",
        "r:11:eba010bc",
        "h:010a2421:4450 {viewBox=0 0 340 82}",
        "r:11:d0e5beb2",
        "h:c1f2f376:3901 {viewBox=0 0 340 95}",
        "r:11:9c3e3171",
        "t: [hidden]",
      ],
    ],
  ];

  it.each(rows)("%s", (label, spec, scene, log, views) => {
    expectSection(label, spec, scene, log, views);
  });
});

describe("the exact limit of a side fan's reach (xO > xIn, legacy lines 523, 1047, 1106 and 1262)", () => {
  // The rows of this describe were added after the module was written, for the mutation round. A side
  // fan reaches the bottom only where its outer edge `xO` is farther out than its inner edge `xIn`.
  // With the fan of the second frequency (its width 0.42 of the widest), the fans centred (field
  // `ssalign`) and a range written in full, the reach `sqrt(R * R - d * d)` is exactly `d / tan(aIn)`,
  // so `xO` equals `xIn`: the beam is not drawn, and `>=` in its place would draw it as a line.
  // The ranges were found by trying the numbers next to hypot(d, xIn) for each typed depth in steps of
  // 0.1 m; the next number down gives a smaller reach, and the next up a larger one. The values
  // are printed by the legacy lines run in Node.
  const rows: [string, Spec, string, string, string[]][] = [
    [
      "depth 0.9, range 0.9890530825922429",
      { over: { dep: "0.9", ssr: "0.9890530825922429", ssalign: "center" } },
      "0.9/33/1281/94 14bfc7a7",
      "11259:6385202f",
      [
        "h:6ba426ff:12937",
        "r:11:6ba5bab5",
        "h:c307c883:5906 {viewBox=0 0 340 73}",
        "r:11:4c5a6c1b",
        "h:1fa874cd:3738 {viewBox=0 0 340 47}",
        "r:11:2d81b1d8",
        "t: [hidden]",
      ],
    ],
    [
      "depth 6.3, range 6.9233715781457",
      { over: { dep: "6.3", ssr: "6.9233715781457", ssalign: "center" } },
      "6.3/33/1281/94 ab36138e",
      "11259:3f67b6d6",
      [
        "h:5010acd4:12764",
        "r:11:55bcba55",
        "h:6dd3c9ad:5925 {viewBox=0 0 340 76}",
        "r:11:536e35a0",
        "h:a4ac791f:3777 {viewBox=0 0 340 75}",
        "r:11:1b427e7b",
        "t: [hidden]",
      ],
    ],
    [
      "depth 7.2, range 7.912424660737943",
      { over: { dep: "7.2", ssr: "7.912424660737943", ssalign: "center" } },
      "7.2/33/1281/94 a69ec98c",
      "11259:34236014",
      [
        "h:be4aa24d:12730",
        "r:11:f2048d49",
        "h:47d46440:5926 {viewBox=0 0 340 81}",
        "r:11:54582587",
        "h:a78a7a7a:3784 {viewBox=0 0 340 80}",
        "r:11:0ca93949",
        "t: [hidden]",
      ],
    ],
    [
      "depth 6.3, the range the next number down",
      { over: { dep: "6.3", ssr: "6.923371578145699", ssalign: "center" } },
      "6.3/33/1281/94 18e2101c",
      "11259:bd99fbf0",
      [
        "h:5010acd4:12764",
        "r:11:55bcba55",
        "h:f334eb33:5903 {viewBox=0 0 340 76}",
        "r:11:536e35a0",
        "h:a4ac791f:3777 {viewBox=0 0 340 75}",
        "r:11:1b427e7b",
        "t: [hidden]",
      ],
    ],
    [
      "depth 6.3, the range the next number up",
      { over: { dep: "6.3", ssr: "6.923371578145701", ssalign: "center" } },
      "6.3/33/1345/96 148d80c5",
      "11789:ea1edf3f",
      [
        "h:2d21e750:14482",
        "r:11:d43dfe82",
        "h:b4dff977:6195 {viewBox=0 0 340 76}",
        "r:11:3bd1edcf",
        "h:a4ac791f:3777 {viewBox=0 0 340 75}",
        "r:11:3648f748",
        "t: [hidden]",
      ],
    ],
  ];

  it.each(rows)("%s", (label, spec, scene, log, views) => {
    expectSection(label, spec, scene, log, views);
  });
});

describe("a side fan whose range equals the depth reaches the bottom at one point, straight under the boat", () => {
  // The SideScan section's beam view has it so (its "Bottom covered" row gives the strip 0.00 m wide); the
  // footprints, the view from behind, the side view's rows and the 3D scene say the same at that end value.
  const NO = "doesn't reach the bottom";
  const STRIP = "0.00 m wide strip of bottom: from under the boat out to 0.00 m each side";
  const BELOW = "9.999999999999998";
  const ABOVE = "10.000000000000002";
  const SIDES = only("side0", "side1");
  const at = (ssr: string, over: RawFields = {}, locale = "en-US") =>
    inputOf({ name: "x", over: { dep: "10", ssr, ...over }, behind: SIDES, locale });
  const told = (view: SectionView, key: string): string[] =>
    rows(view[key]?.html ?? "")?.list ?? [];

  it("gives the footprints' rows the strip, as just over the end value does", () => {
    const expected = [
      `SideScan 455 kHz CHIRP=range 10 m · ${STRIP}; up to 0.35 m long front to back`,
      `SideScan 1075 kHz CHIRP=range 10 m · ${STRIP}; up to 0.15 m long front to back`,
    ];
    expect(told(footprintView(at("10")), "fp-res")).toEqual(expected);
    expect(told(footprintView(at(ABOVE)), "fp-res")).toEqual(expected);
  });

  it("draws both sides of each fan in the footprints, with no corner that is not a number", () => {
    const svg = footprintView(at("10"))["fp-svg"]?.html ?? "";
    expect(svg.match(/<polygon /g)?.length).toBe(4);
    expect(svg).not.toContain("NaN");
    expect(svg).not.toContain("Infinity");
  });

  it("gives the view from behind's rows the strip, and draws the bottom it touches", () => {
    const view = behindView(at("10"));
    expect(told(view, "allb-res")).toEqual([
      `SideScan 455 kHz CHIRP=range 10 m · ${STRIP}`,
      `SideScan 1075 kHz CHIRP=range 10 m · ${STRIP}`,
    ]);
    expect(told(behindView(at(ABOVE)), "allb-res")).toEqual(told(view, "allb-res"));
    const svg = view["ssb-all"]?.html ?? "";
    expect(svg.match(/stroke-width="3"/g)?.length).toBe(4);
    expect(svg).not.toContain("NaN");
  });

  it("gives the side view's rows the length front to back, as just over the end value does", () => {
    const expected = [
      "SideScan 455 kHz CHIRP=range 10 m · up to 0.35 m front to back on the bottom",
      "SideScan 1075 kHz CHIRP=range 10 m · up to 0.15 m front to back on the bottom",
    ];
    expect(told(sideView(at("10")), "side-res")).toEqual(expected);
    expect(told(sideView(at(ABOVE)), "side-res")).toEqual(expected);
  });

  it("writes the strip in sv-SE as it writes any other", () => {
    const sv = told(footprintView(at("10", {}, "sv-SE")), "fp-res");
    expect(sv[0]).toBe(
      "SideScan 455 kHz CHIRP=range 10 m · 0,00 m wide strip of bottom: from under the boat out to 0,00 m each side; up to 0,35 m long front to back",
    );
  });

  it("covers a strip 0 wide when the reach is a hair above 0 and the inner edge is a hair from straight down but not at it", () => {
    // sso 4.98 gives the widest fan an inner edge 0.02 degrees from straight down: at a depth of 10 m its inner
    // distance is about 3.5 mm (under NO_GAP_UNDER) and the reach at ABOVE is about 0.2 micrometres (2e-7 m), so the reach is the nearer.
    const input = at(ABOVE, { sso: "4.98" });
    expect(told(footprintView(input), "fp-res")[0]).toContain(STRIP);
    expect(told(behindView(input), "allb-res")[0]).toBe(
      `SideScan 455 kHz CHIRP=range 10 m · ${STRIP}`,
    );
    expect(told(sideView(input), "side-res")[0]).toMatch(/front to back on the bottom$/);
  });

  it("keeps the rows just under the end value as they are: the range does not reach the bottom", () => {
    const input = at(BELOW);
    const none = [
      `SideScan 455 kHz CHIRP=range 10 m · ${NO}`,
      `SideScan 1075 kHz CHIRP=range 10 m · ${NO}`,
    ];
    expect(told(footprintView(input), "fp-res")).toEqual(none);
    expect(told(behindView(input), "allb-res")).toEqual(none);
    expect(told(sideView(input), "side-res")).toEqual(none);
    expect(footprintView(input)["fp-svg"]?.html).not.toContain("<polygon");
  });

  it("keeps the rows just over the end value as they are", () => {
    const input = at(ABOVE);
    expect(told(footprintView(input), "fp-res")[0]).toContain(STRIP);
    expect(told(behindView(input), "allb-res")[0]).toContain(STRIP);
    expect(told(sideView(input), "side-res")[0]).toContain("up to 0.35 m");
  });

  it("covers nothing for a fan with a gap under the boat: the second frequency, its fans aimed at the center line", () => {
    // The widest fan reaches straight down; the second is narrower and keeps its centre, so it has a gap under the boat.
    const input = at("10", { ssalign: "center" });
    expect(told(footprintView(input), "fp-res")).toEqual([
      `SideScan 455 kHz CHIRP=range 10 m · ${STRIP}; up to 0.35 m long front to back`,
      `SideScan 1075 kHz CHIRP=range 10 m · ${NO}`,
    ]);
    expect(told(behindView(input), "allb-res")).toEqual([
      `SideScan 455 kHz CHIRP=range 10 m · ${STRIP}`,
      `SideScan 1075 kHz CHIRP=range 10 m · ${NO}`,
    ]);
    expect(told(sideView(input), "side-res")).toEqual([
      "SideScan 455 kHz CHIRP=range 10 m · up to 0.35 m front to back on the bottom",
      `SideScan 1075 kHz CHIRP=range 10 m · ${NO}`,
    ]);
  });

  it("covers nothing for fans with an upper edge of 0, whose inner edge is far from straight down", () => {
    const input = at("10", { sso: "0" });
    const none = [
      `SideScan 455 kHz CHIRP=range 10 m · ${NO}`,
      `SideScan 1075 kHz CHIRP=range 10 m · ${NO}`,
    ];
    expect(told(footprintView(input), "fp-res")).toEqual(none);
    expect(told(behindView(input), "allb-res")).toEqual(none);
    expect(told(sideView(input), "side-res")).toEqual(none);
  });

  it("reaches the bottom at a frequency's own greatest range that equals the depth", () => {
    // The 1075 kHz fan goes to 46 m at most: at a depth of 46 m it just touches the bottom.
    const input = inputOf({ name: "x", over: { dep: "46", ssr: "100" }, behind: SIDES });
    expect(told(footprintView(input), "fp-res")[1]).toMatch(
      /^SideScan 1075 kHz CHIRP=range 46 m \(frequency max\) · 0\.00 m wide strip of bottom: from under the boat out to 0\.00 m each side; up to /,
    );
    expect(told(behindView(input), "allb-res")[1]).toBe(
      `SideScan 1075 kHz CHIRP=range 46 m (frequency max) · ${STRIP}`,
    );
    expect(told(sideView(input), "side-res")[1]).toMatch(
      /up to [\d.]+ m front to back on the bottom$/,
    );
  });

  it("adds the footprint of each side to the 3D scene, as just over the end value does", () => {
    const end = buildScene(at("10"));
    const above = buildScene(at(ABOVE));
    const below = buildScene(at(BELOW));
    expect(end.tris.length).toBe(above.tris.length);
    expect(end.lines.length).toBe(above.lines.length);
    expect(end.tris.length).toBeGreaterThan(below.tris.length);
    expect(end.lines.length).toBe(below.lines.length + 4);
    for (const t of end.tris) {
      for (const p of t.p) for (const c of p) expect(Number.isNaN(c)).toBe(false);
    }
    for (const l of end.lines) {
      for (const p of l.p) for (const c of p) expect(Number.isNaN(c)).toBe(false);
    }
  });

  it("paints the 3D scene at the end value", () => {
    const log = drawn(at("10"));
    expect(log.length).toBeGreaterThan(0);
  });
});

describe("the 3D scene and its drawing: where labels lie near one another (render3D, line 1321)", () => {
  // The rows of this describe were added after the module was written, for the mutation round. A label is
  // left out when another lies within 90 px across and 26 px up or down (`LABEL.nearX`, `LABEL.nearY`);
  // a view that the visitor reaches by dragging, wheel or the zoom buttons turns one pair of labels at
  // a time over the limit, so changing a limit by one pixel changes which labels are drawn. The views were
  // found by drawing the module with a limit changed and keeping those where the canvas log differs;
  // the logs are printed by the legacy lines run in Node.
  const views: [string, Partial<Scene3dState>, string][] = [
    [
      "the vertical limit, zoomed out, from the left",
      { yaw: -0.95, pitch: 0, zoom: 0.5, zx: 1 },
      "10888:4a546ab2",
    ],
    [
      "the vertical limit, zoomed out, tilted",
      { yaw: -1, pitch: 0.15, zoom: 0.5, zx: 1 },
      "10888:4cb3ba38",
    ],
    ["the horizontal limit", { yaw: -0.3, pitch: 0.2, zoom: 1, zx: 1 }, "10889:877dc5d1"],
    [
      "the horizontal limit, zoomed out",
      { yaw: 0.6, pitch: -0.1, zoom: 0.5, zx: 1 },
      "10888:232e7eb9",
    ],
  ];

  it.each(views)("%s", (_what, state, log) => {
    expect(logSum(drawn(inputOf(caseNamed("start")), state))).toBe(log);
  });
});

describe("the view from behind (drawBehind, lines 1036 to 1083)", () => {
  const KEYS = ["ssb-all", "allb-res"];

  // what is tested, the message of the error the earlier lines throw if they do, and the two elements
  const cases: [string, string | null, string[]][] = [
    [
      "start",
      null,
      [
        "h:38a20cce:3900 x:port|starboard|10.0 m deep {viewBox=0 0 340 82}",
        "r:SideScan 455 kHz CHIRP=range 40 m · 77.5 m wide strip of bottom: from under the boat out to 38.7 m each side|Scout Wide (two units)=range 30 m · 56.6 m wide on the bottom, side to side|Scout=range 30 m · 52.3 m wide on the bottom, side to side|ActiveTarget 2 Forward=range 30 m · 8.5 m wide on the bottom, side to side|ActiveTarget 2 Down, fan across (135°)=range 30 m · 48.3 m wide on the bottom|DownScan 700 kHz CHIRP (51°)=max depth 46 m · 9.5 m wide on the bottom|2D Medium CHIRP 83 kHz (50°)=max depth 305 m · 9.3 m wide on the bottom|DownScan 1200 kHz CHIRP (30°)=max depth 27 m · 5.4 m wide on the bottom|2D High CHIRP 200 kHz (20°)=max depth 305 m · 3.5 m wide on the bottom|ActiveTarget 2 Down, fan along keel (18°)=range 30 m · 3.2 m wide on the bottom",
      ],
    ],
    [
      "all beams ticked",
      null,
      [
        "h:ce17b99b:4444 x:port|starboard|10.0 m deep {viewBox=0 0 340 82}",
        "r:SideScan 455 kHz CHIRP=range 40 m · 77.5 m wide strip of bottom: from under the boat out to 38.7 m each side|SideScan 1075 kHz CHIRP=range 40 m · 14.5 m wide strip of bottom: from under the boat out to 7.3 m each side|Scout Wide (two units)=range 30 m · 56.6 m wide on the bottom, side to side|Scout=range 30 m · 52.3 m wide on the bottom, side to side|ActiveTarget 2 Forward=range 30 m · 8.5 m wide on the bottom, side to side|ActiveTarget 2 Down, fan across (135°)=range 30 m · 48.3 m wide on the bottom|DownScan 700 kHz CHIRP (51°)=max depth 46 m · 9.5 m wide on the bottom|2D Medium CHIRP 83 kHz (50°)=max depth 305 m · 9.3 m wide on the bottom|DownScan 1200 kHz CHIRP (30°)=max depth 27 m · 5.4 m wide on the bottom|2D High CHIRP 200 kHz (20°)=max depth 305 m · 3.5 m wide on the bottom|ActiveTarget 2 Down, fan along keel (18°)=range 30 m · 3.2 m wide on the bottom",
      ],
    ],
    [
      "none ticked",
      null,
      [
        "h:e60a32a1:569 x:port|starboard|10.0 m deep {viewBox=0 0 340 262}",
        "r:No beams selected=tap one above",
      ],
    ],
    [
      "sv-SE",
      null,
      [
        "h:07ec5d09:4444 x:port|starboard|10,0 m deep {viewBox=0 0 340 82}",
        "r:SideScan 455 kHz CHIRP=range 40 m · 77,5 m wide strip of bottom: from under the boat out to 38,7 m each side|SideScan 1075 kHz CHIRP=range 40 m · 14,5 m wide strip of bottom: from under the boat out to 7,3 m each side|Scout Wide (two units)=range 30 m · 56,6 m wide on the bottom, side to side|Scout=range 30 m · 52,3 m wide on the bottom, side to side|ActiveTarget 2 Forward=range 30 m · 8,5 m wide on the bottom, side to side|ActiveTarget 2 Down, fan across (135°)=range 30 m · 48,3 m wide on the bottom|DownScan 700 kHz CHIRP (51°)=max depth 46 m · 9,5 m wide on the bottom|2D Medium CHIRP 83 kHz (50°)=max depth 305 m · 9,3 m wide on the bottom|DownScan 1200 kHz CHIRP (30°)=max depth 27 m · 5,4 m wide on the bottom|2D High CHIRP 200 kHz (20°)=max depth 305 m · 3,5 m wide on the bottom|ActiveTarget 2 Down, fan along keel (18°)=range 30 m · 3,2 m wide on the bottom",
      ],
    ],
    [
      "deep water, 60 m",
      null,
      [
        "h:daf25610:7245 x:port|starboard|60.0 m deep {viewBox=0 0 340 262}",
        "r:SideScan 455 kHz CHIRP=range 40 m · doesn't reach the bottom|SideScan 1075 kHz CHIRP=range 40 m · doesn't reach the bottom|Scout Wide (two units)=range 30 m · doesn't reach the bottom|Scout=range 30 m · doesn't reach the bottom|ActiveTarget 2 Forward=range 30 m · doesn't reach the bottom|ActiveTarget 2 Down, fan across=range 30 m · doesn't reach the bottom|DownScan 700 kHz CHIRP=max depth 46 m · doesn't reach the bottom|2D Medium CHIRP 83 kHz (50°)=max depth 305 m · 56.0 m wide on the bottom|DownScan 1200 kHz CHIRP=max depth 27 m · doesn't reach the bottom|2D High CHIRP 200 kHz (20°)=max depth 305 m · 21.2 m wide on the bottom|ActiveTarget 2 Down, fan along keel=range 30 m · doesn't reach the bottom",
      ],
    ],
    [
      "shallow water, 0.4 m",
      null,
      [
        "h:24c4949f:4282 x:port|starboard|0.40 m deep {viewBox=0 0 340 56}",
        "r:SideScan 455 kHz CHIRP=range 40 m · 9.1 m wide strip of bottom: from under the boat out to 4.6 m each side|SideScan 1075 kHz CHIRP=range 40 m · 0.58 m wide strip of bottom: from under the boat out to 0.29 m each side|Scout Wide (two units)=range 30 m · 4.1 m wide on the bottom, side to side|Scout=range 30 m · 3.8 m wide on the bottom, side to side|ActiveTarget 2 Forward=range 30 m · 2.0 m wide on the bottom, side to side|ActiveTarget 2 Down, fan across (135°)=range 30 m · 1.9 m wide on the bottom|DownScan 700 kHz CHIRP (51°)=max depth 46 m · 0.38 m wide on the bottom|2D Medium CHIRP 83 kHz (50°)=max depth 305 m · 0.37 m wide on the bottom|DownScan 1200 kHz CHIRP (30°)=max depth 27 m · 0.21 m wide on the bottom|2D High CHIRP 200 kHz (20°)=max depth 305 m · 0.14 m wide on the bottom|ActiveTarget 2 Down, fan along keel (18°)=range 30 m · 0.13 m wide on the bottom",
      ],
    ],
    ["side range under the depth", null, ["h:52aa95ba:5903 {viewBox=0 0 340 96}", "r:11:4104addd"]],
    [
      "side range 100, over the 91 m of the first frequency",
      null,
      [
        "h:6c2c5e03:4351 x:port|starboard|10.0 m deep {viewBox=0 0 340 60}",
        "r:SideScan 455 kHz CHIRP=range 91 m (frequency max) · 180.9 m wide strip of bottom: from under the boat out to 90.4 m each side|SideScan 1075 kHz CHIRP=range 46 m (frequency max) · 14.5 m wide strip of bottom: from under the boat out to 7.3 m each side|Scout Wide (two units)=range 30 m · 56.6 m wide on the bottom, side to side|Scout=range 30 m · 52.3 m wide on the bottom, side to side|ActiveTarget 2 Forward=range 30 m · 8.5 m wide on the bottom, side to side|ActiveTarget 2 Down, fan across (135°)=range 30 m · 48.3 m wide on the bottom|DownScan 700 kHz CHIRP (51°)=max depth 46 m · 9.5 m wide on the bottom|2D Medium CHIRP 83 kHz (50°)=max depth 305 m · 9.3 m wide on the bottom|DownScan 1200 kHz CHIRP (30°)=max depth 27 m · 5.4 m wide on the bottom|2D High CHIRP 200 kHz (20°)=max depth 305 m · 3.5 m wide on the bottom|ActiveTarget 2 Down, fan along keel (18°)=range 30 m · 3.2 m wide on the bottom",
      ],
    ],
    ["live range under the depth", null, ["h:66cba7c1:4842 {viewBox=0 0 340 82}", "r:11:e7bba7d4"]],
    [
      "live range equal to the depth",
      null,
      ["h:dc94eb5d:5056 {viewBox=0 0 340 82}", "r:11:8dad473b"],
    ],
    [
      "live range the next number over the depth",
      null,
      ["h:9b3bbaf6:5275 {viewBox=0 0 340 82}", "r:11:914d77d4"],
    ],
    ["live fan 180 degrees", null, ["h:2f9b4f34:4566 {viewBox=0 0 340 82}", "r:11:9ee699cf"]],
    [
      "live fan just under 180 degrees",
      null,
      ["h:b76212a2:4577 {viewBox=0 0 340 82}", "r:11:9ee699cf"],
    ],
    [
      "live fan 179.99999994, just short of a ring",
      null,
      ["h:7b456022:4566 {viewBox=0 0 340 82}", "r:11:9ee699cf"],
    ],
    [
      "live fan 179.99999995, just a ring",
      null,
      ["h:0c014749:4564 {viewBox=0 0 340 82}", "r:11:9ee699cf"],
    ],
    [
      "live fan 20 degrees, slice 5",
      null,
      ["h:d893e238:4423 {viewBox=0 0 340 82}", "r:11:16b55aba"],
    ],
    ["live mounts at the edges", null, ["h:aaf0ca07:4124 {viewBox=0 0 340 82}", "r:11:87574a47"]],
    ["live mounts steep", null, ["h:43ee22a9:4411 {viewBox=0 0 340 82}", "r:11:f2452e53"]],
    ["live slice 89.9 degrees", null, ["h:c08fa1c9:4439 {viewBox=0 0 340 82}", "r:11:5a15ca00"]],
    [
      "side fans aimed at the center line",
      null,
      ["h:2a69bbe6:4474 {viewBox=0 0 340 82}", "r:11:ea616d17"],
    ],
    ["side upper edge 0", null, ["h:0123d640:4563 {viewBox=0 0 340 82}", "r:11:2ba92cda"]],
    ["only the side fans", null, ["h:7522ab60:1823 {viewBox=0 0 340 82}", "r:2:c9a5e707"]],
    [
      "Humminbird pair, MEGA Live 2",
      null,
      [
        "h:85d5c38f:5231 x:port|starboard|10.0 m deep {viewBox=0 0 340 82}",
        "r:Side Imaging 455 kHz (XM 9 HW)=range 40 m · 77.5 m wide strip of bottom: from under the boat out to 38.7 m each side|Side Imaging 800 kHz (XM 9 HW)=range 40 m · 77.5 m wide strip of bottom: from under the boat out to 38.7 m each side|Side Imaging MEGA Imaging+ (XM 9 HW)=range 40 m · 77.5 m wide strip of bottom: from under the boat out to 38.7 m each side|Landscape=range 30 m · 49.0 m wide on the bottom, side to side|MEGA Live 2 Forward=range 30 m · 9.6 m wide on the bottom, side to side|MEGA Live 2 Down, fan across (120°)=range 30 m · 34.6 m wide on the bottom|Down Imaging 455 kHz (XM 9 HW) (75°)=max depth 122 m · 15.3 m wide on the bottom|Down Imaging MEGA Imaging+ (XM 9 HW) (75°)=max depth 61 m · 15.3 m wide on the bottom|Down Imaging 800 kHz (XM 9 HW) (45°)=max depth 38 m · 8.3 m wide on the bottom|2D CHIRP Wide 140–200 kHz (XM 9 HW) (42°)=7.7 m wide on the bottom|2D CHIRP Narrow 180–240 kHz (XM 9 HW) (25°)=4.4 m wide on the bottom|MEGA Live 2 Down, fan along keel (20°)=range 30 m · 3.5 m wide on the bottom",
      ],
    ],
    [
      "Humminbird single, one live transducer",
      null,
      ["h:f8ab58ff:5106 {viewBox=0 0 340 82}", "r:12:da4f63cb"],
    ],
    ["other preset", null, ["h:cc91937f:4135 {viewBox=0 0 340 82}", "r:10:8dce8ef9"]],
    [
      "Lowrance nose cone, two live transducers",
      null,
      ["h:0d30eb7a:4564 {viewBox=0 0 340 82}", "r:11:e1d05de2"],
    ],
    ["sonars not equipped", null, ["h:c4505951:2665 {viewBox=0 0 340 96}", "r:7:f6e756fb"]],
    ["only live sonar equipped", null, ["h:d90b4791:2139 {viewBox=0 0 340 96}", "r:5:0fe7d984"]],
    // The page used to stop at the footprints here (they threw), after writing this.
    [
      "depth 305 m, the 2D cones' own limit",
      null,
      ["h:1c7b3afe:2107 {viewBox=0 0 340 262}", "r:2:196b3ef2"],
    ],
    [
      "depth the next number over 305",
      null,
      [
        "h:0aa28a6f:1994 x:port|starboard|305.0 m deep {viewBox=0 0 340 262}",
        "r:2D Medium CHIRP 83 kHz=max depth 305 m · doesn't reach the bottom|2D High CHIRP 200 kHz=max depth 305 m · doesn't reach the bottom",
      ],
    ],
    [
      "depth the next number under 305",
      null,
      [
        "h:80caf9c6:2187 x:port|starboard|305.0 m deep {viewBox=0 0 340 262}",
        "r:2D Medium CHIRP 83 kHz (50°)=max depth 305 m · 0.00 m wide on the bottom|2D High CHIRP 200 kHz (20°)=max depth 305 m · 0.00 m wide on the bottom",
      ],
    ],
    [
      "a depth under the cones' limit, 304",
      null,
      ["h:b4c89e8e:1831 {viewBox=0 0 340 262}", "r:2:cca9b5b4"],
    ],
    [
      "depth equal to a down fan's limit, 46",
      null,
      ["h:be54e520:6900 {viewBox=0 0 340 122}", "r:11:9fbf7676"],
    ],
  ];

  it.each(cases)("%s", (name, thrown, expected) => {
    const input = inputOf(caseNamed(name));
    if (thrown !== null) {
      expect(() => behindView(input)).toThrow(new TypeError(thrown));
      return;
    }
    const view = behindView(input);
    expect(Object.keys(view).sort()).toEqual([...KEYS].sort());
    expect(toldOf(view, KEYS, FULL_ROWS.has(name))).toEqual(expected);
  });

  it("covers every case the page draws", () => {
    expect(cases.map(([name]) => name).sort()).toEqual(DRAWN.map((c) => c.name).sort());
  });
});

describe("the rays of a beam seen from the side (beamRays, lines 1161 to 1177)", () => {
  // what is tested, then for each beam that is no live sonar mode: its id, the digest of its rays
  // (the point and whether it meets the bottom), and the number of rays and of those that do
  const cases: [string, string[]][] = [
    [
      "start",
      [
        "side0: 20436369 68/60",
        "side1: 588159e7 68/68",
        "cone0: 1bef1a74 37/37",
        "cone1: 6bf3b0b0 37/37",
        "down0: f0bfd8f0 34/34",
        "down1: 758348de 34/34",
        "live: 522d4b90 34/34",
        "livel: 648bcd44 34/34",
      ],
    ],
    [
      "deep water, 60 m",
      [
        "side0: c6d27379 68/0",
        "side1: 320c99c1 68/0",
        "cone0: ecaa01af 37/37",
        "cone1: 3c549559 37/37",
        "down0: aa5737fa 34/0",
        "down1: e30d0d4e 34/0",
        "live: 11a1c662 34/0",
        "livel: 7ae42380 34/0",
      ],
    ],
    [
      "shallow water, 0.4 m",
      [
        "side0: 24d660d7 68/68",
        "side1: 7f1206b1 68/68",
        "cone0: cf12c42e 37/37",
        "cone1: ab998b0b 37/37",
        "down0: 6d931954 34/34",
        "down1: 6d4e1de2 34/34",
        "live: fd8b6f7a 34/34",
        "livel: a10bb63e 34/34",
      ],
    ],
    [
      "live range under the depth",
      [
        "side0: 20436369 68/60",
        "side1: 588159e7 68/68",
        "cone0: 1bef1a74 37/37",
        "cone1: 6bf3b0b0 37/37",
        "down0: f0bfd8f0 34/34",
        "down1: 758348de 34/34",
        "live: 4bcdd3b6 34/0",
        "livel: 0659a4d4 34/0",
      ],
    ],
    [
      "live fan 20 degrees, slice 5",
      [
        "side0: 20436369 68/60",
        "side1: 588159e7 68/68",
        "cone0: 1bef1a74 37/37",
        "cone1: 6bf3b0b0 37/37",
        "down0: f0bfd8f0 34/34",
        "down1: 758348de 34/34",
        "live: 7b51ef8e 34/34",
        "livel: 9a30abe2 34/34",
      ],
    ],
    [
      "side fans aimed at the center line",
      [
        "side0: 20436369 68/60",
        "side1: 2e57abef 68/68",
        "cone0: 1bef1a74 37/37",
        "cone1: 6bf3b0b0 37/37",
        "down0: f0bfd8f0 34/34",
        "down1: 758348de 34/34",
        "live: 522d4b90 34/34",
        "livel: 648bcd44 34/34",
      ],
    ],
    [
      "Humminbird pair, MEGA Live 2",
      [
        "side0: 83914027 68/60",
        "side1: 83914027 68/60",
        "side2: 83914027 68/60",
        "side3: 83914027 68/60",
        "side4: 29ac84d1 68/68",
        "side5: 83914027 68/60",
        "cone0: 27dce1c9 37/37",
        "cone1: 00b25914 37/37",
        "cone2: 27dce1c9 37/37",
        "cone3: 00b25914 37/37",
        "down0: 8570565c 34/34",
        "down1: 0b58642c 34/34",
        "down2: 8570565c 34/34",
        "down3: 8570565c 34/34",
        "down4: 0b58642c 34/34",
        "down5: 8570565c 34/34",
        "live: e102c514 34/34",
        "livel: 871ec3bc 34/34",
      ],
    ],
    [
      "other preset",
      [
        "side0: 20436369 68/60",
        "side1: 01eb7767 68/68",
        "cone0: 1bef1a74 37/37",
        "cone1: 6bf3b0b0 37/37",
        "down0: 8570565c 34/34",
        "down1: 0b58642c 34/34",
        "live: abe8c4d8 34/34",
        "livel: 94c024b4 34/34",
      ],
    ],
    [
      "depth the next number under 305",
      [
        "side0: c6d27379 68/0",
        "side1: 320c99c1 68/0",
        "cone0: 2d320ccc 37/1",
        "cone1: a0b4ce19 37/1",
        "down0: aa5737fa 34/0",
        "down1: e30d0d4e 34/0",
        "live: 11a1c662 34/0",
        "livel: 7ae42380 34/0",
      ],
    ],
  ];

  it.each(cases)("%s", (name, expected) => {
    const input = inputOf(caseNamed(name));
    const align = typeof input.local.ssalign === "string" ? input.local.ssalign : undefined;
    const told = beamList(input.settings, input.names)
      .filter((b) => !b.mode)
      .map((b) => {
        const rays = beamRays(b, input.settings, align);
        const json = JSON.stringify(rays.map((r) => [r.p[0], r.p[1], r.p[2], r.bottom]));
        return `${b.id}: ${fnv1a(json)} ${rays.length}/${rays.filter((r) => r.bottom).length}`;
      });
    expect(told).toEqual(expected);
  });
});

describe("the side view (drawSide, lines 1178 to 1221)", () => {
  const KEYS = ["side-svg", "side-res"];

  // what is tested, the message of the error the earlier lines throw if they do, and the two elements
  const cases: [string, string | null, string[]][] = [
    [
      "start",
      null,
      [
        "h:33afa7b4:3603 x:← stern|bow →|10.0 m deep {viewBox=0 0 340 95}",
        "r:SideScan 455 kHz CHIRP=range 40 m · up to 1.4 m front to back on the bottom|Scout Wide (two units)=range 30 m · 48.3 m front to back on the bottom, from 20.0 m behind to 28.3 m ahead|Scout=range 30 m · 21.4 m front to back on the bottom, from 6.9 m ahead to 28.3 m ahead|ActiveTarget 2 Forward=range 30 m · 32.4 m front to back on the bottom, from 4.1 m behind to 28.3 m ahead|ActiveTarget 2 Down, fan along keel=range 30 m · up to 48.3 m front to back on the bottom|2D Medium CHIRP 83 kHz=max depth 305 m · up to 9.3 m front to back on the bottom|2D High CHIRP 200 kHz=max depth 305 m · up to 3.5 m front to back on the bottom|ActiveTarget 2 Down, fan across=range 30 m · up to 8.3 m front to back on the bottom|DownScan 700 kHz CHIRP=max depth 46 m · up to 0.58 m front to back on the bottom|DownScan 1200 kHz CHIRP=max depth 27 m · up to 0.54 m front to back on the bottom",
      ],
    ],
    [
      "all beams ticked",
      null,
      [
        "h:ed3294a5:3888 x:← stern|bow →|10.0 m deep {viewBox=0 0 340 95}",
        "r:SideScan 455 kHz CHIRP=range 40 m · up to 1.4 m front to back on the bottom|SideScan 1075 kHz CHIRP=range 40 m · up to 0.18 m front to back on the bottom|Scout Wide (two units)=range 30 m · 48.3 m front to back on the bottom, from 20.0 m behind to 28.3 m ahead|Scout=range 30 m · 21.4 m front to back on the bottom, from 6.9 m ahead to 28.3 m ahead|ActiveTarget 2 Forward=range 30 m · 32.4 m front to back on the bottom, from 4.1 m behind to 28.3 m ahead|ActiveTarget 2 Down, fan along keel=range 30 m · up to 48.3 m front to back on the bottom|2D Medium CHIRP 83 kHz=max depth 305 m · up to 9.3 m front to back on the bottom|2D High CHIRP 200 kHz=max depth 305 m · up to 3.5 m front to back on the bottom|ActiveTarget 2 Down, fan across=range 30 m · up to 8.3 m front to back on the bottom|DownScan 700 kHz CHIRP=max depth 46 m · up to 0.58 m front to back on the bottom|DownScan 1200 kHz CHIRP=max depth 27 m · up to 0.54 m front to back on the bottom",
      ],
    ],
    [
      "none ticked",
      null,
      [
        "h:58eb8f6a:568 x:← stern|bow →|10.0 m deep {viewBox=0 0 340 262}",
        "r:No beams selected=tap one above",
      ],
    ],
    [
      "sv-SE",
      null,
      [
        "h:35c926a7:3888 x:← stern|bow →|10,0 m deep {viewBox=0 0 340 95}",
        "r:SideScan 455 kHz CHIRP=range 40 m · up to 1,4 m front to back on the bottom|SideScan 1075 kHz CHIRP=range 40 m · up to 0,18 m front to back on the bottom|Scout Wide (two units)=range 30 m · 48,3 m front to back on the bottom, from 20,0 m behind to 28,3 m ahead|Scout=range 30 m · 21,4 m front to back on the bottom, from 6,9 m ahead to 28,3 m ahead|ActiveTarget 2 Forward=range 30 m · 32,4 m front to back on the bottom, from 4,1 m behind to 28,3 m ahead|ActiveTarget 2 Down, fan along keel=range 30 m · up to 48,3 m front to back on the bottom|2D Medium CHIRP 83 kHz=max depth 305 m · up to 9,3 m front to back on the bottom|2D High CHIRP 200 kHz=max depth 305 m · up to 3,5 m front to back on the bottom|ActiveTarget 2 Down, fan across=range 30 m · up to 8,3 m front to back on the bottom|DownScan 700 kHz CHIRP=max depth 46 m · up to 0,58 m front to back on the bottom|DownScan 1200 kHz CHIRP=max depth 27 m · up to 0,54 m front to back on the bottom",
      ],
    ],
    [
      "deep water, 60 m",
      null,
      [
        "h:6b23aca3:3227 x:← stern|bow →|60.0 m deep {viewBox=0 0 340 262}",
        "r:SideScan 455 kHz CHIRP=range 40 m · doesn't reach the bottom|SideScan 1075 kHz CHIRP=range 40 m · doesn't reach the bottom|Scout Wide (two units)=range 30 m · doesn't reach the bottom|Scout=range 30 m · doesn't reach the bottom|ActiveTarget 2 Forward=range 30 m · doesn't reach the bottom|ActiveTarget 2 Down, fan along keel=range 30 m · doesn't reach the bottom|2D Medium CHIRP 83 kHz=max depth 305 m · up to 56.0 m front to back on the bottom|2D High CHIRP 200 kHz=max depth 305 m · up to 21.2 m front to back on the bottom|ActiveTarget 2 Down, fan across=range 30 m · doesn't reach the bottom|DownScan 700 kHz CHIRP=max depth 46 m · doesn't reach the bottom|DownScan 1200 kHz CHIRP=max depth 27 m · doesn't reach the bottom",
      ],
    ],
    [
      "shallow water, 0.4 m",
      null,
      [
        "h:9ea302eb:3809 x:← stern|bow →|0.40 m deep {viewBox=0 0 340 45}",
        "r:SideScan 455 kHz CHIRP=range 40 m · up to 0.16 m front to back on the bottom|SideScan 1075 kHz CHIRP=range 40 m · up to 0.01 m front to back on the bottom|Scout Wide (two units)=range 30 m · 3.5 m front to back on the bottom, from 1.5 m behind to 2.1 m ahead|Scout=range 30 m · 1.8 m front to back on the bottom, from 0.28 m ahead to 2.1 m ahead|ActiveTarget 2 Forward=range 30 m · 30.2 m front to back on the bottom, from 0.17 m behind to 30.0 m ahead|ActiveTarget 2 Down, fan along keel=range 30 m · up to 1.9 m front to back on the bottom|2D Medium CHIRP 83 kHz=max depth 305 m · up to 0.37 m front to back on the bottom|2D High CHIRP 200 kHz=max depth 305 m · up to 0.14 m front to back on the bottom|ActiveTarget 2 Down, fan across=range 30 m · up to 0.33 m front to back on the bottom|DownScan 700 kHz CHIRP=max depth 46 m · up to 0.02 m front to back on the bottom|DownScan 1200 kHz CHIRP=max depth 27 m · up to 0.02 m front to back on the bottom",
      ],
    ],
    ["side range under the depth", null, ["h:cfa876e2:3598 {viewBox=0 0 340 95}", "r:11:e0d9ba68"]],
    [
      "side range 100, over the 91 m of the first frequency",
      null,
      [
        "h:b15a0962:3868 x:← stern|bow →|10.0 m deep {viewBox=0 0 340 95}",
        "r:SideScan 455 kHz CHIRP=range 91 m (frequency max) · up to 3.2 m front to back on the bottom|SideScan 1075 kHz CHIRP=range 46 m (frequency max) · up to 0.18 m front to back on the bottom|Scout Wide (two units)=range 30 m · 48.3 m front to back on the bottom, from 20.0 m behind to 28.3 m ahead|Scout=range 30 m · 21.4 m front to back on the bottom, from 6.9 m ahead to 28.3 m ahead|ActiveTarget 2 Forward=range 30 m · 32.4 m front to back on the bottom, from 4.1 m behind to 28.3 m ahead|ActiveTarget 2 Down, fan along keel=range 30 m · up to 48.3 m front to back on the bottom|2D Medium CHIRP 83 kHz=max depth 305 m · up to 9.3 m front to back on the bottom|2D High CHIRP 200 kHz=max depth 305 m · up to 3.5 m front to back on the bottom|ActiveTarget 2 Down, fan across=range 30 m · up to 8.3 m front to back on the bottom|DownScan 700 kHz CHIRP=max depth 46 m · up to 0.58 m front to back on the bottom|DownScan 1200 kHz CHIRP=max depth 27 m · up to 0.54 m front to back on the bottom",
      ],
    ],
    [
      "live range under the depth",
      null,
      ["h:605b3baf:3874 {viewBox=0 0 340 239}", "r:11:9c022a1a"],
    ],
    [
      "live range equal to the depth",
      null,
      ["h:47ba3b9b:3880 {viewBox=0 0 340 199}", "r:11:cd8efa4a"],
    ],
    [
      "live range the next number over the depth",
      null,
      ["h:8653dea0:4067 {viewBox=0 0 340 199}", "r:11:a9a598ad"],
    ],
    ["live fan 180 degrees", null, ["h:d0eceb52:3992 {viewBox=0 0 340 95}", "r:11:f6beef64"]],
    [
      "live fan just under 180 degrees",
      null,
      ["h:a7992f96:4016 {viewBox=0 0 340 95}", "r:11:f6beef64"],
    ],
    [
      "live fan 179.99999994, just short of a ring",
      null,
      ["h:0af5f76e:4002 {viewBox=0 0 340 95}", "r:11:f6beef64"],
    ],
    [
      "live fan 179.99999995, just a ring",
      null,
      ["h:0b829572:4007 {viewBox=0 0 340 95}", "r:11:f6beef64"],
    ],
    [
      "live fan 20 degrees, slice 5",
      null,
      ["h:388f4a03:3828 {viewBox=0 0 340 97}", "r:11:cbbc8e5a"],
    ],
    ["live mounts at the edges", null, ["h:f70ff6b3:3522 {viewBox=0 0 340 95}", "r:11:274ad65e"]],
    ["live mounts steep", null, ["h:f349d95b:3916 {viewBox=0 0 340 95}", "r:11:4c8058c1"]],
    ["live slice 89.9 degrees", null, ["h:71c06a83:3928 {viewBox=0 0 340 95}", "r:11:26766284"]],
    [
      "side fans aimed at the center line",
      null,
      ["h:c02cdceb:3888 {viewBox=0 0 340 95}", "r:11:4aaf24da"],
    ],
    ["side upper edge 0", null, ["h:2d4bb32c:3855 {viewBox=0 0 340 95}", "r:11:1e6e9395"]],
    ["only the side fans", null, ["h:bd059569:1265 {viewBox=0 0 340 262}", "r:2:33c9071a"]],
    [
      "Humminbird pair, MEGA Live 2",
      null,
      [
        "h:852ac21d:4311 x:← stern|bow →|10.0 m deep {viewBox=0 0 340 95}",
        "r:Side Imaging 455 kHz (XM 9 HW)=range 40 m · up to 1.4 m front to back on the bottom|Side Imaging 800 kHz (XM 9 HW)=range 40 m · up to 1.4 m front to back on the bottom|Side Imaging MEGA Imaging+ (XM 9 HW)=range 40 m · up to 1.4 m front to back on the bottom|Landscape=range 30 m · 19.6 m front to back on the bottom, from 8.7 m ahead to 28.3 m ahead|MEGA Live 2 Forward=range 30 m · 31.0 m front to back on the bottom, from 2.7 m behind to 28.3 m ahead|MEGA Live 2 Down, fan along keel=range 30 m · up to 34.6 m front to back on the bottom|2D CHIRP Wide 140–200 kHz (XM 9 HW)=up to 7.7 m front to back on the bottom|2D CHIRP Narrow 180–240 kHz (XM 9 HW)=up to 4.4 m front to back on the bottom|MEGA Live 2 Down, fan across=range 30 m · up to 7.1 m front to back on the bottom|Down Imaging 455 kHz (XM 9 HW)=max depth 122 m · up to 0.66 m front to back on the bottom|Down Imaging 800 kHz (XM 9 HW)=max depth 38 m · up to 0.57 m front to back on the bottom|Down Imaging MEGA Imaging+ (XM 9 HW)=max depth 61 m · up to 0.66 m front to back on the bottom",
      ],
    ],
    [
      "Humminbird single, one live transducer",
      null,
      ["h:08e14dd3:4243 {viewBox=0 0 340 95}", "r:12:52d8ae4c"],
    ],
    ["other preset", null, ["h:8945b582:3583 {viewBox=0 0 340 95}", "r:10:1d27b346"]],
    [
      "Lowrance nose cone, two live transducers",
      null,
      ["h:d853de53:3995 {viewBox=0 0 340 95}", "r:11:1502a187"],
    ],
    ["sonars not equipped", null, ["h:37daf81d:2690 {viewBox=0 0 340 95}", "r:7:e71a9b7a"]],
    ["only live sonar equipped", null, ["h:80b0c961:2168 {viewBox=0 0 340 95}", "r:5:0ca45182"]],
    // The side view has no error at 305 m; the footprints threw there, and the page stopped before it.
    [
      "depth 305 m, the 2D cones' own limit",
      null,
      ["h:a63ad054:1008 {viewBox=0 0 340 262}", "r:2:296455d3"],
    ],
    [
      "depth the next number over 305",
      null,
      [
        "h:2445736d:895 x:← stern|bow →|305.0 m deep {viewBox=0 0 340 262}",
        "r:2D Medium CHIRP 83 kHz=max depth 305 m · doesn't reach the bottom|2D High CHIRP 200 kHz=max depth 305 m · doesn't reach the bottom",
      ],
    ],
    [
      "depth the next number under 305",
      null,
      [
        "h:a63ad054:1008 x:← stern|bow →|305.0 m deep {viewBox=0 0 340 262}",
        "r:2D Medium CHIRP 83 kHz=max depth 305 m · up to 0.00 m front to back on the bottom|2D High CHIRP 200 kHz=max depth 305 m · up to 0.00 m front to back on the bottom",
      ],
    ],
    [
      "a depth under the cones' limit, 304",
      null,
      ["h:217507b0:1008 {viewBox=0 0 340 262}", "r:2:7b9ddfb5"],
    ],
    [
      "depth equal to a down fan's limit, 46",
      null,
      ["h:62c7004b:3367 {viewBox=0 0 340 262}", "r:11:31da29e6"],
    ],
  ];

  it.each(cases)("%s", (name, thrown, expected) => {
    const input = inputOf(caseNamed(name));
    if (thrown !== null) {
      expect(() => sideView(input)).toThrow(new TypeError(thrown));
      return;
    }
    const view = sideView(input);
    expect(Object.keys(view).sort()).toEqual([...KEYS].sort());
    expect(toldOf(view, KEYS, FULL_ROWS.has(name))).toEqual(expected);
  });

  it("covers every case the page draws", () => {
    expect(cases.map(([name]) => name).sort()).toEqual(DRAWN.map((c) => c.name).sort());
  });
});

/** One entry of a canvas log (fixtures/README.md). */
type Entry = unknown[];

/** A value as a canvas log holds it. */
function encode(v: unknown): unknown {
  if (typeof v === "number") {
    if (Number.isFinite(v)) return Object.is(v, -0) ? { $: "-0" } : v;
    return { $: String(v) };
  }
  if (Array.isArray(v)) return v.map(encode);
  return v;
}

/**
 * A canvas that keeps a log of what is done to its context, as the recorder of
 * the fixtures does: a call as its name and arguments, an assignment as `=` and
 * its name and value.
 */
function recordingSurface(width: number, height: number): { surface: Surface; log: Entry[] } {
  const log: Entry[] = [];
  const set: Record<string, unknown> = {};
  const ctx = new Proxy({} as Ctx2D, {
    set(_target, property, value) {
      set[String(property)] = value;
      log.push([`=${String(property)}`, encode(value)]);
      return true;
    },
    get(_target, property) {
      const name = String(property);
      if (name in set) return set[name];
      return (...args: unknown[]) => {
        log.push([name, ...args.map(encode)]);
      };
    },
  });
  const surface: Surface = {
    width,
    height,
    ctx,
    resize: () => {
      throw new Error("the 3D view is never resized");
    },
  };
  return { surface, log };
}

/** The size of the canvas `b3d` in the page's markup. */
const B3D = { width: 680, height: 560 } as const;

/** What the painter draws for an input, in a state of the 3D view that is given over the input's. */
function drawn(input: ReturnType<typeof inputOf>, state: Partial<Scene3dState> = {}): Entry[] {
  const { surface, log } = recordingSurface(B3D.width, B3D.height);
  paintScene(surface, buildScene(input), { ...input, scene3d: { ...input.scene3d, ...state } });
  return log;
}

/** A log as its number of entries and its digest. */
const logSum = (log: Entry[]): string => `${log.length}:${fnv1a(JSON.stringify(log))}`;

/** The texts a log writes, each with where it stands. */
const logTexts = (log: Entry[]): string[] =>
  log.filter((entry) => entry[0] === "fillText").map((entry) => entry.slice(1).join("@"));

/** A scene as its depth, its reach, the number of its triangles and lines, and the digest of them. */
const sceneSum = (s: Scene3d): string =>
  `${s.H}/${s.ext}/${s.tris.length}/${s.lines.length} ${fnv1a(JSON.stringify({ tris: s.tris, lines: s.lines }))}`;

describe("the 3D scene and its drawing (build3D, lines 1226 to 1286, and render3D, lines 1287 to 1325)", () => {
  // what is tested, the scene (depth, reach, triangles, lines, digest), and the log of the canvas (entries, digest)
  const cases: [string, string, string][] = [
    ["start", "10/44/1233/92 f7bbbf0b", "10889:c40d1099"],
    ["all beams ticked", "10/44/1345/96 31e6044b", "11821:4f42db65"],
    ["none ticked", "10/7/0/0 010c94de", "164:72f39c97"],
    ["sv-SE", "10/44/1345/96 31e6044b", "11821:f6a124f7"],
    ["deep water, 60 m", "60/44/520/85 16961a2a", "5121:e762b46d"],
    ["shallow water, 0.4 m", "0.4/33/1345/96 bd6f5951", "11789:f88a56a6"],
    ["side range under the depth", "10/33/1217/92 1bf48bb5", "10729:afbb2e76"],
    [
      "side range 100, over the 91 m of the first frequency",
      "10/100/1345/96 be29e8a3",
      "11821:25084420",
    ],
    ["live range under the depth", "10/44/808/91 d5874e90", "7479:2341885f"],
    ["live range equal to the depth", "10/44/968/93 c533a4a4", "8777:4356cbee"],
    ["live range the next number over the depth", "10/44/1052/94 f77a6111", "9458:0380e95a"],
    ["live fan 180 degrees", "10/44/1345/96 0e832a68", "11821:b132a569"],
    ["live fan just under 180 degrees", "10/44/1345/96 17b5afcb", "11821:695f5724"],
    ["live fan 179.99999994, just short of a ring", "10/44/1345/96 85e22d90", "11821:35293755"],
    ["live fan 179.99999995, just a ring", "10/44/1345/96 7690534d", "11821:61031515"],
    ["live fan 20 degrees, slice 5", "10/44/1338/96 d315740b", "11764:d1a0b78b"],
    ["live mounts at the edges", "10/44/1198/94 00e00f6f", "10626:1f5c0ad2"],
    ["live mounts steep", "10/44/1291/97 876ef40e", "11398:b02d6c5c"],
    ["live slice 89.9 degrees", "10/44/1345/96 f43951d9", "11821:02a95007"],
    ["side fans aimed at the center line", "10/44/1345/96 4f6246f5", "11821:fdcd8731"],
    ["side upper edge 0", "10/44/1345/96 b4501377", "11821:40318680"],
    ["only the side fans", "10/44/224/8 f73603d0", "2060:3d1b1221"],
    ["Humminbird pair, MEGA Live 2", "10/44/1336/100 4ca055ea", "11785:946dde63"],
    ["Humminbird single, one live transducer", "10/44/1336/100 2b3e2272", "11785:80f4a508"],
    ["other preset", "10/44/1120/94 26e414c9", "10003:5945ac37"],
    ["Lowrance nose cone, two live transducers", "10/44/1345/96 6741478b", "11821:a2087515"],
    ["sonars not equipped", "10/33/913/84 24d4e1b5", "8225:54541565"],
    ["only live sonar equipped", "10/33/773/10 1820f456", "6439:45cefd1a"],
    ["depth 305 m, the 2D cones' own limit", "305/202/140/74 8cf9a944", "2110:75cd9847"],
    ["depth the next number over 305", "305.00000000000006/202/72/72 3d46a58c", "1548:9dfec70a"],
    ["depth the next number under 305", "304.99999999999994/202/140/74 e6dd1910", "2110:5a583b89"],
    ["a depth under the cones' limit, 304", "304/201/140/74 66944cc4", "2110:73ea564d"],
    ["depth equal to a down fan's limit, 46", "46/100/728/90 c4b5a55e", "6830:5fbbf564"],
  ];

  it.each(cases)("%s", (name, scene, log) => {
    const input = inputOf(caseNamed(name));
    expect(sceneSum(buildScene(input))).toBe(scene);
    expect(logSum(drawn(input))).toBe(log);
  });

  it("covers every case the page draws", () => {
    expect(cases.map(([name]) => name).sort()).toEqual(DRAWN.map((c) => c.name).sort());
  });

  // what is tested, the state of the view, the log of the canvas (entries, digest)
  const states: [string, string, Partial<Scene3dState>, string][] = [
    ["start", "the page's start", {}, "10889:c40d1099"],
    ["start", "from behind", { yaw: 0, pitch: 0 }, "10889:6f7709b0"],
    ["start", "from above", { yaw: 0, pitch: Math.PI / 2 }, "10889:57f83516"],
    ["start", "from the side", { yaw: Math.PI / 2, pitch: 0 }, "10888:d0ab953f"],
    ["start", "depth stretched 2", { zx: 2 }, "10889:bab9acb9"],
    ["start", "depth stretched 4", { zx: 4 }, "10889:0c05fe3f"],
    ["start", "zoomed in to the limit", { zoom: 6 }, "10889:468d2318"],
    ["start", "zoomed out to the limit", { zoom: 0.3 }, "10888:bf352b10"],
    ["start", "turned and tilted past a limit", { yaw: 1.3, pitch: -0.2 }, "10888:6c163ad9"],
    // added after the module was written: one wheel step out (1 / 1.25) and a tilt of 0.02, which show
    // `zoom * Math.min(W, Hc)` and `z * sp` of `paintScene` (lines 1254 and 1261) written in another order
    [
      "start",
      "zoomed out one step, tilted to 0.02",
      { yaw: 0, pitch: 0.02, zoom: 0.8 },
      "10889:cefabf36",
    ],
    ["sv-SE", "the page's start", {}, "11821:f6a124f7"],
    ["sv-SE", "from behind", { yaw: 0, pitch: 0 }, "11821:97be0e32"],
    ["sv-SE", "from above", { yaw: 0, pitch: Math.PI / 2 }, "11821:e612c32a"],
    ["sv-SE", "from the side", { yaw: Math.PI / 2, pitch: 0 }, "11820:1b7ae23b"],
    ["sv-SE", "depth stretched 2", { zx: 2 }, "11821:8929aeef"],
    ["sv-SE", "depth stretched 4", { zx: 4 }, "11821:c294429c"],
    ["sv-SE", "zoomed in to the limit", { zoom: 6 }, "11821:3ade9d38"],
    ["sv-SE", "zoomed out to the limit", { zoom: 0.3 }, "11820:a106f740"],
    ["sv-SE", "turned and tilted past a limit", { yaw: 1.3, pitch: -0.2 }, "11820:4a9c114a"],
    ["none ticked", "the page's start", {}, "164:72f39c97"],
    ["none ticked", "from behind", { yaw: 0, pitch: 0 }, "164:acb3097e"],
    ["none ticked", "from above", { yaw: 0, pitch: Math.PI / 2 }, "164:1390f19a"],
    ["none ticked", "from the side", { yaw: Math.PI / 2, pitch: 0 }, "163:5c704733"],
    ["none ticked", "depth stretched 2", { zx: 2 }, "164:c6c54d72"],
    ["none ticked", "depth stretched 4", { zx: 4 }, "164:68de8aeb"],
    ["none ticked", "zoomed in to the limit", { zoom: 6 }, "164:2077a91b"],
    ["none ticked", "zoomed out to the limit", { zoom: 0.3 }, "163:3203bd8e"],
    ["none ticked", "turned and tilted past a limit", { yaw: 1.3, pitch: -0.2 }, "164:5396df5b"],
    ["shallow water, 0.4 m", "the page's start", {}, "11789:f88a56a6"],
    ["shallow water, 0.4 m", "from behind", { yaw: 0, pitch: 0 }, "11788:cc3d1e8c"],
    ["shallow water, 0.4 m", "from above", { yaw: 0, pitch: Math.PI / 2 }, "11789:7bb578ee"],
    ["shallow water, 0.4 m", "from the side", { yaw: Math.PI / 2, pitch: 0 }, "11787:33a6711f"],
    ["shallow water, 0.4 m", "depth stretched 2", { zx: 2 }, "11789:5278e570"],
    ["shallow water, 0.4 m", "depth stretched 4", { zx: 4 }, "11789:8c8252bc"],
    ["shallow water, 0.4 m", "zoomed in to the limit", { zoom: 6 }, "11789:894c9b14"],
    ["shallow water, 0.4 m", "zoomed out to the limit", { zoom: 0.3 }, "11788:22f0f0d2"],
    [
      "shallow water, 0.4 m",
      "turned and tilted past a limit",
      { yaw: 1.3, pitch: -0.2 },
      "11789:dbd3a3fc",
    ],
    ["Humminbird pair, MEGA Live 2", "the page's start", {}, "11785:946dde63"],
    ["Humminbird pair, MEGA Live 2", "from behind", { yaw: 0, pitch: 0 }, "11785:801c0022"],
    [
      "Humminbird pair, MEGA Live 2",
      "from above",
      { yaw: 0, pitch: Math.PI / 2 },
      "11785:55849273",
    ],
    [
      "Humminbird pair, MEGA Live 2",
      "from the side",
      { yaw: Math.PI / 2, pitch: 0 },
      "11784:cee862d4",
    ],
    ["Humminbird pair, MEGA Live 2", "depth stretched 2", { zx: 2 }, "11785:5cf19717"],
    ["Humminbird pair, MEGA Live 2", "depth stretched 4", { zx: 4 }, "11785:251f2bd7"],
    ["Humminbird pair, MEGA Live 2", "zoomed in to the limit", { zoom: 6 }, "11785:b465e87f"],
    ["Humminbird pair, MEGA Live 2", "zoomed out to the limit", { zoom: 0.3 }, "11784:6362b9aa"],
    [
      "Humminbird pair, MEGA Live 2",
      "turned and tilted past a limit",
      { yaw: 1.3, pitch: -0.2 },
      "11784:acf539e4",
    ],
  ];

  it.each(states)("%s, %s", (name, _what, state, log) => {
    expect(logSum(drawn(inputOf(caseNamed(name)), state))).toBe(log);
  });

  it("writes the labels where the earlier lines put them, and leaves out one that lies near another", () => {
    const at = (state: Partial<Scene3dState>, locale = "start") =>
      logTexts(drawn(inputOf(caseNamed(locale)), state));
    expect(at({})).toEqual([
      "bow@198.34383110503174@166.1676445093446",
      "port@129.10734004849547@318.9874258108913",
      "starboard@550.8926599515046@193.47426603328842",
      "10.0 m deep@400.5574806087203@163.32586465541414",
      "grid 10 m@12@546",
    ]);
    // from the side the starboard label lies on the port one, and is left out
    expect(at({ yaw: Math.PI / 2, pitch: 0 })).toEqual([
      "bow@590.8776359724231@253.60294234296896",
      "port@340@253.60294234296896",
      "10.0 m deep@572.2941073818732@306.39705765703104",
      "grid 10 m@12@546",
    ]);
    expect(at({ zx: 2 }).slice(-1)).toEqual(["grid 10 m · depth stretched ×2@12@546"]);
    expect(at({ zx: 4 }).slice(-1)).toEqual(["grid 10 m · depth stretched ×4@12@546"]);
    expect(at({}, "sv-SE")[3]).toBe("10,0 m deep@400.5574806087203@163.32586465541414");
  });

  // the depth of 2D cones alone, the reach of the scene, and the grid text
  const grids: [string, number, string][] = [
    ["8", 6, "grid 2 m@12@546"],
    ["11.5", 8, "grid 2 m@12@546"],
    ["12.5", 9, "grid 5 m@12@546"],
    ["20", 14, "grid 5 m@12@546"],
    ["29.5", 20, "grid 5 m@12@546"],
    ["31", 21, "grid 10 m@12@546"],
    ["75", 50, "grid 10 m@12@546"],
    ["76", 51, "grid 25 m@12@546"],
  ];

  it.each(grids)("draws the grid at a depth of %s m, a reach of %s m, as %s", (dep, ext, grid) => {
    const input = inputOf({
      name: `2D cones alone at ${dep} m`,
      over: { dep },
      behind: only("cone0", "cone1"),
    });
    expect(buildScene(input).ext).toBe(ext);
    expect(logTexts(drawn(input)).slice(-1)).toEqual([grid]);
  });

  it("draws a scene built once at any angle, and again as it was", () => {
    const input = inputOf(caseNamed("start"));
    const scene = buildScene(input);
    const paint = (state: Partial<Scene3dState>): Entry[] => {
      const { surface, log } = recordingSurface(B3D.width, B3D.height);
      paintScene(surface, scene, { ...input, scene3d: { ...input.scene3d, ...state } });
      return log;
    };
    const first = logSum(paint({}));
    expect(logSum(paint({ yaw: 1, pitch: 1, zoom: 2, zx: 4 }))).not.toBe(first);
    expect(logSum(paint({}))).toBe(first);
    expect(first).toBe("10889:c40d1099");
  });

  // The footprint of a live sonar's fan on the bottom is narrow in the middle and wide at the
  // ends, a polygon that bends inward, and the side fans' footprints bend inward too. A footprint's
  // fill is its outline and nothing else: the triangles that fill it add up to its area and lie
  // inside it, with no part of the fill outside the outline (a darker strip along one side of the
  // hourglass, reported by Adam, 2026-11-28).
  type Ring = readonly (readonly number[])[];
  const area = (pts: Ring): number => {
    let sum = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i] as readonly number[];
      const b = pts[(i + 1) % pts.length] as readonly number[];
      sum += (a[0] as number) * (b[1] as number) - (b[0] as number) * (a[1] as number);
    }
    return Math.abs(sum) / 2;
  };
  const inside = (x: number, y: number, pts: Ring): boolean => {
    let hit = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i] as readonly number[];
      const b = pts[j] as readonly number[];
      if (
        (a[1] as number) > y !== (b[1] as number) > y &&
        x <
          (((b[0] as number) - (a[0] as number)) * (y - (a[1] as number))) /
            ((b[1] as number) - (a[1] as number)) +
            (a[0] as number)
      ) {
        hit = !hit;
      }
    }
    return hit;
  };
  const outlinesOf = (scene: Scene3d): Ring[] =>
    scene.lines.filter((l) => l.w === 2 && l.d === "").map((l) => l.p.slice(0, -1));

  it.each(BEAM_IDS.map((id) => [id]))(
    "fills the footprint of %s alone exactly, with nothing outside its outline",
    (id) => {
      const scene = buildScene(inputOf({ name: `${id} alone`, behind: only(id) }));
      const outlines = outlinesOf(scene);
      const foot = scene.tris.filter((t) => t.foot);
      expect(foot.length > 0).toBe(outlines.length > 0);
      expect(foot.reduce((sum, t) => sum + area(t.p), 0)).toBeCloseTo(
        outlines.reduce((sum, o) => sum + area(o), 0),
        6,
      );
      for (const t of foot) {
        const cx = (t.p[0][0] + t.p[1][0] + t.p[2][0]) / 3;
        const cy = (t.p[0][1] + t.p[1][1] + t.p[2][1]) / 3;
        expect(outlines.some((o) => inside(cx, cy, o))).toBe(true);
      }
    },
  );

  it.each(cases.map(([name]) => [name]))(
    "%s: the exact fill changes the footprints' triangles and nothing else in the scene",
    (name) => {
      const input = inputOf(caseNamed(name));
      const exact = buildScene(input);
      const earlier = buildScene(input, fanTriangles);
      expect(exact.H).toBe(earlier.H);
      expect(exact.ext).toBe(earlier.ext);
      expect(exact.lines).toEqual(earlier.lines);
      expect(exact.tris.filter((t) => !t.foot)).toEqual(earlier.tris.filter((t) => !t.foot));
      const outlines = outlinesOf(exact);
      for (const t of exact.tris.filter((t) => t.foot)) {
        const cx = (t.p[0][0] + t.p[1][0] + t.p[2][0]) / 3;
        const cy = (t.p[0][1] + t.p[1][1] + t.p[2][1]) / 3;
        // A footprint of no size (a cone at its limit) has nothing to lie inside.
        if (area(t.p) > 0) expect(outlines.some((o) => inside(cx, cy, o))).toBe(true);
      }
    },
  );

  it("clears the canvas when there is no scene: before one is built, and while a setting stops the section", () => {
    const input = inputOf(caseNamed("start"));
    const { surface, log } = recordingSurface(B3D.width, B3D.height);
    paintScene(surface, null, input);
    expect(log).toEqual([["clearRect", 0, 0, B3D.width, B3D.height]]);
  });
});

describe("the section as one (renderCmp, lines 1349 to 1354)", () => {
  /** The six elements of the pictures and the results, which a message empties; the seventh is the message. */
  const PICTURES = ["allb-res", "fp-res", "fp-svg", "side-res", "side-svg", "ssb-all"];
  const HB = { first: "hb_xm9hw", second: "hb_xm14hw", live: "ml2" } as const;

  // what is tested, what differs from the start, the message as the page shows it, the elements written besides it
  const cases: [string, Omit<Case, "name">, string, string[]][] = [
    ["nothing wrong", {}, " [hidden]", PICTURES],
    ["depth 0", { over: { dep: "0" } }, "Fix the depth in Settings. [shown]", PICTURES],
    ["depth blank", { over: { dep: "" } }, "Fix the depth in Settings. [shown]", PICTURES],
    [
      "depth and side angles",
      { over: { dep: "0", side0: "200" } },
      "Fix the depth in Settings. [shown]",
      PICTURES,
    ],
    [
      "depth, with no sonar equipped",
      { over: { dep: "0", "eq-ss": false, "eq-ds": false, "eq-2d": false, "eq-at": false } },
      "Fix the depth in Settings. [shown]",
      PICTURES,
    ],
    [
      "side angle over its limit",
      { over: { side0: "200" } },
      "Fix the SideScan settings in Settings. [shown]",
      PICTURES,
    ],
    [
      "side range 0",
      { over: { ssr: "0" } },
      "Fix the SideScan settings in Settings. [shown]",
      PICTURES,
    ],
    [
      "side range and 2D angle",
      { over: { ssr: "0", cone0: "130" } },
      "Fix the SideScan settings in Settings. [shown]",
      PICTURES,
    ],
    [
      "side edge negative",
      { over: { sso: "-1" } },
      "Fix the SideScan settings in Settings. [shown]",
      PICTURES,
    ],
    [
      "side edge and fan past straight down",
      { over: { sso: "80" } },
      "Fix the SideScan settings in Settings. [shown]",
      PICTURES,
    ],
    [
      "side thickness over its limit",
      { over: { sst: "100" } },
      "Fix the SideScan settings in Settings. [shown]",
      PICTURES,
    ],
    [
      "side wrong, SideScan not equipped, 2D angle wrong",
      { over: { side0: "200", cone0: "130", "eq-ss": false } },
      "Fix the 2D angles in Settings. [shown]",
      PICTURES,
    ],
    [
      "side wrong, SideScan not equipped",
      { over: { side0: "200", "eq-ss": false } },
      " [hidden]",
      PICTURES,
    ],
    [
      "2D angle over its limit",
      { over: { cone0: "130" } },
      "Fix the 2D angles in Settings. [shown]",
      PICTURES,
    ],
    [
      "2D angle wrong, 2D not equipped",
      { over: { cone0: "130", "eq-2d": false } },
      " [hidden]",
      PICTURES,
    ],
    [
      "2D angle and down angle",
      { over: { cone0: "130", down0: "160" } },
      "Fix the 2D angles in Settings. [shown]",
      PICTURES,
    ],
    [
      "down angle over its limit",
      { over: { down0: "160" } },
      "Fix the DownScan angles in Settings. [shown]",
      PICTURES,
    ],
    [
      "down thickness over its limit",
      { over: { dst: "100" } },
      "Fix the DownScan angles in Settings. [shown]",
      PICTURES,
    ],
    [
      "down angle wrong, down imaging not equipped",
      { over: { down0: "160", "eq-ds": false } },
      " [hidden]",
      PICTURES,
    ],
    [
      "down angle and live width",
      { over: { down0: "160", atw: "0" } },
      "Fix the DownScan angles in Settings. [shown]",
      PICTURES,
    ],
    [
      "live width 0",
      { over: { atw: "0" } },
      "Fix the ActiveTarget 2 settings in Settings. [shown]",
      PICTURES,
    ],
    [
      "live width over its limit",
      { over: { atw: "200" } },
      "Fix the ActiveTarget 2 settings in Settings. [shown]",
      PICTURES,
    ],
    [
      "live thickness over its limit",
      { over: { att: "100" } },
      "Fix the ActiveTarget 2 settings in Settings. [shown]",
      PICTURES,
    ],
    [
      "live range -1",
      { over: { atr: "-1" } },
      "Fix the ActiveTarget 2 settings in Settings. [shown]",
      PICTURES,
    ],
    [
      "live range 0",
      { over: { atr: "0" } },
      "Fix the ActiveTarget 2 settings in Settings. [shown]",
      PICTURES,
    ],
    [
      "live side mount 95",
      { over: { atsb: "95" } },
      "Fix the ActiveTarget 2 settings in Settings. [shown]",
      PICTURES,
    ],
    [
      "live side mount negative",
      { over: { atsb: "-1" } },
      "Fix the ActiveTarget 2 settings in Settings. [shown]",
      PICTURES,
    ],
    [
      "live forward mount over its limit",
      { over: { atfa: "91" } },
      "Fix the ActiveTarget 2 settings in Settings. [shown]",
      PICTURES,
    ],
    [
      "live wrong, live not equipped",
      { over: { atw: "0", "eq-at": false } },
      " [hidden]",
      PICTURES,
    ],
    ["speed 0 is no message of this section", { over: { sog: "0" } }, " [hidden]", PICTURES],
    [
      "depth of the target negative is no message of this section",
      { over: { zt: "-1" } },
      " [hidden]",
      PICTURES,
    ],
    [
      "Humminbird, side angle",
      { ...HB, over: { side0: "200" } },
      "Fix the Side Imaging settings in Settings. [shown]",
      PICTURES,
    ],
    [
      "Humminbird, down angle",
      { ...HB, over: { down0: "160" } },
      "Fix the Down Imaging angles in Settings. [shown]",
      PICTURES,
    ],
    [
      "Humminbird, live width",
      { ...HB, over: { atw: "0" } },
      "Fix the MEGA Live 2 settings in Settings. [shown]",
      PICTURES,
    ],
    [
      "sv-SE, depth",
      { locale: "sv-SE", over: { dep: "0" } },
      "Fix the depth in Settings. [shown]",
      PICTURES,
    ],
  ];

  it.each(cases)("%s", (name, changes, message, others) => {
    const view = compareView(inputOf({ name, ...changes }));
    const shown = view["cmp-serr"];
    expect(shown ? `${shown.text}${shown.hidden ? " [hidden]" : " [shown]"}` : NOT).toBe(message);
    expect(
      Object.keys(view)
        .filter((key) => key !== "cmp-serr")
        .sort(),
    ).toEqual(others);
  });

  it("writes the seven elements of KEYS and no other when nothing is wrong", () => {
    expect(KEYS).toEqual([
      "cmp-serr",
      "ssb-all",
      "allb-res",
      "fp-svg",
      "fp-res",
      "side-svg",
      "side-res",
    ]);
    expect(Object.keys(compareView(inputOf(caseNamed("start")))).sort()).toEqual([...KEYS].sort());
  });

  it("writes what the three views write, and the message beside them", () => {
    const input = inputOf(caseNamed("all beams ticked"));
    expect(compareView(input)).toEqual({
      "cmp-serr": { text: "", hidden: true },
      ...behindView(input),
      ...footprintView(input),
      ...sideView(input),
    });
  });

  it("writes all the views at a depth equal to a cone's limit, where the earlier lines threw", () => {
    const input = inputOf(caseNamed("depth 305 m, the 2D cones' own limit"));
    expect(compareView(input)).toEqual({
      "cmp-serr": { text: "", hidden: true },
      ...behindView(input),
      ...footprintView(input),
      ...sideView(input),
    });
  });

  it("stops at the depth before any other check, and a speed or a target depth stops nothing", () => {
    const text = (changes: Omit<Case, "name">): string | undefined =>
      compareView(inputOf({ name: "x", ...changes }))["cmp-serr"]?.text;
    expect(text({ over: { dep: "0", ssr: "0", cone0: "130", down0: "160", atw: "0" } })).toBe(
      "Fix the depth in Settings.",
    );
    expect(text({ over: { sog: "0", zt: "-1" } })).toBe("");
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

/** The section of the page All beams compared is recorded in. */
const SECTION_FILE = "cmp";

/** How the earlier page left one element. */
interface RecordedPatch {
  text?: string;
  html?: string;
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
  ui: { open: Record<string, boolean>; behind: Record<string, boolean> };
  scene3d: Scene3dState;
  theme: Record<string, string>;
}

/**
 * What one task of the page did to a canvas (fixtures/README.md): its log, the
 * earlier pass it equals, or, in a scenario that does not hold everything, the
 * number of entries of its log and the digest of that log.
 */
interface RecordedPass {
  by: string;
  log?: unknown[][];
  repeats?: number;
  entries?: number;
  fnv1a?: string;
  measured?: unknown[];
}

interface RecordedCanvas {
  width: number;
  height: number;
  passes: RecordedPass[];
}

interface RecordedFile {
  scenario: RecordedScenario;
  patches: Record<string, RecordedPatch | Same>;
  canvases?: Record<string, RecordedCanvas | Same>;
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

/** The section file of a scenario and scheme (`<scenario>/<scheme>`), or the file the index says it equals. */
function sectionFile(at: string): RecordedFile | undefined {
  let path = `${at}/${SECTION_FILE}.json`;
  for (let equal = index.omitted[path]; equal !== undefined; equal = index.omitted[path])
    path = equal;
  return existsSync(`${RECORDED}/${path}`) ? read<RecordedFile>(path) : undefined;
}

/** A value of a section file, read where a `same` says it is. */
function resolved<T extends object>(
  at: string,
  key: string,
  held: (file: RecordedFile) => T | Same | undefined,
): T | undefined {
  const first = sectionFile(at);
  let value = first ? held(first) : undefined;
  for (let hops = 0; value !== undefined && "same" in value; hops += 1) {
    if (hops > 2) throw new Error(`${at}, ${key}: more than two "same" in a row`);
    const next = sectionFile(value.same);
    value = next ? held(next) : undefined;
  }
  return value;
}

/** The patch of one element. */
const recorded = (at: string, key: string): RecordedPatch | undefined =>
  resolved<RecordedPatch>(at, key, (file) => file.patches[key]);

/** The log of one canvas. */
const recordedCanvas = (at: string, id: string): RecordedCanvas | undefined =>
  resolved<RecordedCanvas>(at, id, (file) => file.canvases?.[id]);

/**
 * What a recording started from, read from a file of its own: the scenario of
 * the scheme, since the theme differs between light and dark. A file a section
 * equals holds another scenario.
 */
function scenarioAt(name: string, scheme: string): RecordedScenario {
  const own = ["page", "set"]
    .map((section) => `${name}/${scheme}/${section}.json`)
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
 * name's own case, with its value, so the `viewBox` the view sets on an SVG
 * chart is compared with the recorded one, name and value.
 */
function asRecorded(patch: SectionView[string]): RecordedPatch {
  const out: RecordedPatch = {};
  if (patch.text !== undefined) {
    out.text = patch.text;
    out.html = escaped(patch.text);
  }
  if (patch.html !== undefined) {
    out.html = asRead(patch.html);
    out.text = out.html.replace(/<[^>]*>/g, "");
  }
  if (patch.hidden !== undefined) out.hidden = patch.hidden;
  if (patch.attrs !== undefined) out.attrs = { ...patch.attrs };
  return out;
}

const SCENARIOS = index.scenarios.map((scenario) => scenario.name);
const PAIRS = SCENARIOS.flatMap((name) =>
  index.schemes.map((scheme): [string, string] => [name, scheme]),
);

/** Whether the earlier page rendered the section: it is open and a sonar is ticked (lines 269 to 271 and 1810). */
const isRendered = (scenario: RecordedScenario): boolean =>
  scenario.ui.open.cmp === true &&
  ["eq-ss", "eq-2d", "eq-ds", "eq-at"].some((id) => scenario.fields[id] === true);

/** What a recording gives the views. */
const inputOfRecording = (scenario: RecordedScenario) => ({
  ...inputFromFields(scenario.fields, scenario.ui.behind, scenario.locale, scenario.theme, true),
  scene3d: scenario.scene3d,
});

/**
 * The recordings of the earlier page in which the live mount plus half the live
 * thickness is over 90 degrees (decision of 2026-12-02: the outline and the text
 * show the real footprint, with no negative number). The earlier page drew a
 * ring whose inner radius was negative, so that its outline crossed itself, and
 * wrote that radius; the page now draws the sector ahead and the sector behind,
 * each from straight below, and says so. Only the footprints differ: the other
 * views read the same rays and points as before. Per scenario: the rows of the
 * footprints' text, the earlier one and what stands now; the digest and length
 * of the footprints' picture; and, per scheme, the digest and number of entries
 * of the 3D view's log. Every other recording is compared as it was recorded.
 */
const NOW_PAST_DOWN: Readonly<
  Record<
    string,
    {
      rows: readonly (readonly [string, string])[];
      svg: string;
      scene: Readonly<Record<string, string>>;
    }
  >
> = {
  "atsb-edge": {
    rows: [
      [
        "a band of bottom across 135°, -1.6 to 1.6 m out (horizontally)",
        "a band of bottom across 135°, 0.00 to 1.6 m out ahead and 0.00 to 1.6 m out behind (horizontally)",
      ],
      [
        "a band of bottom across 270°, -1.6 to 1.6 m out (horizontally)",
        "a band of bottom across 270°, 0.00 to 1.6 m out ahead and 0.00 to 1.6 m out behind (horizontally)",
      ],
    ],
    svg: "5541621c:12786",
    scene: { light: "10473:73450c7b", dark: "10473:ff9ba37e" },
  },
};

/**
 * The recordings in which a range in a tag, or the row of a circle, is not the
 * text the page writes now (decision of 2026-12-02: a text states what its
 * figure shows). The earlier page wrote a range to whole metres and the page
 * writes it as it is, and it wrote a circle that the picture does not draw as
 * a circle. Per scenario: the elements that hold the text, and each earlier
 * text with what stands now. The test requires that each element held every
 * earlier text, and that it holds nothing else that differs.
 */
const NOW_AS_IS: Readonly<
  Record<string, { elements: readonly string[]; texts: readonly (readonly [string, string])[] }>
> = {
  // the range of Settings of 0.5 m, written "1 m"
  "ssr-small": {
    elements: ["fp-res", "allb-res", "side-res"],
    texts: [["range 1 m · ", "range 0.50 m · "]],
  },
  // the live range of 0.5 m, written "1 m"
  "atr-small": {
    elements: ["fp-res", "allb-res", "side-res"],
    texts: [["range 1 m · ", "range 0.50 m · "]],
  },
  // the range of Settings of 45,5 m, written "46 m"
  "locale-sv-se": {
    elements: ["fp-res", "allb-res", "side-res"],
    texts: [["range 46 m · ", "range 45,5 m · "]],
  },
  // a depth of 0.01 m: the 2D cones' circles are 9 and 3 millimetres across, and the picture draws neither
  // a cone of 0.1 degrees: its circle is 2 centimetres across
  "cone-edges": {
    elements: ["fp-res"],
    texts: [
      [
        "max depth 305 m · 0.02 m circle",
        "max depth 305 m · 0.02 m circle (too small to draw at this scale)",
      ],
    ],
  },
  "dep-small": {
    elements: ["fp-res"],
    texts: [
      [
        "max depth 305 m · 0.01 m circle",
        "max depth 305 m · 0.01 m circle (too small to draw at this scale)",
      ],
      [
        "max depth 305 m · 0.00 m circle",
        "max depth 305 m · a point straight below the transducer (not drawn)",
      ],
    ],
  },
};

/**
 * What the earlier page wrote in an element of a recording, as the page writes it now: the texts of
 * `NOW_AS_IS` of the scenario put in, where the scenario has them for the element.
 */
function earlierAsNow(
  name: string,
  key: string,
  was: RecordedPatch | undefined,
): RecordedPatch | undefined {
  const now = NOW_AS_IS[name];
  if (was === undefined || now === undefined || !now.elements.includes(key)) return was;
  const swap = (text: string | undefined): string | undefined =>
    now.texts.reduce((t, [before, after]) => {
      expect(t).toContain(before);
      return t?.replaceAll(before, after);
    }, text);
  return { ...was, html: swap(was.html), text: swap(was.text) };
}

/** What the earlier page wrote for the footprints in a recording, with the rows of `NOW_PAST_DOWN` where the scenario has them. */
function footprintsNow(name: string, was: Record<string, RecordedPatch | undefined>) {
  const now = NOW_PAST_DOWN[name];
  if (now === undefined) return was;
  const swap = (text: string | undefined): string | undefined =>
    now.rows.reduce((t, [before, after]) => t?.replaceAll(before, after), text);
  const res = was["fp-res"];
  return { ...was, "fp-res": { ...res, html: swap(res?.html), text: swap(res?.text) } };
}

/** The digest and length of a picture's html. */
const pictureSum = (html: string | undefined): string => `${fnv1a(html ?? "")}:${html?.length}`;

describe("against the recorded page: the footprints", () => {
  it("reads every scenario, in light and dark, two of them in sv-SE", () => {
    expect(SCENARIOS).toHaveLength(168);
    expect(index.schemes).toEqual(["light", "dark"]);
    expect(
      index.scenarios.filter((scenario) => scenario.locale !== "en-US").map((s) => s.locale),
    ).toEqual(["sv-SE", "sv-SE"]);
  });

  it("has recordings with the section rendered, and of those with the views drawn and without", () => {
    const rendered = PAIRS.filter(([name, scheme]) => isRendered(scenarioAt(name, scheme)));
    const drawnOn = rendered.filter(([name, scheme]) => recorded(`${name}/${scheme}`, "fp-svg"));
    expect([PAIRS.length, rendered.length, drawnOn.length]).toEqual([336, 192, 132]);
  });

  describe.each(PAIRS)("%s, %s", (name, scheme) => {
    const at = `${name}/${scheme}`;
    const scenario = scenarioAt(name, scheme);
    const was = {
      "fp-svg": recorded(at, "fp-svg"),
      "fp-res": earlierAsNow(name, "fp-res", recorded(at, "fp-res")),
    };

    if (was["fp-svg"] === undefined) {
      it("has no footprints in the recording: the section was not rendered, or Settings stopped it", () => {
        expect(scenario.name).toBe(name);
        expect(was["fp-res"]).toBeUndefined();
      });
      return;
    }

    it("leaves the footprints as the earlier page left them", () => {
      expect(scenario.name).toBe(name);
      const view = footprintView(inputOfRecording(scenario));
      expect(Object.keys(view).sort()).toEqual(["fp-res", "fp-svg"]);
      const now = NOW_PAST_DOWN[name];
      const left = {
        "fp-svg": asRecorded(view["fp-svg"] ?? {}),
        "fp-res": asRecorded(view["fp-res"] ?? {}),
      };
      if (now === undefined) expect(left).toEqual(was);
      else {
        expect(pictureSum(left["fp-svg"].html)).toBe(now.svg);
        expect(left["fp-res"]).toEqual(footprintsNow(name, was)["fp-res"]);
      }
    });
  });
});

describe("against the recorded page: the view from behind", () => {
  it("has the view from behind drawn in the same recordings as the footprints", () => {
    const rendered = PAIRS.filter(([name, scheme]) => isRendered(scenarioAt(name, scheme)));
    const drawnOn = rendered.filter(([name, scheme]) => recorded(`${name}/${scheme}`, "ssb-all"));
    expect([PAIRS.length, rendered.length, drawnOn.length]).toEqual([336, 192, 132]);
  });

  describe.each(PAIRS)("%s, %s", (name, scheme) => {
    const at = `${name}/${scheme}`;
    const scenario = scenarioAt(name, scheme);
    const was = {
      "ssb-all": recorded(at, "ssb-all"),
      "allb-res": earlierAsNow(name, "allb-res", recorded(at, "allb-res")),
    };

    if (was["ssb-all"] === undefined) {
      it("has no view from behind in the recording: the section was not rendered, or Settings stopped it", () => {
        expect(scenario.name).toBe(name);
        expect(was["allb-res"]).toBeUndefined();
      });
      return;
    }

    it("leaves the view from behind as the earlier page left it", () => {
      expect(scenario.name).toBe(name);
      const view = behindView(inputOfRecording(scenario));
      expect(Object.keys(view).sort()).toEqual(["allb-res", "ssb-all"]);
      expect({
        "ssb-all": asRecorded(view["ssb-all"] ?? {}),
        "allb-res": asRecorded(view["allb-res"] ?? {}),
      }).toEqual(was);
    });
  });
});

describe("against the recorded page: the side view", () => {
  it("has the side view drawn in the same recordings as the footprints", () => {
    const rendered = PAIRS.filter(([name, scheme]) => isRendered(scenarioAt(name, scheme)));
    const drawnOn = rendered.filter(([name, scheme]) => recorded(`${name}/${scheme}`, "side-svg"));
    expect([PAIRS.length, rendered.length, drawnOn.length]).toEqual([336, 192, 132]);
  });

  describe.each(PAIRS)("%s, %s", (name, scheme) => {
    const at = `${name}/${scheme}`;
    const scenario = scenarioAt(name, scheme);
    const was = {
      "side-svg": recorded(at, "side-svg"),
      "side-res": earlierAsNow(name, "side-res", recorded(at, "side-res")),
    };

    if (was["side-svg"] === undefined) {
      it("has no side view in the recording: the section was not rendered, or Settings stopped it", () => {
        expect(scenario.name).toBe(name);
        expect(was["side-res"]).toBeUndefined();
      });
      return;
    }

    it("leaves the side view as the earlier page left it", () => {
      expect(scenario.name).toBe(name);
      const view = sideView(inputOfRecording(scenario));
      expect(Object.keys(view).sort()).toEqual(["side-res", "side-svg"]);
      expect({
        "side-svg": asRecorded(view["side-svg"] ?? {}),
        "side-res": asRecorded(view["side-res"] ?? {}),
      }).toEqual(was);
    });
  });
});

describe("against the recorded page: the 3D view", () => {
  const CANVAS = "b3d";

  it("has the 3D view drawn in the same recordings as the footprints, in whole and as digests", () => {
    const rendered = PAIRS.filter(([name, scheme]) => isRendered(scenarioAt(name, scheme)));
    const drawnOn = rendered.filter(([name, scheme]) =>
      recordedCanvas(`${name}/${scheme}`, CANVAS),
    );
    const passes = drawnOn.flatMap(
      ([name, scheme]) => recordedCanvas(`${name}/${scheme}`, CANVAS)?.passes ?? [],
    );
    expect([PAIRS.length, rendered.length, drawnOn.length]).toEqual([336, 192, 132]);
    expect([
      passes.length,
      passes.filter((pass) => pass.log !== undefined).length,
      passes.filter((pass) => pass.fnv1a !== undefined).length,
      passes.filter((pass) => pass.repeats !== undefined).length,
    ]).toEqual([264, 18, 114, 132]);
  });

  describe.each(PAIRS)("%s, %s", (name, scheme) => {
    const at = `${name}/${scheme}`;
    const scenario = scenarioAt(name, scheme);
    const canvas = recordedCanvas(at, CANVAS);

    if (canvas === undefined) {
      it("has no 3D view in the recording: the section was not rendered, or Settings stopped it", () => {
        expect(scenario.name).toBe(name);
        expect(recorded(at, "side-svg")).toBeUndefined();
      });
      return;
    }

    it("draws the 3D view as the earlier page drew it, entry for entry or by its digest", () => {
      const input = inputOfRecording(scenario);
      const { surface, log } = recordingSurface(canvas.width, canvas.height);
      // The earlier page fills a footprint from its first corner (`fanTriangles`); the page now fills it exactly, so this test asks for the earlier fill and proves that nothing else in the drawing has changed.
      paintScene(surface, buildScene(input, fanTriangles), input);
      expect([canvas.width, canvas.height]).toEqual([B3D.width, B3D.height]);
      expect(canvas.passes.length).toBeGreaterThan(0);
      const now = NOW_PAST_DOWN[name];
      for (const pass of canvas.passes) {
        if (pass.repeats !== undefined) {
          // A pass that equals an earlier one, which is drawn above.
          expect(canvas.passes[pass.repeats]?.repeats).toBeUndefined();
        } else if (now !== undefined) {
          // The footprints of the live sonar's flat and wide modes are drawn as the decision of 2026-12-02 says.
          expect(`${log.length}:${fnv1a(JSON.stringify(log))}`).toBe(now.scene[scheme]);
        } else if (pass.log !== undefined) expect(log).toEqual(pass.log);
        else {
          expect(pass.entries).toBe(log.length);
          expect(pass.fnv1a).toBe(fnv1a(JSON.stringify(log)));
          expect(pass.measured).toEqual([]);
        }
      }
    });
  });
});

describe("against the recorded page: the message and the section as one", () => {
  it("has the message in every recording with the section rendered, shown in 60 of them", () => {
    const rendered = PAIRS.filter(([name, scheme]) => isRendered(scenarioAt(name, scheme)));
    const shown = rendered.filter(
      ([name, scheme]) => recorded(`${name}/${scheme}`, "cmp-serr")?.hidden === false,
    );
    expect(rendered.every(([name, scheme]) => recorded(`${name}/${scheme}`, "cmp-serr"))).toBe(
      true,
    );
    expect([rendered.length, shown.length]).toEqual([192, 60]);
    expect(
      [
        ...new Set(shown.map(([name, scheme]) => recorded(`${name}/${scheme}`, "cmp-serr")?.text)),
      ].sort(),
    ).toEqual([
      "Fix the 2D angles in Settings.",
      "Fix the ActiveTarget 2 settings in Settings.",
      "Fix the DownScan angles in Settings.",
      "Fix the SideScan settings in Settings.",
      "Fix the depth in Settings.",
    ]);
  });

  describe.each(PAIRS)("%s, %s", (name, scheme) => {
    const at = `${name}/${scheme}`;
    const scenario = scenarioAt(name, scheme);

    if (!isRendered(scenario)) {
      it("did not render the section: no element of KEYS was written", () => {
        expect(scenario.name).toBe(name);
        for (const key of KEYS) expect(recorded(at, key)).toBeUndefined();
      });
      return;
    }

    it("leaves the elements of KEYS as the earlier page left them, and writes no other", () => {
      expect(scenario.name).toBe(name);
      const view = compareView(inputOfRecording(scenario));
      const left = Object.fromEntries(
        Object.entries(view).map(([key, patch]) => [key, asRecorded(patch)]),
      );
      const was = Object.fromEntries(
        KEYS.flatMap((key) => {
          const patch = earlierAsNow(name, key, recorded(at, key));
          return patch ? [[key, patch]] : [];
        }),
      );
      // A message that shows now also empties the three views, which the earlier page left standing.
      const blanked = Object.fromEntries(
        KEYS.filter((key) => key !== "cmp-serr").map((key) => [
          key,
          asRecorded(
            key === "ssb-all" || key === "side-svg"
              ? { html: "", attrs: { viewBox: "0 0 340 200" } }
              : { html: "" },
          ),
        ]),
      );
      const now = NOW_PAST_DOWN[name];
      const asBefore = now === undefined ? was : footprintsNow(name, was);
      if (now !== undefined) {
        expect(pictureSum(left["fp-svg"]?.html)).toBe(now.svg);
        left["fp-svg"] = was["fp-svg"] ?? {};
      }
      const expected = was["cmp-serr"]?.hidden === false ? { ...asBefore, ...blanked } : asBefore;
      expect(left).toEqual(expected);
    });
  });
});

// ---------------------------------------------------------------------------
// A slice that passes straight down (decision of 2026-12-02)
// ---------------------------------------------------------------------------

describe("a live sonar slice that passes straight down: the real footprint", () => {
  /** The flat and the wide beam of a case, with the geometry, the text and the polygons of each. */
  function modes(over: RawFields, locale = "en-US", system: "metric" | "imperial" = "metric") {
    const input = { ...inputOf({ name: "past", over, behind: ALL, locale }) };
    const fmt = createFormatter(locale, system);
    const list = beamList(input.settings, input.names);
    return (["lives", "livew"] as const).map((id) => {
      const b = list.find((x) => x.id === id);
      if (b === undefined) throw new Error(`no beam ${id}`);
      const g = atGeo(b, input.settings);
      return { g, text: atFootTxt(fmt, b, input.settings, g) };
    });
  }
  const texts = (over: RawFields, locale?: string, system?: "metric" | "imperial"): string[] =>
    modes(over, locale, system).map((m) => m.text);

  const band = (across: string, ahead: string, behind: string, unit = "m"): string =>
    `range 30 m · a band of bottom across ${across}°, 0.00 to ${ahead} ${unit} out ahead and 0.00 to ${behind} ${unit} out behind (horizontally)`;

  // the examples of the entries, at a depth of 10 m and a range of 30 m
  const examples: [string, string, string, string][] = [
    ["85", "40", "4.7", "2.7"],
    ["89.9", "89.9", "10.0", "9.9"],
    ["89.5", "20", "1.9", "1.7"],
    ["80", "30", "4.7", "0.87"],
  ];

  it.each(examples)(
    "a mount of %s° and a slice of %s°: the flat and the wide mode write the band ahead and the band behind",
    (sb, t, ahead, behind) => {
      expect(texts({ atsb: sb, att: t })).toEqual([
        band("135", ahead, behind),
        band("270", ahead, behind),
      ]);
    },
  );

  it("writes the page's comma in sv-SE and feet on the imperial page", () => {
    expect(texts({ atsb: "85", att: "40" }, "sv-SE")).toEqual([
      band("135", "4,7", "2,7").replace("0.00", "0,00").replace("0.00", "0,00"),
      band("270", "4,7", "2,7").replace("0.00", "0,00").replace("0.00", "0,00"),
    ]);
    expect(texts({ atsb: "85", att: "40" }, "en-US", "imperial")).toEqual([
      "range 98.4 ft · a band of bottom across 135°, 0.00 to 15.3 ft out ahead and 0.00 to 8.8 ft out behind (horizontally)",
      "range 98.4 ft · a band of bottom across 270°, 0.00 to 15.3 ft out ahead and 0.00 to 8.8 ft out behind (horizontally)",
    ]);
  });

  it("outlines the band ahead and the band behind as two sectors for the flat mode, and as one outline for the wide mode", () => {
    const [flat, wide] = modes({ atsb: "85", att: "40" });
    expect(flat?.g.foot).toHaveLength(2);
    expect(wide?.g.foot).toHaveLength(1);
    // each sector starts at the transducer; the greatest reach is 4.66 m ahead and 2.68 m behind
    for (const poly of flat?.g.foot ?? []) expect(poly).toContainEqual([0, 0]);
    const xs = (flat?.g.foot ?? []).flat().map((p) => p[0]);
    expect(Math.max(...xs)).toBeCloseTo(4.663, 3);
    expect(Math.min(...xs)).toBeCloseTo(-2.679, 3);
    // the ring says so
    expect(flat?.g.ring?.h1).toBe(0);
    expect(flat?.g.ring?.h2).toBeCloseTo(4.663, 3);
    expect(flat?.g.ring?.behind).toBeCloseTo(2.679, 3);
  });

  it("writes one reach for a whole circle: the wide mode of a 180° fan", () => {
    expect(texts({ atsb: "85", att: "40", atw: "180" })).toEqual([
      band("180", "4.7", "2.7"),
      "range 30 m · bottom all around, 0.00 to 4.7 m out",
    ]);
    expect(texts({ atsb: "89.9", att: "89.9", atw: "180" })[1]).toBe(
      "range 30 m · bottom all around, 0.00 to 10.0 m out",
    );
    const [, wide] = modes({ atsb: "85", att: "40", atw: "180" });
    expect(wide?.g.foot).toHaveLength(1);
    for (const p of wide?.g.foot?.[0] ?? []) expect(Math.hypot(p[0], p[1])).toBeCloseTo(4.663, 3);
  });

  describe("at the ends", () => {
    it("keeps the earlier band when the mount and half the thickness add up to exactly 90°", () => {
      for (const [sb, t] of [
        ["70", "40"],
        ["50", "80"],
        ["60", "60"],
        ["89.9", "0.2"],
        ["89.5", "1"],
        ["89.8", "0.4"],
      ] as const) {
        const [flat, wide] = texts({ atsb: sb, att: t });
        expect(flat).toMatch(/a band of bottom across 135°, \S+ to \S+ m out \(horizontally\)$/);
        expect(wide).toMatch(/a band of bottom across 270°, \S+ to \S+ m out \(horizontally\)$/);
        expect(flat).not.toMatch(/behind|-\d/);
      }
    });

    it("writes the band behind from 90.0001° on, however short", () => {
      expect(texts({ atsb: "70", att: "40.0002" })[0]).toBe(band("135", "8.4", "0.00"));
    });

    it("writes the bands of a thin slice that just passes straight down, and keeps the band of the widest slice, which starts at horizontal", () => {
      // 89.9° and 0.4°: from 89.7° to 90.1°
      expect(texts({ atsb: "89.9", att: "0.4" })[0]).toBe(band("135", "0.05", "0.02"));
      // the widest slice from a mount of 0° is from 0° to 45°: it does not pass straight down
      expect(texts({ atsb: "0", att: "89.99" })[0]).toBe(
        "range 30 m · a band of bottom across 135°, 10.0 to 28.3 m out (horizontally)",
      );
    });

    it("writes the bands at a depth of 1 cm and of 11,000 m", () => {
      expect(texts({ atsb: "85", att: "40", dep: "0.01" })[0]).toBe(band("135", "0.00", "0.00"));
      expect(texts({ atsb: "85", att: "40", dep: "11000", atr: "12000" })[0]).toBe(
        "range 12000 m · a band of bottom across 135°, 0.00 to 4795.8 m out ahead and 0.00 to 2947.4 m out behind (horizontally)",
      );
    });

    it("cuts the bands at the range", () => {
      // the bottom is 10 m down and the range 11 m: 4.58 m along the bottom
      expect(texts({ atsb: "85", att: "40", atr: "11" })[0]).toBe(
        "range 11 m · a band of bottom across 135°, 0.00 to 4.6 m out ahead and 0.00 to 2.7 m out behind (horizontally)",
      );
      expect(texts({ atsb: "85", att: "40", atr: "10.2" })[0]).toBe(
        "range 10.2 m · a band of bottom across 135°, 0.00 to 2.0 m out ahead and 0.00 to 2.0 m out behind (horizontally)",
      );
    });
  });

  describe("errors", () => {
    it("says it does not reach the bottom where the range is the depth or less", () => {
      for (const atr of ["10", "9"]) {
        expect(texts({ atsb: "85", att: "40", atr })).toEqual([
          `range ${atr} m · doesn't reach the bottom`,
          `range ${atr} m · doesn't reach the bottom`,
        ]);
        for (const m of modes({ atsb: "85", att: "40", atr })) expect(m.g.foot).toBeNull();
      }
    });

    it("writes no band for a thickness that is not a number, and none behind it", () => {
      const geo = atGeo(
        { mode: "S", th: Number.NaN, ang: 135 },
        { dep: 10, atr: 30, atfa: 45, atsb: 85 },
      );
      expect(geo.foot).toBeNull();
      expect(geo.ring).toBeUndefined();
    });
  });

  describe("the 3D view and the footprints picture", () => {
    /** Whether a point is inside one of the triangles (x, y). */
    const inTriangles = (tris: Scene3d["tris"], x: number, y: number): boolean =>
      tris.some(({ p: [a, b, c] }) => {
        const s1 = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
        const s2 = (c[0] - b[0]) * (y - b[1]) - (c[1] - b[1]) * (x - b[0]);
        const s3 = (a[0] - c[0]) * (y - c[1]) - (a[1] - c[1]) * (x - c[0]);
        return (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0);
      });
    const inPolygons = (
      polys: readonly (readonly (readonly [number, number])[])[],
      x: number,
      y: number,
    ) =>
      polys.some((poly) => {
        let on = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const [xi, yi] = poly[i] ?? [0, 0];
          const [xj, yj] = poly[j] ?? [0, 0];
          if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) on = !on;
        }
        return on;
      });

    it.each([
      ["lives", "85", "40"],
      ["livew", "85", "40"],
      ["lives", "89.9", "89.9"],
      ["livew", "89.9", "89.9"],
      ["lives", "80", "30"],
      ["livew", "80", "30"],
    ])(
      "fills the %s footprint of %s° and %s° as its outline says, but for the cells on the edge",
      (id, sb, t) => {
        const input = inputOf({ name: "past", over: { atsb: sb, att: t }, behind: only(id) });
        const scene = buildScene(input);
        const list = beamList(input.settings, input.names);
        const b = list.find((x) => x.id === id);
        const polygons = atGeo(b ?? ({} as never), input.settings).foot ?? [];
        const foot = scene.tris.filter((tri) => tri.foot === true);
        expect(foot.length).toBeGreaterThan(0);
        const reach = Math.max(...polygons.flat().map((q) => Math.hypot(q[0], q[1])));
        const n = 80;
        let differ = 0;
        for (let i = 0; i <= n; i++) {
          for (let j = 0; j <= n; j++) {
            const x = (i / n - 0.5) * 2.2 * reach;
            const y = (j / n - 0.5) * 2.2 * reach;
            if (inTriangles(foot, x, y) !== inPolygons(polygons, x, y)) differ++;
          }
        }
        // cells that straddle an edge only
        expect(differ / ((n + 1) * (n + 1))).toBeLessThan(0.01);
        // one outline for each polygon
        expect(scene.lines.filter((line) => line.w === 2)).toHaveLength(polygons.length);
      },
    );

    it("writes the same text under the footprints picture and the picture reaches the same size", () => {
      const input = inputOf({
        name: "past",
        over: { atsb: "85", att: "40" },
        behind: only("lives", "livew"),
      });
      const view = footprintView(input);
      expect(rows(view["fp-res"]?.html ?? "")?.list).toEqual([
        `Scout=${band("135", "4.7", "2.7")}`,
        `Scout Wide (two units)=${band("270", "4.7", "2.7")}`,
      ]);
      expect(view["fp-svg"]?.html).not.toMatch(/NaN|Infinity/);
    });
  });

  it("writes no minus sign in the text of any mount and thickness Settings accept", () => {
    for (let sb = 0; sb < 90; sb += 9.7) {
      for (let t = 1; t < 90; t += 8.9) {
        for (const text of texts({ atsb: String(sb), att: String(t) }))
          expect(text).not.toMatch(/-\d/);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Texts that state what the figure shows (decision of 2026-12-02)
// ---------------------------------------------------------------------------

describe("the range in a footprint's tag is written as it is (rtag)", () => {
  const metric = createFormatter("en-US");
  const imperial = createFormatter("en-US", "imperial");
  const swedish = createFormatter("sv-SE");
  const a = (atr: number, ssr = 40) => ({ ssr, atr });

  it.each([
    ["a whole range keeps no decimal", 30, "range 30 m · "],
    ["a range of 30.5 m was written 31 m", 30.5, "range 30.5 m · "],
    ["a range of 0.4 m was written 0 m", 0.4, "range 0.40 m · "],
    ["a range of 1.25 m", 1.25, "range 1.3 m · "],
    [
      "a range that rounds to a whole number at the page's precision is whole",
      29.96,
      "range 30 m · ",
    ],
    ["a range that is 30.06 m", 30.06, "range 30.1 m · "],
    ["the greatest range, 12,000 m", 12000, "range 12000 m · "],
    ["a range of 0.004 m is not a whole 0", 0.004, "range 0.00 m · "],
  ])("%s", (_what, atr, expected) => {
    expect(rtag(metric, a(atr), { kind: "at" })).toBe(expected);
  });

  it("writes the page's comma in sv-SE", () => {
    expect(rtag(swedish, a(30.5), { kind: "at" })).toBe("range 30,5 m · ");
    expect(rtag(swedish, a(0.4), { kind: "at" })).toBe("range 0,40 m · ");
    expect(rtag(swedish, a(30), { kind: "at" })).toBe("range 30 m · ");
  });

  it("writes the range in feet as it is: 30 m is 98.4 ft, not 98 ft, and 30.48 m is a whole 100 ft", () => {
    expect(rtag(imperial, a(30), { kind: "at" })).toBe("range 98.4 ft · ");
    expect(rtag(imperial, a(30.48), { kind: "at" })).toBe("range 100 ft · ");
    expect(rtag(imperial, a(0.1), { kind: "at" })).toBe("range 0.33 ft · ");
  });

  it("writes a frequency's own range and a greatest depth as they are", () => {
    expect(rtag(metric, a(30), { kf: 1, maxr: 39.4 })).toBe("range 39.4 m (frequency max) · ");
    expect(rtag(metric, a(30), { kf: 1, maxr: 0.4 })).toBe("range 0.40 m (frequency max) · ");
    expect(rtag(metric, a(30), { kf: 1, maxr: 39.99 })).toBe("range 40 m (frequency max) · ");
    expect(rtag(metric, a(30), { kf: 1, maxr: 40 })).toBe("range 40 m · ");
    expect(rtag(metric, a(30, 40.5), { kf: 1, maxr: 91 })).toBe("range 40.5 m · ");
    expect(rtag(metric, a(30), { maxr: 305 })).toBe("max depth 305 m · ");
    expect(rtag(metric, a(30), { maxr: 305.5 })).toBe("max depth 305.5 m · ");
    expect(rtag(metric, a(30), { maxr: 0.4 })).toBe("max depth 0.40 m · ");
    expect(rtag(metric, a(30), {})).toBe("");
  });

  it("writes a range that is no number as the page writes any number that is none", () => {
    expect(rtag(metric, a(Number.NaN), { kind: "at" })).toBe(
      `range ${metric.mNum(Number.NaN, 0)} · `,
    );
  });

  it("is the tag of every row of the footprints, the view from behind and the side view", () => {
    const input = inputOf({ name: "x", over: { atr: "30.5", ssr: "40.5" }, behind: ALL });
    const told = (view: SectionView): string =>
      Object.values(view)
        .map((patch) => `${patch.html ?? ""}${patch.text ?? ""}`)
        .join("\n");
    for (const view of [footprintView(input), behindView(input), sideView(input)]) {
      const text = told(view);
      expect(text).toContain("range 30.5 m · ");
      expect(text).toContain("range 40.5 m · ");
      expect(text).not.toMatch(/range (31|41|40) m/);
    }
  });
});

describe("the footprint row of a circle with no radius says what is there", () => {
  const CONES = only("cone0", "cone1");
  const POINT = "a point straight below the transducer";
  const NOT_DRAWN = " (not drawn)";
  const circles = (view: SectionView): string[] =>
    (rows(view["fp-res"]?.html ?? "")?.list ?? []).map((row) => row.replace(/^[^=]*=/, ""));
  const circleTags = (view: SectionView): string[] =>
    [
      ...(view["fp-svg"]?.html ?? "").matchAll(/<circle cx="170" cy="170" r="([\d.]+)" fill="var/g),
    ].map(([, r]) => String(r));
  const lowrance = (dep: string) => inputOf({ name: "x", over: { dep }, behind: CONES });
  const humminbird = (dep: string) =>
    inputOf({ name: "x", first: "hb_xm9hw", live: "ml2", over: { dep }, behind: CONES });

  it("says a point, not 0.00 m circle, at a depth equal to the cones' greatest depth", () => {
    expect(circles(footprintView(lowrance("305")))).toEqual([
      `max depth 305 m · ${POINT}${NOT_DRAWN}`,
      `max depth 305 m · ${POINT}${NOT_DRAWN}`,
    ]);
  });

  it("says the same for a cone with no greatest depth, at 10,000 m, where the tag is empty", () => {
    expect(circles(footprintView(humminbird("10000"))).slice(0, 2)).toEqual([
      `${POINT}${NOT_DRAWN}`,
      `${POINT}${NOT_DRAWN}`,
    ]);
  });

  it("says it for the depth the next number under 305, whose circle is not drawn either", () => {
    const view = footprintView(lowrance("304.99999999999994"));
    expect(circles(view)).toEqual([
      `max depth 305 m · ${POINT}${NOT_DRAWN}`,
      `max depth 305 m · ${POINT}${NOT_DRAWN}`,
    ]);
    expect(view["fp-svg"]?.html).toContain('r="0.0"');
  });

  it("keeps the circle where it is drawn", () => {
    expect(circles(footprintView(lowrance("304.9")))).toEqual([
      "max depth 305 m · 15.6 m circle",
      "max depth 305 m · 15.6 m circle",
    ]);
  });

  it("says a point, without saying it is not drawn, for a diameter written 0.00 that the picture draws as a dot", () => {
    // a diameter of 3 mm: the picture draws a circle of half a pixel
    const speck = footprintView(lowrance("304.999999996"));
    expect(circles(speck)).toEqual([`max depth 305 m · ${POINT}`, `max depth 305 m · ${POINT}`]);
    expect(speck["fp-svg"]?.html).toMatch(/r="0\.5"/);
  });

  it("says a circle is too small to draw where the scale of the picture leaves it under a tenth of a pixel", () => {
    // the Forward beam's footprint, 30 m long, sets the scale of the picture at about 5 pixels to the metre; the cones' circles are 9.3 and 3.5 millimetres across
    const input = inputOf({
      name: "x",
      over: { dep: "0.01" },
      behind: only("cone0", "cone1", "livef"),
    });
    const view = footprintView(input);
    expect(circles(view).slice(0, 2)).toEqual([
      "max depth 305 m · 0.01 m circle (too small to draw at this scale)",
      `max depth 305 m · ${POINT}${NOT_DRAWN}`,
    ]);
    expect(circleTags(view)).toEqual(["0.0", "0.0"]);
  });

  it("says it in sv-SE and in feet, and keeps the picture", () => {
    const sv = inputOf({ name: "x", over: { dep: "305" }, behind: CONES, locale: "sv-SE" });
    expect(circles(footprintView(sv))[0]).toBe(`max depth 305 m · ${POINT}${NOT_DRAWN}`);
    expect(footprintView(sv)["fp-svg"]?.html).toContain(
      '<circle cx="170" cy="170" r="0.0" fill="var(--s3)"',
    );
  });

  it("does not say it for any circle that has a radius the picture draws, at any depth", () => {
    for (const dep of ["0.4", "1", "10", "100", "300", "304"]) {
      const view = footprintView(lowrance(dep));
      for (const text of circles(view)) expect(text).toMatch(/ m circle$/);
    }
  });
});

describe("the dashes of the side fans", () => {
  // The first side fan is drawn dotted, as the chip shows it; no text names a solid line.
  const dashes = (first: string, second = ""): (string | undefined)[] => {
    // The live sonar is one the page offers with the first transducer: Lowrance's AT2, Humminbird's ML2.
    const live = first === "lowrance" ? "at2" : "ml2";
    const input = inputOf({ name: "x", first, second, live, behind: ALL });
    return beamList(input.settings, input.names)
      .filter((b) => b.eq === "ss")
      .map((b) => b.dash);
  };

  it("gives the first side fan the dotted line, the second the dashed one, and every other the dotted one", () => {
    expect(dashes("lowrance")).toEqual([DASH_DOTTED, "6 4"]);
    expect(dashes("hb_xm9hw")).toEqual([DASH_DOTTED, "6 4", DASH_DOTTED]);
    expect(dashes("hb_xm9hw", "hb_xm14hw")).toEqual([
      DASH_DOTTED,
      "6 4",
      DASH_DOTTED,
      DASH_DOTTED,
      DASH_DOTTED,
      DASH_DOTTED,
    ]);
  });

  it("has no side fan without a dash pattern: none is solid", () => {
    for (const first of ["lowrance", "hb_xm9hw"]) {
      for (const dash of dashes(first)) expect(lineStyle(dash)).not.toBe("solid");
    }
  });

  it("draws the first side fan in the footprints with the dash its chip shows", () => {
    const input = inputOf({ name: "x", behind: only("side0") });
    const svg = footprintView(input)["fp-svg"]?.html ?? "";
    expect(svg).toContain(`stroke-dasharray="${DASH_DOTTED}"`);
    expect(lineStyle(dashes("lowrance")[0])).toBe("dotted");
  });
});

describe("the views of the rows that a frequency two transducers share adds (side3 to side5, cone2, cone3, down3 to down5)", () => {
  // The XM 9 HW with the XM 14 HW list the beams side0 to side5, cone0 to cone3 and down0 to down5: the ids
  // after side2, cone1 and down2 are the second transducer's rows of the frequencies both have, and no
  // other pair lists an id that this one does not. No view test ticked them: `BEAM_IDS` names the 13 older ones.
  const PAIR = { first: "hb_xm9hw", second: "hb_xm14hw", live: "ml2" } as const;
  /** The mount of the live sonar the "live mounts steep" case uses: 89.5° from the bow, a slice that points straight down. */
  const STEEP = { atsb: "89.5", atfa: "0" };

  /** One new beam and what its views give at a depth of 10 m, a side range of 40 m and the preset's own angles. */
  interface NewRow {
    readonly id: string;
    /** The name of the beam in the footprints and the side view, and in the view from behind. */
    readonly name: string;
    readonly behindName: string;
    /** What the three result lists say of it, after its name. */
    readonly footprint: string;
    readonly behind: string;
    readonly side: string;
    /** Its line: the custom property of its colour and its dash. */
    readonly col: string;
    readonly dash: string;
    /** The outlines of its footprint on the bottom, and the sheets of the 3D view. */
    readonly shapes: number;
    readonly sheets: number;
    /** Half the length of its footprint along the boat, and half its width across, in metres. */
    readonly along: number;
    readonly across: number;
    /** The footprint's corners in the footprints picture when it is the only beam: least and greatest x, then y. */
    readonly box: readonly [number, number, number, number];
  }

  // The figures are worked out from the angles and ranges of the presets, at H = 10 m, a side range of 40 m, an
  // upper edge of 4°, a widest side fan of 86°, thicknesses of 2° (side) and 3° (down), with the geometry of
  // the lines of the view, not read from them (the PR describes each sum):
  //   side fan, share k of 86°: lower edge 90° at 4 + 86 - 86k degrees; it ends where the range meets the
  //     bottom, sqrt(40² - 10²) = 38.73 m, or where its upper edge does, 10 / tan(upper edge);
  //     length front to back 2 × hypot(x, 10) × tan(2° × k / 2) at the outer end x.
  //   cone of angle a: circle of radius 10 × tan(a / 2).
  //   down fan of angle a: half width 10 × tan(a / 2), length front to back 2 × 10 × tan(1.5°) at the middle
  //     and 2 × hypot(10, half width) × tan(1.5°) at the ends.
  const NEW: readonly NewRow[] = [
    {
      id: "side3",
      name: "Side Imaging 455 kHz (XM 14 HW)",
      behindName: "Side Imaging 455 kHz (XM 14 HW)",
      footprint:
        "range 40 m · 77.5 m wide strip of bottom: from under the boat out to 38.7 m each side; up to 1.4 m long front to back",
      behind:
        "range 40 m · 77.5 m wide strip of bottom: from under the boat out to 38.7 m each side",
      side: "range 40 m · up to 1.4 m front to back on the bottom",
      col: "var(--s1)",
      dash: "2 3",
      shapes: 2,
      sheets: 2,
      along: 0.6982025971287034,
      across: 38.72983346207417,
      box: [12.0, 328.0, 167.2, 172.8],
    },
    {
      id: "side4",
      name: "Side Imaging 800 kHz (XM 14 HW)",
      behindName: "Side Imaging 800 kHz (XM 14 HW)",
      footprint:
        "range 40 m · 28.6 m wide strip of bottom: from under the boat out to 14.3 m each side; up to 0.39 m long front to back",
      behind:
        "range 40 m · 28.6 m wide strip of bottom: from under the boat out to 14.3 m each side",
      side: "range 40 m · up to 0.39 m front to back on the bottom",
      col: "var(--s1)",
      dash: "2 3",
      shapes: 2,
      sheets: 2,
      along: 0.19461142884203228,
      across: 14.281480067421146,
      box: [12.0, 328.0, 167.8, 172.2],
    },
    {
      id: "side5",
      name: "Side Imaging MEGA Imaging+ (XM 14 HW)",
      behindName: "Side Imaging MEGA Imaging+ (XM 14 HW)",
      footprint:
        "range 40 m · 77.5 m wide strip of bottom: from under the boat out to 38.7 m each side; up to 1.4 m long front to back",
      behind:
        "range 40 m · 77.5 m wide strip of bottom: from under the boat out to 38.7 m each side",
      side: "range 40 m · up to 1.4 m front to back on the bottom",
      col: "var(--s1)",
      dash: "2 3",
      shapes: 2,
      sheets: 2,
      along: 0.6982025971287034,
      across: 38.72983346207417,
      box: [12.0, 328.0, 167.2, 172.8],
    },
    {
      id: "cone2",
      name: "2D CHIRP Wide 140–200 kHz (XM 14 HW)",
      behindName: "2D CHIRP Wide 140–200 kHz (XM 14 HW) (42°)",
      footprint: "7.7 m circle",
      behind: "7.7 m wide on the bottom",
      side: "up to 7.7 m front to back on the bottom",
      col: "var(--s6)",
      dash: "",
      shapes: 1,
      sheets: 36,
      along: 3.838640350354158,
      across: 3.838640350354158,
      box: [12.0, 328.0, 12.0, 328.0],
    },
    {
      id: "cone3",
      name: "2D CHIRP Narrow 180–240 kHz (XM 14 HW)",
      behindName: "2D CHIRP Narrow 180–240 kHz (XM 14 HW) (25°)",
      footprint: "4.4 m circle",
      behind: "4.4 m wide on the bottom",
      side: "up to 4.4 m front to back on the bottom",
      col: "var(--s3)",
      dash: "",
      shapes: 1,
      sheets: 36,
      along: 2.2169466264293987,
      across: 2.2169466264293987,
      box: [12.0, 328.0, 12.0, 328.0],
    },
    {
      id: "down3",
      name: "Down Imaging 455 kHz (XM 14 HW)",
      behindName: "Down Imaging 455 kHz (XM 14 HW) (75°)",
      footprint: "max depth 122 m · 15.3 m wide × 0.52–0.66 m long",
      behind: "max depth 122 m · 15.3 m wide on the bottom",
      side: "max depth 122 m · up to 0.66 m front to back on the bottom",
      col: "var(--s6)",
      dash: "6 4",
      shapes: 1,
      sheets: 1,
      along: 0.33006631773396505,
      across: 7.673269879789604,
      box: [12.0, 328.0, 163.2, 176.8],
    },
    {
      id: "down4",
      name: "Down Imaging 800 kHz (XM 14 HW)",
      behindName: "Down Imaging 800 kHz (XM 14 HW) (45°)",
      footprint: "max depth 38 m · 8.3 m wide × 0.52–0.57 m long",
      behind: "max depth 38 m · 8.3 m wide on the bottom",
      side: "max depth 38 m · up to 0.57 m front to back on the bottom",
      col: "var(--s6)",
      dash: "6 4",
      shapes: 1,
      sheets: 1,
      along: 0.283434372639563,
      across: 4.14213562373095,
      box: [12.0, 328.0, 159.2, 180.8],
    },
    {
      id: "down5",
      name: "Down Imaging MEGA Imaging+ (XM 14 HW)",
      behindName: "Down Imaging MEGA Imaging+ (XM 14 HW) (75°)",
      footprint: "max depth 76 m · 15.3 m wide × 0.52–0.66 m long",
      behind: "max depth 76 m · 15.3 m wide on the bottom",
      side: "max depth 76 m · up to 0.66 m front to back on the bottom",
      col: "var(--s6)",
      dash: "6 4",
      shapes: 1,
      sheets: 1,
      along: 0.33006631773396505,
      across: 7.673269879789604,
      box: [12.0, 328.0, 163.2, 176.8],
    },
  ];

  /** The pair with the given beams ticked, and the live mount if one is given. */
  const inputFor = (
    name: string,
    behind: Readonly<Record<string, boolean>>,
    over: RawFields = {},
  ) => inputOf({ name, ...PAIR, over, behind });

  /** The beam alone, at the page's mount; or with a steep mount and all the 13 older beams ticked besides. */
  const aloneInput = (id: string) => inputFor(`${id} alone`, only(id));
  const steepInput = (id: string) => inputFor(`${id}, steep mount`, { ...ALL, [id]: true }, STEEP);
  /** The same without the new beam, to tell what it adds. */
  const withoutNew = () => inputFor("older beams, steep mount", ALL, STEEP);

  /** The text after the name in a result list, when the list holds the name once. */
  const rowText = (view: SectionView, key: string, name: string): string[] =>
    (rows(view[key]?.html ?? "")?.list ?? [])
      .filter((row) => row.startsWith(`${name}=`))
      .map((row) => row.slice(name.length + 1));

  /** The shapes of the footprints picture drawn in a beam's line: the corners of each in the picture's units. */
  function shapesOf(svg: string, col: string, dash: string): [number, number][][] {
    const found = [
      ...svg.matchAll(
        /<(?:polygon points="([^"]*)"|circle cx="170" cy="170" r="([\d.]+)") fill="([^"]*)" fill-opacity="0\.16" stroke="([^"]*)" stroke-width="2"(?: stroke-dasharray="([^"]*)")?\/>/g,
      ),
    ];
    return found
      .filter(([, , , fill, stroke, d]) => fill === col && stroke === col && (d ?? "") === dash)
      .map(([, points, radius]) => {
        if (points !== undefined) {
          return points.split(" ").map((p): [number, number] => {
            const [x, y] = p.split(",").map(Number);
            return [x as number, y as number];
          });
        }
        const r = Number(radius);
        return [
          [170 - r, 170 - r],
          [170 + r, 170 + r],
        ];
      });
  }

  /** The least and greatest x, then y, of corners as the picture writes them. */
  const boxOf = (shapes: [number, number][][]): number[] => {
    const all = shapes.flat();
    const xs = all.map((p) => p[0]);
    const ys = all.map((p) => p[1]);
    return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  };

  /** The outlines of the footprints in a scene: width 2 and no dash. */
  const footOutlines = (scene: Scene3d) => scene.lines.filter((l) => l.w === 2 && l.d === "");

  /** What a painter log strokes in a colour: its width, its dash and how many times. */
  function strokes(log: Entry[], colour: string): string[] {
    const seen: string[] = [];
    let style = "";
    let width = 0;
    let dash: unknown = [];
    for (const entry of log) {
      if (entry[0] === "=strokeStyle") style = String(entry[1]);
      else if (entry[0] === "=lineWidth") width = Number(entry[1]);
      else if (entry[0] === "setLineDash") dash = entry[1];
      else if (entry[0] === "stroke" && style === colour)
        seen.push(`${width}:${JSON.stringify(dash)}`);
    }
    return seen;
  }
  const dashArray = (dash: string): number[] => (dash ? dash.split(" ").map(Number) : []);
  const noNumberOutOfRange = (log: Entry[]): boolean => !JSON.stringify(log).includes('{"$":');

  it("lists exactly the new ids as the ones after the 13 older, for the pair and the other Humminbird pairs", () => {
    const listed = (first: string, second: string): string[] => {
      const live = first === "lowrance" ? "at2" : "ml2";
      const input = inputOf({ name: "x", first, second, live, behind: ALL });
      return beamList(input.settings, input.names)
        .map((b) => b.id)
        .filter((id) => !(BEAM_IDS as readonly string[]).includes(id));
    };
    expect(listed(PAIR.first, PAIR.second)).toEqual(NEW.map((n) => n.id));
    expect(listed("hb_xm9hw", "hb_xm920")).toEqual(NEW.map((n) => n.id));
    expect(listed("lowrance", "lowrance_nose")).toEqual(["side3", "cone2", "cone3", "down3"]);
  });

  describe.each(NEW)("$id, $name", (n) => {
    it("alone: the section writes its row in the footprints, the view from behind and the side view, and no other", () => {
      const view = compareView(aloneInput(n.id));
      expect(Object.keys(view).sort()).toEqual([...KEYS].sort());
      expect(view["cmp-serr"]?.hidden).toBe(true);
      expect(rowText(view, "fp-res", n.name)).toEqual([n.footprint]);
      expect(rowText(view, "allb-res", n.behindName)).toEqual([n.behind]);
      expect(rowText(view, "side-res", n.name)).toEqual([n.side]);
      for (const key of ["fp-res", "allb-res", "side-res"]) {
        expect(rows(view[key]?.html ?? "")?.count).toBe(1);
      }
    });

    it("alone: the footprints picture draws its shape in its colour and dash, as wide as the geometry says", () => {
      const svg = footprintView(aloneInput(n.id))["fp-svg"]?.html ?? "";
      const shapes = shapesOf(svg, n.col, n.dash);
      expect(shapes).toHaveLength(n.shapes);
      expect(boxOf(shapes)).toEqual([...n.box]);
      expect(svg).not.toMatch(/NaN|Infinity/);
    });

    it("alone: the view from behind and the side view draw one outline for each of its sheets, in its line", () => {
      const input = aloneInput(n.id);
      const dash = n.dash ? ` stroke-dasharray="${n.dash}"` : "";
      const style = `fill="${n.col}" fill-opacity="0.12" stroke="${n.col}" stroke-width="1.5"${dash}/>`;
      const behind = behindView(input)["ssb-all"]?.html ?? "";
      const side = sideView(input)["side-svg"]?.html ?? "";
      // from behind a side fan is its two sides, the other beams one sector; from the side every beam is one outline
      expect(behind.split(style).length - 1).toBe(n.id.startsWith("side") ? 2 : 1);
      expect(side.split(style).length - 1).toBe(1);
      expect(`${behind}${side}`).not.toMatch(/NaN|Infinity/);
    });

    it("alone: the 3D scene has its footprint as wide as the geometry says, and the painter strokes its sheets and footprint", () => {
      const input = aloneInput(n.id);
      const scene = buildScene(input);
      const outlines = footOutlines(scene);
      expect(outlines).toHaveLength(n.shapes);
      const xs = outlines.flatMap((l) => l.p.map((q) => Math.abs(q[0])));
      const ys = outlines.flatMap((l) => l.p.map((q) => Math.abs(q[1])));
      expect(Math.max(...xs)).toBeCloseTo(n.along, 9);
      expect(Math.max(...ys)).toBeCloseTo(n.across, 9);
      expect(outlines.every((l) => l.c === LIGHT[n.col.slice(4, -1)])).toBe(true);
      expect(scene.lines.filter((l) => l.w === 1.4)).toHaveLength(n.sheets);
      expect(scene.tris.some((t) => t.foot)).toBe(true);
      const log = drawn(input);
      expect(noNumberOutOfRange(log)).toBe(true);
      const mine = strokes(log, LIGHT[n.col.slice(4, -1)] ?? "");
      expect(mine.filter((s) => s.startsWith("2:"))).toEqual(Array(n.shapes).fill("2:[]"));
      expect(mine.filter((s) => s.startsWith("1.4:"))).toEqual(
        Array(n.sheets).fill(`1.4:${JSON.stringify(dashArray(n.dash))}`),
      );
    });

    it("with a steep mount and the 13 older beams: its rows are those of the beam alone, which the mount does not move", () => {
      const view = compareView(steepInput(n.id));
      expect(view["cmp-serr"]?.hidden).toBe(true);
      expect(rowText(view, "fp-res", n.name)).toEqual([n.footprint]);
      expect(rowText(view, "allb-res", n.behindName)).toEqual([n.behind]);
      expect(rowText(view, "side-res", n.name)).toEqual([n.side]);
      // the mount is in force: the footprint rows of the live sonar's forward mode (which reads the angle ahead) and
      // of its flat mode (which reads the angle from the bow) differ from the ones at the page's mount
      const atPage = compareView(inputFor("page mount", { ...ALL, [n.id]: true }));
      for (const live of ["MEGA Live 2 Forward", "Landscape"]) {
        expect(rowText(view, "fp-res", live)).toHaveLength(1);
        expect(rowText(view, "fp-res", live)).not.toEqual(rowText(atPage, "fp-res", live));
      }
      expect(rowText(atPage, "fp-res", n.name)).toEqual([n.footprint]);
    });

    it("with a steep mount and the 13 older beams: the pictures and the 3D view gain its shape and nothing else of its kind is lost", () => {
      const withIt = steepInput(n.id);
      const without = withoutNew();
      const shapeCount = (input: typeof withIt): number =>
        shapesOf(footprintView(input)["fp-svg"]?.html ?? "", n.col, n.dash).length;
      expect(shapeCount(withIt) - shapeCount(without)).toBe(n.shapes);
      const [sceneWith, sceneWithout] = [buildScene(withIt), buildScene(without)];
      expect(footOutlines(sceneWith).length - footOutlines(sceneWithout).length).toBe(n.shapes);
      expect(sceneWith.lines.filter((l) => l.w === 1.4).length).toBe(
        sceneWithout.lines.filter((l) => l.w === 1.4).length + n.sheets,
      );
      const [logWith, logWithout] = [drawn(withIt), drawn(without)];
      expect(noNumberOutOfRange(logWith)).toBe(true);
      expect(logWith.length).toBeGreaterThan(logWithout.length);
      for (const view of [behindView(withIt), footprintView(withIt), sideView(withIt)]) {
        for (const patch of Object.values(view)) expect(patch.html).not.toMatch(/NaN|Infinity/);
      }
    });
  });
});

describe("the order of floating-point arithmetic, rows added for the survivors of a mutation run (batch 2)", () => {
  // Each row is a page a visitor can set up (a transducer and a live sonar the page offers together,
  // the numbers typed, a number written in full where a short one does not show it) that shows one
  // change of the order of the operations of a formula in `beams.ts` that no row above shows. The
  // inputs were found by looking for the places where a rounded number of the page changes with the
  // typed value: line 571 (`xIn + ((xO - xIn) * k) / 30`, the product and the quotient taken the
  // other way, the product spread over the difference, and `(xO - xIn) * k` as
  // `(xO - xIn) / (1 / k)`), line 572 (`Math.hypot(x, d)` against the root of the sum of squares:
  // the engine's `Math.hypot`, as Node's V8 gives it), line 661 (the picture's points, `p[0] * S`
  // and `p[1] * S` as quotients by `1 / S`), line 858 (the side view's points, `pt * s` as
  // `pt / (1 / s)`, once in each coordinate) and line 994 (the points of an outline, `p[1] * s` as
  // `p[1] / (1 / s)`). The values are the real source's own; the rows pin its current numbers, not
  // an independent oracle.
  const rows: [string, Spec, string, string, string[]][] = [
    [
      "depth 39.99999999999999, side thickness 0.36322814048719915",
      { over: { dep: "39.99999999999999", sst: "0.36322814048719915" } },
      "39.99999999999999/44/728/90 6de84cd3",
      "6830:2f459080",
      [
        "h:7a50db4e:6635",
        "r:11:69df5097",
        "h:71911bde:7467 {viewBox=0 0 340 200}",
        "r:11:e77a9051",
        "h:d7560b5d:3441 {viewBox=0 0 340 252}",
        "r:11:fe6a9104",
        "t: [hidden]",
      ],
    ],
    [
      "depth 0.3, live range 100.79755884053742",
      { over: { dep: "0.3", atr: "100.79755884053742" } },
      "0.3/111/1345/96 dd0f29cb",
      "11821:83193755",
      [
        "h:05b8841f:15156",
        "r:11:aaa87342",
        "h:b3d23de7:4314 {viewBox=0 0 340 45}",
        "r:11:bb71dfe8",
        "h:d9e771c5:3759 {viewBox=0 0 340 43}",
        "r:11:535082c3",
        "t: [hidden]",
      ],
    ],
    [
      "depth 46, side range 106.8, down thickness 0.7000674567373606, hb_xm14hw, live ml2",
      {
        first: "hb_xm14hw",
        live: "ml2",
        over: { dep: "46", ssr: "106.8", dst: "0.7000674567373606" },
      },
      "46/118/869/95 b842f047",
      "8003:5153e3e0",
      [
        "h:424b2baf:9641",
        "r:12:10f20a2d",
        "h:8fd17571:6291 {viewBox=0 0 340 110}",
        "r:12:44468749",
        "h:82ee518b:3942 {viewBox=0 0 340 262}",
        "r:12:cdb5ae1f",
        "t: [hidden]",
      ],
    ],
    [
      "side range 10.03440664861185",
      { over: { ssr: "10.03440664861185" } },
      "10/33/1345/96 bdaa8ab9",
      "11789:fd9ed445",
      [
        "h:f43b6b33:14328",
        "r:11:6c463757",
        "h:1406c476:6255 {viewBox=0 0 340 96}",
        "r:11:4ba0e617",
        "h:c141b595:3910 {viewBox=0 0 340 95}",
        "r:11:55143a42",
        "t: [hidden]",
      ],
    ],
    [
      "depth 82.54, side range 51.41440853353905",
      { over: { dep: "82.54", ssr: "51.41440853353905" } },
      "82.54/57/520/85 d052ed80",
      "5057:02e82a10",
      [
        "h:0269ca96:2124",
        "r:11:5cefc784",
        "h:8576136b:7133 {viewBox=0 0 340 262}",
        "r:11:3a718939",
        "h:90c5842e:3195 {viewBox=0 0 340 262}",
        "r:11:7c2f48e8",
        "t: [hidden]",
      ],
    ],
    [
      "depth 5.6688703210857465, side range 13.329834359996276, live range 10",
      { over: { dep: "5.6688703210857465", ssr: "13.329834359996276", atr: "10" } },
      "5.6688703210857465/15/1049/94 fa8c15e3",
      "9403:3346a166",
      [
        "h:4a514095:10481",
        "r:11:ab047c1b",
        "h:4f90bb56:4450 {viewBox=0 0 340 109}",
        "r:11:54b31654",
        "h:0a16308f:3915 {viewBox=0 0 340 131}",
        "r:11:5fbf2690",
        "t: [hidden]",
      ],
    ],
    [
      "depth 0.43, live range 1.9365104690585015, live atw 100.49",
      {
        over: { dep: "0.43", atr: "1.9365104690585015", atw: "100.49" },
        behind: only(
          "side1",
          "side2",
          "cone0",
          "cone1",
          "down0",
          "down1",
          "down2",
          "live",
          "livel",
          "lives",
          "livew",
        ),
      },
      "0.43/4/1112/90 023fb44a",
      "9838:9ee8d389",
      [
        "h:e3883146:11414",
        "r:9:bf003cb7",
        "h:6f6d96db:3454 {viewBox=0 0 340 78}",
        "r:9:23c45ab1",
        "h:dedffb14:3239 {viewBox=0 0 340 78}",
        "r:9:66e11ce8",
        "t: [hidden]",
      ],
    ],
    [
      "depth 269.0870458902889, hb_xm14hw, live ml2",
      { first: "hb_xm14hw", live: "ml2", over: { dep: "269.0870458902889" } },
      "269.0870458902889/178/517/87 7f24c3ca",
      "5211:2c6a1e9b",
      [
        "h:4c60fb83:2382",
        "r:12:725bb52e",
        "h:75537560:8812 {viewBox=0 0 340 262}",
        "r:12:71deb6e1",
        "h:1d2b3ed8:3346 {viewBox=0 0 340 262}",
        "r:12:8875420c",
        "t: [hidden]",
      ],
    ],
  ];

  it.each(rows)("%s", (label, spec, scene, log, views) => {
    expectSection(label, spec, scene, log, views);
  });
});

describe("the order of floating-point arithmetic, rows added for the survivors of a search at the pairs the page offers (batch 3)", () => {
  // Each row is a page a visitor can set up, with a transducer and a live sonar that the page offers
  // together (`secondary` and `liveView` of `transducers.ts`), that shows one change of the order of the
  // operations of a formula in `beams.ts` that no row above shows. The inputs were found by the straddle
  // search of `tools/mutation/straddle.cjs` (seeds 33 to 36, which draws only offered pairs), and made
  // plain by `tools/mutation/minimise.cjs`: a typed number is the value the search found, in full where
  // a short one does not show the change. The values are the real source's own; the rows pin its current
  // numbers, not an independent oracle.
  const rows: [string, Spec, string, string, string[]][] = [
    [
      "depth 2068.8, live range 2530.875926556851",
      { over: { dep: "2068.8", atr: "2530.875926556851" } },
      "2068.8/2784/694/86 c3daceb5",
      "9946:47fdbf15",
      [
        "h:b8a9ffa4:24441",
        "r:11:3b9818d0",
        "h:63bdfdd7:7469 {viewBox=0 0 340 173}",
        "r:11:25cc68fe",
        "h:42b4d265:3257 {viewBox=0 0 340 171}",
        "r:11:ea09969d",
        "t: [hidden]",
      ],
    ],
    [
      "depth 124.2, live range 248.08878666909405, one live fan, some beams ticked",
      {
        over: { dep: "124.2", atr: "248.08878666909405", "at-n": "1" },
        behind: only("side1", "side2", "cone1", "live", "livel", "livew"),
      },
      "124.2/253/326/43 da79ac23",
      "3383:5ad47e76",
      [
        "h:b924f1a4:5953",
        "r:4:b47d6e96",
        "h:6c740473:2866 {viewBox=0 0 340 128}",
        "r:4:0d5fcaca",
        "h:989bceb2:1805 {viewBox=0 0 340 129}",
        "r:4:24b91c33",
        "t: [hidden]",
      ],
    ],
    [
      "depth 2068.8, live range 2514.424726577632",
      { over: { dep: "2068.8", atr: "2514.424726577632" } },
      "2068.8/2766/694/86 7d8ce209",
      "9914:74173513",
      [
        "h:874c9c0e:23921",
        "r:11:7ccb7a69",
        "h:aeb62a6d:7489 {viewBox=0 0 340 174}",
        "r:11:341fb2b6",
        "h:aff715c2:3281 {viewBox=0 0 340 172}",
        "r:11:73c4050f",
        "t: [hidden]",
      ],
    ],
    [
      "depth 4.369606201159055, side range 8.719999999999999, live range 7, the transducer Other",
      {
        first: "other",
        over: { dep: "4.369606201159055", ssr: "8.719999999999999", atr: "7" },
      },
      "4.369606201159055/10/1049/94 d427a1f6",
      "9371:451a42e0",
      [
        "h:53e1b889:10946",
        "r:11:cbd11d48",
        "h:6b32eeef:4531 {viewBox=0 0 340 121}",
        "r:11:21b7d8ce",
        "h:13a1edcc:3914 {viewBox=0 0 340 140}",
        "r:11:4d092784",
        "t: [hidden]",
      ],
    ],
    [
      "depth 0.21, side range 2.097392568590434, live range 2.6, live ActiveTarget 2 XL, some beams ticked",
      {
        live: "at2xl",
        over: { dep: "0.21", ssr: "2.097392568590434", atr: "2.6" },
        behind: only("side0", "side1", "side2", "cone1", "down1", "live", "livew"),
      },
      "0.21/4/727/51 457233f1",
      "6407:e6059384",
      [
        "h:603fb8d5:9022",
        "r:6:ae193293",
        "h:102ff37e:2910 {viewBox=0 0 340 55}",
        "r:6:940f670e",
        "h:2a8cf2a2:2445 {viewBox=0 0 340 70}",
        "r:6:6337eb45",
        "t: [hidden]",
      ],
    ],
    [
      "depth 113.49802876796838",
      { over: { dep: "113.49802876796838" } },
      "113.49802876796838/75/520/85 32a191c8",
      "5089:f21eeda0",
      [
        "h:77071c64:1620",
        "r:11:7c26aabb",
        "h:54d1fa03:6993 {viewBox=0 0 340 262}",
        "r:11:86972082",
        "h:d2fd8de6:3188 {viewBox=0 0 340 262}",
        "r:11:497bde81",
        "t: [hidden]",
      ],
    ],
    [
      "depth 1.02791982980571, hb_xnt9hw150, live ml2",
      { first: "hb_xnt9hw150", live: "ml2", over: { dep: "1.02791982980571" } },
      "1.02791982980571/33/1121/94 ccf8c2cc",
      "9978:787ec435",
      [
        "h:dd75bb98:12712",
        "r:10:59c69da2",
        "h:0ef4da4c:3993 {viewBox=0 0 340 73}",
        "r:10:f60add70",
        "h:dad3de05:3464 {viewBox=0 0 340 48}",
        "r:10:12e34eaf",
        "t: [hidden]",
      ],
    ],
  ];

  it.each(rows)("%s", (label, spec, scene, log, views) => {
    expectSection(label, spec, scene, log, views);
  });
});
