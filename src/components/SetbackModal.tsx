import React, { useMemo, useState } from 'react';
import { SquareDashed, X } from 'lucide-react';
import { useCadStore } from '../store/useCadStore';
import type { ZoneEntity } from '../types/cad';
import { computeSetbackPolygon } from '../utils/metrics';

export const SetbackModal: React.FC = () => {
  const open = useCadStore((s) => s.setbackModalOpen);
  const entities = useCadStore((s) => s.entities);
  const setSetbackModalOpen = useCadStore((s) => s.setSetbackModalOpen);
  const applySetbackEnvelope = useCadStore((s) => s.applySetbackEnvelope);

  const [front, setFront] = useState('4.0');
  const [rear, setRear] = useState('3.0');
  const [left, setLeft] = useState('3.0');
  const [right, setRight] = useState('3.0');
  const [error, setError] = useState<string | null>(null);

  const siteBoundary = useMemo(
    () =>
      entities.find(
        (e): e is ZoneEntity => e.type === 'zone' && Boolean(e.isSiteBoundary)
      ) ?? null,
    [entities]
  );

  const preview = useMemo(() => {
    if (!siteBoundary) return null;
    return computeSetbackPolygon(siteBoundary.points, {
      front: parseFloat(front) || 0,
      rear: parseFloat(rear) || 0,
      left: parseFloat(left) || 0,
      right: parseFloat(right) || 0,
    });
  }, [siteBoundary, front, rear, left, right]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = applySetbackEnvelope({
      front: Math.max(0, parseFloat(front) || 0),
      rear: Math.max(0, parseFloat(rear) || 0),
      left: Math.max(0, parseFloat(left) || 0),
      right: Math.max(0, parseFloat(right) || 0),
    });
    if (!res.ok) {
      setError(res.error ?? 'Unable to generate setback envelope.');
    } else {
      setError(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="setback-modal-title"
    >
      <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <SquareDashed className="h-4 w-4 text-emerald-700" />
            <h2
              id="setback-modal-title"
              className="text-sm font-semibold text-slate-900"
            >
              Setback &amp; Buildable Envelope
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setSetbackModalOpen(false)}
            aria-label="Close modal"
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-4">
          {!siteBoundary ? (
            <div className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              No Site Boundary polygon found. Switch to Site Analysis and draw a Site Boundary first.
            </div>
          ) : (
            <p className="text-xs text-slate-600">
              Generate an inner buildable zone inset from{' '}
              <span className="font-semibold text-slate-800">
                {siteBoundary.label}
              </span>{' '}
              (<span className="font-mono tabular-nums">{siteBoundary.metrics.areaSqM.toFixed(1)} m²</span>).
            </p>
          )}

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-[11px] font-medium text-slate-700">
                Front / South (m)
              </span>
              <input
                type="number"
                step="0.5"
                min="0"
                value={front}
                onChange={(e) => setFront(e.target.value)}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-medium text-slate-700">
                Rear / North (m)
              </span>
              <input
                type="number"
                step="0.5"
                min="0"
                value={rear}
                onChange={(e) => setRear(e.target.value)}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-medium text-slate-700">
                Left / West (m)
              </span>
              <input
                type="number"
                step="0.5"
                min="0"
                value={left}
                onChange={(e) => setLeft(e.target.value)}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-medium text-slate-700">
                Right / East (m)
              </span>
              <input
                type="number"
                step="0.5"
                min="0"
                value={right}
                onChange={(e) => setRight(e.target.value)}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </label>
          </div>

          {preview && preview.ok && (
            <div className="rounded border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900 flex items-center justify-between">
              <span>Resulting Buildable Area</span>
              <span className="font-mono font-semibold tabular-nums">
                {preview.areaSqM.toFixed(1)} m²
              </span>
            </div>
          )}

          {(error || (preview && !preview.ok)) && (
            <p className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error ?? (preview && !preview.ok ? preview.error : '')}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setSetbackModalOpen(false)}
              className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!siteBoundary || (preview !== null && !preview.ok)}
              className="rounded bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
            >
              Generate Envelope
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
