/**
 * The myth-busting figures of the SideScan section (roadmap section 2): the
 * false path of "screen distance minus depth" drawn over the sketch of a
 * reading, how far the angler's rod tip reaches against Zone 1, and the figures
 * the dock test checks. Everything is in metres; the formatter turns a length
 * into the unit of the page. Nothing here reads the page.
 */

import { sketchFrame } from "./sidescan";
import type { ElementPatch, Formatter, SectionLocal, SectionView, Settings } from "./types";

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

/** The fields of the reach panel, by id: the boat's width, the standing offset and the rod's length. */
export const FIELD_BOAT_WIDTH = "rbw";
export const FIELD_OFFSET = "rof";
export const FIELD_ROD = "rrod";

/** The farthest screen distance of Zone 1, in depths: there subtracting the depth is no better than the screen distance. */
export const ZONE1_SCREEN = 1.25;

/** How far Zone 1 reaches along the bottom, in depths: √(1.25² − 1). */
export const ZONE1_REACH = Math.sqrt(ZONE1_SCREEN * ZONE1_SCREEN - 1);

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

/** The reach of the rod tip against Zone 1, in metres from the centreline of the boat. */
export interface Reach {
  /** The rod tip: the standing offset plus the rod held level. */
  readonly tip: number;
  /** Where Zone 1 ends along the bottom, 0.75 times the depth. */
  readonly zone1: number;
  /** How much of Zone 1 is beyond the rod tip; 0 when all of it is under it. */
  readonly beyond: number;
  /** Whether all of Zone 1 is under the rod tip. */
  readonly under: boolean;
  /** The depth from which part of Zone 1 is beyond the rod tip. */
  readonly until: number;
}

/** The message of the first field of the reach that fails, or an empty text. */
export function reachError(width: number, offset: number, rod: number): string {
  if (!(width > 0) || !finite(width)) return "The boat width must be a number above 0.";
  if (!(offset >= 0) || !finite(offset)) return "The standing offset must be 0 or more.";
  if (offset > width / 2) return "The standing offset cannot be more than half the boat width.";
  if (!(rod > 0) || !finite(rod)) return "The rod length must be a number above 0.";
  return "";
}

/** The reach for a depth and the three fields, or null when a field or the depth fails. */
export function reach(H: number, width: number, offset: number, rod: number): Reach | null {
  if (reachError(width, offset, rod) !== "" || !finite(H) || !(H > 0)) return null;
  const tip = offset + rod;
  const zone1 = ZONE1_REACH * H;
  return {
    tip,
    zone1,
    beyond: Math.max(0, zone1 - tip),
    under: zone1 <= tip,
    until: tip / ZONE1_REACH,
  };
}

const FRAME = { width: 320, height: 150, left: 24, right: 24 } as const;

/** The width of a character of the figure's text, 10.5 px of a monospace face (SPEC 5.3.3). */
export const LABEL_CHAR_PX = 6.3;

/** A label that would end past this x is anchored to its end instead (SPEC 5.3.3). */
const LABEL_LIMIT = FRAME.width - 6;

/** A coordinate of the figure, to a hundredth. */
const c = (v: number): number => Math.round(v * 100) / 100;

/**
 * The boat from above with the angler, the rod and the band under the rod tip,
 * over the stretch of the bottom that Zone 1 covers, all to one scale across
 * from the centreline of the boat, where the transducer is.
 */
export function reachSvg(f: Formatter, width: number, offset: number, r: Reach): string {
  const x0 = FRAME.left;
  const extent = Math.max(r.zone1, r.tip, width / 2, 0.5);
  const s = (FRAME.width - FRAME.left - FRAME.right) / extent;
  const at = (metres: number): number => c(x0 + metres * s);
  const label = (x: number, y: number, text: string, extra = ""): string =>
    `<text x="${c(x)}" y="${y}" font-family="var(--font-data)" font-size="10.5" fill="var(--fg)"${extra}>${text}</text>`;
  let g = "";
  g += `<rect data-zone="tip" x="${x0}" y="26" width="${c(r.tip * s)}" height="56" fill="var(--accent)" opacity="0.18"/>`;
  g += `<rect data-part="boat" x="${x0}" y="34" width="${c((width / 2) * s)}" height="40" rx="3" fill="var(--surface)" stroke="var(--muted)" stroke-width="1.2"/>`;
  g += `<line x1="${x0}" y1="22" x2="${x0}" y2="86" stroke="var(--muted)" stroke-width="1" stroke-dasharray="3 3"/>`;
  g += `<line x1="${at(offset)}" y1="54" x2="${at(r.tip)}" y2="54" stroke="var(--fg)" stroke-width="2"/>`;
  g += `<circle data-part="angler" cx="${at(offset)}" cy="54" r="5" fill="var(--fg)"/>`;
  g += `<circle cx="${at(r.tip)}" cy="54" r="3" fill="var(--accent)"/>`;
  g += `<rect data-zone="zone1" x="${x0}" y="98" width="${c(r.zone1 * s)}" height="14" fill="var(--bad)" opacity="0.4"/>`;
  g += `<line x1="${at(r.zone1)}" y1="94" x2="${at(r.zone1)}" y2="116" stroke="var(--bad)" stroke-width="2"/>`;
  g += label(x0 + 4, 16, "Vertical jigging / rod tip reach");
  const tipText = `rod tip ${f.m(r.tip)}`;
  const tipX = at(r.tip);
  const endsRight = tipX + 6 + tipText.length * LABEL_CHAR_PX > LABEL_LIMIT;
  g += label(tipX + (endsRight ? -6 : 6), 92, tipText, endsRight ? ' text-anchor="end"' : "");
  g += label(x0 + 4, 130, `Zone 1: bottom out to ${f.m(r.zone1)}`);
  g += label(6, 146, "centreline");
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

/** The figure the page shows for a length in metres, as a number in the unit of the page. */
const seen = (f: Formatter, metres: number): number => Number(f.len(metres).replace(",", "."));

/**
 * How far a length reaches past an edge, written in the unit of the page, on
 * the figures the page shows for the two, with the decimals of the longer one;
 * empty when they show the same or the length is short of the edge, so that a
 * stretch is never named as 0.0 (SPEC 5.3.3).
 */
function pastShown(f: Formatter, metres: number, edge: number): string {
  const d = seen(f, metres) - seen(f, edge);
  if (!(d > 1e-9)) return "";
  const decimals = f.len(metres).split(/[.,]/)[1]?.length ?? 0;
  return `${f.num(d, decimals)} ${f.unit}`;
}

/** The text under the reach figure: how Zone 1 lies against the rod tip. */
function reachNote(f: Formatter, H: number, r: Reach): string {
  const head = `At ${f.m(H)} deep, Zone 1 covers the bottom out to ${f.m(r.zone1)} from the transducer`;
  const beyond = pastShown(f, r.zone1, r.tip);
  return beyond === ""
    ? `${head}: all of it is under your rod tip (${f.m(r.tip)}), so no cast reaches it.`
    : `${head}; your rod tip reaches ${f.m(r.tip)}, so the last ${beyond} of it is beyond your rod tip.`;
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
    row("Rod tip, from the centreline", f.m(r.tip)),
    row("Zone 1 ends (0.75 × depth)", f.m(r.zone1)),
    row("Zone 1 beyond your rod tip", beyond === "" ? "none" : beyond),
    row("All of Zone 1 is under your rod tip down to about", f.m(r.until)),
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
  const offset = localNumber(local, FIELD_OFFSET);
  const rod = localNumber(local, FIELD_ROD);
  const g = finite(H) && H > 0 ? fold(H, R) : null;
  const message = reachError(width, offset, rod);
  const r = reach(H, width, offset, rod);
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
