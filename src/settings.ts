/**
 * Settings (docs/SPEC.md 2.2): the text of a field as a number, the fields of
 * Settings as a typed `Settings`, which sonars the boat has, and the messages
 * of Settings and of the equipment. Nothing here finds an element: a function
 * takes the values of the fields it reads (`RawFields`, by field id) and
 * returns what it writes, as a `SectionView` by element id. Two things the
 * earlier page writes to elements it finds by attribute stay with the shell,
 * which asks this module what to write: the mark on the source line of a
 * changed angle (`isModified`) and the hiding of an element that is marked
 * with sonars (`hiddenFor`).
 */

import { ownEntry } from "./own";
import type {
  ConeSetting,
  DataPointId,
  ElementPatch,
  Equipment,
  LiveData,
  Preset,
  RawFields,
  SectionView,
  Settings,
  SettingsMessages,
} from "./types";
import { METRES_PER_FOOT, MS_PER_MPH } from "./units";

/**
 * The elements the views of this module write, by id. The four `a…-err`
 * elements are made by the script, inside the angle cards that
 * `transducers.ts` writes.
 */
export const KEYS = [
  "dep-err",
  "sog-err",
  "ssr-err",
  "atr-err",
  "zt-err",
  "a2d-err",
  "ads-err",
  "ass-err",
  "aat-err",
  "mnt-err",
  "sec-cmp",
  "eq-err",
] as const;

/** The value of the field `sogu` for a speed in knots; `mph` is miles per hour and any other value is km/h. */
export const KNOTS = "kn";

/** The value of the field `sogu` for a speed in miles per hour. */
export const MILES_PER_HOUR = "mph";

/** Metres in a nautical mile and seconds in an hour, which turn knots into metres a second. */
const METRES_PER_NAUTICAL_MILE = 1852;
const SECONDS_PER_HOUR = 3600;

/** The km/h that are one metre a second. */
const KMH_PER_METRE_A_SECOND = 3.6;

/**
 * The greatest depth or range the page accepts, in metres (docs/SPEC.md 3.1,
 * decision of 2026-12-02). Every picture writes a mark for each step out to a
 * depth or a range, so without an upper limit a typed value decides how many
 * marks the page writes, or whether the loop ends at all.
 */
export const MAX_LENGTH = 12000;

/**
 * The least depth or range the page accepts, in metres: 1 micrometre (docs/SPEC.md 2.4,
 * decision of 2026-12-06). A depth or a range of 1e-320 or less is a number the machine
 * can hardly hold, and the pictures divide by it; below this the field has its message.
 */
export const MIN_LENGTH = 0.000001;

/**
 * The least angle, in degrees, of a cone angle, a fan angle, a fan thickness and
 * the width and thickness of the live sonar fan: 0.1°, under the smallest figure
 * a manufacturer publishes (docs/SPEC.md 2.4, decision of 2026-12-06). The
 * upper edge of side imaging and the mount angles may still be 0.
 */
export const MIN_ANGLE = 0.1;

/** The greatest speed the page accepts, in knots, in whichever unit the field is set to. */
export const MAX_SPEED_KN = 200;

/** `MAX_SPEED_KN` in metres a second, and how much more than it a speed typed in another unit may come to by rounding. */
const MAX_SPEED_MS = (MAX_SPEED_KN * METRES_PER_NAUTICAL_MILE) / SECONDS_PER_HOUR;
const SPEED_SLACK = 1e-9;

/** The value of the field `at-n` for two live sonar transducers. */
const TWO_TRANSDUCERS = "2";

/** The limits of the checks of the angles, in degrees. An angle that must be over 0 must be at least `MIN_ANGLE`. */
const LIMITS = {
  /** A 2D cone angle stays under this. */
  cone: 120,
  /** A down imaging fan stays under this. */
  down: 150,
  /** A fan thickness, of down or side imaging, stays under this. */
  thickness: 30,
  /** Straight down: the upper edge plus the widest side fan reaches this at most, which also keeps each fan under it. */
  straightDown: 90,
  /** The live sonar fan is this wide at most. */
  liveWidth: 180,
  /** The live sonar slice stays under this. */
  liveThickness: 90,
  /** A mount angle of the live sonar: the flat one stays under this, the forward one reaches it at most. */
  mount: 90,
} as const;

/** The text of a provider-sourced field that has no live value. */
export const NO_DATA = "No data";

/** The text of a live speed of exactly 0, which the model cannot use (`sog` must be greater than 0). */
export const SPEED_IS_ZERO = "Speed is 0.";

/** How a data point is read now, as far as `checkSettings` needs: typed, live from a provider, or a provider without a live value. */
export type SourceState = "settings" | "live" | "nodata";

/** The state of the source of each of the two data points, as the sections read it. */
export type SourceStates = Readonly<Record<DataPointId, SourceState>>;

/**
 * What a section says of a depth or a speed that fails when its source is a provider, in place of
 * its "... in Settings" wording: "No data" for a field without a live value, "Speed is 0." for a
 * live speed of exactly 0 (`sog` is the speed in metres a second), and nothing for a typed field,
 * which keeps today's text, or when no sources are given.
 */
export function providerFault(
  sources: SourceStates | undefined,
  id: DataPointId,
  sog: number,
): string | undefined {
  const state = sources?.[id];
  if (state === "nodata") return NO_DATA;
  if (state === "live" && id === "sog" && sog === 0) return SPEED_IS_ZERO;
  return undefined;
}

/**
 * The message of each check of Settings, word for word as the earlier page has
 * it when `unit` is `m`, except `ass`, `aat` and `mnt`, which name every
 * condition of their check and agree with it at the end values (decision of
 * 2026-12-02); the unit of length is the one that is given.
 */
const messages = (unit: string): SettingsMessages => ({
  dep: `Enter a depth greater than 0 ${unit}.`,
  sog: "Enter a speed greater than 0.",
  ssr: `Enter a range greater than 0 ${unit}.`,
  atr: `Enter a range greater than 0 ${unit}.`,
  zt: `Enter 0 ${unit} or more.`,
  a2d: "Cone angles must be from 0.1° to under 120°.",
  ads: "Fan angles must be from 0.1° to under 150°, the thickness from 0.1° to under 30°.",
  ass: "Each fan must be 0.1° or more, the upper edge 0° or more, the upper edge plus the widest fan within 90° (straight down), and the thickness from 0.1° to under 30°.",
  aat: "Fan width from 0.1° to 180°, slice thickness from 0.1° to under 90°.",
  mnt: "The forward fan center must be from 0° to 90° below horizontal, the flat beam center from 0° to under 90°.",
});

/** The message of the equipment when no sonar is ticked. */
const NO_SONAR = "Tick at least one sonar to see its sections.";

/**
 * What a field's text must look like to be a number (docs/SPEC.md 3.1, "Input
 * parsing"): digits, one optional minus sign in front, and one decimal point
 * or comma that has a digit before it or after it. A leading zero is allowed
 * (`007`, `0,5`); a minus, a point or a comma alone is no number.
 */
const PLAIN_DECIMAL = /^-?(\d+[.,]?\d*|[.,]\d+)$/;

/** The true minus sign, which sv-SE prints before a negative number. */
const TRUE_MINUS = "−";

/**
 * The text of a field as a number (`num`, line 11; docs/SPEC.md 3.1, "Input
 * parsing"): the text is trimmed and must be a plain decimal (`PLAIN_DECIMAL`);
 * its comma, if any, is the decimal point. The true minus sign (U+2212), which
 * sv-SE prints, counts as the minus sign when it is the first character of the
 * trimmed text and nowhere else. Anything else (`0x10`, `0b11`,
 * `0o17`, `1e3`, `+1`, text, an empty text) gives NaN, and so does a result
 * that is not finite, which is a value whose size is about 1.8e308 or more,
 * whatever its sign. Counting the digits before the point, without leading
 * zeros: 308 or fewer are always finite, 309 are finite up to about 1.8e308,
 * and 310 or more are not. `undefined` is a field that is not on the page, which gives NaN.
 */
export function num(value: string | undefined): number {
  if (value === undefined) return Number.NaN;
  const trimmed = value.trim();
  const text = trimmed.startsWith(TRUE_MINUS) ? `-${trimmed.slice(1)}` : trimmed;
  if (!PLAIN_DECIMAL.test(text)) return Number.NaN;
  const v = Number(text.replace(",", "."));
  return Number.isFinite(v) ? v : Number.NaN;
}

/**
 * The text of a field, or undefined for a field that is not there. A tick box
 * has no text: where the earlier page reads a number from one it gets the
 * text "on", which is no number either.
 */
function textOf(raw: RawFields, id: string): string | undefined {
  const value = raw[id];
  return typeof value === "string" ? value : undefined;
}

/**
 * Which sonars the boat has (`EQ`, lines 236 to 239). Reads the tick boxes
 * `eq-ss`, `eq-2d`, `eq-ds` and `eq-at` and the field `at-n`; `live` is the
 * chosen live sonar (`livePreset()` of `transducers.ts`). The earlier page
 * always has these fields; one that `raw` does not have is read as not ticked,
 * and as one transducer.
 */
export function equipment(raw: RawFields, live: Pick<LiveData, "dual">): Equipment {
  const ticked = (id: string): boolean => raw[id] === true;
  const at = ticked("eq-at");
  const dual = at && live.dual;
  return {
    ss: ticked("eq-ss"),
    "2d": ticked("eq-2d"),
    ds: ticked("eq-ds"),
    at,
    dual,
    atw: dual && raw["at-n"] === TWO_TRANSDUCERS,
  };
}

/** A speed in metres a second as a number of the unit `sogu` names: the way back of `parseSettings`'s `ms`. */
export function speedFromMs(ms: number, sogu: string): number {
  if (sogu === KNOTS) return (ms * SECONDS_PER_HOUR) / METRES_PER_NAUTICAL_MILE;
  if (sogu === MILES_PER_HOUR) return ms / MS_PER_MPH;
  return ms * KMH_PER_METRE_A_SECOND;
}

/** How a speed in the unit `sogu` names is written after its number: `kn`, `mph`, or `km/h` for any other unit. */
export function speedLabel(sogu: string): string {
  if (sogu === KNOTS) return "kn";
  return sogu === MILES_PER_HOUR ? "mph" : "km/h";
}

/** A speed in the unit `sogu` names, in metres a second: knots, miles per hour, or km/h for any other unit. */
export function metresASecond(sog: number, sogu: string): number {
  if (sogu === KNOTS) return (sog * METRES_PER_NAUTICAL_MILE) / SECONDS_PER_HOUR;
  if (sogu === MILES_PER_HOUR) return sog * MS_PER_MPH;
  return sog / KMH_PER_METRE_A_SECOND;
}

/**
 * The depth and range limit as the page words it in a message: `12,000 m`, or
 * `39,370 ft` (whole feet, rounded down, so that the figure named is accepted)
 * for the unit `ft`. The digits are grouped with commas in every locale, as the
 * other messages are English.
 */
export function lengthLimit(unit: string): string {
  const shown = unit === "ft" ? Math.floor(MAX_LENGTH / METRES_PER_FOOT) : MAX_LENGTH;
  return `${shown.toLocaleString("en-US")} ${unit}`;
}

/**
 * The depth and range minimum as the page words it in a message: `0.000001 m`, or
 * `0.0000033 ft` (to a tenth of a millionth, rounded up, so that the figure named is
 * accepted) for the unit `ft`.
 */
export function lengthMinimum(unit: string): string {
  const shown =
    unit === "ft" ? (Math.ceil((MIN_LENGTH / METRES_PER_FOOT) * 1e7) / 1e7).toFixed(7) : "0.000001";
  return `${shown} ${unit}`;
}

/**
 * The speed limit as the page words it in a message, in the unit `sogu` names:
 * `200 kn`, `370.4 km/h` or `230.1 mph` (to a tenth, rounded down).
 */
export function speedLimit(sogu: string): string {
  const shown =
    sogu === KNOTS ? MAX_SPEED_KN : Math.floor(speedFromMs(MAX_SPEED_MS, sogu) * 10 + 1e-9) / 10;
  return `${shown} ${speedLabel(sogu)}`;
}

/** Whether a speed, as `parseSettings` gives it in `ms`, is at most `MAX_SPEED_KN` knots; false for NaN. */
export function speedWithinLimit(a: Pick<Settings, "ms">): boolean {
  return a.ms <= MAX_SPEED_MS + SPEED_SLACK;
}

/**
 * The fields of Settings as numbers (`A`, lines 240 to 248). Reads the twelve
 * number fields `dep`, `sog`, `ssr`, `atr`, `zt`, `dst`, `sso`, `sst`, `atw`,
 * `att`, `atsb` and `atfa`, the unit `sogu`, and one field `cone<i>`,
 * `down<i>` or `side<i>` for each frequency of `preset`, which is the
 * transducer the page calculates with (`combined()` of `transducers.ts`).
 * Nothing is checked here: a field without a number gives NaN. The earlier
 * page always has the unit field; without it in `raw` the unit is empty, which
 * is km/h.
 */
export function parseSettings(raw: RawFields, preset: Preset): Settings {
  const n = (id: string): number => num(textOf(raw, id));
  const sog = n("sog");
  const sogu = textOf(raw, "sogu") ?? "";
  const side = preset.side.map(
    (c, i): ConeSetting => ({ f: c.f, r: c.r, a: n(`side${i}`), def: c.a }),
  );
  return {
    dep: n("dep"),
    sog,
    ssr: n("ssr"),
    atr: n("atr"),
    zt: n("zt"),
    dst: n("dst"),
    sso: n("sso"),
    sst: n("sst"),
    atw: n("atw"),
    att: n("att"),
    atsb: n("atsb"),
    atfa: n("atfa"),
    sogu,
    ms: metresASecond(sog, sogu),
    cone: preset.cone.map(
      (c, i): ConeSetting => ({ f: c.f, n: c.n, r: c.r, a: n(`cone${i}`), def: c.a }),
    ),
    down: preset.down.map((c, i): ConeSetting => ({ f: c.f, r: c.r, a: n(`down${i}`), def: c.a })),
    side,
    swmax: Math.max(...side.map((c) => c.a)),
  };
}

/** Whether the angle `v` is `MIN_ANGLE` or more and under `hi`; false for NaN. */
const within = (v: number, hi: number): boolean => v >= MIN_ANGLE && v < hi;

/** Whether every angle of a list is `MIN_ANGLE` or more and under `hi`. */
const allWithin = (list: readonly ConeSetting[], hi: number): boolean =>
  list.every((c) => within(c.a, hi));

/**
 * Whether the angles of side imaging are accepted (the angles part of `ass`):
 * every fan `MIN_ANGLE` or more, the upper edge 0 or more, and the edge plus the widest
 * fan within straight down. The sum alone limits a fan from above, since the
 * edge is not negative, so a fan is never over 90.
 */
export function sideAnglesFit(a: Pick<Settings, "side" | "sso" | "swmax">): boolean {
  return (
    a.side.every((c) => c.a >= MIN_ANGLE) && a.sso >= 0 && a.sso + a.swmax <= LIMITS.straightDown
  );
}

/**
 * The message of each check of Settings (`checkSettings`, lines 249 to 263):
 * empty where the check passes. The depth and the speed are always checked,
 * the others only when their sonar is ticked. Reads of `a` the numbers of the
 * twelve number fields, the three lists and `swmax`, and of `eq` the flags
 * `ss`, `2d`, `ds` and `at`. `sources` (docs/design/live-data-providers.md 3.3) says
 * which of the depth and the speed come from a provider: the message of a
 * failing `nodata` field is `No data`, and a `live` speed of 0 gives `Speed is 0.`;
 * a typed field keeps its message.
 */
export function checkSettings(
  a: Settings,
  eq: Equipment,
  unit = "m",
  sources?: SourceStates,
): SettingsMessages {
  const text = messages(unit);
  const said = (passes: boolean, key: keyof SettingsMessages): string => (passes ? "" : text[key]);
  const limit = lengthLimit(unit);
  const least = lengthMinimum(unit);
  /** A depth or a range: the message of its key where `fits` fails, the one for the limit where it is over the limit, else none. */
  const length = (
    v: number,
    fits: boolean,
    key: "dep" | "ssr" | "atr" | "zt",
    high: string,
    low = "",
  ): string => {
    if (!fits) return text[key];
    if (low !== "" && v < MIN_LENGTH) return low;
    return v > MAX_LENGTH ? high : "";
  };
  /** The message of a provider-sourced field: No data where it fails, and `Speed is 0.` for a live speed of 0. */
  const fromProvider = (id: DataPointId, message: string): string => {
    const state = sources?.[id];
    if (state === "nodata" && message !== "") return NO_DATA;
    if (state === "live" && id === "sog" && a.sog === 0) return SPEED_IS_ZERO;
    return message;
  };
  return {
    dep: fromProvider(
      "depth",
      length(
        a.dep,
        a.dep > 0,
        "dep",
        `Enter a depth of ${limit} or less.`,
        `Enter a depth of ${least} or more.`,
      ),
    ),
    sog: fromProvider(
      "sog",
      !(a.sog > 0)
        ? text.sog
        : speedWithinLimit(a)
          ? ""
          : `Enter a speed of ${speedLimit(a.sogu)} or less.`,
    ),
    ssr: eq.ss
      ? length(
          a.ssr,
          a.ssr > 0,
          "ssr",
          `Enter a range of ${limit} or less.`,
          `Enter a range of ${least} or more.`,
        )
      : "",
    atr: eq.at
      ? length(
          a.atr,
          a.atr > 0,
          "atr",
          `Enter a range of ${limit} or less.`,
          `Enter a range of ${least} or more.`,
        )
      : "",
    zt: eq.at ? length(a.zt, a.zt >= 0, "zt", `Enter ${limit} or less.`) : "",
    a2d: said(!eq["2d"] || allWithin(a.cone, LIMITS.cone), "a2d"),
    ads: said(!eq.ds || (allWithin(a.down, LIMITS.down) && within(a.dst, LIMITS.thickness)), "ads"),
    ass: said(!eq.ss || (sideAnglesFit(a) && within(a.sst, LIMITS.thickness)), "ass"),
    aat: said(
      !eq.at ||
        (a.atw >= MIN_ANGLE && a.atw <= LIMITS.liveWidth && within(a.att, LIMITS.liveThickness)),
      "aat",
    ),
    mnt: said(
      !eq.at || (a.atsb >= 0 && a.atsb < LIMITS.mount && a.atfa >= 0 && a.atfa <= LIMITS.mount),
      "mnt",
    ),
  };
}

/** A message in its element, which is hidden when there is none (`showErr`, line 12). */
function shownIn(message: string): ElementPatch {
  return { text: message, hidden: message === "" };
}

/**
 * Where the messages of Settings go (`checkSettings`, line 264): each to the
 * element named after its check, `<check>-err`. `messages` is
 * `checkSettings()`.
 */
export function settingsView(messages: SettingsMessages): SectionView {
  const view: Record<string, ElementPatch> = {};
  for (const [check, message] of Object.entries(messages)) view[`${check}-err`] = shownIn(message);
  return view;
}

/**
 * Whether the source line of an angle is marked as changed (`checkSettings`,
 * line 265): the field's number is not the preset's. `value` is the text of
 * the angle's field, `def` its `data-def` attribute (`null`: it has none). The
 * shell sets the class `mod` on each `[data-src]` element whose field is on
 * the page. A field without a number is marked.
 */
export function isModified(value: string, def: string | null): boolean {
  return num(value) !== Number(def);
}

/**
 * Whether an element that is marked with sonars is hidden (`applyEq`, line
 * 269): it is shown when one of them is ticked. `tokens` is its `data-eq`
 * attribute, the keys of `Equipment` separated by spaces; a token that is none
 * of them, a name every object has (`constructor`) included, counts as no sonar.
 * The shell writes it to each `[data-eq]` element.
 */
export function hiddenFor(eq: Equipment, tokens: string): boolean {
  const flags: Readonly<Record<string, boolean>> = { ...eq };
  return !tokens.split(" ").some((token) => ownEntry(flags, token));
}

/**
 * With and without a sonar (`applyEq`, lines 270 to 272): All beams compared
 * is hidden, and the equipment says so, when no sonar is ticked. Reads
 * `eq.ss`, `eq["2d"]`, `eq.ds` and `eq.at`.
 */
export function equipmentView(eq: Equipment): SectionView {
  const hasSonar = eq.ss || eq["2d"] || eq.ds || eq.at;
  return {
    "sec-cmp": { hidden: !hasSonar },
    "eq-err": shownIn(hasSonar ? "" : NO_SONAR),
  };
}
