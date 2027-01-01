import type {
  BubbleEntity,
  CadEntity,
  LevelConfig,
  Point,
  StructuralGridConfig,
  WallEntity,
  ZoneEntity,
} from '../types/cad';
import {
  calculatePolygonArea,
  distanceBetween,
  isBuildableEnvelopeEntity,
  roundTo,
} from './geometry';
import {
  buildPathGeometry,
  computeParkingBay,
  offsetPolygonInward,
} from './step6Geometry';

export interface ProgramScheduleRow {
  id: string;
  label: string;
  type: 'zone' | 'bubble';
  levelId: string;
  levelName: string;
  category: string;
  targetAreaSqM: number | null;
  actualAreaSqM: number;
  variancePct: number | null;
  color: string;
}

export interface FeasibilitySummary {
  siteAreaSqM: number;
  buildableAreaSqM: number;
  hasExplicitSiteBoundary: boolean;
  buildingFootprintSqM: number;
  siteCoveragePct: number | null;
  totalGfaSqM: number;
  far: number | null;
  vehicularAreaSqM: number;
  pedestrianAreaSqM: number;
  parkingStallCount: number;
  greenOpenSpaceSqM: number;
  greenOpenSpacePct: number | null;
  scheduleRows: ProgramScheduleRow[];
}

export function calculateFeasibilitySummary(
  entities: CadEntity[],
  levels: LevelConfig[]
): FeasibilitySummary {
  const levelMap = new Map(levels.map((l) => [l.id, l]));
  const groundLevelId =
    levels.find((l) => l.isGround)?.id ?? levels[0]?.id ?? 'level-0';

  const siteBoundaries = entities.filter(
    (e): e is ZoneEntity => e.type === 'zone' && Boolean(e.isSiteBoundary)
  );
  const siteAreaSqM = siteBoundaries.reduce(
    (sum, sb) => sum + sb.metrics.areaSqM,
    0
  );

  const buildableEnvelopes = entities.filter(isBuildableEnvelopeEntity);
  const buildableAreaSqM = buildableEnvelopes.reduce(
    (sum, env) => sum + env.metrics.areaSqM,
    0
  );

  // Buildable envelopes serve as the site floor — never double-count them as building footprint or GFA
  const programmableZones = entities.filter(
    (e): e is ZoneEntity =>
      e.type === 'zone' &&
      !e.isSiteBoundary &&
      !isBuildableEnvelopeEntity(e) &&
      e.zoneCategory !== 'green'
  );

  const bubbles = entities.filter((e): e is BubbleEntity => e.type === 'bubble');

  // Building footprint = Ground Floor zones (excluding site boundary & green/open space)
  const groundZones = programmableZones.filter(
    (z) => z.levelId === groundLevelId
  );
  const buildingFootprintSqM = groundZones.reduce(
    (sum, z) => sum + z.metrics.areaSqM,
    0
  );

  // Total Gross Floor Area across all levels (zones take priority; if a level only has bubbles we still track them separately in schedule)
  const totalGfaSqM = programmableZones.reduce(
    (sum, z) => sum + z.metrics.areaSqM,
    0
  );

  const siteCoveragePct =
    siteAreaSqM > 0 ? roundTo((buildingFootprintSqM / siteAreaSqM) * 100, 1) : null;
  const far =
    siteAreaSqM > 0 ? roundTo(totalGfaSqM / siteAreaSqM, 2) : null;

  const scheduleRows: ProgramScheduleRow[] = [];

  for (const z of entities) {
    if (z.type === 'zone' && !z.isSiteBoundary && !isBuildableEnvelopeEntity(z)) {
      const target = z.targetAreaSqM ?? null;
      const actual = z.metrics.areaSqM;
      const variancePct =
        target && target > 0 ? roundTo(((actual - target) / target) * 100, 1) : null;
      scheduleRows.push({
        id: z.id,
        label: z.label,
        type: 'zone',
        levelId: z.levelId,
        levelName: levelMap.get(z.levelId)?.shortName ?? 'Ground',
        category: z.zoneCategory ?? 'General',
        targetAreaSqM: target,
        actualAreaSqM: actual,
        variancePct,
        color: z.style.stroke,
      });
    } else if (z.type === 'bubble') {
      const target = z.targetAreaSqM ?? null;
      const actual = z.metrics.areaSqM;
      const variancePct =
        target && target > 0 ? roundTo(((actual - target) / target) * 100, 1) : null;
      scheduleRows.push({
        id: z.id,
        label: z.label,
        type: 'bubble',
        levelId: z.levelId,
        levelName: levelMap.get(z.levelId)?.shortName ?? 'Ground',
        category: z.zoneCategory ?? 'Program',
        targetAreaSqM: target,
        actualAreaSqM: actual,
        variancePct,
        color: z.style.stroke,
      });
    }
  }

  // Hardscape & Circulation areas (Vehicular roads + Parking stalls vs Pedestrian walkways)
  let vehicularAreaSqM = 0;
  let pedestrianAreaSqM = 0;
  let parkingStallCount = 0;

  for (const e of entities) {
    if (e.type === 'path') {
      const geom = buildPathGeometry(
        e.points,
        e.widthM,
        Boolean(e.curved),
        e.filletRadiusM ?? 2.5
      );
      if (e.pathKind === 'vehicular') {
        vehicularAreaSqM += geom.areaSqM;
      } else {
        pedestrianAreaSqM += geom.areaSqM;
      }
    } else if (e.type === 'parking') {
      const bay = computeParkingBay(
        e.points,
        e.stallWidthM,
        e.stallLengthM,
        e.angleDeg,
        e.side ?? 'left',
        {
          includeAisle: e.includeAisle,
          aisleWidthM: e.aisleWidthM,
          doubleLoaded: e.doubleLoaded,
          fillGreenery: e.fillGreenery,
        }
      );
      vehicularAreaSqM += bay.totalAreaSqM;
      parkingStallCount += bay.stallCount;
    }
  }

  const greenOpenSpaceSqM = Math.max(
    0,
    siteAreaSqM - buildingFootprintSqM - vehicularAreaSqM - pedestrianAreaSqM
  );
  const greenOpenSpacePct =
    siteAreaSqM > 0 ? roundTo((greenOpenSpaceSqM / siteAreaSqM) * 100, 1) : null;

  return {
    siteAreaSqM: roundTo(siteAreaSqM, 2),
    buildableAreaSqM: roundTo(buildableAreaSqM, 2),
    hasExplicitSiteBoundary: siteBoundaries.length > 0,
    buildingFootprintSqM: roundTo(buildingFootprintSqM, 2),
    siteCoveragePct,
    totalGfaSqM: roundTo(totalGfaSqM, 2),
    far,
    vehicularAreaSqM: roundTo(vehicularAreaSqM, 2),
    pedestrianAreaSqM: roundTo(pedestrianAreaSqM, 2),
    parkingStallCount,
    greenOpenSpaceSqM: roundTo(greenOpenSpaceSqM, 2),
    greenOpenSpacePct,
    scheduleRows,
  };
}

/**
 * Compute an inner buildable envelope polygon inset from any Site Boundary
 * (rectangular, angled, trapezoidal, or concave L-shaped) using true 2D inward edge offsetting.
 */
export function computeSetbackPolygon(
  boundaryPoints: Point[],
  setbacks: { front: number; rear: number; left: number; right: number }
): { ok: true; points: Point[]; areaSqM: number } | { ok: false; error: string } {
  if (boundaryPoints.length < 3) {
    return { ok: false, error: 'Site boundary needs at least 3 vertices.' };
  }
  // Preserve exact expected error messages for tiny rectangles
  const minX = Math.min(...boundaryPoints.map((p) => p.x));
  const maxX = Math.max(...boundaryPoints.map((p) => p.x));
  const minY = Math.min(...boundaryPoints.map((p) => p.y));
  const maxY = Math.max(...boundaryPoints.map((p) => p.y));
  const width = maxX - minX;
  const height = maxY - minY;
  const f = Math.max(0, setbacks.front);
  const r = Math.max(0, setbacks.rear);
  const l = Math.max(0, setbacks.left);
  const rt = Math.max(0, setbacks.right);

  if (l + rt >= width - 0.5) {
    return { ok: false, error: 'Left + Right setbacks exceed site width.' };
  }
  if (f + r >= height - 0.5) {
    return { ok: false, error: 'Front + Rear setbacks exceed site depth.' };
  }

  // Exact rectangle shortcut
  if (
    boundaryPoints.length === 4 &&
    Math.abs(calculatePolygonArea(boundaryPoints) - width * height) < 1
  ) {
    const x0 = roundTo(minX + l, 2);
    const x1 = roundTo(maxX - rt, 2);
    const y0 = roundTo(minY + r, 2);
    const y1 = roundTo(maxY - f, 2);
    const pts: Point[] = [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ];
    return { ok: true, points: pts, areaSqM: roundTo(calculatePolygonArea(pts), 2) };
  }

  // True inward miter/bevel offset for irregular, concave, and angled site boundaries
  return offsetPolygonInward(boundaryPoints, { front: f, rear: r, left: l, right: rt });
}

/** Snap a point in world meters onto the configured Structural Grid */
export function snapPointToStructuralGrid(
  pt: Point,
  grid: StructuralGridConfig
): Point {
  if (!grid.enabled || !grid.snapEnabled) return pt;
  const sx = Math.max(0.5, grid.spacingXM);
  const sy = Math.max(0.5, grid.spacingYM);
  return {
    x: roundTo(grid.originX + Math.round((pt.x - grid.originX) / sx) * sx, 2),
    y: roundTo(grid.originY + Math.round((pt.y - grid.originY) / sy) * sy, 2),
  };
}

/** Compute double-line mitered polygon outline for a parametric wall centerline + thickness */
export function buildWallOutlinePolygon(
  points: Point[],
  thicknessM: number
): Point[] {
  if (points.length < 2) return [];
  const halfT = Math.max(0.04, thicknessM / 2);

  // Per-segment unit direction and left normal
  const segDirs: Point[] = [];
  const segNorms: Point[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const ux = len > 1e-6 ? (b.x - a.x) / len : 1;
    const uy = len > 1e-6 ? (b.y - a.y) / len : 0;
    segDirs.push({ x: ux, y: uy });
    segNorms.push({ x: -uy, y: ux });
  }

  const leftSide: Point[] = [];
  const rightSide: Point[] = [];

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (i === 0) {
      leftSide.push({ x: p.x + segNorms[0].x * halfT, y: p.y + segNorms[0].y * halfT });
      rightSide.push({ x: p.x - segNorms[0].x * halfT, y: p.y - segNorms[0].y * halfT });
    } else if (i === points.length - 1) {
      const n = segNorms[segNorms.length - 1];
      leftSide.push({ x: p.x + n.x * halfT, y: p.y + n.y * halfT });
      rightSide.push({ x: p.x - n.x * halfT, y: p.y - n.y * halfT });
    } else {
      const n0 = segNorms[i - 1];
      const n1 = segNorms[i];
      // Average bisector miter vector
      let bx = n0.x + n1.x;
      let by = n0.y + n1.y;
      const bLen = Math.hypot(bx, by);
      if (bLen < 1e-4) {
        leftSide.push({ x: p.x + n1.x * halfT, y: p.y + n1.y * halfT });
        rightSide.push({ x: p.x - n1.x * halfT, y: p.y - n1.y * halfT });
      } else {
        bx /= bLen;
        by /= bLen;
        const dot = bx * n0.x + by * n0.y;
        const miterScale = Math.min(2.4, Math.max(1, 1 / Math.max(0.35, dot)));
        leftSide.push({
          x: p.x + bx * halfT * miterScale,
          y: p.y + by * halfT * miterScale,
        });
        rightSide.push({
          x: p.x - bx * halfT * miterScale,
          y: p.y - by * halfT * miterScale,
        });
      }
    }
  }

  return [...leftSide, ...rightSide.reverse()];
}

export function getWallTotalLength(points: Point[]): number {
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    total += distanceBetween(points[i], points[i + 1]);
  }
  return total;
}

/** Resolve exact world (x, y) and rotation angle (deg) for an opening placed at `offsetM` along a wall */
export function resolveOpeningTransform(
  wall: WallEntity,
  offsetM: number,
  widthM: number
): { x: number; y: number; rotationDeg: number; clampedOffsetM: number } {
  const totalLen = getWallTotalLength(wall.points);
  const halfW = widthM / 2;
  const clampedOffset = Math.max(
    Math.min(halfW, totalLen / 2),
    Math.min(offsetM, Math.max(halfW, totalLen - halfW))
  );

  let traversed = 0;
  for (let i = 0; i < wall.points.length - 1; i++) {
    const a = wall.points[i];
    const b = wall.points[i + 1];
    const segLen = distanceBetween(a, b);
    if (traversed + segLen >= clampedOffset || i === wall.points.length - 2) {
      const t = segLen > 1e-6 ? Math.max(0, Math.min(1, (clampedOffset - traversed) / segLen)) : 0;
      return {
        x: roundTo(a.x + (b.x - a.x) * t, 3),
        y: roundTo(a.y + (b.y - a.y) * t, 3),
        rotationDeg: roundTo((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI, 2),
        clampedOffsetM: roundTo(clampedOffset, 3),
      };
    }
    traversed += segLen;
  }

  return { x: wall.points[0]?.x ?? 0, y: wall.points[0]?.y ?? 0, rotationDeg: 0, clampedOffsetM: 0 };
}

/** Project a world click point onto the nearest wall centerline segment */
export function findNearestWallSnap(
  pt: Point,
  walls: WallEntity[],
  maxDistM = 1.6
): { wall: WallEntity; offsetM: number; distM: number; x: number; y: number; rotationDeg: number } | null {
  let best: {
    wall: WallEntity;
    offsetM: number;
    distM: number;
    x: number;
    y: number;
    rotationDeg: number;
  } | null = null;

  for (const wall of walls) {
    let traversed = 0;
    for (let i = 0; i < wall.points.length - 1; i++) {
      const a = wall.points[i];
      const b = wall.points[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const segLenSq = dx * dx + dy * dy;
      const segLen = Math.sqrt(segLenSq);
      if (segLen < 0.05) continue;

      const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / segLenSq));
      const px = a.x + t * dx;
      const py = a.y + t * dy;
      const distM = Math.hypot(pt.x - px, pt.y - py);

      if (distM <= maxDistM && (!best || distM < best.distM)) {
        best = {
          wall,
          offsetM: roundTo(traversed + t * segLen, 3),
          distM,
          x: roundTo(px, 3),
          y: roundTo(py, 3),
          rotationDeg: roundTo((Math.atan2(dy, dx) * 180) / Math.PI, 2),
        };
      }
      traversed += segLen;
    }
  }

  return best;
}

/** Re-sync all door/window opening coordinates to their parent walls */
export function syncAllOpenings(entities: CadEntity[]): CadEntity[] {
  const wallMap = new Map<string, WallEntity>();
  for (const e of entities) {
    if (e.type === 'wall') wallMap.set(e.id, e);
  }
  return entities.map((e) => {
    if (e.type !== 'opening') return e;
    const parent = wallMap.get(e.wallId);
    if (!parent) return e;
    const tr = resolveOpeningTransform(parent, e.offsetM, e.widthM);
    return {
      ...e,
      x: tr.x,
      y: tr.y,
      rotationDeg: tr.rotationDeg,
      offsetM: tr.clampedOffsetM,
    };
  });
}

/** Generate cached offscreen canvas pattern for crisp architectural zone hatching */
const hatchCache = new Map<string, HTMLCanvasElement>();

export function getHatchPatternCanvas(
  pattern: 'diagonal' | 'cross' | 'dots',
  strokeColor: string
): HTMLCanvasElement {
  const key = `${pattern}:${strokeColor}`;
  const existing = hatchCache.get(key);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = 12;
  canvas.height = 12;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.strokeStyle = strokeColor;
    ctx.fillStyle = strokeColor;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.28;
    if (pattern === 'diagonal') {
      ctx.beginPath();
      ctx.moveTo(0, 12);
      ctx.lineTo(12, 0);
      ctx.moveTo(-6, 6);
      ctx.lineTo(6, -6);
      ctx.moveTo(6, 18);
      ctx.lineTo(18, 6);
      ctx.stroke();
    } else if (pattern === 'cross') {
      ctx.beginPath();
      ctx.moveTo(0, 12);
      ctx.lineTo(12, 0);
      ctx.moveTo(0, 0);
      ctx.lineTo(12, 12);
      ctx.stroke();
    } else if (pattern === 'dots') {
      ctx.beginPath();
      ctx.arc(3, 3, 1.1, 0, Math.PI * 2);
      ctx.arc(9, 9, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  hatchCache.set(key, canvas);
  return canvas;
}
