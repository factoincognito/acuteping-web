/**
 * The footprint of a live sonar's slice that passes straight down
 * (`src/footprint.ts`). The distances are checked against the closed form of
 * the geometry the module documents, and the outline that `atGeo` draws from
 * them is checked against the definition of the slice itself: a point of the
 * bottom is in the footprint when the direction from the transducer to it is a
 * direction of the slice, which is worked out here from the direction vector,
 * not from the module's formulas.
 */
import { atGeo } from "./beams";
import {
  footprintOutline,
  isWholeCircle,
  PAST_DOWN,
  passesDown,
  sliceFootprint,
} from "./footprint";
import { deg, rad } from "./format";
import type { Polygon } from "./types";

const H = 10;
const R = 30;
const RMAX = Math.sqrt(R * R - H * H);

/** The footprint of a mount and a thickness in degrees, at depth 10 m and range 30 m. */
const at = (sb: number, t: number, depth = H, rmax = RMAX) =>
  sliceFootprint(rad(sb), rad(t / 2), depth, rmax);

describe("the footprint of a slice (sliceFootprint)", () => {
  // The four examples of the entries: mount and thickness in degrees, the reach ahead and the reach behind
  const examples: [number, number, number, number][] = [
    [85, 40, H / Math.tan(rad(65)), H * Math.tan(rad(15))],
    [89.9, 89.9, H / Math.tan(rad(44.95)), H * Math.tan(rad(44.85))],
    [89.5, 20, H / Math.tan(rad(79.5)), H * Math.tan(rad(9.5))],
    [80, 30, H / Math.tan(rad(65)), H * Math.tan(rad(5))],
  ];

  it.each(examples)(
    "a mount of %s° and a slice of %s°: ahead from straight below, and behind from straight below",
    (sb, t, ahead, behind) => {
      const fp = at(sb, t);
      expect(fp?.ahead.from).toBe(0);
      expect(fp?.ahead.to).toBeCloseTo(ahead, 9);
      expect(fp?.behind?.from).toBe(0);
      expect(fp?.behind?.to).toBeCloseTo(behind, 9);
    },
  );

  it("gives no negative distance for any mount and thickness the page allows", () => {
    for (let sb = 0; sb < 90; sb += 1.5) {
      for (let t = 0.5; t < 90; t += 2.5) {
        for (const depth of [0.01, 1, 10, 12000]) {
          const fp = at(sb, t, depth, 2 * depth);
          for (const reach of [fp?.ahead, fp?.behind]) {
            if (reach) {
              expect(reach.from).toBeGreaterThanOrEqual(-1e-8 * depth);
              expect(reach.to).toBeGreaterThan(reach.from);
            }
          }
        }
      }
    }
  });

  it("keeps the earlier page's band, to the last bit, for a slice that does not pass straight down", () => {
    for (const [sb, t] of [
      [20, 18],
      [0, 90],
      [45, 20],
      [60, 60],
      [89, 2],
    ] as const) {
      const ehi = rad(sb) + rad(t / 2);
      const elo = Math.max(rad(sb) - rad(t / 2), 0);
      const fp = sliceFootprint(rad(sb), rad(t / 2), H, RMAX);
      expect(fp?.behind).toBeNull();
      expect(fp?.ahead.from).toBe(H / Math.tan(ehi));
      expect(fp?.ahead.to).toBe(Math.min(elo > 0 ? H / Math.tan(elo) : Infinity, RMAX));
    }
  });

  it("counts a mount and a thickness that add up to 90° as not passing straight down, however the last bit falls", () => {
    // 70 + 20 and 89.9 + 0.1 come out a last bit over a right angle in radians for some pairs
    for (const [sb, t] of [
      [70, 40],
      [89.9, 0.2],
      [45, 90],
      [89.5, 1],
      [60, 60],
    ] as const) {
      const fp = at(sb, t);
      expect(fp?.behind).toBeNull();
      expect(fp?.ahead.from).toBeGreaterThanOrEqual(-1e-14 * H);
    }
  });

  it("starts a sector behind just past 90°", () => {
    const fp = at(70, 40.0002); // upper edge 90.0001°
    expect(fp?.behind?.to).toBeCloseTo(H * Math.tan(rad(0.0001)), 12);
    expect(fp?.behind?.to).toBeGreaterThan(0);
    expect(fp?.ahead.from).toBe(0);
    expect(passesDown(rad(90) + PAST_DOWN)).toBe(false);
    expect(passesDown(rad(90) + 2 * PAST_DOWN)).toBe(true);
  });

  it("reaches to the end of the range ahead for a slice that starts at horizontal, and cuts the sector behind at the range", () => {
    const flat = at(10, 20); // lower edge 0°, upper 20°: no sector behind
    expect(flat?.ahead.to).toBe(RMAX);
    const steep = at(0, 180 - 0.0001); // is out of what the page allows but must not throw
    expect(steep?.ahead.to).toBe(RMAX);
    const near = sliceFootprint(rad(85), rad(20), 10, 0.5); // reaches 0.5 m along the bottom
    expect(near?.ahead.to).toBe(0.5);
    expect(near?.behind?.to).toBe(0.5);
  });

  it("gives none where the range does not reach the bottom or a value is not a number", () => {
    expect(at(85, 40, H, Number.NaN)).toBeNull();
    expect(at(85, 40, H, 0)).toBeNull();
    expect(sliceFootprint(Number.NaN, rad(20), H, RMAX)).toBeNull();
    expect(sliceFootprint(rad(85), Number.NaN, H, RMAX)).toBeNull();
    expect(sliceFootprint(rad(85), rad(20), Number.NaN, RMAX)).toBeNull();
  });

  it("gives none for a slice that is all behind the boat, which Settings do not allow", () => {
    expect(sliceFootprint(rad(100), rad(5), H, RMAX)).toBeNull();
  });

  it("reaches the whole range behind for a slice that reaches straight up", () => {
    const fp = sliceFootprint(rad(89), rad(91), H, RMAX);
    expect(fp?.behind?.to).toBe(RMAX);
  });

  it("keeps working at the ends of what the page accepts: a depth of 1 mm, of 12,000 m, a thickness of 0.001°", () => {
    const shallow = sliceFootprint(rad(85), rad(20), 0.001, 30);
    expect(shallow?.ahead.to).toBeCloseTo(0.001 / Math.tan(rad(65)), 12);
    expect(shallow?.behind?.to).toBeCloseTo(0.001 * Math.tan(rad(15)), 12);
    const deep = sliceFootprint(rad(85), rad(20), 12000, 12100);
    expect(deep?.ahead.to).toBeCloseTo(12000 / Math.tan(rad(65)), 6);
    expect(deep?.behind?.to).toBeCloseTo(12000 * Math.tan(rad(15)), 6);
    const thin = sliceFootprint(rad(89.9999), rad(0.0005), H, RMAX);
    expect(thin?.behind?.to).toBeCloseTo(H * Math.tan(rad(0.0004)), 12);
  });
});

describe("whether a fan is a whole circle", () => {
  it("is one from a half turn less 1e-9 radians", () => {
    expect(isWholeCircle(Math.PI)).toBe(true);
    expect(isWholeCircle(Math.PI - 1e-10)).toBe(true);
    expect(isWholeCircle(Math.PI - 1e-8)).toBe(false);
  });
});

describe("the outline of a footprint that passes straight down (footprintOutline)", () => {
  const fp = { ahead: { from: 0, to: 5 }, behind: { from: 0, to: 3 } };
  const azsOf = (span: number): number[] => {
    const azs: number[] = [];
    for (let k = 0; k <= 72; k++) azs.push(-span + (2 * span * k) / 72);
    return azs;
  };

  it("is two sectors from the transducer for a fan of at most a quarter turn each side", () => {
    const out = footprintOutline(fp, rad(45), azsOf(rad(45)), false);
    expect(out).toHaveLength(2);
    expect(out[0]?.at(-1)).toEqual([0, 0]);
    expect(out[1]?.at(-1)).toEqual([0, 0]);
    const ahead = out[0] ?? [];
    expect(Math.max(...ahead.map((p) => p[0]))).toBeCloseTo(5, 9);
    const behind = out[1] ?? [];
    expect(Math.min(...behind.map((p) => p[0]))).toBeCloseTo(-3, 9);
  });

  it("is one outline that does not pass the transducer for a wider fan, with the greater radius where the sectors overlap", () => {
    const span = rad(100);
    const out = footprintOutline(fp, span, azsOf(span), false);
    expect(out).toHaveLength(1);
    const outline = out[0] ?? [];
    expect(outline.some((p) => p[0] === 0 && p[1] === 0)).toBe(false);
    // Beside the boat both sectors reach, and the radius there is the greater one
    expect(Math.max(...outline.map((p) => p[0]))).toBeCloseTo(5, 9);
    expect(Math.min(...outline.map((p) => p[0]))).toBeCloseTo(-3, 9);
    const beside = outline.filter(
      (p) => Math.abs(p[1]) > 4.9 && Math.abs(Math.hypot(p[0], p[1]) - 5) < 1e-9,
    );
    expect(beside.length).toBeGreaterThan(0);
  });

  it("reaches as far as the longer sector where the two overlap, whichever it is", () => {
    const span = rad(100);
    for (const [ahead, behind] of [
      [5, 3],
      [3, 5],
    ] as const) {
      const out = footprintOutline(
        { ahead: { from: 0, to: ahead }, behind: { from: 0, to: behind } },
        span,
        azsOf(span),
        false,
      );
      const longer = Math.max(ahead, behind);
      // beside the boat, between 80° and 100° from straight ahead, both sectors cover the bearing
      for (const bearing of [81, 85, 90, 95, 99]) {
        const t = rad(bearing);
        expect(inside(out, 0.99 * longer * Math.cos(t), 0.99 * longer * Math.sin(t))).toBe(true);
        expect(inside(out, 1.02 * longer * Math.cos(t), 1.02 * longer * Math.sin(t))).toBe(false);
      }
      // ahead of the overlap only the sector ahead, behind it only the sector behind
      expect(inside(out, 0.99 * ahead, 0)).toBe(true);
      expect(inside(out, 1.02 * ahead, 0)).toBe(false);
      expect(inside(out, -0.99 * behind, 0)).toBe(true);
      expect(inside(out, -1.02 * behind, 0)).toBe(false);
    }
  });

  it("is a circle of the greater radius for a whole circle", () => {
    const azs = azsOf(Math.PI);
    const out = footprintOutline(fp, Math.PI, azs, true);
    expect(out).toHaveLength(1);
    for (const p of out[0] ?? []) expect(Math.hypot(p[0], p[1])).toBeCloseTo(5, 9);
  });

  it("is a circle of the greater radius also where only the sector behind is longer", () => {
    const out = footprintOutline(
      { ahead: { from: 0, to: 2 }, behind: { from: 0, to: 7 } },
      Math.PI,
      azsOf(Math.PI),
      true,
    );
    for (const p of out[0] ?? []) expect(Math.hypot(p[0], p[1])).toBeCloseTo(7, 9);
  });
});

// ---------------------------------------------------------------------------
// The definition of the slice, against the outline
// ---------------------------------------------------------------------------

/**
 * Whether the point (`x` ahead, `y` to starboard) of the bottom, `depth` below the transducer, is
 * lit by the slice: the direction to it is one of the slice's directions, (cos e cos az, cos e sin az,
 * sin e) for an elevation e from `elo` to `ehi` and a bearing az within `span` of straight ahead,
 * and the range reaches it. Found by turning the direction to the point into e and az, not by the
 * formulas of the module.
 */
function lit(
  x: number,
  y: number,
  depth: number,
  range: number,
  elo: number,
  ehi: number,
  span: number,
): boolean {
  const r = Math.hypot(x, y, depth);
  if (r > range) return false;
  // straight below the transducer every bearing gives the same direction
  if (Math.hypot(x, y) < 1e-9) return elo <= Math.PI / 2 && ehi >= Math.PI / 2;
  const first = Math.asin(depth / r);
  for (const e of [first, Math.PI - first]) {
    // cos e is positive for the first elevation and negative for the second: the bearing is then turned half a turn
    const az = Math.cos(e) >= 0 ? Math.atan2(y, x) : Math.atan2(-y, -x);
    const vx = Math.cos(e) * Math.cos(az);
    const vy = Math.cos(e) * Math.sin(az);
    const vz = Math.sin(e);
    const same =
      Math.abs(vx * r - x) < 1e-6 * r &&
      Math.abs(vy * r - y) < 1e-6 * r &&
      Math.abs(vz * r - depth) < 1e-6 * r;
    if (same && e >= elo - 1e-12 && e <= ehi + 1e-12 && Math.abs(az) <= span + 1e-12) return true;
  }
  return false;
}

/** Whether a point is inside one of the polygons. */
function inside(polygons: readonly Polygon[], x: number, y: number): boolean {
  return polygons.some((poly) => {
    let on = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i] ?? [0, 0];
      const [xj, yj] = poly[j] ?? [0, 0];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) on = !on;
    }
    return on;
  });
}

/** How far a point is from the nearest edge of the polygons. */
function edgeDistance(polygons: readonly Polygon[], x: number, y: number): number {
  let best = Number.POSITIVE_INFINITY;
  for (const poly of polygons) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i] ?? [0, 0];
      const [xj, yj] = poly[j] ?? [0, 0];
      const dx = xj - xi;
      const dy = yj - yi;
      const len2 = dx * dx + dy * dy;
      const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - xi) * dx + (y - yi) * dy) / len2));
      best = Math.min(best, Math.hypot(x - (xi + t * dx), y - (yi + t * dy)));
    }
  }
  return best;
}

describe("the outline of the live sonar modes against the slice itself (atGeo)", () => {
  // mount, thickness, fan width in degrees; the page's examples and the ends of what it allows
  const slices: [number, number][] = [
    [85, 40],
    [89.9, 89.9],
    [89.5, 20],
    [80, 30],
    [70, 40.0002],
    [89.9, 0.3],
    [0, 89],
    [60, 30],
  ];
  const fans = [20, 90, 135, 165, 180];
  const cases = slices.flatMap(([sb, t]) =>
    fans.flatMap((w) =>
      (["S", "W"] as const).map((mode): [string, number, number, number, "S" | "W"] => [
        `mount ${sb}°, slice ${t}°, fan ${w}°, ${mode === "S" ? "flat" : "wide"}`,
        sb,
        t,
        w,
        mode,
      ]),
    ),
  );

  it.each(cases)(
    "%s: a point is inside the outline when the slice lights it",
    (_name, sb, t, w, mode) => {
      const geo = atGeo({ mode, th: t, ang: w }, { dep: H, atr: R, atfa: 45, atsb: sb });
      const span = mode === "W" ? Math.min(2 * rad(w / 2), Math.PI) : rad(w / 2);
      const elo = Math.max(rad(sb - t / 2), 0);
      const ehi = rad(sb + t / 2);
      const polygons = geo.foot ?? [];
      expect(polygons.length).toBeGreaterThan(0);
      const reach = Math.max(...polygons.flatMap((p) => p.map((q) => Math.hypot(q[0], q[1]))), 1);
      const n = 70;
      const step = (2.2 * reach) / n;
      // Between an edge and a point that is this far from it the outline's chords and the grid can differ
      const tolerance = 2 * step + reach * (1 - Math.cos(span / 72));
      let boundary = 0;
      let total = 0;
      for (let i = 0; i <= n; i++) {
        for (let j = 0; j <= n; j++) {
          const x = (i / n - 0.5) * 2.2 * reach;
          const y = (j / n - 0.5) * 2.2 * reach;
          total++;
          const want = lit(x, y, H, R, elo, ehi, span);
          if (want !== inside(polygons, x, y)) {
            // only a cell on the boundary may differ
            expect(edgeDistance(polygons, x, y)).toBeLessThanOrEqual(tolerance);
            boundary++;
          }
        }
      }
      expect(boundary / total).toBeLessThan(0.03);
      // every point the module samples as lit is lit
      for (const [x, y] of geo.pts) {
        expect(lit(x, y, H, R, elo, ehi, span) || edgeDistance(polygons, x, y) <= tolerance).toBe(
          true,
        );
      }
    },
  );

  it("writes no negative reach and no angle over 90° for any of them", () => {
    for (const [sb, t] of slices) {
      const geo = atGeo({ mode: "S", th: t, ang: 135 }, { dep: H, atr: R, atfa: 45, atsb: sb });
      expect(geo.ring?.h1).toBeGreaterThanOrEqual(-1e-12);
      expect(geo.ring?.h2).toBeGreaterThan(0);
      expect(geo.ring?.behind ?? 0).toBeGreaterThanOrEqual(0);
      expect(deg(geo.ring?.span ?? 0)).toBeLessThanOrEqual(180);
    }
  });
});
