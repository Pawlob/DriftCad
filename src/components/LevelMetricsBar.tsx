import React, { useMemo } from 'react';
import {
  BarChart3,
  ChevronDown,
  ChevronUp,
  Grid3X3,
  Layers,
  Magnet,
  Plus,
} from 'lucide-react';
import { useCadStore } from '../store/useCadStore';
import { WORKSPACE_MODES } from '../types/cad';
import { calculateFeasibilitySummary } from '../utils/metrics';
import { shouldShowOnionSkinControl } from '../utils/modeVisibility';

export const LevelMetricsBar: React.FC = () => {
  const activeMode = useCadStore((s) => s.activeMode);
  const setActiveMode = useCadStore((s) => s.setActiveMode);
  const workspaceView = useCadStore((s) => s.workspaceView);
  const levels = useCadStore((s) => s.levels);
  const activeLevelId = useCadStore((s) => s.activeLevelId);
  const onionSkinEnabled = useCadStore((s) => s.onionSkinEnabled);
  const structuralGrid = useCadStore((s) => s.structuralGrid);
  const metricsPanelOpen = useCadStore((s) => s.metricsPanelOpen);
  const entities = useCadStore((s) => s.entities);

  const setActiveLevelId = useCadStore((s) => s.setActiveLevelId);
  const addLevel = useCadStore((s) => s.addLevel);
  const toggleOnionSkin = useCadStore((s) => s.toggleOnionSkin);
  const updateStructuralGrid = useCadStore((s) => s.updateStructuralGrid);
  const setMetricsPanelOpen = useCadStore((s) => s.setMetricsPanelOpen);

  const summary = useMemo(
    () => calculateFeasibilitySummary(entities, levels),
    [entities, levels]
  );

  return (
    <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50/90 dark:bg-slate-900/95 px-3 text-xs select-none overflow-x-auto transition-colors">
      {/* Left: Mode Switcher (in 2D view) + Multi-floor Level Switcher + Grid */}
      <div data-tour="mode-levels" className="flex items-center gap-2 shrink-0">
        {workspaceView === '2d' && (
          <>
            <nav
              aria-label="Workspace mode"
              className="flex items-center gap-0.5 p-0.5 bg-white dark:bg-slate-800 rounded-md border border-slate-200 dark:border-slate-700 shrink-0"
            >
              {WORKSPACE_MODES.map((mode) => {
                const isActive = mode.id === activeMode;
                const shortLabel =
                  mode.id === 'site-analysis'
                    ? 'Site'
                    : mode.id === 'bubble-diagram'
                      ? 'Bubble'
                      : mode.label;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setActiveMode(mode.id)}
                    title={mode.description}
                    aria-pressed={isActive}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-slate-900 dark:bg-blue-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    <span className="xl:hidden">{shortLabel}</span>
                    <span className="hidden xl:inline">{mode.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="h-4 w-px bg-slate-200 dark:bg-slate-700 hidden sm:block" />
          </>
        )}

        <span className="hidden 2xl:inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          <Layers className="h-3.5 w-3.5 text-slate-400" />
          Level
        </span>
        <div
          className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5"
          role="tablist"
          aria-label="Floor levels"
        >
          {levels.map((level) => {
            const active = level.id === activeLevelId;
            return (
              <button
                key={level.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveLevelId(level.id)}
                title={`${level.name} (Elev. +${level.elevationM.toFixed(1)} m)`}
                className={`rounded px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-blue-700 dark:bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                {level.shortName}
              </button>
            );
          })}
          <button
            type="button"
            onClick={addLevel}
            title="Add Floor Level"
            className="ml-0.5 inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-blue-700 transition-colors cursor-pointer"
          >
            <Plus className="h-3 w-3" />
            <span className="hidden md:inline">Add</span>
          </button>
        </div>

        {shouldShowOnionSkinControl(activeMode) && (
          <button
            type="button"
            onClick={toggleOnionSkin}
            aria-pressed={onionSkinEnabled}
            title="Toggle Onion Skin underlay showing Ground Floor & Site Boundary on upper levels"
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
              onionSkinEnabled
                ? 'border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            <span>Onion</span>
          </button>
        )}

        {/* Structural Grid Controls (Schematic mode only) */}
        {activeMode === 'schematic' && (
          <>
            <button
              type="button"
              onClick={() =>
                updateStructuralGrid({ enabled: !structuralGrid.enabled })
              }
              aria-pressed={structuralGrid.enabled}
              title={`Toggle Structural Column Grid (${structuralGrid.spacingXM}m × ${structuralGrid.spacingYM}m)`}
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                structuralGrid.enabled
                  ? 'border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              <Grid3X3 className="h-3 w-3" />
              <span className="font-mono text-[10px] tabular-nums">
                {structuralGrid.spacingXM}×{structuralGrid.spacingYM}m
              </span>
            </button>

            {structuralGrid.enabled && (
              <button
                type="button"
                onClick={() =>
                  updateStructuralGrid({ snapEnabled: !structuralGrid.snapEnabled })
                }
                aria-pressed={structuralGrid.snapEnabled}
                title="Snap new geometry and walls to structural grid intersections (G)"
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  structuralGrid.snapEnabled
                    ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                }`}
              >
                <Magnet className="h-3 w-3" />
                <span className="hidden lg:inline">Snap</span>
              </button>
            )}
          </>
        )}
      </div>

      {/* Right: Inline Feasibility KPIs + Drawer Toggle */}
      <div className="flex items-center gap-2.5 shrink-0">
        <div className="hidden lg:flex items-center gap-2.5 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
          <span>
            <span className="font-sans text-[10px] uppercase tracking-wider text-slate-400 mr-1">
              Site
            </span>
            {summary.siteAreaSqM.toFixed(0)}m²
          </span>
          <span className="text-slate-300 dark:text-slate-700">|</span>
          <span>
            <span className="font-sans text-[10px] uppercase tracking-wider text-slate-400 mr-1">
              Cov
            </span>
            {summary.siteCoveragePct !== null
              ? `${summary.siteCoveragePct.toFixed(1)}%`
              : '—'}
          </span>
          <span className="text-slate-300 dark:text-slate-700">|</span>
          <span>
            <span className="font-sans text-[10px] uppercase tracking-wider text-slate-400 mr-1">
              GFA
            </span>
            {summary.totalGfaSqM.toFixed(0)}m²
          </span>
          <span className="text-slate-300 dark:text-slate-700">|</span>
          <span>
            <span className="font-sans text-[10px] uppercase tracking-wider text-slate-400 mr-1">
              FAR
            </span>
            {summary.far !== null ? summary.far.toFixed(2) : '—'}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setMetricsPanelOpen(!metricsPanelOpen)}
          aria-expanded={metricsPanelOpen}
          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
            metricsPanelOpen
              ? 'border-blue-700 bg-blue-700 text-white'
              : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
          }`}
        >
          <BarChart3 className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">Program &amp; Metrics</span>
          <span className="xl:hidden">Metrics</span>
          {metricsPanelOpen ? (
            <ChevronDown className="h-3 w-3" />
          ) : (
            <ChevronUp className="h-3 w-3" />
          )}
        </button>
      </div>
    </div>
  );
};
