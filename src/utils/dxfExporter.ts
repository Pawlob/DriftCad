import type {
  CadEntity,
  OpeningEntity,
  Point,
  StructuralGridConfig,
  WallEntity,
} from '../types/cad';
import {
  CAD_LAYERS,
  CAD_LAYER_META,
  normalizePolygonPoints,
} from './exportTypes';
import { roundTo } from './geometry';
import { buildWallOutlinePolygon } from './metrics';
import { buildPathGeometry, computeParkingBay } from './step6Geometry';
import { buildSmoothContourPoints, computeContourMidpointAndTangent, formatElevationLabel } from './contourMath';

export interface DxfExportOptions {
  entities: CadEntity[];
  structuralGrid: StructuralGridConfig;
  levelId: string | 'all';
  includeGrid?: boolean;
  includeText?: boolean;
  projectTitle?: string;
}

/**
 * Convert canvas world meters (Y-down) into standard AutoCAD coordinates (Y-up)
 * so plans open right-side up in AutoCAD, Civil 3D, ArchiCAD, and DWG converters.
 */
function toCadPoint(p: Point): { x: number; y: number } {
  return { x: roundTo(p.x, 4), y: roundTo(-p.y, 4) };
}

function escapeDxfText(input: string): string {
  return input
    .replace(/\r?\n/g, ' ')
    .replace(/[^\x20-\x7E]/g, '')
    .trim();
}

function pushPair(out: string[], code: number, value: string | number): void {
  out.push(String(code), String(value));
}

function addLine(
  out: string[],
  layer: string,
  a: Point,
  b: Point
): void {
  const ca = toCadPoint(a);
  const cb = toCadPoint(b);
  pushPair(out, 0, 'LINE');
  pushPair(out, 8, layer);
  pushPair(out, 10, ca.x);
  pushPair(out, 20, ca.y);
  pushPair(out, 30, 0);
  pushPair(out, 11, cb.x);
  pushPair(out, 21, cb.y);
  pushPair(out, 31, 0);
}

function addLwPolyline(
  out: string[],
  layer: string,
  points: Point[],
  closed = true
): void {
  const clean = closed ? normalizePolygonPoints(points) : points;
  if (clean.length < 2) return;
  pushPair(out, 0, 'LWPOLYLINE');
  pushPair(out, 8, layer);
  pushPair(out, 90, clean.length);
  pushPair(out, 70, closed ? 1 : 0);
  for (const p of clean) {
    const cp = toCadPoint(p);
    pushPair(out, 10, cp.x);
    pushPair(out, 20, cp.y);
  }
}

function addCircle(
  out: string[],
  layer: string,
  center: Point,
  radius: number
): void {
  const cc = toCadPoint(center);
  pushPair(out, 0, 'CIRCLE');
  pushPair(out, 8, layer);
  pushPair(out, 10, cc.x);
  pushPair(out, 20, cc.y);
  pushPair(out, 30, 0);
  pushPair(out, 40, roundTo(Math.max(0.05, radius), 4));
}

function addArc(
  out: string[],
  layer: string,
  center: Point,
  radius: number,
  startDeg: number,
  endDeg: number
): void {
  const cc = toCadPoint(center);
  pushPair(out, 0, 'ARC');
  pushPair(out, 8, layer);
  pushPair(out, 10, cc.x);
  pushPair(out, 20, cc.y);
  pushPair(out, 30, 0);
  pushPair(out, 40, roundTo(Math.max(0.05, radius), 4));
  pushPair(out, 50, roundTo(startDeg, 2));
  pushPair(out, 51, roundTo(endDeg, 2));
}

function addText(
  out: string[],
  layer: string,
  position: Point,
  text: string,
  heightM = 0.5
): void {
  const clean = escapeDxfText(text);
  if (!clean) return;
  const cp = toCadPoint(position);
  pushPair(out, 0, 'TEXT');
  pushPair(out, 8, layer);
  pushPair(out, 10, cp.x);
  pushPair(out, 20, cp.y);
  pushPair(out, 30, 0);
  pushPair(out, 40, roundTo(Math.max(0.15, heightM), 3));
  pushPair(out, 1, clean);
}

function addOpeningToDxf(
  out: string[],
  opening: OpeningEntity,
  parentWall?: WallEntity
): void {
  const rad = (opening.rotationDeg * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const nx = -uy;
  const ny = ux;
  const halfW = opening.widthM / 2;
  const halfT = (parentWall?.thicknessM ?? 0.2) / 2;
  const flipSign = opening.flip ? -1 : 1;

  const pLeft: Point = { x: opening.x - ux * halfW, y: opening.y - uy * halfW };
  const pRight: Point = { x: opening.x + ux * halfW, y: opening.y + uy * halfW };

  // Frame jambs
  addLine(
    out,
    CAD_LAYERS.doorsWindows,
    { x: pLeft.x - nx * halfT, y: pLeft.y - ny * halfT },
    { x: pLeft.x + nx * halfT, y: pLeft.y + ny * halfT }
  );
  addLine(
    out,
    CAD_LAYERS.doorsWindows,
    { x: pRight.x - nx * halfT, y: pRight.y - ny * halfT },
    { x: pRight.x + nx * halfT, y: pRight.y + ny * halfT }
  );

  if (opening.openingKind === 'window') {
    addLine(
      out,
      CAD_LAYERS.doorsWindows,
      { x: pLeft.x - nx * halfT, y: pLeft.y - ny * halfT },
      { x: pRight.x - nx * halfT, y: pRight.y - ny * halfT }
    );
    addLine(
      out,
      CAD_LAYERS.doorsWindows,
      { x: pLeft.x + nx * halfT, y: pLeft.y + ny * halfT },
      { x: pRight.x + nx * halfT, y: pRight.y + ny * halfT }
    );
    addLine(out, CAD_LAYERS.doorsWindows, pLeft, pRight);
  } else if (opening.openingKind === 'sliding-door') {
    addLine(
      out,
      CAD_LAYERS.doorsWindows,
      { x: pLeft.x - nx * (halfT * 0.4), y: pLeft.y - ny * (halfT * 0.4) },
      { x: opening.x + ux * (halfW * 0.2) - nx * (halfT * 0.4), y: opening.y + uy * (halfW * 0.2) - ny * (halfT * 0.4) }
    );
    addLine(
      out,
      CAD_LAYERS.doorsWindows,
      { x: opening.x - ux * (halfW * 0.2) + nx * (halfT * 0.4), y: opening.y - uy * (halfW * 0.2) + ny * (halfT * 0.4) },
      { x: pRight.x + nx * (halfT * 0.4), y: pRight.y + ny * (halfT * 0.4) }
    );
  } else {
    // Swing door leaf + quarter swing arc (mapped into CAD Y-up angles)
    const leafTip: Point = {
      x: pLeft.x + nx * opening.widthM * flipSign,
      y: pLeft.y + ny * opening.widthM * flipSign,
    };
    addLine(out, CAD_LAYERS.doorsWindows, pLeft, leafTip);
    const cadStartAngle = (-opening.rotationDeg + 360) % 360;
    const startDeg = flipSign > 0 ? (cadStartAngle + 270) % 360 : cadStartAngle;
    const endDeg = flipSign > 0 ? cadStartAngle : (cadStartAngle + 90) % 360;
    addArc(out, CAD_LAYERS.doorsWindows, pLeft, opening.widthM, startDeg, endDeg);
  }
}

/**
 * Generate a clean, universal ASCII AutoCAD DXF string (1 drawing unit = 1 meter).
 * Compatible with AutoCAD, Civil 3D, ArchiCAD, LibreCAD, Rhino, and DWG converters.
 */
export function generateDxfString(options: DxfExportOptions): string {
  const {
    entities,
    structuralGrid,
    levelId,
    includeGrid = true,
    includeText = true,
    projectTitle = 'DraftGrid Export',
  } = options;

  const out: string[] = [];

  // HEADER section (Metric meters: $INSUNITS = 6)
  pushPair(out, 0, 'SECTION');
  pushPair(out, 2, 'HEADER');
  pushPair(out, 9, '$ACADVER');
  pushPair(out, 1, 'AC1015');
  pushPair(out, 9, '$INSUNITS');
  pushPair(out, 70, 6);
  pushPair(out, 9, '$MEASUREMENT');
  pushPair(out, 70, 1);
  pushPair(out, 0, 'ENDSEC');

  // TABLES section (Layer definitions)
  pushPair(out, 0, 'SECTION');
  pushPair(out, 2, 'TABLES');
  pushPair(out, 0, 'TABLE');
  pushPair(out, 2, 'LAYER');
  pushPair(out, 70, CAD_LAYER_META.length + 1);

  pushPair(out, 0, 'LAYER');
  pushPair(out, 2, '0');
  pushPair(out, 70, 0);
  pushPair(out, 62, 7);
  pushPair(out, 6, 'CONTINUOUS');

  for (const layer of CAD_LAYER_META) {
    pushPair(out, 0, 'LAYER');
    pushPair(out, 2, layer.name);
    pushPair(out, 70, 0);
    pushPair(out, 62, layer.colorAci);
    pushPair(out, 6, 'CONTINUOUS');
  }
  pushPair(out, 0, 'ENDTAB');
  pushPair(out, 0, 'ENDSEC');

  // ENTITIES section
  pushPair(out, 0, 'SECTION');
  pushPair(out, 2, 'ENTITIES');

  if (includeText && projectTitle) {
    addText(out, CAD_LAYERS.textAreas, { x: 0, y: -2.2 }, projectTitle, 0.9);
  }

  // Structural Grid
  if (includeGrid && structuralGrid.enabled) {
    const { originX, originY, spacingXM, spacingYM, cols, rows } = structuralGrid;
    const sx = Math.max(0.5, spacingXM);
    const sy = Math.max(0.5, spacingYM);
    const maxX = originX + cols * sx;
    const maxY = originY + rows * sy;

    for (let c = 0; c <= cols; c++) {
      const wx = originX + c * sx;
      addLine(out, CAD_LAYERS.grid, { x: wx, y: originY - 1.5 }, { x: wx, y: maxY + 1 });
      addCircle(out, CAD_LAYERS.grid, { x: wx, y: originY - 2.3 }, 0.7);
      if (includeText) {
        addText(out, CAD_LAYERS.grid, { x: wx - 0.2, y: originY - 2.1 }, String(c + 1), 0.55);
      }
    }
    for (let r = 0; r <= rows; r++) {
      const wy = originY + r * sy;
      addLine(out, CAD_LAYERS.grid, { x: originX - 1.5, y: wy }, { x: maxX + 1, y: wy });
      addCircle(out, CAD_LAYERS.grid, { x: originX - 2.3, y: wy }, 0.7);
      if (includeText) {
        addText(
          out,
          CAD_LAYERS.grid,
          { x: originX - 2.5, y: wy + 0.2 },
          String.fromCharCode(65 + (r % 26)),
          0.55
        );
      }
    }
  }

  const wallMap = new Map<string, WallEntity>();
  for (const e of entities) {
    if (e.type === 'wall') wallMap.set(e.id, e);
  }

  const filtered = entities.filter((e) => {
    if (levelId === 'all') return true;
    const isBoundary = e.type === 'zone' && Boolean(e.isSiteBoundary);
    return e.levelId === levelId || isBoundary;
  });

  for (const e of filtered) {
    if (e.type === 'zone') {
      const layer = e.isSiteBoundary
        ? CAD_LAYERS.baseBoundary
        : CAD_LAYERS.zoning;
      addLwPolyline(out, layer, e.points, true);
      if (includeText && e.points.length >= 3) {
        const minX = Math.min(...e.points.map((p) => p.x));
        const minY = Math.min(...e.points.map((p) => p.y));
        const text = e.isSiteBoundary
          ? `${e.label} (${e.metrics.areaSqM.toFixed(1)} m2, P ${e.metrics.lengthM.toFixed(1)} m)`
          : `${e.label} (${e.metrics.areaSqM.toFixed(1)} m2)`;
        addText(out, CAD_LAYERS.textAreas, { x: minX + 0.6, y: minY + 1.1 }, text, 0.5);
      }
    } else if (e.type === 'bubble') {
      if (e.shape === 'polygon' && e.points && e.points.length >= 3) {
        addLwPolyline(out, CAD_LAYERS.bubbleDiag, e.points, true);
      } else if (e.shape === 'rounded-rect') {
        const hw = (e.widthM ?? e.radius * 2) / 2;
        const hh = (e.heightM ?? e.radius * 1.6) / 2;
        addLwPolyline(
          out,
          CAD_LAYERS.bubbleDiag,
          [
            { x: e.x - hw, y: e.y - hh },
            { x: e.x + hw, y: e.y - hh },
            { x: e.x + hw, y: e.y + hh },
            { x: e.x - hw, y: e.y + hh },
          ],
          true
        );
      } else {
        addCircle(out, CAD_LAYERS.bubbleDiag, { x: e.x, y: e.y }, e.radius);
      }
      if (includeText) {
        addText(
          out,
          CAD_LAYERS.textAreas,
          { x: e.x - 1.5, y: e.y },
          `${e.label} ${e.metrics.areaSqM.toFixed(0)} m2`,
          0.48
        );
      }
    } else if (e.type === 'connector') {
      addLine(out, CAD_LAYERS.bubbleDiag, e.points[0], e.points[1]);
    } else if (e.type === 'line') {
      addLine(out, CAD_LAYERS.siteSymbols, e.points[0], e.points[1]);
      if (includeText) {
        const mx = (e.points[0].x + e.points[1].x) / 2;
        const my = (e.points[0].y + e.points[1].y) / 2;
        addText(
          out,
          CAD_LAYERS.textAreas,
          { x: mx + 0.25, y: my - 0.25 },
          `${e.metrics.lengthM.toFixed(1)} m`,
          0.38
        );
      }
    } else if (e.type === 'wall') {
      const outline = buildWallOutlinePolygon(e.points, e.thicknessM);
      if (outline.length >= 4) {
        addLwPolyline(out, CAD_LAYERS.walls, outline, true);
      }
    } else if (e.type === 'opening') {
      addOpeningToDxf(out, e, wallMap.get(e.wallId));
    } else if (e.type === 'stamp') {
      const r = 1.8 * Math.max(0.3, e.scale);
      addCircle(out, CAD_LAYERS.siteSymbols, { x: e.x, y: e.y }, r);
      const rad = ((e.rotationDeg - 90) * Math.PI) / 180;
      addLine(
        out,
        CAD_LAYERS.siteSymbols,
        { x: e.x, y: e.y },
        { x: e.x + Math.cos(rad) * r * 1.4, y: e.y + Math.sin(rad) * r * 1.4 }
      );
      if (includeText) {
        addText(out, CAD_LAYERS.siteSymbols, { x: e.x + r + 0.3, y: e.y }, e.label, 0.4);
      }
    } else if (e.type === 'label') {
      if (includeText) {
        addText(out, CAD_LAYERS.textAreas, { x: e.x, y: e.y }, e.text, 0.55);
      }
    } else if (e.type === 'contour' && e.points.length >= 2) {
      const smooth = buildSmoothContourPoints(e.points, 6);
      addLwPolyline(out, CAD_LAYERS.siteSymbols, smooth, false);
      if (includeText && e.showLabel !== false) {
        const mid = computeContourMidpointAndTangent(e.points);
        addText(
          out,
          CAD_LAYERS.textAreas,
          mid.point,
          formatElevationLabel(e.elevationM),
          0.42
        );
      }
    } else if (e.type === 'path') {
      const layer =
        e.pathKind === 'vehicular'
          ? CAD_LAYERS.roadVehicular
          : CAD_LAYERS.pathPedestrian;
      const geom = buildPathGeometry(
        e.points,
        e.widthM,
        Boolean(e.curved),
        e.filletRadiusM ?? 2.5
      );
      if (geom.polygon.length >= 3) {
        addLwPolyline(out, layer, geom.polygon, true);
      }
      if (geom.centerline.length >= 2 && e.pathKind === 'vehicular') {
        addLwPolyline(out, layer, geom.centerline, false);
      }
      if (includeText && geom.centerline.length >= 2) {
        const mid = geom.centerline[Math.floor(geom.centerline.length / 2)];
        addText(out, CAD_LAYERS.textAreas, mid, `${e.label} (${e.widthM.toFixed(1)}m)`, 0.4);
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
      for (const gPoly of bay.greeneryPolygons) {
        if (gPoly.length >= 3) {
          addLwPolyline(out, CAD_LAYERS.greenery, gPoly, true);
        }
      }
      for (const aPoly of bay.aislePolygons) {
        if (aPoly.length >= 3) {
          addLwPolyline(out, CAD_LAYERS.roadVehicular, aPoly, true);
        }
      }
      for (const cl of bay.aisleCenterlines) {
        addLwPolyline(out, CAD_LAYERS.roadVehicular, cl, false);
      }
      for (const stall of bay.stalls) {
        addLwPolyline(out, CAD_LAYERS.parking, stall.corners, true);
      }
      if (includeText) {
        const mid = bay.aisleCenterline
          ? {
              x: (bay.aisleCenterline[0].x + bay.aisleCenterline[1].x) / 2,
              y: (bay.aisleCenterline[0].y + bay.aisleCenterline[1].y) / 2,
            }
          : {
              x: (e.points[0].x + (e.points[1]?.x ?? e.points[0].x)) / 2,
              y: (e.points[0].y + (e.points[1]?.y ?? e.points[0].y)) / 2,
            };
        const aisleLabel = bay.aisleWidthM > 0 ? ` (${bay.aisleWidthM.toFixed(1)}m AISLE)` : '';
        const greenLabel =
          bay.greeneryAreaSqM >= 0.5 ? ` +${bay.greeneryAreaSqM.toFixed(1)}m2 GREEN` : '';
        addText(out, CAD_LAYERS.parking, mid, `${bay.stallCount} STALLS${aisleLabel}${greenLabel}`, 0.45);
      }
    } else if (e.type === 'core') {
      const hw = e.widthM / 2;
      const hd = e.depthM / 2;
      const rad = (e.rotationDeg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const rot = (lx: number, ly: number): Point => ({
        x: e.x + lx * cos - ly * sin,
        y: e.y + lx * sin + ly * cos,
      });
      addLwPolyline(
        out,
        CAD_LAYERS.coreStairs,
        [rot(-hw, -hd), rot(hw, -hd), rot(hw, hd), rot(-hw, hd)],
        true
      );
      if (e.coreKind === 'elevator') {
        addLine(out, CAD_LAYERS.coreStairs, rot(-hw, -hd), rot(hw, hd));
        addLine(out, CAD_LAYERS.coreStairs, rot(hw, -hd), rot(-hw, hd));
      } else if (e.coreKind.startsWith('stair-')) {
        const steps = Math.max(4, Math.min(18, Math.round((e.riserCount ?? 14) / 2)));
        for (let i = 1; i < steps; i++) {
          const ly = -hd + (i / steps) * e.depthM;
          addLine(out, CAD_LAYERS.coreStairs, rot(-hw, ly), rot(hw, ly));
        }
      } else if (e.coreKind === 'tree') {
        addCircle(out, CAD_LAYERS.coreStairs, { x: e.x, y: e.y }, Math.min(hw, hd));
      }
      if (includeText) {
        addText(out, CAD_LAYERS.coreStairs, { x: e.x - 0.6, y: e.y }, e.label, 0.36);
      }
    } else if (e.type === 'room-tag') {
      if (e.showOutline ?? true) {
        const hw = e.widthM / 2;
        const hd = e.depthM / 2;
        addLwPolyline(
          out,
          CAD_LAYERS.textAreas,
          [
            { x: e.x - hw, y: e.y - hd },
            { x: e.x + hw, y: e.y - hd },
            { x: e.x + hw, y: e.y + hd },
            { x: e.x - hw, y: e.y + hd },
          ],
          true
        );
      }
      if (includeText) {
        addText(
          out,
          CAD_LAYERS.textAreas,
          { x: e.x - 1.2, y: e.y },
          `${e.roomName} ${(e.widthM * e.depthM).toFixed(1)} m2`,
          0.42
        );
      }
    }
  }

  pushPair(out, 0, 'ENDSEC');
  pushPair(out, 0, 'EOF');

  return `${out.join('\n')}\n`;
}
