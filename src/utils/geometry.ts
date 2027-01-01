import type {
  BaseMapConfig,
  BubbleEntity,
  CadEntity,
  ConnectorEdgeAnchor,
  ConnectorEntity,
  ContourEntity,
  CoreEntity,
  ExportCadDocument,
  LayerConfig,
  LevelConfig,
  LineEntity,
  OpeningEntity,
  ParkingEntity,
  PathEntity,
  Point,
  RoomTagEntity,
  StampEntity,
  StructuralGridConfig,
  ViewportState,
  WallEntity,
  ZoneEntity,
} from '../types/cad';

/**
 * Fixed internal canvas unit mapping at zoom = 1.0 (100%).
 * All vector geometry is stored strictly in real-world meters.
 * At 100% zoom, 1 meter renders as BASE_STAGE_PX_PER_METER CSS pixels.
 */
export const BASE_STAGE_PX_PER_METER = 12;

export const STAMP_BASE_RADIUS_M = 2.8;

export function roundTo(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function distanceBetween(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Shoelace formula returning non-negative polygon area in m² */
export function calculatePolygonArea(points: Point[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const current = points[i];
    const next = points[(i + 1) % points.length];
    sum += current.x * next.y - next.x * current.y;
  }
  return Math.abs(sum) / 2;
}

export function calculatePolygonPerimeter(points: Point[]): number {
  if (points.length < 2) return 0;
  let perimeter = 0;
  for (let i = 0; i < points.length; i++) {
    const current = points[i];
    const next = points[(i + 1) % points.length];
    if (points.length === 2 && i === 1) break;
    perimeter += distanceBetween(current, next);
  }
  return perimeter;
}

export function calculateBoundingBox(points: Point[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
} {
  if (points.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  }
  let minX = points[0].x;
  let maxX = points[0].x;
  let minY = points[0].y;
  let maxY = points[0].y;
  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/** Area-weighted polygon centroid (falls back to average vertex for degenerate shapes) */
export function calculatePolygonCentroid(points: Point[]): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length < 3) {
    return {
      x: points.reduce((acc, p) => acc + p.x, 0) / points.length,
      y: points.reduce((acc, p) => acc + p.y, 0) / points.length,
    };
  }
  let signedArea = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < points.length; i++) {
    const p0 = points[i];
    const p1 = points[(i + 1) % points.length];
    const cross = p0.x * p1.y - p1.x * p0.y;
    signedArea += cross;
    cx += (p0.x + p1.x) * cross;
    cy += (p0.y + p1.y) * cross;
  }
  signedArea *= 0.5;
  if (Math.abs(signedArea) < 1e-6) {
    return {
      x: points.reduce((acc, p) => acc + p.x, 0) / points.length,
      y: points.reduce((acc, p) => acc + p.y, 0) / points.length,
    };
  }
  return {
    x: cx / (6 * signedArea),
    y: cy / (6 * signedArea),
  };
}

export function calculateCircleArea(radiusM: number): number {
  return Math.PI * radiusM * radiusM;
}

export function calculateCircleCircumference(radiusM: number): number {
  return 2 * Math.PI * radiusM;
}

export function computeBubbleRadiusForArea(areaSqM: number): number {
  if (!Number.isFinite(areaSqM) || areaSqM <= 0) return 0.5;
  return Math.sqrt(areaSqM / Math.PI);
}

export function computeRectDimensionsForArea(
  areaSqM: number,
  aspectRatio = 1.4
): { widthM: number; heightM: number } {
  const safeArea = Math.max(0.25, areaSqM);
  const safeAspect = Math.max(0.3, Math.min(4, aspectRatio));
  const widthM = Math.sqrt(safeArea * safeAspect);
  const heightM = safeArea / widthM;
  return {
    widthM: roundTo(widthM, 2),
    heightM: roundTo(heightM, 2),
  };
}

export function buildBubblePolygonPoints(
  entity: BubbleEntity,
  circleSides = 8
): Point[] {
  if (entity.shape === 'polygon' && entity.points && entity.points.length >= 3) {
    return entity.points.map((p) => ({ x: roundTo(p.x, 2), y: roundTo(p.y, 2) }));
  }
  if (entity.shape === 'rounded-rect') {
    const hw = (entity.widthM ?? entity.radius * 2.2) / 2;
    const hh = (entity.heightM ?? entity.radius * 1.6) / 2;
    return [
      { x: roundTo(entity.x - hw, 2), y: roundTo(entity.y - hh, 2) },
      { x: roundTo(entity.x + hw, 2), y: roundTo(entity.y - hh, 2) },
      { x: roundTo(entity.x + hw, 2), y: roundTo(entity.y + hh, 2) },
      { x: roundTo(entity.x - hw, 2), y: roundTo(entity.y + hh, 2) },
    ];
  }
  const n = Math.max(5, circleSides);
  const pts: Point[] = [];
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * Math.PI * 2 - Math.PI / 2;
    pts.push({
      x: roundTo(entity.x + Math.cos(ang) * entity.radius, 2),
      y: roundTo(entity.y + Math.sin(ang) * entity.radius, 2),
    });
  }
  return pts;
}

export function scaleBubblePolygonToArea(
  points: Point[],
  targetAreaSqM: number
): { points: Point[]; center: Point; radius: number } {
  const currentArea = calculatePolygonArea(points);
  const center = calculatePolygonCentroid(points);
  if (points.length < 3 || currentArea < 1e-4 || targetAreaSqM <= 0) {
    return {
      points,
      center,
      radius: computeBubbleRadiusForArea(Math.max(1, targetAreaSqM)),
    };
  }
  const factor = Math.sqrt(targetAreaSqM / currentArea);
  const scaled = points.map((p) => ({
    x: roundTo(center.x + (p.x - center.x) * factor, 2),
    y: roundTo(center.y + (p.y - center.y) * factor, 2),
  }));
  return {
    points: scaled,
    center,
    radius: roundTo(computeBubbleRadiusForArea(targetAreaSqM), 2),
  };
}

export function computeEntityMetrics(entity: CadEntity): CadEntity['metrics'] {
  switch (entity.type) {
    case 'bubble': {
      if (entity.shape === 'polygon' && entity.points && entity.points.length >= 3) {
        const bbox = calculateBoundingBox(entity.points);
        return {
          areaSqM: roundTo(calculatePolygonArea(entity.points), 2),
          lengthM: roundTo(calculatePolygonPerimeter(entity.points), 2),
          widthM: roundTo(bbox.width, 2),
          heightM: roundTo(bbox.height, 2),
        };
      }
      if (entity.shape === 'rounded-rect') {
        const w = Math.max(0.4, entity.widthM ?? entity.radius * 2.2);
        const h = Math.max(0.4, entity.heightM ?? entity.radius * 1.6);
        return {
          areaSqM: roundTo(w * h, 2),
          lengthM: roundTo(2 * (w + h), 2),
          widthM: roundTo(w, 2),
          heightM: roundTo(h, 2),
        };
      }
      const r = Math.max(0, entity.radius);
      return {
        areaSqM: roundTo(calculateCircleArea(r), 2),
        lengthM: roundTo(calculateCircleCircumference(r), 2),
        widthM: roundTo(r * 2, 2),
        heightM: roundTo(r * 2, 2),
      };
    }
    case 'zone': {
      const bbox = calculateBoundingBox(entity.points);
      return {
        areaSqM: roundTo(calculatePolygonArea(entity.points), 2),
        lengthM: roundTo(calculatePolygonPerimeter(entity.points), 2),
        widthM: roundTo(bbox.width, 2),
        heightM: roundTo(bbox.height, 2),
      };
    }
    case 'line': {
      const [a, b] = entity.points;
      const len = distanceBetween(a, b);
      return {
        areaSqM: 0,
        lengthM: roundTo(len, 2),
        widthM: roundTo(Math.abs(b.x - a.x), 2),
        heightM: roundTo(Math.abs(b.y - a.y), 2),
      };
    }
    case 'connector': {
      const [a, b] = entity.points;
      const len = distanceBetween(a, b);
      return {
        areaSqM: 0,
        lengthM: roundTo(len, 2),
        widthM: roundTo(Math.abs(b.x - a.x), 2),
        heightM: roundTo(Math.abs(b.y - a.y), 2),
      };
    }
    case 'stamp': {
      const d = STAMP_BASE_RADIUS_M * 2 * Math.max(0.2, entity.scale);
      return {
        areaSqM: 0,
        lengthM: 0,
        widthM: roundTo(d, 2),
        heightM: roundTo(d, 2),
      };
    }
    case 'label': {
      return {
        areaSqM: 0,
        lengthM: 0,
        widthM: 0,
        heightM: 0,
      };
    }
    case 'wall': {
      let totalLen = 0;
      for (let i = 0; i < entity.points.length - 1; i++) {
        totalLen += distanceBetween(entity.points[i], entity.points[i + 1]);
      }
      const bbox = calculateBoundingBox(entity.points);
      return {
        areaSqM: roundTo(totalLen * Math.max(0.05, entity.thicknessM), 2),
        lengthM: roundTo(totalLen, 2),
        widthM: roundTo(bbox.width, 2),
        heightM: roundTo(bbox.height, 2),
      };
    }
    case 'opening': {
      return {
        areaSqM: 0,
        lengthM: roundTo(entity.widthM, 2),
        widthM: roundTo(entity.widthM, 2),
        heightM: 0,
      };
    }
    case 'path': {
      let totalLen = 0;
      for (let i = 0; i < entity.points.length - 1; i++) {
        totalLen += distanceBetween(entity.points[i], entity.points[i + 1]);
      }
      const bbox = calculateBoundingBox(entity.points);
      const area = totalLen * Math.max(0.5, entity.widthM);
      return {
        areaSqM: roundTo(area, 2),
        lengthM: roundTo(totalLen, 2),
        widthM: roundTo(bbox.width + entity.widthM, 2),
        heightM: roundTo(bbox.height + entity.widthM, 2),
      };
    }
    case 'contour': {
      let totalLen = 0;
      for (let i = 0; i < entity.points.length - 1; i++) {
        totalLen += distanceBetween(entity.points[i], entity.points[i + 1]);
      }
      const bbox = calculateBoundingBox(entity.points);
      return {
        areaSqM: 0,
        lengthM: roundTo(totalLen, 2),
        widthM: roundTo(bbox.width, 2),
        heightM: roundTo(bbox.height, 2),
      };
    }
    case 'core': {
      const w = Math.max(0.6, entity.widthM);
      const d = Math.max(0.6, entity.depthM);
      return {
        areaSqM: roundTo(w * d, 2),
        lengthM: roundTo(2 * (w + d), 2),
        widthM: roundTo(w, 2),
        heightM: roundTo(d, 2),
      };
    }
    case 'parking': {
      let totalLen = 0;
      for (let i = 0; i < entity.points.length - 1; i++) {
        totalLen += distanceBetween(entity.points[i], entity.points[i + 1]);
      }
      const clampedL = Math.min(20, Math.max(3.5, entity.stallLengthM));
      const thetaRad = (entity.angleDeg * Math.PI) / 180;
      const pitch = Math.max(1.8, entity.stallWidthM) / Math.max(0.5, Math.sin(thetaRad));
      const hasAisle = Boolean(entity.includeAisle);
      const doubleLoaded = hasAisle && Boolean(entity.doubleLoaded);
      const aisleW = hasAisle
        ? Math.min(12, Math.max(3, entity.aisleWidthM ?? (entity.angleDeg === 90 ? 6 : entity.angleDeg === 60 ? 5 : 4)))
        : 0;
      const computedSingle =
        entity.points.length === 2
          ? totalLen < pitch * 0.85
            ? 0
            : Math.max(
                1,
                Math.floor((totalLen - Math.abs(Math.cos(thetaRad)) * clampedL * 0.35) / pitch)
              )
          : 0;
      const count =
        entity.points.length === 2
          ? doubleLoaded
            ? computedSingle * 2
            : computedSingle
          : Math.max(0, entity.stallCount ?? 0);
      const totalSpan = clampedL * (doubleLoaded ? 2 : 1) + aisleW;
      const bbox = calculateBoundingBox(entity.points);
      return {
        areaSqM: roundTo(count * entity.stallWidthM * clampedL + totalLen * aisleW, 2),
        lengthM: roundTo(totalLen, 2),
        widthM: roundTo(bbox.width + totalSpan, 2),
        heightM: roundTo(bbox.height + totalSpan, 2),
      };
    }
    case 'room-tag': {
      const w = Math.max(0.5, entity.widthM);
      const d = Math.max(0.5, entity.depthM);
      return {
        areaSqM: roundTo(w * d, 2),
        lengthM: roundTo(2 * (w + d), 2),
        widthM: roundTo(w, 2),
        heightM: roundTo(d, 2),
      };
    }
  }
}

export function withFreshMetrics<T extends CadEntity>(entity: T): T {
  return {
    ...entity,
    metrics: computeEntityMetrics(entity),
  };
}

/** Convert screen CSS pixel position on the Konva stage into real-world meters */
export function screenToWorldMeters(
  screenPoint: Point,
  viewport: ViewportState
): Point {
  const pxPerMeter = BASE_STAGE_PX_PER_METER * viewport.zoom;
  return {
    x: (screenPoint.x - viewport.x) / pxPerMeter,
    y: (screenPoint.y - viewport.y) / pxPerMeter,
  };
}

/** Convert real-world meters into Konva stage CSS pixels */
export function worldMetersToScreen(
  worldPoint: Point,
  viewport: ViewportState
): Point {
  const pxPerMeter = BASE_STAGE_PX_PER_METER * viewport.zoom;
  return {
    x: worldPoint.x * pxPerMeter + viewport.x,
    y: worldPoint.y * pxPerMeter + viewport.y,
  };
}

/** Convert a distance measured in world meters (under oldPpm) to base-map natural image pixels */
export function worldDistanceToImagePixels(
  worldDistMeters: number,
  currentPixelsPerMeter: number
): number {
  return worldDistMeters * currentPixelsPerMeter;
}

/** Given an image pixel span and a known real-world distance in meters, compute new px/m ratio */
export function calculatePixelsPerMeter(
  pixelDistance: number,
  realWorldDistanceMeters: number
): number {
  if (!Number.isFinite(pixelDistance) || pixelDistance <= 0) {
    throw new Error('Pixel distance must be a positive number.');
  }
  if (!Number.isFinite(realWorldDistanceMeters) || realWorldDistanceMeters <= 0) {
    throw new Error('Real-world distance must be greater than zero.');
  }
  return pixelDistance / realWorldDistanceMeters;
}

/** Format an architectural scale ratio approximation at 96 DPI screen baseline */
export function formatScaleRatio(
  pixelsPerMeter: number,
  zoom: number
): string {
  // Effective rendered pixels per meter on screen
  const screenPxPerMeter = BASE_STAGE_PX_PER_METER * zoom;
  // Standard CSS reference: 96px ≈ 0.0254m -> 3779.53 px per physical meter
  const ratio = 3779.527559 / Math.max(screenPxPerMeter, 0.001);
  if (ratio >= 100) {
    return `1:${Math.round(ratio / 10) * 10}`;
  }
  if (ratio >= 10) {
    return `1:${Math.round(ratio)}`;
  }
  return `1:${roundTo(ratio, 1)}`;
}

/** Keep existing drawn entities locked to the same image pixels when recalibrating */
export function rescaleEntitiesForCalibration(
  entities: CadEntity[],
  baseMapOrigin: Point,
  oldPixelsPerMeter: number,
  newPixelsPerMeter: number
): CadEntity[] {
  if (
    oldPixelsPerMeter <= 0 ||
    newPixelsPerMeter <= 0 ||
    oldPixelsPerMeter === newPixelsPerMeter
  ) {
    return entities;
  }
  const factor = oldPixelsPerMeter / newPixelsPerMeter;
  const scalePoint = (p: Point): Point => ({
    x: roundTo(baseMapOrigin.x + (p.x - baseMapOrigin.x) * factor, 3),
    y: roundTo(baseMapOrigin.y + (p.y - baseMapOrigin.y) * factor, 3),
  });

  const rescaled = entities.map((entity) => {
    switch (entity.type) {
      case 'bubble': {
        const scaledPts = entity.points?.map(scalePoint);
        const nextCenter =
          entity.shape === 'polygon' && scaledPts && scaledPts.length >= 3
            ? calculatePolygonCentroid(scaledPts)
            : scalePoint({ x: entity.x, y: entity.y });
        const next: BubbleEntity = {
          ...entity,
          x: roundTo(nextCenter.x, 3),
          y: roundTo(nextCenter.y, 3),
          radius: roundTo(entity.radius * factor, 3),
          ...(scaledPts ? { points: scaledPts } : {}),
          ...(entity.widthM !== undefined
            ? { widthM: roundTo(entity.widthM * factor, 3) }
            : {}),
          ...(entity.heightM !== undefined
            ? { heightM: roundTo(entity.heightM * factor, 3) }
            : {}),
        };
        return withFreshMetrics(next);
      }
      case 'zone': {
        const next: ZoneEntity = {
          ...entity,
          points: entity.points.map(scalePoint),
        };
        return withFreshMetrics(next);
      }
      case 'line': {
        const next: LineEntity = {
          ...entity,
          points: [scalePoint(entity.points[0]), scalePoint(entity.points[1])],
        };
        return withFreshMetrics(next);
      }
      case 'stamp': {
        const next: StampEntity = {
          ...entity,
          ...scalePoint({ x: entity.x, y: entity.y }),
          scale: roundTo(entity.scale * factor, 3),
        };
        return withFreshMetrics(next);
      }
      case 'connector': {
        const next: ConnectorEntity = {
          ...entity,
          points: [scalePoint(entity.points[0]), scalePoint(entity.points[1])],
        };
        return withFreshMetrics(next);
      }
      case 'label': {
        return withFreshMetrics({
          ...entity,
          ...scalePoint({ x: entity.x, y: entity.y }),
        });
      }
      case 'wall': {
        const next: WallEntity = {
          ...entity,
          points: entity.points.map(scalePoint),
        };
        return withFreshMetrics(next);
      }
      case 'opening': {
        const next: OpeningEntity = {
          ...entity,
          ...scalePoint({ x: entity.x, y: entity.y }),
          offsetM: roundTo(entity.offsetM * factor, 3),
        };
        return withFreshMetrics(next);
      }
      case 'path': {
        const next: PathEntity = {
          ...entity,
          points: entity.points.map(scalePoint),
        };
        return withFreshMetrics(next);
      }
      case 'core': {
        const next: CoreEntity = {
          ...entity,
          ...scalePoint({ x: entity.x, y: entity.y }),
        };
        return withFreshMetrics(next);
      }
      case 'parking': {
        const next: ParkingEntity = {
          ...entity,
          points: entity.points.map(scalePoint),
        };
        return withFreshMetrics(next);
      }
      case 'room-tag': {
        const next: RoomTagEntity = {
          ...entity,
          ...scalePoint({ x: entity.x, y: entity.y }),
        };
        return withFreshMetrics(next);
      }
      case 'contour': {
        const next: ContourEntity = {
          ...entity,
          points: entity.points.map(scalePoint),
        };
        return withFreshMetrics(next);
      }
    }
  });

  return syncAllConnectors(rescaled);
}

/** Snap a vector from `origin` to `target` to the nearest angle increment (default 45° for Shift ortho lock) */
export function snapAngleOrtho(
  origin: Point,
  target: Point,
  stepDeg = 45
): Point {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.001) return target;
  const angleRad = Math.atan2(dy, dx);
  const stepRad = (stepDeg * Math.PI) / 180;
  const snappedRad = Math.round(angleRad / stepRad) * stepRad;
  return {
    x: roundTo(origin.x + Math.cos(snappedRad) * dist, 2),
    y: roundTo(origin.y + Math.sin(snappedRad) * dist, 2),
  };
}

export function getEntityCenter(entity: CadEntity): Point {
  if (
    entity.type === 'bubble' &&
    entity.shape === 'polygon' &&
    entity.points &&
    entity.points.length >= 3
  ) {
    return calculatePolygonCentroid(entity.points);
  }
  if (
    entity.type === 'bubble' ||
    entity.type === 'stamp' ||
    entity.type === 'label' ||
    entity.type === 'opening' ||
    entity.type === 'core' ||
    entity.type === 'room-tag'
  ) {
    return { x: entity.x, y: entity.y };
  }
  if (entity.type === 'zone') {
    return calculatePolygonCentroid(entity.points);
  }
  if (entity.type === 'wall' || entity.type === 'path' || entity.type === 'contour') {
    const bbox = calculateBoundingBox(entity.points);
    return { x: (bbox.minX + bbox.maxX) / 2, y: (bbox.minY + bbox.maxY) / 2 };
  }
  return {
    x: (entity.points[0].x + entity.points[1].x) / 2,
    y: (entity.points[0].y + entity.points[1].y) / 2,
  };
}

export function getEntityHalfExtents(entity: CadEntity): {
  halfW: number;
  halfH: number;
} {
  if (entity.type === 'bubble') {
    if (entity.shape === 'polygon' && entity.points && entity.points.length >= 3) {
      const bbox = calculateBoundingBox(entity.points);
      return { halfW: bbox.width / 2, halfH: bbox.height / 2 };
    }
    if (entity.shape === 'rounded-rect') {
      const w = entity.widthM ?? entity.radius * 2.2;
      const h = entity.heightM ?? entity.radius * 1.6;
      return { halfW: w / 2, halfH: h / 2 };
    }
    return { halfW: entity.radius, halfH: entity.radius };
  }
  if (entity.type === 'stamp') {
    const r = STAMP_BASE_RADIUS_M * Math.max(0.2, entity.scale);
    return { halfW: r, halfH: r };
  }
  if (entity.type === 'opening') {
    return { halfW: entity.widthM / 2, halfH: 0.3 };
  }
  if (entity.type === 'core' || entity.type === 'room-tag') {
    return { halfW: entity.widthM / 2, halfH: entity.depthM / 2 };
  }
  if (entity.type === 'path') {
    const bbox = calculateBoundingBox(entity.points);
    return {
      halfW: bbox.width / 2 + entity.widthM / 2,
      halfH: bbox.height / 2 + entity.widthM / 2,
    };
  }
  if (entity.type === 'parking') {
    const bbox = calculateBoundingBox(entity.points);
    const clampedL = Math.min(20, Math.max(3.5, entity.stallLengthM));
    const hasAisle = Boolean(entity.includeAisle);
    const doubleLoaded = hasAisle && Boolean(entity.doubleLoaded);
    const aisleW = hasAisle
      ? Math.min(12, Math.max(3, entity.aisleWidthM ?? (entity.angleDeg === 90 ? 6 : entity.angleDeg === 60 ? 5 : 4)))
      : 0;
    const pad = clampedL * (doubleLoaded ? 1.5 : 1) + aisleW;
    return {
      halfW: bbox.width / 2 + pad,
      halfH: bbox.height / 2 + pad,
    };
  }
  if (
    entity.type === 'zone' ||
    entity.type === 'line' ||
    entity.type === 'connector' ||
    entity.type === 'wall' ||
    entity.type === 'contour'
  ) {
    const bbox = calculateBoundingBox(entity.points);
    return { halfW: bbox.width / 2, halfH: bbox.height / 2 };
  }
  return { halfW: 1, halfH: 0.5 };
}

/** Exact ray intersection from entity center toward `towardPoint` onto its perimeter */
export function getEntityPerimeterPoint(
  entity: CadEntity,
  towardPoint: Point
): Point {
  const center = getEntityCenter(entity);
  const dx = towardPoint.x - center.x;
  const dy = towardPoint.y - center.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-5) return center;

  if (
    entity.type === 'bubble' &&
    entity.shape === 'polygon' &&
    entity.points &&
    entity.points.length >= 3
  ) {
    // Find nearest intersection of ray center + t*(dx,dy) (t > 0) with polygon edges
    const pts = entity.points;
    let bestT = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const sx = b.x - a.x;
      const sy = b.y - a.y;
      const denom = dx * sy - dy * sx;
      if (Math.abs(denom) < 1e-8) continue;
      const qx = a.x - center.x;
      const qy = a.y - center.y;
      const t = (qx * sy - qy * sx) / denom;
      const u = (qx * dy - qy * dx) / denom;
      if (t > 1e-4 && u >= -1e-4 && u <= 1 + 1e-4 && t < bestT) {
        bestT = t;
      }
    }
    if (Number.isFinite(bestT)) {
      return {
        x: roundTo(center.x + dx * bestT, 3),
        y: roundTo(center.y + dy * bestT, 3),
      };
    }
    // Fallback: closest vertex direction projection if concave centroid lies outside
    const bbox = calculateBoundingBox(pts);
    const halfW = Math.max(0.2, bbox.width / 2);
    const halfH = Math.max(0.2, bbox.height / 2);
    const tFallback = Math.min(
      Math.abs(dx) > 1e-6 ? halfW / Math.abs(dx) : Infinity,
      Math.abs(dy) > 1e-6 ? halfH / Math.abs(dy) : Infinity
    );
    return {
      x: roundTo(center.x + dx * tFallback, 3),
      y: roundTo(center.y + dy * tFallback, 3),
    };
  }

  if (entity.type === 'bubble' && entity.shape === 'rounded-rect') {
    const { halfW, halfH } = getEntityHalfExtents(entity);
    const scaleX = Math.abs(dx) > 1e-6 ? halfW / Math.abs(dx) : Infinity;
    const scaleY = Math.abs(dy) > 1e-6 ? halfH / Math.abs(dy) : Infinity;
    const t = Math.min(scaleX, scaleY);
    return {
      x: roundTo(center.x + dx * t, 3),
      y: roundTo(center.y + dy * t, 3),
    };
  }

  if (entity.type === 'bubble') {
    return {
      x: roundTo(center.x + (dx / len) * entity.radius, 3),
      y: roundTo(center.y + (dy / len) * entity.radius, 3),
    };
  }

  if (entity.type === 'stamp') {
    const r = STAMP_BASE_RADIUS_M * Math.max(0.2, entity.scale);
    return {
      x: roundTo(center.x + (dx / len) * r, 3),
      y: roundTo(center.y + (dy / len) * r, 3),
    };
  }

  return center;
}

/** Find the closest attachable perimeter point and persistent relative anchor on any bubble or stamp */
export function getNearestPerimeterAnchor(
  entity: CadEntity,
  worldPt: Point
): { point: Point; anchor: ConnectorEdgeAnchor; distanceM: number } {
  const center = getEntityCenter(entity);

  if (
    entity.type === 'bubble' &&
    entity.shape === 'polygon' &&
    entity.points &&
    entity.points.length >= 3
  ) {
    const pts = entity.points;
    let bestDist = Infinity;
    let bestEdge = 0;
    let bestT = 0;
    let bestPt: Point = pts[0];

    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const sx = b.x - a.x;
      const sy = b.y - a.y;
      const segLenSq = sx * sx + sy * sy;
      let t = 0;
      if (segLenSq > 1e-8) {
        t = Math.max(
          0,
          Math.min(1, ((worldPt.x - a.x) * sx + (worldPt.y - a.y) * sy) / segLenSq)
        );
      }
      const proj = { x: a.x + sx * t, y: a.y + sy * t };
      const d = Math.hypot(worldPt.x - proj.x, worldPt.y - proj.y);
      if (d < bestDist) {
        bestDist = d;
        bestEdge = i;
        bestT = t;
        bestPt = proj;
      }
    }

    return {
      point: { x: roundTo(bestPt.x, 3), y: roundTo(bestPt.y, 3) },
      anchor: { edgeIndex: bestEdge, t: roundTo(bestT, 4) },
      distanceM: bestDist,
    };
  }

  const dx = worldPt.x - center.x;
  const dy = worldPt.y - center.y;
  const angleRad = Math.hypot(dx, dy) > 1e-5 ? Math.atan2(dy, dx) : 0;
  const toward = { x: center.x + Math.cos(angleRad) * 10, y: center.y + Math.sin(angleRad) * 10 };
  const point = getEntityPerimeterPoint(entity, toward);
  return {
    point,
    anchor: { angleRad: roundTo(angleRad, 4) },
    distanceM: Math.hypot(worldPt.x - point.x, worldPt.y - point.y),
  };
}

/** Resolve a saved edge/angle anchor back to a real-world perimeter point */
export function resolveEntityAnchorPoint(
  entity: CadEntity,
  anchor: ConnectorEdgeAnchor | undefined,
  fallbackToward: Point
): Point {
  if (!anchor) return getEntityPerimeterPoint(entity, fallbackToward);

  if (
    anchor.edgeIndex !== undefined &&
    entity.type === 'bubble' &&
    entity.shape === 'polygon' &&
    entity.points &&
    entity.points.length >= 3
  ) {
    const n = entity.points.length;
    const idx = ((Math.round(anchor.edgeIndex) % n) + n) % n;
    const a = entity.points[idx];
    const b = entity.points[(idx + 1) % n];
    const t = Math.max(0, Math.min(1, anchor.t ?? 0.5));
    return {
      x: roundTo(a.x + (b.x - a.x) * t, 3),
      y: roundTo(a.y + (b.y - a.y) * t, 3),
    };
  }

  if (anchor.angleRad !== undefined) {
    const center = getEntityCenter(entity);
    const toward = {
      x: center.x + Math.cos(anchor.angleRad) * 10,
      y: center.y + Math.sin(anchor.angleRad) * 10,
    };
    return getEntityPerimeterPoint(entity, toward);
  }

  return getEntityPerimeterPoint(entity, fallbackToward);
}

export function resolveConnectorEndpoints(
  connector: ConnectorEntity,
  entityMap: Map<string, CadEntity>
): [Point, Point] {
  const src = entityMap.get(connector.sourceId);
  const tgt = entityMap.get(connector.targetId);
  if (!src || !tgt) return connector.points;

  const cSrc = getEntityCenter(src);
  const cTgt = getEntityCenter(tgt);

  if (connector.anchorMode === 'center') {
    return [
      { x: roundTo(cSrc.x, 3), y: roundTo(cSrc.y, 3) },
      { x: roundTo(cTgt.x, 3), y: roundTo(cTgt.y, 3) },
    ];
  }

  if (
    connector.anchorMode === 'edge' ||
    connector.sourceAnchor ||
    connector.targetAnchor
  ) {
    return [
      resolveEntityAnchorPoint(src, connector.sourceAnchor, cTgt),
      resolveEntityAnchorPoint(tgt, connector.targetAnchor, cSrc),
    ];
  }

  return [
    getEntityPerimeterPoint(src, cTgt),
    getEntityPerimeterPoint(tgt, cSrc),
  ];
}

/**
 * When a bubble's topology changes (polygon vertex inserted/deleted, or shape
 * switched between circle / rounded-rect / polygon), re-project any edge-anchored
 * connectors attached to it from their previous world endpoint onto the updated
 * shape so they remain pinned to the same physical spot instead of jumping.
 */
export function reprojectConnectorAnchorsForEntityChange(
  entities: CadEntity[],
  oldEntity: CadEntity,
  newEntity: CadEntity
): CadEntity[] {
  if (oldEntity.id !== newEntity.id) return entities;
  if (oldEntity.type !== 'bubble' || newEntity.type !== 'bubble') return entities;

  const oldShape = oldEntity.shape ?? 'circle';
  const newShape = newEntity.shape ?? 'circle';
  const shapeChanged = oldShape !== newShape;
  const polyLengthChanged =
    oldShape === 'polygon' &&
    newShape === 'polygon' &&
    (oldEntity.points?.length ?? 0) !== (newEntity.points?.length ?? 0);

  if (!shapeChanged && !polyLengthChanged) return entities;

  return entities.map((e) => {
    if (e.type !== 'connector') return e;
    if (e.anchorMode === 'center') return e;
    const isSource = e.sourceId === newEntity.id;
    const isTarget = e.targetId === newEntity.id;
    if (!isSource && !isTarget) return e;

    const usesExplicitAnchor =
      e.anchorMode === 'edge' || Boolean(e.sourceAnchor) || Boolean(e.targetAnchor);
    if (!usesExplicitAnchor) return e;

    let nextSourceAnchor = e.sourceAnchor;
    let nextTargetAnchor = e.targetAnchor;

    const uninitialized =
      e.points[0].x === 0 &&
      e.points[0].y === 0 &&
      e.points[1].x === 0 &&
      e.points[1].y === 0;

    if (isSource && (e.anchorMode === 'edge' || e.sourceAnchor)) {
      const refPt = !uninitialized
        ? e.points[0]
        : resolveEntityAnchorPoint(oldEntity, e.sourceAnchor, getEntityCenter(newEntity));
      nextSourceAnchor = getNearestPerimeterAnchor(newEntity, refPt).anchor;
    }

    if (isTarget && (e.anchorMode === 'edge' || e.targetAnchor)) {
      const refPt = !uninitialized
        ? e.points[1]
        : resolveEntityAnchorPoint(oldEntity, e.targetAnchor, getEntityCenter(newEntity));
      nextTargetAnchor = getNearestPerimeterAnchor(newEntity, refPt).anchor;
    }

    return {
      ...e,
      sourceAnchor: nextSourceAnchor,
      targetAnchor: nextTargetAnchor,
    };
  });
}

/**
 * Recompute endpoints & length metrics for connectors in the scene.
 * When `changedIds` is provided, only connectors whose own ID or endpoint IDs
 * changed (or whose endpoints are uninitialized [0,0]->[0,0]) are recomputed,
 * leaving all unrelated connectors completely undisturbed.
 */
export function syncAllConnectors(
  entities: CadEntity[],
  changedIds?: Set<string>
): CadEntity[] {
  const entityMap = new Map<string, CadEntity>();
  for (const e of entities) {
    entityMap.set(e.id, e);
  }
  return entities.map((e) => {
    if (e.type !== 'connector') return e;
    if (changedIds) {
      const isUninitialized =
        e.points[0].x === 0 &&
        e.points[0].y === 0 &&
        e.points[1].x === 0 &&
        e.points[1].y === 0;
      if (
        !isUninitialized &&
        !changedIds.has(e.id) &&
        !changedIds.has(e.sourceId) &&
        !changedIds.has(e.targetId)
      ) {
        return e;
      }
    }
    const endpoints = resolveConnectorEndpoints(e, entityMap);
    return withFreshMetrics({
      ...e,
      points: endpoints,
    });
  });
}

/** Generate sinusoidal wavy polyline points (in screen px) for Acoustic/Privacy connectors */
export function buildWavyPathPoints(
  start: Point,
  end: Point,
  amplitudePx = 4.5,
  wavelengthPx = 14
): number[] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (length < 4) return [start.x, start.y, end.x, end.y];

  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy;
  const ny = ux;

  const steps = Math.max(8, Math.ceil(length / 3));
  const out: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const d = t * length;
    // Taper smoothly near both ends so arrowheads connect crisply
    const envelope = Math.min(1, Math.min(d, length - d) / 10);
    const wave = Math.sin((d / wavelengthPx) * Math.PI * 2) * amplitudePx * envelope;
    out.push(start.x + ux * d + nx * wave, start.y + uy * d + ny * wave);
  }
  return out;
}

export interface AlignmentGuide {
  axis: 'x' | 'y';
  /** World meter coordinate of the guide line */
  value: number;
  /** Span endpoints along the orthogonal axis in world meters */
  from: number;
  to: number;
  kind: 'center' | 'edge';
}

/** Compute smart center-to-center and edge alignment snap deltas when dragging a bubble or stamp */
export function computeAlignmentGuides(
  movingId: string,
  proposedCenter: Point,
  halfW: number,
  halfH: number,
  entities: CadEntity[],
  thresholdM = 0.45
): { snappedCenter: Point; guides: AlignmentGuide[] } {
  let bestDx = thresholdM + 1;
  let bestDy = thresholdM + 1;
  let snapX: number | null = null;
  let snapY: number | null = null;
  let guideX: AlignmentGuide | null = null;
  let guideY: AlignmentGuide | null = null;

  const movingEdgesX = [
    { offset: 0, kind: 'center' as const },
    { offset: -halfW, kind: 'edge' as const },
    { offset: halfW, kind: 'edge' as const },
  ];
  const movingEdgesY = [
    { offset: 0, kind: 'center' as const },
    { offset: -halfH, kind: 'edge' as const },
    { offset: halfH, kind: 'edge' as const },
  ];

  for (const other of entities) {
    if (other.id === movingId) continue;
    if (other.type !== 'bubble' && other.type !== 'stamp') continue;

    const oc = getEntityCenter(other);
    const oe = getEntityHalfExtents(other);

    const otherXs = [oc.x, oc.x - oe.halfW, oc.x + oe.halfW];
    const otherYs = [oc.y, oc.y - oe.halfH, oc.y + oe.halfH];

    for (const me of movingEdgesX) {
      const mVal = proposedCenter.x + me.offset;
      for (let i = 0; i < otherXs.length; i++) {
        const diff = otherXs[i] - mVal;
        if (Math.abs(diff) <= thresholdM && Math.abs(diff) < Math.abs(bestDx)) {
          bestDx = diff;
          snapX = proposedCenter.x + diff;
          guideX = {
            axis: 'x',
            value: otherXs[i],
            from: Math.min(oc.y - oe.halfH, proposedCenter.y - halfH) - 1.5,
            to: Math.max(oc.y + oe.halfH, proposedCenter.y + halfH) + 1.5,
            kind: me.kind === 'center' && i === 0 ? 'center' : 'edge',
          };
        }
      }
    }

    for (const me of movingEdgesY) {
      const mVal = proposedCenter.y + me.offset;
      for (let i = 0; i < otherYs.length; i++) {
        const diff = otherYs[i] - mVal;
        if (Math.abs(diff) <= thresholdM && Math.abs(diff) < Math.abs(bestDy)) {
          bestDy = diff;
          snapY = proposedCenter.y + diff;
          guideY = {
            axis: 'y',
            value: otherYs[i],
            from: Math.min(oc.x - oe.halfW, proposedCenter.x - halfW) - 1.5,
            to: Math.max(oc.x + oe.halfW, proposedCenter.x + halfW) + 1.5,
            kind: me.kind === 'center' && i === 0 ? 'center' : 'edge',
          };
        }
      }
    }
  }

  const guides: AlignmentGuide[] = [];
  if (guideX) guides.push(guideX);
  if (guideY) guides.push(guideY);

  return {
    snappedCenter: {
      x: snapX !== null ? roundTo(snapX, 2) : proposedCenter.x,
      y: snapY !== null ? roundTo(snapY, 2) : proposedCenter.y,
    },
    guides,
  };
}

/** Compute adaptive metric grid intervals so the drafting grid stays crisp at any zoom */
export function getAdaptiveGridSteps(zoom: number): {
  minorStepM: number;
  majorStepM: number;
} {
  const pxPerM = BASE_STAGE_PX_PER_METER * zoom;
  if (pxPerM >= 45) return { minorStepM: 0.5, majorStepM: 2 };
  if (pxPerM >= 20) return { minorStepM: 1, majorStepM: 5 };
  if (pxPerM >= 8) return { minorStepM: 2, majorStepM: 10 };
  if (pxPerM >= 3.5) return { minorStepM: 5, majorStepM: 25 };
  return { minorStepM: 10, majorStepM: 50 };
}

/** Compute viewport transform to fit world bounding box neatly inside stage dimensions */
export function computeFitViewport(
  stageWidth: number,
  stageHeight: number,
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  paddingPx = 56
): ViewportState {
  const worldW = Math.max(bounds.maxX - bounds.minX, 1);
  const worldH = Math.max(bounds.maxY - bounds.minY, 1);
  const availW = Math.max(stageWidth - paddingPx * 2, 120);
  const availH = Math.max(stageHeight - paddingPx * 2, 120);
  const zoom = Math.min(
    Math.max(
      Math.min(
        availW / (worldW * BASE_STAGE_PX_PER_METER),
        availH / (worldH * BASE_STAGE_PX_PER_METER)
      ),
      0.15
    ),
    8
  );
  const pxPerM = BASE_STAGE_PX_PER_METER * zoom;
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;
  return {
    x: stageWidth / 2 - centerX * pxPerM,
    y: stageHeight / 2 - centerY * pxPerM,
    zoom,
  };
}

export function buildExportDocument(params: {
  projectTitle: string;
  pixelsPerMeter: number;
  baseMap: BaseMapConfig | null;
  layers: LayerConfig[];
  levels?: LevelConfig[];
  structuralGrid?: StructuralGridConfig;
  entities: CadEntity[];
  zoom: number;
}): ExportCadDocument {
  const {
    projectTitle,
    pixelsPerMeter,
    baseMap,
    layers,
    levels,
    structuralGrid,
    entities,
    zoom,
  } = params;
  return {
    schemaVersion: '1.2.0',
    application: 'DraftGrid',
    projectTitle,
    exportedAt: new Date().toISOString(),
    units: 'meters',
    calibration: {
      pixelsPerMeter: roundTo(pixelsPerMeter, 4),
      isCalibrated: baseMap?.isCalibrated ?? false,
      referenceScaleRatio: formatScaleRatio(pixelsPerMeter, zoom),
    },
    baseMap: baseMap
      ? {
          fileName: baseMap.fileName,
          naturalWidth: baseMap.naturalWidth,
          naturalHeight: baseMap.naturalHeight,
          x: baseMap.x,
          y: baseMap.y,
          opacity: baseMap.opacity,
          visible: baseMap.visible,
          locked: baseMap.locked,
          isCalibrated: baseMap.isCalibrated,
          hasImage: Boolean(baseMap.src),
          worldWidthM: roundTo(baseMap.naturalWidth / pixelsPerMeter, 2),
          worldHeightM: roundTo(baseMap.naturalHeight / pixelsPerMeter, 2),
        }
      : null,
    layers,
    ...(levels ? { levels } : {}),
    ...(structuralGrid ? { structuralGrid } : {}),
    entities: syncAllConnectors(entities).map(withFreshMetrics),
  };
}

export const LAYER_DRAW_ORDER = [
  'site-analysis',
  'zoning',
  'schematic',
  'bubble-diagram',
  'annotations',
] as const;

export const SHEET_TYPE_ORDER: Record<CadEntity['type'], number> = {
  zone: 0,
  contour: 1,
  path: 2,
  parking: 3,
  connector: 4,
  bubble: 5,
  line: 6,
  stamp: 7,
  wall: 8,
  core: 9,
  opening: 10,
  'room-tag': 11,
  label: 12,
};

/**
 * Returns true for Buildable Area / Setback Envelope polygons that serve as the
 * site floor beneath buildings, zones, parking, paths, and walls.
 */
export function isBuildableEnvelopeEntity(entity: CadEntity): boolean {
  return (
    entity.type === 'zone' &&
    !entity.isSiteBoundary &&
    (Boolean(entity.isBuildableEnvelope) ||
      entity.id === 'zone-buildable' ||
      /buildable|envelope|setback/i.test(entity.label))
  );
}

function getFloorStackRank(entity: CadEntity): number {
  if (entity.type === 'zone' && entity.isSiteBoundary) return -2;
  if (isBuildableEnvelopeEntity(entity)) return -1;
  return 0;
}

/**
 * Sort entities for live canvas rendering.
 * Explicit `zIndex` values (set via drag-and-drop Stack Order) override default ordering.
 * Site boundaries and buildable site floors naturally sit behind all other elements.
 */
export function sortEntitiesForCanvas(entities: CadEntity[]): CadEntity[] {
  return [...entities].sort((a, b) => {
    const az = a.zIndex;
    const bz = b.zIndex;
    if (az !== undefined && bz !== undefined && az !== bz) {
      return az - bz;
    }
    if (az !== undefined && bz === undefined) return 1;
    if (az === undefined && bz !== undefined) return -1;
    const floorDiff = getFloorStackRank(a) - getFloorStackRank(b);
    if (floorDiff !== 0) return floorDiff;
    const layerDiff =
      LAYER_DRAW_ORDER.indexOf(a.layerId) -
      LAYER_DRAW_ORDER.indexOf(b.layerId);
    if (layerDiff !== 0) return layerDiff;
    if (a.type === 'connector' && b.type !== 'connector') return -1;
    if (a.type !== 'connector' && b.type === 'connector') return 1;
    if (a.type === 'opening' && b.type !== 'opening') return 1;
    if (a.type !== 'opening' && b.type === 'opening') return -1;
    return 0;
  });
}

/**
 * Sort entities for Sheet Composer and PDF export, honoring explicit `zIndex`
 * foreground/background ordering while keeping site boundaries and buildable site floors beneath content.
 */
export function sortEntitiesForSheet(entities: CadEntity[]): CadEntity[] {
  return [...entities].sort((a, b) => {
    const az = a.zIndex;
    const bz = b.zIndex;
    if (az !== undefined && bz !== undefined && az !== bz) {
      return az - bz;
    }
    if (az !== undefined && bz === undefined) return 1;
    if (az === undefined && bz !== undefined) return -1;
    const floorDiff = getFloorStackRank(a) - getFloorStackRank(b);
    if (floorDiff !== 0) return floorDiff;
    return SHEET_TYPE_ORDER[a.type] - SHEET_TYPE_ORDER[b.type];
  });
}

/** Ray-casting point-in-polygon check (works for convex and concave polygons). */
export function isPointInPolygon(p: Point, polygon: Point[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersect =
      yi > p.y !== yj > p.y &&
      p.x < ((xj - xi) * (p.y - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Shortest Euclidean distance from point `p` to segment `a–b`. */
function distancePointToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Minimum distance from point `p` to any edge of `polygon`. */
export function distancePointToPolygonBoundary(p: Point, polygon: Point[]): number {
  if (polygon.length < 2) return 0;
  let minDist = Infinity;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const d = distancePointToSegment(p, polygon[j], polygon[i]);
    if (d < minDist) minDist = d;
  }
  return minDist;
}

/**
 * Returns an interior horizontal chord `[xLeft, xRight]` inside `polygon` at scanline `y`.
 * If `containingX` is provided, picks the interior span containing it (or nearest).
 */
export function getPolygonHorizontalSpanAtY(
  y: number,
  polygon: Point[],
  containingX?: number
): [number, number] | null {
  if (polygon.length < 3) return null;
  const xs: number[] = [];
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const p1 = polygon[j];
    const p2 = polygon[i];
    if ((p1.y <= y && p2.y > y) || (p2.y <= y && p1.y > y)) {
      const t = (y - p1.y) / (p2.y - p1.y);
      xs.push(p1.x + t * (p2.x - p1.x));
    }
  }
  if (xs.length < 2) return null;
  xs.sort((a, b) => a - b);
  let bestSpan: [number, number] | null = null;
  let bestScore = -Infinity;
  for (let i = 0; i + 1 < xs.length; i += 2) {
    const span: [number, number] = [xs[i], xs[i + 1]];
    const width = span[1] - span[0];
    if (containingX !== undefined) {
      if (containingX >= span[0] && containingX <= span[1]) return span;
      const dist = Math.min(
        Math.abs(containingX - span[0]),
        Math.abs(containingX - span[1])
      );
      if (-dist > bestScore) {
        bestScore = -dist;
        bestSpan = span;
      }
    } else if (width > bestScore) {
      bestScore = width;
      bestSpan = span;
    }
  }
  return bestSpan;
}

/**
 * Returns an interior vertical chord `[yTop, yBottom]` inside `polygon` at column `x`.
 * If `containingY` is provided, picks the interior span containing it (or nearest).
 */
export function getPolygonVerticalSpanAtX(
  x: number,
  polygon: Point[],
  containingY?: number
): [number, number] | null {
  if (polygon.length < 3) return null;
  const ys: number[] = [];
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const p1 = polygon[j];
    const p2 = polygon[i];
    if ((p1.x <= x && p2.x > x) || (p2.x <= x && p1.x > x)) {
      const t = (x - p1.x) / (p2.x - p1.x);
      ys.push(p1.y + t * (p2.y - p1.y));
    }
  }
  if (ys.length < 2) return null;
  ys.sort((a, b) => a - b);
  let bestSpan: [number, number] | null = null;
  let bestScore = -Infinity;
  for (let i = 0; i + 1 < ys.length; i += 2) {
    const span: [number, number] = [ys[i], ys[i + 1]];
    const height = span[1] - span[0];
    if (containingY !== undefined) {
      if (containingY >= span[0] && containingY <= span[1]) return span;
      const dist = Math.min(
        Math.abs(containingY - span[0]),
        Math.abs(containingY - span[1])
      );
      if (-dist > bestScore) {
        bestScore = -dist;
        bestSpan = span;
      }
    } else if (height > bestScore) {
      bestScore = height;
      bestSpan = span;
    }
  }
  return bestSpan;
}

export interface PolygonLabelAnchor {
  /** Guaranteed interior point (unless polygon is degenerate) */
  center: Point;
  /** Safe usable width centered on `center` that stays inside the polygon */
  maxWidth: number;
  /** Safe usable height centered on `center` that stays inside the polygon */
  maxHeight: number;
  /** Inscribed circle radius at `center` */
  innerRadius: number;
}

/**
 * Computes a safe interior anchor point and contained bounding box for placing
 * a label inside any convex or concave polygon (bubble, zone, or site boundary).
 */
export function getPolygonLabelAnchor(
  points: Point[],
  preference: 'center' | 'top' = 'center'
): PolygonLabelAnchor {
  if (points.length === 0) {
    return { center: { x: 0, y: 0 }, maxWidth: 0, maxHeight: 0, innerRadius: 0 };
  }
  const bbox = calculateBoundingBox(points);
  if (points.length < 3 || bbox.width < 1e-6 || bbox.height < 1e-6) {
    return {
      center: { x: bbox.minX + bbox.width / 2, y: bbox.minY + bbox.height / 2 },
      maxWidth: bbox.width,
      maxHeight: bbox.height,
      innerRadius: 0,
    };
  }

  // Compute safe symmetric box width & height around an interior point
  const measureSafeBox = (center: Point): PolygonLabelAnchor => {
    const hSpan = getPolygonHorizontalSpanAtY(center.y, points, center.x);
    const vSpan = getPolygonVerticalSpanAtX(center.x, points, center.y);
    const innerRadius = isPointInPolygon(center, points)
      ? distancePointToPolygonBoundary(center, points)
      : 0;
    const rawW = hSpan
      ? Math.max(0, 2 * Math.min(center.x - hSpan[0], hSpan[1] - center.x))
      : innerRadius * 2;
    const rawH = vSpan
      ? Math.max(0, 2 * Math.min(center.y - vSpan[0], vSpan[1] - center.y))
      : innerRadius * 2;
    // Also check slightly above and below center so text corners don't poke past angled edges
    let safeW = rawW;
    const probeDy = Math.min(rawH * 0.22, innerRadius * 0.55);
    if (probeDy > 1e-4) {
      for (const dy of [-probeDy, probeDy]) {
        const span = getPolygonHorizontalSpanAtY(center.y + dy, points, center.x);
        if (span && center.x >= span[0] && center.x <= span[1]) {
          const w = 2 * Math.min(center.x - span[0], span[1] - center.x);
          if (w < safeW) safeW = w;
        }
      }
    }
    return {
      center,
      maxWidth: Math.max(innerRadius * 1.35, safeW * 0.84),
      maxHeight: Math.max(innerRadius * 1.15, rawH * 0.72),
      innerRadius,
    };
  };

  if (preference === 'top') {
    // Pick the highest interior slice near the top that has decent width (keeps site boundary labels tucked inside top)
    let bestTop: { center: Point; width: number } | null = null;
    const steps = 10;
    for (let i = 1; i <= steps; i++) {
      const y = bbox.minY + bbox.height * (0.08 + (i - 1) * 0.045);
      const span = getPolygonHorizontalSpanAtY(y, points);
      if (!span) continue;
      const w = span[1] - span[0];
      if (!bestTop || w > bestTop.width * 1.25) {
        bestTop = { center: { x: (span[0] + span[1]) / 2, y }, width: w };
      }
      if (w >= bbox.width * 0.48) {
        return measureSafeBox({ x: (span[0] + span[1]) / 2, y });
      }
    }
    if (bestTop) return measureSafeBox(bestTop.center);
  }

  // Grid search + refinement for pole of inaccessibility (deepest interior point)
  let bestPt = calculatePolygonCentroid(points);
  let bestDist = isPointInPolygon(bestPt, points)
    ? distancePointToPolygonBoundary(bestPt, points)
    : -1;
  const centroidPt = bestPt;
  const centroidDist = bestDist;

  const gridN = 10;
  let stepX = bbox.width / gridN;
  let stepY = bbox.height / gridN;
  for (let gx = 0; gx <= gridN; gx++) {
    const x = bbox.minX + (gx + 0.5) * (bbox.width / (gridN + 1));
    for (let gy = 0; gy <= gridN; gy++) {
      const y = bbox.minY + (gy + 0.5) * (bbox.height / (gridN + 1));
      const p = { x, y };
      if (!isPointInPolygon(p, points)) continue;
      const d = distancePointToPolygonBoundary(p, points);
      if (d > bestDist) {
        bestDist = d;
        bestPt = p;
      }
    }
  }

  // Two-pass local refinement around best interior candidate
  for (let pass = 0; pass < 2; pass++) {
    stepX *= 0.4;
    stepY *= 0.4;
    const base = bestPt;
    for (let ox = -2; ox <= 2; ox++) {
      for (let oy = -2; oy <= 2; oy++) {
        if (ox === 0 && oy === 0) continue;
        const p = { x: base.x + ox * stepX * 0.5, y: base.y + oy * stepY * 0.5 };
        if (!isPointInPolygon(p, points)) continue;
        const d = distancePointToPolygonBoundary(p, points);
        if (d > bestDist) {
          bestDist = d;
          bestPt = p;
        }
      }
    }
  }

  // Keep balanced centroid when it's already comfortably inside the polygon
  if (centroidDist > 0 && centroidDist >= bestDist * 0.7) {
    return measureSafeBox(centroidPt);
  }
  return measureSafeBox(bestPt);
}

/**
 * Returns a safe inscribed rectangular label box inside a circle, rounded-rect, or polygon bubble.
 * Input dimensions are in the caller's rendering unit (pixels on canvas/sheet, mm on PDF).
 */
export function getBubbleContainedLabelBox(
  shape: 'circle' | 'rounded-rect' | 'polygon' | undefined,
  wUnit: number,
  hUnit: number,
  rUnit: number,
  polyAnchorUnit?: PolygonLabelAnchor
): { maxWidth: number; maxHeight: number } {
  if (shape === 'polygon' && polyAnchorUnit) {
    return {
      maxWidth: Math.max(1, polyAnchorUnit.maxWidth),
      maxHeight: Math.max(1, polyAnchorUnit.maxHeight),
    };
  }
  if (shape === 'rounded-rect') {
    return {
      maxWidth: Math.max(1, wUnit * 0.82),
      maxHeight: Math.max(1, hUnit * 0.78),
    };
  }
  // Circle inscribed rectangle: (0.72*2)^2 + (0.52*2)^2 ≈ 2.07 + 1.08 = 3.15 < 4 (fits comfortably inside circle)
  return {
    maxWidth: Math.max(1, rUnit * 1.48),
    maxHeight: Math.max(1, rUnit * 1.18),
  };
}

export interface FittedLabelResult {
  titleLines: string[];
  subtitleLine: string | null;
  fontSize: number;
  subtitleFontSize: number;
  lineHeight: number;
  totalHeight: number;
}

function wrapTextIntoLines(
  text: string,
  maxWidth: number,
  fontSize: number,
  measureWidth: (s: string, fs: number) => number,
  maxLines: number
): { lines: string[]; fitsWidth: boolean } {
  const clean = text.trim();
  if (!clean) return { lines: [], fitsWidth: true };
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  let fitsWidth = true;

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (measureWidth(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else if (current) {
      lines.push(current);
      if (measureWidth(word, fontSize) > maxWidth) {
        fitsWidth = false;
      }
      current = word;
    } else {
      fitsWidth = false;
      current = word;
    }
  }
  if (current) lines.push(current);

  if (lines.length > maxLines) {
    return { lines, fitsWidth: false };
  }
  return { lines, fitsWidth };
}

/**
 * Word-wraps and scales `title` (plus optional `subtitle` such as area `m²`)
 * so the rendered text block fits strictly inside `(maxWidth, maxHeight)`.
 */
export function fitLabelToBox(
  title: string,
  subtitle: string | null,
  maxWidth: number,
  maxHeight: number,
  baseFontSize: number,
  options?: {
    minFontSize?: number;
    subtitleScale?: number;
    lineHeight?: number;
    maxTitleLines?: number;
    measureWidth?: (text: string, fontSize: number) => number;
  }
): FittedLabelResult {
  const minFontSize = options?.minFontSize ?? Math.max(4, baseFontSize * 0.42);
  const subtitleScale = options?.subtitleScale ?? 0.82;
  const lineHeight = options?.lineHeight ?? 1.2;
  const maxTitleLines = options?.maxTitleLines ?? 3;
  const measureWidth =
    options?.measureWidth ?? ((s: string, fs: number) => s.length * fs * 0.6);

  const safeW = Math.max(1, maxWidth);
  const safeH = Math.max(1, maxHeight);
  const hasSubtitle = Boolean(subtitle && subtitle.trim().length > 0);

  // Shrink font size smoothly until wrapped title + subtitle both fit within safeW and safeH
  let best: FittedLabelResult | null = null;
  for (let step = 0; step <= 14; step++) {
    const t = step / 14;
    const fs = baseFontSize + (minFontSize - baseFontSize) * t;
    const subFs = fs * subtitleScale;
    const wrapped = wrapTextIntoLines(title, safeW, fs, measureWidth, maxTitleLines);
    const subFitsW = !hasSubtitle || measureWidth(subtitle!, subFs) <= safeW;
    const titleH = wrapped.lines.length * fs * lineHeight;
    const subH = hasSubtitle ? subFs * lineHeight : 0;
    const totalH = titleH + subH;

    best = {
      titleLines: wrapped.lines,
      subtitleLine: hasSubtitle ? subtitle!.trim() : null,
      fontSize: fs,
      subtitleFontSize: subFs,
      lineHeight,
      totalHeight: totalH,
    };

    if (wrapped.fitsWidth && subFitsW && totalH <= safeH) {
      return best;
    }
  }

  return (
    best ?? {
      titleLines: [title],
      subtitleLine: hasSubtitle ? subtitle!.trim() : null,
      fontSize: minFontSize,
      subtitleFontSize: minFontSize * subtitleScale,
      lineHeight,
      totalHeight: minFontSize * lineHeight * (hasSubtitle ? 2 : 1),
    }
  );
}

