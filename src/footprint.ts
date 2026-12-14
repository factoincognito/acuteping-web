/**
 * The footprint of a live sonar's slice on the bottom, as the page shows it
 * (docs/SPEC.md 2.2): where the slice meets a flat bottom, ahead of the boat
 * and, when the slice reaches past straight down, behind it. The earlier
 * page's `atGeo` (lines 988 to 1029) took the distance H / tan(e) of the
 * slice's lower edge as the inner edge of a ring, which is negative once the
 * lower edge passes straight down, and drew a ring whose outline crossed
 * itself, and wrote a negative distance. Here the footprint is worked out once
 * from the geometry and the outline and the text read it.
 *
 * The geometry. The transducer is at the origin and the bottom is the plane at
 * depth H. A direction of the slice points at elevation e below horizontal and
 * at bearing az from straight ahead; its vector is
 * (cos e cos az, cos e sin az, sin e), as in `atGeo`. The slice holds every e
 * from elo = max(sb - ht, 0) to ehi = sb + ht (the mount `sb` and half the
 * thickness `ht`), for every bearing of the fan. For 0 < e < pi the ray goes
 * down, so it meets the bottom, where its horizontal part is cos e / sin e * H
 * = H / tan(e), taken along the bearing az. This is positive while e < pi/2,
 * and negative once e passes straight down (pi/2): the ray then points behind
 * the boat, and the point it meets is at the distance -H / tan(e) = H *
 * tan(e - pi/2) along the bearing az + pi.
 *
 * So, as e runs from elo to ehi:
 *   - while ehi <= pi/2 the slice points ahead only, and its footprint is the
 *     band from H / tan(ehi) to H / tan(elo) (to infinity where elo is 0), cut
 *     off at the range;
 *   - where ehi > pi/2 the slice holds e = pi/2, which meets the bottom
 *     straight below the transducer, at distance 0. The rays with e up to pi/2
 *     fill the sector ahead from 0 to H / tan(elo); the rays from pi/2 to ehi
 *     fill the sector behind from 0 to -H / tan(ehi). There is no gap between
 *     them and no negative distance.
 * Settings keep the mount below 90 degrees and the thickness over 0, so elo is
 * always under pi/2; for an elo that is not, the slice has no sector ahead,
 * and `sliceFootprint` gives none.
 */
import type { Point, Polygon } from "./types";

/**
 * How far past a right angle, in radians, the upper edge of a slice has to be
 * for the slice to count as passing straight down: a mount and a thickness
 * that add up to 90 degrees in the field can come out a last bit over it in
 * radians, and the page writes that as it always did (a distance of 0). Over
 * this the behind sector is longer than 1e-9 of the depth.
 */
export const PAST_DOWN = 1e-9;

/** Whether a slice whose upper edge is `ehi` radians below horizontal passes straight down. */
export const passesDown = (ehi: number): boolean => ehi > Math.PI / 2 + PAST_DOWN;

/** A stretch of bottom, as distances out from the point straight below the transducer, in metres. */
export interface Reach {
  readonly from: number;
  readonly to: number;
}

/**
 * Where a slice meets the bottom: the band `ahead`, and the sector `behind`
 * the boat, which is there only where the slice reaches past straight down; the
 * band ahead then starts at 0.
 */
export interface SliceFootprint {
  readonly ahead: Reach;
  readonly behind: Reach | null;
}

/**
 * The footprint of a slice at `sb` radians below horizontal and `ht` radians
 * either side of it, on a bottom `H` metres below the transducer, for a range
 * that reaches `rmax` metres along the bottom (NaN where the range does not
 * reach the bottom). Null where the slice does not meet the bottom within the
 * range, or where a value is not a number. A footprint that does not pass
 * straight down is the one the earlier page wrote, to the last bit.
 */
export function sliceFootprint(
  sb: number,
  ht: number,
  H: number,
  rmax: number,
): SliceFootprint | null {
  const elo = Math.max(sb - ht, 0);
  const ehi = sb + ht;
  if (elo >= Math.PI / 2) return null;
  const outer = Math.min(elo > 0 ? H / Math.tan(elo) : Number.POSITIVE_INFINITY, rmax);
  if (!passesDown(ehi)) {
    const inner = H / Math.tan(ehi);
    return outer > inner ? { ahead: { from: inner, to: outer }, behind: null } : null;
  }
  const back = Math.min(ehi < Math.PI ? -H / Math.tan(ehi) : Number.POSITIVE_INFINITY, rmax);
  if (!(outer > 0) || !(back > 0)) return null;
  return { ahead: { from: 0, to: outer }, behind: { from: 0, to: back } };
}

/** How near to a half turn a span still counts as a whole circle (as `EDGE_NUDGE` of `beams.ts`). */
const HALF_TURN_TOLERANCE = 1e-9;

/** Whether the fan's half angle `span`, in radians, is a whole circle. */
export const isWholeCircle = (span: number): boolean => span >= Math.PI - HALF_TURN_TOLERANCE;

/** How far, in radians, either side of an angle the radius of the outline is read for what comes before it and after it. */
const SIDE_STEP = 1e-7;

/** Two angles this near, in radians, are one corner of the outline. */
const SAME_ANGLE = 1e-9;

/** The angle `a` in radians as one in (-pi, pi]. */
function wrapped(a: number): number {
  const turn = 2 * Math.PI;
  let w = a % turn;
  if (w > Math.PI) w -= turn;
  else if (w <= -Math.PI) w += turn;
  return w;
}

/**
 * The outline of the footprint of a slice that passes straight down, as
 * polygons of [ahead, to starboard] in metres. The fan is `span` radians
 * either side of straight ahead for the sector ahead (the bearings `azs`, from
 * -span to span, are where its outline has corners) and the same either side of
 * straight behind for the sector behind; the sectors have radii `ahead.to` and
 * `behind.to`.
 *
 *   - A fan of at most a quarter turn either side: the two sectors only touch
 *     at the transducer, and are two polygons.
 *   - A fan of more than a quarter turn and less than a half turn either side:
 *     the sectors overlap beside the boat, so the outline is one polygon whose
 *     radius at each bearing is the greater of the two sectors' (it does not
 *     cross itself and has no corner at the transducer).
 *   - A whole circle (`whole`): the sectors cover every bearing and the
 *     outline is the circle of the greater radius.
 */
export function footprintOutline(
  fp: SliceFootprint,
  span: number,
  azs: readonly number[],
  whole: boolean,
): Polygon[] {
  const a = fp.ahead.to;
  const b = fp.behind?.to ?? 0;
  if (whole) {
    const r = Math.max(a, b);
    return [azs.map((az): Point => [r * Math.cos(az), r * Math.sin(az)])];
  }
  if (span <= Math.PI / 2) {
    const ahead = azs.map((az): Point => [a * Math.cos(az), a * Math.sin(az)]);
    const behind = azs.map((az): Point => [-b * Math.cos(az), -b * Math.sin(az)]);
    return [
      [...ahead, [0, 0]],
      [...behind, [0, 0]],
    ];
  }
  // Behind covers a bearing t where the angle from straight behind, pi - |t|, is within the span.
  const g = Math.PI - span;
  const radius = (t: number): number =>
    Math.max(Math.abs(t) <= span ? a : 0, Math.abs(t) >= g ? b : 0);
  const angles = [...azs, ...azs.map((az) => wrapped(az + Math.PI))].sort((p, q) => p - q);
  const corners: number[] = [];
  for (const t of angles) {
    const last = corners[corners.length - 1];
    if (last === undefined || t - last > SAME_ANGLE) corners.push(t);
  }
  const outline: Point[] = [];
  for (const t of corners) {
    const before = radius(t - SIDE_STEP);
    const after = radius(t + SIDE_STEP);
    outline.push([before * Math.cos(t), before * Math.sin(t)]);
    if (after !== before) outline.push([after * Math.cos(t), after * Math.sin(t)]);
  }
  return [outline];
}
