import type {
  CadEntity,
  CoreKind,
  LevelConfig,
  Point,
  SeasonPreset,
  StampKind,
  ZoneEntity,
} from '../types/cad';
import { getEntityCenter, getEntityHalfExtents } from './geometry';
import { computeParkingBay } from './step6Geometry';

export type PaperSizeId = 'A4' | 'A3' | 'A2' | 'A1' | 'Arch D';
export type SheetOrientation = 'landscape' | 'portrait';
export type SheetViewPreset =
  | 'site-analysis'
  | 'bubble-zoning'
  | `level:${string}`;

export interface PaperSizeSpec {
  id: PaperSizeId;
  label: string;
  /** Width in millimeters in landscape orientation */
  widthMm: number;
  /** Height in millimeters in landscape orientation */
  heightMm: number;
}

export const PAPER_SIZES: Record<PaperSizeId, PaperSizeSpec> = {
  A4: { id: 'A4', label: 'A4 (297 × 210 mm)', widthMm: 297, heightMm: 210 },
  A3: { id: 'A3', label: 'A3 (420 × 297 mm)', widthMm: 420, heightMm: 297 },
  A2: { id: 'A2', label: 'A2 (594 × 420 mm)', widthMm: 594, heightMm: 420 },
  A1: { id: 'A1', label: 'A1 (841 × 594 mm)', widthMm: 841, heightMm: 594 },
  'Arch D': {
    id: 'Arch D',
    label: 'Arch D (914 × 610 mm)',
    widthMm: 914.4,
    heightMm: 609.6,
  },
};

export const PAPER_SIZE_LIST: PaperSizeSpec[] = Object.values(PAPER_SIZES);

export const STANDARD_SCALE_DENOMINATORS = [
  50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000,
];

export interface SheetLayerFlags {
  baseMap: boolean;
  siteAnalysis: boolean;
  bubbleDiagram: boolean;
  zoning: boolean;
  structuralGrid: boolean;
  schematic: boolean;
  annotations: boolean;
}

export const DEFAULT_SHEET_LAYER_FLAGS: SheetLayerFlags = {
  baseMap: true,
  siteAnalysis: true,
  bubbleDiagram: true,
  zoning: true,
  structuralGrid: true,
  schematic: true,
  annotations: true,
};

export interface TitleBlockMeta {
  clientName: string;
  designerName: string;
  date: string;
  sheetNumber: string;
  autoScale: boolean;
  scaleDenominator: number;
}

export const CAD_LAYERS = {
  baseBoundary: '0-BASE-BOUNDARY',
  siteSymbols: 'A-SITE-SYMBOLS',
  bubbleDiag: 'A-BUBBLE-DIAG',
  zoning: 'A-ZONING',
  grid: 'A-GRID',
  walls: 'A-WALLS',
  doorsWindows: 'A-DOORS-WINDOWS',
  roadVehicular: 'A-ROAD-VEHICULAR',
  pathPedestrian: 'A-PATH-PEDESTRIAN',
  parking: 'A-PARKING',
  greenery: 'A-LANDSCAPE-GREEN',
  coreStairs: 'A-CORE-STAIRS',
  textAreas: 'A-TEXT-AREAS',
} as const;

export const CAD_LAYER_META: { name: string; colorAci: number; desc: string }[] = [
  { name: CAD_LAYERS.baseBoundary, colorAci: 7, desc: 'Site boundary polygons & lot lines' },
  { name: CAD_LAYERS.siteSymbols, colorAci: 4, desc: 'North arrow, sun path, wind & site vectors' },
  { name: CAD_LAYERS.bubbleDiag, colorAci: 5, desc: 'Program bubbles & adjacency connectors' },
  { name: CAD_LAYERS.zoning, colorAci: 3, desc: 'Zoning blocks & buildable envelopes' },
  { name: CAD_LAYERS.grid, colorAci: 8, desc: 'Structural column grid axes & bubbles' },
  { name: CAD_LAYERS.walls, colorAci: 7, desc: 'Double-line parametric walls' },
  { name: CAD_LAYERS.doorsWindows, colorAci: 6, desc: 'Door swings, sliders & window openings' },
  { name: CAD_LAYERS.roadVehicular, colorAci: 251, desc: 'Vehicular driveways, curb edges & centerlines' },
  { name: CAD_LAYERS.pathPedestrian, colorAci: 30, desc: 'Pedestrian walkways & plaza hardscape' },
  { name: CAD_LAYERS.parking, colorAci: 5, desc: 'Generated parking bays & stall striping' },
  { name: CAD_LAYERS.greenery, colorAci: 3, desc: 'Landscape greenery islands & angled parking buffers' },
  { name: CAD_LAYERS.coreStairs, colorAci: 1, desc: 'Staircases, elevators & schematic core blocks' },
  { name: CAD_LAYERS.textAreas, colorAci: 7, desc: 'Labels, annotations & area readouts' },
];

export function getOrientedPaperMm(
  paperSize: PaperSizeId,
  orientation: SheetOrientation
): { widthMm: number; heightMm: number } {
  const spec = PAPER_SIZES[paperSize];
  return orientation === 'landscape'
    ? { widthMm: spec.widthMm, heightMm: spec.heightMm }
    : { widthMm: spec.heightMm, heightMm: spec.widthMm };
}

/** Find the tightest standard architectural scale denominator (1:N) that fits bounds into drawMm */
export function computeSheetScaleDenominator(
  worldWidthM: number,
  worldHeightM: number,
  drawWidthMm: number,
  drawHeightMm: number,
  paddingFraction = 0.9
): number {
  const safeDrawW = Math.max(20, drawWidthMm * paddingFraction);
  const safeDrawH = Math.max(20, drawHeightMm * paddingFraction);
  const minDenomX = (Math.max(1, worldWidthM) * 1000) / safeDrawW;
  const minDenomY = (Math.max(1, worldHeightM) * 1000) / safeDrawH;
  const required = Math.max(minDenomX, minDenomY);

  for (const denom of STANDARD_SCALE_DENOMINATORS) {
    if (denom >= required) return denom;
  }
  return Math.ceil(required / 100) * 100;
}

/** Compute world bounding box (meters) for a subset of entities and optional site boundary */
export function computeSceneBoundsMeters(
  entities: CadEntity[],
  baseMapBounds?: { x: number; y: number; widthM: number; heightM: number } | null
): { minX: number; minY: number; maxX: number; maxY: number; widthM: number; heightM: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  if (baseMapBounds && baseMapBounds.widthM > 0 && baseMapBounds.heightM > 0) {
    minX = Math.min(minX, baseMapBounds.x);
    minY = Math.min(minY, baseMapBounds.y);
    maxX = Math.max(maxX, baseMapBounds.x + baseMapBounds.widthM);
    maxY = Math.max(maxY, baseMapBounds.y + baseMapBounds.heightM);
  }

  for (const e of entities) {
    const c = getEntityCenter(e);
    const ext = getEntityHalfExtents(e);
    minX = Math.min(minX, c.x - ext.halfW);
    minY = Math.min(minY, c.y - ext.halfH);
    maxX = Math.max(maxX, c.x + ext.halfW);
    maxY = Math.max(maxY, c.y + ext.halfH);
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 60;
    maxY = 40;
  }

  const pad = 2;
  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;

  return {
    minX,
    minY,
    maxX,
    maxY,
    widthM: Math.max(1, maxX - minX),
    heightM: Math.max(1, maxY - minY),
  };
}

/** Pick a clean graphic scale bar total length (in meters) for a given drawing scale */
export function pickScaleBarMeters(scaleDenominator: number, targetBarMm = 50): number {
  const idealM = (scaleDenominator * targetBarMm) / 1000;
  const niceValues = [1, 2, 5, 10, 15, 20, 25, 40, 50, 100, 200];
  let best = niceValues[0];
  let bestDiff = Infinity;
  for (const val of niceValues) {
    const diff = Math.abs(val - idealM);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = val;
    }
  }
  return best;
}

/** Synchronize sheet North Arrow rotation with the placed Site Analysis North Arrow stamp */
export function getNorthArrowRotationDeg(entities: CadEntity[]): number {
  const stamp = entities.find(
    (e) => e.type === 'stamp' && e.stampKind === 'north-arrow'
  );
  if (stamp && stamp.type === 'stamp') {
    return stamp.rotationDeg;
  }
  return 0;
}

/** Check if an entity should render given SheetLayerFlags and level scope */
export function shouldIncludeEntityOnSheet(
  entity: CadEntity,
  flags: SheetLayerFlags,
  activeLevelId: string | 'all'
): boolean {
  const isBoundary = entity.type === 'zone' && Boolean(entity.isSiteBoundary);
  if (activeLevelId !== 'all' && entity.levelId !== activeLevelId && !isBoundary) {
    return false;
  }
  if (entity.type === 'parking') {
    const isSiteAnalysisSheet =
      flags.siteAnalysis && !flags.bubbleDiagram && !flags.schematic;
    if (isSiteAnalysisSheet) {
      return false;
    }
    if (entity.layerId === 'zoning' || entity.layerId === 'schematic') {
      return flags.zoning || flags.schematic;
    }
  }
  switch (entity.layerId) {
    case 'site-analysis':
      return flags.siteAnalysis || isBoundary;
    case 'bubble-diagram':
      return flags.bubbleDiagram;
    case 'zoning':
      return flags.zoning;
    case 'schematic':
      return flags.schematic;
    case 'annotations':
      return flags.annotations;
    default:
      return true;
  }
}

/** Build program and site-element legend entries from visible entities on the sheet */
export type SheetLegendKind =
  | 'zone'
  | 'bubble'
  | 'path'
  | 'parking'
  | 'core'
  | 'stamp'
  | 'contour';

export interface SheetLegendItem {
  label: string;
  areaSqM: number;
  valueText: string;
  color: string;
  stroke: string;
  kind: SheetLegendKind;
  section: 'program' | 'site';
  count?: number;
  stampKind?: StampKind;
  seasonPreset?: SeasonPreset;
  customImageSrc?: string;
  customImageAspect?: number;
}

const STAMP_LEGEND_META: Record<
  Exclude<StampKind, 'north-arrow'>,
  { label: string; color: string; stroke: string }
> = {
  'sun-path': { label: 'Sun Path Arc', color: '#fef3c7', stroke: '#b45309' },
  'wind-arrow': { label: 'Prevailing Wind', color: '#e0f2fe', stroke: '#0284c7' },
  'noise-source': { label: 'Noise Source', color: '#fee2e2', stroke: '#dc2626' },
  'view-good': { label: 'Good View', color: '#dcfce7', stroke: '#15803d' },
  'view-blocked': { label: 'Blocked View', color: '#f1f5f9', stroke: '#475569' },
  'access-pedestrian': { label: 'Pedestrian Entry', color: '#d1fae5', stroke: '#047857' },
  'access-vehicular': { label: 'Vehicular Access', color: '#e2e8f0', stroke: '#334155' },
  'curb-cut': { label: 'Curb Cut Entry', color: '#e2e8f0', stroke: '#334155' },
  'dropoff-loop': { label: 'Drop-off Loop', color: '#dbeafe', stroke: '#1d4ed8' },
  crosswalk: { label: 'Crosswalk', color: '#f8fafc', stroke: '#475569' },
  'water-pond': { label: 'Pond / Lake', color: '#bae6fd', stroke: '#0369a1' },
  'water-stream': { label: 'Stream / Creek', color: '#bae6fd', stroke: '#0284c7' },
  'wetland-marsh': { label: 'Wetland / Marsh', color: '#ccfbf1', stroke: '#0f766e' },
  'tree-existing': { label: 'Existing Tree', color: '#bbf7d0', stroke: '#15803d' },
  'tree-cluster': { label: 'Tree Grove', color: '#86efac', stroke: '#166534' },
  'shrub-vegetation': { label: 'Shrubs / Native Bed', color: '#d9f99d', stroke: '#4d7c0f' },
  'rock-outcrop': { label: 'Rock Outcrop', color: '#e7e5e4', stroke: '#57534e' },
  'slope-contour': { label: 'Slope / Contour', color: '#fef3c7', stroke: '#92400e' },
  'custom-image': { label: 'Custom Stamp', color: '#f1f5f9', stroke: '#334155' },
};

const CORE_LEGEND_META: Record<
  CoreKind,
  { label: string; color: string; stroke: string }
> = {
  'stair-uturn': { label: 'U-Turn Stair', color: '#e2e8f0', stroke: '#334155' },
  'stair-straight': { label: 'Straight Stair', color: '#e2e8f0', stroke: '#334155' },
  'stair-lshape': { label: 'L-Shape Stair', color: '#e2e8f0', stroke: '#334155' },
  elevator: { label: 'Elevator Shaft', color: '#cbd5e1', stroke: '#1e293b' },
  'wet-core': { label: 'Wet Core / WC', color: '#e0f2fe', stroke: '#0369a1' },
  reception: { label: 'Reception Desk', color: '#fef3c7', stroke: '#b45309' },
  seating: { label: 'Seating Cluster', color: '#f1f5f9', stroke: '#475569' },
  tree: { label: 'Landscape Tree', color: '#bbf7d0', stroke: '#15803d' },
};

function polylineLengthM(points: Point[]): number {
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    total += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
  }
  return total;
}

export function buildSheetLegend(
  entities: CadEntity[],
  options?: { hideSiteQuantities?: boolean }
): SheetLegendItem[] {
  const hideSiteQty = Boolean(options?.hideSiteQuantities);
  const programItems: SheetLegendItem[] = [];
  const siteItems: SheetLegendItem[] = [];

  let vehLenM = 0;
  let vehAreaSqM = 0;
  let vehCount = 0;
  let vehFill = '#475569';
  let vehStroke = '#1e293b';

  let pedLenM = 0;
  let pedAreaSqM = 0;
  let pedCount = 0;
  let pedFill = '#e7e5e4';
  let pedStroke = '#78716c';

  let parkingStalls = 0;
  let parkingAreaSqM = 0;
  let parkingCount = 0;
  let parkingGreenerySqM = 0;
  let parkingGreeneryCount = 0;

  let contourCount = 0;
  let contourColor = '#b45309';

  const coreCounts = new Map<CoreKind, { count: number; color: string; stroke: string }>();
  const stampCounts = new Map<
    string,
    {
      stampKind: Exclude<StampKind, 'north-arrow'>;
      label: string;
      count: number;
      color: string;
      stroke: string;
      seasonPreset?: SeasonPreset;
      customImageSrc?: string;
      customImageAspect?: number;
    }
  >();

  for (const e of entities) {
    if (e.type === 'zone' && !e.isSiteBoundary) {
      programItems.push({
        label: e.label,
        areaSqM: e.metrics.areaSqM,
        valueText: `${e.metrics.areaSqM.toFixed(0)} m²`,
        color: e.style.fill,
        stroke: e.style.stroke,
        kind: 'zone',
        section: 'program',
      });
    } else if (e.type === 'bubble') {
      programItems.push({
        label: e.label,
        areaSqM: e.metrics.areaSqM,
        valueText: `${e.metrics.areaSqM.toFixed(0)} m²`,
        color: e.style.fill,
        stroke: e.style.stroke,
        kind: 'bubble',
        section: 'program',
      });
    } else if (e.type === 'path') {
      const len = e.metrics.lengthM > 0 ? e.metrics.lengthM : polylineLengthM(e.points);
      if (e.pathKind === 'vehicular') {
        vehCount++;
        vehLenM += len;
        vehAreaSqM += e.metrics.areaSqM;
        vehFill = e.style.fill;
        vehStroke = e.style.stroke;
      } else {
        pedCount++;
        pedLenM += len;
        pedAreaSqM += e.metrics.areaSqM;
        pedFill = e.style.fill;
        pedStroke = e.style.stroke;
      }
    } else if (e.type === 'parking') {
      parkingCount++;
      parkingAreaSqM += e.metrics.areaSqM;
      parkingStalls += e.stallCount ?? Math.max(0, Math.round(e.metrics.areaSqM / 12.5));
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
      if (bay.greeneryPolygons.length > 0) {
        parkingGreenerySqM += bay.greeneryAreaSqM;
        parkingGreeneryCount += bay.greeneryPolygons.length;
      }
    } else if (e.type === 'core') {
      const meta = CORE_LEGEND_META[e.coreKind];
      const existing = coreCounts.get(e.coreKind);
      if (existing) {
        existing.count += 1;
      } else {
        coreCounts.set(e.coreKind, {
          count: 1,
          color: meta?.color ?? e.style.fill,
          stroke: meta?.stroke ?? e.style.stroke,
        });
      }
    } else if (e.type === 'stamp') {
      if (e.stampKind === 'north-arrow') continue;
      const meta = STAMP_LEGEND_META[e.stampKind];
      const key =
        e.stampKind === 'custom-image'
          ? `custom:${e.customStampId ?? e.label}`
          : e.stampKind;
      const label =
        e.stampKind === 'custom-image'
          ? e.label?.trim() || 'Custom Stamp'
          : meta?.label ?? e.stampKind;
      const existing = stampCounts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        stampCounts.set(key, {
          stampKind: e.stampKind,
          label,
          count: 1,
          color: meta?.color ?? e.style.fill,
          stroke: meta?.stroke ?? e.style.stroke,
          seasonPreset: e.seasonPreset,
          customImageSrc: e.customImageSrc,
          customImageAspect: e.customImageAspect,
        });
      }
    } else if (e.type === 'contour') {
      contourCount++;
      contourColor = e.style.stroke;
    }
  }

  if (vehCount > 0) {
    siteItems.push({
      label: 'Vehicular Road',
      areaSqM: vehAreaSqM,
      valueText: hideSiteQty ? '' : `${vehLenM.toFixed(0)} m`,
      color: vehFill,
      stroke: vehStroke,
      kind: 'path',
      section: 'site',
      count: vehCount,
    });
  }
  if (pedCount > 0) {
    siteItems.push({
      label: 'Pedestrian Path',
      areaSqM: pedAreaSqM,
      valueText: hideSiteQty ? '' : `${pedLenM.toFixed(0)} m`,
      color: pedFill,
      stroke: pedStroke,
      kind: 'path',
      section: 'site',
      count: pedCount,
    });
  }
  if (parkingCount > 0) {
    siteItems.push({
      label: 'Parking Bays',
      areaSqM: parkingAreaSqM,
      valueText: hideSiteQty ? '' : `${parkingStalls} stalls`,
      color: '#cbd5e1',
      stroke: '#334155',
      kind: 'parking',
      section: 'site',
      count: parkingStalls,
    });
  }
  if (parkingGreeneryCount > 0) {
    siteItems.push({
      label: 'Greenery Islands',
      areaSqM: parkingGreenerySqM,
      valueText: hideSiteQty ? '' : `${parkingGreenerySqM.toFixed(0)} m²`,
      color: '#bbf7d0',
      stroke: '#15803d',
      kind: 'zone',
      section: 'site',
      count: parkingGreeneryCount,
    });
  }
  if (contourCount > 0) {
    siteItems.push({
      label: 'Contour Lines',
      areaSqM: 0,
      valueText: hideSiteQty ? '' : `${contourCount} ${contourCount === 1 ? 'line' : 'lines'}`,
      color: '#ffffff',
      stroke: contourColor,
      kind: 'contour',
      section: 'site',
      count: contourCount,
    });
  }
  for (const [kind, info] of coreCounts) {
    const label = CORE_LEGEND_META[kind]?.label ?? kind;
    siteItems.push({
      label,
      areaSqM: 0,
      valueText: hideSiteQty ? '' : `×${info.count}`,
      color: info.color,
      stroke: info.stroke,
      kind: 'core',
      section: 'site',
      count: info.count,
    });
  }
  for (const info of stampCounts.values()) {
    siteItems.push({
      label: info.label,
      areaSqM: 0,
      valueText: hideSiteQty ? '' : `×${info.count}`,
      color: info.color,
      stroke: info.stroke,
      kind: 'stamp',
      section: 'site',
      count: info.count,
      stampKind: info.stampKind,
      seasonPreset: info.seasonPreset,
      customImageSrc: info.customImageSrc,
      customImageAspect: info.customImageAspect,
    });
  }

  return [...programItems, ...siteItems];
}

export function triggerTextDownload(
  content: string,
  fileName: string,
  mimeType = 'text/plain;charset=utf-8'
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

export function sanitizeSlug(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'draftgrid-project'
  );
}

export function getLevelDisplayName(
  levels: LevelConfig[],
  levelId: string
): string {
  return levels.find((l) => l.id === levelId)?.name ?? 'Ground Floor';
}

export function getSiteBoundaryEntity(entities: CadEntity[]): ZoneEntity | null {
  return (
    entities.find(
      (e): e is ZoneEntity => e.type === 'zone' && Boolean(e.isSiteBoundary)
    ) ?? null
  );
}

export function normalizePolygonPoints(points: Point[]): Point[] {
  if (points.length < 2) return points;
  const first = points[0];
  const last = points[points.length - 1];
  if (
    points.length > 2 &&
    Math.hypot(first.x - last.x, first.y - last.y) < 1e-4
  ) {
    return points.slice(0, -1);
  }
  return points;
}
