import type { ContourEntity, Point } from '../types/cad';

export interface SlopeVector {
  id: string;
  from: Point;
  to: Point;
  highElevM: number;
  lowElevM: number;
  riseM: number;
  runM: number;
  slopePercent: number;
  ratioText: string;
  angleDeg: number;
}

/**
 * Exact scale ratio for matching a traced polygon/site boundary to a known real-world area.
 * Base map pixel dimensions remain fixed, so changing `pixelsPerMeter` by `sqrt(current / target)`
 * scales traced meter coordinates by `sqrt(target / current)` and area by `target / current`.
 */
export function calculatePixelsPerMeterForTargetArea(
  currentPpm: number,
  currentAreaSqM: number,
  targetAreaSqM: number
): number | null {
  if (
    !Number.isFinite(currentPpm) ||
    currentPpm <= 0 ||
    !Number.isFinite(currentAreaSqM) ||
    currentAreaSqM <= 0 ||
    !Number.isFinite(targetAreaSqM) ||
    targetAreaSqM <= 0
  ) {
    return null;
  }
  const next = currentPpm * Math.sqrt(currentAreaSqM / targetAreaSqM);
  return Math.max(0.5, Math.min(2000, Math.round(next * 1000) / 1000));
}

/** Sample a smooth Catmull-Rom spline polyline through contour vertices (open curve). */
export function buildSmoothContourPoints(
  points: Point[],
  subdivisions = 8
): Point[] {
  if (points.length <= 2 || subdivisions <= 1) {
    return points.map((p) => ({ x: p.x, y: p.y }));
  }
  const out: Point[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    for (let step = 0; step < subdivisions; step++) {
      const t = step / subdivisions;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y =
        0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * t +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      out.push({ x, y });
    }
  }
  out.push({ x: points[points.length - 1].x, y: points[points.length - 1].y });
  return out;
}

/** Total arc length in meters of an open polyline. */
export function contourLengthM(points: Point[]): number {
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    total += Math.hypot(
      points[i + 1].x - points[i].x,
      points[i + 1].y - points[i].y
    );
  }
  return total;
}

/**
 * Find the arc-length midpoint of a contour line and its tangent angle in degrees,
 * normalized to [-90, 90] so elevation labels never render upside down.
 */
export function computeContourMidpointAndTangent(points: Point[]): {
  point: Point;
  angleDeg: number;
} {
  if (points.length === 0) return { point: { x: 0, y: 0 }, angleDeg: 0 };
  if (points.length === 1) return { point: { ...points[0] }, angleDeg: 0 };

  const sampled = buildSmoothContourPoints(points, 8);
  const total = contourLengthM(sampled);
  if (total < 1e-6) return { point: { ...sampled[0] }, angleDeg: 0 };

  const target = total * 0.5;
  let acc = 0;
  for (let i = 0; i < sampled.length - 1; i++) {
    const a = sampled[i];
    const b = sampled[i + 1];
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (acc + segLen >= target || i === sampled.length - 2) {
      const localT = segLen > 1e-6 ? Math.max(0, Math.min(1, (target - acc) / segLen)) : 0;
      const point = {
        x: a.x + (b.x - a.x) * localT,
        y: a.y + (b.y - a.y) * localT,
      };
      let angleDeg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      while (angleDeg > 90) angleDeg -= 180;
      while (angleDeg < -90) angleDeg += 180;
      return { point, angleDeg };
    }
    acc += segLen;
  }

  return { point: { ...sampled[Math.floor(sampled.length / 2)] }, angleDeg: 0 };
}

function closestPointOnSegment(p: Point, a: Point, b: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return { x: a.x, y: a.y };
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return { x: a.x + dx * t, y: a.y + dy * t };
}

function closestPointOnPolyline(p: Point, pts: Point[]): Point {
  if (pts.length === 0) return { x: p.x, y: p.y };
  if (pts.length === 1) return { x: pts[0].x, y: pts[0].y };
  let best = pts[0];
  let bestDistSq = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const candidate = closestPointOnSegment(p, pts[i], pts[i + 1]);
    const dSq = (candidate.x - p.x) ** 2 + (candidate.y - p.y) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = candidate;
    }
  }
  return best;
}

/**
 * Compute downhill slope arrows between adjacent contour lines on the same level.
 * Each higher contour pairs with the closest lower contour that differs in elevation.
 */
export function computeSlopeVectorsBetweenContours(
  contours: ContourEntity[]
): SlopeVector[] {
  const active = contours.filter(
    (c) => c.showSlopeArrow !== false && c.points.length >= 2
  );
  if (active.length < 2) return [];

  const vectors: SlopeVector[] = [];
  const usedPairs = new Set<string>();

  for (const upper of active) {
    const upperMid = computeContourMidpointAndTangent(upper.points).point;
    let bestLower: ContourEntity | null = null;
    let bestTarget: Point | null = null;
    let bestRun = Infinity;

    for (const lower of active) {
      if (lower.id === upper.id) continue;
      if (lower.elevationM >= upper.elevationM - 1e-4) continue;
      const lowerSampled = buildSmoothContourPoints(lower.points, 6);
      const targetPt = closestPointOnPolyline(upperMid, lowerSampled);
      const runM = Math.hypot(targetPt.x - upperMid.x, targetPt.y - upperMid.y);
      if (runM < 0.25) continue;
      if (runM < bestRun) {
        bestRun = runM;
        bestLower = lower;
        bestTarget = targetPt;
      }
    }

    if (!bestLower || !bestTarget) continue;
    const pairKey = `${upper.id}->${bestLower.id}`;
    if (usedPairs.has(pairKey)) continue;
    usedPairs.add(pairKey);

    const riseM = upper.elevationM - bestLower.elevationM;
    const slopePercent = (riseM / bestRun) * 100;
    const ratioDenom = Math.max(0.1, bestRun / riseM);
    const ratioText =
      ratioDenom >= 10 ? `1:${Math.round(ratioDenom)}` : `1:${ratioDenom.toFixed(1)}`;
    const angleDeg =
      (Math.atan2(bestTarget.y - upperMid.y, bestTarget.x - upperMid.x) * 180) /
      Math.PI;

    vectors.push({
      id: pairKey,
      from: upperMid,
      to: bestTarget,
      highElevM: upper.elevationM,
      lowElevM: bestLower.elevationM,
      riseM: Math.round(riseM * 100) / 100,
      runM: Math.round(bestRun * 100) / 100,
      slopePercent: Math.round(slopePercent * 10) / 10,
      ratioText,
      angleDeg,
    });
  }

  return vectors;
}

export function formatElevationLabel(elevationM: number): string {
  const sign = elevationM > 0 ? '+' : '';
  const val = Math.abs(elevationM % 1) < 1e-4 ? elevationM.toFixed(1) : elevationM.toFixed(2);
  return `${sign}${val}m`;
}
