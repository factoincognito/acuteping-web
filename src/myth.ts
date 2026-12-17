/**
 * The myth-busting figures of the SideScan section (roadmap section 2): the
 * false path of "screen distance minus depth" drawn over the sketch of a
 * reading, how far the angler's rod tip reaches against Zone 1, and the figures
 * the dock test checks. Everything is in metres; the formatter turns a length
 * into the unit of the page. Nothing here reads the page.
 */

import { createFormatter, escText } from "./format";
import { sketchFrame } from "./sidescan";
import type { ElementPatch, Formatter, SectionLocal, SectionView, Settings } from "./types";
import { METRES_PER_FOOT } from "./units";

/** The elements `mythView` writes, by id. */
export const MYTH_KEYS = [
  "sketch-myth",
  "myth-note",
  "reach-err",
  "reach-svg",
  "reach-res",
  "reach-note",
  "reach-cast",
  "dock-res",
] as const;

/**
 * The fields of the reach panel, by id: the boat's width, the transducer's position across the boat, the
 * standing offset and the rod's length. Positions and the offset are signed, in metres from the centreline,
 * with the scanned side positive.
 */
export const FIELD_BOAT_WIDTH = "rbw";
export const FIELD_TRANSDUCER = "rtp";
export const FIELD_OFFSET = "rof";
export const FIELD_ROD = "rrod";

/** The farthest screen distance of Zone 1, in depths: there subtracting the depth is no better than the screen distance. */
export const ZONE1_SCREEN = 1.25;

/** How far Zone 1 reaches along the bottom, in depths: √(1.25² − 1). */
export const ZONE1_REACH = Math.sqrt(ZONE1_SCREEN * ZONE1_SCREEN - 1);

/** The label of Zone 1 in the picture of the reach: the rule that makes a distance belong to it. */
export const ZONE1_LABEL = "Zone 1: paper-fold error is the smaller";

/** The label of Zone 2: it is the zone where the horizontal distance has the smaller error, not "the zone beyond Zone 1". */
export const ZONE2_LABEL = "Zone 2: horizontal error is the smaller";

/** What the false path is called. */
export const FOLD_TITLE = "Paper-fold myth: Screen − Depth";

const finite = (n: number): boolean => Number.isFinite(n);

// ---------------------------------------------------------------------------
// The paper-fold path
// ---------------------------------------------------------------------------

/** Where the sound really goes and where the false path ends, for a target on the bottom. */
export interface Fold {
  /** The true horizontal distance, √(R² − H²). */
  readonly x: number;
  /** Where "screen distance − depth" puts the target. */
  readonly landing: number;
  /** How far short of the target that is. */
  readonly short: number;
}

/** The fold of a reading, or null for a target in the water column or a reading that is no number. */
export function fold(H: number, R: number): Fold | null {
  if (!finite(H) || !finite(R) || !(H > 0) || !(R >= H)) return null;
  const x = Math.sqrt(R * R - H * H);
  return { x, landing: R - H, short: x - (R - H) };
}

/** The caption of the false path: its name and how far short it lands. */
export function foldLabel(f: Formatter, H: number, R: number): string {
  const g = fold(H, R);
  return g ? `${FOLD_TITLE} (lands ${f.m(g.short)} short)` : "";
}

/**
 * The false path, drawn on the frame of the sketch of the same reading: down
 * the line of the depth, then a right angle along the bottom to where
 * "screen distance − depth" puts the target. It is a figure of its own, laid over
 * the sketch, so that the sketch stays as it is.
 */
export function foldPath(H: number, R: number): string {
  const g = fold(H, R);
  if (!g) return "";
  const { tx, ty, s, yb } = sketchFrame(H, R);
  const px = tx + g.landing * s;
  return (
    `<path d="M ${tx} ${ty} L ${tx} ${yb} L ${px} ${yb}" fill="none" stroke="var(--bad)" ` +
    'stroke-width="2.5" stroke-dasharray="7 5" stroke-linejoin="round"/>' +
    `<circle cx="${px}" cy="${yb}" r="5" fill="var(--surface)" stroke="var(--bad)" stroke-width="2"/>`
  );
}

// ---------------------------------------------------------------------------
// The reach of the rod tip
// ---------------------------------------------------------------------------

/** The reach of the rod tip against Zone 1, in metres from the transducer, across the boat. */
export interface Reach {
  /** The depth the figure is drawn for. */
  readonly depth: number;
  /** Where the transducer is, in metres from the centreline of the boat, the scanned side positive; 0 is the centreline. */
  readonly transducer: number;
  /**
   * The rod tip, from the transducer: the standing offset, minus the transducer's position, plus the rod held
   * level. Negative when the tip is on the other side of the transducer from the scanned side.
   */
  readonly tip: number;
  /** Where Zone 1 ends and Zone 2 begins along the bottom: the border, 0.75 times the depth. */
  readonly zone1: number;
  /** How much of Zone 1 is beyond the rod tip; 0 when all of it is under it. */
  readonly beyond: number;
  /** Whether all of Zone 1 is under the rod tip. */
  readonly under: boolean;
  /** The depth down to which all of Zone 1 is under the rod tip; 0 when the tip is not on the scanned side of the transducer. */
  readonly until: number;
}

/** The longest rod the reach panel takes, in metres. */
export const MAX_ROD = 10;

/** The widest boat the reach panel takes, in metres. */
export const MAX_BOAT_WIDTH = 30;

/**
 * A limit in metres as the page words it in a message: `10 m`, or `32 ft` (whole feet, rounded down, so that
 * the figure named is accepted) for the unit `ft`.
 */
function limitText(metres: number, unit: string): string {
  const shown = unit === "ft" ? Math.floor(metres / METRES_PER_FOOT) : metres;
  return `${shown.toLocaleString("en-US")} ${unit}`;
}

/**
 * The message of the first field of the reach that fails, in the order of the panel, or an empty text. The
 * boat is at most `MAX_BOAT_WIDTH` wide and the rod at most `MAX_ROD` long, so that the sums of the picture are
 * always numbers. The standing offset and the transducer's position are each within half the boat width of the
 * centreline, on either side. The transducer is on the centreline unless it is given. The unit is the one of
 * the page, for the limits in a message.
 */
export function reachError(
  width: number,
  offset: number,
  rod: number,
  transducer = 0,
  unit = "m",
): string {
  if (!(width > 0) || !finite(width)) return "The boat width must be a number above 0.";
  if (width > MAX_BOAT_WIDTH)
    return `Enter a boat width of ${limitText(MAX_BOAT_WIDTH, unit)} or less.`;
  if (!finite(transducer)) return "The transducer position must be a number.";
  if (Math.abs(transducer) > width / 2) {
    return "The transducer position cannot be more than half the boat width from the centreline.";
  }
  if (!finite(offset)) return "The standing offset must be a number.";
  if (Math.abs(offset) > width / 2) {
    return "The standing offset cannot be more than half the boat width.";
  }
  if (!(rod > 0) || !finite(rod)) return "The rod length must be a number above 0.";
  if (rod > MAX_ROD) return `Enter a rod length of ${limitText(MAX_ROD, unit)} or less.`;
  return "";
}

/**
 * The sum of the lengths that the picture adds to one another, each taken as large as it can be: half the
 * boat's width, the transducer's position, the standing offset, the rod and twice the depth (the border of
 * Zone 1 lies 0.75 times the depth from the transducer). The sums and differences that the picture makes are
 * none larger than this, so when it is a number they are numbers.
 */
function extent(
  width: number,
  offset: number,
  rod: number,
  transducer: number,
  depth: number,
): number {
  return width / 2 + Math.abs(transducer) + Math.abs(offset) + rod + 2 * depth;
}

/** The reach for a depth and the fields, or null when a field or the depth fails, or the picture cannot hold it. */
export function reach(
  H: number,
  width: number,
  offset: number,
  rod: number,
  transducer = 0,
): Reach | null {
  if (reachError(width, offset, rod, transducer) !== "" || !finite(H) || !(H > 0)) return null;
  if (!finite(extent(width, offset, rod, transducer, H))) return null;
  const tip = offset - transducer + rod;
  const zone1 = ZONE1_REACH * H;
  return {
    depth: H,
    transducer,
    tip,
    zone1,
    beyond: Math.max(0, zone1 - tip),
    under: zone1 <= tip,
    until: tip > 0 ? tip / ZONE1_REACH : 0,
  };
}

const FRAME = { width: 320, height: 190, left: 24, right: 24 } as const;

/**
 * The heights of the picture, top down. Across, the picture is to scale;
 * down, it is not: the bottom is always `BOTTOM` below the water line
 * (`WATER`), whatever the depth, since a depth of 40 m or more would not fit
 * at the scale across (SPEC 5.3.2).
 */
const Y = {
  title: 12,
  tipLabel: 27,
  hand: 51,
  gunwale: 58,
  water: 72,
  feet: 74,
  keel: 82,
  centreLabel: 106,
  borderLabel: 116,
  bottom: 132,
  depthLabel: 128,
  zoneBar: 134,
  borderEnd: 146,
  keyOne: 158,
  keyTwo: 172,
  note: 186,
} as const;

/**
 * The figure of the angler and the rod (SPEC 5.3.2, option C), in pixels of the
 * frame. It is one size whatever the depth: every x is an offset (`dx`) from the
 * angler's x, every y a height of the frame, and only the rod's end, the tip,
 * moves with the scale across. The heights of the feet and the hands are in `Y`.
 */
const FIGURE = {
  /** The width of the lines of the outline: head, torso, legs and arms. */
  outline: 1.6,
  head: { y: 37, r: 4.5 },
  /** The torso: its half width at the hips and at the shoulders, their heights, and the height the neck curves up to. */
  torso: { hipHalf: 6.5, hipY: 61, shoulderHalf: 5.5, shoulderY: 47, collarY: 42.5 },
  /** Each leg: its half distance from the middle at the hip and at the foot (the foot is at `Y.feet`). */
  leg: { hipHalf: 2.5, footHalf: 3.5 },
  /** The near arm to the hands; the far arm, to the elbow and on to the rod. [dx1, y1, dx2, y2] */
  nearArm: [5, 48, 13, 51],
  farUpper: [-5, 48, 2, 54],
  farLower: [2, 54, 11, 52],
  /** The handle, where the hands hold it: from `from` to `to` (dx), `width` thick. */
  handle: { from: 9, to: 20, width: 4 },
  /** The blank, from the end of the handle to the tip. */
  blank: { width: 1.5 },
  /** The guides, each at its share of the blank, under it. */
  guide: { shares: [0.35, 0.6, 0.82], y: 52.6, r: 1.1, width: 0.9 },
  /** The reel under the handle. */
  reel: { dx: 14, y: 55.5, r: 2.8, width: 1.3 },
  /** The dot of the tip. */
  tip: { r: 3 },
} as const;

/** Half the width of a line, how far its stroke reaches past the line's end or a circle's edge. */
const halfOf = (width: number): number => width / 2;

/** The rod's handle is drawn only when the tip is farther out than its start, so that the handle has a length. */
const HANDLE_MIN_TIP = FIGURE.handle.from;

/**
 * The reel is drawn only when the tip is at least as far out as the reel's right
 * edge (its centre, radius and half its stroke), so the tip is beyond the reel.
 */
const REEL_MIN_TIP = FIGURE.reel.dx + FIGURE.reel.r + halfOf(FIGURE.reel.width);

/** How far a guide's ring reaches from its centre: its radius and half its stroke. */
const GUIDE_REACH = FIGURE.guide.r + halfOf(FIGURE.guide.width);

/**
 * The mark of the depth in the left margin (SPEC 5.3): the line's x, and each arrowhead's length and half width; and
 * how far in from the left end of the frame the figure of the depth starts.
 */
const DEPTH_MARK = { x: 12, length: 5, half: 3 } as const;
const DEPTH_TEXT_INSET = 4;

/** How far the keel's end is from the centreline, of the half width of the boat. */
const KEEL_SHARE = 0.6;

/** The mark of the transducer: its half width and its height, and how far under the hull it starts. */
const TRANSDUCER_MARK = { half: 4, height: 7, gap: 1.5 } as const;

/** How far the label of the transducer stands from its mark, in pixels across. */
const TRANSDUCER_LABEL_GAP = 7;

/** The width of a character of the figure's text, 10.5 px of a monospace face (SPEC 5.3.3). */
export const LABEL_CHAR_PX = 6.3;

/** A label that would end past this x is anchored to its end instead (SPEC 5.3.3). */
const LABEL_LIMIT = FRAME.width - 6;

/** A coordinate of the figure, to a hundredth. */
const c = (v: number): number => Math.round(v * 100) / 100;

/**
 * The boat seen from behind, out to the scanned side of the centreline: the
 * water line and the bottom, the boat in section, the transducer under it, the
 * angler standing in the boat and the rod held out level to its tip, and on the
 * bottom the border of Zone 1 and Zone 2 at 0.75 times the depth from the
 * transducer, with each zone marked and named by its rule. Across it is all to
 * one scale, in metres from the centreline; down the depth is not (see `Y`),
 * and the picture says so and writes the depth beside a line from the water line to the bottom. The picture starts at the centreline, and at the far
 * edge of the boat (so that the whole boat is drawn) when the transducer or the
 * angler is on the far side of it (SPEC 5.3.2).
 */
export function reachSvg(f: Formatter, width: number, offset: number, r: Reach): string {
  const x0 = FRAME.left;
  const half = width / 2;
  const place = r.transducer;
  const tipFromCentre = r.tip + place;
  const farSide = Math.min(place, offset) < 0;
  const least = farSide ? -half : 0;
  // Zone 2 always has a stretch to show: the depth is the least reach that puts the border at three quarters of it.
  const most = Math.max(place + Math.max(r.depth, 0.5), tipFromCentre, half);
  const s = (FRAME.width - FRAME.left - FRAME.right) / (most - least);
  const at = (metres: number): number => c(x0 + (metres - least) * s);
  const end = at(most);
  const border = at(place + r.zone1);
  const tipX = at(tipFromCentre);
  const anglerX = at(offset);
  const transducerX = at(place);
  const centreX = at(0);
  const hullX = at(half);
  const keelX = c(centreX + (hullX - centreX) * KEEL_SHARE);
  const hullFrom = at(farSide ? -half : 0);
  const keelFrom = farSide ? c(centreX - (hullX - centreX) * KEEL_SHARE) : hullFrom;
  // The hull's lower edge where the transducer is: the keel's flat, then up the side to the gunwale.
  const keelHalf = half * KEEL_SHARE;
  const aside = Math.abs(place);
  const hullBottom =
    aside <= keelHalf
      ? Y.keel
      : Y.keel - ((aside - keelHalf) / (half - keelHalf)) * (Y.keel - Y.gunwale);
  const markTop = c(Math.max(hullBottom, Y.water) + TRANSDUCER_MARK.gap);
  const halo = ' stroke="var(--surface)" stroke-width="3" paint-order="stroke"';
  const label = (x: number, y: number, text: string, extra = "", fill = "var(--fg)"): string =>
    `<text x="${c(x)}" y="${y}" font-family="var(--font-data)" font-size="10.5" fill="${fill}"${extra}>${escText(text)}</text>`;
  const line = (
    part: string,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    style: string,
  ): string => `<line data-part="${part}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${style}/>`;
  let g = "";
  g += `<rect data-part="water" x="${x0}" y="${Y.water}" width="${c(end - x0)}" height="${Y.bottom - Y.water}" fill="var(--water)" opacity="0.14"/>`;
  g += `<polygon data-part="boat" points="${hullFrom},${Y.gunwale} ${hullX},${Y.gunwale} ${keelX},${Y.keel} ${keelFrom},${Y.keel}" fill="var(--surface)" stroke="var(--muted)" stroke-width="1.2" stroke-linejoin="round"/>`;
  g += line("waterline", x0, Y.water, end, Y.water, 'stroke="var(--water)" stroke-width="1.5"');
  g += line("bottom", x0, Y.bottom, end, Y.bottom, 'stroke="var(--muted)" stroke-width="2"');
  g += `<rect data-zone="zone1" x="${transducerX}" y="${Y.zoneBar}" width="${c(border - transducerX)}" height="8" fill="var(--bad)" opacity="0.45"/>`;
  g += `<rect data-zone="zone2" x="${border}" y="${Y.zoneBar}" width="${c(end - border)}" height="8" fill="var(--water)" opacity="0.8"/>`;
  g += line(
    "centreline",
    centreX,
    28,
    centreX,
    Y.borderEnd,
    'stroke="var(--muted)" stroke-width="1" stroke-dasharray="3 3"',
  );
  g += line(
    "border",
    border,
    Y.water,
    border,
    Y.borderEnd,
    'stroke="var(--fg)" stroke-width="1.5"',
  );
  g += line(
    "tip-drop",
    tipX,
    30,
    tipX,
    Y.bottom,
    'stroke="var(--accent)" stroke-width="1.2" stroke-dasharray="2 3"',
  );
  const x = (dx: number): number => c(anglerX + dx);
  const ink = `stroke="var(--fg)" stroke-width="${FIGURE.outline}" stroke-linecap="round"`;
  const stroke = (part: string, [dx1, y1, dx2, y2]: readonly [number, number, number, number]) =>
    line(part, x(dx1), y1, x(dx2), y2, ink);
  const outlined = 'fill="var(--surface)" stroke="var(--fg)"';
  const t = FIGURE.torso;
  g += `<circle data-part="angler" cx="${anglerX}" cy="${FIGURE.head.y}" r="${FIGURE.head.r}" ${outlined} stroke-width="${FIGURE.outline}"/>`;
  g += `<path data-part="torso" d="M ${x(-t.hipHalf)} ${t.hipY} L ${x(-t.shoulderHalf)} ${t.shoulderY} Q ${x(0)} ${t.collarY} ${x(t.shoulderHalf)} ${t.shoulderY} L ${x(t.hipHalf)} ${t.hipY} Z" ${outlined} stroke-width="${FIGURE.outline}" stroke-linejoin="round"/>`;
  g += stroke("legs", [-FIGURE.leg.hipHalf, t.hipY, -FIGURE.leg.footHalf, Y.feet]);
  g += stroke("legs", [FIGURE.leg.hipHalf, t.hipY, FIGURE.leg.footHalf, Y.feet]);
  g += stroke("arms", FIGURE.nearArm);
  g += stroke("arms", FIGURE.farUpper);
  g += stroke("arms", FIGURE.farLower);
  // The rod: only what fits before the tip is drawn (SPEC 5.3.2), so nothing of it is past the tip.
  const reachOut = tipX - anglerX;
  const handleTo = x(FIGURE.handle.to);
  const handleEnd = Math.min(handleTo, tipX);
  if (reachOut > HANDLE_MIN_TIP) {
    g += line(
      "handle",
      x(FIGURE.handle.from),
      Y.hand,
      handleEnd,
      Y.hand,
      `stroke="var(--muted)" stroke-width="${FIGURE.handle.width}" stroke-linecap="round"`,
    );
  }
  if (tipX > handleTo) {
    g += line(
      "rod",
      handleTo,
      Y.hand,
      tipX,
      Y.hand,
      `stroke="var(--fg)" stroke-width="${FIGURE.blank.width}"`,
    );
  }
  // A guide is drawn only where it lies on the blank, clear of the round end of the handle and of the dot of the tip.
  const guideFrom = handleTo + halfOf(FIGURE.handle.width) + GUIDE_REACH;
  const guideTo = tipX - FIGURE.tip.r - GUIDE_REACH;
  for (const share of FIGURE.guide.shares) {
    const gx = c(handleTo + (tipX - handleTo) * share);
    if (gx >= guideFrom && gx <= guideTo) {
      g += `<circle data-part="guide" cx="${gx}" cy="${FIGURE.guide.y}" r="${FIGURE.guide.r}" fill="none" stroke="var(--fg)" stroke-width="${FIGURE.guide.width}"/>`;
    }
  }
  if (reachOut >= REEL_MIN_TIP) {
    g += `<circle data-part="reel" cx="${x(FIGURE.reel.dx)}" cy="${FIGURE.reel.y}" r="${FIGURE.reel.r}" ${outlined} stroke-width="${FIGURE.reel.width}"/>`;
  }
  g += `<circle data-part="tip" cx="${tipX}" cy="${Y.hand}" r="${FIGURE.tip.r}" fill="var(--accent)"/>`;
  const mark = TRANSDUCER_MARK;
  g += `<polygon data-part="transducer" points="${c(transducerX - mark.half)},${markTop} ${c(transducerX + mark.half)},${markTop} ${transducerX},${c(markTop + mark.height)}" fill="var(--fg)" stroke-linejoin="round"/>`;
  const transducerText = "transducer";
  const transducerEndsRight =
    transducerX + TRANSDUCER_LABEL_GAP + transducerText.length * LABEL_CHAR_PX > LABEL_LIMIT;
  g += label(
    transducerX + (transducerEndsRight ? -TRANSDUCER_LABEL_GAP : TRANSDUCER_LABEL_GAP),
    c(markTop + mark.height),
    transducerText,
    (transducerEndsRight ? ' text-anchor="end"' : "") + halo,
  );
  g += label(x0 + 4, Y.title, "Vertical jigging / rod tip reach");
  const tipText = `rod tip ${f.m(r.tip)}`;
  const tipEndsRight = tipX + 6 + tipText.length * LABEL_CHAR_PX > LABEL_LIMIT;
  g += label(
    tipX + (tipEndsRight ? -6 : 6),
    Y.tipLabel,
    tipText,
    tipEndsRight ? ' text-anchor="end"' : "",
  );
  const borderText = `border ${f.m(r.zone1)}`;
  const borderEndsRight = border + 5 + borderText.length * LABEL_CHAR_PX > LABEL_LIMIT;
  g += label(
    border + (borderEndsRight ? -5 : 5),
    Y.borderLabel,
    borderText,
    (borderEndsRight ? ' text-anchor="end"' : "") + halo,
  );
  g += label(centreX + 5, Y.centreLabel, "centreline", halo);
  g += `<rect data-part="key1" x="6" y="${Y.keyOne - 8}" width="8" height="8" fill="var(--bad)" opacity="0.45"/>`;
  g += label(18, Y.keyOne, ZONE1_LABEL);
  g += `<rect data-part="key2" x="6" y="${Y.keyTwo - 8}" width="8" height="8" fill="var(--water)" opacity="0.8"/>`;
  g += label(18, Y.keyTwo, ZONE2_LABEL);
  // The depth (SPEC 5.3): a line with an arrowhead at each end in the left margin, from the water line to
  // the bottom, and its figure in the water above the bottom. The figure starts at the left of the frame, or to the
  // right of the border when it would run over the border and fits to the right of it.
  const depthLine = DEPTH_MARK.x;
  g += line(
    "depth-line",
    depthLine,
    Y.water,
    depthLine,
    Y.bottom,
    'stroke="var(--fg)" stroke-width="1"',
  );
  const arrowTip = (part: string, tipY: number, baseY: number): string =>
    `<polygon data-part="${part}" points="${depthLine - DEPTH_MARK.half},${baseY} ${depthLine + DEPTH_MARK.half},${baseY} ${depthLine},${tipY}" fill="var(--fg)"/>`;
  g += arrowTip("depth-top", Y.water, Y.water + DEPTH_MARK.length);
  g += arrowTip("depth-bottom", Y.bottom, Y.bottom - DEPTH_MARK.length);
  const depthText = `depth ${f.m(r.depth)}`;
  const depthWidth = depthText.length * LABEL_CHAR_PX;
  const depthAtLeft = x0 + DEPTH_TEXT_INSET;
  const depthRuns = depthAtLeft + depthWidth > border - 5;
  const depthToRight = depthRuns && border + 5 + depthWidth <= LABEL_LIMIT;
  g += label(depthToRight ? border + 5 : depthAtLeft, Y.depthLabel, depthText, halo);
  g += label(6, Y.note, "down: not to scale", "", "var(--muted)");
  return g;
}

// ---------------------------------------------------------------------------
// The dock test
// ---------------------------------------------------------------------------

const row = (name: string, value: string): string => `<div><dt>${name}</dt><dd>${value}</dd></div>`;

/** The rows of what the unit's cursor distance should read against the screen, or nothing without a target on the bottom. */
export function dockRows(f: Formatter, H: number, R: number): string {
  const g = fold(H, R);
  if (!g) return "";
  return [
    row("Grid line on the screen", f.m(R)),
    row("Cursor distance should read about", f.m(g.x)),
    row("Screen − depth would give", f.m(g.landing)),
    row("The shortcut is short by", f.m(g.short)),
  ].join("");
}

// ---------------------------------------------------------------------------
// What the view writes
// ---------------------------------------------------------------------------

/** What `mythView` reads of the page. */
export interface MythInput {
  readonly settings: Pick<Settings, "dep">;
  readonly local: SectionLocal;
  readonly fmt: Formatter;
}

function localNumber(local: SectionLocal, id: string): number {
  const v = local[id];
  return typeof v === "number" ? v : Number.NaN;
}

const SHOWN = (text: string): ElementPatch => ({ text, hidden: false });
const NONE: ElementPatch = { text: "", hidden: true };

/**
 * The page's formatter for a unit system with the digits and the decimal point
 * of English, one per system. The figure that the page shows for a length is
 * read back as a number from this text and not from the text of the page's own
 * locale, whose digits (ar-EG), decimal mark and minus sign (sv-SE) `Number`
 * does not read. It is the same figure: `len` rounds to the same decimals in
 * every locale.
 */
const plainByUnit = new Map<string, Formatter>();
const plain = (f: Formatter): Formatter => {
  let p = plainByUnit.get(f.system);
  if (!p) {
    p = createFormatter("en", f.system);
    plainByUnit.set(f.system, p);
  }
  return p;
};

/** The figure the page shows for a length in metres, as a number in the unit of the page. */
const seen = (f: Formatter, metres: number): number => Number(plain(f).len(metres));

/**
 * How far a length reaches past an edge, written in the unit of the page, on
 * the figures the page shows for the two, with the decimals of the longer one;
 * empty when they show the same or the length is short of the edge, so that a
 * stretch is never named as 0.0 (SPEC 5.3.3).
 */
function pastShown(f: Formatter, metres: number, edge: number): string {
  const d = seen(f, metres) - seen(f, edge);
  if (!(d > 1e-9)) return "";
  const decimals = plain(f).len(metres).split(".")[1]?.length ?? 0;
  return `${f.num(d, decimals)} ${f.unit}`;
}

/** The text under the reach figure: where the border of Zone 1 and Zone 2 lies and how the rod tip lies against it. */
function reachNote(f: Formatter, H: number, r: Reach): string {
  const head = `At ${f.m(H)} deep, the border between Zone 1 and Zone 2 is ${f.m(r.zone1)} from the transducer`;
  // A tip shown as under 0 is on the far side of the transducer: none of Zone 1 is under it.
  if (seen(f, r.tip) < 0)
    return `${head}; your rod tip is ${f.m(-r.tip)} on the far side of the transducer, so all of Zone 1 is beyond your rod tip.`;
  const beyond = pastShown(f, r.zone1, r.tip);
  if (beyond !== "")
    return `${head}; your rod tip reaches ${f.m(r.tip)}, inside Zone 1, so the last ${beyond} of Zone 1 is beyond your rod tip.`;
  // Equal figures shown for the tip and the border: the tip is at the border as far as the figures tell.
  const where = pastShown(f, r.tip, r.zone1) === "" ? "is at it" : "is past it, in Zone 2";
  return `${head}: your rod tip (${f.m(r.tip)}) ${where}, so all of Zone 1 is under your rod tip.`;
}

/** The line that puts the reading of the page against the rod tip. */
function castLine(f: Formatter, H: number, R: number, r: Reach): string {
  const g = fold(H, R);
  if (!g) return "";
  const lead = `Your reading is ${f.m(g.x)} from the transducer`;
  const past = pastShown(f, g.x, r.tip);
  return past === ""
    ? `${lead}: it is under your rod tip.`
    : `${lead}: cast ${past} past your rod tip.`;
}

/** The rows of the reach figures. */
function reachRows(f: Formatter, r: Reach): string {
  const beyond = pastShown(f, r.zone1, r.tip);
  return [
    row("Rod tip, from the transducer", f.m(r.tip)),
    row("Border of Zone 1 and Zone 2 (0.75 × depth)", f.m(r.zone1)),
    row("Zone 1 beyond your rod tip", beyond === "" ? "none" : beyond),
    row(
      "All of Zone 1 is under your rod tip down to about",
      seen(f, r.until) > 0 ? f.m(r.until) : "none",
    ),
  ].join("");
}

/**
 * The elements of the myth-busting figures. Every element of `MYTH_KEYS` is
 * written each time. The false path and the dock figures follow the depth and
 * the reading; the reach follows the depth and the three fields of its panel.
 */
export function mythView(input: MythInput): SectionView {
  const { local, fmt: f } = input;
  const H = input.settings.dep;
  const R = localNumber(local, "ssR");
  const width = localNumber(local, FIELD_BOAT_WIDTH);
  const transducer = localNumber(local, FIELD_TRANSDUCER);
  const offset = localNumber(local, FIELD_OFFSET);
  const rod = localNumber(local, FIELD_ROD);
  const g = finite(H) && H > 0 ? fold(H, R) : null;
  const message = reachError(width, offset, rod, transducer, f.unit);
  const r = reach(H, width, offset, rod, transducer);
  return {
    "sketch-myth": { html: g ? foldPath(H, R) : "" },
    "myth-note": g ? SHOWN(foldLabel(f, H, R)) : NONE,
    "reach-err": { text: message, hidden: message === "" },
    "reach-svg": { html: r ? reachSvg(f, width, offset, r) : "" },
    "reach-res": { html: r ? reachRows(f, r) : "" },
    "reach-note": r ? SHOWN(reachNote(f, H, r)) : NONE,
    "reach-cast": r && g ? SHOWN(castLine(f, H, R, r)) : NONE,
    "dock-res": g ? { html: dockRows(f, H, R), hidden: false } : { html: "", hidden: true },
  };
}
