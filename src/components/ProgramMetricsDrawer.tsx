import React, { useMemo } from 'react';
import { X } from 'lucide-react';
import { useCadStore } from '../store/useCadStore';
import { calculateFeasibilitySummary } from '../utils/metrics';

export const ProgramMetricsDrawer: React.FC = () => {
  const open = useCadStore((s) => s.metricsPanelOpen);
  const entities = useCadStore((s) => s.entities);
  const levels = useCadStore((s) => s.levels);
  const selectedId = useCadStore((s) => s.selectedId);
  const setSelectedId = useCadStore((s) => s.setSelectedId);
  const setActiveLevelId = useCadStore((s) => s.setActiveLevelId);
  const setMetricsPanelOpen = useCadStore((s) => s.setMetricsPanelOpen);

  const summary = useMemo(
    () => calculateFeasibilitySummary(entities, levels),
    [entities, levels]
  );

  if (!open) return null;

  return (
    <section
      aria-label="Program and Feasibility Metrics"
      className="shrink-0 border-t border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-[0_-4px_16px_rgba(15,23,42,0.06)] max-h-60 flex flex-col transition-colors"
    >
      {/* Header + KPI Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/80 px-4 py-2">
        <div className="flex flex-wrap items-center gap-5">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Total Site Area
            </p>
            <p className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {summary.siteAreaSqM.toFixed(1)}{' '}
              <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">m²</span>
            </p>
          </div>
          <div className="h-6 w-px bg-slate-200 dark:bg-slate-700 hidden sm:block" />
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Building Footprint
            </p>
            <p className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {summary.buildingFootprintSqM.toFixed(1)}{' '}
              <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">m²</span>
            </p>
          </div>
          <div className="h-6 w-px bg-slate-200 dark:bg-slate-700 hidden sm:block" />
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Site Coverage
            </p>
            <p className="font-mono text-sm font-semibold tabular-nums text-blue-700 dark:text-blue-400">
              {summary.siteCoveragePct !== null
                ? `${summary.siteCoveragePct.toFixed(1)}%`
                : '—'}
            </p>
          </div>
          <div className="h-6 w-px bg-slate-200 dark:bg-slate-700 hidden sm:block" />
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Total GFA
            </p>
            <p className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {summary.totalGfaSqM.toFixed(1)}{' '}
              <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">m²</span>
            </p>
          </div>
          <div className="h-6 w-px bg-slate-200 dark:bg-slate-700 hidden sm:block" />
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              FAR
            </p>
            <p className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {summary.far !== null ? summary.far.toFixed(2) : '—'}
            </p>
          </div>
          <div className="h-6 w-px bg-slate-200 dark:bg-slate-700 hidden md:block" />
          <div data-testid="kpi-vehicular">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Vehicular
            </p>
            <p className="font-mono text-sm font-semibold tabular-nums text-slate-700 dark:text-slate-200">
              {summary.vehicularAreaSqM.toFixed(1)}{' '}
              <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">m²</span>
            </p>
          </div>
          <div className="h-6 w-px bg-slate-200 dark:bg-slate-700 hidden md:block" />
          <div data-testid="kpi-pedestrian">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Pedestrian
            </p>
            <p className="font-mono text-sm font-semibold tabular-nums text-amber-700 dark:text-amber-400">
              {summary.pedestrianAreaSqM.toFixed(1)}{' '}
              <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">m²</span>
            </p>
          </div>
          <div className="h-6 w-px bg-slate-200 dark:bg-slate-700 hidden md:block" />
          <div data-testid="kpi-parking">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Parking
            </p>
            <p className="font-mono text-sm font-semibold tabular-nums text-indigo-700 dark:text-indigo-400">
              {summary.parkingStallCount}{' '}
              <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                stalls
              </span>
            </p>
          </div>
          <div className="h-6 w-px bg-slate-200 dark:bg-slate-700 hidden md:block" />
          <div data-testid="kpi-green">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Green / Open
            </p>
            <p className="font-mono text-sm font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
              {summary.greenOpenSpacePct !== null
                ? `${summary.greenOpenSpacePct.toFixed(1)}%`
                : '—'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setMetricsPanelOpen(false)}
          aria-label="Close Program and Metrics panel"
          className="rounded p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Program Schedule Table */}
      <div className="overflow-auto flex-1 studio-scroll">
        {summary.scheduleRows.length === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
            Draw program bubbles or zoning blocks to populate the live area schedule.
          </p>
        ) : (
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800 text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
              <tr>
                <th className="py-1.5 pl-4 pr-3 font-semibold">Program / Zone</th>
                <th className="py-1.5 px-3 font-semibold">Level</th>
                <th className="py-1.5 px-3 font-semibold">Category</th>
                <th className="py-1.5 px-3 font-semibold text-right">Target m²</th>
                <th className="py-1.5 px-3 font-semibold text-right">Drawn m²</th>
                <th className="py-1.5 pl-3 pr-4 font-semibold text-right">Variance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {summary.scheduleRows.map((row) => {
                const isSelected = row.id === selectedId;
                const varianceColor =
                  row.variancePct === null
                    ? 'text-slate-400 dark:text-slate-500'
                    : Math.abs(row.variancePct) <= 5
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : Math.abs(row.variancePct) <= 15
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-rose-700 dark:text-rose-400';

                return (
                  <tr
                    key={row.id}
                    onClick={() => {
                      setActiveLevelId(row.levelId);
                      setSelectedId(row.id);
                    }}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-blue-50 dark:bg-blue-950/60'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <td className="py-1.5 pl-4 pr-3 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      <span
                        className="mr-2 inline-block h-2.5 w-2.5 rounded-xs align-middle"
                        style={{ backgroundColor: row.color }}
                      />
                      {row.label}
                      <span className="ml-1.5 text-[10px] font-normal text-slate-400 dark:text-slate-500">
                        {row.type === 'bubble' ? 'Bubble' : 'Zone'}
                      </span>
                    </td>
                    <td className="py-1.5 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {row.levelName}
                    </td>
                    <td className="py-1.5 px-3 capitalize text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {row.category.replace('-', ' ')}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {row.targetAreaSqM !== null
                        ? row.targetAreaSqM.toFixed(1)
                        : '—'}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                      {row.actualAreaSqM.toFixed(1)}
                    </td>
                    <td
                      className={`py-1.5 pl-3 pr-4 text-right font-mono tabular-nums font-medium ${varianceColor}`}
                    >
                      {row.variancePct !== null
                        ? `${row.variancePct > 0 ? '+' : ''}${row.variancePct.toFixed(1)}%`
                        : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
};
