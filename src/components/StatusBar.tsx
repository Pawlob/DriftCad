import { Compass } from 'lucide-react';
import { useCadStore } from '../store/useCadStore';
import { formatScaleRatio, roundTo } from '../utils/geometry';
import { getStampDefinition } from '../utils/stampRenderer';

interface StatusBarProps {
  polygonVertexCount: number;
  connectorSourceLabel: string | null;
  onStartTour?: () => void;
}

export function StatusBar({
  polygonVertexCount,
  connectorSourceLabel,
  onStartTour,
}: StatusBarProps) {
  const cursorWorld = useCadStore((s) => s.cursorWorld);
  const zoom = useCadStore((s) => s.viewport.zoom);
  const pixelsPerMeter = useCadStore((s) => s.pixelsPerMeter);
  const activeTool = useCadStore((s) => s.activeTool);
  const activeStampKind = useCadStore((s) => s.activeStampKind);
  const activeCustomStampId = useCadStore((s) => s.activeCustomStampId);
  const customStamps = useCadStore((s) => s.customStamps);
  const calibration = useCadStore((s) => s.calibration);
  const baseMap = useCadStore((s) => s.baseMap);
  const activeContourElevationM = useCadStore((s) => s.activeContourElevationM);
  const activeContourIntervalM = useCadStore((s) => s.activeContourIntervalM);

  const scaleRatio = formatScaleRatio(pixelsPerMeter, zoom);

  let hint = 'Scroll to zoom · Drag background with Pan or Space+Drag';
  if (activeTool === 'select') {
    hint = 'Click object to inspect · Drag to align with smart guides';
  } else if (activeTool === 'pan') {
    hint = 'Drag anywhere to pan the infinite canvas';
  } else if (activeTool === 'line') {
    hint = 'Click and drag to draw a vector · Hold Shift for 45° angle lock';
  } else if (activeTool === 'bubble') {
    hint = 'Click and drag from center to place a circular program bubble';
  } else if (activeTool === 'bubble-rect') {
    hint = 'Click and drag to place a rounded-rectangle program zone';
  } else if (activeTool === 'bubble-poly') {
    hint =
      polygonVertexCount === 0
        ? 'Irregular Bubble: Click corners to trace a custom shape · Hold Shift for ortho lock'
        : `Irregular Bubble (${polygonVertexCount} pts) · Click start point, double-click, or Enter to close`;
  } else if (activeTool === 'connector') {
    hint = connectorSourceLabel
      ? `Linking from "${connectorSourceLabel}" — click target bubble to connect`
      : 'Click first program bubble, then click target bubble to attach smart connector';
  } else if (activeTool === 'stamp') {
    const customAsset =
      activeStampKind === 'custom-image'
        ? customStamps.find((cs) => cs.id === activeCustomStampId) ?? customStamps[0]
        : null;
    const def = getStampDefinition(activeStampKind);
    const label = customAsset ? customAsset.label : def.label;
    hint = `Click on canvas to place ${label} stamp · Rotate & scale in Inspector`;
  } else if (activeTool === 'site-boundary') {
    hint =
      polygonVertexCount === 0
        ? 'Site Boundary: Click first corner · Hold Shift for ortho 45°/90° lock'
        : `Site Boundary (${polygonVertexCount} pts) · Hold Shift for ortho · Double-click or Enter to close`;
  } else if (activeTool === 'zone') {
    hint =
      polygonVertexCount === 0
        ? 'Click to place first polygon vertex · Hold Shift for ortho lock'
        : `Click to add vertices (${polygonVertexCount} placed) · Enter or double-click to close`;
  } else if (activeTool === 'zone-rect') {
    hint = 'Click and drag to place an orthogonal zoning block (snaps to structural grid if enabled)';
  } else if (activeTool === 'wall') {
    hint =
      polygonVertexCount === 0
        ? 'Parametric Wall: Click start point · Hold Shift for ortho lock · Double-click or Enter to finish'
        : `Wall polyline (${polygonVertexCount} pts) · Double-click or Enter to finish`;
  } else if (activeTool === 'opening') {
    hint = 'Click near any wall segment to snap a door or window opening';
  } else if (activeTool === 'contour') {
    hint =
      polygonVertexCount === 0
        ? `Contour (${activeContourElevationM.toFixed(1)}m, step ${activeContourIntervalM}m): Click points along slope · Double-click or Enter to finish`
        : `Contour ${activeContourElevationM.toFixed(1)}m (${polygonVertexCount} pts) · Double-click or Enter to finish`;
  } else if (activeTool === 'path-vehicular') {
    hint =
      polygonVertexCount === 0
        ? 'Vehicular Road (6m): Click points along centerline · Hold Shift for ortho · Double-click or Enter to finish'
        : `Vehicular Road (${polygonVertexCount} pts) · Double-click or Enter to finish`;
  } else if (activeTool === 'path-pedestrian') {
    hint =
      polygonVertexCount === 0
        ? 'Pedestrian Walkway (2m): Click points along path · Hold Shift for ortho · Double-click or Enter to finish'
        : `Pedestrian Walkway (${polygonVertexCount} pts) · Double-click or Enter to finish`;
  } else if (activeTool === 'core') {
    hint = 'Click on canvas to place vertical core or schematic component · Rotate & resize in Inspector';
  } else if (activeTool === 'parking') {
    hint =
      polygonVertexCount === 0
        ? 'Parking Bay (snaps to boundary): Click points along boundary · Double-click or Enter to finish'
        : `Parking Bay (${polygonVertexCount} pts) · Fills angled gaps with greenery · Double-click or Enter to finish`;
  } else if (activeTool === 'room-tag') {
    hint = 'Click on canvas to place room schedule tag (Name, L × W, Net m²)';
  } else if (activeTool === 'label') {
    hint = 'Click anywhere on canvas to place an annotation label';
  } else if (activeTool === 'measure') {
    hint =
      polygonVertexCount === 0
        ? 'Measure Ruler (M): Click points to measure distance & enclosed area · Esc to clear'
        : `Measuring (${polygonVertexCount} pts) · Double-click or Enter to keep, Esc to clear`;
  } else if (activeTool === 'calibrate') {
    if (!calibration.pointA) {
      hint = 'Calibration Step 1/2: Click the first reference point on the base map';
    } else if (!calibration.pointB) {
      hint = 'Calibration Step 2/2: Click the second reference point along a known length';
    } else {
      hint = 'Enter the real-world distance in meters to apply scale';
    }
  }

  const setShortcutsModalOpen = useCadStore((s) => s.setShortcutsModalOpen);

  return (
    <footer className="h-7 shrink-0 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-700/80 px-3 flex items-center justify-between gap-4 text-[11px] text-slate-600 dark:text-slate-400 select-none z-20 transition-colors">
      <div className="flex items-center gap-4 min-w-0">
        <div
          className="flex items-center gap-2 font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0"
          aria-label="Cursor coordinates in meters"
        >
          <span>
            X <strong className="font-semibold">{cursorWorld.x.toFixed(2)}</strong> m
          </span>
          <span className="text-slate-300 dark:text-slate-600">·</span>
          <span>
            Y <strong className="font-semibold">{cursorWorld.y.toFixed(2)}</strong> m
          </span>
        </div>
        <span className="text-slate-300 dark:text-slate-600 hidden md:inline" aria-hidden="true">
          |
        </span>
        <span
          className={`truncate hidden md:inline ${
            activeTool === 'calibrate'
              ? 'text-amber-700 dark:text-amber-400 font-medium'
              : activeTool === 'connector'
                ? 'text-indigo-700 dark:text-indigo-400 font-medium'
                : activeTool === 'measure'
                  ? 'text-cyan-700 dark:text-cyan-400 font-medium'
                  : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          {hint}
        </span>
      </div>

      <div className="flex items-center gap-2.5 font-mono tabular-nums whitespace-nowrap shrink-0">
        <span>{Math.round(zoom * 100)}%</span>
        <span className="text-slate-300 dark:text-slate-600">·</span>
        <span
          data-testid="scale-status"
          className={
            baseMap && !baseMap.isCalibrated
              ? 'text-amber-700 dark:text-amber-400 font-medium'
              : 'text-slate-700 dark:text-slate-300'
          }
        >
          {baseMap && !baseMap.isCalibrated ? 'Uncalibrated · ' : ''}
          {scaleRatio} · {roundTo(pixelsPerMeter, 2)} px/m
        </span>
        <span className="text-slate-300 dark:text-slate-600">|</span>
        {onStartTour && (
          <button
            type="button"
            data-testid="btn-start-tour"
            onClick={onStartTour}
            title="Start Interactive Workspace Tour"
            aria-label="Start interactive workspace tour"
            className="h-5 px-1.5 rounded border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-sans font-medium text-[10px] inline-flex items-center gap-1 cursor-pointer transition-colors"
          >
            <Compass className="w-3 h-3" />
            <span className="hidden sm:inline">Tour</span>
          </button>
        )}
        <button
          type="button"
          data-testid="btn-shortcuts"
          onClick={() => setShortcutsModalOpen(true)}
          title="Keyboard Shortcuts Cheat Sheet (?)"
          aria-label="Open keyboard shortcuts cheat sheet"
          className="w-5 h-5 rounded border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-sans font-semibold text-[11px] flex items-center justify-center cursor-pointer"
        >
          ?
        </button>
      </div>
    </footer>
  );
}
