import type { Point } from '../types/cad';
import { calculatePolygonArea, distanceBetween, roundTo } from './geometry';

export interface PolygonEdgeInfo {
  index: number;
  start: Point;
  end: Point;
  midpoint: Point;
  lengthM: number;
  /** Compass bearing in degrees (0 = North/-Y, 90 = East/+X, 180 = South/+Y, 270 = West/-X) */
  bearingDeg: number;
  /** Interior corner angle at `start` vertex in degrees (0..360) */
  interiorAngleAtStartDeg: number;
  /** Outward unit normal pointing away from polygon interior */
  outwardNormal: Point;
}

/** Signed shoelace area in canvas Y-down coordinates (>0 means visually clockwise on screen) */
export function signedPolygonArea(points: Point[]): number {
  const n = points.length;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/** Remove consecutive duplicate vertices or duplicate closing vertex */
export function cleanPolygonVertices(points: Point[], eps = 1e-3): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    if (out.length === 0 || distanceBetween(out[out.length - 1], p) > eps) {
      out.push({ x: p.x, y: p.y });
    }
  }
  if (out.length > 2 && distanceBetween(out[0], out[out.length - 1]) <= eps) {
    out.pop();
  }
  return out;
}

/** Normalize polygon winding to positive signed area (clockwise in Y-down canvas coords, CCW in math coords) */
export function ensureConsistentWinding(points: Point[]): Point[] {
  const clean = cleanPolygonVertices(points);
  if (clean.length < 3) return clean;
  return signedPolygonArea(clean) < 0 ? [...clean].reverse() : clean;
}

/**
 * Compute edge lengths, bearings, outward normals, and exact interior corner angles (°)
 * for any simple irregular polygon (convex or concave).
 */
export function computePolygonEdgesAndAngles(rawPoints: Point[]): PolygonEdgeInfo[] {
  const pts = cleanPolygonVertices(rawPoints);
  const n = pts.length;
  if (n < 2) return [];

  const areaSign = signedPolygonArea(pts) >= 0 ? 1 : -1;
  const edges: PolygonEdgeInfo[] = [];

  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const start = pts[i];
    const end = pts[(i + 1) % n];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const len = Math.hypot(dx, dy);
    const ux = len > 1e-6 ? dx / len : 1;
    const uy = len > 1e-6 ? dy / len : 0;

    // Outward normal in Y-down coordinates when signedArea > 0:
    // edge direction (ux, uy) -> interior is to the right (-uy, ux) -> outward is (uy, -ux)
    const outX = areaSign > 0 ? uy : -uy;
    const outY = areaSign > 0 ? -ux : ux;

    // Bearing degrees (0° = North/-Y, 90° = East/+X)
    const bearingDeg = (Math.atan2(dx, -dy) * 180) / Math.PI;
    const normBearing = ((bearingDeg % 360) + 360) % 360;

    // Interior angle at `start` vertex using vectors toward prev and next
    let interiorDeg = 90;
    if (n >= 3) {
      const v1x = prev.x - start.x;
      const v1y = prev.y - start.y;
      const v2x = end.x - start.x;
      const v2y = end.y - start.y;
      const l1 = Math.hypot(v1x, v1y);
      const l2 = Math.hypot(v2x, v2y);
      if (l1 > 1e-6 && l2 > 1e-6) {
        const dot = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2)));
        const angleRad = Math.acos(dot);
        const cross = v1x * v2y - v1y * v2x;
        // When areaSign > 0 (CW on Y-down), a left turn corresponds to convex interior < 180
        const isReflex = areaSign > 0 ? cross > 0 : cross < 0;
        const deg = (angleRad * 180) / Math.PI;
        interiorDeg = isReflex ? 360 - deg : deg;
      }
    }

    edges.push({
      index: i,
      start,
      end,
      midpoint: {
        x: roundTo((start.x + end.x) / 2, 3),
        y: roundTo((start.y + end.y) / 2, 3),
      },
      lengthM: roundTo(len, 2),
      bearingDeg: roundTo(normBearing, 1),
      interiorAngleAtStartDeg: roundTo(interiorDeg, 1),
      outwardNormal: { x: outX, y: outY },
    });
  }

  return edges;
}

/** Update a single edge's exact length in meters by moving its end vertex along the edge direction */
export function setPolygonEdgeLength(
  points: Point[],
  edgeIndex: number,
  newLengthM: number
): Point[] {
  const n = points.length;
  if (n < 3 || edgeIndex < 0 || edgeIndex >= n || !Number.isFinite(newLengthM) || newLengthM < 0.2) {
    return points;
  }
  const next = points.map((p) => ({ ...p }));
  const a = next[edgeIndex];
  const bIdx = (edgeIndex + 1) % n;
  const b = next[bIdx];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const ux = len > 1e-6 ? dx / len : 1;
  const uy = len > 1e-6 ? dy / len : 0;
  next[bIdx] = {
    x: roundTo(a.x + ux * newLengthM, 3),
    y: roundTo(a.y + uy * newLengthM, 3),
  };
  return next;
}

/** Update a single edge's exact bearing angle (0°=N, 90°=E) while preserving its length */
export function setPolygonEdgeBearing(
  points: Point[],
  edgeIndex: number,
  newBearingDeg: number
): Point[] {
  const n = points.length;
  if (n < 3 || edgeIndex < 0 || edgeIndex >= n || !Number.isFinite(newBearingDeg)) {
    return points;
  }
  const next = points.map((p) => ({ ...p }));
  const a = next[edgeIndex];
  const bIdx = (edgeIndex + 1) % n;
  const b = next[bIdx];
  const len = Math.max(0.2, Math.hypot(b.x - a.x, b.y - a.y));
  const rad = (newBearingDeg * Math.PI) / 180;
  next[bIdx] = {
    x: roundTo(a.x + Math.sin(rad) * len, 3),
    y: roundTo(a.y - Math.cos(rad) * len, 3),
  };
  return next;
}

/** Exact infinite line intersection of (p1 + t*d1) and (p2 + u*d2) */
function intersectLines(p1: Point, d1: Point, p2: Point, d2: Point): Point | null {
  const denom = d1.x * d2.y - d1.y * d2.x;
  if (Math.abs(denom) < 1e-7) return null;
  const t = ((p2.x - p1.x) * d2.y - (p2.y - p1.y) * d2.x) / denom;
  return { x: p1.x + t * d1.x, y: p1.y + t * d1.y };
}

/** Check if two open line segments (a,b) and (c,d) strictly cross each other */
function segmentIntersectionParam(
  a: Point,
  b: Point,
  c: Point,
  d: Point
): { t: number; u: number; pt: Point } | null {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const sx = d.x - c.x;
  const sy = d.y - c.y;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-8) return null;
  const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / denom;
  const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / denom;
  if (t > 1e-5 && t < 1 - 1e-5 && u > 1e-5 && u < 1 - 1e-5) {
    return { t, u, pt: { x: a.x + t * rx, y: a.y + t * ry } };
  }
  return null;
}

/** Test whether a polygon has any non-adjacent self-intersecting edges */
export function hasSelfIntersection(points: Point[]): boolean {
  const n = points.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = points[j];
      const d = points[(j + 1) % n];
      if (segmentIntersectionParam(a, b, c, d)) {
        return true;
      }
    }
  }
  return false;
}

/** Compute minimum signed distance from point `p` to any edge of polygon `poly` */
function minDistanceToPolygonEdges(p: Point, poly: Point[]): number {
  let minD = Infinity;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    const projX = a.x + t * dx;
    const projY = a.y + t * dy;
    const d = Math.hypot(p.x - projX, p.y - projY);
    if (d < minD) minD = d;
  }
  return minD;
}

/** Standard ray-casting point-in-polygon check */
export function pointInPolygon(p: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > p.y !== yj > p.y &&
      p.x < ((xj - xi) * (p.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Determine the directional setback (Front, Rear, Left, Right) for an irregular edge
 * based on its outward normal vector in canvas Y-down space (North/Rear = -Y, South/Front = +Y).
 */
function pickDirectionalSetback(
  outwardNormal: Point,
  setbacks: { front: number; rear: number; left: number; right: number }
): number {
  const { front, rear, left, right } = setbacks;
  // Blend smoothly by squared normal components so angled lot lines interpolate accurately
  const nx2 = outwardNormal.x * outwardNormal.x;
  const ny2 = outwardNormal.y * outwardNormal.y;
  const horiz = outwardNormal.x >= 0 ? right : left;
  const vert = outwardNormal.y >= 0 ? front : rear;
  const sum = nx2 + ny2;
  if (sum < 1e-6) return Math.max(0, (front + rear + left + right) / 4);
  return Math.max(0, (nx2 * horiz + ny2 * vert) / sum);
}

/**
 * True 2D inward polygon offset (supports convex, angled, trapezoidal, and concave L-shape parcels).
 * Performs:
 *   1. Consistent winding normalization
 *   2. Per-edge inward normal shifting with directional setback mapping
 *   3. Exact line-line miter intersection with bevel clamping on sharp acute corners
 *   4. Iterative inverted-edge & self-intersection cleanup so output never folds or self-intersects
 */
export function offsetPolygonInward(
  rawPoints: Point[],
  setbacks: { front: number; rear: number; left: number; right: number } | number
): { ok: true; points: Point[]; areaSqM: number } | { ok: false; error: string } {
  const pts = ensureConsistentWinding(rawPoints);
  const n = pts.length;
  if (n < 3) {
    return { ok: false, error: 'Site boundary needs at least 3 vertices.' };
  }

  const sb =
    typeof setbacks === 'number'
      ? {
          front: Math.max(0, setbacks),
          rear: Math.max(0, setbacks),
          left: Math.max(0, setbacks),
          right: Math.max(0, setbacks),
        }
      : {
          front: Math.max(0, setbacks.front),
          rear: Math.max(0, setbacks.rear),
          left: Math.max(0, setbacks.left),
          right: Math.max(0, setbacks.right),
        };
  const uniform = typeof setbacks === 'number' ? Math.max(0, setbacks) : null;

  const maxSetback = Math.max(sb.front, sb.rear, sb.left, sb.right);
  if (maxSetback < 0.01) {
    return {
      ok: true,
      points: pts.map((p) => ({ x: roundTo(p.x, 2), y: roundTo(p.y, 2) })),
      areaSqM: roundTo(calculatePolygonArea(pts), 2),
    };
  }

  const edges = computePolygonEdgesAndAngles(pts);

  // Build shifted infinite edge lines
  interface ShiftedEdge {
    p: Point; // point on shifted line
    d: Point; // unit edge direction
    outN: Point; // unit outward normal
    dist: number; // inward offset distance
  }

  let activeEdges: ShiftedEdge[] = edges.map((e) => {
    const dist = uniform !== null ? uniform : pickDirectionalSetback(e.outwardNormal, sb);
    const dx = e.end.x - e.start.x;
    const dy = e.end.y - e.start.y;
    const len = Math.max(1e-6, Math.hypot(dx, dy));
    return {
      p: {
        x: e.start.x - e.outwardNormal.x * dist,
        y: e.start.y - e.outwardNormal.y * dist,
      },
      d: { x: dx / len, y: dy / len },
      outN: e.outwardNormal,
      dist,
    };
  });

  // Iteratively collapse any inverted edges (where shifted endpoints cross past each other)
  let guard = 0;
  while (activeEdges.length >= 3 && guard < n * 2) {
    guard++;
    const m = activeEdges.length;
    const verts: Point[] = [];

    for (let i = 0; i < m; i++) {
      const prev = activeEdges[(i - 1 + m) % m];
      const curr = activeEdges[i];
      const inter = intersectLines(prev.p, prev.d, curr.p, curr.d);
      if (!inter) {
        // Collinear/parallel edges: use midpoint of shifted anchor
        verts.push({
          x: (prev.p.x + curr.p.x) / 2,
          y: (prev.p.y + curr.p.y) / 2,
        });
      } else {
        verts.push(inter);
      }
    }

    // Find edges whose direction flipped (collapsed due to large setback on narrow notch/bay)
    let collapsedIdx = -1;
    let worstCollapse = 0;
    for (let i = 0; i < m; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % m];
      const proj = (b.x - a.x) * activeEdges[i].d.x + (b.y - a.y) * activeEdges[i].d.y;
      if (proj <= 0.05 && proj < worstCollapse) {
        worstCollapse = proj;
        collapsedIdx = i;
      }
    }

    if (collapsedIdx >= 0 && m > 3) {
      activeEdges = activeEdges.filter((_, idx) => idx !== collapsedIdx);
      continue;
    }

    // Apply bevel clamping only on extreme sharp spikes (acute angles where miter > 2.6 * dist)
    const finalVerts: Point[] = [];
    for (let i = 0; i < m; i++) {
      const prev = activeEdges[(i - 1 + m) % m];
      const curr = activeEdges[i];
      const v = verts[i];
      const localDist = Math.max(prev.dist, curr.dist);
      // Compare against original distance between vertices
      const origShift = Math.hypot(
        v.x - (curr.p.x + curr.outN.x * curr.dist),
        v.y - (curr.p.y + curr.outN.y * curr.dist)
      );
      if (localDist > 0.1 && origShift > localDist * 3.0) {
        // Bevel cut along bisector cap
        const pPrevOnCap = {
          x: v.x - prev.d.x * localDist * 0.35,
          y: v.y - prev.d.y * localDist * 0.35,
        };
        const pCurrOnCap = {
          x: v.x + curr.d.x * localDist * 0.35,
          y: v.y + curr.d.y * localDist * 0.35,
        };
        finalVerts.push(pPrevOnCap, pCurrOnCap);
      } else {
        finalVerts.push(v);
      }
    }

    const cleaned = cleanPolygonVertices(finalVerts, 0.05);
    if (cleaned.length < 3) {
      return { ok: false, error: 'Setbacks are too large for this site boundary.' };
    }

    const origArea = calculatePolygonArea(pts);
    const outArea = calculatePolygonArea(cleaned);
    const outSigned = signedPolygonArea(cleaned);

    // Check validity: positive area, smaller than original, no self-intersection,
    // and vertices lie inside original parcel (within rounding tolerance)
    if (
      outSigned > 0 &&
      outArea > 0.5 &&
      outArea < origArea &&
      !hasSelfIntersection(cleaned)
    ) {
      const allInside = cleaned.every(
        (p) => pointInPolygon(p, pts) || minDistanceToPolygonEdges(p, pts) < 0.08
      );
      if (allInside) {
        return {
          ok: true,
          points: cleaned.map((p) => ({ x: roundTo(p.x, 2), y: roundTo(p.y, 2) })),
          areaSqM: roundTo(outArea, 2),
        };
      }
    }

    // If an extreme concave notch caused an edge fold, remove the most problematic edge and retry
    if (m > 3) {
      activeEdges = activeEdges.filter((_, idx) => idx !== (guard % m));
    } else {
      break;
    }
  }

  return {
    ok: false,
    error: 'Setbacks collapse or self-intersect on this irregular parcel. Reduce setback distances.',
  };
}

/**
 * Ear-clipping triangulation for arbitrary simple polygons (convex & concave, e.g. L-shapes).
 * Returns 0-indexed triangle index triples relative to `pts`.
 */
export function triangulateSimplePolygonEarClip(rawPoints: Point[]): [number, number, number][] {
  const pts = cleanPolygonVertices(rawPoints);
  const n = pts.length;
  if (n < 3) return [];
  if (n === 3) return [[0, 1, 2]];

  const isCW = signedPolygonArea(pts) > 0;
  const indices = pts.map((_, i) => i);
  const tris: [number, number, number][] = [];

  const cross = (a: Point, b: Point, c: Point) =>
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

  const pointInTri = (p: Point, a: Point, b: Point, c: Point): boolean => {
    const c1 = cross(a, b, p);
    const c2 = cross(b, c, p);
    const c3 = cross(c, a, p);
    if (isCW) {
      return c1 >= -1e-7 && c2 >= -1e-7 && c3 >= -1e-7;
    }
    return c1 <= 1e-7 && c2 <= 1e-7 && c3 <= 1e-7;
  };

  let guard = 0;
  while (indices.length > 3 && guard < n * n + 10) {
    guard++;
    let clipped = false;
    const len = indices.length;

    for (let i = 0; i < len; i++) {
      const iPrev = indices[(i - 1 + len) % len];
      const iCurr = indices[i];
      const iNext = indices[(i + 1) % len];

      const a = pts[iPrev];
      const b = pts[iCurr];
      const c = pts[iNext];

      const turn = cross(a, b, c);
      const isConvex = isCW ? turn > 1e-7 : turn < -1e-7;
      if (!isConvex) continue;

      let containsOther = false;
      for (let j = 0; j < len; j++) {
        const idx = indices[j];
        if (idx === iPrev || idx === iCurr || idx === iNext) continue;
        if (pointInTri(pts[idx], a, b, c)) {
          containsOther = true;
          break;
        }
      }

      if (!containsOther) {
        tris.push([iPrev, iCurr, iNext]);
        indices.splice(i, 1);
        clipped = true;
        break;
      }
    }

    if (!clipped) {
      // Degenerate/collinear fallback: clip triangle safely to guarantee termination
      tris.push([indices[0], indices[1], indices[2]]);
      indices.splice(1, 1);
    }
  }

  if (indices.length === 3) {
    tris.push([indices[0], indices[1], indices[2]]);
  }

  return tris;
}

/** Smooth polyline corners with quadratic fillet curves (for curved roads & walkways) */
export function smoothPathPoints(
  points: Point[],
  filletRadiusM = 2.5,
  samplesPerCorner = 6
): Point[] {
  if (points.length < 3 || filletRadiusM <= 0.05) {
    return points.map((p) => ({ x: p.x, y: p.y }));
  }

  const out: Point[] = [{ x: points[0].x, y: points[0].y }];

  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];

    const l1 = distanceBetween(prev, curr);
    const l2 = distanceBetween(curr, next);
    if (l1 < 0.1 || l2 < 0.1) {
      out.push({ x: curr.x, y: curr.y });
      continue;
    }

    const r = Math.min(filletRadiusM, l1 * 0.42, l2 * 0.42);
    const u1x = (prev.x - curr.x) / l1;
    const u1y = (prev.y - curr.y) / l1;
    const u2x = (next.x - curr.x) / l2;
    const u2y = (next.y - curr.y) / l2;

    const pStart = { x: curr.x + u1x * r, y: curr.y + u1y * r };
    const pEnd = { x: curr.x + u2x * r, y: curr.y + u2y * r };

    for (let s = 0; s <= samplesPerCorner; s++) {
      const t = s / samplesPerCorner;
      const omt = 1 - t;
      out.push({
        x: omt * omt * pStart.x + 2 * omt * t * curr.x + t * t * pEnd.x,
        y: omt * omt * pStart.y + 2 * omt * t * curr.y + t * t * pEnd.y,
      });
    }
  }

  const last = points[points.length - 1];
  out.push({ x: last.x, y: last.y });
  return out;
}

/** Build left curb, right curb, and closed ribbon polygon for a parametric vehicular/pedestrian path */
export function buildPathGeometry(
  rawPoints: Point[],
  widthM: number,
  curved = false,
  filletRadiusM = 2.5
): {
  centerline: Point[];
  leftCurb: Point[];
  rightCurb: Point[];
  polygon: Point[];
  lengthM: number;
  areaSqM: number;
} {
  if (rawPoints.length < 2) {
    return { centerline: rawPoints, leftCurb: [], rightCurb: [], polygon: [], lengthM: 0, areaSqM: 0 };
  }
  const centerline = curved ? smoothPathPoints(rawPoints, filletRadiusM, 7) : rawPoints;
  const halfW = Math.max(0.25, widthM / 2);

  const segNorms: Point[] = [];
  let lengthM = 0;
  for (let i = 0; i < centerline.length - 1; i++) {
    const a = centerline[i];
    const b = centerline[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    lengthM += len;
    const ux = len > 1e-6 ? (b.x - a.x) / len : 1;
    const uy = len > 1e-6 ? (b.y - a.y) / len : 0;
    segNorms.push({ x: -uy, y: ux });
  }

  const leftCurb: Point[] = [];
  const rightCurb: Point[] = [];

  for (let i = 0; i < centerline.length; i++) {
    const p = centerline[i];
    if (i === 0) {
      leftCurb.push({ x: p.x + segNorms[0].x * halfW, y: p.y + segNorms[0].y * halfW });
      rightCurb.push({ x: p.x - segNorms[0].x * halfW, y: p.y - segNorms[0].y * halfW });
    } else if (i === centerline.length - 1) {
      const n = segNorms[segNorms.length - 1];
      leftCurb.push({ x: p.x + n.x * halfW, y: p.y + n.y * halfW });
      rightCurb.push({ x: p.x - n.x * halfW, y: p.y - n.y * halfW });
    } else {
      const n0 = segNorms[i - 1];
      const n1 = segNorms[i];
      let bx = n0.x + n1.x;
      let by = n0.y + n1.y;
      const bLen = Math.hypot(bx, by);
      if (bLen < 1e-4) {
        leftCurb.push({ x: p.x + n1.x * halfW, y: p.y + n1.y * halfW });
        rightCurb.push({ x: p.x - n1.x * halfW, y: p.y - n1.y * halfW });
      } else {
        bx /= bLen;
        by /= bLen;
        const dot = bx * n0.x + by * n0.y;
        const miter = Math.min(2.2, Math.max(1, 1 / Math.max(0.35, dot)));
        leftCurb.push({ x: p.x + bx * halfW * miter, y: p.y + by * halfW * miter });
        rightCurb.push({ x: p.x - bx * halfW * miter, y: p.y - by * halfW * miter });
      }
    }
  }

  const polygon = [...leftCurb, ...[...rightCurb].reverse()];
  const areaSqM = roundTo(Math.max(calculatePolygonArea(polygon), lengthM * widthM * 0.92), 2);
  return {
    centerline,
    leftCurb,
    rightCurb,
    polygon,
    lengthM: roundTo(lengthM, 2),
    areaSqM,
  };
}

export interface ParkingStallGeometry {
  index: number;
  corners: [Point, Point, Point, Point];
  center: Point;
}

export const DEFAULT_AISLE_WIDTH_BY_ANGLE: Record<90 | 60 | 45, number> = {
  90: 6.0,
  60: 5.0,
  45: 4.0,
};

export interface ParkingStallOptions {
  /** Include a drive aisle strip along the frontage edge of the stalls */
  includeAisle?: boolean;
  /** Drive aisle clear width in meters (defaults to standard width for angle) */
  aisleWidthM?: number;
  /** Add a mirrored row of stalls on the opposite side of the drive aisle */
  doubleLoaded?: boolean;
  /** Fill unused triangular wedges, leftover tail pockets, and bend gaps with greenery islands */
  fillGreenery?: boolean;
}

export interface ParkingBayGeometry {
  stalls: ParkingStallGeometry[];
  stallCount: number;
  baselineLengthM: number;
  /** Paved hardscape area (stalls + drive aisles, excluding greenery islands) */
  totalAreaSqM: number;
  /** All drive aisle polygons across segments and bend connectors */
  aislePolygons: Point[][];
  /** All drive aisle centerlines across segments */
  aisleCenterlines: Array<[Point, Point]>;
  aisleWidthM: number;
  /** Landscape greenery polygons filling dead angled wedges and bend pockets */
  greeneryPolygons: Point[][];
  greeneryAreaSqM: number;
  /** Primary/first drive aisle polygon (convenience alias for single-segment callers) */
  aislePolygon: Point[] | null;
  /** Primary/first drive aisle centerline (convenience alias for single-segment callers) */
  aisleCenterline: [Point, Point] | null;
}

/** Round polygon points cleanly and drop consecutive near-duplicates */
function cleanPolygon(raw: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of raw) {
    const rp = { x: roundTo(p.x, 3), y: roundTo(p.y, 3) };
    if (out.length === 0) {
      out.push(rp);
    } else {
      const prev = out[out.length - 1];
      if (Math.hypot(rp.x - prev.x, rp.y - prev.y) > 0.05) {
        out.push(rp);
      }
    }
  }
  if (
    out.length > 2 &&
    Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) <= 0.05
  ) {
    out.pop();
  }
  return out;
}

function tryPushGreenery(
  target: Point[][],
  raw: Point[],
  minAreaSqM = 0.25
): number {
  const poly = cleanPolygon(raw);
  if (poly.length < 3) return 0;
  if (hasSelfIntersection(poly)) return 0;
  const area = calculatePolygonArea(poly);
  if (area < minAreaSqM) return 0;
  target.push(poly);
  return area;
}

/**
 * Generate standard or angled parking stalls along a single baseline [pA..pB].
 * Supports 90° perpendicular, 60° angled, and 45° echelon stalls, stall lengths up to 20m,
 * optional drive aisle between opposing angled stall rows, and automatic greenery infill
 * polygons for unused angled wedges and leftover end strips.
 */
export function computeParkingStalls(
  pA: Point,
  pB: Point,
  stallWidthM = 2.5,
  stallLengthM = 5.0,
  angleDeg: 90 | 60 | 45 = 90,
  side: 'left' | 'right' = 'left',
  options?: ParkingStallOptions
): ParkingBayGeometry {
  const dx = pB.x - pA.x;
  const dy = pB.y - pA.y;
  const baseLen = Math.hypot(dx, dy);
  const w = Math.max(1.8, stallWidthM);
  const l = Math.min(20, Math.max(3.5, stallLengthM));
  const includeAisle = Boolean(options?.includeAisle);
  const doubleLoaded = includeAisle && Boolean(options?.doubleLoaded);
  const fillGreenery = options?.fillGreenery !== false;
  const resolvedAisleW = Math.min(
    12,
    Math.max(3.0, options?.aisleWidthM ?? DEFAULT_AISLE_WIDTH_BY_ANGLE[angleDeg])
  );

  const thetaRad = (angleDeg * Math.PI) / 180;
  const sinT = Math.max(0.5, Math.sin(thetaRad));
  const cosT = Math.cos(thetaRad);
  const depthPerp = l * sinT;
  const shear = l * cosT;
  // Curb-front width consumed by one angled stall
  const curbPitch = w / sinT;

  if (baseLen < curbPitch * 0.85) {
    const greeneryPolygons: Point[][] = [];
    let greeneryAreaSqM = 0;
    if (fillGreenery && baseLen >= 0.5) {
      const ux0 = dx / baseLen;
      const uy0 = dy / baseLen;
      const sSign = side === 'right' ? -1 : 1;
      const nx0 = -uy0 * sSign;
      const ny0 = ux0 * sSign;
      greeneryAreaSqM += tryPushGreenery(greeneryPolygons, [
        pA,
        pB,
        { x: pB.x + nx0 * depthPerp, y: pB.y + ny0 * depthPerp },
        { x: pA.x + nx0 * depthPerp, y: pA.y + ny0 * depthPerp },
      ]);
    }
    return {
      stalls: [],
      stallCount: 0,
      baselineLengthM: roundTo(baseLen, 2),
      totalAreaSqM: 0,
      aislePolygons: [],
      aisleCenterlines: [],
      aislePolygon: null,
      aisleCenterline: null,
      aisleWidthM: resolvedAisleW,
      greeneryPolygons,
      greeneryAreaSqM: roundTo(greeneryAreaSqM, 2),
    };
  }

  const ux = dx / baseLen;
  const uy = dy / baseLen;
  const sideSign = side === 'right' ? -1 : 1;
  const nx = -uy * sideSign;
  const ny = ux * sideSign;

  // Direction along Row 1 stall depth into parking bay
  const vx = ux * cosT + nx * sinT;
  const vy = uy * cosT + ny * sinT;

  // Reserve extra longitudinal projection so last angled stall stays within baseline
  const count = Math.max(1, Math.floor((baseLen - Math.abs(cosT) * l * 0.35) / curbPitch));
  const usedLen = count * curbPitch;
  const stalls: ParkingStallGeometry[] = [];
  const greeneryPolygons: Point[][] = [];
  let greeneryAreaSqM = 0;

  for (let i = 0; i < count; i++) {
    const startOffset = i * curbPitch;
    const c0: Point = { x: pA.x + ux * startOffset, y: pA.y + uy * startOffset };
    const c1: Point = { x: c0.x + ux * curbPitch, y: c0.y + uy * curbPitch };
    const c2: Point = { x: c1.x + vx * l, y: c1.y + vy * l };
    const c3: Point = { x: c0.x + vx * l, y: c0.y + vy * l };
    stalls.push({
      index: i,
      corners: [
        { x: roundTo(c0.x, 3), y: roundTo(c0.y, 3) },
        { x: roundTo(c1.x, 3), y: roundTo(c1.y, 3) },
        { x: roundTo(c2.x, 3), y: roundTo(c2.y, 3) },
        { x: roundTo(c3.x, 3), y: roundTo(c3.y, 3) },
      ],
      center: {
        x: roundTo((c0.x + c1.x + c2.x + c3.x) / 4, 3),
        y: roundTo((c0.y + c1.y + c2.y + c3.y) / 4, 3),
      },
    });
  }

  // Row 1 greenery infill: start angled wedge + leftover tail pocket
  if (fillGreenery) {
    if (shear > 0.25) {
      greeneryAreaSqM += tryPushGreenery(greeneryPolygons, [
        pA,
        { x: pA.x + nx * depthPerp, y: pA.y + ny * depthPerp },
        { x: pA.x + vx * l, y: pA.y + vy * l },
      ]);
    }
    const tailGap = baseLen - usedLen;
    if (tailGap > 0.25) {
      const lastC1: Point = { x: pA.x + ux * usedLen, y: pA.y + uy * usedLen };
      const lastC2: Point = { x: lastC1.x + vx * l, y: lastC1.y + vy * l };
      const endOuter: Point = { x: pB.x + nx * depthPerp, y: pB.y + ny * depthPerp };
      if (tailGap >= shear - 0.05) {
        greeneryAreaSqM += tryPushGreenery(greeneryPolygons, [
          lastC1,
          pB,
          endOuter,
          lastC2,
        ]);
      } else {
        // Slanted stall reaches past pB at outer corner — fill exact triangular curb corner
        const t = tailGap / Math.max(0.05, shear);
        const edgeHit: Point = {
          x: lastC1.x + vx * (l * t),
          y: lastC1.y + vy * (l * t),
        };
        greeneryAreaSqM += tryPushGreenery(greeneryPolygons, [lastC1, pB, edgeHit]);
      }
    }
  }

  let aislePolygon: Point[] | null = null;
  let aisleCenterline: [Point, Point] | null = null;
  let aisleAreaSqM = 0;

  if (includeAisle) {
    // Aisle projects opposite to Row 1 stalls along (-nx, -ny)
    const ox = -nx * resolvedAisleW;
    const oy = -ny * resolvedAisleW;
    const pA2: Point = { x: pA.x + ox, y: pA.y + oy };
    const pB2: Point = { x: pB.x + ox, y: pB.y + oy };
    aislePolygon = [
      { x: roundTo(pA.x, 3), y: roundTo(pA.y, 3) },
      { x: roundTo(pB.x, 3), y: roundTo(pB.y, 3) },
      { x: roundTo(pB2.x, 3), y: roundTo(pB2.y, 3) },
      { x: roundTo(pA2.x, 3), y: roundTo(pA2.y, 3) },
    ];
    aisleCenterline = [
      { x: roundTo(pA.x + ox * 0.5, 3), y: roundTo(pA.y + oy * 0.5, 3) },
      { x: roundTo(pB.x + ox * 0.5, 3), y: roundTo(pB.y + oy * 0.5, 3) },
    ];
    aisleAreaSqM = baseLen * resolvedAisleW;

    if (doubleLoaded) {
      // Mirrored opposing row across the aisle so both angles enter the drive aisle
      const vx2 = ux * cosT - nx * sinT;
      const vy2 = uy * cosT - ny * sinT;
      for (let i = 0; i < count; i++) {
        const startOffset = i * curbPitch;
        const c0: Point = { x: pA2.x + ux * startOffset, y: pA2.y + uy * startOffset };
        const c1: Point = { x: c0.x + ux * curbPitch, y: c0.y + uy * curbPitch };
        const c2: Point = { x: c1.x + vx2 * l, y: c1.y + vy2 * l };
        const c3: Point = { x: c0.x + vx2 * l, y: c0.y + vy2 * l };
        stalls.push({
          index: count + i,
          corners: [
            { x: roundTo(c0.x, 3), y: roundTo(c0.y, 3) },
            { x: roundTo(c1.x, 3), y: roundTo(c1.y, 3) },
            { x: roundTo(c2.x, 3), y: roundTo(c2.y, 3) },
            { x: roundTo(c3.x, 3), y: roundTo(c3.y, 3) },
          ],
          center: {
            x: roundTo((c0.x + c1.x + c2.x + c3.x) / 4, 3),
            y: roundTo((c0.y + c1.y + c2.y + c3.y) / 4, 3),
          },
        });
      }

      // Row 2 greenery infill: mirrored start wedge + leftover tail pocket
      if (fillGreenery) {
        if (shear > 0.25) {
          greeneryAreaSqM += tryPushGreenery(greeneryPolygons, [
            pA2,
            { x: pA2.x - nx * depthPerp, y: pA2.y - ny * depthPerp },
            { x: pA2.x + vx2 * l, y: pA2.y + vy2 * l },
          ]);
        }
        const tailGap = baseLen - usedLen;
        if (tailGap > 0.25) {
          const lastC1: Point = { x: pA2.x + ux * usedLen, y: pA2.y + uy * usedLen };
          const lastC2: Point = { x: lastC1.x + vx2 * l, y: lastC1.y + vy2 * l };
          const endOuter: Point = { x: pB2.x - nx * depthPerp, y: pB2.y - ny * depthPerp };
          if (tailGap >= shear - 0.05) {
            greeneryAreaSqM += tryPushGreenery(greeneryPolygons, [
              lastC1,
              pB2,
              endOuter,
              lastC2,
            ]);
          } else {
            const t = tailGap / Math.max(0.05, shear);
            const edgeHit: Point = {
              x: lastC1.x + vx2 * (l * t),
              y: lastC1.y + vy2 * (l * t),
            };
            greeneryAreaSqM += tryPushGreenery(greeneryPolygons, [lastC1, pB2, edgeHit]);
          }
        }
      }
    }
  }

  return {
    stalls,
    stallCount: stalls.length,
    baselineLengthM: roundTo(baseLen, 2),
    totalAreaSqM: roundTo(stalls.length * w * l + aisleAreaSqM, 2),
    aislePolygons: aislePolygon ? [aislePolygon] : [],
    aisleCenterlines: aisleCenterline ? [aisleCenterline] : [],
    aislePolygon,
    aisleCenterline,
    aisleWidthM: resolvedAisleW,
    greeneryPolygons,
    greeneryAreaSqM: roundTo(greeneryAreaSqM, 2),
  };
}

/**
 * Generate a multi-segment irregular parking bay following any polyline boundary (2+ vertices).
 * Automatically trims inner bend overlaps, bridges drive aisles cleanly around corners,
 * and fills outer bend wedges, angled end triangles, and leftover strips with greenery islands.
 */
export function computeParkingBay(
  points: Point[],
  stallWidthM = 2.5,
  stallLengthM = 5.0,
  angleDeg: 90 | 60 | 45 = 90,
  side: 'left' | 'right' = 'left',
  options?: ParkingStallOptions
): ParkingBayGeometry {
  if (points.length < 2) {
    return {
      stalls: [],
      stallCount: 0,
      baselineLengthM: 0,
      totalAreaSqM: 0,
      aislePolygons: [],
      aisleCenterlines: [],
      aislePolygon: null,
      aisleCenterline: null,
      aisleWidthM: Math.min(
        12,
        Math.max(3.0, options?.aisleWidthM ?? DEFAULT_AISLE_WIDTH_BY_ANGLE[angleDeg])
      ),
      greeneryPolygons: [],
      greeneryAreaSqM: 0,
    };
  }
  if (points.length === 2) {
    return computeParkingStalls(
      points[0],
      points[1],
      stallWidthM,
      stallLengthM,
      angleDeg,
      side,
      options
    );
  }

  const w = Math.max(1.8, stallWidthM);
  const l = Math.min(20, Math.max(3.5, stallLengthM));
  const includeAisle = Boolean(options?.includeAisle);
  const doubleLoaded = includeAisle && Boolean(options?.doubleLoaded);
  const fillGreenery = options?.fillGreenery !== false;
  const resolvedAisleW = Math.min(
    12,
    Math.max(3.0, options?.aisleWidthM ?? DEFAULT_AISLE_WIDTH_BY_ANGLE[angleDeg])
  );
  const thetaRad = (angleDeg * Math.PI) / 180;
  const depthPerp = l * Math.max(0.5, Math.sin(thetaRad));
  const sideSign = side === 'right' ? -1 : 1;

  // Build valid non-degenerate segments
  const rawSegs: Array<{
    pA: Point;
    pB: Point;
    len: number;
    ux: number;
    uy: number;
    nx: number;
    ny: number;
  }> = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) continue;
    const ux = dx / len;
    const uy = dy / len;
    rawSegs.push({
      pA: a,
      pB: b,
      len,
      ux,
      uy,
      nx: -uy * sideSign,
      ny: ux * sideSign,
    });
  }

  if (rawSegs.length === 0) {
    return computeParkingStalls(points[0], points[1], w, l, angleDeg, side, options);
  }
  if (rawSegs.length === 1) {
    return computeParkingStalls(rawSegs[0].pA, rawSegs[0].pB, w, l, angleDeg, side, options);
  }

  // Compute safe setback trim distances at each interior corner so stalls on the inner bend never overlap
  const startTrims = new Array<number>(rawSegs.length).fill(0);
  const endTrims = new Array<number>(rawSegs.length).fill(0);

  for (let i = 0; i < rawSegs.length - 1; i++) {
    const s1 = rawSegs[i];
    const s2 = rawSegs[i + 1];
    const dot = Math.max(-1, Math.min(1, s1.ux * s2.ux + s1.uy * s2.uy));
    const turnRad = Math.acos(dot);
    if (turnRad < 0.03) continue; // Nearly collinear

    // Positive cross means turning toward (s1.nx, s1.ny) -> Row 1 is on the INNER bend
    const crossNormal =
      (s1.ux * s2.uy - s1.uy * s2.ux) * sideSign;
    const tanHalf = Math.min(2.2, Math.tan(turnRad / 2));

    // Reserve miter clearance for whichever side is concave
    let innerClearance = 0;
    if (crossNormal > 0) {
      innerClearance = depthPerp * tanHalf * 0.92;
    } else if (includeAisle) {
      innerClearance = (resolvedAisleW + (doubleLoaded ? depthPerp : 0)) * tanHalf * 0.9;
    }

    const t1 = Math.min(s1.len * 0.35, innerClearance);
    const t2 = Math.min(s2.len * 0.35, innerClearance);
    endTrims[i] = t1;
    startTrims[i + 1] = t2;
  }

  const allStalls: ParkingStallGeometry[] = [];
  const allAisles: Point[][] = [];
  const allCenterlines: Array<[Point, Point]> = [];
  const allGreenery: Point[][] = [];
  let totalBaselineLen = 0;
  let totalPavedArea = 0;
  let totalGreeneryArea = 0;

  for (let i = 0; i < rawSegs.length; i++) {
    const seg = rawSegs[i];
    totalBaselineLen += seg.len;
    const trimmedA: Point = {
      x: seg.pA.x + seg.ux * startTrims[i],
      y: seg.pA.y + seg.uy * startTrims[i],
    };
    const trimmedB: Point = {
      x: seg.pB.x - seg.ux * endTrims[i],
      y: seg.pB.y - seg.uy * endTrims[i],
    };

    const segBay = computeParkingStalls(
      trimmedA,
      trimmedB,
      w,
      l,
      angleDeg,
      side,
      {
        includeAisle,
        aisleWidthM: resolvedAisleW,
        doubleLoaded,
        fillGreenery,
      }
    );

    const baseIdx = allStalls.length;
    for (const s of segBay.stalls) {
      allStalls.push({ ...s, index: baseIdx + s.index });
    }
    totalPavedArea += segBay.totalAreaSqM;

    if (segBay.aislePolygon) {
      allAisles.push(segBay.aislePolygon);
    }
    if (segBay.aisleCenterline) {
      allCenterlines.push(segBay.aisleCenterline);
    }
    for (const g of segBay.greeneryPolygons) {
      allGreenery.push(g);
    }
    totalGreeneryArea += segBay.greeneryAreaSqM;

    // Corner bridge (drive aisle knuckle) & landscape greenery wedge filling bend gap
    if (i < rawSegs.length - 1) {
      const next = rawSegs[i + 1];
      const vertex = seg.pB;

      const s1EndB: Point = trimmedB;
      const s2StartA: Point = {
        x: next.pA.x + next.ux * startTrims[i + 1],
        y: next.pA.y + next.uy * startTrims[i + 1],
      };

      const s1Row1Out: Point = {
        x: s1EndB.x + seg.nx * depthPerp,
        y: s1EndB.y + seg.ny * depthPerp,
      };
      const s2Row1Out: Point = {
        x: s2StartA.x + next.nx * depthPerp,
        y: s2StartA.y + next.ny * depthPerp,
      };

      const crossNormal = (seg.ux * next.uy - seg.uy * next.ux) * sideSign;

      // Outer bend greenery island for Row 1 (when turning away from Row 1)
      if (fillGreenery) {
        if (crossNormal < -0.05) {
          totalGreeneryArea += tryPushGreenery(allGreenery, [
            s1EndB,
            s1Row1Out,
            s2Row1Out,
            s2StartA,
            vertex,
          ]);
        } else if (crossNormal > 0.05 && (endTrims[i] > 0.25 || startTrims[i + 1] > 0.25)) {
          // Small inner corner landscaped refuge where stalls were trimmed back
          totalGreeneryArea += tryPushGreenery(allGreenery, [
            s1EndB,
            vertex,
            s2StartA,
          ]);
        }
      }

      if (includeAisle) {
        const s1AisleOut: Point = {
          x: s1EndB.x - seg.nx * resolvedAisleW,
          y: s1EndB.y - seg.ny * resolvedAisleW,
        };
        const s2AisleOut: Point = {
          x: s2StartA.x - next.nx * resolvedAisleW,
          y: s2StartA.y - next.ny * resolvedAisleW,
        };
        const bridge = cleanPolygon([s1EndB, s2StartA, s2AisleOut, s1AisleOut]);
        if (bridge.length >= 3 && !hasSelfIntersection(bridge)) {
          const bArea = calculatePolygonArea(bridge);
          if (bArea > 0.15) {
            allAisles.push(bridge);
            totalPavedArea += bArea;
          }
        }
        // Connect centerlines cleanly through corner midpoint
        allCenterlines.push([
          {
            x: roundTo((s1EndB.x + s1AisleOut.x) / 2, 3),
            y: roundTo((s1EndB.y + s1AisleOut.y) / 2, 3),
          },
          {
            x: roundTo((s2StartA.x + s2AisleOut.x) / 2, 3),
            y: roundTo((s2StartA.y + s2AisleOut.y) / 2, 3),
          },
        ]);

        // Outer bend greenery island for Row 2 (double-loaded opposing row)
        if (doubleLoaded && fillGreenery) {
          const s1Row2Out: Point = {
            x: s1AisleOut.x - seg.nx * depthPerp,
            y: s1AisleOut.y - seg.ny * depthPerp,
          };
          const s2Row2Out: Point = {
            x: s2AisleOut.x - next.nx * depthPerp,
            y: s2AisleOut.y - next.ny * depthPerp,
          };
          if (crossNormal > 0.05) {
            totalGreeneryArea += tryPushGreenery(allGreenery, [
              s1AisleOut,
              s1Row2Out,
              s2Row2Out,
              s2AisleOut,
            ]);
          }
        }
      }
    }
  }

  return {
    stalls: allStalls,
    stallCount: allStalls.length,
    baselineLengthM: roundTo(totalBaselineLen, 2),
    totalAreaSqM: roundTo(totalPavedArea, 2),
    aislePolygons: allAisles,
    aisleCenterlines: allCenterlines,
    aislePolygon: allAisles[0] ?? null,
    aisleCenterline: allCenterlines[0] ?? null,
    aisleWidthM: resolvedAisleW,
    greeneryPolygons: allGreenery,
    greeneryAreaSqM: roundTo(totalGreeneryArea, 2),
  };
}

export interface PolylineSegmentInfo {
  index: number;
  start: Point;
  end: Point;
  midpoint: Point;
  lengthM: number;
  /** Compass bearing in degrees (0 = North/-Y, 90 = East/+X, 180 = South/+Y, 270 = West/-X) */
  bearingDeg: number;
  /** Unit normal perpendicular to segment (left side in Y-down canvas coords) */
  normal: Point;
  /** Corner angle (°) at `start` vertex between previous and current segment (null for first segment) */
  cornerAngleAtStartDeg: number | null;
}

/**
 * Compute per-segment lengths, compass bearings, perpendicular normals, and
 * corner bend angles (°) for an open polyline path (pedestrian or vehicular).
 */
export function computePolylineSegmentsAndAngles(
  points: Point[]
): PolylineSegmentInfo[] {
  const n = points.length;
  if (n < 2) return [];

  const segments: PolylineSegmentInfo[] = [];
  for (let i = 0; i < n - 1; i++) {
    const start = points[i];
    const end = points[i + 1];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const len = Math.hypot(dx, dy);
    const ux = len > 1e-6 ? dx / len : 1;
    const uy = len > 1e-6 ? dy / len : 0;

    // Perpendicular unit normal for pill offset (upward for horizontal right-going segment)
    const normal: Point = { x: uy, y: -ux };

    // Compass bearing degrees (0° = North/-Y, 90° = East/+X)
    const bearingDeg = (Math.atan2(dx, -dy) * 180) / Math.PI;
    const normBearing = ((bearingDeg % 360) + 360) % 360;

    let cornerAngleAtStartDeg: number | null = null;
    if (i > 0) {
      const prev = points[i - 1];
      const v1x = prev.x - start.x;
      const v1y = prev.y - start.y;
      const l1 = Math.hypot(v1x, v1y);
      if (l1 > 1e-6 && len > 1e-6) {
        const dot = Math.max(-1, Math.min(1, (v1x * dx + v1y * dy) / (l1 * len)));
        cornerAngleAtStartDeg = roundTo((Math.acos(dot) * 180) / Math.PI, 1);
      }
    }

    segments.push({
      index: i,
      start,
      end,
      midpoint: {
        x: roundTo((start.x + end.x) / 2, 3),
        y: roundTo((start.y + end.y) / 2, 3),
      },
      lengthM: roundTo(len, 2),
      bearingDeg: roundTo(normBearing, 1),
      normal,
      cornerAngleAtStartDeg,
    });
  }

  return segments;
}

/**
 * Update a single path segment's exact length in meters, shifting downstream
 * vertices rigidly so following segment lengths and bends stay intact.
 */
export function setPolylineSegmentLength(
  points: Point[],
  segmentIndex: number,
  newLengthM: number
): Point[] {
  const n = points.length;
  if (
    n < 2 ||
    segmentIndex < 0 ||
    segmentIndex >= n - 1 ||
    !Number.isFinite(newLengthM) ||
    newLengthM < 0.2
  ) {
    return points;
  }
  const a = points[segmentIndex];
  const b = points[segmentIndex + 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const ux = len > 1e-6 ? dx / len : 1;
  const uy = len > 1e-6 ? dy / len : 0;

  const newBx = a.x + ux * newLengthM;
  const newBy = a.y + uy * newLengthM;
  const shiftX = newBx - b.x;
  const shiftY = newBy - b.y;

  return points.map((p, idx) =>
    idx <= segmentIndex
      ? { ...p }
      : { x: roundTo(p.x + shiftX, 3), y: roundTo(p.y + shiftY, 3) }
  );
}

/**
 * Update a single path segment's compass bearing (0°=N, 90°=E) while preserving
 * its length and shifting downstream vertices cleanly.
 */
export function setPolylineSegmentBearing(
  points: Point[],
  segmentIndex: number,
  newBearingDeg: number
): Point[] {
  const n = points.length;
  if (
    n < 2 ||
    segmentIndex < 0 ||
    segmentIndex >= n - 1 ||
    !Number.isFinite(newBearingDeg)
  ) {
    return points;
  }
  const a = points[segmentIndex];
  const b = points[segmentIndex + 1];
  const len = Math.max(0.2, Math.hypot(b.x - a.x, b.y - a.y));
  const rad = (newBearingDeg * Math.PI) / 180;
  const newBx = a.x + Math.sin(rad) * len;
  const newBy = a.y - Math.cos(rad) * len;
  const shiftX = newBx - b.x;
  const shiftY = newBy - b.y;

  return points.map((p, idx) =>
    idx <= segmentIndex
      ? { ...p }
      : { x: roundTo(p.x + shiftX, 3), y: roundTo(p.y + shiftY, 3) }
  );
}

/** Append a new endpoint extending the path along its last segment direction */
export function extendPolyline(points: Point[], extraLengthM = 6): Point[] {
  if (points.length === 0) return points;
  if (points.length === 1) {
    return [
      { ...points[0] },
      { x: roundTo(points[0].x + extraLengthM, 2), y: roundTo(points[0].y, 2) },
    ];
  }
  const prev = points[points.length - 2];
  const last = points[points.length - 1];
  const dx = last.x - prev.x;
  const dy = last.y - prev.y;
  const len = Math.hypot(dx, dy);
  const ux = len > 1e-6 ? dx / len : 1;
  const uy = len > 1e-6 ? dy / len : 0;
  return [
    ...points.map((p) => ({ ...p })),
    {
      x: roundTo(last.x + ux * extraLengthM, 2),
      y: roundTo(last.y + uy * extraLengthM, 2),
    },
  ];
}

