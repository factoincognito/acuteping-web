/**
 * ActiveTarget (docs/SPEC.md 2.2): the earlier page's lines 756 to 972. What
 * the section writes at once is a `SectionView` by element id
 * (`activeTargetView`); what it draws on its four simulated screens goes
 * through an injected `Surface`, one painter for each canvas (`paintForward`,
 * `paintDown`, `paintFlat`, `paintWide`); and the picture of each beam, which
 * the earlier page draws a moment later (`BEAM_DELAY_MS`), has a painter
 * (`paintBeam`) and a view of the line under it (`beamView`). Nothing here
 * finds an element, reads a field or a style, or keeps a timer: the section's
 * own fields and the style are given, and the timer is the shell's.
 */
import { hash, mapLive, parseColour } from "./colour";
import { isWholeCircle, passesDown, sliceFootprint } from "./footprint";
import {
  blankView,
  deg,
  type Mark,
  marks,
  NO_VALUE,
  rad,
  type Span,
  spansApart,
  textWidth,
  thinStep,
} from "./format";
import { checkSettings, providerFault, type SourceStates } from "./settings";
import type {
  BeamMode,
  Ctx2D,
  ElementPatch,
  Equipment,
  Formatter,
  Names,
  Rgb,
  SectionLocal,
  SectionView,
  Settings,
  Surface,
  Theme,
} from "./types";

/**
 * The elements the views write, by id: the eighteen of `activeTargetView`,
 * then the line under each beam, which `beamView` writes.
 */
export const KEYS = [
  "at-serr",
  "slice-table",
  "slice-svg",
  "pos-err",
  "edge-err",
  "f-in",
  "f-x",
  "f-z",
  "dn-in",
  "dn-y",
  "dn-z",
  "sc-err",
  "sc-b1",
  "sc-b2",
  "sc-z",
  "sc-x",
  "sc-f",
  "sc-fw",
  "bvF-t",
  "bvD-t",
  "bvS-t",
  "bvW-t",
] as const;

/** The canvas `paintForward` draws on, by id. */
export const CANVAS_FORWARD = "scrF";

/** The canvas `paintDown` draws on, by id. */
export const CANVAS_DOWN = "scrD";

/** The canvas `paintFlat` draws on, by id. */
export const CANVAS_FLAT = "scrS";

/** The canvas `paintWide` draws on, by id. */
export const CANVAS_WIDE = "scrW";

/** The modes whose beam is drawn, in the order the earlier page draws them (line 915). */
export const BEAM_MODES: readonly BeamMode[] = ["F", "D", "S", "W"];

/** The canvas `paintBeam` draws each mode's beam on, by id. */
export const BEAM_CANVAS: Readonly<Record<BeamMode, string>> = {
  F: "bvF",
  D: "bvD",
  S: "bvS",
  W: "bvW",
};

/** The element `beamView` writes the line under each mode's beam to, by id. */
const BEAM_LINE: Readonly<Record<BeamMode, string>> = {
  F: "bvF-t",
  D: "bvD-t",
  S: "bvS-t",
  W: "bvW-t",
};

/**
 * The milliseconds the earlier page waits after it has rendered the section
 * before it draws the beams (lines 914 and 915). A render that gets past the
 * check of Settings starts the wait again, and the beams drawn at its end are
 * those of the settings of that render. A render that stops at the message of
 * Settings (line 920) returns before the timer is touched: the beams of an
 * earlier render are still drawn when its wait ends, from the settings it
 * captured, while the message is showing. The page does not do that: the shell
 * keeps the timer and the input the beams are drawn from, clears the timer for
 * a stopped render, and at once calls the painters of the beams, which clear
 * their canvas while a check of Settings stops the section (the depth, or the
 * range, transducer depth, angles or mount angles of the live sonar).
 */
export const BEAM_DELAY_MS = 120;

/** The section's own number fields: the fish ahead, its depth, its distance to the side, and the screen distance. */
const FIELD_AHEAD = "fx";
const FIELD_DEPTH = "fz";
const FIELD_SIDE = "fy";
const FIELD_SCREEN = "sr";

/** The custom properties that name the font of the page's figures and of its text. */
const FONT_DATA = "--font-data";
const FONT_BODY = "--font-body";

/** The custom properties a beam's picture takes its colours from. */
const STYLE = {
  background: "--surface",
  line: "--muted",
  water: "--water",
  mark: "--fg",
  bottom: "--accent",
  beam: "--c2d",
} as const;

/** The messages of the section that name no value, word for word as the earlier page has them. */
const textsOf = (unit: string) =>
  ({
    ahead: `Enter a distance ahead of 0 ${unit} or more.`,
    side: `Enter a side distance of 0 ${unit} or more.`,
    screen: `Enter a screen distance greater than 0 ${unit}.`,
    fishFirst: "Fix the fish above first.",
  }) as const;

/**
 * The distances of the table of the slice, the last one the reach of the
 * picture, and the distances the picture marks, in the unit of the page:
 * metres, or feet that are whole tens and fifteens.
 */
const SLICE_SCALES = {
  metric: { distances: [5, 10, 20, 30, 45], reach: 45, marks: [10, 20, 30] },
  imperial: { distances: [15, 30, 60, 100, 150], reach: 150, marks: [30, 60, 100] },
} as const;

/**
 * The marks of a picture's distance scale, in the unit of the page: a picture
 * that reaches up to the first number of a pair has a mark every second
 * number, and a picture that reaches further has a mark every `beyond`.
 */
const MARK_SCALES = {
  metric: {
    steps: [
      [20, 5],
      [50, 10],
    ],
    beyond: 20,
  },
  imperial: {
    steps: [
      [65, 20],
      [165, 50],
    ],
    beyond: 100,
  },
} as const;

/** The colours of the four screens' lines and labels, which are the same in light and dark. */
const SCREEN = {
  outside: [8, 6, 4],
  ring: "rgba(255,255,255,0.18)",
  labelUnder: "rgba(0,0,0,0.65)",
  text: "#ffffff",
} as const;

/**
 * `Math`, looked up once. The loops over the pixels of a picture call it
 * millions of times, and where the tests run a look-up of the global costs
 * more than the call. Each function is still read from it when it is called.
 */
const M = Math;

/** The results of the fish in Forward and Down, and those of the flat mode that a wrong value blanks. */
const FISH_RESULTS = ["f-in", "f-x", "f-z", "dn-in", "dn-y", "dn-z"] as const;
const FLAT_RESULTS = ["sc-z", "sc-x", "sc-f", "sc-fw"] as const;

/**
 * What the view reads of a section's input (the `ViewInput` of docs/SPEC.md
 * 3.2, which has these five under the same names).
 */
interface ActiveTargetInput {
  readonly settings: Settings;
  readonly eq: Equipment;
  readonly names: Pick<Names, "live" | "flat">;
  readonly local: SectionLocal;
  readonly fmt: Formatter;
  /** The state of the source of the depth and the speed: a provider says No data where a typed field says what to fix. */
  readonly sources?: SourceStates;
}

/** What a screen's painter reads of a section's input: as the view, with the style, and of the names the flat mode's and the wide transducer's. */
interface ScreenInput extends Omit<ActiveTargetInput, "names"> {
  readonly names: Pick<Names, "flat" | "wide">;
  readonly theme: Theme;
}

/** What the view of a beam's line reads of a section's input. */
interface BeamInput {
  readonly settings: Settings;
  readonly eq: Equipment;
  readonly fmt: Formatter;
}

/** What a beam's painter reads of a section's input. */
interface BeamPaintInput {
  readonly settings: Settings;
  readonly eq: Equipment;
  readonly theme: Theme;
  readonly fmt: Formatter;
}

/** A number field of the section's own; a field that is not given, or given as a text, is no number. */
function localNumber(local: SectionLocal, id: string): number {
  const value = local[id];
  return typeof value === "number" ? value : Number.NaN;
}

/** A message in its element, which is hidden when there is none (`showErr`, line 12). */
function shownIn(message: string): ElementPatch {
  return { text: message, hidden: message === "" };
}

/** Which check of Settings stops the section: the depth, the range, the transducer's depth, the angles, the mount angles, or none. */
type Fault = "" | "dep" | "atr" | "zt" | "aat" | "mnt";

/**
 * The check of Settings that stops the section (`renderAT`, line 918): the
 * first of the five that fails. The four of the live sonar are not checked
 * when it is not ticked, as Settings does not check them.
 */
function faultOf(a: Settings, eq: Equipment): Fault {
  const E = checkSettings(a, eq);
  if (E.dep) return "dep";
  if (E.atr) return "atr";
  if (E.zt) return "zt";
  if (E.aat) return "aat";
  return E.mnt ? "mnt" : "";
}

/**
 * Whether a check of Settings stops the section, for a painter. While one
 * fails (the depth, or the live sonar's range, transducer depth, angles or
 * mount angles), the canvas is cleared, so that nothing from an earlier
 * setting stands beside the message.
 */
function stopped(surface: Surface, a: Settings, eq: Equipment): boolean {
  const fault = faultOf(a, eq);
  if (fault !== "") surface.ctx.clearRect(0, 0, surface.width, surface.height);
  return fault !== "";
}

/** The live sonar as the section calculates with it (`renderAT`, lines 921 and 926). */
interface Slice {
  /** The width of the fan, in degrees. */
  readonly fw: number;
  /** The thickness of the slice, in degrees. */
  readonly t: number;
  /** The depth of the transducer, in metres below the surface. */
  readonly zt: number;
  /** The depth of the bottom, in metres below the surface. */
  readonly d: number;
  /** The centre of the flat mode's beam, in degrees below horizontal. */
  readonly sb: number;
  /** The range, in metres. */
  readonly R: number;
}

const sliceOf = (a: Settings): Slice => ({
  fw: a.atw,
  t: a.att,
  zt: a.zt,
  d: a.dep + a.zt,
  sb: a.atsb,
  R: a.atr,
});

/**
 * What is wrong with the fish: its distance ahead, its depth, its distance to
 * the side, that it is beyond the range, that it would be drawn below the
 * bottom, or nothing.
 */
type FishFault = "" | "ahead" | "depth" | "side" | "range" | "drawn";

/** The fish, as its three fields give it. */
interface Fish {
  /** Its distance ahead of the transducer, in metres. */
  readonly fx: number;
  /** Its depth, in metres below the surface. */
  readonly fz: number;
  /** Its distance to the side of the aim line, in metres. */
  readonly fy: number;
  readonly fault: FishFault;
}

/**
 * The fish (`renderAT`, lines 923 and 924): reads the fields `fx`, `fz` and
 * `fy`. A distance to the side is 0 or more; one under 0 is refused, not taken
 * as its absolute value (decision of 2026-12-02). The fish must lie within the
 * range, its distance from the transducer being that of the three fields, and
 * where a view draws it deeper than it is (`forwardOf`, `downOf`) that depth
 * must stay above the bottom. The first of its checks that fails is its fault.
 */
function fishOf(local: SectionLocal, s: Slice): Fish {
  const fx = localNumber(local, FIELD_AHEAD);
  const fz = localNumber(local, FIELD_DEPTH);
  const fy = localNumber(local, FIELD_SIDE);
  let fault: FishFault = "";
  if (!(fx >= 0)) fault = "ahead";
  else if (!(fz > s.zt && fz < s.d)) fault = "depth";
  else if (!(fy >= 0)) fault = "side";
  else if (!(Math.hypot(fx, fy, fz - s.zt) <= s.R)) fault = "range";
  else if (drawnBelowBottom({ fx, fz, fy, fault }, s)) fault = "drawn";
  return { fx, fz, fy, fault };
}

/**
 * Whether a view that shows the fish draws it at a depth that is not above the
 * bottom: Forward where the fish is in the slice, Down where it is inside. The
 * views draw a fish off their plane farther from the transducer than it is, so
 * deeper than it is; a fish outside both views is not drawn at all.
 */
function drawnBelowBottom(fish: Fish, s: Slice): boolean {
  const fwd = forwardOf(fish, s);
  const down = downOf(fish, s);
  return (fwd.inFan && !(fwd.dz < s.d)) || (down.inside && !(down.dz < s.d));
}

/** The fish in the Forward view (`renderAT`, lines 929 to 935). */
interface ForwardFish {
  /** How far off the centre of the slice it is, in degrees. */
  readonly phi: number;
  /** Whether it is within the slice's thickness. */
  readonly inFan: boolean;
  /** Whether the screen shows it. */
  readonly inside: boolean;
  /** Where it is drawn: ahead of the transducer and below the surface, in metres. */
  readonly dx: number;
  readonly dz: number;
}

function forwardOf(fish: Fish, s: Slice): ForwardFish {
  const zr = fish.fz - s.zt;
  const rho = Math.hypot(fish.fx, zr);
  const phi = deg(Math.atan2(fish.fy, rho));
  const k = Math.hypot(rho, fish.fy) / rho;
  const inFan = phi <= s.t / 2;
  const inside = inFan && Math.abs(deg(Math.atan2(fish.fx, zr)) - 45) <= 45 + 1e-9;
  return { phi, inFan, inside, dx: fish.fx * k, dz: s.zt + zr * k };
}

/** The fish in the Down view (`renderAT`, lines 936 to 941). */
interface DownFish {
  /** How far off the centre of the slice it is, in degrees. */
  readonly phi: number;
  /** Whether the screen shows it: it is within the slice's thickness and the fan's width. */
  readonly inside: boolean;
  /** Where it is drawn: to the side of the transducer and below the surface, in metres. */
  readonly dy: number;
  readonly dz: number;
}

function downOf(fish: Fish, s: Slice): DownFish {
  const zr = fish.fz - s.zt;
  const rho = Math.hypot(fish.fy, zr);
  const phi = deg(Math.atan2(fish.fx, rho));
  const k = Math.hypot(rho, fish.fx) / rho;
  const inside = phi <= s.t / 2 && deg(Math.atan2(fish.fy, zr)) <= s.fw / 2;
  return { phi, inside, dy: fish.fy * k, dz: s.zt + zr * k };
}

/** Where the flat mode's slice meets the bottom (`renderAT`, lines 947 and 948). */
interface Reach {
  /** The depth under the transducer as the section has it: the bottom's depth less the transducer's. */
  readonly H: number;
  /** The upper and the lower edge of the slice, in radians below horizontal; the lower edge is at most straight down. */
  readonly up: number;
  readonly dn: number;
  /** The distance on the screen from which the slice touches the bottom, in metres; Infinity for never. */
  readonly b1: number;
  /** The distance from which the whole slice is on the bottom, in metres; Infinity for never. */
  readonly b2: number;
}

function reachOf(s: Slice): Reach {
  const up = rad(s.sb - s.t / 2);
  // A slice that passes straight down shows its lower edge as straight down: past it the rays point
  // behind the boat, and the nearest and the deepest point of the bottom is straight below.
  const dn = Math.min(rad(s.sb + s.t / 2), Math.PI / 2);
  const H = s.d - s.zt;
  return {
    H,
    up,
    dn,
    b1: dn > 0 ? H / Math.sin(dn) : Number.POSITIVE_INFINITY,
    b2: up > 0 ? H / Math.sin(up) : Number.POSITIVE_INFINITY,
  };
}

/**
 * The angles below horizontal the flat mode's slice covers, as the fish result writes them. A
 * slice whose upper edge passes straight down covers up to 90 degrees ahead and, past it, down
 * to the horizontal behind the boat: the angle behind is measured from the horizontal behind,
 * so none is over 90 degrees.
 */
function covers(f: Formatter, s: Slice): string {
  const from = Math.max(s.sb - s.t / 2, 0);
  const to = s.sb + s.t / 2;
  if (!passesDown(rad(to))) return `${f.num(from, 1)}° to ${f.num(to, 1)}°`;
  return `${f.num(from, 1)}° to ${f.num(90, 1)}° ahead and ${f.num(180 - to, 1)}° to ${f.num(90, 1)}° behind`;
}

/** What stops the results of the flat mode: the screen distance, one beyond the range, the fish, or nothing. */
type FlatFault = "" | "screen" | "screenFar" | "fish";

/**
 * The check of the flat mode (`renderAT`, line 945): the screen distance first,
 * which is over 0 and at most the range `range`, then the fish.
 */
function flatFaultOf(sr: number, range: number, fish: Fish): FlatFault {
  if (!(sr > 0)) return "screen";
  if (sr > range) return "screenFar";
  return fish.fault === "" ? "" : "fish";
}

/** The fish in the flat mode's two views (`renderAT`, lines 960 to 966). */
interface FlatFish {
  /** Its distance from the transducer along the surface and in a straight line, in metres. */
  readonly hf: number;
  readonly rf: number;
  /** How far below horizontal it is, in degrees. */
  readonly el: number;
  /** Whether it is within the slice's thickness. */
  readonly elOk: boolean;
  /** Whether the flat screen shows it, and whether the wide one does. */
  readonly inside: boolean;
  readonly insideWide: boolean;
  /** Where it is drawn: to the side of the transducer and ahead of it, in metres. */
  readonly du: number;
  readonly dw: number;
}

function flatFishOf(fish: Fish, s: Slice): FlatFish {
  const zr = fish.fz - s.zt;
  const hf = Math.hypot(fish.fx, fish.fy);
  const el = deg(Math.atan2(zr, hf));
  const br = deg(Math.atan2(fish.fy, fish.fx));
  const rf = Math.hypot(hf, zr);
  const elOk = el >= s.sb - s.t / 2 && el <= s.sb + s.t / 2;
  return {
    hf,
    rf,
    el,
    elOk,
    inside: elOk && Math.abs(br) <= s.fw / 2,
    insideWide: elOk && Math.abs(br) <= Math.min(s.fw, 180),
    du: rf * Math.sin(rad(br)),
    dw: rf * Math.cos(rad(br)),
  };
}

/**
 * The table and the picture of the slice (`sliceTable`, lines 757 to 775): how
 * thick a slice of `t` degrees is at each of `SLICE_DISTANCES`, and the slice
 * seen from above out to `SLICE_REACH` metres. A slice whose far end would be
 * more than 60 pixels either side of the line is drawn narrower, by the factor
 * `sc` that brings it to 60, and the label says so (decision of 2026-12-02);
 * the earlier page called that "exaggerated", which a factor under 1 is not.
 */
function sliceView(f: Formatter, t: number): SectionView {
  const scale = SLICE_SCALES[f.system];
  const SLICE_REACH = f.metres(scale.reach);
  const thickness = (r: number): string => `${f.m(2 * f.metres(r) * Math.tan(rad(t / 2)))}`;
  let h = `<tr><th>Distance</th>${scale.distances.map((r) => `<th>${r} ${f.unit}</th>`).join("")}</tr>`;
  h += `<tr><td>Slice thickness</td>${scale.distances.map((r) => `<td class="n">${thickness(r)}</td>`).join("")}</tr>`;
  const L = 20;
  const W = 340;
  const s = (W - L - 20) / SLICE_REACH;
  const cy = 70;
  const hw = (r: number): number => r * Math.tan(rad(t / 2)) * s;
  const sc = Math.min(1, 60 / Math.max(hw(SLICE_REACH), 1));
  const far = L + SLICE_REACH * s;
  let g = "";
  g += `<polygon points="${L},${cy} ${far},${cy - hw(SLICE_REACH) * sc} ${far},${cy + hw(SLICE_REACH) * sc}" fill="var(--c2d)" fill-opacity="0.16" stroke="var(--c2d)" stroke-width="1.5"/>`;
  g += `<line x1="${L}" x2="${far}" y1="${cy}" y2="${cy}" stroke="var(--muted)" stroke-width="0.8" stroke-dasharray="3 3"/>`;
  for (const r of scale.marks) {
    const x = L + f.metres(r) * s;
    const h2 = hw(f.metres(r)) * sc;
    g += `<line x1="${x}" x2="${x}" y1="${cy - h2}" y2="${cy + h2}" stroke="var(--fg)" stroke-width="1.2"/>`;
    g += `<text x="${x}" y="${cy + 72}" text-anchor="middle" font-family="var(--font-data)" font-size="11" fill="var(--fg)">${thickness(r)}</text>`;
    g += `<text x="${x}" y="${cy + 88}" text-anchor="middle" font-family="var(--font-data)" font-size="11" fill="var(--muted)">at ${r} ${f.unit}</text>`;
  }
  g += `<circle cx="${L}" cy="${cy}" r="4" fill="var(--fg)"/>`;
  g += `<text x="${far}" y="14" text-anchor="end" font-size="11" fill="var(--muted)">${sc < 1 ? "width narrowed to fit" : "to scale"}</text>`;
  return { "slice-table": { html: h }, "slice-svg": { html: g } };
}

/**
 * The fish in Forward and in Down (`renderAT`, lines 924 to 942): whether each
 * view shows it, how far off the centre of the slice it is, and where it is
 * drawn. While the fish is wrong its message is shown and the six results are
 * a dash.
 */
function fishView(f: Formatter, s: Slice, fish: Fish): SectionView {
  const messages: Readonly<Record<FishFault, string>> = {
    "": "",
    ahead: textsOf(f.unit).ahead,
    depth: `The fish must be below the transducer (${f.m(s.zt)}) and above the bottom (${f.m(s.d)} below the surface).`,
    side: textsOf(f.unit).side,
    range: `The fish has to be within the range (${f.m(s.R)}) of the transducer.`,
    drawn: `The fish would be drawn below the bottom (${f.m(s.d)} below the surface): enter a shallower fish or a smaller distance.`,
  };
  const view: Record<string, ElementPatch> = { "pos-err": shownIn(messages[fish.fault]) };
  if (fish.fault !== "") {
    for (const key of FISH_RESULTS) view[key] = { text: NO_VALUE };
    return view;
  }
  const edge = f.num(s.t / 2, 1);
  const fwd = forwardOf(fish, s);
  view["f-in"] = {
    text: fwd.inFan
      ? `yes, ${f.num(fwd.phi, 1)}° off center`
      : `no, ${f.num(fwd.phi, 1)}° off center (edge ${edge}°)`,
  };
  view["f-x"] = {
    text: fwd.inFan ? `${f.m(fwd.dx)} (really ${f.m(fish.fx)})` : NO_VALUE,
  };
  view["f-z"] = {
    text: fwd.inFan ? `${f.m(fwd.dz)} (really ${f.m(fish.fz)})` : NO_VALUE,
  };
  const down = downOf(fish, s);
  view["dn-in"] = {
    text: down.inside
      ? `yes, ${f.num(down.phi, 1)}° off center`
      : `no, ${f.num(down.phi, 1)}° off center (edge ${edge}°)`,
  };
  view["dn-y"] = {
    text: down.inside ? `${f.m(down.dy)} (really ${f.m(fish.fy)})` : NO_VALUE,
  };
  view["dn-z"] = {
    text: down.inside ? `${f.m(down.dz)} (really ${f.m(fish.fz)})` : NO_VALUE,
  };
  return view;
}

/**
 * The flat mode (`renderAT`, lines 944 to 967): from which distance on the
 * screen its slice touches the bottom and is all bottom, which are always
 * written; and, for the screen distance of the field `sr`, at which depths and
 * how far out a mark there can be, and whether the flat and the wide view show
 * the fish. While the screen distance or the fish is wrong, the message is
 * shown and those four results are a dash. `flat` is the flat mode's name.
 */
function flatView(
  f: Formatter,
  s: Slice,
  fish: Fish,
  local: SectionLocal,
  flat: string,
): SectionView {
  const sr = localNumber(local, FIELD_SCREEN);
  const fault = flatFaultOf(sr, s.R, fish);
  const messages: Readonly<Record<FlatFault, string>> = {
    "": "",
    screen: textsOf(f.unit).screen,
    screenFar: `Enter a screen distance of ${f.m(s.R)} or less (the range).`,
    fish: textsOf(f.unit).fishFirst,
  };
  const { H, up, dn, b1, b2 } = reachOf(s);
  const view: Record<string, ElementPatch> = {
    "sc-err": shownIn(messages[fault]),
    "sc-b1": { text: Number.isFinite(b1) ? `${f.m(b1)} on screen` : "never" },
    "sc-b2": {
      text: Number.isFinite(b2)
        ? `${f.m(b2)} on screen`
        : "never, the top of the slice stays in open water",
    },
  };
  if (fault !== "") {
    for (const key of FLAT_RESULTS) view[key] = { text: NO_VALUE };
    return view;
  }
  const zA = Math.max(0, s.zt + sr * Math.sin(up));
  const zB = Math.min(s.d, s.zt + sr * Math.sin(dn));
  if (zA >= s.d) {
    view["sc-z"] = { text: "on the bottom (the slice is all bottom here)" };
    view["sc-x"] = { text: `${f.m(Math.sqrt(Math.max(sr * sr - H * H, 0)))}` };
  } else {
    view["sc-z"] = { text: `${f.len(zA)} to ${f.m(zB)} below the surface` };
    const hA = Math.sqrt(Math.max(sr * sr - (zA - s.zt) * (zA - s.zt), 0));
    const hB = Math.sqrt(Math.max(sr * sr - (zB - s.zt) * (zB - s.zt), 0));
    view["sc-x"] = { text: `${f.len(Math.min(hA, hB))} to ${f.m(Math.max(hA, hB))}` };
  }
  const m = flatFishOf(fish, s);
  view["sc-f"] = {
    text: m.inside
      ? `yes, drawn at ${f.m(m.rf)} (really ${f.m(m.hf)} away horizontally)`
      : `no, it is ${f.num(m.el, 1)}° below horizontal; the slice covers ${covers(f, s)}`,
  };
  let wide = `no, same depth limit as single ${flat}`;
  if (m.insideWide) wide = `yes, drawn at ${f.m(m.rf)}`;
  else if (m.elOk) wide = `no, outside the ${f.num(Math.min(2 * s.fw, 360), 0)}° view`;
  view["sc-fw"] = { text: wide };
  return view;
}

/**
 * What the section writes while a setting it reads fails (docs/SPEC.md 2.4:
 * the depth, and the live sonar's range, transducer depth, angles and mount
 * angles), besides its message: a dash for each result of the slice's edge, the
 * fish and the flat mode; no message of the fish or of the screen distance;
 * and the table and the picture of the slice empty. The line under each beam,
 * which `beamView` writes, has no text.
 */
const FAULT_BLANK: SectionView = blankView({
  dash: ["edge-err", ...FISH_RESULTS, "sc-b1", "sc-b2", ...FLAT_RESULTS],
  quiet: ["pos-err", "sc-err"],
  empty: ["slice-table", "slice-svg"],
});

/**
 * What the ActiveTarget section writes at once (`renderAT`, lines 917 to 967,
 * and `sliceTable`). Reads of `settings` what the checks of Settings read; of
 * `eq` the flags `ss`, `2d`, `ds` and `at`; of `names` the names `live` and
 * `flat`; of `local` the fields `fx`, `fz`, `fy` and `sr` as numbers; and
 * `fmt`.
 *
 * The message of the section is always written. While the depth of Settings
 * fails, or the range, the transducer's depth, the angles or the mount angles
 * of the live sonar fail while it is ticked, everything else is emptied
 * (`FAULT_BLANK`), so that nothing from an earlier setting stands beside the
 * message. Otherwise all eighteen elements are written, those of a wrong fish
 * or screen distance as a dash.
 */
export function activeTargetView(input: ActiveTargetInput): SectionView {
  const { settings: a, names, local, fmt: f } = input;
  const fault = faultOf(a, input.eq);
  if (fault !== "") {
    const bad = {
      dep: "depth",
      atr: "live sonar range",
      zt: "transducer depth",
      aat: `${names.live} angles`,
      mnt: `${names.live} mount angles`,
    } as const;
    const said = fault === "dep" ? providerFault(input.sources, "depth", a.ms) : undefined;
    const message = { "at-serr": shownIn(said ?? `Fix the ${bad[fault]} in Settings.`) };
    return { ...FAULT_BLANK, ...message };
  }
  const s = sliceOf(a);
  const fish = fishOf(local, s);
  return {
    "at-serr": shownIn(""),
    ...sliceView(f, s.t),
    ...fishView(f, s, fish),
    "edge-err": {
      text: `drawn ${f.num((1 / Math.cos(rad(s.t / 2)) - 1) * 100, 1)}% too far out`,
    },
    ...flatView(f, s, fish, local, names.flat),
  };
}

/** The distance between the marks of a picture that reaches `range` metres. */
function markStep(f: Formatter, range: number): number {
  const { steps, beyond } = MARK_SCALES[f.system];
  for (const [limit, step] of steps) if (range <= limit) return step;
  return beyond;
}

/**
 * A picture of echoes (`sector`, lines 776 to 784): each pixel in the colour of
 * the live sonar's palette for what `echo` gives for it, from 0 to 1, and the
 * colour of the screen's surround for an echo under 0.
 */
function sector(ctx: Ctx2D, W: number, H: number, echo: (x: number, y: number) => number): void {
  const img = ctx.createImageData(W, H);
  const p = img.data;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const I = echo(x, y);
      const o = (y * W + x) * 4;
      const c = I < 0 ? SCREEN.outside : mapLive(I);
      p[o] = c[0];
      p[o + 1] = c[1];
      p[o + 2] = c[2];
      p[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

/** Where a label stands on its point: it starts there, ends there, or is centred on it. */
type Align = "left" | "right" | "center";

/** A text on a dark plate (`label`, lines 785 to 789): the text, and the point it stands on. */
export interface Plate {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly align: Align;
}

/** The font size of the text on a plate, the plate's height and the width it adds to the text. */
const PLATE = { font: 11, above: 11, height: 15, pad: 8 } as const;

/** Where a plate lies on its canvas: the box the page draws under the text, with the text as wide as `textWidth` has it. */
export interface PlateBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** The box of a plate. */
export function plateBox(p: Plate): PlateBox {
  const w = textWidth(p.text.length, PLATE.font);
  let x = p.x - PLATE.pad / 2;
  if (p.align === "right") x = p.x - w - PLATE.pad / 2;
  else if (p.align === "center") x = p.x - w / 2 - PLATE.pad / 2;
  return { x, y: p.y - PLATE.above, w: w + PLATE.pad, h: PLATE.height };
}

/** Whether two boxes share an area; boxes that touch share none. */
function overlaps(a: PlateBox, b: PlateBox): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * Which plates of a screen stay (decision of 2026-12-02: no two labels
 * overlap). The plates are given in the order of their priority, the first
 * first; a plate stays unless it overlaps a plate that stays before it. The
 * fish's plate comes first, the bottom's next, the sides', the distances' and
 * the rings' after, so that the fish's text is always there and a plate that
 * has to go is the less important one. A plate that goes is not drawn; the
 * ring or the mark it labels is.
 */
function staying(plates: readonly (Plate | null)[]): Set<Plate> {
  const kept: Plate[] = [];
  for (const plate of plates) {
    if (plate === null) continue;
    const box = plateBox(plate);
    if (!kept.some((other) => overlaps(box, plateBox(other)))) kept.push(plate);
  }
  return new Set(kept);
}

/** A text on a dark plate (`label`, lines 785 to 789), in the font of the page's figures. */
function label(ctx: Ctx2D, font: string, plate: Plate): void {
  const { text, x, y, align } = plate;
  ctx.font = `${PLATE.font}px ${font}`;
  ctx.textAlign = align;
  const w = ctx.measureText(text).width;
  let bx = x - 4;
  if (align === "right") bx = x - w - 4;
  else if (align === "center") bx = x - w / 2 - 4;
  ctx.fillStyle = SCREEN.labelUnder;
  ctx.fillRect(bx, y - PLATE.above, w + PLATE.pad, PLATE.height);
  ctx.fillStyle = SCREEN.text;
  ctx.fillText(text, x, y);
}

const plate = (text: string, x: number, y: number, align: Align = "left"): Plate => ({
  text,
  x,
  y,
  align,
});

/** A ring of a screen, `at` metres out, with the plate of its label unless the label does not stay. */
export interface Ring {
  readonly value: number;
  readonly at: number;
  readonly plate: Plate | null;
}

/**
 * The rings of a screen with the plate of each one's label: the marks of the
 * range at the step the page has for it (`markStep`), or at a multiple of it
 * where the plates of the labels at that step would overlap (`thinStep`).
 * `spanOf` is where the plate of a label lies along the line the labels of
 * the screen stand in, `plateAt` the plate itself.
 */
function ringsOf(
  f: Formatter,
  P: Slice,
  spanOf: (at: number, text: string) => readonly [number, number],
  plateAt: (at: number, text: string) => Plate,
): readonly (Ring & { readonly plate: Plate })[] {
  const reach = f.shown(P.R);
  const textOf = (value: number): string => `${value} ${f.unit}`;
  const step = thinStep(markStep(f, reach), (candidate) =>
    spansApart(
      marks(f, candidate, reach, candidate).map(({ value, at }) => spanOf(at, textOf(value))),
    ),
  );
  return marks(f, step, reach, step).map(({ value, at }) => ({
    value,
    at,
    plate: plateAt(at, textOf(value)),
  }));
}

/**
 * The labels of a screen that stay: the plates of `first`, which are the more
 * important ones in the order of their priority, then those of the rings. A
 * ring whose plate does not stay keeps no plate.
 */
function resolved(
  first: readonly (Plate | null)[],
  rings: readonly (Ring & { readonly plate: Plate })[],
): { kept: Set<Plate>; rings: readonly Ring[] } {
  const kept = staying([...first, ...rings.map((ring) => ring.plate)]);
  return {
    kept,
    rings: rings.map((ring) => ({ ...ring, plate: kept.has(ring.plate) ? ring.plate : null })),
  };
}

/**
 * How strongly open water and the bottom echo at one pixel of the Forward and
 * the Down screen (lines 797 and 798, 817 and 818): `n` is the pixel's noise,
 * `depth` its depth and `d` the bottom's, in metres below the surface.
 */
function waterEcho(n: number, depth: number, d: number): number {
  if (depth >= d) {
    const bl = depth - d;
    return bl < 0.25 ? 0.95 : 0.35 * M.exp(-bl / 1.5) + 0.15 * n;
  }
  return 0.05 + 0.05 * n;
}

/** Where the Forward screen's picture starts on its canvas. */
const FORWARD = { ox: 14, oy: 12 } as const;

/** The pixels to a metre on the Forward screen. */
const forwardScale = (W: number, H: number, P: Slice): number =>
  Math.min((W - 30) / P.R, (H - 20) / P.R);

/** The size of a canvas, in pixels. */
export interface Size {
  readonly width: number;
  readonly height: number;
}

/** The labels of a screen: the plate of the fish, the plate of the bottom unless it does not stay, and the rings. */
export interface ScreenLabels {
  readonly fish: Plate;
  readonly bottom: Plate | null;
  readonly rings: readonly Ring[];
}

/**
 * The labels of the Forward screen, `W` by `H` pixels: the fish's text and
 * the bottom's, and a label on each ring. The plate of the fish's text, which
 * is its text where the slice shows the fish and the text that it does not
 * otherwise, is first in the order of priority; the bottom's plate goes where
 * it overlaps it, and a ring's where it overlaps either.
 */
function forwardLabels(
  f: Formatter,
  P: Slice,
  fwd: ForwardFish | null,
  W: number,
  H: number,
): ScreenLabels {
  const { ox, oy } = FORWARD;
  const s = forwardScale(W, H, P);
  const fish = fwd
    ? plate(
        `fish ${f.m(fwd.dx)} ahead, ${f.m(fwd.dz)} deep`,
        Math.min(ox + fwd.dx * s + 8, W - 190),
        oy + (fwd.dz - P.zt) * s - 10,
      )
    : plate("fish outside the slice", W - 6, H - 8, "right");
  const bottom = plate(`bottom ${f.m(P.d)}`, W - 6, oy + (P.d - P.zt) * s - 6, "right");
  const at = (reach: number, text: string): Plate => plate(text, ox + reach * s + 4, oy + 12);
  const box = (reach: number, text: string): readonly [number, number] => {
    const { x, w } = plateBox(at(reach, text));
    return [x, x + w];
  };
  const { kept, rings } = resolved([fish, bottom], ringsOf(f, P, box, at));
  return { fish, bottom: kept.has(bottom) ? bottom : null, rings };
}

/** The labels of the Forward screen for an input, on a canvas of the given size: those `paintForward` draws. */
export function forwardLayout(size: Size, input: ScreenInput): ScreenLabels | null {
  const { settings: a, fmt: f } = input;
  if (faultOf(a, input.eq) !== "") return null;
  const P = sliceOf(a);
  const fish = fishOf(input.local, P);
  const at = fish.fault === "" ? forwardOf(fish, P) : null;
  return forwardLabels(f, P, at?.inside ? at : null, size.width, size.height);
}

/**
 * The simulated Forward screen (`drawForward`, lines 790 to 809), on the
 * canvas `CANVAS_FORWARD` at the size it has: the quarter from straight ahead
 * to straight down out to the range, the bottom, the fish where the slice shows
 * it, a ring at each mark of the range, and the labels of the bottom and of the
 * fish. Reads of `settings` what the checks of Settings read, the depth `dep`,
 * the range `atr`, the transducer's depth `zt` and the thickness `att`; of `eq`
 * the flags `ss`, `2d`, `ds` and `at`; of `local` the fields `fx`, `fz` and
 * `fy`; of `theme` the font `--font-data`; and `fmt`. Nothing is drawn while
 * the section is stopped by a check of Settings, and the canvas is cleared
 * instead; while the fish is wrong the screen is drawn without it.
 */
export function paintForward(surface: Surface, input: ScreenInput): void {
  const { settings: a, fmt: f } = input;
  if (stopped(surface, a, input.eq)) return;
  const P = sliceOf(a);
  const fish = fishOf(input.local, P);
  const at = fish.fault === "" ? forwardOf(fish, P) : null;
  const fwd = at?.inside ? at : null;
  const font = input.theme.colours[FONT_DATA] ?? "";
  const ctx = surface.ctx;
  const W = surface.width;
  const H = surface.height;
  const { ox, oy } = FORWARD;
  const s = forwardScale(W, H, P);
  sector(ctx, W, H, (px, py) => {
    const u = (px - ox) / s;
    const b = (py - oy) / s;
    if (u < 0 || b < 0) return -1;
    if (M.hypot(u, b) > P.R) return -1;
    if (fwd && M.hypot(u - fwd.dx, b - (fwd.dz - P.zt)) < 0.35) return 0.98;
    return waterEcho(hash(px, py), P.zt + b, P.d);
  });
  ctx.strokeStyle = SCREEN.ring;
  ctx.setLineDash([2, 5]);
  const labels = forwardLabels(f, P, fwd, W, H);
  for (const { at, plate: ringPlate } of labels.rings) {
    ctx.beginPath();
    ctx.arc(ox, oy, at * s, 0, Math.PI / 2);
    ctx.stroke();
    if (ringPlate) label(ctx, font, ringPlate);
  }
  ctx.setLineDash([]);
  if (labels.bottom) label(ctx, font, labels.bottom);
  label(ctx, font, labels.fish);
}

/** Where the Down screen's picture starts, from the top of its canvas. */
const DOWN_TOP = 10;

/** The pixels to a metre on the Down screen. */
function downScale(W: number, H: number, P: Slice): number {
  const half = rad(P.fw / 2);
  return Math.min((H - 16) / P.R, (W / 2 - 10) / (P.R * Math.sin(Math.min(half, Math.PI / 2))));
}

/** The labels of the Down screen: the fish's, the bottom's, and the two sides', each unless it does not stay. */
export interface DownLabels {
  readonly fish: Plate;
  readonly bottom: Plate | null;
  readonly port: Plate | null;
  readonly starboard: Plate | null;
}

/**
 * The labels of the Down screen, `W` by `H` pixels. In the order of priority:
 * the fish's text, the bottom's, the two sides'. A plate that overlaps one
 * before it is not drawn.
 */
function downLabels(
  f: Formatter,
  P: Slice,
  down: DownFish | null,
  W: number,
  H: number,
): DownLabels {
  const cx = W / 2;
  const s = downScale(W, H, P);
  const fish = down
    ? plate(`fish ${f.m(down.dz)} deep`, cx + down.dy * s + 8, DOWN_TOP + (down.dz - P.zt) * s - 10)
    : plate("fish outside the slice", 8, 20);
  const bottom = plate(
    `bottom ${f.m(P.d)}`,
    cx,
    Math.min(DOWN_TOP + (P.d - P.zt) * s - 6, H - 24),
    "center",
  );
  const port = plate("port", 8, H - 8);
  const starboard = plate("starboard", W - 8, H - 8, "right");
  const kept = staying([fish, bottom, port, starboard]);
  return {
    fish,
    bottom: kept.has(bottom) ? bottom : null,
    port: kept.has(port) ? port : null,
    starboard: kept.has(starboard) ? starboard : null,
  };
}

/** The labels of the Down screen for an input, on a canvas of the given size: those `paintDown` draws. */
export function downLayout(size: Size, input: ScreenInput): DownLabels | null {
  const { settings: a, fmt: f } = input;
  if (faultOf(a, input.eq) !== "") return null;
  const P = sliceOf(a);
  const fish = fishOf(input.local, P);
  const at = fish.fault === "" ? downOf(fish, P) : null;
  return downLabels(f, P, at?.inside ? at : null, size.width, size.height);
}

/**
 * The simulated Down screen (`drawDown`, lines 810 to 826), on the canvas
 * `CANVAS_DOWN` at the size it has: the fan from side to side under the
 * transducer out to the range, the bottom, the fish where the slice shows it,
 * and the labels of the two sides, of the bottom and of the fish. Reads what
 * `paintForward` reads, and of `settings` the fan's width `atw`.
 */
export function paintDown(surface: Surface, input: ScreenInput): void {
  const { settings: a, fmt: f } = input;
  if (stopped(surface, a, input.eq)) return;
  const P = sliceOf(a);
  const fish = fishOf(input.local, P);
  const at = fish.fault === "" ? downOf(fish, P) : null;
  const down = at?.inside ? at : null;
  const font = input.theme.colours[FONT_DATA] ?? "";
  const ctx = surface.ctx;
  const W = surface.width;
  const H = surface.height;
  const cx = W / 2;
  const oy = DOWN_TOP;
  const half = rad(P.fw / 2);
  const s = downScale(W, H, P);
  sector(ctx, W, H, (px, py) => {
    const u = (px - cx) / s;
    const b = (py - oy) / s;
    if (b < 0) return -1;
    if (M.hypot(u, b) > P.R || M.abs(M.atan2(u, b)) > half) return -1;
    if (down && M.hypot(u - down.dy, b - (down.dz - P.zt)) < 0.35) return 0.98;
    return waterEcho(hash(px, py), P.zt + b, P.d);
  });
  const labels = downLabels(f, P, down, W, H);
  if (labels.port) label(ctx, font, labels.port);
  if (labels.starboard) label(ctx, font, labels.starboard);
  if (labels.bottom) label(ctx, font, labels.bottom);
  label(ctx, font, labels.fish);
}

/**
 * One of the two flat screens (`drawScoutGen`, lines 827 to 849, with what
 * `renderAT` gives it, lines 968 and 969): the flat mode seen from above out to
 * the range, as wide as one fan or, for `wide`, as two; the bottom from where
 * the slice touches it; the fish where the view shows it; an arc at each mark
 * of the range; and the labels of where the bottom starts and of the fish. The
 * canvas is made as high as the view needs.
 */
function paintFlatScreen(surface: Surface, input: ScreenInput, wide: boolean): void {
  const { settings: a, local, fmt: f } = input;
  if (stopped(surface, a, input.eq)) return;
  const P = sliceOf(a);
  const fish = fishOf(local, P);
  const at =
    flatFaultOf(localNumber(local, FIELD_SCREEN), P.R, fish) === "" ? flatFishOf(fish, P) : null;
  const shown = at && (wide ? at.insideWide : at.inside) ? at : null;
  const { b1: lo, b2: full } = reachOf(P);
  const font = input.theme.colours[FONT_DATA] ?? "";
  const W = surface.width;
  const { half, s, Hc } = flatGeometry(P, W, wide);
  const ctx = surface.height !== Hc ? surface.resize(Hc) : surface.ctx;
  const cx = W / 2;
  const oy = 12 + P.R * s;
  const meetsBottom = Number.isFinite(lo);
  const allBottom = Number.isFinite(full);
  sector(ctx, W, Hc, (px, py) => {
    const u = (px - cx) / s;
    const w = (oy - py) / s;
    const r = M.hypot(u, w);
    if (r > P.R || M.abs(M.atan2(u, w)) > half) return -1;
    if (shown && M.hypot(u - shown.du, w - shown.dw) < 0.45) return 0.98;
    const n = hash(px, py);
    let I = 0.05 + 0.05 * n;
    if (meetsBottom && r >= lo) {
      const k = allBottom ? M.min(1, (r - lo) / M.max(full - lo, 0.5)) : M.min(1, (r - lo) / 3);
      I = M.max(I, (0.25 + 0.35 * hash(px >> 2, py >> 2) + 0.15 * n) * (0.4 + 0.6 * k));
      if (r - lo < 0.3) I = M.max(I, 0.8);
    }
    return I;
  });
  ctx.strokeStyle = SCREEN.ring;
  ctx.setLineDash([2, 5]);
  const labels = flatLabels(f, P, shown, viewName(input.names, wide), W, wide);
  for (const { at: reach, plate: ringPlate } of labels.rings) {
    ctx.beginPath();
    ctx.arc(cx, oy, reach * s, -Math.PI / 2 - half, -Math.PI / 2 + half);
    ctx.stroke();
    if (ringPlate) label(ctx, font, ringPlate);
  }
  ctx.setLineDash([]);
  ctx.fillStyle = SCREEN.text;
  ctx.beginPath();
  ctx.arc(cx, oy, 3, 0, 7);
  ctx.fill();
  if (labels.bottom) label(ctx, font, labels.bottom);
  label(ctx, font, labels.fish);
}

/**
 * How a flat screen of width `W` lies on its canvas: the half of its angle,
 * the pixels to a metre and the height of the canvas, which is made as high as
 * the view needs.
 */
function flatGeometry(P: Slice, W: number, wide: boolean): { half: number; s: number; Hc: number } {
  const half = wide ? Math.min(rad(P.fw), Math.PI) : rad(P.fw / 2);
  const back = Math.max(0, -Math.cos(half));
  const side = half >= Math.PI / 2 ? 1 : Math.sin(half);
  const s = Math.min((W / 2 - 10) / (P.R * side), 240 / (P.R * (1 + back)));
  return { half, s, Hc: Math.ceil(P.R * (1 + back) * s + 24) };
}

/** The name of a flat screen's view in the label of a fish it does not show: the wide transducer's on the wide screen. */
const viewName = (names: Pick<Names, "flat" | "wide">, wide: boolean): string =>
  wide ? names.wide : names.flat;

/** The labels of a flat screen: the fish's, where the bottom starts unless it does not stay, and the rings. */
export interface FlatLabels extends ScreenLabels {
  /** The height the canvas is made. */
  readonly height: number;
}

/**
 * The labels of a flat screen `W` wide. In the order of priority: the fish's
 * text (or that the screen does not show it, named `view`: the flat mode's name
 * on the flat screen and the wide transducer's on the wide one, decision of
 * 2026-12-02), where the bottom starts, and the rings, whose labels stand one
 * over the other.
 */
function flatLabels(
  f: Formatter,
  P: Slice,
  shown: FlatFish | null,
  view: string,
  W: number,
  wide: boolean,
): FlatLabels {
  const { s, Hc } = flatGeometry(P, W, wide);
  const cx = W / 2;
  const oy = 12 + P.R * s;
  const { b1: lo } = reachOf(P);
  const fish = shown
    ? plate(`fish ${f.m(shown.rf)}`, Math.min(cx + shown.du * s + 8, W - 80), oy - shown.dw * s - 8)
    : plate(`fish not in this ${view} view`, 8, Hc - 6);
  const bottom =
    Number.isFinite(lo) && lo <= P.R
      ? plate(`bottom starts ${f.m(lo)}`, W - 8, Math.max(oy - lo * s + 4, 14), "right")
      : null;
  const at = (reach: number, text: string): Plate => plate(text, cx + 4, oy - reach * s + 12);
  const box = (reach: number, text: string): readonly [number, number] => {
    const { y, h } = plateBox(at(reach, text));
    return [y, y + h];
  };
  const { kept, rings } = resolved([fish, bottom], ringsOf(f, P, box, at));
  return { fish, bottom: bottom && kept.has(bottom) ? bottom : null, rings, height: Hc };
}

/** The labels of a flat screen for an input, on a canvas `width` wide: those `paintFlat` draws, and `paintWide` for `wide`. */
export function flatLayout(width: number, input: ScreenInput, wide: boolean): FlatLabels | null {
  const { settings: a, local, fmt: f } = input;
  if (faultOf(a, input.eq) !== "") return null;
  const P = sliceOf(a);
  const fish = fishOf(local, P);
  const at =
    flatFaultOf(localNumber(local, FIELD_SCREEN), P.R, fish) === "" ? flatFishOf(fish, P) : null;
  const shown = at && (wide ? at.insideWide : at.inside) ? at : null;
  return flatLabels(f, P, shown, viewName(input.names, wide), width, wide);
}

/**
 * The simulated screen of the flat mode, on the canvas `CANVAS_FLAT`. Reads of
 * `settings` what the checks of Settings read, the depth `dep`, the range
 * `atr`, the transducer's depth `zt`, the fan's width `atw`, the thickness
 * `att` and the mount angle `atsb`; of `eq` the flags `ss`, `2d`, `ds` and
 * `at`; of `names` the name `flat`; of `local` the fields `fx`, `fz`, `fy` and
 * `sr`; of `theme` the font `--font-data`; and `fmt`. Nothing is drawn while
 * the section is stopped by a check of Settings, and the canvas is cleared
 * instead; while the fish or the screen distance is wrong the screen is drawn
 * without the fish.
 */
export function paintFlat(surface: Surface, input: ScreenInput): void {
  paintFlatScreen(surface, input, false);
}

/**
 * The simulated screen of the wide mode, on the canvas `CANVAS_WIDE`. Reads
 * what `paintFlat` reads, and of `eq` the flag `atw`: nothing is drawn without
 * two transducers. Its label for a fish outside the view names the wide
 * transducer, not the flat mode as the earlier page's did.
 */
export function paintWide(surface: Surface, input: ScreenInput): void {
  if (!input.eq.atw) return;
  paintFlatScreen(surface, input, true);
}

/** A beam as its picture is drawn (`renderAT`, line 970). */
interface Beam {
  /** The depth under the transducer, in metres. */
  readonly H: number;
  /** The range, in metres. */
  readonly R: number;
  /** The depth of the transducer below the surface, in metres. */
  readonly zt: number;
  /** The centre of the forward fan, in radians below horizontal. */
  readonly fa: number;
  /** Half the fan's width, in radians. */
  readonly hw: number;
  /** Half the slice's thickness, in radians. */
  readonly ht: number;
  /** The centre of the flat mode's beam, in radians below horizontal. */
  readonly sb: number;
}

const beamOf = (a: Settings): Beam => ({
  H: a.dep,
  R: a.atr,
  zt: a.zt,
  fa: rad(a.atfa),
  hw: rad(a.atw / 2),
  ht: rad(a.att / 2),
  sb: rad(a.atsb),
});

/**
 * Whether a point is inside the beam of a mode (`beamMember`, lines 850 to
 * 857). The point is `x` metres ahead of the transducer, `y` to the side and
 * `z` below it; no point is inside beyond the range, above the surface or
 * below the bottom. Forward is a fan in the plane ahead and down, Down a fan
 * from side to side under the transducer, the flat mode a fan around the boat
 * that is tilted down, and the wide mode that fan twice as wide.
 */
export function beamMember(mode: BeamMode, x: number, y: number, z: number, B: Beam): boolean {
  const r2 = x * x + y * y + z * z;
  if (r2 > B.R * B.R || z < -B.zt || z > B.H) return false;
  if (mode === "F") {
    const rho = M.hypot(x, z);
    if (rho < 1e-6) return true;
    if (M.atan2(M.abs(y), rho) > B.ht) return false;
    const an = M.atan2(z, x);
    return an >= B.fa - B.hw && an <= B.fa + B.hw;
  }
  if (mode === "D") {
    const rho = M.hypot(y, z);
    if (rho < 1e-6) return true;
    if (M.atan2(M.abs(x), rho) > B.ht) return false;
    return M.abs(M.atan2(y, z)) <= B.hw && z > 0;
  }
  const h = M.hypot(x, y);
  if (h < 1e-6) return false;
  const span = mode === "W" ? M.min(2 * B.hw, M.PI) : B.hw;
  const e = M.atan2(z, h);
  if (M.abs(M.atan2(y, x)) <= span && e >= B.sb - B.ht && e <= B.sb + B.ht) return true;
  // A slice that passes straight down (its upper edge, sb + ht, is past a right angle) also
  // points behind the boat: a point at the elevation e from the horizontal is met by the ray at
  // pi - e, along the bearing turned half a turn.
  return passesDown(B.sb + B.ht) && M.abs(M.atan2(y, -x)) <= span && M.PI - e <= B.sb + B.ht;
}

/** The modes whose beam the earlier page draws (`drawBeams`, line 915): the wide one with two transducers only. */
export function beamModes(eq: Pick<Equipment, "atw">): readonly BeamMode[] {
  return eq.atw ? BEAM_MODES : BEAM_MODES.filter((mode) => mode !== "W");
}

/** Where the picture of a beam starts on the left, the space between its two views, and the steps a beam is sampled in. */
const BEAM_LEFT = 4;
const BEAM_GAP = 22;
const BEAM_SAMPLES = 24;

/** The frame of a beam's picture (`drawBeam`, lines 861 to 864): the view from the side over the view from above. */
interface Frame {
  /** The pixels to a metre. */
  readonly s: number;
  /** The depths at the top and at the bottom of the view from the side, in metres below the transducer. */
  readonly zTop: number;
  readonly zBot: number;
  /** The height of the view from the side, in pixels. */
  readonly sideH: number;
  /** The distance to each side that the view from above reaches, in metres. */
  readonly ymax: number;
  /** The height of the view from above, in pixels. */
  readonly topH: number;
  /** The height of the whole picture, in pixels. */
  readonly H: number;
}

/**
 * The most pixels the frame adds to a beam that is drawn to scale: of water
 * above the transducer (the earlier page: the transducer's depth and 0.5 m),
 * of water under the beam or the bottom (1.5 m), and of the Forward view's least
 * reach to each side (2 m). The picture is scaled to the width, so a range
 * of a metre or less makes a metre of frame hundreds of pixels, and the frame
 * dwarfed the beam: 7,702 pixels at 0.1 m, endlessly many at 1e-9 m, and a
 * transducer far down does the same at any range.
 *
 * The cut applies only to a picture that is too high: `frameOf` first works out
 * the frame with all its metres (the page as it was) and keeps it whenever the
 * picture is at most `frameLimit` pixels high, so that no picture of that
 * height changes, whatever the range or the depth of the transducer. Only where
 * the whole frame is higher is each metre cut, at these pixels or at a
 * multiple of them (120 pixels to a metre is where the 1.5 m under the beam
 * reach 180): at these pixels the view from the side is at most 240 + the beam
 * + 180 pixels high and the view from above 480, so 1,062 pixels in all at the
 * width of the page's pictures (240), and a pixel more for the rounding up of
 * each of the two views; `frameOf` takes the largest multiple that keeps the
 * picture within the limit.
 */
const FRAME_PIXELS = { above: 240, below: 180, aside: 240 } as const;

/**
 * The most pixels a picture `W` wide is high: the view from the side at most
 * 240 + (W - 8) / 2 (the beam, which the scale makes at most that high) + 180 + 4,
 * the view from above at most twice the larger of 240 and the half-width of a
 * slice of the greatest thickness (45 degrees each way, 1.25 times) + 4, the 22
 * and 16 pixels of space, and a pixel for the rounding up of each view. 1,064
 * at 240.
 */
function frameLimit(W: number): number {
  const half = (W - 8) / 2;
  const side = Math.ceil(FRAME_PIXELS.above + half + FRAME_PIXELS.below) + 1 + 4;
  const top = Math.ceil(2 * Math.max(FRAME_PIXELS.aside, 1.25 * half)) + 1 + 4;
  return side + BEAM_GAP + top + 16;
}

/** The frame of a picture with each metre of water above the transducer, under the beam and to the side of the Forward view cut at `FRAME_PIXELS` times `grow` pixels; with `null` the frame has all its metres, as on the earlier page. */
function frameWith(mode: BeamMode, B: Beam, W: number, grow: number | null): Frame {
  const xmin = -B.R;
  const xmax = B.R;
  const s = (W - 8) / (xmax - xmin);
  const cut = (metres: number, pixels: number): number =>
    grow === null ? metres : Math.min(metres, (grow * pixels) / s);
  const zTop = -cut(B.zt + 0.5, FRAME_PIXELS.above);
  const zBot = Math.min(B.H, B.R) + cut(1.5, FRAME_PIXELS.below);
  const sideH = Math.ceil((zBot - zTop) * s) + 4;
  const ymax =
    mode === "F" ? Math.max(B.R * Math.tan(B.ht) * 1.25, cut(2, FRAME_PIXELS.aside)) : B.R;
  const topH = Math.ceil(2 * ymax * s) + 4;
  return { s, zTop, zBot, sideH, ymax, topH, H: sideH + BEAM_GAP + topH + 16 };
}

/**
 * A picture whose whole frame is at most `frameLimit` pixels high keeps it. A
 * higher one is cut as little as keeps it within the limit: the metres of water
 * are cut at the same number of pixels times `grow`, the greatest `grow`
 * (found by halving) for which the picture is still at most the limit, so the
 * picture just over the limit is a pixel or two under it and not far shorter.
 * `grow` 1 is `FRAME_PIXELS` and gives a picture within the limit by the
 * definition of `frameLimit`; the picture is never shorter than that, and
 * with a `grow` that cuts nothing it is the whole frame, which is over.
 */
function frameOf(mode: BeamMode, B: Beam, W: number): Frame {
  const whole = frameWith(mode, B, W, null);
  const limit = frameLimit(W);
  if (whole.H <= limit) return whole;
  const s = (W - 8) / (2 * B.R);
  let low = 1;
  let high = Math.max(
    ((B.zt + 0.5) * s) / FRAME_PIXELS.above,
    (1.5 * s) / FRAME_PIXELS.below,
    (2 * s) / FRAME_PIXELS.aside,
    low,
  );
  for (let step = 0; step < 100; step += 1) {
    const mid = (low + high) / 2;
    if (frameWith(mode, B, W, mid).H <= limit) low = mid;
    else high = mid;
  }
  return frameWith(mode, B, W, low);
}

/**
 * Where a beam meets the bottom, worked out from its geometry and not from the
 * pixels of a picture (decision of 2026-12-02): `beamMember` at the depth `B.H`,
 * so that the line under a beam is the same at every width of the picture.
 * The least and the greatest distance ahead, in metres, and the greatest
 * distance to a side; Infinity and -Infinity (and a width of 0) where the beam
 * does not meet the bottom. A range equal to the depth meets it at the point
 * straight below, a footprint with no length and no width.
 *
 * The bottom is the plane z = H. The Forward beam holds a point (x, y) of it
 * where the angle atan2(H, x) lies between the edges of the fan, which gives
 * an interval of x, and where |y| is at most both tan(ht) times the distance
 * from the transducer's line to the point, hypot(x, H), and the range's limit,
 * sqrt(R^2 - H^2 - x^2). The Down beam holds it where |y| is at most H tan(hw)
 * and |x| is at most tan(ht) hypot(y, H) and sqrt(R^2 - H^2 - y^2). The
 * greatest of the smaller of two such bounds, one growing and one falling with
 * the square of the variable, is where they cross, or at the end of the
 * interval.
 */
function beamFootprint(mode: "F" | "D", B: Beam): Footprint {
  const NONE: Footprint = { fx0: Number.POSITIVE_INFINITY, fx1: Number.NEGATIVE_INFINITY, fw: 0 };
  const reach2 = B.R * B.R - B.H * B.H;
  if (reach2 < 0) return NONE;
  const reach = M.sqrt(reach2);
  const T = M.tan(B.ht);
  // The crossing of T hypot(v, H) and sqrt(reach^2 - v^2), as v^2.
  const cross = (reach2 - T * T * B.H * B.H) / (1 + T * T);
  // The greatest of the smaller of the two bounds for v^2 from `least` to `most`.
  const peak = (least: number, most: number): number => {
    const u = M.min(M.max(cross, least), most);
    return M.min(T * M.sqrt(u + B.H * B.H), M.sqrt(M.max(reach2 - u, 0)));
  };
  if (mode === "D") {
    const side = M.min(B.H * M.tan(B.hw), reach);
    const long = peak(0, side * side);
    return { fx0: -long, fx1: long, fw: side };
  }
  const lo = M.max(B.fa - B.hw, 0);
  const hi = M.min(B.fa + B.hw, M.PI);
  // The distance ahead of the bottom point at an angle; a right angle is straight below, 0 and not the 6e-17 H of tan(pi/2).
  const ahead = (angle: number): number => (angle === M.PI / 2 ? 0 : B.H / M.tan(angle));
  const low = hi >= M.PI ? Number.NEGATIVE_INFINITY : ahead(hi);
  const high = lo <= 0 ? Number.POSITIVE_INFINITY : ahead(lo);
  const x0 = M.max(low, -reach);
  const x1 = M.min(high, reach);
  if (x0 > x1) return NONE;
  const near = x0 <= 0 && x1 >= 0 ? 0 : M.min(x0 * x0, x1 * x1);
  return { fx0: x0, fx1: x1, fw: peak(near, M.max(x0 * x0, x1 * x1)) };
}

/** What a scan of a beam's picture marks: a pixel where the beam is in the water, and one where it is on the bottom. */
interface Marker {
  water(px: number, py: number): void;
  bottom(px: number, py: number): void;
}

/** Where a beam meets the bottom, worked out from its geometry (`beamFootprint`); `scan` finds the stretch of the pixels. */
interface Footprint {
  /** The least and the greatest distance ahead, in metres; Infinity and -Infinity when the beam is not on the bottom. */
  readonly fx0: number;
  readonly fx1: number;
  /** The greatest distance to a side, in metres. */
  readonly fw: number;
}

/**
 * The pixels of a beam's picture (`drawBeam`, lines 871 to 886), `W` wide: in
 * the view from the side, each pixel whose column of water holds the beam at
 * one of `BEAM_SAMPLES` steps to the side; in the view from above, each pixel
 * on the bottom that the beam meets and, where it does not, each whose depth
 * holds the beam at one of the steps down. Gives where the picture's pixels on
 * the bottom lie, read from their centres: the stretch the picture draws as a
 * thick line. The text under the picture does not read them (`beamFootprint`).
 */
function scan(
  mode: BeamMode,
  B: Beam,
  W: number,
  fr: Frame,
  marker: Marker,
): Pick<Footprint, "fx0" | "fx1"> {
  const xmin = -B.R;
  const N = BEAM_SAMPLES;
  let fx0 = Number.POSITIVE_INFINITY;
  let fx1 = Number.NEGATIVE_INFINITY;
  for (let px = 0; px < W; px++) {
    const x = xmin + (px - BEAM_LEFT + 0.5) / fr.s;
    for (let py = 0; py < fr.sideH; py++) {
      const z = fr.zTop + (py + 0.5) / fr.s;
      if (z < -B.zt || z > B.H) continue;
      let hit = false;
      for (let k = 0; k <= N && !hit; k++) {
        if (beamMember(mode, x, (k / N) * fr.ymax, z, B)) hit = true;
      }
      if (hit) marker.water(px, py);
    }
    for (let qy = 0; qy < fr.topH; qy++) {
      const y = fr.ymax - (qy + 0.5) / fr.s;
      if (beamMember(mode, x, y, B.H, B)) {
        marker.bottom(px, fr.sideH + BEAM_GAP + qy);
        if (x < fx0) fx0 = x;
        if (x > fx1) fx1 = x;
      } else {
        let on = false;
        for (let j = 0; j <= N && !on; j++) {
          if (beamMember(mode, x, y, -B.zt + (j / N) * (B.H + B.zt), B)) on = true;
        }
        if (on) marker.water(px, fr.sideH + BEAM_GAP + qy);
      }
    }
  }
  return { fx0, fx1 };
}

/** The font size of the numbers under a beam's picture, which is also the height of a number's box. */
const TICK_FONT = 10;

/**
 * The marks of the scale under a beam's picture, `W` wide, for a beam that
 * reaches `B.R`: from the same number of steps behind the transducer as ahead
 * of it, at the step the page has for the range (`markStep`) or at a multiple
 * of it where the numbers at that step would overlap (`thinStep`); a number
 * is a box as high as its font and as wide as its characters (`textWidth`),
 * centred on its mark.
 */
export function beamTicks(f: Formatter, B: Beam, W: number): readonly Mark[] {
  const reach = f.shown(B.R);
  const s = (W - 8) / (2 * B.R);
  const from = (step: number): number => -Math.floor(reach / step) * step;
  const step = thinStep(markStep(f, reach), (candidate) =>
    spansApart(
      marks(f, from(candidate), reach, candidate).map(({ value, at }): [number, number] => {
        const x = BEAM_LEFT + (at + B.R) * s;
        const half = textWidth(`${value}`.length, TICK_FONT) / 2;
        return [x - half, x + half];
      }),
    ),
  );
  return marks(f, from(step), reach, step);
}

/** The font size of the captions of a beam's picture, which is also the height of a caption's box. */
const CAPTION_FONT = 10;

/** Where a beam's captions stand, as the spans of their boxes down the canvas (the captions start at 4 across). */
export interface BeamCaptions {
  /** "side view", at the top. */
  readonly side: Span;
  /** "top view", over the view from above; null where it is not drawn. */
  readonly top: Span | null;
  /** "ahead →", on the line of "top view", to the right. */
  readonly ahead: Span;
}

/**
 * The captions of a beam's picture whose view from the side is `sideH` high.
 * "side view" stands at the top; "top view" stands 4 under the end of the
 * view from the side. Where the view from the side is so flat that the two
 * would share an area, "top view" is not drawn: of two labels that overlap the
 * first stays, and the view it names is still drawn.
 */
export function beamCaptions(sideH: number): BeamCaptions {
  const side: Span = [0, CAPTION_FONT];
  const row: Span = [sideH + 4, sideH + 4 + CAPTION_FONT];
  return { side, top: spansApart([side, row]) ? row : null, ahead: row };
}

/** The captions of the picture of a beam `width` wide, for an input: those `paintBeam` draws for `mode` (the slice's, where a frame that is cut differs by mode); null while Settings stop the section. */
export function beamCaptionLayout(
  width: number,
  input: BeamInput,
  mode: BeamMode = "S",
): BeamCaptions | null {
  if (faultOf(input.settings, input.eq) !== "") return null;
  return beamCaptions(frameOf(mode, beamOf(input.settings), width).sideH);
}

/** The height of the picture of a beam `width` wide, for an input: the one `paintBeam` makes the canvas; null while Settings stop the section, and for the wide mode without two transducers. */
export function beamHeight(mode: BeamMode, width: number, input: BeamInput): number | null {
  if (faultOf(input.settings, input.eq) !== "" || (mode === "W" && !input.eq.atw)) return null;
  return frameOf(mode, beamOf(input.settings), width).H;
}

/** The marks of the scale under the picture of a beam `width` wide, for an input: those `paintBeam` draws; none while Settings stop the section. */
export function beamLayout(width: number, input: BeamInput): readonly Mark[] | null {
  if (faultOf(input.settings, input.eq) !== "") return null;
  return beamTicks(input.fmt, beamOf(input.settings), width);
}

/**
 * The picture of one mode's beam (`drawBeam`, lines 859 to 901), on the canvas
 * `BEAM_CANVAS[mode]`, which is made as high as the picture needs: the beam
 * from the side over the beam from above, light where it is in the water and
 * dark where it meets the bottom, with the surface, the bottom, the transducer
 * and a scale of distances. Reads of `settings` what the checks of Settings
 * read, the depth `dep`, the range `atr`, the transducer's depth `zt`, the
 * fan's width `atw`, the thickness `att` and the mount angles `atfa` and
 * `atsb`; of `eq` the flags `ss`, `2d`, `ds`, `at` and `atw`; and of `theme`
 * the colours `--surface`, `--muted`, `--water`, `--fg`, `--accent` and `--c2d`
 * and the fonts `--font-body` and `--font-data`. Nothing is drawn while the
 * section is stopped by a check of Settings, and the canvas is cleared
 * instead; nor is anything drawn for the wide mode without two transducers.
 *
 * The earlier page fills the canvas with the background colour and reads its
 * pixels back; here the pixels are made in that colour (docs/SPEC.md 3.3),
 * which is the same picture for an opaque colour that `parseColour` reads.
 */
export function paintBeam(mode: BeamMode, surface: Surface, input: BeamPaintInput): void {
  const { settings: a, eq, fmt: f } = input;
  if ((mode === "W" && !eq.atw) || stopped(surface, a, eq)) return;
  const B = beamOf(a);
  const W = surface.width;
  const fr = frameOf(mode, B, W);
  const { s, sideH, H } = fr;
  const ctx = surface.height !== H ? surface.resize(H) : surface.ctx;
  const style = (name: string): string => input.theme.colours[name] ?? "";
  const bg = style(STYLE.background);
  const line = style(STYLE.line);
  const footC = style(STYLE.bottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const img = ctx.createImageData(W, H);
  const p = img.data;
  const cB = parseColour(style(STYLE.beam));
  const cF = parseColour(footC);
  const cBg = parseColour(bg);
  for (let o = 0; o < p.length; o += 4) {
    p[o] = cBg[0];
    p[o + 1] = cBg[1];
    p[o + 2] = cBg[2];
    p[o + 3] = 255;
  }
  const put = (px: number, py: number, c: Rgb, al: number): void => {
    const o = (py * W + px) * 4;
    p[o] = M.round(cBg[0] + (c[0] - cBg[0]) * al);
    p[o + 1] = M.round(cBg[1] + (c[1] - cBg[1]) * al);
    p[o + 2] = M.round(cBg[2] + (c[2] - cBg[2]) * al);
    p[o + 3] = 255;
  };
  const { fx0, fx1 } = scan(mode, B, W, fr, {
    water: (px, py) => put(px, py, cB, 0.35),
    bottom: (px, py) => put(px, py, cF, 0.75),
  });
  ctx.putImageData(img, 0, 0);
  const xmin = -B.R;
  const XS = (xx: number): number => BEAM_LEFT + (xx - xmin) * s;
  const ZS = (zz: number): number => (zz - fr.zTop) * s;
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = style(STYLE.water);
  ctx.beginPath();
  ctx.moveTo(0, ZS(-B.zt));
  ctx.lineTo(W, ZS(-B.zt));
  ctx.stroke();
  if (B.H <= fr.zBot) {
    ctx.strokeStyle = line;
    ctx.beginPath();
    ctx.moveTo(0, ZS(B.H));
    ctx.lineTo(W, ZS(B.H));
    ctx.stroke();
  }
  if (Number.isFinite(fx0)) {
    ctx.strokeStyle = footC;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(XS(fx0), ZS(B.H));
    ctx.lineTo(XS(fx1), ZS(B.H));
    ctx.stroke();
  }
  ctx.fillStyle = style(STYLE.mark);
  ctx.beginPath();
  ctx.arc(XS(0), ZS(0), 3, 0, 7);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(XS(0), sideH + BEAM_GAP + fr.ymax * s, 3, 0, 7);
  ctx.fill();
  ctx.font = `10px ${style(FONT_BODY)}`;
  ctx.fillStyle = line;
  ctx.textAlign = "left";
  const captions = beamCaptions(sideH);
  ctx.fillText("side view", 4, 10);
  if (captions.top) ctx.fillText("top view", 4, sideH + 14);
  ctx.textAlign = "center";
  ctx.font = `${TICK_FONT}px ${style(FONT_DATA)}`;
  ctx.strokeStyle = line;
  ctx.lineWidth = 0.6;
  for (const { value, at } of beamTicks(f, B, W)) {
    ctx.beginPath();
    ctx.moveTo(XS(at), H - 14);
    ctx.lineTo(XS(at), H - 10);
    ctx.stroke();
    ctx.fillText(`${value}`, XS(at), H - 1);
  }
  ctx.beginPath();
  ctx.moveTo(0, H - 12);
  ctx.lineTo(W, H - 12);
  ctx.stroke();
  ctx.textAlign = "right";
  ctx.fillText("ahead →", W - 2, sideH + 14);
}

/**
 * The line under one mode's beam (`drawBeam`, lines 902 to 910): where the
 * beam meets the bottom, or that it does not. The earlier page read this from
 * the pixels of the picture, so the line depended on the width of the canvas
 * (the page as it starts said "up to 8.4 m wide" at 60 pixels and "9.1 m" at
 * 240); it is now worked out from the geometry of the beam and is the same at
 * every width (decision of 2026-12-02). The shell still gives the canvas's
 * width, `_width`, which the line does not read. Reads of `settings` and `eq`
 * what `paintBeam` reads, and `fmt`. While a check of Settings stops the
 * section the line has no text. Nothing is written for the wide mode without
 * two transducers: the line keeps what it had.
 */
export function beamView(mode: BeamMode, _width: number, input: BeamInput): SectionView {
  const { settings: a, eq, fmt: f } = input;
  if (mode === "W" && !eq.atw) return {};
  const fault = faultOf(a, eq);
  if (fault !== "") return blankView({ clear: [BEAM_LINE[mode]] });
  const B = beamOf(a);
  const rmax = Math.sqrt(Math.max(B.R * B.R - B.H * B.H, 0));
  let txt = "Doesn't reach the bottom at this depth and range.";
  if (mode === "F" || mode === "D") {
    const { fx0, fx1, fw } = beamFootprint(mode, B);
    if (!Number.isFinite(fx0)) {
      // the beam does not meet the bottom
    } else if (fx0 === 0 && fx1 === 0 && fw === 0) {
      txt = "Touches the bottom only at the point straight below the transducer.";
    } else if (mode === "F") {
      const from = fx0 < 0 ? `${f.m(-fx0)} behind` : `${f.m(fx0)} ahead`;
      txt = `Hits the bottom from ${from} to ${f.m(fx1)} ahead, up to ${f.m(2 * fw)} wide.`;
    } else {
      txt = `Hits the bottom in a strip ${f.m(2 * fw)} wide side to side and ${f.m(fx1 - fx0)} long.`;
    }
  } else {
    const across =
      mode === "W" ? Math.min((4 * B.hw * 180) / Math.PI, 360) : (2 * B.hw * 180) / Math.PI;
    const fp = sliceFootprint(B.sb, B.ht, B.H, rmax);
    if (fp && passesDown(B.sb + B.ht)) {
      // The slice passes straight down: the band ahead and the band behind, each from straight below.
      const ahead = fp.ahead.to;
      const behind = fp.behind?.to ?? 0;
      const span = mode === "W" ? Math.min(2 * B.hw, Math.PI) : B.hw;
      txt = isWholeCircle(span)
        ? `Hits the bottom in a band ${f.len(0)} to ${f.m(Math.max(ahead, behind))} out from the transducer, across ${f.num(across, 0)}°.`
        : `Hits the bottom in a band ${f.len(0)} to ${f.m(ahead)} out ahead of the transducer and ${f.len(0)} to ${f.m(behind)} out behind it, across ${f.num(across, 0)}°.`;
    } else if (fp) {
      txt = `Hits the bottom in a band ${f.len(fp.ahead.from)} to ${f.m(fp.ahead.to)} out from the transducer, across ${f.num(across, 0)}°.`;
    }
  }
  return {
    [BEAM_LINE[mode]]: {
      text: `${txt} Top-view width ${mode === "F" ? "scaled to fit" : "to scale"}.`,
    },
  };
}
