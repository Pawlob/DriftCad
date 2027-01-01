import { create } from 'zustand';
import type {
  BaseMapConfig,
  CadEntity,
  CalibrationDraft,
  ConnectorEdgeAnchor,
  ConnectorStyle,
  CoreKind,
  CustomStampAsset,
  EntityStyle,
  LayerConfig,
  LayerId,
  LevelConfig,
  OpeningKind,
  ParkingAngle,
  PathKind,
  Point,
  SeasonPreset,
  StampKind,
  StructuralGridConfig,
  ToolType,
  ViewportState,
  WorkspaceMode,
  ZoneCategory,
  ZoneEntity,
} from '../types/cad';
import { WORKSPACE_MODES, ZONE_CATEGORY_PRESETS } from '../types/cad';
import {
  INITIAL_BASE_MAP,
  INITIAL_ENTITIES,
  INITIAL_LAYERS,
  INITIAL_LEVELS,
  INITIAL_PIXELS_PER_METER,
  INITIAL_PROJECT_TITLE,
  INITIAL_STRUCTURAL_GRID,
} from '../data/seedProject';
import {
  PROJECT_TEMPLATES,
  type ProjectTemplateId,
} from '../data/projectTemplates';
import {
  generateProjectId,
  loadActiveProjectId,
  persistActiveProjectId,
} from '../utils/localFolderDb';
import {
  calculatePixelsPerMeter,
  calculatePolygonCentroid,
  computeRectDimensionsForArea,
  isBuildableEnvelopeEntity,
  reprojectConnectorAnchorsForEntityChange,
  rescaleEntitiesForCalibration,
  roundTo,
  sortEntitiesForCanvas,
  syncAllConnectors,
  withFreshMetrics,
} from '../utils/geometry';
import { computeSetbackPolygon, syncAllOpenings } from '../utils/metrics';
import { calculatePixelsPerMeterForTargetArea } from '../utils/contourMath';
import { computeParkingBay } from '../utils/step6Geometry';
import { applyModeLayerVisibility } from '../utils/modeVisibility';
import {
  loadProjectFromLocalStorage,
  loadSavedDrawingStyle,
  loadSavedTheme,
  persistDrawingStyle,
  persistTheme,
  type ProjectSnapshotData,
} from '../utils/projectStorage';

const MAX_HISTORY = 50;

interface HistorySnapshot {
  entities: CadEntity[];
  levels: LevelConfig[];
  structuralGrid: StructuralGridConfig;
  pixelsPerMeter: number;
  baseMap: BaseMapConfig | null;
}

function cloneSnapshot(state: {
  entities: CadEntity[];
  levels: LevelConfig[];
  structuralGrid: StructuralGridConfig;
  pixelsPerMeter: number;
  baseMap: BaseMapConfig | null;
}): HistorySnapshot {
  return {
    entities: structuredClone(state.entities),
    levels: structuredClone(state.levels),
    structuralGrid: structuredClone(state.structuralGrid),
    pixelsPerMeter: state.pixelsPerMeter,
    baseMap: state.baseMap ? structuredClone(state.baseMap) : null,
  };
}

function syncSceneEntities(
  entities: CadEntity[],
  changedConnectorIds?: Set<string>
): CadEntity[] {
  const withParking = entities.map((e) => {
    if (e.type !== 'parking') return e;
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
    if (bay.stallCount === e.stallCount) return e;
    return withFreshMetrics({ ...e, stallCount: bay.stallCount });
  });
  return syncAllOpenings(syncAllConnectors(withParking, changedConnectorIds));
}

export interface CadEntityPatch {
  layerId?: Exclude<LayerId, 'base-map'>;
  levelId?: string;
  label?: string;
  locked?: boolean;
  zIndex?: number;
  text?: string;
  x?: number;
  y?: number;
  shape?: 'circle' | 'rounded-rect' | 'polygon';
  radius?: number;
  widthM?: number;
  heightM?: number;
  targetAreaSqM?: number;
  isSiteBoundary?: boolean;
  zoneCategory?: ZoneCategory;
  hatchPattern?: 'none' | 'diagonal' | 'cross' | 'dots';
  stampKind?: StampKind;
  customStampId?: string;
  customImageSrc?: string;
  customImageAspect?: number;
  rotationDeg?: number;
  scale?: number;
  seasonPreset?: SeasonPreset;
  anchorMode?: 'perimeter' | 'center' | 'edge';
  sourceAnchor?: ConnectorEdgeAnchor;
  targetAnchor?: ConnectorEdgeAnchor;
  adjacencyStyle?: ConnectorStyle;
  arrowMode?: 'none' | 'single' | 'double';
  acousticVariant?: 'wavy' | 'double-bar';
  thicknessM?: number;
  wallHeightM?: number;
  openingKind?: OpeningKind;
  wallId?: string;
  offsetM?: number;
  flip?: boolean;
  pathKind?: PathKind;
  curved?: boolean;
  filletRadiusM?: number;
  oneWay?: boolean;
  showCenterline?: boolean;
  showArrows?: boolean;
  coreKind?: CoreKind;
  depthM?: number;
  riserCount?: number;
  direction?: 'UP' | 'DN';
  stallWidthM?: number;
  stallLengthM?: number;
  angleDeg?: ParkingAngle;
  side?: 'left' | 'right';
  includeAisle?: boolean;
  aisleWidthM?: number;
  doubleLoaded?: boolean;
  fillGreenery?: boolean;
  stallCount?: number;
  roomName?: string;
  showOutline?: boolean;
  elevationM?: number;
  isMajor?: boolean;
  showLabel?: boolean;
  showSlopeArrow?: boolean;
  points?: Point[] | [Point, Point];
  style?: Partial<EntityStyle>;
}

interface CadStoreState {
  projectTitle: string;
  activeMode: WorkspaceMode;
  activeTool: ToolType;
  activeStampKind: StampKind;
  activeCustomStampId: string | null;
  customStamps: CustomStampAsset[];
  stampPaletteOpen: boolean;
  activeZoneCategory: ZoneCategory;
  activeWallThicknessM: number;
  activeOpeningKind: OpeningKind;
  activeCoreKind: CoreKind;
  corePaletteOpen: boolean;
  activePathWidthM: number;
  activeParkingAngle: ParkingAngle;
  activeContourElevationM: number;
  activeContourIntervalM: number;
  levels: LevelConfig[];
  activeLevelId: string;
  onionSkinEnabled: boolean;
  metricsPanelOpen: boolean;
  setbackModalOpen: boolean;
  structuralGrid: StructuralGridConfig;
  layers: LayerConfig[];
  entities: CadEntity[];
  selectedId: string | null;
  baseMap: BaseMapConfig | null;
  pixelsPerMeter: number;
  viewport: ViewportState;
  cursorWorld: Point;
  calibration: CalibrationDraft;
  exportModalOpen: boolean;
  presentationTab: 'composer' | 'export';
  workspaceView: '2d' | '3d';
  theme: 'light' | 'dark';
  drawingStyle: 'sketch' | 'technical';
  saveStatus: 'saved' | 'saving' | 'error';
  lastSavedAt: string | null;
  newProjectModalOpen: boolean;
  localDbModalOpen: boolean;
  activeProjectId: string;
  shortcutsModalOpen: boolean;
  stageSize: { width: number; height: number };
  past: HistorySnapshot[];
  future: HistorySnapshot[];

  // Basic UI actions
  setProjectTitle: (title: string) => void;
  setActiveMode: (mode: WorkspaceMode) => void;
  setActiveTool: (tool: ToolType) => void;
  setActiveStampKind: (kind: StampKind) => void;
  setActiveCustomStampId: (id: string | null) => void;
  addCustomStamp: (asset: Omit<CustomStampAsset, 'id' | 'createdAt'>) => CustomStampAsset;
  renameCustomStamp: (id: string, label: string) => void;
  removeCustomStamp: (id: string) => void;
  setStampPaletteOpen: (open: boolean) => void;
  setActiveZoneCategory: (cat: ZoneCategory) => void;
  setActiveWallThicknessM: (thicknessM: number) => void;
  setActiveOpeningKind: (kind: OpeningKind) => void;
  setActiveCoreKind: (kind: CoreKind) => void;
  setCorePaletteOpen: (open: boolean) => void;
  setActivePathWidthM: (widthM: number) => void;
  setActiveParkingAngle: (angle: ParkingAngle) => void;
  setActiveContourElevationM: (elevationM: number) => void;
  setActiveContourIntervalM: (intervalM: number) => void;
  setStageSize: (size: { width: number; height: number }) => void;
  setViewport: (vp: ViewportState) => void;
  setCursorWorld: (pt: Point) => void;
  setSelectedId: (id: string | null) => void;
  setExportModalOpen: (open: boolean) => void;
  setPresentationTab: (tab: 'composer' | 'export') => void;
  setWorkspaceView: (view: '2d' | '3d') => void;
  setTheme: (theme: 'light' | 'dark') => void;
  toggleTheme: () => void;
  setDrawingStyle: (style: 'sketch' | 'technical') => void;
  toggleDrawingStyle: () => void;
  setSaveStatus: (status: 'saved' | 'saving' | 'error', savedAt?: string | null) => void;
  setNewProjectModalOpen: (open: boolean) => void;
  setLocalDbModalOpen: (open: boolean) => void;
  setActiveProjectId: (id: string) => void;
  setShortcutsModalOpen: (open: boolean) => void;
  setMetricsPanelOpen: (open: boolean) => void;
  setSetbackModalOpen: (open: boolean) => void;
  loadProjectData: (data: ProjectSnapshotData, projectId?: string) => void;
  loadTemplate: (templateId: ProjectTemplateId) => void;

  // Level & Grid actions
  setActiveLevelId: (levelId: string) => void;
  addLevel: () => void;
  toggleOnionSkin: () => void;
  updateStructuralGrid: (patch: Partial<StructuralGridConfig>) => void;

  // Layer actions
  toggleLayerVisibility: (layerId: LayerId) => void;
  toggleLayerLock: (layerId: LayerId) => void;
  showAllLayers: () => void;
  focusActiveModeLayers: () => void;
  updateBaseMapOpacity: (opacity: number) => void;
  importBaseMap: (payload: {
    src: string;
    fileName: string;
    naturalWidth: number;
    naturalHeight: number;
    pixelsPerMeter?: number;
    isCalibrated?: boolean;
    sourceFormat?: 'image' | 'dxf' | 'dwg';
    unitLabel?: string;
    entityCount?: number;
    layerCount?: number;
  }) => void;
  clearBaseMap: () => void;
  restoreSampleBaseMap: () => void;

  // Entity CRUD
  addEntity: (entity: CadEntity) => void;
  updateEntity: (
    id: string,
    patch: CadEntityPatch,
    options?: { recordHistory?: boolean }
  ) => void;
  deleteSelected: () => void;
  deleteEntity: (id: string) => void;
  duplicateSelected: () => void;
  reorderEntity: (
    id: string,
    action: 'front' | 'back' | 'forward' | 'backward'
  ) => void;
  moveEntityInOrder: (
    draggedId: string,
    targetId: string,
    position: 'above' | 'below'
  ) => void;

  // Zoning domain actions
  convertBubbleToZone: (bubbleId: string) => void;
  applySetbackEnvelope: (setbacks: {
    front: number;
    rear: number;
    left: number;
    right: number;
  }) => { ok: boolean; error?: string };

  // Calibration actions
  setCalibrationPoint: (worldPt: Point) => void;
  cancelCalibration: () => void;
  applyCalibration: (
    realWorldDistanceMeters: number,
    rescaleExistingEntities: boolean
  ) => { ok: boolean; error?: string };
  setBaseMapScale: (
    nextPpm: number,
    rescaleExistingEntities?: boolean,
    options?: { recordHistory?: boolean }
  ) => void;
  scaleBaseMapToTargetArea: (
    targetAreaSqM: number,
    currentAreaSqM: number,
    rescaleExistingEntities?: boolean
  ) => { ok: boolean; nextPpm?: number; error?: string };

  // History actions
  undo: () => void;
  redo: () => void;

  // Reset helper
  resetWorkspace: () => void;
}

const createDefaultCalibration = (): CalibrationDraft => ({
  pointA: null,
  pointB: null,
  pixelDistance: 0,
  modalOpen: false,
});

const restoredProject =
  typeof window !== 'undefined' ? loadProjectFromLocalStorage() : null;
const restoredTheme =
  typeof window !== 'undefined' ? loadSavedTheme() : 'light';
const restoredDrawingStyle =
  typeof window !== 'undefined' ? loadSavedDrawingStyle() : 'sketch';

const CUSTOM_STAMPS_STORAGE_KEY = 'draftgrid_custom_stamps_v1';

function loadSavedCustomStamps(): CustomStampAsset[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_STAMPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CustomStampAsset =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.label === 'string' &&
        typeof item.src === 'string'
    );
  } catch {
    return [];
  }
}

function saveCustomStamps(items: CustomStampAsset[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CUSTOM_STAMPS_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

const restoredCustomStamps = loadSavedCustomStamps();

export const useCadStore = create<CadStoreState>((set, get) => {
  const pushHistory = (state: CadStoreState) => {
    const snap = cloneSnapshot(state);
    const nextPast = [...state.past, snap];
    if (nextPast.length > MAX_HISTORY) {
      nextPast.shift();
    }
    return nextPast;
  };

  return {
    projectTitle: restoredProject?.projectTitle ?? INITIAL_PROJECT_TITLE,
    activeMode: 'bubble-diagram',
    activeTool: 'select',
    activeStampKind: 'north-arrow',
    activeCustomStampId: null,
    customStamps: restoredCustomStamps,
    stampPaletteOpen: false,
    activeZoneCategory: 'public',
    activeWallThicknessM: 0.2,
    activeOpeningKind: 'swing-door',
    activeCoreKind: 'stair-uturn',
    corePaletteOpen: false,
    activePathWidthM: 6.0,
    activeParkingAngle: 90,
    activeContourElevationM: 100,
    activeContourIntervalM: 1,
    levels: restoredProject?.levels ?? structuredClone(INITIAL_LEVELS),
    activeLevelId:
      restoredProject?.activeLevelId ?? INITIAL_LEVELS[0].id,
    onionSkinEnabled: true,
    metricsPanelOpen: false,
    setbackModalOpen: false,
    structuralGrid: {
      ...(restoredProject?.structuralGrid ??
        structuredClone(INITIAL_STRUCTURAL_GRID)),
      enabled: false,
    },
    ...applyModeLayerVisibility(
      restoredProject && restoredProject.layers.length > 0
        ? restoredProject.layers
        : structuredClone(INITIAL_LAYERS),
      restoredProject ? restoredProject.baseMap : structuredClone(INITIAL_BASE_MAP),
      'bubble-diagram'
    ),
    entities: restoredProject?.entities ?? structuredClone(INITIAL_ENTITIES),
    selectedId: null,
    pixelsPerMeter: restoredProject?.pixelsPerMeter ?? INITIAL_PIXELS_PER_METER,
    viewport: { x: 100, y: 60, zoom: 1.1 },
    cursorWorld: { x: 0, y: 0 },
    calibration: createDefaultCalibration(),
    exportModalOpen: false,
    presentationTab: 'composer',
    workspaceView: '2d',
    theme: restoredTheme,
    drawingStyle: restoredDrawingStyle,
    saveStatus: 'saved',
    lastSavedAt: restoredProject?.savedAt ?? null,
    newProjectModalOpen: false,
    localDbModalOpen: false,
    activeProjectId: loadActiveProjectId(),
    shortcutsModalOpen: false,
    stageSize: { width: 960, height: 680 },
    past: [],
    future: [],

    setProjectTitle: (title) => set({ projectTitle: title }),

    setActiveMode: (mode) => {
      set((state) => {
        const focused = applyModeLayerVisibility(
          state.layers,
          state.baseMap,
          mode
        );
        const selected = state.entities.find((e) => e.id === state.selectedId);
        const selectedLayerVisible = selected
          ? focused.layers.find((l) => l.id === selected.layerId)?.visible ?? true
          : false;
        return {
          activeMode: mode,
          activeTool: 'select',
          stampPaletteOpen: false,
          corePaletteOpen: false,
          layers: focused.layers,
          baseMap: focused.baseMap,
          selectedId: selectedLayerVisible ? state.selectedId : null,
          structuralGrid: {
            ...state.structuralGrid,
            enabled: mode === 'schematic',
          },
          calibration: createDefaultCalibration(),
        };
      });
    },

    setActiveTool: (tool) => {
      set((state) => ({
        activeTool: tool,
        stampPaletteOpen: tool === 'stamp' ? state.stampPaletteOpen : false,
        corePaletteOpen: tool === 'core' ? state.corePaletteOpen : false,
        activePathWidthM:
          tool === 'path-vehicular'
            ? 6.0
            : tool === 'path-pedestrian'
              ? 2.0
              : state.activePathWidthM,
        calibration:
          tool === 'calibrate'
            ? createDefaultCalibration()
            : state.calibration.modalOpen
              ? state.calibration
              : createDefaultCalibration(),
      }));
    },

    setActiveStampKind: (kind) =>
      set((state) => ({
        activeStampKind: kind,
        activeCustomStampId: kind === 'custom-image' ? state.activeCustomStampId : null,
        activeTool: 'stamp',
      })),

    setActiveCustomStampId: (id) =>
      set({
        activeCustomStampId: id,
        activeStampKind: id ? 'custom-image' : 'north-arrow',
        activeTool: 'stamp',
      }),

    addCustomStamp: (asset) => {
      const created: CustomStampAsset = {
        ...asset,
        id: `cstamp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toISOString(),
        aspect:
          Number.isFinite(asset.aspect) && asset.aspect > 0.05
            ? asset.aspect
            : 1,
      };
      set((state) => {
        const next = [created, ...state.customStamps];
        saveCustomStamps(next);
        return {
          customStamps: next,
          activeCustomStampId: created.id,
          activeStampKind: 'custom-image',
          activeTool: 'stamp',
        };
      });
      return created;
    },

    renameCustomStamp: (id, label) => {
      const trimmed = label.trim();
      if (!trimmed) return;
      set((state) => {
        const next = state.customStamps.map((s) =>
          s.id === id ? { ...s, label: trimmed } : s
        );
        saveCustomStamps(next);
        return { customStamps: next };
      });
    },

    removeCustomStamp: (id) => {
      set((state) => {
        const next = state.customStamps.filter((s) => s.id !== id);
        saveCustomStamps(next);
        const cleared = state.activeCustomStampId === id;
        return {
          customStamps: next,
          activeCustomStampId: cleared ? null : state.activeCustomStampId,
          activeStampKind: cleared ? 'north-arrow' : state.activeStampKind,
        };
      });
    },

    setStampPaletteOpen: (open) => set({ stampPaletteOpen: open }),

    setActiveZoneCategory: (cat) => set({ activeZoneCategory: cat }),

    setActiveWallThicknessM: (thicknessM) =>
      set({ activeWallThicknessM: Math.max(0.05, Math.min(1.5, thicknessM)) }),

    setActiveOpeningKind: (kind) => set({ activeOpeningKind: kind }),

    setActiveCoreKind: (kind) =>
      set({
        activeCoreKind: kind,
        activeTool: 'core',
      }),

    setCorePaletteOpen: (open) => set({ corePaletteOpen: open }),

    setActivePathWidthM: (widthM) =>
      set({ activePathWidthM: Math.max(0.8, Math.min(20, widthM)) }),

    setActiveParkingAngle: (angle) => set({ activeParkingAngle: angle }),
    setActiveContourElevationM: (elevationM) =>
      set({
        activeContourElevationM: Number.isFinite(elevationM)
          ? Math.round(elevationM * 100) / 100
          : 0,
      }),
    setActiveContourIntervalM: (intervalM) =>
      set({
        activeContourIntervalM:
          Number.isFinite(intervalM) && intervalM > 0
            ? Math.round(intervalM * 100) / 100
            : 1,
      }),

    setStageSize: (stageSize) => set({ stageSize }),

    setViewport: (viewport) => set({ viewport }),

    setCursorWorld: (cursorWorld) => set({ cursorWorld }),

    setSelectedId: (selectedId) => set({ selectedId }),

    setExportModalOpen: (exportModalOpen) => set({ exportModalOpen }),

    setPresentationTab: (presentationTab) => set({ presentationTab }),

    setWorkspaceView: (workspaceView) => set({ workspaceView }),

    setTheme: (theme) => {
      persistTheme(theme);
      set({ theme });
    },

    toggleTheme: () =>
      set((state) => {
        const next = state.theme === 'dark' ? 'light' : 'dark';
        persistTheme(next);
        return { theme: next };
      }),

    setDrawingStyle: (drawingStyle) => {
      persistDrawingStyle(drawingStyle);
      set({ drawingStyle });
    },

    toggleDrawingStyle: () =>
      set((state) => {
        const next = state.drawingStyle === 'sketch' ? 'technical' : 'sketch';
        persistDrawingStyle(next);
        return { drawingStyle: next };
      }),

    setSaveStatus: (saveStatus, savedAt) =>
      set((state) => ({
        saveStatus,
        lastSavedAt: savedAt !== undefined ? savedAt : state.lastSavedAt,
      })),

    setNewProjectModalOpen: (newProjectModalOpen) => set({ newProjectModalOpen }),

    setLocalDbModalOpen: (localDbModalOpen) => set({ localDbModalOpen }),

    setActiveProjectId: (activeProjectId) => {
      persistActiveProjectId(activeProjectId);
      set({ activeProjectId });
    },

    setShortcutsModalOpen: (shortcutsModalOpen) => set({ shortcutsModalOpen }),

    setMetricsPanelOpen: (metricsPanelOpen) => set({ metricsPanelOpen }),

    setSetbackModalOpen: (setbackModalOpen) => set({ setbackModalOpen }),

    loadProjectData: (data, projectId) => {
      const nextId = projectId || generateProjectId(data.projectTitle);
      persistActiveProjectId(nextId);
      set({
        projectTitle: data.projectTitle,
        pixelsPerMeter: data.pixelsPerMeter,
        levels: data.levels,
        activeLevelId: data.activeLevelId,
        structuralGrid: data.structuralGrid,
        layers: data.layers.length > 0 ? data.layers : structuredClone(INITIAL_LAYERS),
        baseMap: data.baseMap,
        entities: data.entities,
        activeProjectId: nextId,
        selectedId: null,
        activeTool: 'select',
        workspaceView: '2d',
        calibration: createDefaultCalibration(),
        newProjectModalOpen: false,
        localDbModalOpen: false,
        saveStatus: 'saved',
        lastSavedAt: data.savedAt,
        past: [],
        future: [],
      });
    },

    loadTemplate: (templateId) => {
      const tpl =
        PROJECT_TEMPLATES.find((t) => t.id === templateId) ?? PROJECT_TEMPLATES[0];
      const built = tpl.build();
      const nextId = generateProjectId(built.projectTitle);
      persistActiveProjectId(nextId);
      const nextMode: WorkspaceMode =
        templateId === 'bubble-program'
          ? 'bubble-diagram'
          : templateId === 'residential-20x30' || templateId === 'commercial-corner'
            ? 'zoning'
            : 'site-analysis';
      const focused = applyModeLayerVisibility(
        built.layers,
        built.baseMap,
        nextMode
      );
      set({
        projectTitle: built.projectTitle,
        pixelsPerMeter: built.pixelsPerMeter,
        levels: built.levels,
        activeLevelId: built.levels[0].id,
        structuralGrid: {
          ...built.structuralGrid,
          enabled: false,
        },
        layers: focused.layers,
        baseMap: focused.baseMap,
        entities: built.entities,
        activeProjectId: nextId,
        selectedId: null,
        activeTool: 'select',
        activeMode: nextMode,
        workspaceView: '2d',
        calibration: createDefaultCalibration(),
        newProjectModalOpen: false,
        localDbModalOpen: false,
        past: [],
        future: [],
      });
    },

    setActiveLevelId: (levelId) =>
      set((state) => {
        const selected = state.entities.find((e) => e.id === state.selectedId);
        return {
          activeLevelId: levelId,
          selectedId: selected && selected.levelId === levelId ? state.selectedId : null,
        };
      }),

    addLevel: () =>
      set((state) => {
        const nextIdx = state.levels.length;
        const prev = state.levels[state.levels.length - 1];
        const elevationM = prev ? roundTo(prev.elevationM + prev.floorHeightM, 2) : 0;
        const padded = String(nextIdx).padStart(2, '0');
        const newLevel: LevelConfig = {
          id: `level-${Date.now()}`,
          name: `Level ${padded}`,
          shortName: `L${padded}`,
          elevationM,
          floorHeightM: 3.6,
        };
        return {
          past: pushHistory(state),
          future: [],
          levels: [...state.levels, newLevel],
          activeLevelId: newLevel.id,
          selectedId: null,
        };
      }),

    toggleOnionSkin: () =>
      set((state) => ({ onionSkinEnabled: !state.onionSkinEnabled })),

    updateStructuralGrid: (patch) =>
      set((state) => ({
        structuralGrid: { ...state.structuralGrid, ...patch },
      })),

    toggleLayerVisibility: (layerId) =>
      set((state) => {
        const layers = state.layers.map((layer) =>
          layer.id === layerId ? { ...layer, visible: !layer.visible } : layer
        );
        const baseMap =
          layerId === 'base-map' && state.baseMap
            ? { ...state.baseMap, visible: !state.baseMap.visible }
            : state.baseMap;
        const selectedEntity = state.entities.find(
          (e) => e.id === state.selectedId
        );
        const nextSelected =
          selectedEntity &&
          selectedEntity.layerId === layerId &&
          layers.find((l) => l.id === layerId)?.visible === false
            ? null
            : state.selectedId;
        return { layers, baseMap, selectedId: nextSelected };
      }),

    toggleLayerLock: (layerId) =>
      set((state) => {
        const layers = state.layers.map((layer) =>
          layer.id === layerId ? { ...layer, locked: !layer.locked } : layer
        );
        const baseMap =
          layerId === 'base-map' && state.baseMap
            ? { ...state.baseMap, locked: !state.baseMap.locked }
            : state.baseMap;
        return { layers, baseMap };
      }),

    showAllLayers: () =>
      set((state) => ({
        layers: state.layers.map((layer) => ({ ...layer, visible: true })),
        baseMap: state.baseMap ? { ...state.baseMap, visible: true } : null,
      })),

    focusActiveModeLayers: () =>
      set((state) => {
        const focused = applyModeLayerVisibility(
          state.layers,
          state.baseMap,
          state.activeMode
        );
        const selected = state.entities.find((e) => e.id === state.selectedId);
        const selectedLayerVisible = selected
          ? focused.layers.find((l) => l.id === selected.layerId)?.visible ?? true
          : false;
        return {
          layers: focused.layers,
          baseMap: focused.baseMap,
          selectedId: selectedLayerVisible ? state.selectedId : null,
        };
      }),

    updateBaseMapOpacity: (opacity) =>
      set((state) => ({
        baseMap: state.baseMap
          ? { ...state.baseMap, opacity: Math.min(1, Math.max(0.05, opacity)) }
          : null,
      })),

    importBaseMap: ({
      src,
      fileName,
      naturalWidth,
      naturalHeight,
      pixelsPerMeter: suppliedPpm,
      isCalibrated: suppliedCalibrated,
      sourceFormat,
      unitLabel,
      entityCount,
      layerCount,
    }) =>
      set((state) => {
        const past = pushHistory(state);
        const initialPpm =
          typeof suppliedPpm === 'number' && Number.isFinite(suppliedPpm) && suppliedPpm > 0
            ? roundTo(suppliedPpm, 3)
            : Math.max(1, roundTo(naturalWidth / 60, 2));
        const layers = state.layers.map((l) =>
          l.id === 'base-map' ? { ...l, visible: true, locked: true } : l
        );
        return {
          past,
          future: [],
          layers,
          pixelsPerMeter: initialPpm,
          baseMap: {
            src,
            fileName,
            naturalWidth,
            naturalHeight,
            x: 0,
            y: 0,
            opacity: sourceFormat === 'dxf' || sourceFormat === 'dwg' ? 0.96 : 0.92,
            visible: true,
            locked: true,
            isCalibrated: Boolean(suppliedCalibrated),
            sourceFormat,
            unitLabel,
            entityCount,
            layerCount,
          },
          selectedId: null,
          calibration: createDefaultCalibration(),
        };
      }),

    clearBaseMap: () =>
      set((state) => ({
        past: pushHistory(state),
        future: [],
        baseMap: null,
      })),

    restoreSampleBaseMap: () =>
      set((state) => ({
        past: pushHistory(state),
        future: [],
        baseMap: structuredClone(INITIAL_BASE_MAP),
        pixelsPerMeter: INITIAL_PIXELS_PER_METER,
        layers: state.layers.map((l) =>
          l.id === 'base-map' ? { ...l, visible: true, locked: true } : l
        ),
      })),

    addEntity: (entity) =>
      set((state) => {
        const past = pushHistory(state);
        const levelZs = state.entities
          .filter((e) => e.levelId === entity.levelId && e.zIndex !== undefined)
          .map((e) => e.zIndex as number);
        const nextEntity =
          levelZs.length > 0 && entity.zIndex === undefined
            ? { ...entity, zIndex: Math.max(...levelZs) + 1 }
            : entity;
        const fresh = withFreshMetrics(nextEntity);
        return {
          past,
          future: [],
          entities: syncSceneEntities([...state.entities, fresh], new Set([fresh.id])),
          selectedId: fresh.id,
        };
      }),

    reorderEntity: (id, action) =>
      set((state) => {
        const target = state.entities.find((e) => e.id === id);
        if (!target) return state;
        const levelEntities = state.entities.filter(
          (e) => e.levelId === target.levelId
        );
        if (levelEntities.length < 2) return state;
        const ordered = sortEntitiesForCanvas(levelEntities);
        const curIdx = ordered.findIndex((e) => e.id === id);
        if (curIdx === -1) return state;

        let nextIdx = curIdx;
        if (action === 'front') nextIdx = ordered.length - 1;
        else if (action === 'back') nextIdx = 0;
        else if (action === 'forward') nextIdx = Math.min(ordered.length - 1, curIdx + 1);
        else if (action === 'backward') nextIdx = Math.max(0, curIdx - 1);

        const allHaveExplicit = levelEntities.every((e) => e.zIndex !== undefined);
        if (nextIdx === curIdx && allHaveExplicit) return state;

        const moved = [...ordered];
        const [item] = moved.splice(curIdx, 1);
        moved.splice(nextIdx, 0, item);

        const zMap = new Map<string, number>();
        moved.forEach((e, idx) => zMap.set(e.id, idx));

        const past = pushHistory(state);
        const nextEntities = state.entities.map((e) =>
          zMap.has(e.id) ? { ...e, zIndex: zMap.get(e.id) } : e
        );
        return {
          past,
          future: [],
          entities: syncSceneEntities(nextEntities, new Set()),
        };
      }),

    moveEntityInOrder: (draggedId, targetId, position) =>
      set((state) => {
        if (draggedId === targetId) return state;
        const dragged = state.entities.find((e) => e.id === draggedId);
        const target = state.entities.find((e) => e.id === targetId);
        if (!dragged || !target || dragged.levelId !== target.levelId) return state;

        const levelEntities = state.entities.filter(
          (e) => e.levelId === dragged.levelId
        );
        if (levelEntities.length < 2) return state;

        // Visual order: index 0 = Front (highest zIndex), last = Back (lowest zIndex)
        const visualOrder = sortEntitiesForCanvas(levelEntities).reverse();
        const fromIdx = visualOrder.findIndex((e) => e.id === draggedId);
        if (fromIdx === -1) return state;

        const nextVisual = [...visualOrder];
        const [moved] = nextVisual.splice(fromIdx, 1);
        const targetIdx = nextVisual.findIndex((e) => e.id === targetId);
        if (targetIdx === -1) return state;

        const insertIdx = position === 'above' ? targetIdx : targetIdx + 1;
        nextVisual.splice(insertIdx, 0, moved);

        const unchanged = nextVisual.every((e, i) => e.id === visualOrder[i].id);
        const allHaveExplicit = levelEntities.every((e) => e.zIndex !== undefined);
        if (unchanged && allHaveExplicit) return state;

        // Convert visual Front->Back back to zIndex 0..n-1 (lowest = Back, highest = Front)
        const zMap = new Map<string, number>();
        const total = nextVisual.length;
        nextVisual.forEach((e, visualIdx) => {
          zMap.set(e.id, total - 1 - visualIdx);
        });

        const past = pushHistory(state);
        const nextEntities = state.entities.map((e) =>
          zMap.has(e.id) ? { ...e, zIndex: zMap.get(e.id) } : e
        );
        return {
          past,
          future: [],
          entities: syncSceneEntities(nextEntities, new Set()),
        };
      }),

    updateEntity: (id, patch, options) =>
      set((state) => {
        const recordHistory = options?.recordHistory ?? true;
        const oldEntity = state.entities.find((e) => e.id === id);
        let updatedEntity: CadEntity | undefined;
        let nextEntities = state.entities.map((entity) => {
          if (entity.id !== id) return entity;
          const merged = {
            ...entity,
            ...patch,
            style: patch.style
              ? { ...entity.style, ...patch.style }
              : entity.style,
          } as CadEntity;
          if (
            merged.type === 'bubble' &&
            merged.shape === 'polygon' &&
            merged.points &&
            merged.points.length >= 3 &&
            patch.points
          ) {
            const c = calculatePolygonCentroid(merged.points);
            merged.x = roundTo(c.x, 2);
            merged.y = roundTo(c.y, 2);
          }
          updatedEntity = withFreshMetrics(merged);
          return updatedEntity;
        });

        if (oldEntity && updatedEntity) {
          nextEntities = reprojectConnectorAnchorsForEntityChange(
            nextEntities,
            oldEntity,
            updatedEntity
          );
        }

        const affectsConnectors =
          'x' in patch ||
          'y' in patch ||
          'radius' in patch ||
          'widthM' in patch ||
          'heightM' in patch ||
          'shape' in patch ||
          'points' in patch ||
          'scale' in patch ||
          'anchorMode' in patch ||
          'sourceAnchor' in patch ||
          'targetAnchor' in patch;

        return {
          past: recordHistory ? pushHistory(state) : state.past,
          future: recordHistory ? [] : state.future,
          entities: syncSceneEntities(
            nextEntities,
            affectsConnectors ? new Set([id]) : new Set()
          ),
        };
      }),

    deleteEntity: (id) =>
      set((state) => {
        const target = state.entities.find((e) => e.id === id);
        if (!target) return state;
        const remaining = state.entities.filter(
          (e) =>
            e.id !== id &&
            !(e.type === 'connector' && (e.sourceId === id || e.targetId === id)) &&
            !(e.type === 'opening' && e.wallId === id)
        );
        return {
          past: pushHistory(state),
          future: [],
          entities: remaining,
          selectedId: remaining.some((e) => e.id === state.selectedId)
            ? state.selectedId
            : null,
        };
      }),

    deleteSelected: () => {
      const { selectedId, deleteEntity } = get();
      if (selectedId) {
        deleteEntity(selectedId);
      }
    },

    duplicateSelected: () =>
      set((state) => {
        if (!state.selectedId) return state;
        const orig = state.entities.find((e) => e.id === state.selectedId);
        if (!orig || orig.type === 'connector' || orig.type === 'opening') return state;
        const offset = 2.0;
        const newId = `${orig.type}-${Date.now()}`;
        let clone: CadEntity;
        if (orig.type === 'bubble' || orig.type === 'stamp') {
          if (
            orig.type === 'bubble' &&
            orig.shape === 'polygon' &&
            orig.points &&
            orig.points.length >= 3
          ) {
            clone = {
              ...structuredClone(orig),
              id: newId,
              label: `${orig.label} Copy`,
              x: roundTo(orig.x + offset, 2),
              y: roundTo(orig.y + offset, 2),
              points: orig.points.map((p) => ({
                x: roundTo(p.x + offset, 2),
                y: roundTo(p.y + offset, 2),
              })),
            };
          } else {
            clone = {
              ...structuredClone(orig),
              id: newId,
              label: `${orig.label} Copy`,
              x: roundTo(orig.x + offset, 2),
              y: roundTo(orig.y + offset, 2),
            };
          }
        } else if (
          orig.type === 'zone' ||
          orig.type === 'wall' ||
          orig.type === 'path' ||
          orig.type === 'contour' ||
          orig.type === 'parking'
        ) {
          clone = {
            ...structuredClone(orig),
            id: newId,
            label: `${orig.label} Copy`,
            points: orig.points.map((p) => ({
              x: roundTo(p.x + offset, 2),
              y: roundTo(p.y + offset, 2),
            })),
          };
        } else if (orig.type === 'line') {
          clone = {
            ...structuredClone(orig),
            id: newId,
            label: `${orig.label} Copy`,
            points: [
              {
                x: roundTo(orig.points[0].x + offset, 2),
                y: roundTo(orig.points[0].y + offset, 2),
              },
              {
                x: roundTo(orig.points[1].x + offset, 2),
                y: roundTo(orig.points[1].y + offset, 2),
              },
            ],
          };
        } else {
          clone = {
            ...structuredClone(orig),
            id: newId,
            label: `${orig.label} Copy`,
            x: roundTo(orig.x + offset, 2),
            y: roundTo(orig.y + offset, 2),
          };
        }
        return {
          past: pushHistory(state),
          future: [],
          entities: syncSceneEntities(
            [...state.entities, withFreshMetrics(clone)],
            new Set([newId])
          ),
          selectedId: newId,
        };
      }),

    convertBubbleToZone: (bubbleId) =>
      set((state) => {
        const bubble = state.entities.find(
          (e) => e.id === bubbleId && e.type === 'bubble'
        );
        if (!bubble || bubble.type !== 'bubble') return state;

        const targetArea = Math.max(0.5, bubble.metrics.areaSqM);
        const dims =
          bubble.shape === 'rounded-rect' && bubble.widthM && bubble.heightM
            ? { widthM: bubble.widthM, heightM: bubble.heightM }
            : computeRectDimensionsForArea(targetArea, 1.35);

        const halfW = dims.widthM / 2;
        const halfH = dims.heightM / 2;
        const preset =
          ZONE_CATEGORY_PRESETS.find((p) => p.id === bubble.zoneCategory) ?? null;

        const newId = `zone-${Date.now()}`;
        const newZone: ZoneEntity = withFreshMetrics({
          id: newId,
          type: 'zone',
          layerId: 'zoning',
          levelId: bubble.levelId,
          label: bubble.label,
          locked: bubble.locked,
          isSiteBoundary: false,
          zoneCategory: bubble.zoneCategory ?? 'public',
          targetAreaSqM: bubble.targetAreaSqM ?? roundTo(targetArea, 1),
          hatchPattern: preset?.hatchPattern ?? 'none',
          points:
            bubble.shape === 'polygon' && bubble.points && bubble.points.length >= 3
              ? bubble.points.map((p) => ({ x: roundTo(p.x, 2), y: roundTo(p.y, 2) }))
              : [
                  { x: roundTo(bubble.x - halfW, 2), y: roundTo(bubble.y - halfH, 2) },
                  { x: roundTo(bubble.x + halfW, 2), y: roundTo(bubble.y - halfH, 2) },
                  { x: roundTo(bubble.x + halfW, 2), y: roundTo(bubble.y + halfH, 2) },
                  { x: roundTo(bubble.x - halfW, 2), y: roundTo(bubble.y + halfH, 2) },
                ],
          style: {
            ...bubble.style,
            opacity: Math.min(0.75, bubble.style.opacity),
          },
          metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
        });

        const nextEntities = state.entities
          .map((e) => {
            if (e.id === bubbleId) return newZone;
            if (e.type === 'connector') {
              if (e.sourceId === bubbleId || e.targetId === bubbleId) {
                return {
                  ...e,
                  sourceId: e.sourceId === bubbleId ? newId : e.sourceId,
                  targetId: e.targetId === bubbleId ? newId : e.targetId,
                };
              }
            }
            return e;
          });

        return {
          past: pushHistory(state),
          future: [],
          entities: syncSceneEntities(nextEntities, new Set([newId])),
          selectedId: newId,
          activeMode: 'zoning',
        };
      }),

    applySetbackEnvelope: (setbacks) => {
      const state = get();
      const boundary = state.entities.find(
        (e): e is ZoneEntity => e.type === 'zone' && Boolean(e.isSiteBoundary)
      );
      if (!boundary) {
        return {
          ok: false,
          error: 'No Site Boundary found. Draw one in Site Analysis first.',
        };
      }
      const res = computeSetbackPolygon(boundary.points, setbacks);
      if (!res.ok) {
        return { ok: false, error: res.error };
      }

      const existingEnvelope = state.entities.find(
        (e): e is ZoneEntity => e.type === 'zone' && isBuildableEnvelopeEntity(e)
      );

      let nextEntities: CadEntity[];
      let selectedId: string;

      if (existingEnvelope) {
        selectedId = existingEnvelope.id;
        nextEntities = state.entities.map((e) =>
          e.id === existingEnvelope.id
            ? withFreshMetrics({
                ...existingEnvelope,
                isBuildableEnvelope: true,
                points: res.points,
                targetAreaSqM: res.areaSqM,
              })
            : e
        );
      } else {
        selectedId = `zone-envelope-${Date.now()}`;
        const envelope: ZoneEntity = withFreshMetrics({
          id: selectedId,
          type: 'zone',
          layerId: 'zoning',
          levelId: boundary.levelId,
          label: 'Buildable Envelope',
          locked: false,
          isSiteBoundary: false,
          isBuildableEnvelope: true,
          zoneCategory: 'public',
          targetAreaSqM: res.areaSqM,
          hatchPattern: 'none',
          points: res.points,
          style: {
            fill: '#e7f0e8',
            stroke: '#15803d',
            strokeWidth: 2,
            opacity: 0.45,
            dashed: true,
          },
          metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
        });
        const boundaryIdx = state.entities.findIndex((e) => e.id === boundary.id);
        if (boundaryIdx >= 0) {
          nextEntities = [
            ...state.entities.slice(0, boundaryIdx + 1),
            envelope,
            ...state.entities.slice(boundaryIdx + 1),
          ];
        } else {
          nextEntities = [envelope, ...state.entities];
        }
      }

      set({
        past: pushHistory(state),
        future: [],
        entities: syncSceneEntities(nextEntities, new Set([selectedId])),
        selectedId,
        setbackModalOpen: false,
        activeMode: 'zoning',
      });
      return { ok: true };
    },

    setCalibrationPoint: (worldPt) =>
      set((state) => {
        if (!state.calibration.pointA || state.calibration.pointB) {
          return {
            calibration: {
              pointA: worldPt,
              pointB: null,
              pixelDistance: 0,
              modalOpen: false,
            },
          };
        }
        const a = state.calibration.pointA;
        const worldDist = Math.hypot(worldPt.x - a.x, worldPt.y - a.y);
        if (worldDist < 0.05) {
          return state;
        }
        const pixelDistance = roundTo(worldDist * state.pixelsPerMeter, 2);
        return {
          calibration: {
            pointA: a,
            pointB: worldPt,
            pixelDistance,
            modalOpen: true,
          },
        };
      }),

    cancelCalibration: () =>
      set({
        calibration: createDefaultCalibration(),
        activeTool: 'select',
      }),

    applyCalibration: (realWorldDistanceMeters, rescaleExistingEntities) => {
      const state = get();
      const { pixelDistance } = state.calibration;
      if (!Number.isFinite(realWorldDistanceMeters) || realWorldDistanceMeters <= 0) {
        return { ok: false, error: 'Enter a positive distance in meters.' };
      }
      if (!Number.isFinite(pixelDistance) || pixelDistance <= 1) {
        return {
          ok: false,
          error: 'Pick two distinct points on the map before applying scale.',
        };
      }
      const nextPpm = calculatePixelsPerMeter(
        pixelDistance,
        realWorldDistanceMeters
      );
      const origin = state.baseMap
        ? { x: state.baseMap.x, y: state.baseMap.y }
        : { x: 0, y: 0 };

      const nextEntities = rescaleExistingEntities
        ? syncAllOpenings(
            rescaleEntitiesForCalibration(
              state.entities,
              origin,
              state.pixelsPerMeter,
              nextPpm
            )
          )
        : syncSceneEntities(state.entities);

      set({
        past: pushHistory(state),
        future: [],
        pixelsPerMeter: nextPpm,
        entities: nextEntities,
        baseMap: state.baseMap
          ? { ...state.baseMap, isCalibrated: true }
          : null,
        calibration: createDefaultCalibration(),
        activeTool: 'select',
      });
      return { ok: true };
    },

    setBaseMapScale: (nextPpm, rescaleExistingEntities = true, options) => {
      const clamped = Math.max(0.5, Math.min(2000, roundTo(nextPpm, 3)));
      if (!Number.isFinite(clamped)) return;
      const state = get();
      if (Math.abs(clamped - state.pixelsPerMeter) < 1e-4) return;
      const origin = state.baseMap
        ? { x: state.baseMap.x, y: state.baseMap.y }
        : { x: 0, y: 0 };
      const nextEntities = rescaleExistingEntities
        ? syncAllOpenings(
            rescaleEntitiesForCalibration(
              state.entities,
              origin,
              state.pixelsPerMeter,
              clamped
            )
          )
        : state.entities;
      set({
        ...(options?.recordHistory !== false
          ? { past: pushHistory(state), future: [] }
          : {}),
        pixelsPerMeter: clamped,
        entities: nextEntities,
        baseMap: state.baseMap
          ? { ...state.baseMap, isCalibrated: true }
          : null,
      });
    },

    scaleBaseMapToTargetArea: (
      targetAreaSqM,
      currentAreaSqM,
      rescaleExistingEntities = true
    ) => {
      const state = get();
      const nextPpm = calculatePixelsPerMeterForTargetArea(
        state.pixelsPerMeter,
        currentAreaSqM,
        targetAreaSqM
      );
      if (nextPpm === null) {
        return {
          ok: false,
          error: 'Enter a valid positive area and ensure a site boundary or zone exists.',
        };
      }
      const origin = state.baseMap
        ? { x: state.baseMap.x, y: state.baseMap.y }
        : { x: 0, y: 0 };
      const nextEntities = rescaleExistingEntities
        ? syncAllOpenings(
            rescaleEntitiesForCalibration(
              state.entities,
              origin,
              state.pixelsPerMeter,
              nextPpm
            )
          )
        : state.entities;
      set({
        past: pushHistory(state),
        future: [],
        pixelsPerMeter: nextPpm,
        entities: nextEntities,
        baseMap: state.baseMap
          ? { ...state.baseMap, isCalibrated: true }
          : null,
      });
      return { ok: true, nextPpm };
    },

    undo: () =>
      set((state) => {
        if (state.past.length === 0) return state;
        const previous = state.past[state.past.length - 1];
        const currentSnap = cloneSnapshot(state);
        return {
          entities: previous.entities,
          levels: previous.levels,
          structuralGrid: previous.structuralGrid,
          pixelsPerMeter: previous.pixelsPerMeter,
          baseMap: previous.baseMap,
          past: state.past.slice(0, -1),
          future: [currentSnap, ...state.future].slice(0, MAX_HISTORY),
          selectedId: previous.entities.some((e) => e.id === state.selectedId)
            ? state.selectedId
            : null,
        };
      }),

    redo: () =>
      set((state) => {
        if (state.future.length === 0) return state;
        const next = state.future[0];
        const currentSnap = cloneSnapshot(state);
        return {
          entities: next.entities,
          levels: next.levels,
          structuralGrid: next.structuralGrid,
          pixelsPerMeter: next.pixelsPerMeter,
          baseMap: next.baseMap,
          past: [...state.past, currentSnap].slice(-MAX_HISTORY),
          future: state.future.slice(1),
          selectedId: next.entities.some((e) => e.id === state.selectedId)
            ? state.selectedId
            : null,
        };
      }),

    resetWorkspace: () => {
      const focused = applyModeLayerVisibility(
        structuredClone(INITIAL_LAYERS),
        structuredClone(INITIAL_BASE_MAP),
        'bubble-diagram'
      );
      set({
        projectTitle: INITIAL_PROJECT_TITLE,
        activeMode: 'bubble-diagram',
        activeTool: 'select',
        activeStampKind: 'north-arrow',
        stampPaletteOpen: false,
        activeZoneCategory: 'public',
        activeWallThicknessM: 0.2,
        activeOpeningKind: 'swing-door',
        levels: structuredClone(INITIAL_LEVELS),
        activeLevelId: INITIAL_LEVELS[0].id,
        onionSkinEnabled: true,
        metricsPanelOpen: false,
        setbackModalOpen: false,
        structuralGrid: {
          ...structuredClone(INITIAL_STRUCTURAL_GRID),
          enabled: false,
        },
        layers: focused.layers,
        baseMap: focused.baseMap,
        entities: structuredClone(INITIAL_ENTITIES),
        selectedId: null,
        pixelsPerMeter: INITIAL_PIXELS_PER_METER,
        calibration: createDefaultCalibration(),
        past: [],
        future: [],
      });
    },
  };
});

export function getActiveModeDefinition(mode: WorkspaceMode) {
  return (
    WORKSPACE_MODES.find((m) => m.id === mode) ?? WORKSPACE_MODES[0]
  );
}
