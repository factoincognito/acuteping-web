/**
 * The geometry that SideScan and All beams compared both need: the earlier
 * page's lines 501 to 516 (`clipBelow`, `sectorPoly`, `ssRange`, `ssAngles`),
 * 1084 to 1088 (`fanPoly`), 1090 to 1093 (`ssCover`) and 1154 to 1160 (`hull`).
 * Nothing here reads the page: what the earlier functions read from it (the
 * field `ssalign`, the number format) is given.
 */
import { NO_VALUE, rad } from "./format";
import type { FanFootprint, Formatter, Point, Polygon, Settings, SideAngles } from "./types";

/** The value of the field `ssalign` that aims the narrower fans around the center line. */
export const ALIGN_CENTER = "center";

/** The number of steps an arc is drawn in. */
const SECTOR_STEPS = 48;

/** The number of steps each long edge of a fan's footprint is drawn in. */
const FAN_STEPS = 40;

/** Under this distance, in metres, a side fan is said to start under the boat (the one limit; `beams.ts` and `sidescan.ts` import it). */
export const NO_GAP_UNDER = 0.005;

/**
 * The part of an outline that is not deeper than `depth`: its corners at or
 * above that line, with a new corner on the line wherever an edge crosses it.
 * A corner exactly on the line is a corner of the result once: an edge that
 * ends or starts on the line crosses it at that corner, which is not added again.
 * A corner whose depth is not a number counts as deeper.
 */
export function clipBelow(poly: Polygon, depth: number): Point[] {
  const out: Point[] = [];
  const first = poly[0];
  if (first === undefined) return out;
  let a = first;
  // Each edge runs from a corner to the next; the last runs back to the first.
  for (const b of [...poly.slice(1), first]) {
    const ain = a[1] <= depth;
    const bin = b[1] <= depth;
    if (ain) out.push(a);
    if (ain !== bin && a[1] !== depth && b[1] !== depth) {
      const t = (depth - a[1]) / (b[1] - a[1]);
      out.push([a[0] + t * (b[0] - a[0]), depth]);
    }
    a = b;
  }
  return out;
}

/**
 * A beam seen from behind or from the side: the sector from the transducer,
 * between the angles `psi1` and `psi2` in radians from straight down, out to
 * `range`, cut off at the bottom at `depth`.
 */
export function sectorPoly(psi1: number, psi2: number, range: number, depth: number): Point[] {
  const poly: Point[] = [[0, 0]];
  for (let k = 0; k <= SECTOR_STEPS; k++) {
    const ps = psi1 + ((psi2 - psi1) * k) / SECTOR_STEPS;
    poly.push([range * Math.sin(ps), range * Math.cos(ps)]);
  }
  return clipBelow(poly, depth);
}

/**
 * The range a side fan is drawn to, in metres: the range of Settings, or the
 * frequency's greatest range `maxr` where that is shorter. A greatest range
 * that is not over zero (zero, a negative one, or one that is not a number)
 * counts as none: a range cannot be shorter than nothing.
 */
export function ssRange(a: Pick<Settings, "ssr">, maxr: number | undefined): number {
  return maxr !== undefined && maxr > 0 ? Math.min(a.ssr, maxr) : a.ssr;
}

/**
 * The edges of the side fan of one frequency. `kf` is the fan's width as a
 * share of the widest fan's, `o` the upper edge of the widest fan in degrees
 * below horizontal and `w` its width in degrees. `align` is the value of the
 * field `ssalign`, or undefined on a page without it: a narrower fan keeps the
 * inner edge of the widest, unless the field says `ALIGN_CENTER`. The upper
 * edge of the fan stops at horizontal (0) whichever the alignment, and the fan
 * keeps its width.
 */
export function ssAngles(kf: number, o: number, w: number, align: string | undefined): SideAngles {
  const w2 = w * kf;
  const o2 = Math.max(0, align !== ALIGN_CENTER ? o + w - w2 : o + w / 2 - w2 / 2);
  return { aOut: rad(o2), aIn: rad(o2 + w2) };
}

/**
 * Where a fan that points straight down meets a flat bottom at the depth `d`:
 * `ang` is its width and `th` its thickness, both in degrees. A depth or a
 * width under 0 is taken as 0 (a point, or a line front to back), so `X` is
 * never negative. A width of 180 degrees or more meets the whole bottom: `X`
 * and `Le` are endless and `pts` is empty, whatever the depth, also one that is
 * not a number. `Lc` does not use the width: it is `depth * tan(th / 2)`, so 0
 * at a depth of 0 or under, and NaN where the depth or the thickness is not a
 * number. Under 180 degrees a depth or a width that is not a number gives NaN
 * for `X` and `Le` and in `pts`, and a thickness that is not a number gives NaN
 * for `Le` and in `pts` and leaves `X`. A thickness is not limited: -20 and 200
 * degrees give a negative `Lc` at a depth over 0, and under 180 degrees a
 * negative `Le`.
 */
export function fanPoly(d: number, ang: number, th: number): FanFootprint {
  const depth = Math.max(d, 0);
  const width = Math.max(ang, 0);
  const Lc = depth * Math.tan(rad(th / 2));
  if (width >= 180) {
    return { pts: [], X: Number.POSITIVE_INFINITY, Lc, Le: Number.POSITIVE_INFINITY };
  }
  const X = depth * Math.tan(rad(width / 2));
  const up: Point[] = [];
  const dn: Point[] = [];
  for (let k = 0; k <= FAN_STEPS; k++) {
    const x = -X + (2 * X * k) / FAN_STEPS;
    const L = Math.hypot(depth, x) * Math.tan(rad(th / 2));
    up.push([x, L]);
    dn.unshift([x, -L]);
  }
  return {
    pts: up.concat(dn),
    X,
    Lc,
    Le: Math.hypot(depth, X) * Math.tan(rad(th / 2)),
  };
}

/**
 * What a side fan covers of the bottom, in words: from `xIn` to `xOut` metres
 * out to each side. A dash where an edge is no distance out from the boat (one
 * under 0 or not a number), or where the outer is nearer than the inner
 * beyond the gap that is called none: the fan then covers no width of bottom
 * to put in words. A fan that starts under the boat (an inner edge under
 * `NO_GAP_UNDER`) covers the strip out to `xOut`, also where `xOut` is a hair
 * nearer than `xIn`, as for a range equal to the depth.
 */
export function ssCover(f: Formatter, xIn: number, xOut: number): string {
  if (!(xIn >= 0 && xOut >= 0)) return NO_VALUE;
  if (xIn < NO_GAP_UNDER) {
    return `${f.m(2 * xOut)} wide strip of bottom: from under the boat out to ${f.m(xOut)} each side`;
  }
  if (xOut < xIn) return NO_VALUE;
  return `2 × ${f.m(xOut - xIn)} of bottom: from ${f.len(xIn)} to ${f.m(xOut)} out each side, with a ${f.m(2 * xIn)} gap under the boat`;
}

/**
 * The cross product of the steps from `o` to `p` and from `o` to `q`: zero when
 * the three are in a line, and its sign says which way they turn.
 */
const cross = (o: Point, p: Point, q: Point): number =>
  (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);

/**
 * Whether the last two points of a chain and `p` are in a line or turn the
 * wrong way, so that the last point of the chain is no corner.
 */
function turnsBack(chain: readonly Point[], p: Point): boolean {
  const o = chain[chain.length - 2];
  const q = chain[chain.length - 1];
  return o !== undefined && q !== undefined && cross(o, q, p) <= 0;
}

/** One side of an outline: of the points, taken in order, those at which it keeps turning one way. */
function chainOf(pts: readonly Point[]): Point[] {
  const chain: Point[] = [];
  for (const p of pts) {
    while (turnsBack(chain, p)) chain.pop();
    chain.push(p);
  }
  return chain;
}

/**
 * The outline around a set of points: its corners from the one with the
 * smallest first coordinate, along the side of the smaller second coordinates
 * to the one with the greatest first coordinate, and back along the other side.
 * Points inside it and on its sides are left out, and so are points that have
 * no position (a coordinate that is not a number). Two points give both; one
 * point, or any number of copies of one, gives that point once.
 */
export function hull(pts: Polygon): Point[] {
  const sorted = pts
    .filter(([x, y]) => !Number.isNaN(x) && !Number.isNaN(y))
    .sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  // Sorted, the first and the last are the same point only where all of them are.
  if (first !== undefined && last !== undefined && first[0] === last[0] && first[1] === last[1]) {
    return [first];
  }
  const lo = chainOf(sorted);
  const up = chainOf(sorted.slice().reverse());
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
