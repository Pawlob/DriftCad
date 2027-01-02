import {
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  GripVertical,
  Lock,
  RotateCcw,
  Ruler,
  Shapes,
  SquareDashed,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { useCadStore } from '../store/useCadStore';
import {
  ZONE_CATEGORY_PRESETS,
  type ConnectorStyle,
  type CoreKind,
  type LayerId,
  type OpeningKind,
  type ParkingAngle,
  type PathKind,
  type SeasonPreset,
  type StampKind,
  type ZoneCategory,
} from '../types/cad';
import { CORE_LIBRARY } from '../utils/coreRenderer';
import {
  buildBubblePolygonPoints,
  computeBubbleRadiusForArea,
  computeRectDimensionsForArea,
  isBuildableEnvelopeEntity,
  roundTo,
  scaleBubblePolygonToArea,
  sortEntitiesForCanvas,
} from '../utils/geometry';
import { STAMP_LIBRARY } from '../utils/stampRenderer';
import {
  DEFAULT_AISLE_WIDTH_BY_ANGLE,
  computeParkingBay,
  computePolygonEdgesAndAngles,
  computePolylineSegmentsAndAngles,
  extendPolyline,
  setPolygonEdgeBearing,
  setPolygonEdgeLength,
  setPolylineSegmentBearing,
  setPolylineSegmentLength,
} from '../utils/step6Geometry';

import { ARCHITECTURAL_MARKER_PALETTE } from '../utils/sketchStyle';
import {
  getDefaultLayerVisibilityForMode,
  shouldShowBaseMapPanel,
} from '../utils/modeVisibility';

const FILL_SWATCHES = [
  ...ARCHITECTURAL_MARKER_PALETTE.map((c) => c.fill),
  '#dbeafe',
  '#dcfce7',
  '#fef3c7',
  '#fee2e2',
  '#e0e7ff',
  '#f1f5f9',
  '#ffffff',
];

const STROKE_SWATCHES = [
  '#141414',
  '#1d4ed8',
  '#15803d',
  '#b45309',
  '#b91c1c',
  '#0369a1',
  '#334155',
];

const CONNECTOR_STYLE_OPTIONS: {
  id: ConnectorStyle;
  label: string;
  desc: string;
}[] = [
  { id: 'direct-access', label: 'Direct Access', desc: 'Thick solid' },
  { id: 'visual-indirect', label: 'Visual / Indirect', desc: 'Dashed' },
  { id: 'acoustic-privacy', label: 'Acoustic / Privacy', desc: 'Wavy / Double-bar' },
  { id: 'directional-flow', label: 'Directional Flow', desc: 'Arrow flow' },
];

interface RightInspectorProps {
  onImportImageFile: (file: File) => void;
}

export function RightInspector({ onImportImageFile }: RightInspectorProps) {
  const activeMode = useCadStore((s) => s.activeMode);
  const layers = useCadStore((s) => s.layers);
  const entities = useCadStore((s) => s.entities);
  const selectedId = useCadStore((s) => s.selectedId);
  const baseMap = useCadStore((s) => s.baseMap);
  const pixelsPerMeter = useCadStore((s) => s.pixelsPerMeter);
  const updateEntity = useCadStore((s) => s.updateEntity);
  const deleteSelected = useCadStore((s) => s.deleteSelected);
  const duplicateSelected = useCadStore((s) => s.duplicateSelected);
  const moveEntityInOrder = useCadStore((s) => s.moveEntityInOrder);
  const toggleLayerVisibility = useCadStore((s) => s.toggleLayerVisibility);
  const toggleLayerLock = useCadStore((s) => s.toggleLayerLock);
  const showAllLayers = useCadStore((s) => s.showAllLayers);
  const focusActiveModeLayers = useCadStore((s) => s.focusActiveModeLayers);
  const updateBaseMapOpacity = useCadStore((s) => s.updateBaseMapOpacity);
  const clearBaseMap = useCadStore((s) => s.clearBaseMap);
  const restoreSampleBaseMap = useCadStore((s) => s.restoreSampleBaseMap);
  const setActiveTool = useCadStore((s) => s.setActiveTool);
  const convertBubbleToZone = useCadStore((s) => s.convertBubbleToZone);
  const setSetbackModalOpen = useCadStore((s) => s.setSetbackModalOpen);
  const levels = useCadStore((s) => s.levels);
  const structuralGrid = useCadStore((s) => s.structuralGrid);
  const updateStructuralGrid = useCadStore((s) => s.updateStructuralGrid);
  const activeWallThicknessM = useCadStore((s) => s.activeWallThicknessM);
  const setActiveWallThicknessM = useCadStore((s) => s.setActiveWallThicknessM);
  const setSelectedId = useCadStore((s) => s.setSelectedId);
  const activeLevelId = useCadStore((s) => s.activeLevelId);
  const setActiveLevelId = useCadStore((s) => s.setActiveLevelId);
  const deleteEntity = useCadStore((s) => s.deleteEntity);
  const setBaseMapScale = useCadStore((s) => s.setBaseMapScale);
  const scaleBaseMapToTargetArea = useCadStore((s) => s.scaleBaseMapToTargetArea);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const stampImageInputRef = useRef<HTMLInputElement>(null);
  const [activeInspectorTab, setActiveInspectorTab] = useState<'properties' | 'layers'>('properties');
  const [expandedLayers, setExpandedLayers] = useState<Record<string, boolean>>({});
  const [layersViewMode, setLayersViewMode] = useState<'layers' | 'stack'>('layers');
  const [dragEntityId, setDragEntityId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    id: string;
    position: 'above' | 'below';
  } | null>(null);
  const [targetAreaInput, setTargetAreaInput] = useState('');
  const [scaleWithMap, setScaleWithMap] = useState(true);
  const [scaleFeedback, setScaleFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const toggleLayerExpanded = (layerId: LayerId) => {
    setExpandedLayers((prev) => ({ ...prev, [layerId]: !prev[layerId] }));
  };

  const selected = entities.find((e) => e.id === selectedId) ?? null;

  // Reference polygon for exact-area base map calibration:
  // prefer currently selected zone/polygon, otherwise primary site boundary on any level
  const referenceAreaEntity =
    (selected && selected.type === 'zone' ? selected : null) ??
    entities.find((e) => e.type === 'zone' && e.isSiteBoundary) ??
    entities.find((e) => e.type === 'zone') ??
    null;

  const totalZoneArea = entities
    .filter(
      (e) =>
        e.type === 'zone' &&
        !e.isSiteBoundary &&
        !isBuildableEnvelopeEntity(e)
    )
    .reduce((sum, e) => sum + e.metrics.areaSqM, 0);
  const totalBubbleArea = entities
    .filter((e) => e.type === 'bubble')
    .reduce((sum, e) => sum + e.metrics.areaSqM, 0);
  const totalSiteArea = entities
    .filter((e) => e.type === 'zone' && e.isSiteBoundary)
    .reduce((sum, e) => sum + e.metrics.areaSqM, 0);
  const bubbleCount = entities.filter((e) => e.type === 'bubble').length;
  const wallCount = entities.filter((e) => e.type === 'wall').length;
  const baseMapLayerVisible =
    layers.find((l) => l.id === 'base-map')?.visible ?? false;
  const showBaseMapSection = shouldShowBaseMapPanel(
    activeMode,
    baseMapLayerVisible
  );
  const allLayersVisible = layers.every((l) => l.visible);
  const modeDefaults = getDefaultLayerVisibilityForMode(activeMode);
  const matchesModeFocus = layers.every(
    (l) => l.visible === (modeDefaults[l.id] ?? l.visible)
  );

  const entityCountByLayer = (layerId: LayerId) => {
    if (layerId === 'base-map') return baseMap ? 1 : 0;
    return entities.filter((e) => e.layerId === layerId).length;
  };

  const applyTargetAreaResize = (targetArea: number) => {
    if (!selected || selected.type !== 'bubble') return;
    if (!Number.isFinite(targetArea) || targetArea < 1) return;

    if (selected.shape === 'polygon' && selected.points && selected.points.length >= 3) {
      const scaled = scaleBubblePolygonToArea(selected.points, targetArea);
      updateEntity(selected.id, {
        targetAreaSqM: roundTo(targetArea, 1),
        points: scaled.points,
        x: scaled.center.x,
        y: scaled.center.y,
        radius: scaled.radius,
      });
    } else if (selected.shape === 'rounded-rect') {
      const currentW = selected.widthM ?? selected.radius * 2.2;
      const currentH = selected.heightM ?? selected.radius * 1.6;
      const aspect = currentH > 0.1 ? currentW / currentH : 1.4;
      const dims = computeRectDimensionsForArea(targetArea, aspect);
      updateEntity(selected.id, {
        targetAreaSqM: roundTo(targetArea, 1),
        widthM: dims.widthM,
        heightM: dims.heightM,
      });
    } else {
      const r = roundTo(computeBubbleRadiusForArea(targetArea), 2);
      updateEntity(selected.id, {
        targetAreaSqM: roundTo(targetArea, 1),
        radius: r,
      });
    }
  };

  const typeLabel = !selected
    ? ''
    : selected.type === 'bubble'
      ? selected.shape === 'polygon'
        ? 'Irregular Bubble'
        : selected.shape === 'rounded-rect'
          ? 'Program Box'
          : 'Program Bubble'
      : selected.type === 'zone'
        ? selected.isSiteBoundary
          ? 'Site Boundary'
          : isBuildableEnvelopeEntity(selected)
            ? 'Buildable Site Floor'
            : 'Polygon / Zone'
        : selected.type === 'wall'
          ? 'Parametric Wall'
          : selected.type === 'opening'
            ? selected.openingKind === 'window'
              ? 'Window Opening'
              : selected.openingKind === 'sliding-door'
                ? 'Sliding Door'
                : 'Swing Door'
            : selected.type === 'line'
              ? 'Line / Arrow'
              : selected.type === 'stamp'
                ? 'Architectural Stamp'
                : selected.type === 'connector'
                  ? 'Adjacency Connector'
                  : selected.type === 'path'
                    ? selected.pathKind === 'vehicular'
                      ? 'Vehicular Road / Driveway'
                      : 'Pedestrian Walkway'
                    : selected.type === 'core'
                      ? 'Schematic Core / Block'
                      : selected.type === 'parking'
                        ? 'Parking Bay Generator'
                        : selected.type === 'room-tag'
                          ? 'Room Tag / Space Label'
                          : selected.type === 'contour'
                            ? 'Contour Line (Topography)'
                            : 'Text / Label';

  const sourceEntity =
    selected?.type === 'connector'
      ? entities.find((e) => e.id === selected.sourceId)
      : null;
  const targetEntity =
    selected?.type === 'connector'
      ? entities.find((e) => e.id === selected.targetId)
      : null;

  return (
    <aside
      aria-label="Inspector and layers panel"
      data-tour="inspector"
      className="w-72 shrink-0 h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-700/80 flex flex-col overflow-hidden select-none z-10 transition-colors"
    >
      {/* Inspector Tab Bar: Properties | Layers */}
      <div
        role="tablist"
        aria-label="Inspector tabs"
        className="shrink-0 grid grid-cols-2 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-slate-900"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeInspectorTab === 'properties'}
          data-testid="inspector-tab-properties"
          onClick={() => setActiveInspectorTab('properties')}
          className={`h-9 px-3 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
            activeInspectorTab === 'properties'
              ? 'border-blue-600 text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          Properties
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeInspectorTab === 'layers'}
          data-testid="inspector-tab-layers"
          onClick={() => setActiveInspectorTab('layers')}
          className={`h-9 px-3 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5 ${
            activeInspectorTab === 'layers'
              ? 'border-blue-600 text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <span>Layers</span>
          <span className="font-mono text-[10px] font-normal tabular-nums text-slate-400 dark:text-slate-500">
            {entities.length}
          </span>
        </button>
      </div>

      {/* Dedicated Scroll Container: Properties Tab */}
      <div
        role="tabpanel"
        aria-label="Properties"
        className={`flex-1 min-h-0 overflow-y-auto studio-scroll divide-y divide-slate-200 dark:divide-slate-700/80 ${
          activeInspectorTab === 'properties' ? 'block' : 'hidden'
        }`}
      >
        {/* Section 1: Selected Object Properties OR Workspace Summary */}
        <section className="p-3.5 space-y-3">
          {selected ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Properties
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{typeLabel}</p>
                </div>
                <div className="flex items-center gap-1">
                  {selected.type !== 'connector' && selected.type !== 'opening' && (
                    <button
                      type="button"
                      onClick={duplicateSelected}
                      title="Duplicate (Ctrl+D)"
                      aria-label="Duplicate selected object"
                      className="w-7 h-7 rounded flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={deleteSelected}
                    title="Delete (Backspace)"
                    aria-label="Delete selected object"
                    className="w-7 h-7 rounded flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-red-50 dark:hover:bg-red-950/60 hover:text-red-700 dark:hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Label & Layer */}
              <div className="space-y-2.5">
                <div>
                  <label
                    htmlFor="inspector-label"
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                  >
                    Label name
                  </label>
                  <input
                    id="inspector-label"
                    type="text"
                    value={selected.label}
                    onChange={(e) =>
                      updateEntity(
                        selected.id,
                        { label: e.target.value },
                        { recordHistory: false }
                      )
                    }
                    className="w-full h-8 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/80 focus:bg-white dark:focus:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>

                {selected.type === 'label' && (
                  <div>
                    <label
                      htmlFor="inspector-text-content"
                      className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                    >
                      Annotation text
                    </label>
                    <textarea
                      id="inspector-text-content"
                      rows={3}
                      value={selected.text}
                      onChange={(e) =>
                        updateEntity(
                          selected.id,
                          { text: e.target.value },
                          { recordHistory: false }
                        )
                      }
                      className="w-full p-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/80 focus:bg-white dark:focus:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 resize-none"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label
                      htmlFor="inspector-layer"
                      className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                    >
                      Layer
                    </label>
                    <select
                      id="inspector-layer"
                      value={selected.layerId}
                      onChange={(e) =>
                        updateEntity(selected.id, {
                          layerId: e.target.value as Exclude<LayerId, 'base-map'>,
                        })
                      }
                      className="w-full h-8 px-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/80 focus:bg-white dark:focus:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                    >
                      {layers
                        .filter((l) => !l.isBaseMap)
                        .map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.name}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="inspector-level"
                      className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                    >
                      Level
                    </label>
                    <select
                      id="inspector-level"
                      value={selected.levelId}
                      onChange={(e) =>
                        updateEntity(selected.id, {
                          levelId: e.target.value,
                        })
                      }
                      className="w-full h-8 px-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/80 focus:bg-white dark:focus:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                    >
                      {levels.map((lvl) => (
                        <option key={lvl.id} value={lvl.id}>
                          {lvl.shortName}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* --- BUBBLE SPECIAL CONTROLS (Shape + Target Area vs Drawn Area) --- */}
              {selected.type === 'bubble' && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200/70 dark:border-slate-700">
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          selected.shape === 'rounded-rect' ||
                          selected.shape === 'polygon'
                        ) {
                          const area = selected.metrics.areaSqM;
                          updateEntity(selected.id, {
                            shape: 'circle',
                            radius: roundTo(computeBubbleRadiusForArea(area), 2),
                            points: undefined,
                          });
                        }
                      }}
                      className={`flex-1 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                        selected.shape !== 'rounded-rect' &&
                        selected.shape !== 'polygon'
                          ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Circle
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (selected.shape !== 'rounded-rect') {
                          const area = selected.metrics.areaSqM;
                          const dims = computeRectDimensionsForArea(area, 1.35);
                          updateEntity(selected.id, {
                            shape: 'rounded-rect',
                            widthM: dims.widthM,
                            heightM: dims.heightM,
                            points: undefined,
                          });
                        }
                      }}
                      className={`flex-1 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                        selected.shape === 'rounded-rect'
                          ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Rounded Rect
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (selected.shape !== 'polygon') {
                          const sides = selected.shape === 'rounded-rect' ? 4 : 8;
                          updateEntity(selected.id, {
                            shape: 'polygon',
                            points: buildBubblePolygonPoints(selected, sides),
                          });
                        }
                      }}
                      className={`flex-1 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                        selected.shape === 'polygon'
                          ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Irregular
                    </button>
                  </div>

                  {/* Target Area vs Drawn Area */}
                  <div className="bg-slate-50 dark:bg-slate-800/70 rounded border border-slate-200/80 dark:border-slate-700/80 p-2.5 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <label
                        htmlFor="inspector-target-area"
                        className="font-medium text-slate-700"
                      >
                        Target Area (m²)
                      </label>
                      {selected.targetAreaSqM !== undefined && (
                        <span
                          className={`font-mono text-[10px] tabular-nums font-medium ${
                            Math.abs(
                              selected.metrics.areaSqM - selected.targetAreaSqM
                            ) <= Math.max(1.5, selected.targetAreaSqM * 0.04)
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {selected.metrics.areaSqM - selected.targetAreaSqM >= 0
                            ? '+'
                            : ''}
                          {(
                            selected.metrics.areaSqM - selected.targetAreaSqM
                          ).toFixed(1)}{' '}
                          m²
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="inspector-target-area"
                        type="number"
                        step="1"
                        min="1"
                        placeholder="e.g. 120"
                        value={selected.targetAreaSqM ?? ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '') {
                            updateEntity(
                              selected.id,
                              { targetAreaSqM: undefined },
                              { recordHistory: false }
                            );
                          } else {
                            const num = Number(val);
                            if (Number.isFinite(num) && num > 0) {
                              updateEntity(
                                selected.id,
                                { targetAreaSqM: num },
                                { recordHistory: false }
                              );
                            }
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && selected.targetAreaSqM) {
                            applyTargetAreaResize(selected.targetAreaSqM);
                          }
                        }}
                        className="flex-1 min-w-0 h-7 px-2 font-mono text-xs tabular-nums bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                      />
                      <button
                        type="button"
                        disabled={
                          !selected.targetAreaSqM || selected.targetAreaSqM < 1
                        }
                        onClick={() => {
                          if (selected.targetAreaSqM) {
                            applyTargetAreaResize(selected.targetAreaSqM);
                          }
                        }}
                        className="h-7 px-2.5 rounded bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 text-white text-[11px] font-medium whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                      >
                        Match
                      </button>
                    </div>
                  </div>

                  {/* Bubble-to-Zone Converter */}
                  <button
                    type="button"
                    onClick={() => convertBubbleToZone(selected.id)}
                    className="w-full h-8 px-3 rounded border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Shapes className="w-3.5 h-3.5" />
                    <span>
                      {selected.shape === 'polygon'
                        ? 'Convert to Irregular Zone'
                        : 'Convert to Orthogonal Zone'}
                    </span>
                  </button>
                </div>
              )}

              {/* --- ZONE SPECIAL CONTROLS (Category Preset, Hatch, Target Area, Setback) --- */}
              {selected.type === 'zone' && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  {selected.isSiteBoundary ? (
                    <button
                      type="button"
                      onClick={() => setSetbackModalOpen(true)}
                      className="w-full h-8 px-3 rounded border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <SquareDashed className="w-3.5 h-3.5" />
                      <span>Generate Setback Envelope</span>
                    </button>
                  ) : (
                    <>
                      <div>
                        <label
                          htmlFor="inspector-zone-category"
                          className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                        >
                          Zone category
                        </label>
                        <select
                          id="inspector-zone-category"
                          value={selected.zoneCategory ?? 'public'}
                          onChange={(e) => {
                            const cat = e.target.value as ZoneCategory;
                            const preset = ZONE_CATEGORY_PRESETS.find(
                              (p) => p.id === cat
                            );
                            if (preset) {
                              updateEntity(selected.id, {
                                zoneCategory: cat,
                                hatchPattern: preset.hatchPattern,
                                style: {
                                  fill: preset.fill,
                                  stroke: preset.stroke,
                                },
                              });
                            }
                          }}
                          className="w-full h-8 px-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/80 focus:bg-white dark:focus:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                        >
                          {ZONE_CATEGORY_PRESETS.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Hatch pattern
                        </div>
                        <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200/70 dark:border-slate-700">
                          {(['none', 'diagonal', 'cross', 'dots'] as const).map(
                            (pat) => (
                              <button
                                key={pat}
                                type="button"
                                onClick={() =>
                                  updateEntity(selected.id, {
                                    hatchPattern: pat,
                                  })
                                }
                                className={`flex-1 py-1 text-[10px] font-medium capitalize rounded cursor-pointer ${
                                  (selected.hatchPattern ?? 'none') === pat
                                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                                    : 'text-slate-600'
                                }`}
                              >
                                {pat}
                              </button>
                            )
                          )}
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="inspector-zone-target"
                          className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                        >
                          Target Area (m²)
                        </label>
                        <input
                          id="inspector-zone-target"
                          type="number"
                          step="1"
                          min="1"
                          placeholder="Optional target m²"
                          value={selected.targetAreaSqM ?? ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateEntity(
                              selected.id,
                              {
                                targetAreaSqM:
                                  val === '' ? undefined : Number(val),
                              },
                              { recordHistory: false }
                            );
                          }}
                          className="w-full h-7 px-2 font-mono text-xs tabular-nums bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                        />
                      </div>
                    </>
                  )}

                  {/* Edge-by-Edge Length, Bearing & Interior Corner Angle Editor */}
                  <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-slate-700 dark:text-slate-200">
                        Edges ({selected.points.length} sides)
                      </span>
                      <span className="text-[10px] text-slate-400">
                        + mid · Alt-click del
                      </span>
                    </div>
                    <div className="max-h-40 overflow-y-auto studio-scroll space-y-1 pr-0.5">
                      {computePolygonEdgesAndAngles(selected.points).map((edge) => (
                        <div
                          key={edge.index}
                          className="grid grid-cols-[26px_1fr_1fr_34px] items-center gap-1 text-[10px] font-mono tabular-nums"
                        >
                          <span className="text-slate-500">
                            E{edge.index + 1}
                          </span>
                          <input
                            type="number"
                            step="0.1"
                            min="0.5"
                            aria-label={`Edge ${edge.index + 1} length in meters`}
                            value={edge.lengthM}
                            onChange={(e) => {
                              const len = Number(e.target.value);
                              if (Number.isFinite(len) && len >= 0.5) {
                                updateEntity(selected.id, {
                                  points: setPolygonEdgeLength(
                                    selected.points,
                                    edge.index,
                                    len
                                  ),
                                });
                              }
                            }}
                            title="Length (m)"
                            className="h-6 px-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                          />
                          <input
                            type="number"
                            step="1"
                            aria-label={`Edge ${edge.index + 1} bearing in degrees`}
                            value={edge.bearingDeg}
                            onChange={(e) => {
                              const b = Number(e.target.value);
                              if (Number.isFinite(b)) {
                                updateEntity(selected.id, {
                                  points: setPolygonEdgeBearing(
                                    selected.points,
                                    edge.index,
                                    b
                                  ),
                                });
                              }
                            }}
                            title="Bearing (°)"
                            className="h-6 px-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                          />
                          <span
                            className="text-right text-slate-500 dark:text-slate-400"
                            title="Interior corner angle"
                          >
                            {edge.interiorAngleAtStartDeg.toFixed(0)}°
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* --- PATH SPECIAL CONTROLS (Vehicular / Pedestrian) --- */}
              {selected.type === 'path' && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label
                        htmlFor="inspector-path-kind"
                        className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                      >
                        Path type
                      </label>
                      <select
                        id="inspector-path-kind"
                        value={selected.pathKind}
                        onChange={(e) => {
                          const pk = e.target.value as PathKind;
                          updateEntity(selected.id, {
                            pathKind: pk,
                            widthM: pk === 'vehicular' ? 6.0 : 2.0,
                            showCenterline: pk === 'vehicular',
                            showArrows: pk === 'vehicular',
                            style:
                              pk === 'vehicular'
                                ? { fill: '#475569', stroke: '#1e293b' }
                                : { fill: '#e7e5e4', stroke: '#78716c' },
                          });
                        }}
                        className="w-full h-8 px-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                      >
                        <option value="vehicular">Vehicular Road</option>
                        <option value="pedestrian">Pedestrian Walkway</option>
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="inspector-path-width"
                        className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                      >
                        Width (m)
                      </label>
                      <input
                        id="inspector-path-width"
                        type="number"
                        step="0.2"
                        min="0.8"
                        max="20"
                        value={selected.widthM}
                        onChange={(e) => {
                          const w = Number(e.target.value);
                          if (Number.isFinite(w) && w >= 0.8) {
                            updateEntity(selected.id, { widthM: w });
                          }
                        }}
                        className="w-full h-8 px-2 font-mono text-xs tabular-nums bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(selected.curved)}
                        onChange={(e) =>
                          updateEntity(selected.id, { curved: e.target.checked })
                        }
                        className="accent-blue-700"
                      />
                      <span>Curved fillets</span>
                    </label>
                    {selected.pathKind === 'vehicular' && (
                      <>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(selected.oneWay)}
                            onChange={(e) =>
                              updateEntity(selected.id, {
                                oneWay: e.target.checked,
                              })
                            }
                            className="accent-blue-700"
                          />
                          <span>One-way</span>
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={selected.showCenterline ?? true}
                            onChange={(e) =>
                              updateEntity(selected.id, {
                                showCenterline: e.target.checked,
                              })
                            }
                            className="accent-blue-700"
                          />
                          <span>Centerline</span>
                        </label>
                      </>
                    )}
                  </div>
                  {selected.pathKind === 'vehicular' && (
                    <label className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selected.showArrows ?? true}
                        onChange={(e) =>
                          updateEntity(selected.id, {
                            showArrows: e.target.checked,
                          })
                        }
                        className="accent-blue-700"
                      />
                      <span>Direction arrows</span>
                    </label>
                  )}
                  {selected.curved && (
                    <div>
                      <div className="flex items-center justify-between text-[11px] mb-1">
                        <label htmlFor="inspector-fillet" className="text-slate-600 dark:text-slate-300">
                          Corner fillet radius
                        </label>
                        <span className="font-mono tabular-nums">
                          {(selected.filletRadiusM ?? 2.5).toFixed(1)} m
                        </span>
                      </div>
                      <input
                        id="inspector-fillet"
                        type="range"
                        min="0.5"
                        max="12"
                        step="0.5"
                        value={selected.filletRadiusM ?? 2.5}
                        onChange={(e) =>
                          updateEntity(
                            selected.id,
                            { filletRadiusM: Number(e.target.value) },
                            { recordHistory: false }
                          )
                        }
                        className="w-full accent-blue-700 cursor-pointer"
                      />
                    </div>
                  )}

                  {/* Segment-by-Segment Length, Bearing & Bend Angle Editor (matches Site Boundary) */}
                  <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-slate-700 dark:text-slate-200">
                        Segments ({Math.max(0, selected.points.length - 1)})
                      </span>
                      <span className="text-[10px] text-slate-400">
                        + mid · Alt-click del
                      </span>
                    </div>
                    <div className="max-h-40 overflow-y-auto studio-scroll space-y-1 pr-0.5">
                      {computePolylineSegmentsAndAngles(selected.points).map((seg) => (
                        <div
                          key={seg.index}
                          className="grid grid-cols-[26px_1fr_1fr_34px] items-center gap-1 text-[10px] font-mono tabular-nums"
                        >
                          <span className="text-slate-500">
                            S{seg.index + 1}
                          </span>
                          <input
                            type="number"
                            step="0.1"
                            min="0.2"
                            aria-label={`Segment ${seg.index + 1} length in meters`}
                            value={seg.lengthM}
                            onChange={(e) => {
                              const len = Number(e.target.value);
                              if (Number.isFinite(len) && len >= 0.2) {
                                updateEntity(selected.id, {
                                  points: setPolylineSegmentLength(
                                    selected.points,
                                    seg.index,
                                    len
                                  ),
                                });
                              }
                            }}
                            title="Length (m)"
                            className="h-6 px-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                          />
                          <input
                            type="number"
                            step="1"
                            aria-label={`Segment ${seg.index + 1} bearing in degrees`}
                            value={seg.bearingDeg}
                            onChange={(e) => {
                              const b = Number(e.target.value);
                              if (Number.isFinite(b)) {
                                updateEntity(selected.id, {
                                  points: setPolylineSegmentBearing(
                                    selected.points,
                                    seg.index,
                                    b
                                  ),
                                });
                              }
                            }}
                            title="Bearing (°)"
                            className="h-6 px-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                          />
                          <span
                            className="text-right text-slate-500 dark:text-slate-400"
                            title="Corner bend angle at segment start"
                          >
                            {seg.cornerAngleAtStartDeg === null
                              ? '—'
                              : `${seg.cornerAngleAtStartDeg.toFixed(0)}°`}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="flex items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          updateEntity(selected.id, {
                            points: extendPolyline(selected.points, 6),
                          })
                        }
                        className="flex-1 h-7 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        + Extend 6m
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateEntity(selected.id, {
                            points: [...selected.points].reverse(),
                          })
                        }
                        className="flex-1 h-7 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        Reverse
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* --- CORE / SCHEMATIC COMPONENT CONTROLS --- */}
              {selected.type === 'core' && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <div>
                    <label
                      htmlFor="inspector-core-kind"
                      className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                    >
                      Component type
                    </label>
                    <select
                      id="inspector-core-kind"
                      value={selected.coreKind}
                      onChange={(e) =>
                        updateEntity(selected.id, {
                          coreKind: e.target.value as CoreKind,
                        })
                      }
                      className="w-full h-8 px-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                    >
                      {CORE_LIBRARY.map((c) => (
                        <option key={c.kind} value={c.kind}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="block text-[10px] text-slate-500 mb-0.5">
                        Width (m)
                      </span>
                      <input
                        type="number"
                        step="0.2"
                        min="0.8"
                        max="20"
                        value={selected.widthM}
                        onChange={(e) => {
                          const w = Number(e.target.value);
                          if (Number.isFinite(w) && w >= 0.8) {
                            updateEntity(selected.id, { widthM: w });
                          }
                        }}
                        className="w-full h-7 px-2 font-mono text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                      />
                    </label>
                    <label className="block">
                      <span className="block text-[10px] text-slate-500 mb-0.5">
                        Depth (m)
                      </span>
                      <input
                        type="number"
                        step="0.2"
                        min="0.8"
                        max="20"
                        value={selected.depthM}
                        onChange={(e) => {
                          const d = Number(e.target.value);
                          if (Number.isFinite(d) && d >= 0.8) {
                            updateEntity(selected.id, { depthM: d });
                          }
                        }}
                        className="w-full h-7 px-2 font-mono text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                      />
                    </label>
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <label htmlFor="inspector-core-rot" className="text-slate-600 dark:text-slate-300">
                        Rotation
                      </label>
                      <span className="font-mono tabular-nums">
                        {Math.round(selected.rotationDeg)}°
                      </span>
                    </div>
                    <input
                      id="inspector-core-rot"
                      type="range"
                      min="0"
                      max="360"
                      step="15"
                      value={((selected.rotationDeg % 360) + 360) % 360}
                      onChange={(e) =>
                        updateEntity(
                          selected.id,
                          { rotationDeg: Number(e.target.value) },
                          { recordHistory: false }
                        )
                      }
                      className="w-full accent-blue-700 cursor-pointer"
                    />
                  </div>
                  {selected.coreKind.startsWith('stair-') && (
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="block text-[10px] text-slate-500 mb-0.5">
                          Risers
                        </span>
                        <input
                          type="number"
                          min="6"
                          max="40"
                          value={selected.riserCount ?? 18}
                          onChange={(e) =>
                            updateEntity(selected.id, {
                              riserCount: Number(e.target.value),
                            })
                          }
                          className="w-full h-7 px-2 font-mono text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                        />
                      </label>
                      <div className="flex flex-col justify-end">
                        <div className="flex gap-1">
                          {(['UP', 'DN'] as const).map((dir) => (
                            <button
                              key={dir}
                              type="button"
                              onClick={() =>
                                updateEntity(selected.id, { direction: dir })
                              }
                              className={`flex-1 h-7 text-[11px] font-medium rounded border cursor-pointer ${
                                (selected.direction ?? 'UP') === dir
                                  ? 'bg-blue-700 text-white border-blue-700'
                                  : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {dir}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* --- PARKING BAY CONTROLS --- */}
              {selected.type === 'parking' && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <div>
                    <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Stall angle
                    </div>
                    <div className="flex gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200/70 dark:border-slate-700">
                      {([90, 60, 45] as ParkingAngle[]).map((ang) => (
                        <button
                          key={ang}
                          type="button"
                          onClick={() =>
                            updateEntity(selected.id, {
                              angleDeg: ang,
                              ...(selected.includeAisle
                                ? { aisleWidthM: DEFAULT_AISLE_WIDTH_BY_ANGLE[ang] }
                                : {}),
                            })
                          }
                          className={`flex-1 py-1 text-[11px] font-mono rounded cursor-pointer ${
                            selected.angleDeg === ang
                              ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-semibold shadow-xs'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {ang}°
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="block text-[10px] text-slate-500 mb-0.5">
                        Stall W (m)
                      </span>
                      <input
                        type="number"
                        step="0.1"
                        min="2.0"
                        max="4.0"
                        value={selected.stallWidthM}
                        onChange={(e) =>
                          updateEntity(selected.id, {
                            stallWidthM: Number(e.target.value),
                          })
                        }
                        className="w-full h-7 px-2 font-mono text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                      />
                    </label>
                    <label className="block">
                      <span className="block text-[10px] text-slate-500 mb-0.5">
                        Stall L (m)
                      </span>
                      <input
                        type="number"
                        step="0.2"
                        min="3.5"
                        max="20"
                        value={selected.stallLengthM}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (Number.isFinite(val)) {
                            updateEntity(selected.id, {
                              stallLengthM: Math.min(20, Math.max(3.5, val)),
                            });
                          }
                        }}
                        className="w-full h-7 px-2 font-mono text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                      />
                    </label>
                  </div>
                  <div className="space-y-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(selected.includeAisle)}
                          onChange={(e) =>
                            updateEntity(selected.id, {
                              includeAisle: e.target.checked,
                              aisleWidthM:
                                selected.aisleWidthM ??
                                DEFAULT_AISLE_WIDTH_BY_ANGLE[selected.angleDeg],
                              doubleLoaded: e.target.checked
                                ? (selected.doubleLoaded ?? true)
                                : false,
                            })
                          }
                          className="accent-blue-700"
                        />
                        <span>Drive aisle</span>
                      </label>
                      {selected.includeAisle && (
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(selected.doubleLoaded)}
                            onChange={(e) =>
                              updateEntity(selected.id, {
                                doubleLoaded: e.target.checked,
                              })
                            }
                            className="accent-blue-700"
                          />
                          <span>Both sides</span>
                        </label>
                      )}
                    </div>
                    {selected.includeAisle && (
                      <label className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                        <span>Aisle width (m)</span>
                        <input
                          type="number"
                          step="0.5"
                          min="3.0"
                          max="12.0"
                          value={
                            selected.aisleWidthM ??
                            DEFAULT_AISLE_WIDTH_BY_ANGLE[selected.angleDeg]
                          }
                          onChange={(e) => {
                            const w = Number(e.target.value);
                            if (Number.isFinite(w)) {
                              updateEntity(selected.id, {
                                aisleWidthM: Math.min(12, Math.max(3, w)),
                              });
                            }
                          }}
                          className="w-20 h-7 px-2 font-mono text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-right"
                        />
                      </label>
                    )}
                    <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-slate-600 dark:text-slate-300 pt-0.5">
                      <input
                        type="checkbox"
                        checked={selected.fillGreenery !== false}
                        onChange={(e) =>
                          updateEntity(selected.id, {
                            fillGreenery: e.target.checked,
                          })
                        }
                        className="accent-emerald-700"
                      />
                      <span>Fill angled gaps with greenery</span>
                    </label>
                  </div>
                  {(() => {
                    const bayStats = computeParkingBay(
                      selected.points,
                      selected.stallWidthM,
                      selected.stallLengthM,
                      selected.angleDeg,
                      selected.side ?? 'left',
                      {
                        includeAisle: selected.includeAisle,
                        aisleWidthM: selected.aisleWidthM,
                        doubleLoaded: selected.doubleLoaded,
                        fillGreenery: selected.fillGreenery,
                      }
                    );
                    const siteBoundary = entities.find(
                      (en) => en.type === 'zone' && en.isSiteBoundary && en.points.length >= 3
                    );
                    const segs = computePolylineSegmentsAndAngles(selected.points);
                    return (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              updateEntity(selected.id, {
                                side: selected.side === 'right' ? 'left' : 'right',
                              })
                            }
                            className="h-7 px-2.5 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                          >
                            Flip Bay Side
                          </button>
                          <div className="text-right font-mono text-[11px] leading-tight">
                            <div className="font-semibold text-indigo-700 dark:text-indigo-400">
                              {bayStats.stallCount} stalls
                            </div>
                            {bayStats.greeneryAreaSqM >= 0.25 && (
                              <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                                +{bayStats.greeneryAreaSqM.toFixed(1)} m² green
                              </div>
                            )}
                          </div>
                        </div>

                        {siteBoundary && siteBoundary.type === 'zone' && (
                          <button
                            type="button"
                            onClick={() =>
                              updateEntity(selected.id, {
                                points: siteBoundary.points.map((p) => ({
                                  x: roundTo(p.x, 2),
                                  y: roundTo(p.y, 2),
                                })),
                              })
                            }
                            className="w-full h-7 px-2.5 rounded border border-emerald-300 dark:border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/40 text-[11px] font-medium text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 cursor-pointer"
                          >
                            Line Along Site Boundary
                          </button>
                        )}

                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                              Segments ({segs.length})
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  updateEntity(selected.id, {
                                    points: extendPolyline(selected.points, 8),
                                  })
                                }
                                className="h-6 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[10px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                              >
                                + Extend 8m
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  updateEntity(selected.id, {
                                    points: [...selected.points].reverse(),
                                  })
                                }
                                className="h-6 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[10px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                              >
                                Reverse
                              </button>
                            </div>
                          </div>
                          <div className="max-h-40 overflow-y-auto space-y-1 pr-0.5">
                            {segs.map((seg) => (
                              <div
                                key={seg.index}
                                className="grid grid-cols-[24px_1fr_1fr_34px] items-center gap-1 text-[10px]"
                              >
                                <span className="font-mono text-slate-500">
                                  S{seg.index + 1}
                                </span>
                                <input
                                  type="number"
                                  step="0.5"
                                  min="0.5"
                                  value={seg.lengthM}
                                  aria-label={`Parking segment ${seg.index + 1} length`}
                                  onChange={(e) => {
                                    const nextLen = Number(e.target.value);
                                    if (Number.isFinite(nextLen) && nextLen >= 0.5) {
                                      updateEntity(selected.id, {
                                        points: setPolylineSegmentLength(
                                          selected.points,
                                          seg.index,
                                          nextLen
                                        ),
                                      });
                                    }
                                  }}
                                  className="h-6 px-1.5 font-mono text-[10px] bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-right"
                                />
                                <input
                                  type="number"
                                  step="1"
                                  value={seg.bearingDeg}
                                  aria-label={`Parking segment ${seg.index + 1} bearing`}
                                  onChange={(e) => {
                                    const nextDeg = Number(e.target.value);
                                    if (Number.isFinite(nextDeg)) {
                                      updateEntity(selected.id, {
                                        points: setPolylineSegmentBearing(
                                          selected.points,
                                          seg.index,
                                          nextDeg
                                        ),
                                      });
                                    }
                                  }}
                                  className="h-6 px-1.5 font-mono text-[10px] bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-right"
                                />
                                <span className="font-mono text-slate-500 text-right">
                                  {seg.cornerAngleAtStartDeg !== null
                                    ? `${seg.cornerAngleAtStartDeg.toFixed(0)}°`
                                    : '—'}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}

              {/* --- ROOM TAG CONTROLS --- */}
              {selected.type === 'room-tag' && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <div>
                    <label
                      htmlFor="inspector-room-name"
                      className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                    >
                      Room name
                    </label>
                    <input
                      id="inspector-room-name"
                      type="text"
                      value={selected.roomName}
                      onChange={(e) =>
                        updateEntity(
                          selected.id,
                          { roomName: e.target.value },
                          { recordHistory: false }
                        )
                      }
                      className="w-full h-7 px-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="block text-[10px] text-slate-500 mb-0.5">
                        Width (m)
                      </span>
                      <input
                        type="number"
                        step="0.2"
                        min="1"
                        max="40"
                        value={selected.widthM}
                        onChange={(e) =>
                          updateEntity(selected.id, {
                            widthM: Number(e.target.value),
                          })
                        }
                        className="w-full h-7 px-2 font-mono text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                      />
                    </label>
                    <label className="block">
                      <span className="block text-[10px] text-slate-500 mb-0.5">
                        Depth (m)
                      </span>
                      <input
                        type="number"
                        step="0.2"
                        min="1"
                        max="40"
                        value={selected.depthM}
                        onChange={(e) =>
                          updateEntity(selected.id, {
                            depthM: Number(e.target.value),
                          })
                        }
                        className="w-full h-7 px-2 font-mono text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                      />
                    </label>
                  </div>
                  <label className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selected.showOutline ?? true}
                      onChange={(e) =>
                        updateEntity(selected.id, {
                          showOutline: e.target.checked,
                        })
                      }
                      className="accent-blue-700"
                    />
                    <span>Show dashed room outline</span>
                  </label>
                </div>
              )}

              {/* --- WALL SPECIAL CONTROLS (Thickness, Height, Length) --- */}
              {selected.type === 'wall' && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <div>
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <label
                        htmlFor="inspector-wall-thickness"
                        className="font-medium text-slate-600"
                      >
                        Thickness (m)
                      </label>
                      <div className="flex items-center gap-1">
                        {[0.15, 0.2, 0.25].map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => {
                              updateEntity(selected.id, { thicknessM: t });
                              setActiveWallThicknessM(t);
                            }}
                            className={`px-1.5 py-0.5 rounded font-mono text-[10px] border cursor-pointer ${
                              Math.abs(selected.thicknessM - t) < 0.005
                                ? 'border-blue-700 bg-blue-50 text-blue-800'
                                : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {t.toFixed(2)}
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      id="inspector-wall-thickness"
                      type="number"
                      step="0.05"
                      min="0.05"
                      max="1.5"
                      value={selected.thicknessM}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val) && val >= 0.05) {
                          updateEntity(selected.id, { thicknessM: val });
                        }
                      }}
                      className="w-full h-7 px-2 font-mono text-xs tabular-nums bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="inspector-wall-height"
                      className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                    >
                      Extrusion height (m)
                    </label>
                    <input
                      id="inspector-wall-height"
                      type="number"
                      step="0.1"
                      min="1"
                      max="12"
                      value={selected.wallHeightM}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val) && val >= 1) {
                          updateEntity(selected.id, { wallHeightM: val });
                        }
                      }}
                      className="w-full h-7 px-2 font-mono text-xs tabular-nums bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                    />
                  </div>
                </div>
              )}

              {/* --- OPENING SPECIAL CONTROLS (Door / Window Kind, Width, Flip) --- */}
              {selected.type === 'opening' && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <div>
                    <label
                      htmlFor="inspector-opening-kind"
                      className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                    >
                      Opening type
                    </label>
                    <select
                      id="inspector-opening-kind"
                      value={selected.openingKind}
                      onChange={(e) =>
                        updateEntity(selected.id, {
                          openingKind: e.target.value as OpeningKind,
                        })
                      }
                      className="w-full h-8 px-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/80 focus:bg-white dark:focus:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                    >
                      <option value="swing-door">Swing Door</option>
                      <option value="sliding-door">Sliding Door</option>
                      <option value="window">Window</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label
                        htmlFor="inspector-opening-width"
                        className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                      >
                        Width (m)
                      </label>
                      <input
                        id="inspector-opening-width"
                        type="number"
                        step="0.1"
                        min="0.6"
                        max="6"
                        value={selected.widthM}
                        onChange={(e) => {
                          const w = Number(e.target.value);
                          if (Number.isFinite(w) && w >= 0.6) {
                            updateEntity(selected.id, { widthM: w });
                          }
                        }}
                        className="w-full h-7 px-2 font-mono text-xs tabular-nums bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                      />
                    </div>
                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={() =>
                          updateEntity(selected.id, { flip: !selected.flip })
                        }
                        className="w-full h-7 rounded border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                      >
                        Flip Swing
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* --- STAMP SPECIAL CONTROLS (Symbol, Rotation, Scale, Season) --- */}
              {selected.type === 'stamp' && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <div>
                    <label
                      htmlFor="inspector-stamp-kind"
                      className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                    >
                      Symbol type
                    </label>
                    <select
                      id="inspector-stamp-kind"
                      value={selected.stampKind}
                      onChange={(e) =>
                        updateEntity(selected.id, {
                          stampKind: e.target.value as StampKind,
                        })
                      }
                      className="w-full h-8 px-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/80 focus:bg-white dark:focus:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                    >
                      {STAMP_LIBRARY.map((s) => (
                        <option key={s.kind} value={s.kind}>
                          {s.label}
                        </option>
                      ))}
                      <option value="custom-image">Custom PNG Image</option>
                    </select>
                  </div>

                  {selected.stampKind === 'custom-image' && (
                    <div className="space-y-2 p-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50">
                      <div className="flex items-center gap-2">
                        {selected.customImageSrc ? (
                          <img
                            src={selected.customImageSrc}
                            alt={selected.label}
                            className="w-10 h-10 object-contain rounded border border-slate-200 bg-white shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded border border-dashed border-slate-300 flex items-center justify-center text-[9px] font-mono text-slate-400 shrink-0">
                            PNG
                          </div>
                        )}
                        <div className="min-w-0 flex-1 space-y-1">
                          <button
                            type="button"
                            onClick={() => stampImageInputRef.current?.click()}
                            className="w-full h-7 px-2 rounded border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Upload className="w-3 h-3" />
                            <span>
                              {selected.customImageSrc ? 'Replace PNG' : 'Import PNG'}
                            </span>
                          </button>
                          <input
                            ref={stampImageInputRef}
                            type="file"
                            accept="image/png,image/webp,image/jpeg,image/svg+xml"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (!file || !file.type.startsWith('image/')) return;
                              const reader = new FileReader();
                              reader.onload = () => {
                                const dataUrl =
                                  typeof reader.result === 'string'
                                    ? reader.result
                                    : '';
                                if (!dataUrl) return;
                                const img = new Image();
                                img.onload = () => {
                                  const aspect =
                                    Math.max(1, img.naturalWidth) /
                                    Math.max(1, img.naturalHeight);
                                  updateEntity(selected.id, {
                                    customImageSrc: dataUrl,
                                    customImageAspect: aspect,
                                  });
                                };
                                img.src = dataUrl;
                              };
                              reader.readAsDataURL(file);
                            }}
                          />
                        </div>
                      </div>
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selected.showLabel !== false}
                          onChange={(e) =>
                            updateEntity(selected.id, { showLabel: e.target.checked })
                          }
                          className="rounded border-slate-300 dark:border-slate-600 accent-blue-700"
                        />
                        <span>Show label on plan & sheets</span>
                      </label>
                    </div>
                  )}

                  <div>
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <label
                        htmlFor="inspector-rotation"
                        className="font-medium text-slate-600"
                      >
                        Rotation angle
                      </label>
                      <span className="font-mono tabular-nums text-slate-800">
                        {Math.round(selected.rotationDeg)}°
                      </span>
                    </div>
                    <input
                      id="inspector-rotation"
                      type="range"
                      min="0"
                      max="360"
                      step="1"
                      value={((selected.rotationDeg % 360) + 360) % 360}
                      onChange={(e) =>
                        updateEntity(
                          selected.id,
                          { rotationDeg: Number(e.target.value) },
                          { recordHistory: false }
                        )
                      }
                      className="w-full accent-blue-700 cursor-pointer"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <label
                        htmlFor="inspector-scale"
                        className="font-medium text-slate-600"
                      >
                        Symbol scale
                      </label>
                      <span className="font-mono tabular-nums text-slate-800">
                        {selected.scale.toFixed(2)}×
                      </span>
                    </div>
                    <input
                      id="inspector-scale"
                      type="range"
                      min="0.4"
                      max="3.0"
                      step="0.05"
                      value={selected.scale}
                      onChange={(e) =>
                        updateEntity(
                          selected.id,
                          { scale: Number(e.target.value) },
                          { recordHistory: false }
                        )
                      }
                      className="w-full accent-blue-700 cursor-pointer"
                    />
                  </div>

                  {selected.stampKind === 'sun-path' && (
                    <div>
                      <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Solar arc season
                      </div>
                      <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200/70 dark:border-slate-700">
                        {(['summer', 'equinox', 'winter'] as SeasonPreset[]).map(
                          (preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() =>
                                updateEntity(selected.id, {
                                  seasonPreset: preset,
                                })
                              }
                              className={`flex-1 py-1 text-[11px] font-medium capitalize rounded cursor-pointer ${
                                (selected.seasonPreset ?? 'summer') === preset
                                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {preset}
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  )}

                  <div className="text-[10px] font-mono tabular-nums text-slate-500 flex items-center justify-between pt-1">
                    <span>Anchor (m)</span>
                    <span>
                      X {selected.x.toFixed(2)} · Y {selected.y.toFixed(2)}
                    </span>
                  </div>
                </div>
              )}

              {/* --- CONNECTOR SPECIAL CONTROLS (Adjacency Style, Arrowheads, Anchor) --- */}
              {selected.type === 'connector' && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <div className="text-[11px] text-slate-600 bg-slate-50 dark:bg-slate-800/70 rounded border border-slate-200/70 dark:border-slate-700/80 px-2.5 py-1.5">
                    <span className="font-medium text-slate-800">
                      {sourceEntity?.label ?? 'Source'}
                    </span>
                    <span className="mx-1.5 text-slate-400">↔</span>
                    <span className="font-medium text-slate-800">
                      {targetEntity?.label ?? 'Target'}
                    </span>
                    <div className="font-mono text-[10px] tabular-nums text-slate-500 mt-0.5">
                      Span: {selected.metrics.lengthM.toFixed(2)} m
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                      Relationship style
                    </div>
                    <div className="grid grid-cols-1 gap-1">
                      {CONNECTOR_STYLE_OPTIONS.map((opt) => {
                        const isActive = selected.adjacencyStyle === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              updateEntity(selected.id, {
                                adjacencyStyle: opt.id,
                                style: {
                                  strokeWidth:
                                    opt.id === 'direct-access' ? 3.2 : 2,
                                  dashed: opt.id === 'visual-indirect',
                                },
                                arrowMode:
                                  opt.id === 'directional-flow'
                                    ? selected.arrowMode === 'none'
                                      ? 'single'
                                      : selected.arrowMode
                                    : selected.arrowMode,
                              })
                            }
                            className={`px-2.5 py-1.5 rounded border flex items-center justify-between text-xs cursor-pointer ${
                              isActive
                                ? 'border-indigo-700 bg-indigo-50/70 text-indigo-900 font-medium'
                                : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <span>{opt.label}</span>
                            <span className="text-[10px] text-slate-500">
                              {opt.desc}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {selected.adjacencyStyle === 'acoustic-privacy' && (
                    <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200/70 dark:border-slate-700">
                      <button
                        type="button"
                        onClick={() =>
                          updateEntity(selected.id, { acousticVariant: 'wavy' })
                        }
                        className={`flex-1 py-1 text-[11px] font-medium rounded cursor-pointer ${
                          (selected.acousticVariant ?? 'wavy') === 'wavy'
                            ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        Wavy Line
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateEntity(selected.id, {
                            acousticVariant: 'double-bar',
                          })
                        }
                        className={`flex-1 py-1 text-[11px] font-medium rounded cursor-pointer ${
                          selected.acousticVariant === 'double-bar'
                            ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        Double-Bar
                      </button>
                    </div>
                  )}

                  <div>
                    <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Arrowheads
                    </div>
                    <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200/70 dark:border-slate-700">
                      {(['none', 'single', 'double'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() =>
                            updateEntity(selected.id, { arrowMode: mode })
                          }
                          className={`flex-1 py-1 text-[11px] font-medium capitalize rounded cursor-pointer ${
                            selected.arrowMode === mode
                              ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                              : 'text-slate-600'
                          }`}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Anchor mode
                    </div>
                    <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200/70 dark:border-slate-700">
                      {(['edge', 'perimeter', 'center'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() =>
                            updateEntity(selected.id, { anchorMode: mode })
                          }
                          className={`flex-1 py-1 text-[11px] font-medium capitalize rounded cursor-pointer ${
                            selected.anchorMode === mode
                              ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Contour Line Elevation & Slope Properties */}
              {selected.type === 'contour' && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <div className="text-[11px] font-medium text-amber-800 dark:text-amber-400">
                    Topography & Slope
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        Elevation (m)
                      </span>
                      <input
                        type="number"
                        step="0.5"
                        data-testid="contour-elevation-input"
                        value={selected.elevationM}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (!Number.isFinite(v)) return;
                          updateEntity(selected.id, {
                            elevationM: v,
                            label: `Contour ${v > 0 ? '+' : ''}${v.toFixed(1)}m`,
                          });
                        }}
                        className="w-full h-7 px-2 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        Contour Type
                      </span>
                      <select
                        value={selected.isMajor ? 'major' : 'minor'}
                        onChange={(e) => {
                          const major = e.target.value === 'major';
                          updateEntity(selected.id, {
                            isMajor: major,
                            style: {
                              ...selected.style,
                              stroke: major ? '#78350f' : '#b45309',
                              strokeWidth: major ? 2.4 : 1.4,
                              dashed: !major,
                            },
                          });
                        }}
                        className="w-full h-7 px-1.5 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                      >
                        <option value="major">Major (Index)</option>
                        <option value="minor">Minor</option>
                      </select>
                    </label>
                  </div>
                  <div className="flex flex-col gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selected.showLabel !== false}
                        onChange={(e) =>
                          updateEntity(selected.id, { showLabel: e.target.checked })
                        }
                        className="accent-amber-700"
                      />
                      <span>Show elevation label</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selected.showSlopeArrow !== false}
                        onChange={(e) =>
                          updateEntity(selected.id, {
                            showSlopeArrow: e.target.checked,
                          })
                        }
                        className="accent-amber-700"
                      />
                      <span>Show downhill slope % arrow</span>
                    </label>
                  </div>
                </div>
              )}

              {/* Real-world metrics for bubbles / zones / lines */}
              {selected.type !== 'label' &&
                selected.type !== 'stamp' &&
                selected.type !== 'connector' && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Dimensions
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {(selected.type === 'bubble' ||
                        selected.type === 'zone' ||
                        selected.type === 'path' ||
                        selected.type === 'core' ||
                        selected.type === 'parking' ||
                        selected.type === 'room-tag') && (
                        <div className="bg-slate-50 dark:bg-slate-800/70 rounded border border-slate-200/70 dark:border-slate-700/80 px-2.5 py-1.5">
                          <div className="text-[10px] text-slate-500">
                            {selected.type === 'bubble'
                              ? 'Drawn Area'
                              : selected.type === 'zone' && selected.isSiteBoundary
                                ? 'Site Area'
                                : selected.type === 'room-tag'
                                  ? 'Net Area'
                                  : 'Area'}
                          </div>
                          <div
                            data-testid="inspector-area"
                            className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5"
                          >
                            {selected.metrics.areaSqM.toFixed(2)} m²
                          </div>
                        </div>
                      )}
                      <div className="bg-slate-50 dark:bg-slate-800/70 rounded border border-slate-200/70 dark:border-slate-700/80 px-2.5 py-1.5">
                        <div className="text-[10px] text-slate-500">
                          {selected.type === 'line' ||
                          selected.type === 'path' ||
                          selected.type === 'parking' ||
                          selected.type === 'wall' ||
                          selected.type === 'contour'
                            ? 'Length'
                            : 'Perimeter'}
                        </div>
                        <div className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                          {selected.metrics.lengthM.toFixed(2)} m
                        </div>
                      </div>
                      {selected.type === 'bubble' &&
                      selected.shape === 'polygon' ? (
                        <div className="col-span-2 bg-slate-50 dark:bg-slate-800/70 rounded border border-slate-200/70 dark:border-slate-700/80 px-2.5 py-1.5 space-y-0.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-slate-600">Vertices</span>
                            <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                              {selected.points?.length ?? 0} pts
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-500 leading-snug">
                            Drag corners on canvas · Click + to add · Alt+Click to remove
                          </div>
                        </div>
                      ) : selected.type === 'bubble' &&
                      selected.shape !== 'rounded-rect' ? (
                        <div className="col-span-2 bg-slate-50 dark:bg-slate-800/70 rounded border border-slate-200/70 dark:border-slate-700/80 px-2.5 py-1.5 flex items-center justify-between gap-2">
                          <label
                            htmlFor="inspector-radius"
                            className="text-[11px] text-slate-600"
                          >
                            Radius (m)
                          </label>
                          <input
                            id="inspector-radius"
                            type="number"
                            step="0.1"
                            min="0.4"
                            value={roundTo(selected.radius, 2)}
                            onChange={(e) => {
                              const r = Number(e.target.value);
                              if (Number.isFinite(r) && r >= 0.4) {
                                updateEntity(selected.id, { radius: r });
                              }
                            }}
                            className="w-20 h-6 px-1.5 text-right font-mono text-xs tabular-nums bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                          />
                        </div>
                      ) : selected.type === 'bubble' &&
                        selected.shape === 'rounded-rect' ? (
                        <>
                          <div className="bg-slate-50 dark:bg-slate-800/70 rounded border border-slate-200/70 dark:border-slate-700/80 px-2 py-1.5">
                            <label
                              htmlFor="inspector-rect-w"
                              className="block text-[10px] text-slate-500 mb-0.5"
                            >
                              Width (m)
                            </label>
                            <input
                              id="inspector-rect-w"
                              type="number"
                              step="0.2"
                              min="1"
                              value={roundTo(selected.metrics.widthM, 2)}
                              onChange={(e) => {
                                const w = Number(e.target.value);
                                if (Number.isFinite(w) && w >= 1) {
                                  updateEntity(selected.id, { widthM: w });
                                }
                              }}
                              className="w-full h-6 px-1.5 font-mono text-xs tabular-nums bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                            />
                          </div>
                          <div className="bg-slate-50 dark:bg-slate-800/70 rounded border border-slate-200/70 dark:border-slate-700/80 px-2 py-1.5">
                            <label
                              htmlFor="inspector-rect-h"
                              className="block text-[10px] text-slate-500 mb-0.5"
                            >
                              Depth (m)
                            </label>
                            <input
                              id="inspector-rect-h"
                              type="number"
                              step="0.2"
                              min="1"
                              value={roundTo(selected.metrics.heightM, 2)}
                              onChange={(e) => {
                                const h = Number(e.target.value);
                                if (Number.isFinite(h) && h >= 1) {
                                  updateEntity(selected.id, { heightM: h });
                                }
                              }}
                              className="w-full h-6 px-1.5 font-mono text-xs tabular-nums bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                            />
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="bg-slate-50 dark:bg-slate-800/70 rounded border border-slate-200/70 dark:border-slate-700/80 px-2.5 py-1.5">
                            <div className="text-[10px] text-slate-500">
                              Width (ΔX)
                            </div>
                            <div className="font-mono text-xs font-medium tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                              {selected.metrics.widthM.toFixed(2)} m
                            </div>
                          </div>
                          <div className="bg-slate-50 dark:bg-slate-800/70 rounded border border-slate-200/70 dark:border-slate-700/80 px-2.5 py-1.5">
                            <div className="text-[10px] text-slate-500">
                              Depth (ΔY)
                            </div>
                            <div className="font-mono text-xs font-medium tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                              {selected.metrics.heightM.toFixed(2)} m
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}

              {/* Appearance controls */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                {selected.type !== 'line' && selected.type !== 'connector' && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="inspector-fill-color"
                        className="text-[11px] font-medium text-slate-600 dark:text-slate-300"
                      >
                        {selected.type === 'label' ? 'Text color' : 'Fill color'}
                      </label>
                      <span className="font-mono text-[10px] text-slate-500 uppercase">
                        {selected.style.fill}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="inspector-fill-color"
                        type="color"
                        value={
                          selected.style.fill.startsWith('#')
                            ? selected.style.fill
                            : '#dbeafe'
                        }
                        onChange={(e) =>
                          updateEntity(selected.id, {
                            style: { fill: e.target.value },
                          })
                        }
                        className="w-6 h-6 rounded border border-slate-200 cursor-pointer shrink-0"
                      />
                      <div className="flex items-center gap-1 flex-wrap">
                        {FILL_SWATCHES.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() =>
                              updateEntity(selected.id, {
                                style: { fill: hex },
                              })
                            }
                            aria-label={`Set fill color ${hex}`}
                            className={`w-5 h-5 rounded-sm border cursor-pointer ${
                              selected.style.fill.toLowerCase() === hex
                                ? 'border-blue-700 ring-1 ring-blue-700'
                                : 'border-slate-300'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {selected.type !== 'label' && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="inspector-stroke-color"
                        className="text-[11px] font-medium text-slate-600 dark:text-slate-300"
                      >
                        Stroke color
                      </label>
                      <span className="font-mono text-[10px] text-slate-500 uppercase">
                        {selected.style.stroke}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="inspector-stroke-color"
                        type="color"
                        value={
                          selected.style.stroke.startsWith('#')
                            ? selected.style.stroke
                            : '#1d4ed8'
                        }
                        onChange={(e) =>
                          updateEntity(selected.id, {
                            style: { stroke: e.target.value },
                          })
                        }
                        className="w-6 h-6 rounded border border-slate-200 cursor-pointer shrink-0"
                      />
                      <div className="flex items-center gap-1 flex-wrap">
                        {STROKE_SWATCHES.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() =>
                              updateEntity(selected.id, {
                                style: { stroke: hex },
                              })
                            }
                            aria-label={`Set stroke color ${hex}`}
                            className={`w-5 h-5 rounded-sm border cursor-pointer ${
                              selected.style.stroke.toLowerCase() === hex
                                ? 'border-blue-700 ring-1 ring-blue-700'
                                : 'border-slate-300'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label
                      htmlFor="inspector-opacity"
                      className="text-[11px] font-medium text-slate-600 dark:text-slate-300"
                    >
                      Opacity
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-slate-700">
                      {Math.round(selected.style.opacity * 100)}%
                    </span>
                  </div>
                  <input
                    id="inspector-opacity"
                    type="range"
                    min="0.05"
                    max="1"
                    step="0.05"
                    value={selected.style.opacity}
                    onChange={(e) =>
                      updateEntity(
                        selected.id,
                        { style: { opacity: Number(e.target.value) } },
                        { recordHistory: false }
                      )
                    }
                    className="w-full accent-blue-700 cursor-pointer"
                  />
                </div>

                {selected.type !== 'label' &&
                  selected.type !== 'stamp' &&
                  selected.type !== 'connector' && (
                    <div className="flex items-center gap-3">
                      <label className="flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(selected.style.dashed)}
                          onChange={(e) =>
                            updateEntity(selected.id, {
                              style: { dashed: e.target.checked },
                            })
                          }
                          className="rounded border-slate-300 accent-blue-700"
                        />
                        <span>Dashed</span>
                      </label>
                      {selected.type === 'line' && (
                        <label className="flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(selected.style.arrowEnd)}
                            onChange={(e) =>
                              updateEntity(selected.id, {
                                style: { arrowEnd: e.target.checked },
                              })
                            }
                            className="rounded border-slate-300 accent-blue-700"
                          />
                          <span>Arrowhead</span>
                        </label>
                      )}
                    </div>
                  )}

                {selected.type === 'label' && (
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="inspector-font-size"
                      className="text-[11px] font-medium text-slate-600 dark:text-slate-300"
                    >
                      Font size (px)
                    </label>
                    <input
                      id="inspector-font-size"
                      type="number"
                      min="9"
                      max="48"
                      value={selected.style.fontSize ?? 13}
                      onChange={(e) => {
                        const sz = Number(e.target.value);
                        if (Number.isFinite(sz) && sz >= 9 && sz <= 48) {
                          updateEntity(selected.id, {
                            style: { fontSize: sz },
                          });
                        }
                      }}
                      className="w-16 h-7 px-2 text-right font-mono text-xs border border-slate-200 rounded"
                    />
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div>
                <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {activeMode === 'site-analysis'
                    ? 'Site Analysis Summary'
                    : activeMode === 'bubble-diagram'
                      ? 'Bubble Program Summary'
                      : activeMode === 'zoning'
                        ? 'Zoning Summary'
                        : 'Schematic Summary'}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {activeMode === 'site-analysis'
                    ? 'Select boundary, contour, or site stamp to edit properties.'
                    : activeMode === 'bubble-diagram'
                      ? 'Select a program bubble or link to adjust area, color, or adjacency.'
                      : activeMode === 'zoning'
                        ? 'Select a zoning block to edit dimensions, setbacks, or category.'
                        : 'Select a wall, opening, core, or room tag to edit details.'}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {activeMode === 'site-analysis' && (
                  <>
                    <div className="bg-slate-50 dark:bg-slate-800/70 rounded border border-slate-200/70 dark:border-slate-700/80 px-2.5 py-2">
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">Site Area</div>
                      <div className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                        {totalSiteArea.toFixed(1)} m²
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/70 rounded border border-slate-200/70 dark:border-slate-700/80 px-2.5 py-2">
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">Contours / Stamps</div>
                      <div className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                        {entities.filter((e) => e.layerId === 'site-analysis').length}
                      </div>
                    </div>
                  </>
                )}
                {activeMode === 'bubble-diagram' && (
                  <>
                    <div className="bg-slate-50 dark:bg-slate-800/70 rounded border border-slate-200/70 dark:border-slate-700/80 px-2.5 py-2">
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">Bubble Area</div>
                      <div className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                        {totalBubbleArea.toFixed(1)} m²
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/70 rounded border border-slate-200/70 dark:border-slate-700/80 px-2.5 py-2">
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">Program Spaces</div>
                      <div className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                        {bubbleCount}
                      </div>
                    </div>
                  </>
                )}
                {activeMode === 'zoning' && (
                  <>
                    <div className="bg-slate-50 dark:bg-slate-800/70 rounded border border-slate-200/70 dark:border-slate-700/80 px-2.5 py-2">
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">Zoned Area</div>
                      <div className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                        {totalZoneArea.toFixed(1)} m²
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/70 rounded border border-slate-200/70 dark:border-slate-700/80 px-2.5 py-2">
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">Site Area</div>
                      <div className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                        {totalSiteArea.toFixed(1)} m²
                      </div>
                    </div>
                  </>
                )}
                {activeMode === 'schematic' && (
                  <>
                    <div className="bg-slate-50 dark:bg-slate-800/70 rounded border border-slate-200/70 dark:border-slate-700/80 px-2.5 py-2">
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">Walls</div>
                      <div className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                        {wallCount}
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/70 rounded border border-slate-200/70 dark:border-slate-700/80 px-2.5 py-2">
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">Wall Thickness</div>
                      <div className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                        {activeWallThicknessM.toFixed(2)} m
                      </div>
                    </div>
                  </>
                )}
              </div>

              {(activeMode === 'site-analysis' || activeMode === 'zoning') && (
                <button
                  type="button"
                  onClick={() => setActiveTool('calibrate')}
                  className="w-full h-8 px-3 rounded border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-900 dark:text-amber-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Ruler className="w-3.5 h-3.5" />
                  <span>Calibrate Map Scale</span>
                </button>
              )}

              {/* Structural Grid Overlay Configuration (Schematic mode only) */}
              {activeMode === 'schematic' && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-700/80 space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Structural Grid
                    </h3>
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={structuralGrid.enabled}
                        onChange={(e) =>
                          updateStructuralGrid({ enabled: e.target.checked })
                        }
                        className="rounded border-slate-300 dark:border-slate-600 accent-blue-700"
                      />
                      <span>Show</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                        Bay X (m)
                      </span>
                      <input
                        type="number"
                        step="0.5"
                        min="1"
                        max="24"
                        value={structuralGrid.spacingXM}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v >= 1) {
                            updateStructuralGrid({ spacingXM: v });
                          }
                        }}
                        className="w-full h-7 px-2 font-mono text-xs tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded"
                      />
                    </label>
                    <label className="block">
                      <span className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                        Bay Y (m)
                      </span>
                      <input
                        type="number"
                        step="0.5"
                        min="1"
                        max="24"
                        value={structuralGrid.spacingYM}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v >= 1) {
                            updateStructuralGrid({ spacingYM: v });
                          }
                        }}
                        className="w-full h-7 px-2 font-mono text-xs tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded"
                      />
                    </label>
                  </div>

                  <div className="flex items-center justify-between pt-0.5">
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={structuralGrid.snapEnabled}
                        onChange={(e) =>
                          updateStructuralGrid({ snapEnabled: e.target.checked })
                        }
                        className="rounded border-slate-300 dark:border-slate-600 accent-blue-700"
                      />
                      <span>Snap to grid</span>
                    </label>
                    <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                      Wall {activeWallThicknessM.toFixed(2)}m
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Section 2: Base Map Controls (shown in Site Analysis / Zoning or when Base Map layer is visible) */}
        {showBaseMapSection && (
        <section className="p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">Base Map</h2>
            <span className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
              {roundTo(pixelsPerMeter, 2)} px/m
            </span>
          </div>

          {baseMap ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span
                  className="truncate text-slate-700 dark:text-slate-200 font-medium"
                  title={baseMap.fileName}
                >
                  {baseMap.fileName}
                </span>
                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                  {roundTo(baseMap.naturalWidth / pixelsPerMeter, 1)}×
                  {roundTo(baseMap.naturalHeight / pixelsPerMeter, 1)}m
                </span>
              </div>

              {(baseMap.sourceFormat === 'dxf' || baseMap.sourceFormat === 'dwg') && (
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/70 rounded px-2 py-1 border border-slate-200/80 dark:border-slate-700/80">
                  <span className="uppercase font-semibold text-blue-700 dark:text-blue-400">
                    {baseMap.sourceFormat}
                  </span>
                  <span className="truncate">
                    {typeof baseMap.entityCount === 'number'
                      ? `${baseMap.entityCount.toLocaleString()} ent`
                      : ''}
                    {typeof baseMap.layerCount === 'number'
                      ? ` · ${baseMap.layerCount} lyr`
                      : ''}
                    {baseMap.unitLabel ? ` · ${baseMap.unitLabel}` : ''}
                  </span>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                  <label htmlFor="basemap-opacity">Map opacity</label>
                  <span className="font-mono tabular-nums">
                    {Math.round(baseMap.opacity * 100)}%
                  </span>
                </div>
                <input
                  id="basemap-opacity"
                  type="range"
                  min="0.1"
                  max="1"
                  step="0.05"
                  value={baseMap.opacity}
                  onChange={(e) => updateBaseMapOpacity(Number(e.target.value))}
                  className="w-full accent-slate-700 dark:accent-blue-500 cursor-pointer"
                />
              </div>

              {/* Scale Base Map & Match Exact Area */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                  <label htmlFor="basemap-scale-slider" className="font-medium text-slate-700 dark:text-slate-300">
                    Map Scale (px/m)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.5"
                    max="2000"
                    aria-label="Map scale pixels per meter"
                    data-testid="basemap-ppm-input"
                    value={roundTo(pixelsPerMeter, 2)}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val) && val >= 0.5) {
                        setBaseMapScale(val, scaleWithMap);
                        setScaleFeedback(null);
                      }
                    }}
                    className="w-16 h-6 px-1.5 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-[10px] font-mono tabular-nums text-right text-slate-900 dark:text-slate-100"
                  />
                </div>
                <input
                  id="basemap-scale-slider"
                  type="range"
                  min={1}
                  max={Math.max(120, Math.ceil(pixelsPerMeter))}
                  step="0.2"
                  value={pixelsPerMeter}
                  onChange={(e) => {
                    setBaseMapScale(Number(e.target.value), scaleWithMap, {
                      recordHistory: false,
                    });
                    setScaleFeedback(null);
                  }}
                  className="w-full accent-amber-600 cursor-pointer"
                />

                <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 rounded p-2 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-slate-500 dark:text-slate-400 truncate max-w-[130px]">
                      {referenceAreaEntity
                        ? referenceAreaEntity.label || 'Site Boundary'
                        : 'No boundary yet'}
                    </span>
                    <span
                      data-testid="basemap-current-area"
                      className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100"
                    >
                      {referenceAreaEntity
                        ? `${referenceAreaEntity.metrics.areaSqM.toFixed(1)} m²`
                        : '—'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min="1"
                      step="1"
                      data-testid="basemap-target-area-input"
                      placeholder="Target m²"
                      value={targetAreaInput}
                      onChange={(e) => {
                        setTargetAreaInput(e.target.value);
                        setScaleFeedback(null);
                      }}
                      className="flex-1 min-w-0 h-7 px-2 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-[11px] font-mono tabular-nums text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      data-testid="btn-match-target-area"
                      disabled={!referenceAreaEntity}
                      onClick={() => {
                        if (!referenceAreaEntity) return;
                        const target = Number(targetAreaInput);
                        const res = scaleBaseMapToTargetArea(
                          target,
                          referenceAreaEntity.metrics.areaSqM,
                          scaleWithMap
                        );
                        if (res.ok) {
                          setScaleFeedback({
                            type: 'ok',
                            text: `Matched ${target.toFixed(1)} m² (${roundTo(res.nextPpm ?? pixelsPerMeter, 2)} px/m)`,
                          });
                        } else {
                          setScaleFeedback({
                            type: 'err',
                            text: res.error ?? 'Invalid target area.',
                          });
                        }
                      }}
                      className="h-7 px-2 rounded bg-amber-600 hover:bg-amber-700 disabled:opacity-40 text-white text-[10px] font-medium whitespace-nowrap cursor-pointer"
                    >
                      Match Area
                    </button>
                  </div>
                  <label className="flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={scaleWithMap}
                      onChange={(e) => setScaleWithMap(e.target.checked)}
                      className="accent-amber-600"
                    />
                    <span>Scale traced drawings with map</span>
                  </label>
                  {scaleFeedback && (
                    <div
                      data-testid="basemap-scale-feedback"
                      className={`text-[10px] font-medium ${
                        scaleFeedback.type === 'ok'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {scaleFeedback.text}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex-1 h-7 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  <span>Replace</span>
                </button>
                <button
                  type="button"
                  onClick={clearBaseMap}
                  aria-label="Remove base map"
                  className="h-7 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-red-50 dark:hover:bg-red-950/60 hover:text-red-700 dark:hover:text-red-400 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Remove
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Drop a PNG, JPG, SVG, DXF, or DWG site file onto the canvas to trace and calibrate.
              </p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex-1 h-8 px-2.5 rounded bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  <span>Import Map</span>
                </button>
                <button
                  type="button"
                  onClick={restoreSampleBaseMap}
                  title="Load built-in sample site plan"
                  aria-label="Load sample site map"
                  className="h-8 px-2 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml,.dxf,.dwg"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                onImportImageFile(file);
                e.target.value = '';
              }
            }}
          />
        </section>
        )}
      </div>

      {/* Dedicated Scroll Container: Layers Tab */}
      <div
        role="tabpanel"
        aria-label="Layers"
        className={`flex-1 min-h-0 overflow-y-auto studio-scroll ${
          activeInspectorTab === 'layers' ? 'block' : 'hidden'
        }`}
      >
        {/* Section 3: Layer System & Draggable Foreground/Background Stack */}
        <section className="p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">Layers</h2>
            <div className="flex items-center gap-1.5">
              {!allLayersVisible && (
                <button
                  type="button"
                  data-testid="btn-show-all-layers"
                  onClick={showAllLayers}
                  className="px-1.5 py-0.5 rounded text-[10px] font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Show All
                </button>
              )}
              {!matchesModeFocus && (
                <button
                  type="button"
                  data-testid="btn-focus-mode-layers"
                  onClick={focusActiveModeLayers}
                  className="px-1.5 py-0.5 rounded text-[10px] font-medium border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 cursor-pointer"
                >
                  Focus
                </button>
              )}
              <span className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                {entities.length}
              </span>
            </div>
          </div>

          {/* Toggle between grouped Layers and flat draggable Front-to-Back Stack */}
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200/70 dark:border-slate-700">
            <button
              type="button"
              data-testid="layers-mode-grouped"
              onClick={() => setLayersViewMode('layers')}
              className={`flex-1 py-1 text-[10px] font-medium rounded cursor-pointer transition-colors ${
                layersViewMode === 'layers'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              By Layer
            </button>
            <button
              type="button"
              data-testid="layers-mode-stack"
              onClick={() => setLayersViewMode('stack')}
              className={`flex-1 py-1 text-[10px] font-medium rounded cursor-pointer transition-colors ${
                layersViewMode === 'stack'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Stack Order (Drag)
            </button>
          </div>

          {layersViewMode === 'stack' ? (
            (() => {
              const stackEntities = sortEntitiesForCanvas(
                entities.filter((e) => e.levelId === activeLevelId)
              ).reverse();
              if (stackEntities.length === 0) {
                return (
                  <div className="py-4 text-center text-[11px] italic text-slate-400 dark:text-slate-500 border border-dashed border-slate-200 dark:border-slate-700 rounded-md">
                    No elements on this level yet
                  </div>
                );
              }
              return (
                <div className="space-y-1">
                  <div className="flex items-center justify-between px-1 text-[9px] font-mono uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    <span>▲ Front (Foreground)</span>
                    <span>Drag rows</span>
                  </div>
                  <ul
                    data-testid="stack-order-list"
                    className="divide-y divide-slate-100/80 dark:divide-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 rounded-md overflow-hidden bg-white dark:bg-slate-900 max-h-80 overflow-y-auto"
                  >
                    {stackEntities.map((entity) => {
                      const isSelected = entity.id === selectedId;
                      const isDragging = dragEntityId === entity.id;
                      const isDropAbove =
                        dropTarget?.id === entity.id &&
                        dropTarget.position === 'above' &&
                        dragEntityId !== entity.id;
                      const isDropBelow =
                        dropTarget?.id === entity.id &&
                        dropTarget.position === 'below' &&
                        dragEntityId !== entity.id;
                      const layerMeta = layers.find((l) => l.id === entity.layerId);
                      const rawLabel =
                        entity.label?.trim() ||
                        (entity.type === 'label' ? entity.text?.trim() : '') ||
                        entity.type.replace(/-/g, ' ');
                      return (
                        <li
                          key={entity.id}
                          draggable
                          data-testid={`stack-entity-${entity.id}`}
                          onDragStart={(ev) => {
                            setDragEntityId(entity.id);
                            ev.dataTransfer.effectAllowed = 'move';
                            ev.dataTransfer.setData('text/plain', entity.id);
                          }}
                          onDragOver={(ev) => {
                            ev.preventDefault();
                            ev.dataTransfer.dropEffect = 'move';
                            const rect = ev.currentTarget.getBoundingClientRect();
                            const position =
                              ev.clientY < rect.top + rect.height / 2 ? 'above' : 'below';
                            if (
                              dropTarget?.id !== entity.id ||
                              dropTarget?.position !== position
                            ) {
                              setDropTarget({ id: entity.id, position });
                            }
                          }}
                          onDrop={(ev) => {
                            ev.preventDefault();
                            const sourceId =
                              ev.dataTransfer.getData('text/plain') || dragEntityId;
                            if (sourceId && sourceId !== entity.id) {
                              const rect = ev.currentTarget.getBoundingClientRect();
                              const position =
                                ev.clientY < rect.top + rect.height / 2 ? 'above' : 'below';
                              moveEntityInOrder(sourceId, entity.id, position);
                            }
                            setDragEntityId(null);
                            setDropTarget(null);
                          }}
                          onDragEnd={() => {
                            setDragEntityId(null);
                            setDropTarget(null);
                          }}
                          className={`group relative flex items-center gap-1 pl-1 pr-1.5 h-7.5 text-[11px] transition-colors cursor-grab active:cursor-grabbing ${
                            isDragging ? 'opacity-40' : ''
                          } ${
                            isDropAbove ? 'border-t-2 border-t-blue-600' : ''
                          } ${
                            isDropBelow ? 'border-b-2 border-b-blue-600' : ''
                          } ${
                            isSelected
                              ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100/90 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <GripVertical
                            className="w-3.5 h-3.5 shrink-0 text-slate-300 dark:text-slate-600 group-hover:text-slate-500 dark:group-hover:text-slate-400"
                            aria-hidden="true"
                          />
                          <button
                            type="button"
                            onClick={() => setSelectedId(entity.id)}
                            className="flex items-center gap-1.5 min-w-0 flex-1 h-full text-left cursor-pointer"
                            title={`${rawLabel} (${entity.type}${layerMeta ? ` · ${layerMeta.name}` : ''})`}
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/15 dark:border-white/20"
                              style={{
                                backgroundColor:
                                  entity.style.fill && entity.style.fill !== 'transparent'
                                    ? entity.style.fill
                                    : entity.style.stroke,
                              }}
                              aria-hidden="true"
                            />
                            <span className="truncate flex-1">{rawLabel}</span>
                            {layerMeta && (
                              <span
                                className="w-1.5 h-1.5 rounded-[1px] shrink-0 opacity-75"
                                style={{ backgroundColor: layerMeta.color }}
                                title={layerMeta.name}
                              />
                            )}
                          </button>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                updateEntity(entity.id, { locked: !entity.locked })
                              }
                              aria-label={
                                entity.locked ? `Unlock ${rawLabel}` : `Lock ${rawLabel}`
                              }
                              className={`w-5 h-5 rounded flex items-center justify-center cursor-pointer ${
                                entity.locked
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'opacity-0 group-hover:opacity-100 focus:opacity-100 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                              }`}
                            >
                              {entity.locked ? (
                                <Lock className="w-2.5 h-2.5" />
                              ) : (
                                <Unlock className="w-2.5 h-2.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteEntity(entity.id)}
                              aria-label={`Delete ${rawLabel}`}
                              className="w-5 h-5 rounded flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="px-1 text-[9px] font-mono uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    ▼ Back (Background)
                  </div>
                </div>
              );
            })()
          ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-700/80 rounded-md overflow-hidden">
            {[...layers].reverse().map((layer) => {
              const count = entityCountByLayer(layer.id);
              const isExpanded = Boolean(expandedLayers[layer.id]);
              const layerEntities =
                layer.id === 'base-map'
                  ? []
                  : sortEntitiesForCanvas(
                      entities.filter((e) => e.layerId === layer.id)
                    ).reverse();
              return (
                <li
                  key={layer.id}
                  className={`transition-colors ${
                    layer.visible
                      ? 'bg-white dark:bg-slate-900'
                      : 'bg-slate-50/70 dark:bg-slate-800/40 opacity-75'
                  }`}
                >
                  <div className="h-8 px-1.5 flex items-center justify-between gap-1 text-xs">
                    <button
                      type="button"
                      data-testid={`layer-toggle-${layer.id}`}
                      onClick={() => toggleLayerExpanded(layer.id)}
                      aria-expanded={isExpanded}
                      aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${layer.name} layer elements`}
                      className="flex items-center gap-1.5 min-w-0 flex-1 h-7 px-1 rounded text-left hover:bg-slate-100 dark:hover:bg-slate-800/80 cursor-pointer"
                    >
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5 shrink-0 text-slate-400 dark:text-slate-500" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-400 dark:text-slate-500" />
                      )}
                      <span
                        className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                        style={{ backgroundColor: layer.color }}
                        aria-hidden="true"
                      />
                      <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                        {layer.name}
                      </span>
                      <span className="font-mono text-[10px] tabular-nums text-slate-400 dark:text-slate-500">
                        {count}
                      </span>
                    </button>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleLayerLock(layer.id)}
                        aria-label={
                          layer.locked
                            ? `Unlock ${layer.name} layer`
                            : `Lock ${layer.name} layer`
                        }
                        title={layer.locked ? 'Unlock layer' : 'Lock layer'}
                        className={`w-6 h-6 rounded flex items-center justify-center cursor-pointer ${
                          layer.locked
                            ? 'text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60'
                            : 'text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {layer.locked ? (
                          <Lock className="w-3 h-3" />
                        ) : (
                          <Unlock className="w-3 h-3" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleLayerVisibility(layer.id)}
                        aria-label={
                          layer.visible
                            ? `Hide ${layer.name} layer`
                            : `Show ${layer.name} layer`
                        }
                        title={layer.visible ? 'Hide layer' : 'Show layer'}
                        className={`w-6 h-6 rounded flex items-center justify-center cursor-pointer ${
                          layer.visible
                            ? 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                            : 'text-slate-300 dark:text-slate-600 hover:text-slate-600 dark:hover:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {layer.visible ? (
                          <Eye className="w-3.5 h-3.5" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div
                      data-testid={`layer-children-${layer.id}`}
                      className="border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 max-h-56 overflow-y-auto"
                    >
                      {layer.id === 'base-map' ? (
                        baseMap ? (
                          <div className="h-7 pl-7 pr-2 flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                            <span className="truncate">{baseMap.fileName}</span>
                            <span className="font-mono text-[10px] tabular-nums text-slate-400 shrink-0">
                              {roundTo(baseMap.naturalWidth / pixelsPerMeter, 1)}×
                              {roundTo(baseMap.naturalHeight / pixelsPerMeter, 1)}m
                            </span>
                          </div>
                        ) : (
                          <div className="h-7 pl-7 pr-2 flex items-center text-[11px] italic text-slate-400 dark:text-slate-500">
                            No base map loaded
                          </div>
                        )
                      ) : layerEntities.length === 0 ? (
                        <div className="h-7 pl-7 pr-2 flex items-center text-[11px] italic text-slate-400 dark:text-slate-500">
                          No objects on this layer
                        </div>
                      ) : (
                        <ul className="divide-y divide-slate-100/80 dark:divide-slate-800/70">
                          {layerEntities.map((entity) => {
                            const isSelected = entity.id === selectedId;
                            const isDragging = dragEntityId === entity.id;
                            const isDropAbove =
                              dropTarget?.id === entity.id &&
                              dropTarget.position === 'above' &&
                              dragEntityId !== entity.id;
                            const isDropBelow =
                              dropTarget?.id === entity.id &&
                              dropTarget.position === 'below' &&
                              dragEntityId !== entity.id;
                            const level = levels.find((l) => l.id === entity.levelId);
                            const isOtherLevel = entity.levelId !== activeLevelId;
                            const rawLabel =
                              entity.label?.trim() ||
                              (entity.type === 'label' ? entity.text?.trim() : '') ||
                              entity.type.replace(/-/g, ' ');
                            return (
                              <li
                                key={entity.id}
                                draggable={!isOtherLevel}
                                onDragStart={(ev) => {
                                  if (isOtherLevel) return;
                                  setDragEntityId(entity.id);
                                  ev.dataTransfer.effectAllowed = 'move';
                                  ev.dataTransfer.setData('text/plain', entity.id);
                                }}
                                onDragOver={(ev) => {
                                  if (isOtherLevel) return;
                                  ev.preventDefault();
                                  ev.dataTransfer.dropEffect = 'move';
                                  const rect = ev.currentTarget.getBoundingClientRect();
                                  const position =
                                    ev.clientY < rect.top + rect.height / 2
                                      ? 'above'
                                      : 'below';
                                  if (
                                    dropTarget?.id !== entity.id ||
                                    dropTarget?.position !== position
                                  ) {
                                    setDropTarget({ id: entity.id, position });
                                  }
                                }}
                                onDrop={(ev) => {
                                  if (isOtherLevel) return;
                                  ev.preventDefault();
                                  const sourceId =
                                    ev.dataTransfer.getData('text/plain') || dragEntityId;
                                  if (sourceId && sourceId !== entity.id) {
                                    const rect = ev.currentTarget.getBoundingClientRect();
                                    const position =
                                      ev.clientY < rect.top + rect.height / 2
                                        ? 'above'
                                        : 'below';
                                    moveEntityInOrder(sourceId, entity.id, position);
                                  }
                                  setDragEntityId(null);
                                  setDropTarget(null);
                                }}
                                onDragEnd={() => {
                                  setDragEntityId(null);
                                  setDropTarget(null);
                                }}
                                className={`group flex items-center gap-1 pl-2.5 pr-1.5 h-7 text-[11px] transition-colors ${
                                  !isOtherLevel ? 'cursor-grab active:cursor-grabbing' : ''
                                } ${isDragging ? 'opacity-40' : ''} ${
                                  isDropAbove ? 'border-t-2 border-t-blue-600' : ''
                                } ${
                                  isDropBelow ? 'border-b-2 border-b-blue-600' : ''
                                } ${
                                  isSelected
                                    ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100/90 dark:hover:bg-slate-800/70'
                                }`}
                              >
                                <GripVertical
                                  className="w-3 h-3 shrink-0 text-slate-300 dark:text-slate-600 group-hover:text-slate-500 dark:group-hover:text-slate-400"
                                  aria-hidden="true"
                                />
                                <button
                                  type="button"
                                  data-testid={`layer-entity-${entity.id}`}
                                  onClick={() => {
                                    if (isOtherLevel) {
                                      setActiveLevelId(entity.levelId);
                                    }
                                    setSelectedId(entity.id);
                                  }}
                                  className="flex items-center gap-1.5 min-w-0 flex-1 h-full text-left cursor-pointer"
                                  title={`${rawLabel} (${entity.type}${level ? ` · ${level.name}` : ''}) · Drag to reorder`}
                                >
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0 border border-black/15 dark:border-white/20"
                                    style={{
                                      backgroundColor:
                                        entity.style.fill && entity.style.fill !== 'transparent'
                                          ? entity.style.fill
                                          : entity.style.stroke,
                                    }}
                                    aria-hidden="true"
                                  />
                                  <span className="truncate flex-1">{rawLabel}</span>
                                  {levels.length > 1 && isOtherLevel && level && (
                                    <span className="font-mono text-[9px] px-1 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400 shrink-0">
                                      {level.shortName}
                                    </span>
                                  )}
                                </button>
                                <div className="flex items-center gap-0.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateEntity(entity.id, { locked: !entity.locked })
                                    }
                                    aria-label={
                                      entity.locked ? `Unlock ${rawLabel}` : `Lock ${rawLabel}`
                                    }
                                    title={entity.locked ? 'Unlock element' : 'Lock element'}
                                    className={`w-5 h-5 rounded flex items-center justify-center cursor-pointer ${
                                      entity.locked
                                        ? 'text-amber-600 dark:text-amber-400'
                                        : 'opacity-0 group-hover:opacity-100 focus:opacity-100 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                                    }`}
                                  >
                                    {entity.locked ? (
                                      <Lock className="w-2.5 h-2.5" />
                                    ) : (
                                      <Unlock className="w-2.5 h-2.5" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => deleteEntity(entity.id)}
                                    aria-label={`Delete ${rawLabel}`}
                                    title="Delete element"
                                    className="w-5 h-5 rounded flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                                  >
                                    <Trash2 className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          )}
        </section>
      </div>
    </aside>
  );
}
