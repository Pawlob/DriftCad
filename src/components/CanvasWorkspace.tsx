import Konva from 'konva';
import { ImagePlus } from 'lucide-react';
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { getActiveModeDefinition, useCadStore } from '../store/useCadStore';
import {
  ZONE_CATEGORY_PRESETS,
  type BubbleEntity,
  type CadEntity,
  type ConnectorEdgeAnchor,
  type ConnectorEntity,
  type ContourEntity,
  type CoreEntity,
  type LabelEntity,
  type LineEntity,
  type OpeningEntity,
  type ParkingEntity,
  type PathEntity,
  type Point,
  type RoomTagEntity,
  type StampEntity,
  type WallEntity,
  type ZoneEntity,
} from '../types/cad';
import { isCadVectorFile } from '../utils/cadVectorImport';
import { getCoreDefinition, populateCoreGroup } from '../utils/coreRenderer';
import {
  BASE_STAGE_PX_PER_METER,
  STAMP_BASE_RADIUS_M,
  buildWavyPathPoints,
  calculatePolygonArea,
  calculatePolygonCentroid,
  computeAlignmentGuides,
  computeBubbleRadiusForArea,
  computeFitViewport,
  distanceBetween,
  fitLabelToBox,
  getAdaptiveGridSteps,
  getBubbleContainedLabelBox,
  getEntityCenter,
  getEntityHalfExtents,
  getEntityPerimeterPoint,
  getNearestPerimeterAnchor,
  getPolygonLabelAnchor,
  isBuildableEnvelopeEntity,
  resolveEntityAnchorPoint,
  roundTo,
  screenToWorldMeters,
  snapAngleOrtho,
  sortEntitiesForCanvas,
  worldMetersToScreen,
  type AlignmentGuide,
} from '../utils/geometry';
import {
  buildWallOutlinePolygon,
  findNearestWallSnap,
  getHatchPatternCanvas,
  snapPointToStructuralGrid,
} from '../utils/metrics';
import { getStampDefinition, populateStampGroup } from '../utils/stampRenderer';
import {
  DEFAULT_AISLE_WIDTH_BY_ANGLE,
  buildPathGeometry,
  computeParkingBay,
  computePolygonEdgesAndAngles,
  computePolylineSegmentsAndAngles,
} from '../utils/step6Geometry';
import {
  computeContourMidpointAndTangent,
  computeSlopeVectorsBetweenContours,
  formatElevationLabel,
} from '../utils/contourMath';
import {
  shouldShowGroundGhosts,
  shouldShowSiteBoundaryReference,
  shouldShowStructuralGrid,
  shouldSnapToStructuralGrid,
} from '../utils/modeVisibility';
import {
  SKETCH_FONT_FAMILY,
  SKETCH_INK_DARK,
  SKETCH_INK_LIGHT,
  buildAdjacencyTickSegments,
  buildSketchBlobFlatPoints,
  buildSketchRoundedRectFlatPoints,
  buildSketchSegmentPoints,
  formatDraftingText,
} from '../utils/sketchStyle';
import { measurePathMetrics } from '../utils/sunMath';

export interface ExportPngOptions {
  scale?: number;
  transparentBg?: boolean;
}

export interface CanvasWorkspaceHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  fitToScreen: () => void;
  exportPng: (options?: ExportPngOptions) => void;
}

interface CanvasWorkspaceProps {
  onImportImageFile: (file: File) => void;
  onPolygonVertexCountChange: (count: number) => void;
  onConnectorSourceLabelChange: (label: string | null) => void;
}

/** Render a crisp architectural connector line/arrow/wavy/double-bar directly into a Konva group */
function drawConnectorShape(
  group: Konva.Group,
  s0: Point,
  s1: Point,
  entity: ConnectorEntity,
  isSelected: boolean,
  isSketch = false,
  inkColor = SKETCH_INK_LIGHT
) {
  const stroke = isSelected ? '#1d4ed8' : isSketch ? inkColor : entity.style.stroke;
  const opacity = entity.style.opacity;
  const baseWidth =
    entity.adjacencyStyle === 'direct-access'
      ? Math.max(3, entity.style.strokeWidth)
      : Math.max(1.8, entity.style.strokeWidth);
  const sw = isSelected ? baseWidth + 1 : baseWidth;

  const dx = s1.x - s0.x;
  const dy = s1.y - s0.y;
  const len = Math.hypot(dx, dy);
  const ux = len > 0.001 ? dx / len : 1;
  const uy = len > 0.001 ? dy / len : 0;
  const nx = -uy;
  const ny = ux;

  // Hit target
  group.add(
    new Konva.Line({
      points: [s0.x, s0.y, s1.x, s1.y],
      stroke: 'transparent',
      strokeWidth: 16,
      hitStrokeWidth: 16,
    })
  );

  // Iconic hand-drawn parallel ladder hatch ticks (`|||||`) for direct adjacency in Sketch mode
  if (isSketch && entity.adjacencyStyle === 'direct-access' && entity.arrowMode === 'none') {
    const ticks = buildAdjacencyTickSegments(s0, s1, 5.2, 6.8, entity.id);
    if (ticks.length >= 2) {
      for (const seg of ticks) {
        group.add(
          new Konva.Line({
            points: seg,
            stroke,
            strokeWidth: isSelected ? 2.4 : 1.9,
            lineCap: 'round',
            opacity,
            listening: false,
          })
        );
      }
      return;
    }
  }

  if (entity.adjacencyStyle === 'acoustic-privacy') {
    if (entity.acousticVariant === 'double-bar') {
      const gap = 3.2;
      for (const side of [-1, 1]) {
        group.add(
          new Konva.Line({
            points: [
              s0.x + nx * gap * side,
              s0.y + ny * gap * side,
              s1.x + nx * gap * side,
              s1.y + ny * gap * side,
            ],
            stroke,
            strokeWidth: sw * 0.75,
            opacity,
            listening: false,
          })
        );
      }
      // Perpendicular acoustic barrier ticks at midpoint
      const midX = (s0.x + s1.x) / 2;
      const midY = (s0.y + s1.y) / 2;
      for (const offset of [-4, 4]) {
        const bx = midX + ux * offset;
        const by = midY + uy * offset;
        group.add(
          new Konva.Line({
            points: [bx - nx * 8, by - ny * 8, bx + nx * 8, by + ny * 8],
            stroke,
            strokeWidth: 2,
            opacity,
            listening: false,
          })
        );
      }
    } else {
      const wavyPts = buildWavyPathPoints(s0, s1, 4.5, 14);
      group.add(
        new Konva.Line({
          points: wavyPts,
          stroke,
          strokeWidth: sw * 0.9,
          opacity,
          lineCap: 'round',
          lineJoin: 'round',
          listening: false,
        })
      );
    }
  } else {
    const dash =
      entity.adjacencyStyle === 'visual-indirect' || entity.style.dashed
        ? [7, 5]
        : undefined;
    const pts = isSketch
      ? buildSketchSegmentPoints(s0, s1, entity.id, 0, 1.3)
      : [s0.x, s0.y, s1.x, s1.y];
    group.add(
      new Konva.Line({
        points: pts,
        stroke,
        strokeWidth: isSketch ? Math.max(2.4, sw * 0.95) : sw,
        dash,
        tension: isSketch ? 0.35 : 0,
        lineCap: 'round',
        opacity,
        listening: false,
      })
    );
    // In Sketch mode also add delicate ladder ticks behind arrows when directly adjacent
    if (isSketch && entity.adjacencyStyle === 'direct-access') {
      const ticks = buildAdjacencyTickSegments(s0, s1, 6.5, 5.2, `${entity.id}-t`);
      for (const seg of ticks) {
        group.add(
          new Konva.Line({
            points: seg,
            stroke,
            strokeWidth: 1.4,
            lineCap: 'round',
            opacity: opacity * 0.85,
            listening: false,
          })
        );
      }
    }
  }

  // Arrowheads
  const drawHead = (tip: Point, dirX: number, dirY: number) => {
    const pLen = 10 + sw * 0.6;
    const pWid = 5.5 + sw * 0.35;
    const baseX = tip.x - dirX * pLen;
    const baseY = tip.y - dirY * pLen;
    group.add(
      new Konva.Line({
        points: [
          tip.x,
          tip.y,
          baseX + -dirY * pWid,
          baseY + dirX * pWid,
          baseX - -dirY * pWid,
          baseY - dirX * pWid,
        ],
        closed: true,
        fill: stroke,
        opacity,
        listening: false,
      })
    );
  };

  if (entity.arrowMode === 'single' || entity.arrowMode === 'double') {
    drawHead(s1, ux, uy);
  }
  if (entity.arrowMode === 'double') {
    drawHead(s0, -ux, -uy);
  }

  // Endpoint anchor dots
  for (const pt of [s0, s1]) {
    group.add(
      new Konva.Circle({
        x: pt.x,
        y: pt.y,
        radius: isSelected ? 4 : 2.8,
        fill: '#ffffff',
        stroke,
        strokeWidth: 1.5,
        listening: false,
      })
    );
  }
}

export const CanvasWorkspace = forwardRef<
  CanvasWorkspaceHandle,
  CanvasWorkspaceProps
>(function CanvasWorkspace(
  {
    onImportImageFile,
    onPolygonVertexCountChange,
    onConnectorSourceLabelChange,
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage | null>(null);
  const gridLayerRef = useRef<Konva.Layer | null>(null);
  const baseMapLayerRef = useRef<Konva.Layer | null>(null);
  const structuralGridLayerRef = useRef<Konva.Layer | null>(null);
  const vectorLayerRef = useRef<Konva.Layer | null>(null);
  const overlayLayerRef = useRef<Konva.Layer | null>(null);

  const loadedImageRef = useRef<{ src: string; img: HTMLImageElement } | null>(
    null
  );
  const [imageTick, setImageTick] = useState(0);
  const [isDragOver, setIsDragOver] = useState(false);

  // Interactive refs
  const spacePressedRef = useRef(false);
  const shiftPressedRef = useRef(false);
  const isPanningRef = useRef(false);
  const panOriginRef = useRef<{
    screen: Point;
    viewport: { x: number; y: number };
  } | null>(null);
  const dragDraftRef = useRef<{
    type: 'line' | 'bubble' | 'bubble-rect' | 'zone-rect';
    startWorld: Point;
    currentWorld: Point;
  } | null>(null);
  const polyPointsRef = useRef<Point[]>([]);
  const connectorSourceIdRef = useRef<string | null>(null);
  const connectorSourceAnchorRef = useRef<ConnectorEdgeAnchor | null>(null);
  const alignmentGuidesRef = useRef<AlignmentGuide[]>([]);
  const hoverWorldRef = useRef<Point>({ x: 0, y: 0 });
  const redrawOverlayRef = useRef<() => void>(() => {});
  const didInitialFitRef = useRef(false);

  const activeMode = useCadStore((s) => s.activeMode);
  const activeTool = useCadStore((s) => s.activeTool);
  const activeLevelId = useCadStore((s) => s.activeLevelId);
  const levels = useCadStore((s) => s.levels);
  const onionSkinEnabled = useCadStore((s) => s.onionSkinEnabled);
  const structuralGrid = useCadStore((s) => s.structuralGrid);
  const layers = useCadStore((s) => s.layers);
  const entities = useCadStore((s) => s.entities);
  const selectedId = useCadStore((s) => s.selectedId);
  const baseMap = useCadStore((s) => s.baseMap);
  const pixelsPerMeter = useCadStore((s) => s.pixelsPerMeter);
  const viewport = useCadStore((s) => s.viewport);
  const calibration = useCadStore((s) => s.calibration);
  const projectTitle = useCadStore((s) => s.projectTitle);
  const theme = useCadStore((s) => s.theme);
  const drawingStyle = useCadStore((s) => s.drawingStyle);
  const [fontReadyTick, setFontReadyTick] = useState(0);

  useEffect(() => {
    if (typeof document === 'undefined' || !('fonts' in document)) return;
    let active = true;
    document.fonts.ready.then(() => {
      if (active) setFontReadyTick((t) => t + 1);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!baseMap?.src) {
      loadedImageRef.current = null;
      setImageTick((t) => t + 1);
      return;
    }
    if (loadedImageRef.current?.src === baseMap.src) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      loadedImageRef.current = { src: baseMap.src, img };
      setImageTick((t) => t + 1);
    };
    img.src = baseMap.src;
  }, [baseMap?.src]);

  const fitToScreen = useCallback(() => {
    const state = useCadStore.getState();
    const { width, height } = state.stageSize;
    if (width < 50 || height < 50) return;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    if (state.baseMap) {
      const bmW = state.baseMap.naturalWidth / state.pixelsPerMeter;
      const bmH = state.baseMap.naturalHeight / state.pixelsPerMeter;
      minX = Math.min(minX, state.baseMap.x);
      minY = Math.min(minY, state.baseMap.y);
      maxX = Math.max(maxX, state.baseMap.x + bmW);
      maxY = Math.max(maxY, state.baseMap.y + bmH);
    }

    for (const ent of state.entities) {
      const ext = getEntityHalfExtents(ent);
      const c = getEntityCenter(ent);
      minX = Math.min(minX, c.x - ext.halfW);
      minY = Math.min(minY, c.y - ext.halfH);
      maxX = Math.max(maxX, c.x + ext.halfW);
      maxY = Math.max(maxY, c.y + ext.halfH);
    }

    if (!Number.isFinite(minX)) {
      minX = -10;
      minY = -10;
      maxX = 50;
      maxY = 35;
    }

    state.setViewport(
      computeFitViewport(width, height, { minX, minY, maxX, maxY }, 44)
    );
  }, []);

  const zoomByFactor = useCallback((factor: number) => {
    const state = useCadStore.getState();
    const { width, height } = state.stageSize;
    const centerScreen = { x: width / 2, y: height / 2 };
    const worldCenter = screenToWorldMeters(centerScreen, state.viewport);
    const nextZoom = Math.min(8, Math.max(0.15, state.viewport.zoom * factor));
    const pxPerM = BASE_STAGE_PX_PER_METER * nextZoom;
    state.setViewport({
      x: centerScreen.x - worldCenter.x * pxPerM,
      y: centerScreen.y - worldCenter.y * pxPerM,
      zoom: nextZoom,
    });
  }, []);

  const exportPng = useCallback(
    (options?: ExportPngOptions) => {
      const stage = stageRef.current;
      if (!stage) return;
      const scale = Math.min(4, Math.max(1, options?.scale ?? 2));
      const transparentBg = Boolean(options?.transparentBg);

      const overlay = overlayLayerRef.current;
      const grid = gridLayerRef.current;
      const wasOverlayVisible = overlay?.visible() ?? true;
      const wasGridVisible = grid?.visible() ?? true;

      overlay?.visible(false);
      if (transparentBg) {
        grid?.visible(false);
      }
      stage.batchDraw();
      const dataUrl = stage.toDataURL({
        pixelRatio: scale,
        mimeType: 'image/png',
      });
      overlay?.visible(wasOverlayVisible);
      grid?.visible(wasGridVisible);
      stage.batchDraw();

      const safeSlug =
        projectTitle
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '') || 'driftcad-plan';
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `${safeSlug}-${scale}x.png`;
      a.click();
    },
    [projectTitle]
  );

  useImperativeHandle(
    ref,
    () => ({
      zoomIn: () => zoomByFactor(1.2),
      zoomOut: () => zoomByFactor(1 / 1.2),
      fitToScreen,
      exportPng,
    }),
    [zoomByFactor, fitToScreen, exportPng]
  );

  // Close polygon, Site Boundary, or Wall polyline draft
  const commitPolygonDraft = useCallback(() => {
    const pts = polyPointsRef.current;
    const state = useCadStore.getState();

    if (state.activeTool === 'wall') {
      if (pts.length < 2) {
        polyPointsRef.current = [];
        onPolygonVertexCountChange(0);
        redrawOverlayRef.current();
        return;
      }
      const count = state.entities.filter((e) => e.type === 'wall').length + 1;
      const wall: WallEntity = {
        id: `wall-${Date.now()}`,
        type: 'wall',
        layerId: 'schematic',
        levelId: state.activeLevelId,
        label: `Wall ${count}`,
        locked: false,
        thicknessM: state.activeWallThicknessM,
        wallHeightM:
          state.levels.find((l) => l.id === state.activeLevelId)?.floorHeightM ?? 3.6,
        points: pts.map((p) => ({ x: roundTo(p.x, 2), y: roundTo(p.y, 2) })),
        style: {
          fill: state.activeWallThicknessM >= 0.2 ? '#cbd5e1' : '#e2e8f0',
          stroke: '#1e293b',
          strokeWidth: 1.4,
          opacity: 1,
        },
        metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
      };
      state.addEntity(wall);
      polyPointsRef.current = [];
      onPolygonVertexCountChange(0);
      state.setActiveTool('select');
      redrawOverlayRef.current();
      return;
    }

    if (state.activeTool === 'contour') {
      if (pts.length < 2) {
        polyPointsRef.current = [];
        onPolygonVertexCountChange(0);
        redrawOverlayRef.current();
        return;
      }
      const elev = state.activeContourElevationM;
      const interval = state.activeContourIntervalM || 1;
      const isMajor = Math.abs(elev % (interval * 5)) < 1e-4 || Math.abs(elev % 5) < 1e-4;
      const contourEntity: ContourEntity = {
        id: `contour-${Date.now()}`,
        type: 'contour',
        layerId: 'site-analysis',
        levelId: state.activeLevelId,
        label: `Contour ${formatElevationLabel(elev)}`,
        locked: false,
        elevationM: elev,
        isMajor,
        showLabel: true,
        showSlopeArrow: true,
        points: pts.map((p) => ({ x: roundTo(p.x, 2), y: roundTo(p.y, 2) })),
        style: {
          fill: 'transparent',
          stroke: isMajor ? '#78350f' : '#b45309',
          strokeWidth: isMajor ? 2.4 : 1.4,
          opacity: isMajor ? 0.95 : 0.82,
          dashed: !isMajor,
        },
        metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
      };
      state.addEntity(contourEntity);
      // Auto-step down by interval so tracing consecutive slope lines is effortless
      state.setActiveContourElevationM(roundTo(elev - interval, 2));
      polyPointsRef.current = [];
      onPolygonVertexCountChange(0);
      redrawOverlayRef.current();
      return;
    }

    if (
      state.activeTool === 'path-vehicular' ||
      state.activeTool === 'path-pedestrian'
    ) {
      if (pts.length < 2) {
        polyPointsRef.current = [];
        onPolygonVertexCountChange(0);
        redrawOverlayRef.current();
        return;
      }
      const isVeh = state.activeTool === 'path-vehicular';
      const count =
        state.entities.filter(
          (e) => e.type === 'path' && e.pathKind === (isVeh ? 'vehicular' : 'pedestrian')
        ).length + 1;
      const pathEntity: PathEntity = {
        id: `path-${Date.now()}`,
        type: 'path',
        layerId: 'site-analysis',
        levelId: state.activeLevelId,
        label: isVeh ? `Driveway ${count}` : `Walkway ${count}`,
        locked: false,
        pathKind: isVeh ? 'vehicular' : 'pedestrian',
        widthM: isVeh ? 6.0 : 2.0,
        curved: true,
        filletRadiusM: isVeh ? 3.2 : 1.8,
        oneWay: false,
        showCenterline: isVeh,
        showArrows: isVeh,
        points: pts.map((p) => ({ x: roundTo(p.x, 2), y: roundTo(p.y, 2) })),
        style: isVeh
          ? {
              fill: '#475569',
              stroke: '#1e293b',
              strokeWidth: 1.6,
              opacity: 0.88,
            }
          : {
              fill: '#e7e5e4',
              stroke: '#78716c',
              strokeWidth: 1.2,
              opacity: 0.92,
            },
        metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
      };
      state.addEntity(pathEntity);
      polyPointsRef.current = [];
      onPolygonVertexCountChange(0);
      state.setActiveTool('select');
      redrawOverlayRef.current();
      return;
    }

    if (state.activeTool === 'parking') {
      if (pts.length < 2) {
        polyPointsRef.current = [];
        onPolygonVertexCountChange(0);
        redrawOverlayRef.current();
        return;
      }
      const cleanPts = pts.map((p) => ({ x: roundTo(p.x, 2), y: roundTo(p.y, 2) }));
      const defaultAisleW = DEFAULT_AISLE_WIDTH_BY_ANGLE[state.activeParkingAngle];
      const bay = computeParkingBay(
        cleanPts,
        2.5,
        5.0,
        state.activeParkingAngle,
        'left',
        {
          includeAisle: true,
          aisleWidthM: defaultAisleW,
          doubleLoaded: true,
          fillGreenery: true,
        }
      );
      const count = state.entities.filter((e) => e.type === 'parking').length + 1;
      const parking: ParkingEntity = {
        id: `parking-${Date.now()}`,
        type: 'parking',
        layerId: state.activeMode === 'zoning' ? 'zoning' : 'schematic',
        levelId: state.activeLevelId,
        label: `Parking Bay ${count}`,
        locked: false,
        points: cleanPts,
        stallWidthM: 2.5,
        stallLengthM: 5.0,
        angleDeg: state.activeParkingAngle,
        side: 'left',
        includeAisle: true,
        aisleWidthM: defaultAisleW,
        doubleLoaded: true,
        fillGreenery: true,
        stallCount: bay.stallCount,
        style: {
          fill: '#cbd5e1',
          stroke: '#1e3a8a',
          strokeWidth: 1.4,
          opacity: 0.78,
        },
        metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
      };
      state.addEntity(parking);
      polyPointsRef.current = [];
      onPolygonVertexCountChange(0);
      state.setActiveTool('select');
      redrawOverlayRef.current();
      return;
    }

    if (pts.length < 3) {
      polyPointsRef.current = [];
      onPolygonVertexCountChange(0);
      redrawOverlayRef.current();
      return;
    }

    if (state.activeTool === 'bubble-poly') {
      const cleanPts = pts.map((p) => ({ x: roundTo(p.x, 2), y: roundTo(p.y, 2) }));
      const center = calculatePolygonCentroid(cleanPts);
      const area = Math.max(0.5, calculatePolygonArea(cleanPts));
      const count = state.entities.filter((e) => e.type === 'bubble').length + 1;
      const preset =
        ZONE_CATEGORY_PRESETS.find((p) => p.id === state.activeZoneCategory) ??
        ZONE_CATEGORY_PRESETS[0];
      const bubble: BubbleEntity = {
        id: `bubble-${Date.now()}`,
        type: 'bubble',
        layerId: 'bubble-diagram',
        levelId: state.activeLevelId,
        label: `Space ${count}`,
        locked: false,
        shape: 'polygon',
        x: roundTo(center.x, 2),
        y: roundTo(center.y, 2),
        radius: roundTo(computeBubbleRadiusForArea(area), 2),
        points: cleanPts,
        zoneCategory: preset.id,
        style: {
          fill: preset.fill,
          stroke: preset.stroke,
          strokeWidth: 2,
          opacity: 0.78,
        },
        metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
      };
      state.addEntity(bubble);
      polyPointsRef.current = [];
      onPolygonVertexCountChange(0);
      state.setActiveTool('select');
      redrawOverlayRef.current();
      return;
    }

    const isBoundary = state.activeTool === 'site-boundary';
    const modeDef = getActiveModeDefinition(state.activeMode);
    const zonePreset =
      ZONE_CATEGORY_PRESETS.find((p) => p.id === state.activeZoneCategory) ??
      ZONE_CATEGORY_PRESETS[0];
    const count =
      state.entities.filter(
        (e) => e.type === 'zone' && Boolean(e.isSiteBoundary) === isBoundary
      ).length + 1;

    const zone: ZoneEntity = {
      id: `${isBoundary ? 'boundary' : 'zone'}-${Date.now()}`,
      type: 'zone',
      layerId: isBoundary ? 'site-analysis' : modeDef.defaultLayerId,
      levelId: state.activeLevelId,
      label: isBoundary ? `Site Boundary ${count}` : `${zonePreset.label} Zone ${count}`,
      locked: false,
      isSiteBoundary: isBoundary,
      ...(isBoundary
        ? { hatchPattern: 'none' as const }
        : {
            zoneCategory: zonePreset.id,
            hatchPattern: zonePreset.hatchPattern,
          }),
      points: pts.map((p) => ({ x: roundTo(p.x, 2), y: roundTo(p.y, 2) })),
      style: isBoundary
        ? {
            fill: '#e0f2fe',
            stroke: '#0f172a',
            strokeWidth: 2.6,
            opacity: 0.16,
            dashed: true,
          }
        : {
            fill: state.activeMode === 'zoning' ? zonePreset.fill : modeDef.defaultFill,
            stroke:
              state.activeMode === 'zoning'
                ? zonePreset.stroke
                : modeDef.defaultStroke,
            strokeWidth: 2,
            opacity: 0.45,
          },
      metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
    };
    state.addEntity(zone);
    polyPointsRef.current = [];
    onPolygonVertexCountChange(0);
    state.setActiveTool('select');
    redrawOverlayRef.current();
  }, [onPolygonVertexCountChange]);

  // Clear incomplete drafts when switching tools
  useEffect(() => {
    if (
      activeTool !== 'zone' &&
      activeTool !== 'bubble-poly' &&
      activeTool !== 'contour' &&
      activeTool !== 'site-boundary' &&
      activeTool !== 'wall' &&
      activeTool !== 'path-vehicular' &&
      activeTool !== 'path-pedestrian' &&
      activeTool !== 'parking' &&
      activeTool !== 'measure' &&
      polyPointsRef.current.length > 0
    ) {
      polyPointsRef.current = [];
      onPolygonVertexCountChange(0);
      redrawOverlayRef.current();
    }
    if (activeTool !== 'connector' && connectorSourceIdRef.current) {
      connectorSourceIdRef.current = null;
      connectorSourceAnchorRef.current = null;
      onConnectorSourceLabelChange(null);
      redrawOverlayRef.current();
    }
  }, [activeTool, onPolygonVertexCountChange, onConnectorSourceLabelChange]);

  // Keyboard shortcuts
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target.isContentEditable
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') shiftPressedRef.current = true;
      if (isTypingTarget(e.target)) return;
      const state = useCadStore.getState();

      if (e.code === 'Space') {
        spacePressedRef.current = true;
        if (stageRef.current) {
          stageRef.current.container().style.cursor = 'grab';
        }
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) state.redo();
        else state.undo();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        state.redo();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        state.duplicateSelected();
        return;
      }

      if (e.key === 'Escape') {
        polyPointsRef.current = [];
        onPolygonVertexCountChange(0);
        connectorSourceIdRef.current = null;
        connectorSourceAnchorRef.current = null;
        onConnectorSourceLabelChange(null);
        dragDraftRef.current = null;
        alignmentGuidesRef.current = [];
        if (state.activeTool === 'calibrate') {
          state.cancelCalibration();
        } else {
          state.setActiveTool('select');
          state.setSelectedId(null);
        }
        redrawOverlayRef.current();
        return;
      }

      if (
        e.key === 'Enter' &&
        (state.activeTool === 'zone' ||
          state.activeTool === 'bubble-poly' ||
          state.activeTool === 'site-boundary' ||
          state.activeTool === 'wall' ||
          state.activeTool === 'contour' ||
          state.activeTool === 'path-vehicular' ||
          state.activeTool === 'path-pedestrian' ||
          state.activeTool === 'parking')
      ) {
        e.preventDefault();
        commitPolygonDraft();
        return;
      }

      if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        state.selectedId &&
        !state.calibration.modalOpen &&
        !state.exportModalOpen &&
        !state.setbackModalOpen &&
        !state.newProjectModalOpen &&
        !state.shortcutsModalOpen
      ) {
        e.preventDefault();
        state.deleteSelected();
        return;
      }

      if (
        state.selectedId &&
        (e.code === 'BracketLeft' || e.code === 'BracketRight') &&
        !state.calibration.modalOpen &&
        !state.exportModalOpen &&
        !state.setbackModalOpen &&
        !state.newProjectModalOpen &&
        !state.shortcutsModalOpen
      ) {
        e.preventDefault();
        const action =
          e.code === 'BracketRight'
            ? e.shiftKey
              ? 'front'
              : 'forward'
            : e.shiftKey
              ? 'back'
              : 'backward';
        state.reorderEntity(state.selectedId, action);
        return;
      }

      if (state.workspaceView !== '2d') return;

      const lower = e.key.toLowerCase();
      if (lower === 'v') state.setActiveTool('select');
      else if (lower === 'h') state.setActiveTool('pan');
      else if (lower === 'l') {
        state.setActiveTool(
          state.activeMode === 'bubble-diagram' ? 'connector' : 'line'
        );
      } else if (lower === 'b') {
        state.setActiveMode('bubble-diagram');
        state.setActiveTool('bubble');
      } else if (lower === 'c') state.setActiveTool('bubble');
      else if (lower === 'r') state.setActiveTool('bubble-rect');
      else if (lower === 'p') {
        state.setActiveTool(
          state.activeMode === 'bubble-diagram' ? 'bubble-poly' : 'zone'
        );
      }
      else if (lower === 'a') state.setActiveTool('connector');
      else if (lower === 'z') {
        state.setActiveMode('zoning');
        state.setActiveTool('zone-rect');
      } else if (lower === 'w') {
        state.setActiveMode('schematic');
        state.setActiveTool('wall');
      } else if (lower === 'm') {
        polyPointsRef.current = [];
        onPolygonVertexCountChange(0);
        state.setActiveTool('measure');
      } else if (lower === 'g') {
        if (state.activeMode === 'schematic') {
          state.updateStructuralGrid({
            enabled: !state.structuralGrid.enabled
              ? true
              : state.structuralGrid.enabled,
            snapEnabled: !state.structuralGrid.snapEnabled,
          });
        }
      } else if (lower === 'd') state.setActiveTool('opening');
      else if (lower === 'e') {
        state.setActiveMode('site-analysis');
        state.setActiveTool('contour');
      } else if (lower === 'u') state.setActiveTool('path-vehicular');
      else if (lower === 'i') state.setActiveTool('path-pedestrian');
      else if (lower === 'o') {
        state.setActiveMode('schematic');
        state.setActiveTool('core');
        state.setCorePaletteOpen(true);
      } else if (lower === 'j') {
        if (state.activeMode !== 'zoning' && state.activeMode !== 'schematic') {
          state.setActiveMode('zoning');
        }
        state.setActiveTool('parking');
      } else if (lower === 'n') {
        state.setActiveMode('schematic');
        state.setActiveTool('room-tag');
      } else if (lower === 's') {
        state.setActiveMode('site-analysis');
        state.setActiveTool('stamp');
        state.setStampPaletteOpen(true);
      } else if (lower === 'p') state.setActiveTool('zone');
      else if (lower === 't') state.setActiveTool('label');
      else if (lower === 'k') state.setActiveTool('calibrate');
      else if (lower === 'f') fitToScreen();
      else if (e.key === '=' || e.key === '+') zoomByFactor(1.2);
      else if (e.key === '-') zoomByFactor(1 / 1.2);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') shiftPressedRef.current = false;
      if (e.code === 'Space') {
        spacePressedRef.current = false;
        isPanningRef.current = false;
        panOriginRef.current = null;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    commitPolygonDraft,
    fitToScreen,
    zoomByFactor,
    onPolygonVertexCountChange,
    onConnectorSourceLabelChange,
  ]);

  // Mount Konva Stage once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const stage = new Konva.Stage({
      container,
      width: container.clientWidth || 800,
      height: container.clientHeight || 600,
    });

    const gridLayer = new Konva.Layer({ listening: false });
    const baseMapLayer = new Konva.Layer({ listening: false });
    const structuralGridLayer = new Konva.Layer({ listening: false });
    const vectorLayer = new Konva.Layer();
    const overlayLayer = new Konva.Layer({ listening: true });

    stage.add(gridLayer, baseMapLayer, structuralGridLayer, vectorLayer, overlayLayer);

    stageRef.current = stage;
    gridLayerRef.current = gridLayer;
    baseMapLayerRef.current = baseMapLayer;
    structuralGridLayerRef.current = structuralGridLayer;
    vectorLayerRef.current = vectorLayer;
    overlayLayerRef.current = overlayLayer;

    const updateSize = () => {
      const w = Math.max(container.clientWidth, 120);
      const h = Math.max(container.clientHeight, 120);
      stage.size({ width: w, height: h });
      useCadStore.getState().setStageSize({ width: w, height: h });
      if (!didInitialFitRef.current) {
        didInitialFitRef.current = true;
        fitToScreen();
      }
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(container);

    const handleWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
      e.evt.preventDefault();
      const pointer = stage.getPointerPosition();
      if (!pointer) return;
      const state = useCadStore.getState();
      const worldBefore = screenToWorldMeters(pointer, state.viewport);
      const zoomDirection = e.evt.deltaY < 0 ? 1.12 : 1 / 1.12;
      const nextZoom = Math.min(
        8,
        Math.max(0.15, state.viewport.zoom * zoomDirection)
      );
      const pxPerM = BASE_STAGE_PX_PER_METER * nextZoom;
      state.setViewport({
        x: pointer.x - worldBefore.x * pxPerM,
        y: pointer.y - worldBefore.y * pxPerM,
        zoom: nextZoom,
      });
    };

    const handleMouseDown = (
      e: Konva.KonvaEventObject<MouseEvent | TouchEvent>
    ) => {
      const pointer = stage.getPointerPosition();
      if (!pointer) return;
      const state = useCadStore.getState();
      let worldPt = screenToWorldMeters(pointer, state.viewport);
      const mouseBtn = 'button' in e.evt ? e.evt.button : 0;

      if (
        state.activeTool === 'pan' ||
        mouseBtn === 1 ||
        spacePressedRef.current
      ) {
        isPanningRef.current = true;
        panOriginRef.current = {
          screen: pointer,
          viewport: { x: state.viewport.x, y: state.viewport.y },
        };
        stage.container().style.cursor = 'grabbing';
        return;
      }

      if (state.activeTool === 'calibrate') {
        state.setCalibrationPoint({
          x: roundTo(worldPt.x, 3),
          y: roundTo(worldPt.y, 3),
        });
        return;
      }

      if (state.activeTool === 'select') {
        if (e.target === stage) {
          state.setSelectedId(null);
        }
        return;
      }

      if (state.activeTool === 'stamp') {
        const customAsset =
          state.activeStampKind === 'custom-image'
            ? state.customStamps.find((cs) => cs.id === state.activeCustomStampId) ??
              state.customStamps[0] ??
              null
            : null;
        const isCustom = state.activeStampKind === 'custom-image' && Boolean(customAsset);
        const def = getStampDefinition(state.activeStampKind);
        const baseLabel = isCustom && customAsset ? customAsset.label : def.label;
        const count =
          state.entities.filter((en) => {
            if (en.type !== 'stamp') return false;
            if (isCustom && customAsset) {
              return (
                en.stampKind === 'custom-image' &&
                en.customStampId === customAsset.id
              );
            }
            return en.stampKind === state.activeStampKind;
          }).length + 1;
        const stamp: StampEntity = {
          id: `stamp-${Date.now()}`,
          type: 'stamp',
          layerId: 'site-analysis',
          levelId: state.activeLevelId,
          label: isCustom ? baseLabel : count > 1 ? `${baseLabel} ${count}` : baseLabel,
          locked: false,
          stampKind: isCustom ? 'custom-image' : state.activeStampKind,
          x: roundTo(worldPt.x, 2),
          y: roundTo(worldPt.y, 2),
          rotationDeg: 0,
          scale: isCustom ? 1.2 : 1.0,
          ...(isCustom && customAsset
            ? {
                customStampId: customAsset.id,
                customImageSrc: customAsset.src,
                customImageAspect: customAsset.aspect,
                showLabel: true,
              }
            : {}),
          ...(state.activeStampKind === 'sun-path'
            ? { seasonPreset: 'summer' as const }
            : {}),
          style: {
            fill: def.defaultFill,
            stroke: def.defaultStroke,
            strokeWidth: 1.8,
            opacity: 0.94,
          },
          metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
        };
        state.addEntity(stamp);
        state.setActiveTool('select');
        return;
      }

      if (state.activeTool === 'connector') {
        const pxPerM = BASE_STAGE_PX_PER_METER * state.viewport.zoom;
        const edgeTolM = Math.max(0.45, 14 / pxPerM);
        let bestEntity: CadEntity | null = null;
        let bestSnap: ReturnType<typeof getNearestPerimeterAnchor> | null = null;
        for (const en of state.entities) {
          if (en.levelId !== state.activeLevelId) continue;
          if (en.type !== 'bubble' && en.type !== 'stamp') continue;
          const layerCfg = state.layers.find((l) => l.id === en.layerId);
          if (!layerCfg?.visible) continue;
          const snap = getNearestPerimeterAnchor(en, worldPt);
          if (snap.distanceM <= edgeTolM && (!bestSnap || snap.distanceM < bestSnap.distanceM)) {
            bestEntity = en;
            bestSnap = snap;
          }
        }
        if (bestEntity && bestSnap) {
          const srcId = connectorSourceIdRef.current;
          if (!srcId) {
            connectorSourceIdRef.current = bestEntity.id;
            connectorSourceAnchorRef.current = bestSnap.anchor;
            onConnectorSourceLabelChange(bestEntity.label);
            redrawOverlayRef.current();
            return;
          }
          if (srcId === bestEntity.id) {
            connectorSourceIdRef.current = null;
            connectorSourceAnchorRef.current = null;
            onConnectorSourceLabelChange(null);
            redrawOverlayRef.current();
            return;
          }
          const conn: ConnectorEntity = {
            id: `conn-${Date.now()}`,
            type: 'connector',
            layerId: 'bubble-diagram',
            levelId: state.activeLevelId,
            label: 'Adjacency Link',
            locked: false,
            sourceId: srcId,
            targetId: bestEntity.id,
            anchorMode: 'edge',
            sourceAnchor: connectorSourceAnchorRef.current ?? undefined,
            targetAnchor: bestSnap.anchor,
            adjacencyStyle: 'direct-access',
            arrowMode: 'single',
            points: [
              { x: 0, y: 0 },
              { x: 0, y: 0 },
            ],
            style: {
              fill: 'transparent',
              stroke: '#1e3a8a',
              strokeWidth: 3,
              opacity: 0.92,
            },
            metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
          };
          state.addEntity(conn);
          connectorSourceIdRef.current = null;
          connectorSourceAnchorRef.current = null;
          onConnectorSourceLabelChange(null);
          state.setActiveTool('select');
          redrawOverlayRef.current();
          return;
        }
        return;
      }

      if (state.activeTool === 'opening') {
        const levelWalls = state.entities.filter(
          (en): en is WallEntity =>
            en.type === 'wall' && en.levelId === state.activeLevelId
        );
        const snap = findNearestWallSnap(worldPt, levelWalls, 2.0);
        if (snap) {
          const defaultWidth =
            state.activeOpeningKind === 'window'
              ? 2.0
              : state.activeOpeningKind === 'sliding-door'
                ? 1.8
                : 0.9;
          const opening: OpeningEntity = {
            id: `opening-${Date.now()}`,
            type: 'opening',
            layerId: 'schematic',
            levelId: state.activeLevelId,
            label:
              state.activeOpeningKind === 'window'
                ? 'Window'
                : state.activeOpeningKind === 'sliding-door'
                  ? 'Sliding Door'
                  : 'Swing Door',
            locked: false,
            openingKind: state.activeOpeningKind,
            wallId: snap.wall.id,
            offsetM: snap.offsetM,
            widthM: defaultWidth,
            flip: false,
            x: snap.x,
            y: snap.y,
            rotationDeg: snap.rotationDeg,
            style: {
              fill: state.activeOpeningKind === 'window' ? '#bae6fd' : '#ffffff',
              stroke: state.activeOpeningKind === 'window' ? '#0369a1' : '#0f172a',
              strokeWidth: 1.5,
              opacity: 1,
            },
            metrics: { areaSqM: 0, lengthM: defaultWidth, widthM: defaultWidth, heightM: 0 },
          };
          state.addEntity(opening);
          state.setActiveTool('select');
        }
        return;
      }

      if (state.activeTool === 'core') {
        const def = getCoreDefinition(state.activeCoreKind);
        const count =
          state.entities.filter(
            (en) => en.type === 'core' && en.coreKind === state.activeCoreKind
          ).length + 1;
        const coreEntity: CoreEntity = {
          id: `core-${Date.now()}`,
          type: 'core',
          layerId: 'schematic',
          levelId: state.activeLevelId,
          label: count > 1 ? `${def.shortLabel} ${count}` : def.label,
          locked: false,
          coreKind: state.activeCoreKind,
          x: roundTo(worldPt.x, 2),
          y: roundTo(worldPt.y, 2),
          widthM: def.defaultWidthM,
          depthM: def.defaultDepthM,
          rotationDeg: 0,
          ...(def.defaultRiserCount
            ? { riserCount: def.defaultRiserCount, direction: 'UP' as const }
            : {}),
          style: {
            fill: def.defaultFill,
            stroke: def.defaultStroke,
            strokeWidth: 1.5,
            opacity: 0.96,
          },
          metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
        };
        state.addEntity(coreEntity);
        state.setActiveTool('select');
        return;
      }

      if (state.activeTool === 'room-tag') {
        const count =
          state.entities.filter((en) => en.type === 'room-tag').length + 1;
        const tag: RoomTagEntity = {
          id: `room-${Date.now()}`,
          type: 'room-tag',
          layerId: 'schematic',
          levelId: state.activeLevelId,
          label: `Room ${count}`,
          locked: false,
          roomName: `Space ${count}`,
          x: roundTo(worldPt.x, 2),
          y: roundTo(worldPt.y, 2),
          widthM: 6.0,
          depthM: 4.5,
          showOutline: true,
          style: {
            fill: '#eff6ff',
            stroke: '#1e40af',
            strokeWidth: 1.2,
            opacity: 0.85,
          },
          metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
        };
        state.addEntity(tag);
        state.setActiveTool('select');
        return;
      }

      if (
        state.activeTool === 'line' ||
        state.activeTool === 'bubble' ||
        state.activeTool === 'bubble-rect' ||
        state.activeTool === 'zone-rect'
      ) {
        const snappedStart =
          state.activeTool === 'zone-rect' &&
          shouldSnapToStructuralGrid(
            state.activeMode,
            state.structuralGrid.enabled,
            state.structuralGrid.snapEnabled
          )
            ? snapPointToStructuralGrid(worldPt, state.structuralGrid)
            : worldPt;
        dragDraftRef.current = {
          type: state.activeTool,
          startWorld: snappedStart,
          currentWorld: snappedStart,
        };
        redrawOverlayRef.current();
        return;
      }

      if (
        state.activeTool === 'zone' ||
        state.activeTool === 'bubble-poly' ||
        state.activeTool === 'site-boundary' ||
        state.activeTool === 'wall' ||
        state.activeTool === 'contour' ||
        state.activeTool === 'path-vehicular' ||
        state.activeTool === 'path-pedestrian' ||
        state.activeTool === 'parking' ||
        state.activeTool === 'measure'
      ) {
        let ptToAdd =
          state.activeTool === 'wall' &&
          shouldSnapToStructuralGrid(
            state.activeMode,
            state.structuralGrid.enabled,
            state.structuralGrid.snapEnabled
          )
            ? snapPointToStructuralGrid(worldPt, state.structuralGrid)
            : worldPt;
        if (state.activeTool === 'parking') {
          const snapTolM = Math.max(0.5, 14 / (BASE_STAGE_PX_PER_METER * state.viewport.zoom));
          let bestDist = snapTolM;
          let bestPt: Point | null = null;
          for (const en of state.entities) {
            if (en.type !== 'zone' || !en.isSiteBoundary) continue;
            // Snap to boundary corners first
            for (const bp of en.points) {
              const d = distanceBetween(ptToAdd, bp);
              if (d < bestDist) {
                bestDist = d;
                bestPt = bp;
              }
            }
            if (bestPt) break;
            // Fallback to nearest point along boundary edge
            for (let i = 0; i < en.points.length; i++) {
              const a = en.points[i];
              const b = en.points[(i + 1) % en.points.length];
              const edx = b.x - a.x;
              const edy = b.y - a.y;
              const el2 = edx * edx + edy * edy;
              if (el2 < 1e-6) continue;
              const t = Math.max(0, Math.min(1, ((ptToAdd.x - a.x) * edx + (ptToAdd.y - a.y) * edy) / el2));
              const proj = { x: a.x + t * edx, y: a.y + t * edy };
              const d = distanceBetween(ptToAdd, proj);
              if (d < bestDist) {
                bestDist = d;
                bestPt = proj;
              }
            }
          }
          if (bestPt) ptToAdd = bestPt;
        }
        const pts = polyPointsRef.current;
        if (
          state.activeTool !== 'wall' &&
          state.activeTool !== 'contour' &&
          state.activeTool !== 'path-vehicular' &&
          state.activeTool !== 'path-pedestrian' &&
          state.activeTool !== 'parking' &&
          state.activeTool !== 'measure' &&
          pts.length >= 3
        ) {
          const firstScreen = worldMetersToScreen(pts[0], state.viewport);
          if (distanceBetween(pointer, firstScreen) < 12) {
            commitPolygonDraft();
            return;
          }
        }
        if (pts.length > 0 && shiftPressedRef.current) {
          ptToAdd = snapAngleOrtho(pts[pts.length - 1], ptToAdd, 45);
        }
        polyPointsRef.current = [
          ...pts,
          { x: roundTo(ptToAdd.x, 2), y: roundTo(ptToAdd.y, 2) },
        ];
        onPolygonVertexCountChange(polyPointsRef.current.length);
        redrawOverlayRef.current();
        return;
      }

      if (state.activeTool === 'label') {
        const count =
          state.entities.filter((en) => en.type === 'label').length + 1;
        const labelEntity: LabelEntity = {
          id: `label-${Date.now()}`,
          type: 'label',
          layerId: 'annotations',
          levelId: state.activeLevelId,
          label: `Note ${count}`,
          locked: false,
          x: roundTo(worldPt.x, 2),
          y: roundTo(worldPt.y, 2),
          text: `Annotation ${count}`,
          style: {
            fill: '#0f172a',
            stroke: 'transparent',
            strokeWidth: 0,
            opacity: 1,
            fontSize: 13,
          },
          metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
        };
        state.addEntity(labelEntity);
        state.setActiveTool('select');
      }
    };

    const handleMouseMove = () => {
      const pointer = stage.getPointerPosition();
      if (!pointer) return;
      const state = useCadStore.getState();

      if (isPanningRef.current && panOriginRef.current) {
        const dx = pointer.x - panOriginRef.current.screen.x;
        const dy = pointer.y - panOriginRef.current.screen.y;
        state.setViewport({
          ...state.viewport,
          x: panOriginRef.current.viewport.x + dx,
          y: panOriginRef.current.viewport.y + dy,
        });
        return;
      }

      let worldPt = screenToWorldMeters(pointer, state.viewport);

      if (
        (state.activeTool === 'wall' || state.activeTool === 'zone-rect') &&
        shouldSnapToStructuralGrid(
          state.activeMode,
          state.structuralGrid.enabled,
          state.structuralGrid.snapEnabled
        )
      ) {
        worldPt = snapPointToStructuralGrid(worldPt, state.structuralGrid);
      }

      // Apply Shift-key ortho snap ONLY when Shift is held (freeform bearing angles by default)
      if (
        (state.activeTool === 'zone' ||
          state.activeTool === 'site-boundary' ||
          state.activeTool === 'wall' ||
          state.activeTool === 'contour' ||
          state.activeTool === 'path-vehicular' ||
          state.activeTool === 'path-pedestrian' ||
          state.activeTool === 'parking') &&
        polyPointsRef.current.length > 0 &&
        shiftPressedRef.current
      ) {
        worldPt = snapAngleOrtho(
          polyPointsRef.current[polyPointsRef.current.length - 1],
          worldPt,
          45
        );
      }

      // Snap parking hover cursor gently to Site Boundary corners & edges
      if (state.activeTool === 'parking' && !shiftPressedRef.current) {
        const snapTolM = Math.max(0.5, 14 / (BASE_STAGE_PX_PER_METER * state.viewport.zoom));
        let bestDist = snapTolM;
        let bestPt: Point | null = null;
        for (const en of state.entities) {
          if (en.type !== 'zone' || !en.isSiteBoundary) continue;
          for (const bp of en.points) {
            const d = distanceBetween(worldPt, bp);
            if (d < bestDist) {
              bestDist = d;
              bestPt = bp;
            }
          }
          if (bestPt) break;
          for (let i = 0; i < en.points.length; i++) {
            const a = en.points[i];
            const b = en.points[(i + 1) % en.points.length];
            const edx = b.x - a.x;
            const edy = b.y - a.y;
            const el2 = edx * edx + edy * edy;
            if (el2 < 1e-6) continue;
            const t = Math.max(0, Math.min(1, ((worldPt.x - a.x) * edx + (worldPt.y - a.y) * edy) / el2));
            const proj = { x: a.x + t * edx, y: a.y + t * edy };
            const d = distanceBetween(worldPt, proj);
            if (d < bestDist) {
              bestDist = d;
              bestPt = proj;
            }
          }
        }
        if (bestPt) worldPt = bestPt;
      }

      hoverWorldRef.current = worldPt;
      state.setCursorWorld({
        x: roundTo(worldPt.x, 2),
        y: roundTo(worldPt.y, 2),
      });

      if (dragDraftRef.current) {
        let targetPt = worldPt;
        if (
          dragDraftRef.current.type === 'line' &&
          shiftPressedRef.current
        ) {
          targetPt = snapAngleOrtho(
            dragDraftRef.current.startWorld,
            worldPt,
            45
          );
        }
        dragDraftRef.current.currentWorld = targetPt;
        redrawOverlayRef.current();
      } else if (
        ((state.activeTool === 'zone' ||
          state.activeTool === 'bubble-poly' ||
          state.activeTool === 'site-boundary' ||
          state.activeTool === 'wall' ||
          state.activeTool === 'contour' ||
          state.activeTool === 'path-vehicular' ||
          state.activeTool === 'path-pedestrian' ||
          state.activeTool === 'parking' ||
          state.activeTool === 'measure') &&
          polyPointsRef.current.length > 0) ||
        state.activeTool === 'opening' ||
        state.activeTool === 'connector' ||
        (state.activeTool === 'calibrate' &&
          state.calibration.pointA &&
          !state.calibration.pointB)
      ) {
        redrawOverlayRef.current();
      }
    };

    const handleMouseUp = () => {
      const state = useCadStore.getState();
      if (isPanningRef.current) {
        isPanningRef.current = false;
        panOriginRef.current = null;
        stage.container().style.cursor =
          state.activeTool === 'pan' ? 'grab' : 'default';
      }

      const draft = dragDraftRef.current;
      if (!draft) return;
      dragDraftRef.current = null;

      const dist = distanceBetween(draft.startWorld, draft.currentWorld);
      const modeDef = getActiveModeDefinition(state.activeMode);

      if (draft.type === 'line') {
        if (dist < 0.25) {
          redrawOverlayRef.current();
          return;
        }
        const count =
          state.entities.filter((en) => en.type === 'line').length + 1;
        const line: LineEntity = {
          id: `line-${Date.now()}`,
          type: 'line',
          layerId: modeDef.defaultLayerId,
          levelId: state.activeLevelId,
          label: `Line ${count}`,
          locked: false,
          points: [
            {
              x: roundTo(draft.startWorld.x, 2),
              y: roundTo(draft.startWorld.y, 2),
            },
            {
              x: roundTo(draft.currentWorld.x, 2),
              y: roundTo(draft.currentWorld.y, 2),
            },
          ],
          style: {
            fill: 'transparent',
            stroke: modeDef.defaultStroke,
            strokeWidth: 2.5,
            opacity: 0.95,
            arrowEnd: true,
          },
          metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
        };
        state.addEntity(line);
        state.setActiveTool('select');
      } else if (draft.type === 'bubble') {
        const radius = dist < 0.25 ? 4.0 : roundTo(dist, 2);
        const count =
          state.entities.filter((en) => en.type === 'bubble').length + 1;
        const bubble: BubbleEntity = {
          id: `bubble-${Date.now()}`,
          type: 'bubble',
          layerId: 'bubble-diagram',
          levelId: state.activeLevelId,
          label: `Program ${count}`,
          locked: false,
          shape: 'circle',
          x: roundTo(draft.startWorld.x, 2),
          y: roundTo(draft.startWorld.y, 2),
          radius,
          targetAreaSqM: roundTo(Math.PI * radius * radius, 0),
          zoneCategory: 'public',
          style: {
            fill: '#dbeafe',
            stroke: '#1d4ed8',
            strokeWidth: 2,
            opacity: 0.68,
          },
          metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
        };
        state.addEntity(bubble);
        state.setActiveTool('select');
      } else if (draft.type === 'bubble-rect') {
        const rawW = Math.abs(draft.currentWorld.x - draft.startWorld.x);
        const rawH = Math.abs(draft.currentWorld.y - draft.startWorld.y);
        const widthM = rawW < 0.6 ? 8.0 : roundTo(rawW, 2);
        const heightM = rawH < 0.6 ? 5.5 : roundTo(rawH, 2);
        const centerX =
          rawW < 0.6
            ? draft.startWorld.x
            : (draft.startWorld.x + draft.currentWorld.x) / 2;
        const centerY =
          rawH < 0.6
            ? draft.startWorld.y
            : (draft.startWorld.y + draft.currentWorld.y) / 2;
        const count =
          state.entities.filter((en) => en.type === 'bubble').length + 1;
        const rectBubble: BubbleEntity = {
          id: `bubble-${Date.now()}`,
          type: 'bubble',
          layerId:
            state.activeMode === 'schematic' ? 'schematic' : 'bubble-diagram',
          levelId: state.activeLevelId,
          label: `Space ${count}`,
          locked: false,
          shape: 'rounded-rect',
          x: roundTo(centerX, 2),
          y: roundTo(centerY, 2),
          radius: roundTo(Math.sqrt((widthM * heightM) / Math.PI), 2),
          widthM,
          heightM,
          targetAreaSqM: roundTo(widthM * heightM, 0),
          zoneCategory: 'public',
          style: {
            fill: state.activeMode === 'schematic' ? '#f1f5f9' : '#e0e7ff',
            stroke: state.activeMode === 'schematic' ? '#334155' : '#4338ca',
            strokeWidth: 2,
            opacity: 0.72,
          },
          metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
        };
        state.addEntity(rectBubble);
        state.setActiveTool('select');
      } else if (draft.type === 'zone-rect') {
        const x0 = Math.min(draft.startWorld.x, draft.currentWorld.x);
        const x1 = Math.max(draft.startWorld.x, draft.currentWorld.x);
        const y0 = Math.min(draft.startWorld.y, draft.currentWorld.y);
        const y1 = Math.max(draft.startWorld.y, draft.currentWorld.y);
        const w = x1 - x0 < 0.8 ? 12 : x1 - x0;
        const h = y1 - y0 < 0.8 ? 8 : y1 - y0;
        const preset =
          ZONE_CATEGORY_PRESETS.find((p) => p.id === state.activeZoneCategory) ??
          ZONE_CATEGORY_PRESETS[0];
        const count =
          state.entities.filter((e) => e.type === 'zone' && !e.isSiteBoundary)
            .length + 1;
        const zone: ZoneEntity = {
          id: `zone-${Date.now()}`,
          type: 'zone',
          layerId: 'zoning',
          levelId: state.activeLevelId,
          label: `${preset.label} ${count}`,
          locked: false,
          isSiteBoundary: false,
          zoneCategory: preset.id,
          hatchPattern: preset.hatchPattern,
          targetAreaSqM: roundTo(w * h, 0),
          points: [
            { x: roundTo(x0, 2), y: roundTo(y0, 2) },
            { x: roundTo(x0 + w, 2), y: roundTo(y0, 2) },
            { x: roundTo(x0 + w, 2), y: roundTo(y0 + h, 2) },
            { x: roundTo(x0, 2), y: roundTo(y0 + h, 2) },
          ],
          style: {
            fill: preset.fill,
            stroke: preset.stroke,
            strokeWidth: 2,
            opacity: 0.48,
          },
          metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
        };
        state.addEntity(zone);
        state.setActiveTool('select');
      }
      redrawOverlayRef.current();
    };

    const handleDblClick = () => {
      const tool = useCadStore.getState().activeTool;
      if (
        tool === 'zone' ||
        tool === 'bubble-poly' ||
        tool === 'site-boundary' ||
        tool === 'wall' ||
        tool === 'contour' ||
        tool === 'path-vehicular' ||
        tool === 'path-pedestrian' ||
        tool === 'parking'
      ) {
        commitPolygonDraft();
      }
    };

    stage.on('wheel', handleWheel);
    stage.on('mousedown touchstart', handleMouseDown);
    stage.on('mousemove touchmove', handleMouseMove);
    stage.on('mouseup touchend', handleMouseUp);
    stage.on('dblclick', handleDblClick);

    return () => {
      ro.disconnect();
      stage.destroy();
      stageRef.current = null;
    };
  }, [commitPolygonDraft, fitToScreen, onPolygonVertexCountChange]);

  // Cursor feedback
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    if (activeTool === 'pan') stage.container().style.cursor = 'grab';
    else if (
      activeTool === 'line' ||
      activeTool === 'bubble' ||
      activeTool === 'bubble-rect' ||
      activeTool === 'bubble-poly' ||
      activeTool === 'zone' ||
      activeTool === 'zone-rect' ||
      activeTool === 'site-boundary' ||
      activeTool === 'wall' ||
      activeTool === 'contour' ||
      activeTool === 'opening' ||
      activeTool === 'path-vehicular' ||
      activeTool === 'path-pedestrian' ||
      activeTool === 'core' ||
      activeTool === 'parking' ||
      activeTool === 'room-tag' ||
      activeTool === 'connector' ||
      activeTool === 'stamp' ||
      activeTool === 'calibrate'
    )
      stage.container().style.cursor = 'crosshair';
    else if (activeTool === 'label') stage.container().style.cursor = 'text';
    else stage.container().style.cursor = 'default';
  }, [activeTool]);

  // Render Grid Layer
  useEffect(() => {
    const layer = gridLayerRef.current;
    const stage = stageRef.current;
    if (!layer || !stage) return;
    layer.destroyChildren();

    const width = stage.width();
    const height = stage.height();
    const pxPerM = BASE_STAGE_PX_PER_METER * viewport.zoom;

    const isDark = theme === 'dark';
    layer.add(
      new Konva.Rect({
        x: 0,
        y: 0,
        width,
        height,
        fill: isDark ? '#0f172a' : '#fafbfd',
      })
    );

    const { minorStepM, majorStepM } = getAdaptiveGridSteps(viewport.zoom);
    const topLeft = screenToWorldMeters({ x: 0, y: 0 }, viewport);
    const bottomRight = screenToWorldMeters({ x: width, y: height }, viewport);

    const startX = Math.floor(topLeft.x / minorStepM) * minorStepM;
    const endX = Math.ceil(bottomRight.x / minorStepM) * minorStepM;
    const startY = Math.floor(topLeft.y / minorStepM) * minorStepM;
    const endY = Math.ceil(bottomRight.y / minorStepM) * minorStepM;

    const isMajor = (val: number) =>
      Math.abs(val / majorStepM - Math.round(val / majorStepM)) < 0.001;

    const originStroke = isDark ? '#475569' : '#94a3b8';
    const majorStroke = isDark ? '#1e293b' : '#dde3ec';
    const minorStroke = isDark ? '#162032' : '#eef2f6';
    const tickFill = isDark ? '#64748b' : '#94a3b8';

    for (let x = startX; x <= endX; x += minorStepM) {
      const sx = x * pxPerM + viewport.x;
      const major = isMajor(x);
      const isOrigin = Math.abs(x) < 0.001;
      layer.add(
        new Konva.Line({
          points: [sx, 0, sx, height],
          stroke: isOrigin ? originStroke : major ? majorStroke : minorStroke,
          strokeWidth: isOrigin ? 1.2 : major ? 1 : 0.7,
        })
      );
      if (major && sx > 34 && sx < width - 20) {
        layer.add(
          new Konva.Text({
            x: sx + 3,
            y: 4,
            text: `${roundTo(x, 0)}m`,
            fontSize: 9.5,
            fontFamily: 'IBM Plex Mono, monospace',
            fill: tickFill,
          })
        );
      }
    }

    for (let y = startY; y <= endY; y += minorStepM) {
      const sy = y * pxPerM + viewport.y;
      const major = isMajor(y);
      const isOrigin = Math.abs(y) < 0.001;
      layer.add(
        new Konva.Line({
          points: [0, sy, width, sy],
          stroke: isOrigin ? originStroke : major ? majorStroke : minorStroke,
          strokeWidth: isOrigin ? 1.2 : major ? 1 : 0.7,
        })
      );
      if (major && sy > 18 && sy < height - 16) {
        layer.add(
          new Konva.Text({
            x: 5,
            y: sy + 2,
            text: `${roundTo(y, 0)}m`,
            fontSize: 9.5,
            fontFamily: 'IBM Plex Mono, monospace',
            fill: tickFill,
          })
        );
      }
    }

    layer.batchDraw();
  }, [viewport, theme]);

  // Render Structural Column Grid Overlay above Base Map so axis bubbles stay crisp
  useEffect(() => {
    const layer = structuralGridLayerRef.current;
    if (!layer) return;
    layer.destroyChildren();

    if (shouldShowStructuralGrid(activeMode, structuralGrid.enabled)) {
      const { originX, originY, spacingXM, spacingYM, cols, rows } = structuralGrid;
      const sx = Math.max(0.5, spacingXM);
      const sy = Math.max(0.5, spacingYM);
      const gridMaxX = originX + cols * sx;
      const gridMaxY = originY + rows * sy;
      const bubbleOffsetPx = 24;

      // Vertical grid lines + numeric bubbles
      for (let c = 0; c <= cols; c++) {
        const wx = originX + c * sx;
        const pTop = worldMetersToScreen({ x: wx, y: originY }, viewport);
        const pBot = worldMetersToScreen({ x: wx, y: gridMaxY }, viewport);
        layer.add(
          new Konva.Line({
            points: [pTop.x, pTop.y - bubbleOffsetPx + 10, pBot.x, pBot.y + 10],
            stroke: '#1d4ed8',
            strokeWidth: 0.9,
            dash: [6, 4, 1.5, 4],
            opacity: 0.55,
          })
        );
        layer.add(
          new Konva.Circle({
            x: pTop.x,
            y: pTop.y - bubbleOffsetPx,
            radius: 10,
            fill: '#eff6ff',
            stroke: '#1d4ed8',
            strokeWidth: 1.3,
          })
        );
        layer.add(
          new Konva.Text({
            x: pTop.x - 10,
            y: pTop.y - bubbleOffsetPx - 4.5,
            width: 20,
            align: 'center',
            text: String(c + 1),
            fontSize: 9.5,
            fontFamily: 'IBM Plex Mono, monospace',
            fontStyle: '600',
            fill: '#1e3a8a',
          })
        );
      }

      // Horizontal grid lines + lettered bubbles
      for (let r = 0; r <= rows; r++) {
        const wy = originY + r * sy;
        const pLeft = worldMetersToScreen({ x: originX, y: wy }, viewport);
        const pRight = worldMetersToScreen({ x: gridMaxX, y: wy }, viewport);
        layer.add(
          new Konva.Line({
            points: [pLeft.x - bubbleOffsetPx + 10, pLeft.y, pRight.x + 10, pRight.y],
            stroke: '#1d4ed8',
            strokeWidth: 0.9,
            dash: [6, 4, 1.5, 4],
            opacity: 0.55,
          })
        );
        const letter = String.fromCharCode(65 + (r % 26));
        layer.add(
          new Konva.Circle({
            x: pLeft.x - bubbleOffsetPx,
            y: pLeft.y,
            radius: 10,
            fill: '#eff6ff',
            stroke: '#1d4ed8',
            strokeWidth: 1.3,
          })
        );
        layer.add(
          new Konva.Text({
            x: pLeft.x - bubbleOffsetPx - 10,
            y: pLeft.y - 4.5,
            width: 20,
            align: 'center',
            text: letter,
            fontSize: 9.5,
            fontFamily: 'IBM Plex Mono, monospace',
            fontStyle: '600',
            fill: '#1e3a8a',
          })
        );
      }

      // Column tick marks at intersections
      for (let c = 0; c <= cols; c++) {
        for (let r = 0; r <= rows; r++) {
          const pt = worldMetersToScreen(
            { x: originX + c * sx, y: originY + r * sy },
            viewport
          );
          layer.add(
            new Konva.Rect({
              x: pt.x - 3,
              y: pt.y - 3,
              width: 6,
              height: 6,
              fill: '#1e3a8a',
              opacity: 0.65,
            })
          );
        }
      }
    }

    layer.batchDraw();
  }, [viewport, structuralGrid, activeMode]);

  // Render Base Map Layer
  useEffect(() => {
    const layer = baseMapLayerRef.current;
    if (!layer) return;
    layer.destroyChildren();

    const baseLayerCfg = layers.find((l) => l.id === 'base-map');
    if (
      baseMap &&
      baseMap.visible &&
      (baseLayerCfg?.visible ?? true) &&
      loadedImageRef.current?.src === baseMap.src
    ) {
      const pxPerM = BASE_STAGE_PX_PER_METER * viewport.zoom;
      const worldW = baseMap.naturalWidth / pixelsPerMeter;
      const worldH = baseMap.naturalHeight / pixelsPerMeter;
      const topLeft = worldMetersToScreen(
        { x: baseMap.x, y: baseMap.y },
        viewport
      );

      layer.add(
        new Konva.Image({
          image: loadedImageRef.current.img,
          x: topLeft.x,
          y: topLeft.y,
          width: worldW * pxPerM,
          height: worldH * pxPerM,
          opacity: baseMap.opacity,
          listening: false,
        })
      );

      layer.add(
        new Konva.Rect({
          x: topLeft.x,
          y: topLeft.y,
          width: worldW * pxPerM,
          height: worldH * pxPerM,
          stroke: '#cbd5e1',
          strokeWidth: 1,
          listening: false,
        })
      );
    }

    layer.batchDraw();
  }, [baseMap, layers, pixelsPerMeter, viewport, imageTick]);

  // Render Vector Entities Layer
  useEffect(() => {
    const layer = vectorLayerRef.current;
    if (!layer) return;
    layer.destroyChildren();

    const pxPerM = BASE_STAGE_PX_PER_METER * viewport.zoom;
    const isSelectable = activeTool === 'select';
    const isConnectorMode = activeTool === 'connector';
    const layerMap = new Map(layers.map((l) => [l.id, l]));

    const groundLevelId =
      levels.find((l) => l.isGround)?.id ?? levels[0]?.id ?? 'level-0';
    const isUpperLevel = activeLevelId !== groundLevelId;
    const siteAnalysisLayerVisible =
      layerMap.get('site-analysis')?.visible ?? true;
    const showBoundaryRef = shouldShowSiteBoundaryReference(
      activeMode,
      siteAnalysisLayerVisible
    );
    const showGroundGhosts = shouldShowGroundGhosts(
      activeMode,
      isUpperLevel,
      onionSkinEnabled
    );

    // 0. Site Boundary Reference (in Zoning/Schematic when Site Analysis layer is hidden)
    //    & Onion Skin ground-floor ghosts (upper levels in Zoning/Schematic)
    if (showBoundaryRef || showGroundGhosts) {
      const ghostEntities = entities.filter((e) => {
        if (e.type === 'zone' && (e.isSiteBoundary || isBuildableEnvelopeEntity(e))) {
          if (e.isSiteBoundary) {
            return showBoundaryRef || (isUpperLevel && e.levelId !== activeLevelId);
          }
          // Show buildable site floor subtly as a ground underlay when zoning layer is hidden
          return (
            showBoundaryRef &&
            !Boolean(layerMap.get(e.layerId)?.visible)
          );
        }
        if (!showGroundGhosts || e.levelId !== groundLevelId) return false;
        return e.type === 'zone' || e.type === 'wall';
      });
      for (const ghost of ghostEntities) {
        if (ghost.type === 'zone') {
          const isFloorGhost = isBuildableEnvelopeEntity(ghost);
          const flat: number[] = [];
          for (const p of ghost.points) {
            const sp = worldMetersToScreen(p, viewport);
            flat.push(sp.x, sp.y);
          }
          layer.add(
            new Konva.Line({
              points: flat,
              closed: true,
              fill: ghost.isSiteBoundary
                ? 'transparent'
                : isFloorGhost
                  ? 'rgba(21,128,61,0.06)'
                  : 'rgba(148,163,184,0.08)',
              stroke: ghost.isSiteBoundary
                ? '#475569'
                : isFloorGhost
                  ? '#15803d'
                  : '#64748b',
              strokeWidth: ghost.isSiteBoundary ? 1.8 : 1.2,
              dash: ghost.isSiteBoundary ? [10, 5, 3, 5] : [6, 5],
              opacity: ghost.isSiteBoundary ? 0.55 : isFloorGhost ? 0.45 : 0.35,
              listening: false,
            })
          );
        } else if (ghost.type === 'wall') {
          const poly = buildWallOutlinePolygon(ghost.points, ghost.thicknessM);
          const flat: number[] = [];
          for (const p of poly) {
            const sp = worldMetersToScreen(p, viewport);
            flat.push(sp.x, sp.y);
          }
          layer.add(
            new Konva.Line({
              points: flat,
              closed: true,
              fill: '#cbd5e1',
              stroke: '#64748b',
              strokeWidth: 0.9,
              opacity: 0.25,
              listening: false,
            })
          );
        }
      }
    }

    // Sort by explicit foreground/background zIndex if set, otherwise architectural layer order
    const activeEntities = entities.filter((e) => e.levelId === activeLevelId);
    const sorted = sortEntitiesForCanvas(activeEntities);

    const handleEntityClick = (
      entity: CadEntity,
      locked: boolean,
      clickWorldPt?: Point
    ) => {
      if (isConnectorMode && (entity.type === 'bubble' || entity.type === 'stamp')) {
        const state = useCadStore.getState();
        const pt = clickWorldPt ?? hoverWorldRef.current;
        const snap = getNearestPerimeterAnchor(entity, pt);
        const srcId = connectorSourceIdRef.current;
        if (!srcId) {
          connectorSourceIdRef.current = entity.id;
          connectorSourceAnchorRef.current = snap.anchor;
          onConnectorSourceLabelChange(entity.label);
          redrawOverlayRef.current();
          return;
        }
        if (srcId === entity.id) {
          connectorSourceIdRef.current = null;
          connectorSourceAnchorRef.current = null;
          onConnectorSourceLabelChange(null);
          redrawOverlayRef.current();
          return;
        }
        const conn: ConnectorEntity = {
          id: `conn-${Date.now()}`,
          type: 'connector',
          layerId: 'bubble-diagram',
          levelId: state.activeLevelId,
          label: 'Adjacency Link',
          locked: false,
          sourceId: srcId,
          targetId: entity.id,
          anchorMode: 'edge',
          sourceAnchor: connectorSourceAnchorRef.current ?? undefined,
          targetAnchor: snap.anchor,
          adjacencyStyle: 'direct-access',
          arrowMode: 'single',
          points: [
            { x: 0, y: 0 },
            { x: 0, y: 0 },
          ],
          style: {
            fill: 'transparent',
            stroke: '#1e3a8a',
            strokeWidth: 3,
            opacity: 0.92,
          },
          metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
        };
        state.addEntity(conn);
        connectorSourceIdRef.current = null;
        connectorSourceAnchorRef.current = null;
        onConnectorSourceLabelChange(null);
        state.setActiveTool('select');
        redrawOverlayRef.current();
        return;
      }

      if (!isSelectable || locked) return;
      useCadStore.getState().setSelectedId(entity.id);
    };

    // Helper: live-update all attached connectors in Konva while dragging a bubble/stamp
    const connectorGroups = new Map<string, Konva.Group>();
    const liveUpdateAttachedConnectors = (
      movedId: string,
      movedCenter: Point
    ) => {
      const state = useCadStore.getState();
      const map = new Map<string, CadEntity>();
      for (const en of state.entities) {
        if (en.id === movedId && en.type === 'bubble') {
          if (en.shape === 'polygon' && en.points && en.points.length >= 3) {
            const oldCenter = calculatePolygonCentroid(en.points);
            const dxM = movedCenter.x - oldCenter.x;
            const dyM = movedCenter.y - oldCenter.y;
            map.set(en.id, {
              ...en,
              x: movedCenter.x,
              y: movedCenter.y,
              points: en.points.map((p) => ({ x: p.x + dxM, y: p.y + dyM })),
            });
          } else {
            map.set(en.id, { ...en, x: movedCenter.x, y: movedCenter.y });
          }
        } else if (en.id === movedId && en.type === 'stamp') {
          map.set(en.id, { ...en, x: movedCenter.x, y: movedCenter.y });
        } else {
          map.set(en.id, en);
        }
      }
      for (const en of state.entities) {
        if (en.type !== 'connector') continue;
        if (en.sourceId !== movedId && en.targetId !== movedId) continue;
        const cGroup = connectorGroups.get(en.id);
        if (!cGroup) continue;
        const src = map.get(en.sourceId);
        const tgt = map.get(en.targetId);
        if (!src || !tgt) continue;
        const cSrc = getEntityCenter(src);
        const cTgt = getEntityCenter(tgt);
        const useEdge =
          en.anchorMode === 'edge' ||
          Boolean(en.sourceAnchor) ||
          Boolean(en.targetAnchor);
        const p0 =
          en.anchorMode === 'center'
            ? cSrc
            : useEdge
              ? resolveEntityAnchorPoint(src, en.sourceAnchor, cTgt)
              : getEntityPerimeterPoint(src, cTgt);
        const p1 =
          en.anchorMode === 'center'
            ? cTgt
            : useEdge
              ? resolveEntityAnchorPoint(tgt, en.targetAnchor, cSrc)
              : getEntityPerimeterPoint(tgt, cSrc);
        const s0 = worldMetersToScreen(p0, state.viewport);
        const s1 = worldMetersToScreen(p1, state.viewport);
        cGroup.destroyChildren();
        const curIsSketch = state.drawingStyle === 'sketch';
        const curInk = state.theme === 'dark' ? SKETCH_INK_DARK : SKETCH_INK_LIGHT;
        drawConnectorShape(cGroup, s0, s1, en, en.id === state.selectedId, curIsSketch, curInk);
      }
    };

    const isSketch = drawingStyle === 'sketch';
    const sketchInk = theme === 'dark' ? SKETCH_INK_DARK : SKETCH_INK_LIGHT;

    for (const entity of sorted) {
      const lCfg = layerMap.get(entity.layerId);
      const isCrossModeParkingVisible =
        entity.type === 'parking' &&
        (entity.layerId === 'zoning' || entity.layerId === 'schematic') &&
        ((activeMode === 'zoning' && Boolean(layerMap.get('zoning')?.visible)) ||
          (activeMode === 'schematic' && Boolean(layerMap.get('schematic')?.visible)));
      if (!lCfg?.visible && !isCrossModeParkingVisible) continue;
      const locked = entity.locked || Boolean(lCfg?.locked);
      const isSelected = entity.id === selectedId;
      const draggable = isSelectable && !locked;

      if (entity.type === 'connector') {
        const group = new Konva.Group({ id: entity.id });
        const s0 = worldMetersToScreen(entity.points[0], viewport);
        const s1 = worldMetersToScreen(entity.points[1], viewport);
        drawConnectorShape(group, s0, s1, entity, isSelected, isSketch, sketchInk);
        group.on('click tap', (evt) => {
          evt.cancelBubble = true;
          handleEntityClick(entity, locked);
        });
        connectorGroups.set(entity.id, group);
        layer.add(group);
      } else if (entity.type === 'wall') {
        const outline = buildWallOutlinePolygon(entity.points, entity.thicknessM);
        const flat: number[] = [];
        for (const p of outline) {
          const sp = worldMetersToScreen(p, viewport);
          flat.push(sp.x, sp.y);
        }
        const group = new Konva.Group({ id: entity.id, draggable });
        group.add(
          new Konva.Line({
            points: flat,
            closed: true,
            fill: isSketch ? (theme === 'dark' ? '#1e293b' : '#ffffff') : entity.style.fill,
            stroke: isSelected ? '#1d4ed8' : isSketch ? sketchInk : entity.style.stroke,
            strokeWidth: isSelected ? 2.2 : isSketch ? 1.8 : Math.max(1.2, entity.style.strokeWidth),
            lineJoin: 'round',
            opacity: entity.style.opacity,
          })
        );
        // Subtle centerline indicator
        const centerFlat: number[] = [];
        for (const p of entity.points) {
          const sp = worldMetersToScreen(p, viewport);
          centerFlat.push(sp.x, sp.y);
        }
        group.add(
          new Konva.Line({
            points: centerFlat,
            stroke: isSelected ? '#1d4ed8' : '#64748b',
            strokeWidth: 0.7,
            dash: [4, 4],
            opacity: isSelected ? 0.7 : 0.3,
            listening: false,
          })
        );
        group.on('click tap', (evt) => {
          evt.cancelBubble = true;
          handleEntityClick(entity, locked);
        });
        group.on('dragend', () => {
          const dxM = group.x() / pxPerM;
          const dyM = group.y() / pxPerM;
          group.position({ x: 0, y: 0 });
          if (Math.abs(dxM) > 0.01 || Math.abs(dyM) > 0.01) {
            useCadStore.getState().updateEntity(entity.id, {
              points: entity.points.map((p) => ({
                x: roundTo(p.x + dxM, 2),
                y: roundTo(p.y + dyM, 2),
              })),
            });
          }
        });
        layer.add(group);
      } else if (entity.type === 'opening') {
        const pos = worldMetersToScreen({ x: entity.x, y: entity.y }, viewport);
        const parentWall = activeEntities.find(
          (w): w is WallEntity => w.type === 'wall' && w.id === entity.wallId
        );
        const thickPx = Math.max(4, (parentWall?.thicknessM ?? 0.2) * pxPerM + 2);
        const wPx = Math.max(10, entity.widthM * pxPerM);
        const flipSign = entity.flip ? -1 : 1;

        const group = new Konva.Group({
          id: entity.id,
          x: pos.x,
          y: pos.y,
          rotation: entity.rotationDeg,
        });

        // White mask cutting through the wall cleanly
        group.add(
          new Konva.Rect({
            x: -wPx / 2,
            y: -thickPx / 2,
            width: wPx,
            height: thickPx,
            fill: '#ffffff',
            stroke: isSelected ? '#1d4ed8' : 'transparent',
            strokeWidth: isSelected ? 1.5 : 0,
          })
        );

        if (entity.openingKind === 'window') {
          group.add(
            new Konva.Rect({
              x: -wPx / 2,
              y: -thickPx / 2,
              width: wPx,
              height: thickPx,
              fill: '#e0f2fe',
              stroke: isSelected ? '#1d4ed8' : '#0369a1',
              strokeWidth: 1.2,
              listening: false,
            })
          );
          group.add(
            new Konva.Line({
              points: [-wPx / 2, 0, wPx / 2, 0],
              stroke: '#0369a1',
              strokeWidth: 1.1,
              listening: false,
            })
          );
        } else if (entity.openingKind === 'sliding-door') {
          group.add(
            new Konva.Line({
              points: [-wPx / 2, -2, 0.2 * wPx, -2],
              stroke: isSelected ? '#1d4ed8' : '#0f172a',
              strokeWidth: 2,
              listening: false,
            })
          );
          group.add(
            new Konva.Line({
              points: [-0.2 * wPx, 2, wPx / 2, 2],
              stroke: isSelected ? '#1d4ed8' : '#0f172a',
              strokeWidth: 2,
              listening: false,
            })
          );
        } else {
          // Swing door: hinge leaf + quarter-circle swing arc
          group.add(
            new Konva.Line({
              points: [-wPx / 2, 0, -wPx / 2, wPx * flipSign],
              stroke: isSelected ? '#1d4ed8' : '#0f172a',
              strokeWidth: 2,
              listening: false,
            })
          );
          group.add(
            new Konva.Arc({
              x: -wPx / 2,
              y: 0,
              innerRadius: wPx,
              outerRadius: wPx,
              angle: 90,
              rotation: flipSign > 0 ? 0 : -90,
              stroke: isSelected ? '#1d4ed8' : '#475569',
              strokeWidth: 1,
              dash: [3, 2],
              listening: false,
            })
          );
        }

        group.on('click tap', (evt) => {
          evt.cancelBubble = true;
          handleEntityClick(entity, locked);
        });
        layer.add(group);
      } else if (entity.type === 'zone') {
        const flatPoints: number[] = [];
        for (const p of entity.points) {
          const sp = worldMetersToScreen(p, viewport);
          flatPoints.push(sp.x, sp.y);
        }

        const group = new Konva.Group({ id: entity.id, draggable });
        const screenPts = entity.points.map((p) => worldMetersToScreen(p, viewport));
        const isDashedZone = Boolean(entity.isSiteBoundary || entity.style.dashed);
        const useSketchZone = isSketch && !isDashedZone;

        group.add(
          new Konva.Line({
            points: flatPoints,
            closed: true,
            fill: entity.style.fill,
            stroke: useSketchZone
              ? undefined
              : isSelected
                ? '#1d4ed8'
                : isSketch
                  ? sketchInk
                  : entity.style.stroke,
            strokeWidth: useSketchZone
              ? 0
              : isSelected
                ? entity.style.strokeWidth + 1
                : entity.style.strokeWidth,
            dash: entity.isSiteBoundary
              ? [12, 6, 3, 6]
              : entity.style.dashed
                ? [8, 6]
                : undefined,
            opacity: useSketchZone ? Math.max(0.72, entity.style.opacity) : entity.style.opacity,
          })
        );

        // Optional architectural hatch pattern overlay
        if (entity.hatchPattern && entity.hatchPattern !== 'none') {
          const patternCanvas = getHatchPatternCanvas(
            entity.hatchPattern,
            entity.style.stroke || '#334155'
          );
          group.add(
            new Konva.Line({
              points: flatPoints,
              closed: true,
              fillPatternImage: patternCanvas as unknown as HTMLImageElement,
              fillPatternRepeat: 'repeat',
              listening: false,
            })
          );
        }

        // Hand-sketched corner-overshoot single-line diagram walls for zones in Sketch mode
        if (useSketchZone && screenPts.length >= 3) {
          for (let i = 0; i < screenPts.length; i++) {
            const p0 = screenPts[i];
            const p1 = screenPts[(i + 1) % screenPts.length];
            const segPts = buildSketchSegmentPoints(
              p0,
              p1,
              `${entity.id}-e${i}`,
              5,
              1.15
            );
            group.add(
              new Konva.Line({
                points: segPts,
                stroke: isSelected ? '#1d4ed8' : sketchInk,
                strokeWidth: isSelected ? 3.4 : 2.5,
                lineCap: 'round',
                tension: 0.25,
                listening: false,
              })
            );
          }
        }

        // Edge length labels for Site Boundary polygons
        if (entity.isSiteBoundary) {
          for (let i = 0; i < entity.points.length; i++) {
            const p0 = entity.points[i];
            const p1 = entity.points[(i + 1) % entity.points.length];
            const segLen = distanceBetween(p0, p1);
            if (segLen < 0.5) continue;
            const s0 = worldMetersToScreen(p0, viewport);
            const s1 = worldMetersToScreen(p1, viewport);
            const midX = (s0.x + s1.x) / 2;
            const midY = (s0.y + s1.y) / 2;
            group.add(
              new Konva.Rect({
                x: midX - 24,
                y: midY - 8,
                width: 48,
                height: 16,
                fill: 'rgba(255,255,255,0.92)',
                stroke: isSketch ? sketchInk : '#94a3b8',
                strokeWidth: isSketch ? 1 : 0.7,
                cornerRadius: 2,
                listening: false,
              })
            );
            group.add(
              new Konva.Text({
                x: midX - 24,
                y: midY - 4.5,
                width: 48,
                align: 'center',
                text: `${segLen.toFixed(1)} m`,
                fontSize: 9,
                fontFamily: isSketch ? SKETCH_FONT_FAMILY : 'IBM Plex Mono, monospace',
                fill: '#0f172a',
                listening: false,
              })
            );
          }
        }

        // Label placement: always contained strictly inside the polygon (top chord for site boundaries & buildable site floors, interior visual center for program zones)
        const isFloorZone = isBuildableEnvelopeEntity(entity);
        const zoneAnchor = getPolygonLabelAnchor(
          entity.points,
          entity.isSiteBoundary || isFloorZone ? 'top' : 'center'
        );
        const zoneAnchorScreen = worldMetersToScreen(zoneAnchor.center, viewport);
        const baseZoneFontSize = Math.max(
          9.5,
          Math.min(isSketch ? 13.5 : 11.5, (isSketch ? 12.5 : 11) * Math.sqrt(viewport.zoom))
        );
        const zoneTitleRaw = formatDraftingText(entity.label, isSketch);
        const zoneSubtitleRaw = entity.isSiteBoundary
          ? `${entity.metrics.areaSqM.toFixed(1)} m² · P ${entity.metrics.lengthM.toFixed(1)} m`
          : `${entity.metrics.areaSqM.toFixed(isSketch && !isDashedZone ? 0 : 1)} m²`;
        const zoneBoxW = Math.max(18, zoneAnchor.maxWidth * pxPerM - (entity.isSiteBoundary || isFloorZone ? 10 : 6));
        const zoneBoxH = Math.max(14, zoneAnchor.maxHeight * pxPerM - 6);
        const zoneFontFamily = isSketch ? SKETCH_FONT_FAMILY : 'Plus Jakarta Sans, sans-serif';
        const zoneFontWeight = isSketch ? '700' : '600';
        const measureZoneText = (s: string, fs: number) =>
          s.length * fs * (isSketch ? 0.63 : 0.59);
        const zoneFit = fitLabelToBox(
          zoneTitleRaw,
          zoneSubtitleRaw,
          zoneBoxW,
          entity.isSiteBoundary || isFloorZone ? Math.min(zoneBoxH, 42) : zoneBoxH,
          baseZoneFontSize,
          {
            minFontSize: 5.5,
            subtitleScale: 0.82,
            lineHeight: 1.2,
            maxTitleLines: entity.isSiteBoundary || isFloorZone ? 2 : 3,
            measureWidth: measureZoneText,
          }
        );
        const zoneLabelText = zoneFit.subtitleLine
          ? `${zoneFit.titleLines.join('\n')}\n${zoneFit.subtitleLine}`
          : zoneFit.titleLines.join('\n');
        const textBlock = new Konva.Text({
          x: zoneAnchorScreen.x,
          y: zoneAnchorScreen.y,
          width: zoneBoxW,
          text: zoneLabelText,
          align: 'center',
          wrap: 'word',
          fontSize: zoneFit.fontSize,
          fontFamily: zoneFontFamily,
          fontStyle: zoneFontWeight,
          lineHeight: zoneFit.lineHeight,
          fill: isSketch ? sketchInk : entity.style.stroke || '#0f172a',
          listening: false,
        });
        // Final safety check in case actual rendered glyph metrics slightly exceed estimated box height
        if (textBlock.height() > zoneBoxH && textBlock.fontSize() > 5.5) {
          const shrink = Math.max(0.5, zoneBoxH / textBlock.height());
          textBlock.fontSize(Math.max(5.5, textBlock.fontSize() * shrink));
        }
        textBlock.offsetX(textBlock.width() / 2);
        textBlock.offsetY(textBlock.height() / 2);
        if (!(isSketch && !isDashedZone)) {
          const pillW = Math.min(zoneBoxW + 6, textBlock.width() + 8);
          const pillH = Math.min(zoneBoxH + 4, textBlock.height() + 4);
          group.add(
            new Konva.Rect({
              x: zoneAnchorScreen.x - pillW / 2,
              y: zoneAnchorScreen.y - pillH / 2,
              width: pillW,
              height: pillH,
              fill: theme === 'dark' ? 'rgba(15,23,42,0.88)' : 'rgba(255,255,255,0.9)',
              stroke: entity.isSiteBoundary ? '#cbd5e1' : undefined,
              strokeWidth: entity.isSiteBoundary ? 0.8 : 0,
              cornerRadius: 3,
              listening: false,
            })
          );
        }
        group.add(textBlock);

        group.on('click tap', (evt) => {
          evt.cancelBubble = true;
          handleEntityClick(entity, locked);
        });
        group.on('dragend', () => {
          const dxM = group.x() / pxPerM;
          const dyM = group.y() / pxPerM;
          group.position({ x: 0, y: 0 });
          if (Math.abs(dxM) > 0.01 || Math.abs(dyM) > 0.01) {
            useCadStore.getState().updateEntity(entity.id, {
              points: entity.points.map((p) => ({
                x: roundTo(p.x + dxM, 2),
                y: roundTo(p.y + dyM, 2),
              })),
            });
          }
        });

        layer.add(group);
      } else if (entity.type === 'bubble') {
        const isPoly =
          entity.shape === 'polygon' &&
          Boolean(entity.points && entity.points.length >= 3);
        const polyPts = isPoly ? entity.points! : [];
        const centerWorld = isPoly
          ? calculatePolygonCentroid(polyPts)
          : { x: entity.x, y: entity.y };
        const cScreen = worldMetersToScreen(centerWorld, viewport);
        const isRect = entity.shape === 'rounded-rect';
        const polyExt = isPoly ? getEntityHalfExtents(entity) : null;
        const wPx = isPoly
          ? Math.max(12, polyExt!.halfW * 2 * pxPerM)
          : isRect
            ? Math.max(12, (entity.widthM ?? entity.radius * 2.2) * pxPerM)
            : entity.radius * 2 * pxPerM;
        const hPx = isPoly
          ? Math.max(12, polyExt!.halfH * 2 * pxPerM)
          : isRect
            ? Math.max(12, (entity.heightM ?? entity.radius * 1.6) * pxPerM)
            : entity.radius * 2 * pxPerM;
        const rPx = Math.max(4, entity.radius * pxPerM);

        const group = new Konva.Group({
          id: entity.id,
          x: cScreen.x,
          y: cScreen.y,
          draggable,
        });

        if (isPoly) {
          const localFlat: number[] = [];
          for (const p of polyPts) {
            const sp = worldMetersToScreen(p, viewport);
            localFlat.push(sp.x - cScreen.x, sp.y - cScreen.y);
          }
          group.add(
            new Konva.Line({
              points: localFlat,
              closed: true,
              tension: isSketch ? 0.14 : 0,
              fill: entity.style.fill,
              stroke: isSelected ? '#1d4ed8' : isSketch ? sketchInk : entity.style.stroke,
              strokeWidth: isSketch
                ? isSelected
                  ? 3.8
                  : 2.6
                : isSelected
                  ? entity.style.strokeWidth + 1.2
                  : entity.style.strokeWidth,
              lineCap: 'round',
              lineJoin: 'round',
              dash: entity.style.dashed ? [6, 5] : undefined,
              opacity: isSketch ? Math.max(0.84, entity.style.opacity) : entity.style.opacity,
            })
          );
        } else if (isSketch) {
          const blobPts = isRect
            ? buildSketchRoundedRectFlatPoints(wPx, hPx, entity.id, Math.max(1.2, Math.min(wPx, hPx) * 0.024))
            : buildSketchBlobFlatPoints(rPx * 1.03, rPx * 0.96, entity.id, 0.055, 22);
          group.add(
            new Konva.Line({
              points: blobPts,
              closed: true,
              tension: isRect ? 0.34 : 0.42,
              fill: entity.style.fill,
              stroke: isSelected ? '#1d4ed8' : sketchInk,
              strokeWidth: isSelected ? 3.8 : 2.6,
              lineCap: 'round',
              lineJoin: 'round',
              dash: entity.style.dashed ? [7, 5] : undefined,
              opacity: Math.max(0.84, entity.style.opacity),
            })
          );
        } else if (isRect) {
          group.add(
            new Konva.Rect({
              x: -wPx / 2,
              y: -hPx / 2,
              width: wPx,
              height: hPx,
              cornerRadius: Math.min(18, Math.min(wPx, hPx) * 0.22),
              fill: entity.style.fill,
              stroke: isSelected ? '#1d4ed8' : entity.style.stroke,
              strokeWidth: isSelected
                ? entity.style.strokeWidth + 1.2
                : entity.style.strokeWidth,
              dash: entity.style.dashed ? [6, 5] : undefined,
              opacity: entity.style.opacity,
            })
          );
        } else {
          group.add(
            new Konva.Circle({
              radius: rPx,
              fill: entity.style.fill,
              stroke: isSelected ? '#1d4ed8' : entity.style.stroke,
              strokeWidth: isSelected
                ? entity.style.strokeWidth + 1.2
                : entity.style.strokeWidth,
              dash: entity.style.dashed ? [6, 5] : undefined,
              opacity: entity.style.opacity,
            })
          );
        }

        const polyAnchorWorld = isPoly
          ? getPolygonLabelAnchor(polyPts, 'center')
          : undefined;
        const labelOffsetScreen = polyAnchorWorld
          ? {
              x: (polyAnchorWorld.center.x - centerWorld.x) * pxPerM,
              y: (polyAnchorWorld.center.y - centerWorld.y) * pxPerM,
            }
          : { x: 0, y: 0 };
        const polyAnchorPx = polyAnchorWorld
          ? {
              center: labelOffsetScreen,
              maxWidth: polyAnchorWorld.maxWidth * pxPerM,
              maxHeight: polyAnchorWorld.maxHeight * pxPerM,
              innerRadius: polyAnchorWorld.innerRadius * pxPerM,
            }
          : undefined;
        const bubbleBox = getBubbleContainedLabelBox(
          entity.shape,
          wPx,
          hPx,
          rPx,
          polyAnchorPx
        );
        const areaText = `${entity.metrics.areaSqM.toFixed(0)} m²`;
        const bubbleTitleText = isSketch
          ? formatDraftingText(entity.label, true)
          : entity.label;
        const baseBubbleFontSize = isSketch
          ? Math.max(10, Math.min(16, Math.min(bubbleBox.maxWidth, bubbleBox.maxHeight) * 0.22))
          : Math.max(9.5, Math.min(13, Math.min(bubbleBox.maxWidth, bubbleBox.maxHeight) * 0.19));
        const bubbleFit = fitLabelToBox(
          bubbleTitleText,
          areaText,
          bubbleBox.maxWidth,
          bubbleBox.maxHeight,
          baseBubbleFontSize,
          {
            minFontSize: 5.5,
            subtitleScale: 0.85,
            lineHeight: 1.18,
            maxTitleLines: 3,
            measureWidth: (s, fs) => s.length * fs * (isSketch ? 0.63 : 0.59),
          }
        );
        const bubbleLabelNode = new Konva.Text({
          x: labelOffsetScreen.x - bubbleBox.maxWidth / 2,
          y: labelOffsetScreen.y,
          width: bubbleBox.maxWidth,
          align: 'center',
          wrap: 'word',
          text: `${bubbleFit.titleLines.join('\n')}\n${areaText}`,
          fontSize: bubbleFit.fontSize,
          fontFamily: isSketch ? SKETCH_FONT_FAMILY : 'Plus Jakarta Sans, sans-serif',
          fontStyle: isSketch ? '700' : '600',
          fill: '#141414',
          lineHeight: bubbleFit.lineHeight,
          listening: false,
        });
        // Final height clamp against Konva's actual glyph metrics so text never overflows vertically
        if (bubbleLabelNode.height() > bubbleBox.maxHeight && bubbleLabelNode.fontSize() > 5.5) {
          const shrink = Math.max(0.45, bubbleBox.maxHeight / bubbleLabelNode.height());
          bubbleLabelNode.fontSize(Math.max(5.5, bubbleLabelNode.fontSize() * shrink));
        }
        bubbleLabelNode.y(labelOffsetScreen.y - bubbleLabelNode.height() / 2);
        group.add(bubbleLabelNode);

        group.on('click tap', (evt) => {
          evt.cancelBubble = true;
          const ptr = stageRef.current?.getPointerPosition();
          const clickWorld = ptr
            ? screenToWorldMeters(ptr, useCadStore.getState().viewport)
            : hoverWorldRef.current;
          handleEntityClick(entity, locked, clickWorld);
        });

        group.on('dragmove', () => {
          const state = useCadStore.getState();
          const rawWorld = screenToWorldMeters(
            { x: group.x(), y: group.y() },
            state.viewport
          );
          const ext = getEntityHalfExtents(entity);
          const { snappedCenter, guides } = computeAlignmentGuides(
            entity.id,
            rawWorld,
            ext.halfW,
            ext.halfH,
            state.entities,
            0.45
          );
          const snappedScreen = worldMetersToScreen(
            snappedCenter,
            state.viewport
          );
          group.position(snappedScreen);
          alignmentGuidesRef.current = guides;
          liveUpdateAttachedConnectors(entity.id, snappedCenter);
          layer.batchDraw();
          redrawOverlayRef.current();
        });

        group.on('dragend', () => {
          alignmentGuidesRef.current = [];
          const nextWorld = screenToWorldMeters(
            { x: group.x(), y: group.y() },
            useCadStore.getState().viewport
          );
          if (isPoly) {
            const dxM = nextWorld.x - centerWorld.x;
            const dyM = nextWorld.y - centerWorld.y;
            if (Math.abs(dxM) > 0.01 || Math.abs(dyM) > 0.01) {
              const movedPts = polyPts.map((p) => ({
                x: roundTo(p.x + dxM, 2),
                y: roundTo(p.y + dyM, 2),
              }));
              useCadStore.getState().updateEntity(entity.id, {
                x: roundTo(nextWorld.x, 2),
                y: roundTo(nextWorld.y, 2),
                points: movedPts,
              });
            }
          } else {
            useCadStore.getState().updateEntity(entity.id, {
              x: roundTo(nextWorld.x, 2),
              y: roundTo(nextWorld.y, 2),
            });
          }
          redrawOverlayRef.current();
        });

        layer.add(group);
      } else if (entity.type === 'stamp') {
        const cScreen = worldMetersToScreen(
          { x: entity.x, y: entity.y },
          viewport
        );
        const group = new Konva.Group({
          id: entity.id,
          x: cScreen.x,
          y: cScreen.y,
          rotation: entity.rotationDeg,
          opacity: entity.style.opacity,
          draggable,
        });
        populateStampGroup(group, entity, pxPerM, isSelected, isSketch);

        group.on('click tap', (evt) => {
          evt.cancelBubble = true;
          handleEntityClick(entity, locked);
        });

        group.on('dragmove', () => {
          const state = useCadStore.getState();
          const rawWorld = screenToWorldMeters(
            { x: group.x(), y: group.y() },
            state.viewport
          );
          const ext = getEntityHalfExtents(entity);
          const { snappedCenter, guides } = computeAlignmentGuides(
            entity.id,
            rawWorld,
            ext.halfW,
            ext.halfH,
            state.entities,
            0.45
          );
          const snappedScreen = worldMetersToScreen(
            snappedCenter,
            state.viewport
          );
          group.position(snappedScreen);
          alignmentGuidesRef.current = guides;
          liveUpdateAttachedConnectors(entity.id, snappedCenter);
          layer.batchDraw();
          redrawOverlayRef.current();
        });

        group.on('dragend', () => {
          alignmentGuidesRef.current = [];
          const nextWorld = screenToWorldMeters(
            { x: group.x(), y: group.y() },
            useCadStore.getState().viewport
          );
          useCadStore.getState().updateEntity(entity.id, {
            x: roundTo(nextWorld.x, 2),
            y: roundTo(nextWorld.y, 2),
          });
          redrawOverlayRef.current();
        });

        layer.add(group);
      } else if (entity.type === 'line') {
        const s0 = worldMetersToScreen(entity.points[0], viewport);
        const s1 = worldMetersToScreen(entity.points[1], viewport);
        const group = new Konva.Group({ id: entity.id, draggable });

        const commonProps = {
          points: [s0.x, s0.y, s1.x, s1.y],
          stroke: isSelected ? '#1d4ed8' : entity.style.stroke,
          strokeWidth: isSelected
            ? entity.style.strokeWidth + 1
            : entity.style.strokeWidth,
          dash: entity.style.dashed ? [7, 5] : undefined,
          opacity: entity.style.opacity,
          hitStrokeWidth: 14,
        };

        if (entity.style.arrowEnd) {
          group.add(
            new Konva.Arrow({
              ...commonProps,
              fill: isSelected ? '#1d4ed8' : entity.style.stroke,
              pointerLength: 10,
              pointerWidth: 8,
            })
          );
        } else {
          group.add(new Konva.Line(commonProps));
        }

        const showLengthBadge =
          isSelected || !(entity.style.arrowEnd && entity.layerId === 'annotations');
        if (showLengthBadge) {
          const midX = (s0.x + s1.x) / 2;
          const midY = (s0.y + s1.y) / 2;
          group.add(
            new Konva.Rect({
              x: midX - 24,
              y: midY - 9,
              width: 48,
              height: 17,
              fill: '#ffffff',
              stroke: '#cbd5e1',
              strokeWidth: 0.8,
              cornerRadius: 3,
              listening: false,
            })
          );
          group.add(
            new Konva.Text({
              x: midX - 24,
              y: midY - 5,
              width: 48,
              align: 'center',
              text: `${entity.metrics.lengthM.toFixed(1)} m`,
              fontSize: 9.5,
              fontFamily: 'IBM Plex Mono, monospace',
              fill: '#1e293b',
              listening: false,
            })
          );
        }

        group.on('click tap', (evt) => {
          evt.cancelBubble = true;
          handleEntityClick(entity, locked);
        });
        group.on('dragend', () => {
          const dxM = group.x() / pxPerM;
          const dyM = group.y() / pxPerM;
          group.position({ x: 0, y: 0 });
          if (Math.abs(dxM) > 0.01 || Math.abs(dyM) > 0.01) {
            useCadStore.getState().updateEntity(entity.id, {
              points: [
                {
                  x: roundTo(entity.points[0].x + dxM, 2),
                  y: roundTo(entity.points[0].y + dyM, 2),
                },
                {
                  x: roundTo(entity.points[1].x + dxM, 2),
                  y: roundTo(entity.points[1].y + dyM, 2),
                },
              ],
            });
          }
        });

        layer.add(group);
      } else if (entity.type === 'label') {
        const pos = worldMetersToScreen({ x: entity.x, y: entity.y }, viewport);
        const fontSize = entity.style.fontSize ?? 13;
        const group = new Konva.Group({
          id: entity.id,
          x: pos.x,
          y: pos.y,
          draggable,
        });

        const textNode = new Konva.Text({
          text: formatDraftingText(entity.text, isSketch),
          fontSize: isSketch ? fontSize + 1.5 : fontSize,
          fontFamily: isSketch ? SKETCH_FONT_FAMILY : 'Plus Jakarta Sans, sans-serif',
          fontStyle: isSketch ? '700' : '500',
          fill: isSketch && theme === 'dark' ? SKETCH_INK_DARK : entity.style.fill,
          opacity: entity.style.opacity,
          padding: 4,
          lineHeight: 1.3,
        });

        if (isSelected) {
          group.add(
            new Konva.Rect({
              x: -2,
              y: -2,
              width: textNode.width() + 4,
              height: textNode.height() + 4,
              stroke: '#1d4ed8',
              strokeWidth: 1,
              dash: [4, 3],
              listening: false,
            })
          );
        }
        group.add(textNode);

        group.on('click tap', (evt) => {
          evt.cancelBubble = true;
          handleEntityClick(entity, locked);
        });
        group.on('dragend', () => {
          const nextWorld = screenToWorldMeters(
            { x: group.x(), y: group.y() },
            useCadStore.getState().viewport
          );
          useCadStore.getState().updateEntity(entity.id, {
            x: roundTo(nextWorld.x, 2),
            y: roundTo(nextWorld.y, 2),
          });
        });

        layer.add(group);
      } else if (entity.type === 'path') {
        const geom = buildPathGeometry(
          entity.points,
          entity.widthM,
          Boolean(entity.curved),
          entity.filletRadiusM ?? 2.5
        );
        const polyFlat: number[] = [];
        for (const p of geom.polygon) {
          const sp = worldMetersToScreen(p, viewport);
          polyFlat.push(sp.x, sp.y);
        }
        const leftFlat: number[] = [];
        for (const p of geom.leftCurb) {
          const sp = worldMetersToScreen(p, viewport);
          leftFlat.push(sp.x, sp.y);
        }
        const rightFlat: number[] = [];
        for (const p of geom.rightCurb) {
          const sp = worldMetersToScreen(p, viewport);
          rightFlat.push(sp.x, sp.y);
        }
        const centerFlat: number[] = [];
        for (const p of geom.centerline) {
          const sp = worldMetersToScreen(p, viewport);
          centerFlat.push(sp.x, sp.y);
        }

        const isVeh = entity.pathKind === 'vehicular';
        const group = new Konva.Group({ id: entity.id, draggable });

        if (polyFlat.length >= 6) {
          group.add(
            new Konva.Line({
              points: polyFlat,
              closed: true,
              fill: entity.style.fill,
              opacity: entity.style.opacity,
              stroke: isSelected ? '#1d4ed8' : 'transparent',
              strokeWidth: isSelected ? 2 : 0,
            })
          );
        }
        // Curb edge lines
        for (const curb of [leftFlat, rightFlat]) {
          if (curb.length >= 4) {
            group.add(
              new Konva.Line({
                points: curb,
                stroke: isSelected ? '#1d4ed8' : entity.style.stroke,
                strokeWidth: isVeh ? 1.8 : 1.1,
                dash: isVeh ? undefined : [4, 2],
                listening: false,
              })
            );
          }
        }
        // Pedestrian stone paving joints / Vehicular dashed centerline
        if (isVeh && (entity.showCenterline ?? true) && centerFlat.length >= 4) {
          group.add(
            new Konva.Line({
              points: centerFlat,
              stroke: '#f8fafc',
              strokeWidth: 1.4,
              dash: [8, 7],
              opacity: 0.9,
              listening: false,
            })
          );
        }
        if (!isVeh && geom.centerline.length >= 2) {
          // Subtle paving joint lines across walkway
          const stepM = 2.0;
          let acc = 0;
          for (let i = 0; i < geom.centerline.length - 1; i++) {
            const a = geom.centerline[i];
            const b = geom.centerline[i + 1];
            const seg = distanceBetween(a, b);
            if (seg < 0.05) continue;
            const nx = -(b.y - a.y) / seg;
            const ny = (b.x - a.x) / seg;
            while (acc <= seg) {
              const t = acc / seg;
              const cx = a.x + (b.x - a.x) * t;
              const cy = a.y + (b.y - a.y) * t;
              const pL = worldMetersToScreen({ x: cx + nx * (entity.widthM / 2), y: cy + ny * (entity.widthM / 2) }, viewport);
              const pR = worldMetersToScreen({ x: cx - nx * (entity.widthM / 2), y: cy - ny * (entity.widthM / 2) }, viewport);
              group.add(
                new Konva.Line({
                  points: [pL.x, pL.y, pR.x, pR.y],
                  stroke: entity.style.stroke,
                  strokeWidth: 0.65,
                  opacity: 0.25,
                  listening: false,
                })
              );
              acc += stepM;
            }
            acc -= seg;
          }
        }
        // Directional flow arrows for vehicular roads
        if (isVeh && (entity.showArrows ?? true) && geom.centerline.length >= 2) {
          const midIdx = Math.floor((geom.centerline.length - 1) / 2);
          const a = geom.centerline[midIdx];
          const b = geom.centerline[midIdx + 1];
          const sa = worldMetersToScreen(a, viewport);
          const sb = worldMetersToScreen(b, viewport);
          const dx = sb.x - sa.x;
          const dy = sb.y - sa.y;
          const len = Math.hypot(dx, dy);
          if (len > 16) {
            const ux = dx / len;
            const uy = dy / len;
            const mx = (sa.x + sb.x) / 2;
            const my = (sa.y + sb.y) / 2;
            group.add(
              new Konva.Arrow({
                points: [mx - ux * 12, my - uy * 12, mx + ux * 12, my + uy * 12],
                stroke: '#facc15',
                fill: '#facc15',
                strokeWidth: 1.8,
                pointerLength: 7,
                pointerWidth: 6,
                listening: false,
              })
            );
            if (!entity.oneWay) {
              group.add(
                new Konva.Arrow({
                  points: [mx + ux * 26, my + uy * 26, mx + ux * 6, my + uy * 6],
                  stroke: '#ffffff',
                  fill: '#ffffff',
                  strokeWidth: 1.1,
                  pointerLength: 5,
                  pointerWidth: 4,
                  opacity: 0.72,
                  listening: false,
                })
              );
            }
          }
        }

        group.on('click tap', (evt) => {
          evt.cancelBubble = true;
          handleEntityClick(entity, locked);
        });
        group.on('dragend', () => {
          const dxM = group.x() / pxPerM;
          const dyM = group.y() / pxPerM;
          group.position({ x: 0, y: 0 });
          if (Math.abs(dxM) > 0.01 || Math.abs(dyM) > 0.01) {
            useCadStore.getState().updateEntity(entity.id, {
              points: entity.points.map((p) => ({
                x: roundTo(p.x + dxM, 2),
                y: roundTo(p.y + dyM, 2),
              })),
            });
          }
        });
        layer.add(group);
      } else if (entity.type === 'parking') {
        const bay = computeParkingBay(
          entity.points,
          entity.stallWidthM,
          entity.stallLengthM,
          entity.angleDeg,
          entity.side ?? 'left',
          {
            includeAisle: entity.includeAisle,
            aisleWidthM: entity.aisleWidthM,
            doubleLoaded: entity.doubleLoaded,
            fillGreenery: entity.fillGreenery,
          }
        );
        const group = new Konva.Group({ id: entity.id, draggable });
        const stroke = isSelected ? '#1d4ed8' : entity.style.stroke;

        // Landscape greenery islands filling dead angled wedges & bend pockets
        if (bay.greeneryPolygons.length > 0) {
          for (const gPoly of bay.greeneryPolygons) {
            if (gPoly.length < 3) continue;
            const gFlat: number[] = [];
            let cx = 0;
            let cy = 0;
            for (const pt of gPoly) {
              const sc = worldMetersToScreen(pt, viewport);
              gFlat.push(sc.x, sc.y);
              cx += sc.x;
              cy += sc.y;
            }
            cx /= gPoly.length;
            cy /= gPoly.length;
            group.add(
              new Konva.Line({
                points: gFlat,
                closed: true,
                fill: '#bbf7d0',
                stroke: '#15803d',
                strokeWidth: isSelected ? 1.4 : 1.0,
                dash: [4, 2],
                opacity: 0.9,
              })
            );
            // Tiny planting dot/shrub marker inside larger islands
            if (gPoly.length >= 3 && pxPerM >= 3) {
              group.add(
                new Konva.Circle({
                  x: cx,
                  y: cy,
                  radius: Math.max(2.2, Math.min(5.5, pxPerM * 0.45)),
                  fill: '#4ade80',
                  stroke: '#166534',
                  strokeWidth: 0.8,
                  opacity: 0.85,
                  listening: false,
                })
              );
            }
          }
        }

        // Drive aisle strips & bend connectors between angled stall rows
        for (const aPoly of bay.aislePolygons) {
          if (aPoly.length < 3) continue;
          const aFlat: number[] = [];
          for (const c of aPoly) {
            const sc = worldMetersToScreen(c, viewport);
            aFlat.push(sc.x, sc.y);
          }
          group.add(
            new Konva.Line({
              points: aFlat,
              closed: true,
              fill: '#94a3b8',
              stroke,
              strokeWidth: isSelected ? 1.3 : 0.85,
              opacity: Math.min(0.55, entity.style.opacity * 0.68),
            })
          );
        }
        for (const cl of bay.aisleCenterlines) {
          const c0 = worldMetersToScreen(cl[0], viewport);
          const c1 = worldMetersToScreen(cl[1], viewport);
          group.add(
            new Konva.Line({
              points: [c0.x, c0.y, c1.x, c1.y],
              stroke: '#f8fafc',
              strokeWidth: 1.2,
              dash: [7, 6],
              opacity: 0.9,
              listening: false,
            })
          );
          // Directional arrow in drive aisle for angled one-way layouts
          if (entity.angleDeg !== 90) {
            const mx = (c0.x + c1.x) / 2;
            const my = (c0.y + c1.y) / 2;
            const dx = c1.x - c0.x;
            const dy = c1.y - c0.y;
            const len = Math.hypot(dx, dy);
            if (len > 36) {
              const ux = dx / len;
              const uy = dy / len;
              group.add(
                new Konva.Arrow({
                  points: [mx - ux * 12, my - uy * 12, mx + ux * 12, my + uy * 12],
                  stroke: '#f8fafc',
                  fill: '#f8fafc',
                  strokeWidth: 1.3,
                  pointerLength: 5,
                  pointerWidth: 5,
                  listening: false,
                })
              );
            }
          }
        }

        for (const stall of bay.stalls) {
          const flat: number[] = [];
          for (const c of stall.corners) {
            const sc = worldMetersToScreen(c, viewport);
            flat.push(sc.x, sc.y);
          }
          group.add(
            new Konva.Line({
              points: flat,
              closed: true,
              fill: entity.style.fill,
              stroke,
              strokeWidth: isSelected ? 1.5 : 1.0,
              opacity: entity.style.opacity,
            })
          );
          const sc = worldMetersToScreen(stall.center, viewport);
          group.add(
            new Konva.Text({
              x: sc.x - 10,
              y: sc.y - 4.5,
              width: 20,
              align: 'center',
              text: String(stall.index + 1),
              fontSize: Math.max(7, Math.min(9.5, pxPerM * 0.65)),
              fontFamily: 'IBM Plex Mono, monospace',
              fill: stroke,
              opacity: 0.75,
              listening: false,
            })
          );
        }

        // Stall count & greenery badge at midpoint of drive aisle (or baseline)
        const sA = bay.aisleCenterline
          ? worldMetersToScreen(bay.aisleCenterline[0], viewport)
          : worldMetersToScreen(entity.points[0], viewport);
        const sB = bay.aisleCenterline
          ? worldMetersToScreen(bay.aisleCenterline[1], viewport)
          : worldMetersToScreen(entity.points[1] ?? entity.points[0], viewport);
        const bx = (sA.x + sB.x) / 2;
        const by = (sA.y + sB.y) / 2;
        const greenSuffix =
          bay.greeneryAreaSqM >= 0.5 ? ` · ${bay.greeneryAreaSqM.toFixed(1)}m² green` : '';
        const badgeText = entity.includeAisle
          ? `${bay.stallCount} stalls · ${bay.aisleWidthM.toFixed(1)}m aisle (${entity.angleDeg}°)${greenSuffix}`
          : `${bay.stallCount} stalls (${entity.angleDeg}°)${greenSuffix}`;
        const bw = Math.max(86, badgeText.length * 5.8);
        group.add(
          new Konva.Rect({
            x: bx - bw / 2,
            y: by - 10,
            width: bw,
            height: 18,
            fill: 'rgba(255,255,255,0.94)',
            stroke,
            strokeWidth: 0.9,
            cornerRadius: 3,
            listening: false,
          })
        );
        group.add(
          new Konva.Text({
            x: bx - bw / 2,
            y: by - 5.5,
            width: bw,
            align: 'center',
            text: badgeText,
            fontSize: 9.0,
            fontFamily: 'IBM Plex Mono, monospace',
            fontStyle: '600',
            fill: stroke,
            listening: false,
          })
        );

        group.on('click tap', (evt) => {
          evt.cancelBubble = true;
          handleEntityClick(entity, locked);
        });
        group.on('dragend', () => {
          const dxM = group.x() / pxPerM;
          const dyM = group.y() / pxPerM;
          group.position({ x: 0, y: 0 });
          if (Math.abs(dxM) > 0.01 || Math.abs(dyM) > 0.01) {
            useCadStore.getState().updateEntity(entity.id, {
              points: entity.points.map((pt) => ({
                x: roundTo(pt.x + dxM, 2),
                y: roundTo(pt.y + dyM, 2),
              })),
            });
          }
        });
        layer.add(group);
      } else if (entity.type === 'core') {
        const cScreen = worldMetersToScreen({ x: entity.x, y: entity.y }, viewport);
        const group = new Konva.Group({
          id: entity.id,
          x: cScreen.x,
          y: cScreen.y,
          rotation: entity.rotationDeg,
          opacity: entity.style.opacity,
          draggable,
        });
        populateCoreGroup(group, entity, pxPerM, isSelected, isSketch);
        group.on('click tap', (evt) => {
          evt.cancelBubble = true;
          handleEntityClick(entity, locked);
        });
        group.on('dragend', () => {
          const nextWorld = screenToWorldMeters(
            { x: group.x(), y: group.y() },
            useCadStore.getState().viewport
          );
          useCadStore.getState().updateEntity(entity.id, {
            x: roundTo(nextWorld.x, 2),
            y: roundTo(nextWorld.y, 2),
          });
        });
        layer.add(group);
      } else if (entity.type === 'room-tag') {
        const cScreen = worldMetersToScreen({ x: entity.x, y: entity.y }, viewport);
        const wPx = Math.max(40, entity.widthM * pxPerM);
        const dPx = Math.max(30, entity.depthM * pxPerM);
        const stroke = isSelected ? '#1d4ed8' : entity.style.stroke;
        const group = new Konva.Group({
          id: entity.id,
          x: cScreen.x,
          y: cScreen.y,
          draggable,
        });
        if (entity.showOutline ?? true) {
          group.add(
            new Konva.Rect({
              x: -wPx / 2,
              y: -dPx / 2,
              width: wPx,
              height: dPx,
              fill: entity.style.fill,
              opacity: 0.22,
              stroke,
              strokeWidth: isSelected ? 1.8 : 1.1,
              dash: [5, 4],
            })
          );
        }
        const tagW = Math.max(84, Math.min(148, wPx * 0.92));
        if (!isSketch) {
          group.add(
            new Konva.Rect({
              x: -tagW / 2,
              y: -21,
              width: tagW,
              height: 42,
              fill: theme === 'dark' ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.94)',
              stroke,
              strokeWidth: isSelected ? 1.5 : 0.9,
              cornerRadius: 3,
            })
          );
        }
        const tagTitle = formatDraftingText(entity.roomName, isSketch);
        group.add(
          new Konva.Text({
            x: -tagW / 2 + 4,
            y: isSketch ? -20 : -16,
            width: tagW - 8,
            align: 'center',
            text: tagTitle,
            fontSize: isSketch ? 11.5 : 9.6,
            fontFamily: isSketch ? SKETCH_FONT_FAMILY : 'Plus Jakarta Sans, sans-serif',
            fontStyle: isSketch ? '700' : '600',
            fill: isSketch ? sketchInk : stroke,
            listening: false,
          })
        );
        group.add(
          new Konva.Text({
            x: -tagW / 2 + 4,
            y: isSketch ? -4 : -3,
            width: tagW - 8,
            align: 'center',
            text: `${entity.widthM.toFixed(1)}×${entity.depthM.toFixed(1)}m\n${(entity.widthM * entity.depthM).toFixed(2)} m²`,
            fontSize: 8.6,
            fontFamily: 'IBM Plex Mono, monospace',
            lineHeight: 1.25,
            fill: theme === 'dark' ? '#cbd5e1' : '#475569',
            listening: false,
          })
        );
        group.on('click tap', (evt) => {
          evt.cancelBubble = true;
          handleEntityClick(entity, locked);
        });
        group.on('dragend', () => {
          const nextWorld = screenToWorldMeters(
            { x: group.x(), y: group.y() },
            useCadStore.getState().viewport
          );
          useCadStore.getState().updateEntity(entity.id, {
            x: roundTo(nextWorld.x, 2),
            y: roundTo(nextWorld.y, 2),
          });
        });
        layer.add(group);
      } else if (entity.type === 'contour' && entity.points.length >= 2) {
        const flat: number[] = [];
        for (const p of entity.points) {
          const sp = worldMetersToScreen(p, viewport);
          flat.push(sp.x, sp.y);
        }
        const strokeCol = isSelected
          ? '#1d4ed8'
          : entity.style.stroke || (entity.isMajor ? '#78350f' : '#b45309');
        const line = new Konva.Line({
          points: flat,
          tension: 0.45,
          stroke: strokeCol,
          strokeWidth: isSelected ? 3 : entity.isMajor ? 2.4 : 1.4,
          dash: entity.style.dashed ? [7, 4] : undefined,
          opacity: entity.style.opacity,
          lineCap: 'round',
          hitStrokeWidth: 12,
        });
        line.on('click tap', (evt) => {
          evt.cancelBubble = true;
          handleEntityClick(entity, locked);
        });
        layer.add(line);

        if (entity.showLabel !== false) {
          const mid = computeContourMidpointAndTangent(entity.points);
          const midS = worldMetersToScreen(mid.point, viewport);
          const labelTxt = formatElevationLabel(entity.elevationM);
          const pillW = Math.max(38, labelTxt.length * 6.5 + 8);
          const pillGroup = new Konva.Group({
            x: midS.x,
            y: midS.y,
            rotation: mid.angleDeg,
            listening: false,
          });
          pillGroup.add(
            new Konva.Rect({
              x: -pillW / 2,
              y: -8,
              width: pillW,
              height: 16,
              fill: theme === 'dark' ? '#0f172a' : '#fffbeb',
              stroke: strokeCol,
              strokeWidth: 0.85,
              cornerRadius: 3,
              opacity: 0.96,
            })
          );
          pillGroup.add(
            new Konva.Text({
              x: -pillW / 2,
              y: -4.5,
              width: pillW,
              align: 'center',
              text: labelTxt,
              fontSize: 9.2,
              fontStyle: entity.isMajor ? 'bold' : 'normal',
              fontFamily: isSketch ? SKETCH_FONT_FAMILY : 'IBM Plex Mono, monospace',
              fill: theme === 'dark' ? '#fde68a' : strokeCol,
            })
          );
          layer.add(pillGroup);
        }
      }
    }

    // Automatic downhill slope % arrows between adjacent contour lines on the active level
    const visibleContours = entities.filter(
      (e): e is ContourEntity =>
        e.type === 'contour' &&
        e.levelId === activeLevelId &&
        Boolean(layerMap.get(e.layerId)?.visible)
    );
    const slopeVectors = computeSlopeVectorsBetweenContours(visibleContours);
    for (const sv of slopeVectors) {
      const sFrom = worldMetersToScreen(sv.from, viewport);
      const sTo = worldMetersToScreen(sv.to, viewport);
      const distPx = Math.hypot(sTo.x - sFrom.x, sTo.y - sFrom.y);
      if (distPx < 22) continue;
      // Shorten ends slightly so arrow sits cleanly between elevation pills
      const ux = (sTo.x - sFrom.x) / distPx;
      const uy = (sTo.y - sFrom.y) / distPx;
      const pad = Math.min(18, distPx * 0.2);
      const x1 = sFrom.x + ux * pad;
      const y1 = sFrom.y + uy * pad;
      const x2 = sTo.x - ux * pad;
      const y2 = sTo.y - uy * pad;
      layer.add(
        new Konva.Arrow({
          points: [x1, y1, x2, y2],
          stroke: '#92400e',
          fill: '#92400e',
          strokeWidth: 1.5,
          pointerLength: 7,
          pointerWidth: 6,
          opacity: 0.85,
          listening: false,
        })
      );
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const slopeText = `${sv.slopePercent.toFixed(1)}% ↓`;
      const sw = Math.max(44, slopeText.length * 6.2 + 8);
      layer.add(
        new Konva.Rect({
          x: mx - sw / 2,
          y: my - 8,
          width: sw,
          height: 16,
          fill: theme === 'dark' ? '#1e293b' : '#ffffff',
          stroke: '#b45309',
          strokeWidth: 0.85,
          cornerRadius: 8,
          opacity: 0.94,
          listening: false,
        })
      );
      layer.add(
        new Konva.Text({
          x: mx - sw / 2,
          y: my - 4.5,
          width: sw,
          align: 'center',
          text: slopeText,
          fontSize: 9,
          fontStyle: 'bold',
          fontFamily: 'IBM Plex Mono, monospace',
          fill: theme === 'dark' ? '#fbbf24' : '#92400e',
          listening: false,
        })
      );
    }

    layer.batchDraw();
  }, [
    entities,
    layers,
    selectedId,
    activeMode,
    activeTool,
    viewport,
    activeLevelId,
    levels,
    onionSkinEnabled,
    onConnectorSourceLabelChange,
    drawingStyle,
    theme,
    fontReadyTick,
  ]);

  // Render Overlay Layer: Guides, Edit Handles, Rotation Knob, Rubber-Bands, Site Boundary Lengths, Calibration Ruler
  const drawOverlay = useCallback(() => {
    const layer = overlayLayerRef.current;
    if (!layer) return;
    layer.destroyChildren();

    const state = useCadStore.getState();
    const vp = state.viewport;
    const pxPerM = BASE_STAGE_PX_PER_METER * vp.zoom;

    // 0. Smart Alignment Guides while dragging
    for (const guide of alignmentGuidesRef.current) {
      const p0 =
        guide.axis === 'x'
          ? worldMetersToScreen({ x: guide.value, y: guide.from }, vp)
          : worldMetersToScreen({ x: guide.from, y: guide.value }, vp);
      const p1 =
        guide.axis === 'x'
          ? worldMetersToScreen({ x: guide.value, y: guide.to }, vp)
          : worldMetersToScreen({ x: guide.to, y: guide.value }, vp);
      layer.add(
        new Konva.Line({
          points: [p0.x, p0.y, p1.x, p1.y],
          stroke: guide.kind === 'center' ? '#1d4ed8' : '#0284c7',
          strokeWidth: 1,
          dash: [4, 4],
          opacity: 0.85,
          listening: false,
        })
      );
    }

    // 1. Selected Entity Handles
    if (state.activeTool === 'select' && state.selectedId) {
      const sel = state.entities.find((e) => e.id === state.selectedId);
      const lCfg = sel ? state.layers.find((l) => l.id === sel.layerId) : null;
      const isCrossModeParkingSel =
        sel?.type === 'parking' &&
        (sel.layerId === 'zoning' || sel.layerId === 'schematic') &&
        ((state.activeMode === 'zoning' &&
          Boolean(state.layers.find((l) => l.id === 'zoning')?.visible)) ||
          (state.activeMode === 'schematic' &&
            Boolean(state.layers.find((l) => l.id === 'schematic')?.visible)));
      if (sel && (lCfg?.visible || isCrossModeParkingSel) && !sel.locked && !lCfg?.locked) {
        if (
          sel.type === 'bubble' &&
          sel.shape !== 'rounded-rect' &&
          sel.shape !== 'polygon'
        ) {
          const handleWorld = { x: sel.x + sel.radius, y: sel.y };
          const hs = worldMetersToScreen(handleWorld, vp);
          const cs = worldMetersToScreen({ x: sel.x, y: sel.y }, vp);

          const guideLine = new Konva.Line({
            points: [cs.x, cs.y, hs.x, hs.y],
            stroke: '#1d4ed8',
            strokeWidth: 1,
            dash: [4, 3],
            listening: false,
          });
          const previewRing = new Konva.Circle({
            x: cs.x,
            y: cs.y,
            radius: Math.max(4, sel.radius * pxPerM),
            stroke: '#1d4ed8',
            strokeWidth: 1.5,
            dash: [5, 4],
            visible: false,
            listening: false,
          });
          const previewText = new Konva.Text({
            x: hs.x + 10,
            y: hs.y - 10,
            text: '',
            fontSize: 10.5,
            fontFamily: 'IBM Plex Mono, monospace',
            fill: '#1d4ed8',
            visible: false,
            listening: false,
          });
          const knob = new Konva.Circle({
            x: hs.x,
            y: hs.y,
            radius: 6,
            fill: '#ffffff',
            stroke: '#1d4ed8',
            strokeWidth: 2,
            draggable: true,
          });
          knob.on('dragmove', () => {
            const p = screenToWorldMeters(
              { x: knob.x(), y: knob.y() },
              useCadStore.getState().viewport
            );
            const rM = Math.max(
              0.4,
              roundTo(distanceBetween({ x: sel.x, y: sel.y }, p), 2)
            );
            const drawnA = Math.PI * rM * rM;
            const tgtStr =
              sel.targetAreaSqM !== undefined
                ? ` / tgt ${sel.targetAreaSqM.toFixed(0)} m²`
                : '';
            guideLine.points([cs.x, cs.y, knob.x(), knob.y()]);
            previewRing.radius(rM * pxPerM).visible(true);
            previewText
              .position({ x: knob.x() + 10, y: knob.y() - 10 })
              .text(`r=${rM.toFixed(2)}m · ${drawnA.toFixed(1)} m²${tgtStr}`)
              .visible(true);
            layer.batchDraw();
          });
          knob.on('dragend', () => {
            const p = screenToWorldMeters(
              { x: knob.x(), y: knob.y() },
              useCadStore.getState().viewport
            );
            const newRadius = Math.max(
              0.4,
              roundTo(distanceBetween({ x: sel.x, y: sel.y }, p), 2)
            );
            useCadStore.getState().updateEntity(sel.id, { radius: newRadius });
          });
          layer.add(guideLine, previewRing, previewText, knob);
        } else if (sel.type === 'bubble' && sel.shape === 'rounded-rect') {
          const halfW = (sel.widthM ?? sel.radius * 2.2) / 2;
          const halfH = (sel.heightM ?? sel.radius * 1.6) / 2;
          const cornerScreen = worldMetersToScreen(
            { x: sel.x + halfW, y: sel.y + halfH },
            vp
          );
          const centerScreen = worldMetersToScreen({ x: sel.x, y: sel.y }, vp);
          const previewBox = new Konva.Rect({
            x: centerScreen.x - halfW * pxPerM,
            y: centerScreen.y - halfH * pxPerM,
            width: halfW * 2 * pxPerM,
            height: halfH * 2 * pxPerM,
            stroke: '#1d4ed8',
            strokeWidth: 1.5,
            dash: [5, 4],
            visible: false,
            listening: false,
          });
          const previewText = new Konva.Text({
            x: cornerScreen.x + 10,
            y: cornerScreen.y + 4,
            text: '',
            fontSize: 10.5,
            fontFamily: 'IBM Plex Mono, monospace',
            fill: '#1d4ed8',
            visible: false,
            listening: false,
          });
          const knob = new Konva.Rect({
            x: cornerScreen.x - 5,
            y: cornerScreen.y - 5,
            width: 10,
            height: 10,
            fill: '#ffffff',
            stroke: '#1d4ed8',
            strokeWidth: 2,
            draggable: true,
          });
          knob.on('dragmove', () => {
            const p = screenToWorldMeters(
              { x: knob.x() + 5, y: knob.y() + 5 },
              useCadStore.getState().viewport
            );
            const wM = Math.max(1.0, roundTo(Math.abs(p.x - sel.x) * 2, 2));
            const hM = Math.max(1.0, roundTo(Math.abs(p.y - sel.y) * 2, 2));
            previewBox
              .position({
                x: centerScreen.x - (wM * pxPerM) / 2,
                y: centerScreen.y - (hM * pxPerM) / 2,
              })
              .size({ width: wM * pxPerM, height: hM * pxPerM })
              .visible(true);
            const tgtStr =
              sel.targetAreaSqM !== undefined
                ? ` / tgt ${sel.targetAreaSqM.toFixed(0)} m²`
                : '';
            previewText
              .position({ x: knob.x() + 12, y: knob.y() + 2 })
              .text(`${wM.toFixed(1)}×${hM.toFixed(1)}m · ${(wM * hM).toFixed(1)} m²${tgtStr}`)
              .visible(true);
            layer.batchDraw();
          });
          knob.on('dragend', () => {
            const p = screenToWorldMeters(
              { x: knob.x() + 5, y: knob.y() + 5 },
              useCadStore.getState().viewport
            );
            const wM = Math.max(1.0, roundTo(Math.abs(p.x - sel.x) * 2, 2));
            const hM = Math.max(1.0, roundTo(Math.abs(p.y - sel.y) * 2, 2));
            useCadStore.getState().updateEntity(sel.id, {
              widthM: wM,
              heightM: hM,
              radius: roundTo(Math.sqrt((wM * hM) / Math.PI), 2),
            });
          });
          layer.add(previewBox, previewText, knob);
        } else if (sel.type === 'stamp') {
          const cs = worldMetersToScreen({ x: sel.x, y: sel.y }, vp);
          const distPx =
            Math.max(22, STAMP_BASE_RADIUS_M * sel.scale * pxPerM) + 22;
          const rad = ((sel.rotationDeg - 90) * Math.PI) / 180;
          const hx = cs.x + Math.cos(rad) * distPx;
          const hy = cs.y + Math.sin(rad) * distPx;
          const rotLine = new Konva.Line({
            points: [cs.x, cs.y, hx, hy],
            stroke: '#1d4ed8',
            strokeWidth: 1,
            dash: [3, 3],
            listening: false,
          });
          const rotText = new Konva.Text({
            x: hx + 10,
            y: hy - 8,
            text: `${Math.round(sel.rotationDeg)}°`,
            fontSize: 10,
            fontFamily: 'IBM Plex Mono, monospace',
            fill: '#1d4ed8',
            listening: false,
          });
          const rotKnob = new Konva.Circle({
            x: hx,
            y: hy,
            radius: 5.5,
            fill: '#ffffff',
            stroke: '#1d4ed8',
            strokeWidth: 2,
            draggable: true,
          });
          rotKnob.on('dragmove', () => {
            const dx = rotKnob.x() - cs.x;
            const dy = rotKnob.y() - cs.y;
            const deg = ((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360;
            rotLine.points([cs.x, cs.y, rotKnob.x(), rotKnob.y()]);
            rotText
              .position({ x: rotKnob.x() + 10, y: rotKnob.y() - 8 })
              .text(`${Math.round(deg)}°`);
            layer.batchDraw();
          });
          rotKnob.on('dragend', () => {
            const dx = rotKnob.x() - cs.x;
            const dy = rotKnob.y() - cs.y;
            const deg = Math.round(
              ((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360
            );
            useCadStore.getState().updateEntity(sel.id, { rotationDeg: deg });
          });
          layer.add(rotLine, rotText, rotKnob);
        } else if (
          sel.type === 'zone' ||
          (sel.type === 'bubble' &&
            sel.shape === 'polygon' &&
            sel.points &&
            sel.points.length >= 3)
        ) {
          const polyPoints = sel.points!;
          const edges = computePolygonEdgesAndAngles(polyPoints);
          // Live edge length pill + midpoint `+` handle to insert vertices
          edges.forEach((edge, idx) => {
            const s0 = worldMetersToScreen(edge.start, vp);
            const s1 = worldMetersToScreen(edge.end, vp);
            const midS = worldMetersToScreen(edge.midpoint, vp);

            // Live length pill slightly offset outward
            const lx = midS.x + edge.outwardNormal.x * 20;
            const ly = midS.y + edge.outwardNormal.y * 20;
            layer.add(
              new Konva.Rect({
                x: lx - 24,
                y: ly - 8,
                width: 48,
                height: 16,
                fill: '#1e3a8a',
                cornerRadius: 2,
                listening: false,
              })
            );
            layer.add(
              new Konva.Text({
                x: lx - 24,
                y: ly - 4.5,
                width: 48,
                align: 'center',
                text: `${edge.lengthM.toFixed(1)}m`,
                fontSize: 9,
                fontFamily: 'IBM Plex Mono, monospace',
                fill: '#ffffff',
                listening: false,
              })
            );

            // Midpoint `+` handle to insert a new vertex
            const addBtn = new Konva.Circle({
              x: midS.x,
              y: midS.y,
              radius: 6,
              fill: '#eff6ff',
              stroke: '#1d4ed8',
              strokeWidth: 1.5,
            });
            addBtn.on('click tap', (evt) => {
              evt.cancelBubble = true;
              const nextPts = [...polyPoints];
              nextPts.splice(idx + 1, 0, {
                x: roundTo(edge.midpoint.x, 2),
                y: roundTo(edge.midpoint.y, 2),
              });
              useCadStore.getState().updateEntity(sel.id, { points: nextPts });
            });
            layer.add(addBtn);
            layer.add(
              new Konva.Text({
                x: midS.x - 4,
                y: midS.y - 5.5,
                width: 8,
                align: 'center',
                text: '+',
                fontSize: 11,
                fontStyle: '700',
                fill: '#1d4ed8',
                listening: false,
              })
            );

            // Interior corner angle label near start vertex
            const prev = polyPoints[(idx - 1 + polyPoints.length) % polyPoints.length];
            const vInX = (prev.x - edge.start.x) + (edge.end.x - edge.start.x);
            const vInY = (prev.y - edge.start.y) + (edge.end.y - edge.start.y);
            const vLen = Math.hypot(vInX, vInY) || 1;
            const ax = s0.x - (vInX / vLen) * 18;
            const ay = s0.y - (vInY / vLen) * 18;
            void s1;
            layer.add(
              new Konva.Text({
                x: ax - 18,
                y: ay - 5,
                width: 36,
                align: 'center',
                text: `${edge.interiorAngleAtStartDeg.toFixed(0)}°`,
                fontSize: 8.5,
                fontFamily: 'IBM Plex Mono, monospace',
                fontStyle: '600',
                fill: '#0f172a',
                listening: false,
              })
            );
          });

          // Draggable corner vertex handles (Alt+Click or DblClick deletes if > 3 pts)
          polyPoints.forEach((pt, idx) => {
            const sp = worldMetersToScreen(pt, vp);
            const knob = new Konva.Rect({
              x: sp.x - 5.5,
              y: sp.y - 5.5,
              width: 11,
              height: 11,
              fill: '#ffffff',
              stroke: '#1d4ed8',
              strokeWidth: 2,
              draggable: true,
            });
            knob.on('click', (evt) => {
              if (evt.evt.altKey && polyPoints.length > 3) {
                evt.cancelBubble = true;
                useCadStore.getState().updateEntity(sel.id, {
                  points: polyPoints.filter((_, i) => i !== idx),
                });
              }
            });
            knob.on('dblclick', (evt) => {
              if (polyPoints.length > 3) {
                evt.cancelBubble = true;
                useCadStore.getState().updateEntity(sel.id, {
                  points: polyPoints.filter((_, i) => i !== idx),
                });
              }
            });
            knob.on('dragmove', () => {
              if (sel.type !== 'bubble' || sel.shape !== 'polygon') return;
              const curState = useCadStore.getState();
              const curVp = curState.viewport;
              const p = screenToWorldMeters(
                { x: knob.x() + 5.5, y: knob.y() + 5.5 },
                curVp
              );
              const nextPts = polyPoints.map((orig, i) =>
                i === idx ? { x: roundTo(p.x, 2), y: roundTo(p.y, 2) } : orig
              );
              const nextCenter = calculatePolygonCentroid(nextPts);
              const nextBubble: BubbleEntity = {
                ...sel,
                x: nextCenter.x,
                y: nextCenter.y,
                points: nextPts,
              };
              const vLayer = vectorLayerRef.current;
              if (vLayer) {
                const bubbleGroup = vLayer.findOne<Konva.Group>(`#${sel.id}`);
                const polyLine = bubbleGroup?.findOne<Konva.Line>('Line');
                if (bubbleGroup && polyLine) {
                  const localFlat: number[] = [];
                  for (const ptItem of nextPts) {
                    const spt = worldMetersToScreen(ptItem, curVp);
                    localFlat.push(spt.x - bubbleGroup.x(), spt.y - bubbleGroup.y());
                  }
                  polyLine.points(localFlat);
                }
                const curIsSketch = curState.drawingStyle === 'sketch';
                const curInk = curState.theme === 'dark' ? SKETCH_INK_DARK : SKETCH_INK_LIGHT;
                for (const en of curState.entities) {
                  if (en.type !== 'connector') continue;
                  if (en.sourceId !== sel.id && en.targetId !== sel.id) continue;
                  const cGroup = vLayer.findOne<Konva.Group>(`#${en.id}`);
                  if (!cGroup) continue;
                  const src =
                    en.sourceId === sel.id
                      ? nextBubble
                      : curState.entities.find((item) => item.id === en.sourceId);
                  const tgt =
                    en.targetId === sel.id
                      ? nextBubble
                      : curState.entities.find((item) => item.id === en.targetId);
                  if (!src || !tgt) continue;
                  const cSrc = getEntityCenter(src);
                  const cTgt = getEntityCenter(tgt);
                  const useEdge =
                    en.anchorMode === 'edge' ||
                    Boolean(en.sourceAnchor) ||
                    Boolean(en.targetAnchor);
                  const p0 =
                    en.anchorMode === 'center'
                      ? cSrc
                      : useEdge
                        ? resolveEntityAnchorPoint(src, en.sourceAnchor, cTgt)
                        : getEntityPerimeterPoint(src, cTgt);
                  const p1 =
                    en.anchorMode === 'center'
                      ? cTgt
                      : useEdge
                        ? resolveEntityAnchorPoint(tgt, en.targetAnchor, cSrc)
                        : getEntityPerimeterPoint(tgt, cSrc);
                  cGroup.destroyChildren();
                  drawConnectorShape(
                    cGroup,
                    worldMetersToScreen(p0, curVp),
                    worldMetersToScreen(p1, curVp),
                    en,
                    en.id === curState.selectedId,
                    curIsSketch,
                    curInk
                  );
                }
                vLayer.batchDraw();
              }
            });
            knob.on('dragend', () => {
              const p = screenToWorldMeters(
                { x: knob.x() + 5.5, y: knob.y() + 5.5 },
                useCadStore.getState().viewport
              );
              const nextPts = polyPoints.map((orig, i) =>
                i === idx ? { x: roundTo(p.x, 2), y: roundTo(p.y, 2) } : orig
              );
              useCadStore.getState().updateEntity(sel.id, { points: nextPts });
            });
            layer.add(knob);
          });
        } else if (sel.type === 'path') {
          const isVeh = sel.pathKind === 'vehicular';
          const pillFill = isVeh ? '#1e3a8a' : '#44403c';
          const accent = isVeh ? '#1d4ed8' : '#57534e';
          const midBg = isVeh ? '#eff6ff' : '#f5f5f4';
          const segments = computePolylineSegmentsAndAngles(sel.points);

          // Live dashed control centerline (visible even when curved fillets are on)
          const controlFlat: number[] = [];
          for (const p of sel.points) {
            const sp = worldMetersToScreen(p, vp);
            controlFlat.push(sp.x, sp.y);
          }
          const controlLine = new Konva.Line({
            points: controlFlat,
            stroke: accent,
            strokeWidth: 1.5,
            dash: [5, 4],
            opacity: 0.85,
            listening: false,
          });
          layer.add(controlLine);

          // Live segment length pills, midpoint `+` insert handles, and corner bend angles
          const lengthPills: Array<{ rect: Konva.Rect; text: Konva.Text }> = [];
          const addButtons: Array<{ btn: Konva.Circle; plus: Konva.Text }> = [];
          const angleLabels: Array<{ idx: number; text: Konva.Text }> = [];

          segments.forEach((seg, idx) => {
            const midS = worldMetersToScreen(seg.midpoint, vp);
            const lx = midS.x + seg.normal.x * 22;
            const ly = midS.y + seg.normal.y * 22;
            const rect = new Konva.Rect({
              x: lx - 24,
              y: ly - 8,
              width: 48,
              height: 16,
              fill: pillFill,
              cornerRadius: 2,
              listening: false,
            });
            const text = new Konva.Text({
              x: lx - 24,
              y: ly - 4.5,
              width: 48,
              align: 'center',
              text: `${seg.lengthM.toFixed(1)}m`,
              fontSize: 9,
              fontFamily: 'IBM Plex Mono, monospace',
              fill: '#ffffff',
              listening: false,
            });
            lengthPills.push({ rect, text });
            layer.add(rect, text);

            // Midpoint `+` handle to insert a new bend/vertex
            const addBtn = new Konva.Circle({
              x: midS.x,
              y: midS.y,
              radius: 6.5,
              fill: midBg,
              stroke: accent,
              strokeWidth: 1.5,
            });
            const plus = new Konva.Text({
              x: midS.x - 4,
              y: midS.y - 5.5,
              width: 8,
              align: 'center',
              text: '+',
              fontSize: 11,
              fontStyle: '700',
              fill: accent,
              listening: false,
            });
            addBtn.on('mouseenter', () => {
              const stageEl = stageRef.current?.container();
              if (stageEl) stageEl.style.cursor = 'copy';
            });
            addBtn.on('mouseleave', () => {
              const stageEl = stageRef.current?.container();
              if (stageEl) stageEl.style.cursor = 'default';
            });
            addBtn.on('click tap', (evt) => {
              evt.cancelBubble = true;
              const nextPts = [...sel.points];
              nextPts.splice(idx + 1, 0, {
                x: roundTo(seg.midpoint.x, 2),
                y: roundTo(seg.midpoint.y, 2),
              });
              useCadStore.getState().updateEntity(sel.id, { points: nextPts });
            });
            addButtons.push({ btn: addBtn, plus });
            layer.add(addBtn, plus);

            // Corner bend angle at intermediate start vertex
            if (seg.cornerAngleAtStartDeg !== null && idx > 0) {
              const prev = sel.points[idx - 1];
              const s0 = worldMetersToScreen(seg.start, vp);
              const vInX = (prev.x - seg.start.x) + (seg.end.x - seg.start.x);
              const vInY = (prev.y - seg.start.y) + (seg.end.y - seg.start.y);
              const vLen = Math.hypot(vInX, vInY) || 1;
              const ax = s0.x + (vInX / vLen) * 20;
              const ay = s0.y + (vInY / vLen) * 20;
              const angText = new Konva.Text({
                x: ax - 18,
                y: ay - 5,
                width: 36,
                align: 'center',
                text: `${seg.cornerAngleAtStartDeg.toFixed(0)}°`,
                fontSize: 8.5,
                fontFamily: 'IBM Plex Mono, monospace',
                fontStyle: '600',
                fill: isVeh ? '#0f172a' : '#292524',
                listening: false,
              });
              angleLabels.push({ idx, text: angText });
              layer.add(angText);
            }
          });

          const livePts = sel.points.map((p) => ({ ...p }));
          const syncLiveOverlay = () => {
            const curVp = useCadStore.getState().viewport;
            const flat: number[] = [];
            for (const p of livePts) {
              const sp = worldMetersToScreen(p, curVp);
              flat.push(sp.x, sp.y);
            }
            controlLine.points(flat);
            const liveSegs = computePolylineSegmentsAndAngles(livePts);
            liveSegs.forEach((seg, i) => {
              const midS = worldMetersToScreen(seg.midpoint, curVp);
              const lx = midS.x + seg.normal.x * 22;
              const ly = midS.y + seg.normal.y * 22;
              const pill = lengthPills[i];
              if (pill) {
                pill.rect.position({ x: lx - 24, y: ly - 8 });
                pill.text
                  .position({ x: lx - 24, y: ly - 4.5 })
                  .text(`${seg.lengthM.toFixed(1)}m`);
              }
              const ab = addButtons[i];
              if (ab) {
                ab.btn.position({ x: midS.x, y: midS.y });
                ab.plus.position({ x: midS.x - 4, y: midS.y - 5.5 });
              }
            });
            angleLabels.forEach(({ idx, text }) => {
              const seg = liveSegs[idx];
              if (!seg || seg.cornerAngleAtStartDeg === null) return;
              const prev = livePts[idx - 1];
              const s0 = worldMetersToScreen(seg.start, curVp);
              const vInX = (prev.x - seg.start.x) + (seg.end.x - seg.start.x);
              const vInY = (prev.y - seg.start.y) + (seg.end.y - seg.start.y);
              const vLen = Math.hypot(vInX, vInY) || 1;
              text
                .position({
                  x: s0.x + (vInX / vLen) * 20 - 18,
                  y: s0.y + (vInY / vLen) * 20 - 5,
                })
                .text(`${seg.cornerAngleAtStartDeg.toFixed(0)}°`);
            });
            layer.batchDraw();
          };

          // Draggable vertex handles (Alt+Click or Double-Click deletes if > 2 pts)
          sel.points.forEach((pt, idx) => {
            const sp = worldMetersToScreen(pt, vp);
            const isEndpoint = idx === 0 || idx === sel.points.length - 1;
            const knob = new Konva.Rect({
              x: sp.x - 5.5,
              y: sp.y - 5.5,
              width: 11,
              height: 11,
              fill: isEndpoint ? (isVeh ? '#dbeafe' : '#e7e5e4') : '#ffffff',
              stroke: accent,
              strokeWidth: 2,
              draggable: true,
            });
            knob.on('mouseenter', () => {
              const stageEl = stageRef.current?.container();
              if (stageEl) stageEl.style.cursor = 'move';
            });
            knob.on('mouseleave', () => {
              const stageEl = stageRef.current?.container();
              if (stageEl) stageEl.style.cursor = 'default';
            });
            knob.on('click', (evt) => {
              if (evt.evt.altKey && sel.points.length > 2) {
                evt.cancelBubble = true;
                useCadStore.getState().updateEntity(sel.id, {
                  points: sel.points.filter((_, i) => i !== idx),
                });
              }
            });
            knob.on('dblclick', (evt) => {
              if (sel.points.length > 2) {
                evt.cancelBubble = true;
                useCadStore.getState().updateEntity(sel.id, {
                  points: sel.points.filter((_, i) => i !== idx),
                });
              }
            });
            knob.on('dragmove', () => {
              const p = screenToWorldMeters(
                { x: knob.x() + 5.5, y: knob.y() + 5.5 },
                useCadStore.getState().viewport
              );
              livePts[idx] = { x: roundTo(p.x, 2), y: roundTo(p.y, 2) };
              syncLiveOverlay();
            });
            knob.on('dragend', () => {
              const p = screenToWorldMeters(
                { x: knob.x() + 5.5, y: knob.y() + 5.5 },
                useCadStore.getState().viewport
              );
              const nextPts = sel.points.map((orig, i) =>
                i === idx ? { x: roundTo(p.x, 2), y: roundTo(p.y, 2) } : orig
              );
              useCadStore.getState().updateEntity(sel.id, { points: nextPts });
            });
            layer.add(knob);
          });
        } else if (sel.type === 'wall' || sel.type === 'contour') {
          sel.points.forEach((pt, idx) => {
            const sp = worldMetersToScreen(pt, vp);
            const knob = new Konva.Rect({
              x: sp.x - 5,
              y: sp.y - 5,
              width: 10,
              height: 10,
              fill: '#ffffff',
              stroke: '#1d4ed8',
              strokeWidth: 2,
              draggable: true,
            });
            knob.on('dragend', () => {
              const p = screenToWorldMeters(
                { x: knob.x() + 5, y: knob.y() + 5 },
                useCadStore.getState().viewport
              );
              const nextPts = sel.points.map((orig, i) =>
                i === idx ? { x: roundTo(p.x, 2), y: roundTo(p.y, 2) } : orig
              );
              useCadStore.getState().updateEntity(sel.id, { points: nextPts });
            });
            layer.add(knob);
          });
        } else if (sel.type === 'parking') {
          const segments = computePolylineSegmentsAndAngles(sel.points);
          const accent = '#1d4ed8';
          const controlFlat: number[] = [];
          for (const p of sel.points) {
            const sp = worldMetersToScreen(p, vp);
            controlFlat.push(sp.x, sp.y);
          }
          const controlLine = new Konva.Line({
            points: controlFlat,
            stroke: accent,
            strokeWidth: 1.6,
            dash: [6, 4],
            opacity: 0.9,
            listening: false,
          });
          layer.add(controlLine);

          const lengthPills: Array<{ rect: Konva.Rect; text: Konva.Text }> = [];
          const addButtons: Array<{ btn: Konva.Circle; plus: Konva.Text }> = [];
          const angleLabels: Array<{ idx: number; text: Konva.Text }> = [];

          segments.forEach((seg, idx) => {
            const midS = worldMetersToScreen(seg.midpoint, vp);
            const lx = midS.x + seg.normal.x * 22;
            const ly = midS.y + seg.normal.y * 22;
            const rect = new Konva.Rect({
              x: lx - 24,
              y: ly - 8,
              width: 48,
              height: 16,
              fill: '#1e3a8a',
              cornerRadius: 2,
              listening: false,
            });
            const text = new Konva.Text({
              x: lx - 24,
              y: ly - 4.5,
              width: 48,
              align: 'center',
              text: `${seg.lengthM.toFixed(1)}m`,
              fontSize: 9,
              fontFamily: 'IBM Plex Mono, monospace',
              fill: '#ffffff',
              listening: false,
            });
            lengthPills.push({ rect, text });
            layer.add(rect, text);

            // Midpoint `+` handle to bend parking along an irregular boundary
            const addBtn = new Konva.Circle({
              x: midS.x,
              y: midS.y,
              radius: 6.5,
              fill: '#eff6ff',
              stroke: accent,
              strokeWidth: 1.5,
            });
            const plus = new Konva.Text({
              x: midS.x - 4,
              y: midS.y - 5.5,
              width: 8,
              align: 'center',
              text: '+',
              fontSize: 11,
              fontStyle: '700',
              fill: accent,
              listening: false,
            });
            addBtn.on('mouseenter', () => {
              const stageEl = stageRef.current?.container();
              if (stageEl) stageEl.style.cursor = 'copy';
            });
            addBtn.on('mouseleave', () => {
              const stageEl = stageRef.current?.container();
              if (stageEl) stageEl.style.cursor = 'default';
            });
            addBtn.on('click tap', (evt) => {
              evt.cancelBubble = true;
              const nextPts = [...sel.points];
              nextPts.splice(idx + 1, 0, {
                x: roundTo(seg.midpoint.x, 2),
                y: roundTo(seg.midpoint.y, 2),
              });
              useCadStore.getState().updateEntity(sel.id, { points: nextPts });
            });
            addButtons.push({ btn: addBtn, plus });
            layer.add(addBtn, plus);

            if (seg.cornerAngleAtStartDeg !== null && idx > 0) {
              const prev = sel.points[idx - 1];
              const s0 = worldMetersToScreen(seg.start, vp);
              const vInX = prev.x - seg.start.x + (seg.end.x - seg.start.x);
              const vInY = prev.y - seg.start.y + (seg.end.y - seg.start.y);
              const vLen = Math.hypot(vInX, vInY) || 1;
              const ax = s0.x + (vInX / vLen) * 20;
              const ay = s0.y + (vInY / vLen) * 20;
              const angText = new Konva.Text({
                x: ax - 18,
                y: ay - 5,
                width: 36,
                align: 'center',
                text: `${seg.cornerAngleAtStartDeg.toFixed(0)}°`,
                fontSize: 8.5,
                fontFamily: 'IBM Plex Mono, monospace',
                fontStyle: '600',
                fill: '#1e3a8a',
                listening: false,
              });
              angleLabels.push({ idx, text: angText });
              layer.add(angText);
            }
          });

          const livePts = sel.points.map((p) => ({ ...p }));
          const syncLiveOverlay = () => {
            const curVp = useCadStore.getState().viewport;
            const flat: number[] = [];
            for (const p of livePts) {
              const sp = worldMetersToScreen(p, curVp);
              flat.push(sp.x, sp.y);
            }
            controlLine.points(flat);
            const liveSegs = computePolylineSegmentsAndAngles(livePts);
            liveSegs.forEach((seg, i) => {
              const midS = worldMetersToScreen(seg.midpoint, curVp);
              const lx = midS.x + seg.normal.x * 22;
              const ly = midS.y + seg.normal.y * 22;
              const pill = lengthPills[i];
              if (pill) {
                pill.rect.position({ x: lx - 24, y: ly - 8 });
                pill.text
                  .position({ x: lx - 24, y: ly - 4.5 })
                  .text(`${seg.lengthM.toFixed(1)}m`);
              }
              const ab = addButtons[i];
              if (ab) {
                ab.btn.position({ x: midS.x, y: midS.y });
                ab.plus.position({ x: midS.x - 4, y: midS.y - 5.5 });
              }
            });
            angleLabels.forEach(({ idx, text }) => {
              const seg = liveSegs[idx];
              if (!seg || seg.cornerAngleAtStartDeg === null) return;
              const prev = livePts[idx - 1];
              const s0 = worldMetersToScreen(seg.start, curVp);
              const vInX = prev.x - seg.start.x + (seg.end.x - seg.start.x);
              const vInY = prev.y - seg.start.y + (seg.end.y - seg.start.y);
              const vLen = Math.hypot(vInX, vInY) || 1;
              text
                .position({
                  x: s0.x + (vInX / vLen) * 20 - 18,
                  y: s0.y + (vInY / vLen) * 20 - 5,
                })
                .text(`${seg.cornerAngleAtStartDeg.toFixed(0)}°`);
            });
            layer.batchDraw();
          };

          sel.points.forEach((pt, idx) => {
            const sp = worldMetersToScreen(pt, vp);
            const isEndpoint = idx === 0 || idx === sel.points.length - 1;
            const knob = new Konva.Rect({
              x: sp.x - 5.5,
              y: sp.y - 5.5,
              width: 11,
              height: 11,
              fill: isEndpoint ? '#dbeafe' : '#ffffff',
              stroke: accent,
              strokeWidth: 2,
              draggable: true,
            });
            knob.on('mouseenter', () => {
              const stageEl = stageRef.current?.container();
              if (stageEl) stageEl.style.cursor = 'move';
            });
            knob.on('mouseleave', () => {
              const stageEl = stageRef.current?.container();
              if (stageEl) stageEl.style.cursor = 'default';
            });
            knob.on('click', (evt) => {
              if (evt.evt.altKey && sel.points.length > 2) {
                evt.cancelBubble = true;
                useCadStore.getState().updateEntity(sel.id, {
                  points: sel.points.filter((_, i) => i !== idx),
                });
              }
            });
            knob.on('dblclick', (evt) => {
              if (sel.points.length > 2) {
                evt.cancelBubble = true;
                useCadStore.getState().updateEntity(sel.id, {
                  points: sel.points.filter((_, i) => i !== idx),
                });
              }
            });
            knob.on('dragmove', () => {
              const p = screenToWorldMeters(
                { x: knob.x() + 5.5, y: knob.y() + 5.5 },
                useCadStore.getState().viewport
              );
              livePts[idx] = { x: roundTo(p.x, 2), y: roundTo(p.y, 2) };
              syncLiveOverlay();
            });
            knob.on('dragend', () => {
              const p = screenToWorldMeters(
                { x: knob.x() + 5.5, y: knob.y() + 5.5 },
                useCadStore.getState().viewport
              );
              const nextPts = sel.points.map((orig, i) =>
                i === idx ? { x: roundTo(p.x, 2), y: roundTo(p.y, 2) } : orig
              );
              useCadStore.getState().updateEntity(sel.id, { points: nextPts });
            });
            layer.add(knob);
          });
        } else if (sel.type === 'line') {
          sel.points.forEach((pt, idx) => {
            const sp = worldMetersToScreen(pt, vp);
            const knob = new Konva.Circle({
              x: sp.x,
              y: sp.y,
              radius: 5.5,
              fill: '#ffffff',
              stroke: '#1d4ed8',
              strokeWidth: 2,
              draggable: true,
            });
            knob.on('dragend', () => {
              const p = screenToWorldMeters(
                { x: knob.x(), y: knob.y() },
                useCadStore.getState().viewport
              );
              const nextPts: [Point, Point] = [sel.points[0], sel.points[1]];
              nextPts[idx] = { x: roundTo(p.x, 2), y: roundTo(p.y, 2) };
              useCadStore.getState().updateEntity(sel.id, { points: nextPts });
            });
            layer.add(knob);
          });
        } else if (sel.type === 'connector') {
          const src = state.entities.find((e) => e.id === sel.sourceId);
          const tgt = state.entities.find((e) => e.id === sel.targetId);
          const addEndpointHandle = (
            owner: CadEntity | undefined,
            currentPt: Point,
            isSource: boolean
          ) => {
            if (!owner) return;
            const s = worldMetersToScreen(currentPt, vp);
            const knob = new Konva.Circle({
              x: s.x,
              y: s.y,
              radius: 6.5,
              fill: '#4338ca',
              stroke: '#ffffff',
              strokeWidth: 2,
              draggable: true,
            });
            knob.on('mousedown touchstart', (ev) => {
              ev.cancelBubble = true;
            });
            knob.on('dragmove', () => {
              const curVp = useCadStore.getState().viewport;
              const w = screenToWorldMeters({ x: knob.x(), y: knob.y() }, curVp);
              const snap = getNearestPerimeterAnchor(owner, w);
              const sp = worldMetersToScreen(snap.point, curVp);
              knob.position(sp);
              layer.batchDraw();
            });
            knob.on('dragend', () => {
              const curVp = useCadStore.getState().viewport;
              const w = screenToWorldMeters({ x: knob.x(), y: knob.y() }, curVp);
              const snap = getNearestPerimeterAnchor(owner, w);
              useCadStore.getState().updateEntity(sel.id, {
                anchorMode: 'edge',
                ...(isSource
                  ? { sourceAnchor: snap.anchor }
                  : { targetAnchor: snap.anchor }),
              });
            });
            layer.add(knob);
          };
          addEndpointHandle(src, sel.points[0], true);
          addEndpointHandle(tgt, sel.points[1], false);
        }
      }
    }

    // 2. Connector Tool Live Edge-Snap Indicator & Rubber-Band Preview
    if (state.activeTool === 'connector') {
      const hoverWorld = hoverWorldRef.current;
      const edgeTolM = Math.max(0.45, 14 / pxPerM);
      let hoveredEntity: CadEntity | null = null;
      let hoveredSnap: ReturnType<typeof getNearestPerimeterAnchor> | null = null;

      for (const en of state.entities) {
        if (en.levelId !== state.activeLevelId) continue;
        if (en.type !== 'bubble' && en.type !== 'stamp') continue;
        const lCfg = state.layers.find((l) => l.id === en.layerId);
        if (!lCfg?.visible) continue;
        const snap = getNearestPerimeterAnchor(en, hoverWorld);
        if (
          snap.distanceM <= edgeTolM &&
          (!hoveredSnap || snap.distanceM < hoveredSnap.distanceM)
        ) {
          hoveredEntity = en;
          hoveredSnap = snap;
        }
      }

      // Show crisp snap dot on nearest bubble edge so users can see exact attachment point
      if (hoveredEntity && hoveredSnap) {
        const snapScreen = worldMetersToScreen(hoveredSnap.point, vp);
        layer.add(
          new Konva.Circle({
            x: snapScreen.x,
            y: snapScreen.y,
            radius: 6,
            fill: '#4338ca',
            stroke: '#ffffff',
            strokeWidth: 2,
            listening: false,
          })
        );
      }

      if (connectorSourceIdRef.current) {
        const src = state.entities.find(
          (e) => e.id === connectorSourceIdRef.current
        );
        if (src) {
          const endWorld =
            hoveredEntity && hoveredSnap && hoveredEntity.id !== src.id
              ? hoveredSnap.point
              : hoverWorld;
          const startWorld = connectorSourceAnchorRef.current
            ? resolveEntityAnchorPoint(src, connectorSourceAnchorRef.current, endWorld)
            : getEntityPerimeterPoint(src, endWorld);
          const s0 = worldMetersToScreen(startWorld, vp);
          const s1 = worldMetersToScreen(endWorld, vp);
          layer.add(
            new Konva.Circle({
              x: s0.x,
              y: s0.y,
              radius: 5.5,
              fill: '#4338ca',
              stroke: '#ffffff',
              strokeWidth: 1.8,
              listening: false,
            })
          );
          layer.add(
            new Konva.Arrow({
              points: [s0.x, s0.y, s1.x, s1.y],
              stroke: '#4338ca',
              fill: '#4338ca',
              strokeWidth: 2,
              dash: [6, 4],
              listening: false,
            })
          );
        }
      }
    }

    // 3. Drag Rubber-Band Drafts (Line / Circle Bubble / Rounded-Rect Bubble)
    if (dragDraftRef.current) {
      const d = dragDraftRef.current;
      const a = worldMetersToScreen(d.startWorld, vp);
      const b = worldMetersToScreen(d.currentWorld, vp);
      const distM = distanceBetween(d.startWorld, d.currentWorld);

      if (d.type === 'line') {
        layer.add(
          new Konva.Arrow({
            points: [a.x, a.y, b.x, b.y],
            stroke: '#1d4ed8',
            fill: '#1d4ed8',
            strokeWidth: 2,
            dash: [5, 4],
            listening: false,
          })
        );
        layer.add(
          new Konva.Text({
            x: (a.x + b.x) / 2 + 8,
            y: (a.y + b.y) / 2 - 16,
            text: `${distM.toFixed(2)} m`,
            fontSize: 11,
            fontFamily: 'IBM Plex Mono, monospace',
            fill: '#1d4ed8',
            listening: false,
          })
        );
      } else if (d.type === 'bubble') {
        const rPx = Math.max(2, distM * pxPerM);
        layer.add(
          new Konva.Circle({
            x: a.x,
            y: a.y,
            radius: rPx,
            fill: 'rgba(29, 78, 216, 0.14)',
            stroke: '#1d4ed8',
            strokeWidth: 1.8,
            dash: [5, 4],
            listening: false,
          })
        );
        layer.add(
          new Konva.Text({
            x: a.x - 45,
            y: a.y - 8,
            width: 90,
            align: 'center',
            text: `${(Math.PI * distM * distM).toFixed(1)} m²`,
            fontSize: 11,
            fontFamily: 'IBM Plex Mono, monospace',
            fill: '#1e3a8a',
            listening: false,
          })
        );
      } else if (d.type === 'bubble-rect' || d.type === 'zone-rect') {
        const isZone = d.type === 'zone-rect';
        const xMin = Math.min(a.x, b.x);
        const yMin = Math.min(a.y, b.y);
        const wPx = Math.abs(b.x - a.x);
        const hPx = Math.abs(b.y - a.y);
        const areaM2 =
          Math.abs(d.currentWorld.x - d.startWorld.x) *
          Math.abs(d.currentWorld.y - d.startWorld.y);
        layer.add(
          new Konva.Rect({
            x: xMin,
            y: yMin,
            width: wPx,
            height: hPx,
            cornerRadius: isZone ? 0 : Math.min(16, Math.min(wPx, hPx) * 0.2),
            fill: isZone ? 'rgba(21, 128, 61, 0.14)' : 'rgba(67, 56, 202, 0.14)',
            stroke: isZone ? '#15803d' : '#4338ca',
            strokeWidth: 1.8,
            dash: [5, 4],
            listening: false,
          })
        );
        layer.add(
          new Konva.Text({
            x: xMin,
            y: yMin + hPx / 2 - 7,
            width: Math.max(60, wPx),
            align: 'center',
            text: `${areaM2.toFixed(1)} m²`,
            fontSize: 11,
            fontFamily: 'IBM Plex Mono, monospace',
            fill: isZone ? '#14532d' : '#312e81',
            listening: false,
          })
        );
      }
    }

    // 4. Polygon / Site Boundary / Wall / Path / Parking Polyline / Measure Ruler Draft Preview
    if (
      (state.activeTool === 'zone' ||
        state.activeTool === 'bubble-poly' ||
        state.activeTool === 'site-boundary' ||
        state.activeTool === 'wall' ||
        state.activeTool === 'contour' ||
        state.activeTool === 'path-vehicular' ||
        state.activeTool === 'path-pedestrian' ||
        state.activeTool === 'parking' ||
        state.activeTool === 'measure') &&
      polyPointsRef.current.length > 0
    ) {
      const isBubblePoly = state.activeTool === 'bubble-poly';
      const isBoundary = state.activeTool === 'site-boundary';
      const isWall = state.activeTool === 'wall';
      const isContour = state.activeTool === 'contour';
      const isMeasure = state.activeTool === 'measure';
      const isVehPath = state.activeTool === 'path-vehicular';
      const isPedPath = state.activeTool === 'path-pedestrian';
      const isParking = state.activeTool === 'parking';
      const bubblePreset = isBubblePoly
        ? ZONE_CATEGORY_PRESETS.find((p) => p.id === state.activeZoneCategory) ??
          ZONE_CATEGORY_PRESETS[0]
        : null;
      const color = isBubblePoly
        ? bubblePreset!.stroke
        : isMeasure
          ? '#0891b2'
          : isContour
            ? '#92400e'
            : isParking
              ? '#1d4ed8'
              : isVehPath
                ? '#334155'
                : isPedPath
                  ? '#78716c'
                  : isBoundary
                    ? '#0f172a'
                    : isWall
                      ? '#1e293b'
                      : '#15803d';
      const pts = polyPointsRef.current;
      const flat: number[] = [];
      for (const p of pts) {
        const sp = worldMetersToScreen(p, vp);
        flat.push(sp.x, sp.y);
      }
      const hoverS = worldMetersToScreen(hoverWorldRef.current, vp);

      if ((isMeasure || isBubblePoly) && pts.length >= 2) {
        layer.add(
          new Konva.Line({
            points: [...flat, hoverS.x, hoverS.y],
            closed: true,
            fill: isBubblePoly ? bubblePreset!.fill : 'rgba(8, 145, 178, 0.1)',
            opacity: isBubblePoly ? 0.45 : 1,
            stroke: 'transparent',
            listening: false,
          })
        );
        if (isBubblePoly) {
          const liveArea = calculatePolygonArea([...pts, hoverWorldRef.current]);
          const label = `Area ${liveArea.toFixed(1)} m²`;
          const boxW = Math.max(96, label.length * 6.5);
          layer.add(
            new Konva.Rect({
              x: hoverS.x + 14,
              y: hoverS.y - 30,
              width: boxW,
              height: 22,
              fill: '#0f172a',
              cornerRadius: 4,
              listening: false,
            })
          );
          layer.add(
            new Konva.Text({
              x: hoverS.x + 14,
              y: hoverS.y - 24,
              width: boxW,
              align: 'center',
              text: label,
              fontSize: 9.8,
              fontFamily: 'IBM Plex Mono, monospace',
              fill: '#93c5fd',
              listening: false,
            })
          );
        }
      }

      // Live irregular multi-segment parking preview with drive aisles & greenery infill!
      if (isParking) {
        const previewPts = [...pts, hoverWorldRef.current];
        const defaultAisleW = DEFAULT_AISLE_WIDTH_BY_ANGLE[state.activeParkingAngle];
        const bay = computeParkingBay(
          previewPts,
          2.5,
          5.0,
          state.activeParkingAngle,
          'left',
          {
            includeAisle: true,
            aisleWidthM: defaultAisleW,
            doubleLoaded: true,
            fillGreenery: true,
          }
        );
        for (const gPoly of bay.greeneryPolygons) {
          if (gPoly.length < 3) continue;
          const gFlat: number[] = [];
          for (const c of gPoly) {
            const sc = worldMetersToScreen(c, vp);
            gFlat.push(sc.x, sc.y);
          }
          layer.add(
            new Konva.Line({
              points: gFlat,
              closed: true,
              fill: 'rgba(134, 239, 172, 0.55)',
              stroke: '#15803d',
              strokeWidth: 1.1,
              dash: [4, 2],
              listening: false,
            })
          );
        }
        for (const aPoly of bay.aislePolygons) {
          if (aPoly.length < 3) continue;
          const aFlat: number[] = [];
          for (const c of aPoly) {
            const sc = worldMetersToScreen(c, vp);
            aFlat.push(sc.x, sc.y);
          }
          layer.add(
            new Konva.Line({
              points: aFlat,
              closed: true,
              fill: 'rgba(100, 116, 139, 0.24)',
              stroke: '#334155',
              strokeWidth: 1.0,
              dash: [5, 4],
              listening: false,
            })
          );
        }
        for (const cl of bay.aisleCenterlines) {
          const c0 = worldMetersToScreen(cl[0], vp);
          const c1 = worldMetersToScreen(cl[1], vp);
          layer.add(
            new Konva.Line({
              points: [c0.x, c0.y, c1.x, c1.y],
              stroke: '#475569',
              strokeWidth: 1,
              dash: [6, 5],
              listening: false,
            })
          );
        }
        for (const stall of bay.stalls) {
          const sFlat: number[] = [];
          for (const c of stall.corners) {
            const sc = worldMetersToScreen(c, vp);
            sFlat.push(sc.x, sc.y);
          }
          layer.add(
            new Konva.Line({
              points: sFlat,
              closed: true,
              fill: 'rgba(30, 58, 138, 0.16)',
              stroke: '#1e3a8a',
              strokeWidth: 1.1,
              dash: [4, 3],
              listening: false,
            })
          );
        }
        const liveLabel =
          bay.greeneryAreaSqM >= 0.5
            ? `${bay.stallCount} stalls · ${bay.aisleWidthM.toFixed(1)}m aisle · ${bay.greeneryAreaSqM.toFixed(1)}m² green`
            : `${bay.stallCount} stalls · ${bay.aisleWidthM.toFixed(1)}m aisle`;
        const boxW = Math.max(150, liveLabel.length * 6.3);
        layer.add(
          new Konva.Rect({
            x: hoverS.x + 14,
            y: hoverS.y - 30,
            width: boxW,
            height: 22,
            fill: '#0f172a',
            cornerRadius: 4,
            listening: false,
          })
        );
        layer.add(
          new Konva.Text({
            x: hoverS.x + 14,
            y: hoverS.y - 24,
            width: boxW,
            align: 'center',
            text: liveLabel,
            fontSize: 9.8,
            fontFamily: 'IBM Plex Mono, monospace',
            fill: '#86efac',
            listening: false,
          })
        );
      }

      layer.add(
        new Konva.Line({
          points: [...flat, hoverS.x, hoverS.y],
          stroke: color,
          strokeWidth: isBoundary || isMeasure ? 2.4 : 2,
          dash: isBoundary ? [10, 5, 3, 5] : [6, 4],
          listening: false,
        })
      );

      // Show live segment length on every segment including active preview edge
      const previewPts = [...pts, hoverWorldRef.current];
      for (let i = 0; i < previewPts.length - 1; i++) {
        const p0 = previewPts[i];
        const p1 = previewPts[i + 1];
        const lenM = distanceBetween(p0, p1);
        if (lenM < 0.25) continue;
        const s0 = worldMetersToScreen(p0, vp);
        const s1 = worldMetersToScreen(p1, vp);
        const midX = (s0.x + s1.x) / 2;
        const midY = (s0.y + s1.y) / 2;
        layer.add(
          new Konva.Rect({
            x: midX - 24,
            y: midY - 9,
            width: 48,
            height: 17,
            fill: '#ffffff',
            stroke: color,
            strokeWidth: 0.8,
            cornerRadius: 3,
            listening: false,
          })
        );
        layer.add(
          new Konva.Text({
            x: midX - 24,
            y: midY - 5,
            width: 48,
            align: 'center',
            text: `${lenM.toFixed(1)} m`,
            fontSize: 9.5,
            fontFamily: 'IBM Plex Mono, monospace',
            fill: color,
            listening: false,
          })
        );
      }

      if (isMeasure) {
        const stats = measurePathMetrics(previewPts);
        const label =
          stats.closedAreaSqM !== null
            ? `Total ${stats.totalLengthM.toFixed(1)} m · Area ${stats.closedAreaSqM.toFixed(1)} m²`
            : `Total ${stats.totalLengthM.toFixed(1)} m`;
        const boxW = Math.max(115, label.length * 6.5);
        layer.add(
          new Konva.Rect({
            x: hoverS.x + 14,
            y: hoverS.y - 30,
            width: boxW,
            height: 22,
            fill: '#0f172a',
            cornerRadius: 4,
            listening: false,
          })
        );
        layer.add(
          new Konva.Text({
            x: hoverS.x + 14,
            y: hoverS.y - 24,
            width: boxW,
            align: 'center',
            text: label,
            fontSize: 10,
            fontFamily: 'IBM Plex Mono, monospace',
            fill: '#67e8f9',
            listening: false,
          })
        );
      }

      pts.forEach((p, i) => {
        const sp = worldMetersToScreen(p, vp);
        layer.add(
          new Konva.Circle({
            x: sp.x,
            y: sp.y,
            radius: i === 0 ? 6 : 4,
            fill: i === 0 ? color : '#ffffff',
            stroke: color,
            strokeWidth: 2,
            listening: false,
          })
        );
      });
    }

    // 4b. Live Door / Window Wall Snap Preview
    if (state.activeTool === 'opening') {
      const levelWalls = state.entities.filter(
        (en): en is WallEntity =>
          en.type === 'wall' && en.levelId === state.activeLevelId
      );
      const snap = findNearestWallSnap(hoverWorldRef.current, levelWalls, 2.0);
      if (snap) {
        const sp = worldMetersToScreen({ x: snap.x, y: snap.y }, vp);
        layer.add(
          new Konva.Circle({
            x: sp.x,
            y: sp.y,
            radius: 7,
            fill: 'rgba(29, 78, 216, 0.18)',
            stroke: '#1d4ed8',
            strokeWidth: 2,
            listening: false,
          })
        );
        layer.add(
          new Konva.Text({
            x: sp.x + 12,
            y: sp.y - 10,
            text: `Snap ${snap.wall.label} (${snap.offsetM.toFixed(1)}m)`,
            fontSize: 10,
            fontFamily: 'IBM Plex Mono, monospace',
            fill: '#1e3a8a',
            listening: false,
          })
        );
      }
    }

    // 5. 2-Point Calibration Ruler Overlay
    if (state.calibration.pointA) {
      const pA = worldMetersToScreen(state.calibration.pointA, vp);
      const targetWorld = state.calibration.pointB ?? hoverWorldRef.current;
      const pB = worldMetersToScreen(targetWorld, vp);

      layer.add(
        new Konva.Line({
          points: [pA.x, pA.y, pB.x, pB.y],
          stroke: '#d97706',
          strokeWidth: 2.5,
          dash: [6, 4],
          listening: false,
        })
      );

      const drawPin = (p: Point, label: string) => {
        layer.add(
          new Konva.Circle({
            x: p.x,
            y: p.y,
            radius: 7,
            fill: '#fef3c7',
            stroke: '#d97706',
            strokeWidth: 2.5,
            listening: false,
          })
        );
        layer.add(
          new Konva.Text({
            x: p.x + 10,
            y: p.y - 18,
            text: label,
            fontSize: 11,
            fontFamily: 'IBM Plex Mono, monospace',
            fontStyle: '600',
            fill: '#92400e',
            listening: false,
          })
        );
      };

      drawPin(pA, 'P1');
      if (state.calibration.pointB) {
        drawPin(pB, 'P2');
      } else {
        const previewPx =
          distanceBetween(state.calibration.pointA, targetWorld) *
          state.pixelsPerMeter;
        layer.add(
          new Konva.Text({
            x: (pA.x + pB.x) / 2 + 8,
            y: (pA.y + pB.y) / 2 - 18,
            text: `${previewPx.toFixed(1)} px`,
            fontSize: 11,
            fontFamily: 'IBM Plex Mono, monospace',
            fill: '#b45309',
            listening: false,
          })
        );
      }
    }

    layer.batchDraw();
  }, []);

  redrawOverlayRef.current = drawOverlay;

  useEffect(() => {
    drawOverlay();
  }, [
    drawOverlay,
    viewport,
    selectedId,
    entities,
    layers,
    activeTool,
    calibration,
  ]);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && (file.type.startsWith('image/') || isCadVectorFile(file))) {
      onImportImageFile(file);
    }
  };

  return (
    <div
      data-testid="cad-canvas-container"
      data-tour="canvas-area"
      className="relative flex-1 min-w-0 min-h-0 overflow-hidden bg-[#fafbfd] dark:bg-slate-900"
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDragOver) setIsDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragOver(false);
      }}
      onDrop={handleDrop}
    >
      <div
        ref={containerRef}
        className="w-full h-full"
        aria-label="Architectural 2D vector drafting canvas"
      />

      {isDragOver && (
        <div className="absolute inset-0 z-30 bg-blue-900/15 border-2 border-dashed border-blue-700 flex items-center justify-center pointer-events-none">
          <div className="bg-white px-6 py-4 rounded-lg shadow-md border border-slate-200 flex items-center gap-3">
            <ImagePlus className="w-5 h-5 text-blue-700" />
            <div>
              <div className="text-sm font-semibold text-slate-900">
                Drop site map or CAD file to import
              </div>
              <div className="text-xs text-slate-500">
                PNG, JPG, WebP, SVG, DXF, or DWG loaded onto the locked Base Map layer
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTool === 'calibrate' && !calibration.modalOpen && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 bg-white border border-amber-300 shadow-sm px-3.5 py-1.5 rounded-md text-xs text-slate-800 flex items-center gap-2 pointer-events-none">
          <span className="font-semibold text-amber-700">
            {!calibration.pointA ? 'Step 1 of 2:' : 'Step 2 of 2:'}
          </span>
          <span>
            {!calibration.pointA
              ? 'Click the start of a known length (e.g., 20m scale bar).'
              : 'Click the end point of that known length.'}
          </span>
        </div>
      )}

      {activeTool === 'connector' && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 bg-white border border-indigo-300 shadow-sm px-3.5 py-1.5 rounded-md text-xs text-slate-800 pointer-events-none">
          <span className="font-semibold text-indigo-700 mr-1.5">
            Adjacency Link:
          </span>
          <span>
            {connectorSourceIdRef.current
              ? 'Click any edge on the target bubble or stamp to finish linking.'
              : 'Click any edge or corner on a bubble to start a connector.'}
          </span>
        </div>
      )}
    </div>
  );
});
