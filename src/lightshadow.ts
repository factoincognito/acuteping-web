/**
 * Light and shadow (docs/SPEC.md 2.2): the earlier page's lines 1357 to 1492.
 * The shape of the bottom and the casting of the rays are plain functions
 * (`lsBottom`, `lsCast`, `lsRays`, `lsClasses`); what the section writes is a
 * `SectionView` by element id (`lightShadowView`). The pictures are markup, so
 * the section has no canvas and no painter. Nothing here finds an element,
 * reads a field or a style: the section's own fields and the style are given.
 * The order of every floating-point operation is the earlier page's.
 */
import { blankView, dl, escText, rad, textWidth } from "./format";
import { checkSettings, providerFault, type SourceStates } from "./settings";
import type {
  ElementPatch,
  Equipment,
  Formatter,
  Point,
  SectionLocal,
  SectionView,
  Settings,
  Theme,
  UiState,
} from "./types";

/**
 * `Math` held once. Under Jest every lookup of the global costs about a
 * hundred times that of a module-level constant, and the rays and the classes
 * make millions of them. The functions and their results are the same.
 */
const M = Math;

/** The elements `lightShadowView` writes, by id. */
export const KEYS = ["ls-err", "ls-svg", "ls-leg", "ls-scr", "ls-res"] as const;

/** The custom property of the page's style that is the colour of the lit beam. */
const LIGHT = "--s4";

/** The section's own number fields: the fish's distance out and its height above the bottom. */
const FIELD_DISTANCE = "lsfx";
const FIELD_HEIGHT = "lsfh";

/** The value of `ui.lsA` that chooses the steep beam; any other value is the low one. */
const BEAM_STEEP = "steep";

/** The two beams' edges, in degrees below horizontal: the low one, and the steep one. */
const BEAM_LOW_DEG: readonly [number, number] = [6, 60];
const BEAM_STEEP_DEG: readonly [number, number] = [55, 90];

/** The picture: its width, its padding, the depth's stretch, and the space above the water. */
const WIDTH = 340;
const PAD = 8;
const DEPTH_STRETCH = 2.5;
const TOP = 16;

/** How many segments the bottom has (it has one point more), and how many rays the beam casts (one more). */
const BOTTOM_SEGMENTS = 700;
const RAY_STEPS = 1400;

/** How many points the arc of the sector has beyond the first. */
const ARC_STEPS = 60;

/** How many bins the screen strip has. */
const BINS = 320;

/**
 * The picture of what one ping draws on the screen: `PINGS` consecutive pings as one continuous view, the strips
 * touching each other and a thin dotted line at each join, with the name of each ping in a margin on the left.
 * Ping `FISH_PING` (the middle one, counted from 0) is the one the fish is in; the others show what a ping draws
 * with no fish in the beam. Above the strips stands one line, the boat and what the distance is measured from;
 * under them the range, and one line that names what the picture marks in colour (`KEY_WORDS`). The strips are as
 * wide as they were (`WIDTH` less the padding), so the picture is `SCR_MARGIN` wider than the others.
 */
const PINGS = 5;
const FISH_PING = 2;
const SCR_MARGIN = 40;
const SCR_WIDTH = WIDTH + SCR_MARGIN;
const SCR_FONT = 11;
const STRIP_H = 24;

/**
 * The line above the strips: the boat's dot at the strips' left edge, then the pill that names the beam
 * (`BEAM_NAME`), then the text, which ends at the strips' right edge.
 */
const HEAD_TEXT = "distance from the boat →";
const HEAD_BASE = 13;
const HEAD_DOT_Y = 9;
const HEAD_DOT_R = 3.5;
const HEAD_PILL_GAP = 5;
const STRIP_TOP = 20;

/** The distances under the strips stand this far under them (their baseline), and the key's line this far under them. */
const RANGE_BASE = 14;
const KEY_BASE = 32;

/** What is under the key's line: the picture's frame ends this far under the strips. */
const FRAME_BELOW = 38;

/**
 * The key: a swatch `SWATCH_W` wide and `SWATCH_H` high, `SWATCH_GAP` before its words, and `KEY_GAP` between one
 * item and the next. The words and the swatches are the same whatever the picture; the key lists only what is drawn.
 */
const SWATCH_W = 14;
const SWATCH_H = 10;
const SWATCH_GAP = 4;
const KEY_GAP = 12;
const KEY_WORDS = {
  echo: "first bottom echo",
  fish: "fish",
  shadow: "fish shadow",
} as const;

/** The colours of the page's style that mark the first bottom echo (a line across the strips), the fish and its shadow, and the dotted joins. */
const ECHO_COLOUR = "var(--accent)";
const FISH_COLOUR = "var(--s5)";
const JOIN_COLOUR = "var(--muted)";

/** The outline of the fish and of its shadow stands inside the strip: its stroke is this wide, half of it in the strip's edge. */
const OUTLINE_W = 1.2;
const OUTLINE_IN = OUTLINE_W / 2;

/**
 * What ties the ping picture to the beam picture above it (docs/SPEC.md 2.4). The beam's wedge and the head
 * line of the pings carry one pill, with one name and one colour: `--s1`, the colour the page gives to the
 * SideScan beams everywhere else, which the lit beam (`--s4`), the first bottom echo (`--accent`) and the fish
 * (`--s5`) do not use. Both pictures mark the same distances from the transducer: the same `TIE_FRACTIONS` of
 * the range, dashed arcs of that distance in the beam picture and ticks under the strips.
 */
const BEAM_NAME = "right-side beam";
const BEAM_COLOUR = "var(--s1)";
const TIE_FRACTIONS: readonly number[] = [0.2, 0.4, 0.6, 0.8];

/** The pill: its height, its room round the name, the name's size, and how far a pill or an arc's label keeps from what it stands by. */
const PILL_H = 16;
const PILL_ROOM = 12;
const PILL_FONT = 11;
const PILL_W = Math.ceil(textWidth(BEAM_NAME.length, PILL_FONT)) + PILL_ROOM;
const TIE_GAP = 2;

/** The arcs of the beam picture: dashes, colour, and the size of the distance written at the start of each. */
const ARC_DASH = "4 3";
const ARC_COLOUR = "var(--muted)";
const ARC_FONT = 10;

/** How far along the beam's upper edge the text of an arc may slide from the arc's start to find room, in turn. */
const LABEL_SLIDE: readonly number[] = [0, 8, 16, 24, 32];

/** A tick under a strip hangs this far down, and the texts of two ticks are kept this far apart. */
const TICK_LEN = 4;
const TICK_ROOM = 4;

/** The colour of a cell of the fish's echo in a strip. */
const FISH_RGB: readonly [number, number, number] = [255, 245, 225];

/** A point of a bottom's outline by the part of the item the earlier page reads. */
const X = 0;
const Z = 1;

/** The fish as an ellipse: its centre (across, down) and its two half-axes, in metres. */
export interface Fish {
  readonly x: number;
  readonly z: number;
  readonly a: number;
  readonly b: number;
}

/**
 * What a ray met. A miss gives `t` as the range and `k` as `none`; a ray cast
 * with an unlimited range that met nothing gives only `t` (infinite).
 */
export interface Hit {
  /** The distance along the ray. */
  readonly t: number;
  /** What it met: the bottom, the fish, or nothing within the range. */
  readonly k?: "bot" | "fish" | "none";
  /** The segment of the bottom it met. */
  readonly i?: number;
  /** How square-on it met it, 0 to 1. */
  readonly c?: number;
}

/** One ray of the beam: its direction, what it meets with the fish, and what it meets without. */
export interface Ray {
  readonly dx: number;
  readonly dz: number;
  readonly h: Hit;
  readonly g: Hit;
}

/** How a point of the bottom is seen from the transducer: outside the beam, lit, in the fish's shadow, or in the bottom's own. */
export interface PointClass {
  readonly s: "out" | "lit" | "fish" | "terr";
  /** How square-on the ray without the fish meets it. */
  readonly c?: number;
}

/**
 * What the view reads of a section's input (the `ViewInput` of docs/SPEC.md
 * 3.2, which has these six under the same names; the section uses no names).
 */
interface LightShadowInput {
  readonly settings: Settings;
  readonly eq: Equipment;
  readonly ui: Pick<UiState, "lsB" | "lsA">;
  readonly local: SectionLocal;
  readonly theme: Theme;
  readonly fmt: Formatter;
  /** The state of the source of the depth and the speed: a provider says No data where a typed field says what to fix. */
  readonly sources?: SourceStates;
}

/**
 * A number field of the section's own; a field that is not given, or given as a text, is no number,
 * and neither is an infinite one (the earlier page's `num`, line 11, gives NaN for it).
 */
function localNumber(local: SectionLocal, id: string): number {
  const value = local[id];
  return typeof value === "number" && Number.isFinite(value) ? value : Number.NaN;
}

/** A message in its element, which is hidden when there is none (`showErr`, line 12). */
function shownIn(message: string): ElementPatch {
  return { text: message, hidden: message === "" };
}

/**
 * An item of a list the earlier page reads by an index it keeps inside it. The
 * earlier page fails with a type error where there is none; so does this.
 */
function at<T>(list: readonly T[], i: number): T {
  const item = list[i];
  if (item === undefined) throw new TypeError(`No item ${i} in a list of ${list.length}`);
  return item;
}

/**
 * The bottom `kind` for a depth `H` and a `width`, as 701 points (across,
 * down): flat, rising (`up`), falling (`down`), a step (`drop`), a wave or a
 * rock; any other kind is flat (`lsBottom`, lines 1358 to 1370).
 */
export function lsBottom(kind: string, H: number, width: number): Point[] {
  const pts: Point[] = [];
  const n = BOTTOM_SEGMENTS;
  const sm = (u: number): number => {
    // A step whose width has underflowed to 0 gives 0 / 0 at its edge: the edge is the near side.
    const v = Number.isNaN(u) ? 0 : M.max(0, M.min(1, u));
    return v * v * (3 - 2 * v);
  };
  for (let i = 0; i <= n; i++) {
    const x = (width * i) / n;
    let z = H;
    if (kind === "up") z = H - 0.45 * H * sm((x - 1.2 * H) / (3 * H));
    else if (kind === "down") z = H + 0.6 * H * sm((x - 1.2 * H) / (3 * H));
    else if (kind === "drop") z = H + 0.7 * H * sm((x - 2.2 * H) / (0.12 * H));
    else if (kind === "wave") {
      z = H + 0.14 * H * M.sin((2 * M.PI * x) / (1.3 * H)) * sm((x - 0.4 * H) / (0.8 * H));
    } else if (kind === "rock") {
      const r = 0.2 * H;
      const xc = 2.2 * H;
      const dx = x - xc;
      if (M.abs(dx) < r) z = H - M.sqrt(r * r - dx * dx) * 0.9;
    }
    pts.push([x, z]);
  }
  return pts;
}

/**
 * Casts a ray from the transducer in the direction (`dx`, `dz`) against the
 * bottom `B` and the fish, out to the range `R`: the nearest thing it meets, or
 * a miss at the range (`lsCast`, lines 1371 to 1385).
 */
export function lsCast(
  dx: number,
  dz: number,
  B: readonly Point[],
  fish: Fish | null,
  R: number,
): Hit {
  let best: Hit = { t: Number.POSITIVE_INFINITY };
  for (let i = 0; i < B.length - 1; i++) {
    const q0 = at(B, i);
    const q1 = at(B, i + 1);
    const ex = q1[X] - q0[X];
    const ez = q1[Z] - q0[Z];
    const den = dx * ez - dz * ex;
    if (M.abs(den) < 1e-12) continue;
    const t = (q0[X] * ez - q0[Z] * ex) / den;
    const u = (q0[X] * dz - q0[Z] * dx) / den;
    if (t > 1e-6 && u >= 0 && u <= 1 && t < best.t) {
      const L = M.hypot(ex, ez);
      const nx = ez / L;
      const nz = -ex / L;
      best = { t, k: "bot", i, c: M.max(0, -(dx * nx + dz * nz)) };
    }
  }
  if (fish) {
    const ox = -fish.x;
    const oz = -fish.z;
    const A = (dx * dx) / (fish.a * fish.a) + (dz * dz) / (fish.b * fish.b);
    const Bq = 2 * ((ox * dx) / (fish.a * fish.a) + (oz * dz) / (fish.b * fish.b));
    const C = (ox * ox) / (fish.a * fish.a) + (oz * oz) / (fish.b * fish.b) - 1;
    const D = Bq * Bq - 4 * A * C;
    if (D >= 0) {
      const tf = (-Bq - M.sqrt(D)) / (2 * A);
      if (tf > 0 && tf < best.t) best = { t: tf, k: "fish", c: 1 };
    }
  }
  if (best.t > R) return { t: R, k: "none", c: 0 };
  return best;
}

/**
 * The 1401 rays of the beam from the angle `a1` to the angle `a2` (radians
 * below horizontal), each cast with the fish and without it (lines 1397 to 1402).
 */
export function lsRays(
  a1: number,
  a2: number,
  B: readonly Point[],
  fish: Fish | null,
  R: number,
): Ray[] {
  const N = RAY_STEPS;
  const rays: Ray[] = [];
  for (let k = 0; k <= N; k++) {
    const an = a1 + ((a2 - a1) * k) / N;
    const dx = M.cos(an);
    const dz = M.sin(an);
    const h = lsCast(dx, dz, B, fish, R);
    const g = fish ? lsCast(dx, dz, B, null, R) : h;
    rays.push({ dx, dz, h, g });
  }
  return rays;
}

/**
 * How each point of the bottom is seen: outside the beam or the range, lit,
 * in the fish's shadow, or hidden by the bottom itself (lines 1403 to 1410).
 */
export function lsClasses(
  B: readonly Point[],
  a1: number,
  a2: number,
  R: number,
  H: number,
  fish: Fish | null,
): PointClass[] {
  return B.map((q): PointClass => {
    const d = M.hypot(q[X], q[Z]);
    const an = M.atan2(q[Z], q[X]);
    if (an < a1 - 1e-9 || an > a2 + 1e-9 || d > R) return { s: "out" };
    const dx = q[X] / d;
    const dz = q[Z] / d;
    const eps = 0.004 * H + 1e-6;
    const hf = lsCast(dx, dz, B, fish, R + 1);
    const hg = fish ? lsCast(dx, dz, B, null, R + 1) : hf;
    const terr = hg.t >= d - eps;
    const full = hf.t >= d - eps;
    return { s: full ? "lit" : terr ? "fish" : "terr", c: hg.c };
  });
}

/** A stretch of the bottom of this share of the depth or less is not listed, and the row says so. */
const CUT_OFF = 0.02;

/** What a row says after its stretches, where `runs` left one off. */
const NOT_LISTED = `a stretch shorter than ${CUT_OFF * 100} percent of the depth is not listed`;

/** What a row says where every stretch of its class was left off. */
const ONLY_NOT_LISTED = `only a stretch shorter than ${CUT_OFF * 100} percent of the depth, which is not listed`;

/** The stretches `runs` lists, and whether it left one off. */
interface Stretches {
  readonly list: Point[];
  readonly off: boolean;
}

/**
 * The text of a row of stretches: the stretches as `text` writes them, then that a short one is not listed
 * where one was left off; with none listed, the row says only that, or is `undefined` where none was left off.
 */
function stretchText(s: Stretches, text: (list: readonly Point[]) => string): string | undefined {
  if (s.list.length > 0) return s.off ? `${text(s.list)}; ${NOT_LISTED}` : text(s.list);
  return s.off ? ONLY_NOT_LISTED : undefined;
}

/** The stretches of the bottom, as (from, to) in metres across, where the class is `want`, over 2 per cent of the depth. */
function runs(B: readonly Point[], cls: readonly PointClass[], want: string, H: number): Stretches {
  const out: Point[] = [];
  let st: number | null = null;
  for (let i = 0; i < B.length; i++) {
    const on = at(cls, i).s === want;
    if (on && st === null) st = at(B, i)[X];
    if (!on && st !== null) {
      out.push([st, at(B, i - 1)[X]]);
      st = null;
    }
  }
  if (st !== null) out.push([st, at(B, B.length - 1)[X]]);
  const list = out.filter((r) => r[1] - r[0] > CUT_OFF * H);
  return { list, off: list.length < out.length };
}

/**
 * The legend under the picture, with the colour of the lit beam (the text colour,
 * `currentcolor`, where the theme gives none: `lightShadowView` sees to that).
 */
function legend(light: string): string {
  return `<span><i style="border-top:8px solid ${light};opacity:0.6"></i>lit by the beam</span><span><i style="border-top:8px solid var(--fg);opacity:0.3"></i>in the beam, but in shadow</span><span><i style="border-top:3px solid var(--fg)"></i>bottom in shadow</span><span><i style="border-top:3px solid ${light}"></i>bottom lit (brighter = more square-on)</span>`;
}

/** What a strip holds: the strength of the echo in each of its bins, and what the echo in it came from. */
interface Echo {
  readonly bins: readonly number[];
  readonly kinds: readonly string[];
}

/**
 * The echo a ping draws: the strength of what the rays meet, by slant distance, out to the range `R`
 * (`renderLS`, the earlier page's strip). `pick` chooses what each ray meets: `h`, with the fish, or `g`,
 * with the fish taken out. The order of every floating-point operation is the earlier page's.
 */
function echoOf(rays: readonly Ray[], pick: (r: Ray) => Hit, R: number, H: number): Echo {
  const nb = BINS;
  const bins: number[] = new Array<number>(nb).fill(0);
  const kinds: string[] = new Array<string>(nb).fill("");
  const bw = R / nb;
  const put = (t: number, v: number, kk: string): void => {
    const b = M.floor(t / bw);
    if (b >= 0 && b < nb && v > at(bins, b)) {
      bins[b] = v;
      kinds[b] = kk;
    }
  };
  for (let k = 0; k < rays.length; k++) {
    const ray = at(rays, k);
    const h = pick(ray);
    if (h.k === "none") continue;
    const v = h.k === "fish" ? 1 : 0.15 + 0.85 * (h.c ?? Number.NaN);
    put(h.t, v, h.k ?? "");
    const next = rays[k + 1];
    const n2 = next && pick(next);
    if (!next || !n2 || n2.k !== h.k || h.k !== "bot") continue;
    const p1 = [ray.dx * h.t, ray.dz * h.t] as const;
    const p2 = [next.dx * n2.t, next.dz * n2.t] as const;
    if (M.hypot(p1[0] - p2[0], p1[1] - p2[1]) < 0.05 * H) {
      const v2 = 0.15 + 0.85 * (n2.c ?? Number.NaN);
      const ta = M.min(h.t, n2.t);
      const tb = M.max(h.t, n2.t);
      for (let t = ta; t <= tb; t += bw / 2) {
        put(t, v + ((v2 - v) * (t - ta)) / M.max(tb - ta, 1e-9), "bot");
      }
    }
  }
  return { bins, kinds };
}

/** The top of ping `k`'s strip (counted from 0): each strip touches the one above it. */
const stripY = (k: number): number => STRIP_TOP + k * STRIP_H;

/** Where the strips end, and so where the range line and the key begin. */
const STRIPS_END = stripY(PINGS);

/**
 * The frame of the picture, as the `viewBox` of its markup in `index.html` has it (width and height): the line
 * above the strips, the strips, and the range line and the key under them. The strip is not given a `viewBox` by
 * the view, as the picture of the beam is, because an emptied picture keeps the one of its markup.
 */
export const SCR_BOX: readonly [number, number] = [SCR_WIDTH, STRIPS_END + FRAME_BELOW];

/** One strip of the picture: its background and a cell for each bin that has an echo, with its top at `y`. */
function stripOf(e: Echo, y: number): string {
  const sw = (WIDTH - 2 * PAD) / BINS;
  const x0 = SCR_MARGIN + PAD;
  let html = `<rect x="${x0}" y="${y}" width="${WIDTH - 2 * PAD}" height="${STRIP_H}" fill="#0b1118"/>`;
  for (let b = 0; b < BINS; b++) {
    const q = at(e.bins, b);
    if (!(q > 0)) continue;
    let [rr, gg, bb] = [
      M.round(40 + 215 * M.min(1, q * 1.1)),
      M.round(28 + 170 * q * q),
      M.round(18 + 120 * M.pow(q, 3)),
    ];
    if (at(e.kinds, b) === "fish") [rr, gg, bb] = FISH_RGB;
    html += `<rect x="${(x0 + b * sw).toFixed(2)}" y="${y}" width="${(sw + 0.4).toFixed(2)}" height="${STRIP_H}" fill="rgb(${rr},${gg},${bb})"/>`;
  }
  return html;
}

/** The pill that names the beam, with its top left corner at (`x`, `y`): a rounded box in the beam's colour, and the name in the text colour. */
function pillOf(x: number, y: number): string {
  return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${PILL_W}" height="${PILL_H}" rx="${PILL_H / 2}" fill="${BEAM_COLOUR}" fill-opacity="0.2" stroke="${BEAM_COLOUR}" stroke-width="1.2"/><text x="${(x + PILL_W / 2).toFixed(1)}" y="${(y + PILL_H / 2 + 4).toFixed(1)}" text-anchor="middle" font-size="${PILL_FONT}" fill="var(--fg)">${BEAM_NAME}</text>`;
}

/** A box of the beam picture, from and to across, from and to down. */
interface Rect {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

/** The box of a text, as the page boxes its labels: `textWidth` across, and from 0.8 of its size over the baseline to 0.25 under it. */
function textBox(x: number, y: number, chars: number, size: number, anchor: "start" | "end"): Rect {
  const w = textWidth(chars, size);
  const x0 = anchor === "end" ? x - w : x;
  return { x0, x1: x0 + w, y0: y - 0.8 * size, y1: y + 0.25 * size };
}

/** Whether two boxes come within `gap` of each other. */
const near = (a: Rect, b: Rect, gap: number): boolean =>
  a.x0 < b.x1 + gap && b.x0 < a.x1 + gap && a.y0 < b.y1 + gap && b.y0 < a.y1 + gap;

/** How the beam picture is laid out: its width and height, the padding, the top of the water, and the scales across and down (metres to picture units). */
interface Frame {
  readonly W: number;
  readonly Hs: number;
  readonly pad: number;
  readonly top: number;
  readonly sc: number;
  readonly sz: number;
}

/** Where along the beam's upper edge the pill is tried, as shares of the edge's length, and how far out from the edge, in turn. */
const PILL_AT: readonly number[] = [0.5, 0.6, 0.4, 0.7, 0.8, 0.3, 0.9];
const PILL_OUT: readonly number[] = [0, 6, 12, 18, 24, 30, 36, 42, 48];

/**
 * What ties the beam picture to the ping picture (`TIE_FRACTIONS`): for each of the fractions of the range, the
 * dashed arc of that distance from the transducer, drawn where the beam reaches it, from the beam's upper edge
 * down to where the arc meets the bottom (or the beam's lower edge), with its distance written beside its start;
 * then the pill that names the beam. The picture draws the depth stretched, so the arc is the ellipse that
 * passes through the points of that slant distance: its radii are the distance times the two scales, and a
 * point of the picture is at that distance when it is on the ellipse. Where the arc starts the text stands
 * outside the beam, off its upper edge; a text or the pill that does not fit clear of the others, the bottom
 * and the picture's edge is left out. `rays` are the beam's rays (the arc is where their `g` reaches that
 * far), `edge` the length of the beam's upper edge in metres, `zb` the bottom's depth at a distance across,
 * `fixed` the boxes of what the picture already holds.
 */
function beamTie(
  fr: Frame,
  rays: readonly Ray[],
  a1: number,
  R: number,
  edge: number,
  zb: (x: number) => number,
  f: Formatter,
  fixed: readonly Rect[],
): string {
  const { W, Hs, pad, top, sc, sz } = fr;
  const ex = M.cos(a1) * sc;
  const ey = M.sin(a1) * sz;
  const len = M.hypot(ex, ey);
  const nx = ey / len;
  const ny = -ex / len;
  const placed: Rect[] = [...fixed];
  const clear = (b: Rect): boolean => {
    if (b.x0 < 2 || b.x1 > W - 2 || b.y0 < top + 2 || b.y1 > Hs - 2) return false;
    if (placed.some((o) => near(b, o, TIE_GAP))) return false;
    for (let i = 0; i <= 4; i++) {
      const x = b.x0 + ((b.x1 - b.x0) * i) / 4;
      if (b.y1 + TIE_GAP >= top + zb((x - pad) / sc) * sz) return false;
    }
    return true;
  };
  let arcs = "";
  let texts = "";
  for (const frac of TIE_FRACTIONS) {
    const d = frac * R;
    const runs: [number, number][] = [];
    let from = -1;
    for (let k = 0; k <= rays.length; k++) {
      const reach = k < rays.length && at(rays, k).g.t >= d * (1 - 1e-9);
      if (reach && from < 0) from = k;
      if (!reach && from >= 0) {
        if (k - 1 > from) runs.push([from, k - 1]);
        from = -1;
      }
    }
    const first = runs[0];
    if (first === undefined) continue;
    const pt = (r: Ray): string =>
      `${(pad + d * r.dx * sc).toFixed(1)},${(top + d * r.dz * sz).toFixed(1)}`;
    for (const [s, e] of runs) {
      arcs += `<path d="M ${pt(at(rays, s))} A ${(d * sc).toFixed(1)} ${(d * sz).toFixed(1)} 0 0 1 ${pt(at(rays, e))}" fill="none" stroke="${ARC_COLOUR}" stroke-width="1" stroke-dasharray="${ARC_DASH}"/>`;
    }
    const start = at(rays, first[0]);
    const text = f.m(d);
    const w = textWidth(text.length, ARC_FONT);
    const h = 1.05 * ARC_FONT;
    const out = M.abs(nx) * (w / 2) + M.abs(ny) * (h / 2) + TIE_GAP + 1;
    for (const slide of LABEL_SLIDE) {
      const cx = pad + d * start.dx * sc + nx * out + (ex / len) * slide;
      const cy = top + d * start.dz * sz + ny * out + (ey / len) * slide;
      const box: Rect = { x0: cx - w / 2, x1: cx + w / 2, y0: cy - h / 2, y1: cy + h / 2 };
      if (!clear(box)) continue;
      placed.push(box);
      texts += `<text x="${cx.toFixed(1)}" y="${(box.y0 + 0.8 * ARC_FONT).toFixed(1)}" text-anchor="middle" font-family="var(--font-data)" font-size="${ARC_FONT}" fill="${ARC_COLOUR}">${escText(text)}</text>`;
      break;
    }
  }
  let pill = "";
  for (const away of PILL_OUT) {
    if (pill !== "") break;
    for (const share of PILL_AT) {
      const sx = pad + share * edge * M.cos(a1) * sc;
      const sy = top + share * edge * M.sin(a1) * sz;
      const out = M.abs(nx) * (PILL_W / 2) + M.abs(ny) * (PILL_H / 2) + TIE_GAP + 1 + away;
      const cx = sx + nx * out;
      const cy = sy + ny * out;
      const box: Rect = {
        x0: cx - PILL_W / 2,
        x1: cx + PILL_W / 2,
        y0: cy - PILL_H / 2,
        y1: cy + PILL_H / 2,
      };
      if (!clear(box)) continue;
      pill = pillOf(box.x0, box.y0);
      break;
    }
  }
  return arcs + texts + pill;
}

/**
 * What the section writes while the depth fails its check, besides its
 * message: the picture (with the `viewBox` its markup gives it), the legend,
 * the strip and the results are empty.
 */
const DEPTH_BLANK = blankView({
  boxes: { "ls-svg": "0 0 340 220" },
  empty: ["ls-leg", "ls-scr", "ls-res"],
});

/**
 * What the section writes (`renderLS`, lines 1386 to 1491). A depth that fails
 * its check writes the message and `DEPTH_BLANK`. A fish distance or height that fails
 * writes its message and the pictures without the fish.
 */
export function lightShadowView(input: LightShadowInput): SectionView {
  const { settings: a, ui, local, theme, fmt: f } = input;
  if (checkSettings(a, input.eq).dep) {
    return {
      ...DEPTH_BLANK,
      "ls-err": shownIn(
        providerFault(input.sources, "depth", a.ms) ?? "Fix the depth in Settings.",
      ),
    };
  }
  const H = a.dep;
  const Xw = 5 * H;
  const R = 5 * H;
  const kind = ui.lsB;
  const steep = ui.lsA === BEAM_STEEP;
  const [d1, d2] = steep ? BEAM_STEEP_DEG : BEAM_LOW_DEG;
  const a1 = rad(d1);
  const a2 = rad(d2);
  const B = lsBottom(kind, H, Xw);
  const zb = (x: number): number => {
    const i = M.max(0, M.min(B.length - 2, M.floor((x / Xw) * (B.length - 1))));
    const q0 = at(B, i);
    const q1 = at(B, i + 1);
    const u = (x - q0[X]) / (q1[X] - q0[X]);
    return q0[Z] + (q1[Z] - q0[Z]) * M.max(0, M.min(1, u));
  };
  const fx = localNumber(local, FIELD_DISTANCE);
  const fh = localNumber(local, FIELD_HEIGHT);
  let e = !(fx >= 0 && fx <= Xw)
    ? `Enter a fish distance from 0 to ${f.m(Xw)} (5 × the depth).`
    : !(fh >= 0)
      ? `Enter a height of 0 ${f.unit} or more.`
      : "";
  const fl = M.max(0.8, 0.12 * H);
  const fishZ = Number.isFinite(fx) ? zb(fx) - fh - fl * 0.22 : Number.NaN;
  if (!e && !(fishZ > fl * 0.2)) e = "That puts the fish above the surface; lower the height.";
  const fish: Fish | null = e ? null : { x: fx, z: fishZ, a: fl / 2, b: fl * 0.22 };
  const rays = lsRays(a1, a2, B, fish, R);
  const cls = lsClasses(B, a1, a2, R, H, fish);

  // The picture.
  const W = WIDTH;
  const pad = PAD;
  const sc = (W - 2 * pad) / Xw;
  const sz = sc * DEPTH_STRETCH;
  const zMax = M.max(...B.map((q) => q[Z]));
  const top = TOP;
  // A depth so small that the scale `sz` overflows gives an infinite or no height: the same
  // height is then worked out for a depth of 1, which every bottom scales with, so that it
  // neither overflows nor depends on how the tiny depth rounds.
  const scaled = M.ceil(top + zMax * sz + 22);
  const Hs = Number.isFinite(scaled)
    ? scaled
    : M.ceil(
        top +
          (M.max(...lsBottom(kind, 1, 5).map((q) => q[Z])) / 5) * (W - 2 * pad) * DEPTH_STRETCH +
          22,
      );
  const P = (x: number, z: number): string =>
    `${(pad + x * sc).toFixed(1)},${(top + z * sz).toFixed(1)}`;
  // A theme with no colour for the lit beam (an empty text) gets the text colour, for the legend and for the picture, so that no
  // `fill` or `stroke` is written empty, which is no css.
  const light = theme.colours[LIGHT] || "currentcolor";
  let g = "";
  const water = `M ${P(0, 0)} L ${P(Xw, 0)} ${B.slice()
    .reverse()
    .map((q) => `L ${P(q[X], q[Z])}`)
    .join(" ")} Z`;
  g += `<defs><clipPath id="ls-clip"><path d="${water}"/></clipPath></defs>`;
  g += `<path d="${water}" fill="var(--water)" fill-opacity="0.06"/>`;
  const ground = `M ${P(0, zMax + 12 / sz)} ${B.map((q) => `L ${P(q[X], q[Z])}`).join(" ")} L ${P(Xw, zMax + 12 / sz)} Z`;
  g += `<path d="${ground}" fill="var(--ground)"/>`;
  // The sector (everything the beam would reach) in the shadow colour, then the lit polygon on top.
  const arc: string[] = [];
  for (let k = 0; k <= ARC_STEPS; k++) {
    const an2 = a1 + ((a2 - a1) * k) / ARC_STEPS;
    arc.push(P(R * M.cos(an2), R * M.sin(an2)));
  }
  g += `<g clip-path="url(#ls-clip)"><polygon points="${P(0, 0)} ${arc.join(" ")}" fill="var(--fg)" fill-opacity="0.22"/>`;
  g += `<polygon points="${P(0, 0)} ${rays.map((r) => P(r.dx * r.h.t, r.dz * r.h.t)).join(" ")}" fill="${light}" fill-opacity="0.38"/></g>`;
  for (const an3 of [a1, a2]) {
    const t3 = lsCast(M.cos(an3), M.sin(an3), B, null, R).t;
    g += `<line x1="${pad}" y1="${top}" x2="${(pad + M.cos(an3) * t3 * sc).toFixed(1)}" y2="${(top + M.sin(an3) * t3 * sz).toFixed(1)}" stroke="${light}" stroke-width="1.2" stroke-dasharray="5 3"/>`;
  }
  // The beam's outline in the pill's colour: what the five pings see (the beam as the rays meet the bottom, the fish taken out).
  g += `<g class="tie"><polygon points="${P(0, 0)} ${rays.map((r) => P(r.dx * r.g.t, r.dz * r.g.t)).join(" ")}" fill="none" stroke="${BEAM_COLOUR}" stroke-width="1.2" stroke-linejoin="round"/></g>`;
  // The bottom line, by class.
  for (let i = 0; i < B.length - 1; i++) {
    const c = at(cls, i);
    const q0 = at(B, i);
    const q1 = at(B, i + 1);
    const col = c.s === "lit" ? light : c.s === "out" ? "var(--muted)" : "var(--fg)";
    const w = c.s === "out" ? 1 : 3.2;
    const op = c.s === "lit" ? 0.35 + 0.65 * (c.c ?? Number.NaN) : c.s === "out" ? 0.6 : 0.85;
    g += `<line x1="${(pad + q0[X] * sc).toFixed(1)}" y1="${(top + q0[Z] * sz).toFixed(1)}" x2="${(pad + q1[X] * sc).toFixed(1)}" y2="${(top + q1[Z] * sz).toFixed(1)}" stroke="${col}" stroke-opacity="${op.toFixed(2)}" stroke-width="${w}" stroke-linecap="butt"/>`;
  }
  // The edges of the fish's shadow.
  const fr = rays.filter((r) => r.h.k === "fish");
  const res: [string, string][] = [];
  if (fr.length) {
    for (const r of [at(fr, 0), at(fr, fr.length - 1)]) {
      g += `<line x1="${(pad + r.dx * r.h.t * sc).toFixed(1)}" y1="${(top + r.dz * r.h.t * sz).toFixed(1)}" x2="${(pad + r.dx * r.g.t * sc).toFixed(1)}" y2="${(top + r.dz * r.g.t * sz).toFixed(1)}" stroke="var(--fg)" stroke-width="0.8" stroke-dasharray="2 3"/>`;
    }
  }
  // The arcs of the distances the pings mark, and the pill, over the bottom and under the fish.
  const lead = "transducer (the flashlight)";
  const foot = `${f.m(H)} deep · ${f.m(Xw)} across · depth ×${f.num(DEPTH_STRETCH, 1)}`;
  const edge = lsCast(M.cos(a1), M.sin(a1), B, null, R).t;
  const tie = beamTie({ W, Hs, pad, top, sc, sz }, rays, a1, R, edge, zb, f, [
    textBox(pad + 8, 11, lead.length, 11, "start"),
    textBox(W - 4, Hs - 5, foot.length, 10, "end"),
    { x0: pad - 4, x1: pad + 4, y0: top - 4, y1: top + 4 },
  ]);
  g += `<g class="tie">${tie}</g>`;
  if (fish) {
    g += `<ellipse cx="${(pad + fish.x * sc).toFixed(1)}" cy="${(top + fish.z * sz).toFixed(1)}" rx="${M.max(fish.a * sc, 2.5).toFixed(1)}" ry="${M.max(fish.b * sz, 1.5).toFixed(1)}" fill="var(--s5)" stroke="var(--fg)" stroke-width="0.8"/>`;
  }
  g += `<line x1="0" x2="${W}" y1="${top}" y2="${top}" stroke="var(--water)" stroke-width="1.2"/>`;
  g += `<circle cx="${pad}" cy="${top}" r="4" fill="var(--fg)"/>`;
  g += `<text x="${pad + 8}" y="11" font-size="11" fill="var(--muted)">${lead}</text>`;
  g += `<text x="${W - 4}" y="${Hs - 5}" text-anchor="end" font-family="var(--font-data)" font-size="10" fill="var(--muted)">${foot}</text>`;

  // The screen: PINGS consecutive pings, one strip each, the echo's strength by slant distance. The fish's
  // ping draws what the beam meets with the fish; each of the others draws what it meets with the fish
  // taken out (the `g` of the rays), which is the same four strips whatever the fish.
  const echoWith = echoOf(rays, (r) => r.h, R, H);
  const echoWithout = fish ? echoOf(rays, (r) => r.g, R, H) : echoWith;
  const stripX0 = SCR_MARGIN + pad;
  const stripX1 = stripX0 + (W - 2 * pad);
  // The line above the strips: the boat at the strips' left edge, the pill that names the beam, and what the distance is measured from.
  let sg = `<circle cx="${stripX0}" cy="${HEAD_DOT_Y}" r="${HEAD_DOT_R}" fill="var(--fg)"/>${pillOf(stripX0 + HEAD_DOT_R + HEAD_PILL_GAP, HEAD_DOT_Y - PILL_H / 2)}<text x="${stripX1}" y="${HEAD_BASE}" text-anchor="end" font-size="${SCR_FONT}" fill="var(--muted)">${escText(HEAD_TEXT)}</text>`;
  for (let k = 0; k < PINGS; k++) {
    const y = stripY(k);
    sg += stripOf(k === FISH_PING ? echoWith : echoWithout, y);
    sg += `<text x="${SCR_MARGIN + pad - 6}" y="${y + STRIP_H / 2 + 4}" text-anchor="end" font-size="${SCR_FONT}" fill="var(--muted)">ping ${k + 1}</text>`;
  }
  // A thin dotted line at each join of two strips.
  for (let k = 1; k < PINGS; k++) {
    sg += `<line x1="${stripX0}" x2="${stripX1}" y1="${stripY(k)}" y2="${stripY(k)}" stroke="${JOIN_COLOUR}" stroke-width="1" stroke-dasharray="1 3"/>`;
  }
  // What the picture marks in colour: the first bottom echo, the fish and its shadow, each drawn only where there is one.
  const fishY = stripY(FISH_PING);
  const outline = (x: number, w: number, dash: string): string =>
    `<rect x="${x.toFixed(1)}" y="${fishY + OUTLINE_IN}" width="${w.toFixed(1)}" height="${STRIP_H - OUTLINE_W}" fill="none" stroke="${FISH_COLOUR}" stroke-width="${OUTLINE_W}"${dash}/>`;
  let tBot = Number.POSITIVE_INFINITY;
  for (const r of rays) if (r.h.k === "bot") tBot = M.min(tBot, r.h.t);
  const X2 = (t: number): number => stripX0 + (t / R) * (W - 2 * pad);
  const key: (keyof typeof KEY_WORDS)[] = [];
  if (Number.isFinite(X2(tBot))) {
    sg += `<line x1="${X2(tBot).toFixed(1)}" x2="${X2(tBot).toFixed(1)}" y1="${STRIP_TOP}" y2="${STRIPS_END}" stroke="${ECHO_COLOUR}" stroke-width="1.5"/>`;
    key.push("echo");
  }
  // The fish's outline surrounds its cells in its ping.
  const sw = (W - 2 * pad) / BINS;
  const fishBins = echoWith.kinds.flatMap((kind, b) => (kind === "fish" ? [b] : []));
  if (fishBins.length) {
    const b0 = M.min(...fishBins);
    const b1 = M.max(...fishBins);
    sg += outline(stripX0 + b0 * sw - OUTLINE_IN, (b1 + 1 - b0) * sw + 0.4 + 2 * OUTLINE_IN, "");
    key.push("fish");
  }
  let tf = Number.NaN;
  let sa = Number.NaN;
  let sb2 = Number.NaN;
  if (fr.length) {
    tf = M.min(...fr.map((r) => r.h.t));
    const gs = fr.filter((r) => r.g.k === "bot");
    if (gs.length) {
      sa = M.min(...gs.map((r) => r.g.t));
      sb2 = M.max(...gs.map((r) => r.g.t));
    }
    if (Number.isFinite(sa)) {
      sg += outline(X2(sa), M.max(X2(sb2) - X2(sa), 1), ' stroke-dasharray="3 2"');
      key.push("shadow");
    }
  }
  // The distances under the strips: a tick at 0, at each of the fractions of the range that the arcs of the beam
  // picture mark, and at the range, each written in the page's length format, the unit once, after the 0 (a unit
  // after each would not leave room for the range's text: the strips end 8 units from the picture's edge). The 0
  // is centred on its tick with the unit after it, the range's text ends at the strips' right edge. A text that
  // would touch one already written (0 and the range first) is left out; its tick stays.
  const ticks = [0, ...TIE_FRACTIONS, 1].map((share) => {
    const x = stripX0 + share * (W - 2 * pad);
    const text = share === 0 ? `0 ${f.unit}` : f.len(share * R);
    const anchor = share === 0 ? "start" : share === 1 ? "end" : "middle";
    return { x, text, anchor, at: share === 0 ? x - textWidth(1, SCR_FONT) / 2 : x };
  });
  const span = (t: (typeof ticks)[number]): [number, number] => {
    const w = textWidth(t.text.length, SCR_FONT);
    if (t.anchor === "start") return [t.at, t.at + w];
    return t.anchor === "end" ? [t.at - w, t.at] : [t.at - w / 2, t.at + w / 2];
  };
  const taken: [number, number][] = [];
  const written = new Set<number>();
  for (const i of [0, ticks.length - 1, ...ticks.keys()]) {
    const [x0, x1] = span(at(ticks, i));
    if (written.has(i) || !taken.every(([a, b]) => x0 >= b + TICK_ROOM || x1 <= a - TICK_ROOM))
      continue;
    taken.push([x0, x1]);
    written.add(i);
  }
  for (const [i, t] of ticks.entries()) {
    sg += `<line x1="${t.x.toFixed(1)}" x2="${t.x.toFixed(1)}" y1="${STRIPS_END}" y2="${STRIPS_END + TICK_LEN}" stroke="${JOIN_COLOUR}" stroke-width="1"/>`;
    if (written.has(i)) {
      sg += `<text x="${t.at.toFixed(1)}" y="${STRIPS_END + RANGE_BASE}" text-anchor="${t.anchor}" font-family="var(--font-data)" font-size="${SCR_FONT}" fill="var(--muted)">${escText(t.text)}</text>`;
    }
  }
  // The key, in one line under the picture: a swatch and its words for each of them that is drawn.
  const base = STRIPS_END + KEY_BASE;
  let kx = stripX0;
  for (const name of key) {
    const words = KEY_WORDS[name];
    const cx = kx + SWATCH_W / 2;
    if (name === "echo") {
      sg += `<line x1="${cx}" x2="${cx}" y1="${base - SWATCH_H + 1}" y2="${base + 1}" stroke="${ECHO_COLOUR}" stroke-width="1.5"/>`;
    } else {
      const box = `<rect x="${kx + OUTLINE_IN}" y="${base - SWATCH_H + 1 + OUTLINE_IN}" width="${SWATCH_W - OUTLINE_W}" height="${SWATCH_H - OUTLINE_W}" fill="none" stroke="${FISH_COLOUR}" stroke-width="${OUTLINE_W}"`;
      sg += name === "shadow" ? `${box} stroke-dasharray="3 2"/>` : `${box}/>`;
    }
    const tx = kx + SWATCH_W + SWATCH_GAP;
    sg += `<text x="${tx}" y="${base}" font-size="${SCR_FONT}" fill="var(--muted)">${words}</text>`;
    kx = tx + textWidth(words.length, SCR_FONT) + KEY_GAP;
  }

  // The results.
  if (fish) {
    if (!fr.length) {
      const litX = B.filter((_q, i) => at(cls, i).s === "lit").map((q) => q[X]);
      const lit0 = litX.length ? M.max(...litX) : Number.NaN;
      res.push([
        "Fish",
        `outside the beam, or hidden behind the bottom: no echo, no shadow${
          Number.isFinite(lit0) && fx > lit0
            ? `. This beam reaches the bottom only out to ${f.m(lit0)}; move the fish closer`
            : ""
        }`,
      ]);
    } else {
      res.push([
        "Fish echo on the screen",
        `${f.m(tf)} from the transducer (really ${f.m(fx)} out, ${f.m(fh)} above the bottom)`,
      ]);
      const shadow = stretchText(
        runs(B, cls, "fish", H),
        (fs) =>
          `${fs.map((r) => `${f.len(r[0])} to ${f.m(r[1])} out`).join(", ")} (${f.m(
            fs.reduce((s2, r) => s2 + r[1] - r[0], 0),
          )} long)`,
      );
      if (shadow !== undefined) res.push(["Its shadow on the bottom", shadow]);
      if (Number.isFinite(sa)) {
        res.push([
          "Shadow on the screen",
          `${f.len(sa)} to ${f.m(sb2)}; the gap after the fish echo is ${f.m(sa - tf)}`,
        ]);
      } else {
        res.push([
          "Its shadow",
          "lands beyond the beam's reach, so the screen shows the fish but no shadow",
        ]);
      }
    }
  }
  res.push([
    "Bottom hidden by the bottom itself",
    stretchText(
      runs(B, cls, "terr", H),
      (ts) =>
        `${ts.map((r) => `${f.len(r[0])} to ${f.m(r[1])} out`).join(", ")} (black on the screen)`,
    ) ?? "none: every part of the bottom inside the beam faces the light",
  ]);
  // Each lit stretch: the row ran from the start of the first to the end of the last, over the stretches between them that are not lit.
  const lit = stretchText(runs(B, cls, "lit", H), (li) =>
    li.map((r) => `from ${f.len(r[0])} to ${f.m(r[1])} out`).join(", "),
  );
  if (lit !== undefined) res.push(["Bottom lit", lit]);
  return {
    "ls-err": shownIn(e),
    "ls-svg": { html: g, attrs: { viewBox: `0 0 ${W} ${Hs}` } },
    "ls-leg": { html: legend(light) },
    "ls-scr": { html: sg },
    "ls-res": { html: dl(res) },
  };
}
