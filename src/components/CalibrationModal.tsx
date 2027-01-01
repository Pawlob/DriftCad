import { Ruler, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useCadStore } from '../store/useCadStore';
import { roundTo } from '../utils/geometry';

interface CalibrationModalProps {
  onCalibrated?: () => void;
}

export function CalibrationModal({ onCalibrated }: CalibrationModalProps) {
  const calibration = useCadStore((s) => s.calibration);
  const pixelsPerMeter = useCadStore((s) => s.pixelsPerMeter);
  const applyCalibration = useCadStore((s) => s.applyCalibration);
  const cancelCalibration = useCadStore((s) => s.cancelCalibration);
  const entityCount = useCadStore((s) => s.entities.length);

  const [distanceInput, setDistanceInput] = useState('20');
  const [rescaleExisting, setRescaleExisting] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (calibration.modalOpen) {
      const currentEstimate = calibration.pixelDistance / pixelsPerMeter;
      setDistanceInput(roundTo(currentEstimate, 2).toString());
      setError(null);
    }
  }, [calibration.modalOpen, calibration.pixelDistance, pixelsPerMeter]);

  if (!calibration.modalOpen) return null;

  const parsed = Number(distanceInput);
  const isValid = Number.isFinite(parsed) && parsed > 0;
  const previewPpm = isValid ? calibration.pixelDistance / parsed : null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = applyCalibration(parsed, rescaleExisting);
    if (!res.ok) {
      setError(res.error ?? 'Invalid distance.');
    } else {
      requestAnimationFrame(() => {
        onCalibrated?.();
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/35 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="calibration-dialog-title"
    >
      <div className="w-full max-w-md bg-white rounded-lg border border-slate-200 shadow-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Ruler className="w-4 h-4 text-amber-600" />
            <h2
              id="calibration-dialog-title"
              className="text-sm font-semibold text-slate-900"
            >
              Calibrate Map Scale
            </h2>
          </div>
          <button
            type="button"
            onClick={cancelCalibration}
            aria-label="Cancel calibration"
            className="w-7 h-7 rounded flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="flex items-baseline justify-between text-xs text-slate-600 bg-slate-50 px-3.5 py-2.5 rounded-md border border-slate-200/80">
            <span>Measured span between points</span>
            <span className="font-mono font-semibold tabular-nums text-slate-900">
              {calibration.pixelDistance.toFixed(1)} px
            </span>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="real-distance-meters"
              className="block text-xs font-medium text-slate-700"
            >
              Real-world distance (meters)
            </label>
            <div className="relative">
              <input
                id="real-distance-meters"
                type="number"
                step="0.01"
                min="0.01"
                autoFocus
                value={distanceInput}
                onChange={(e) => {
                  setDistanceInput(e.target.value);
                  setError(null);
                }}
                placeholder="e.g. 20.00"
                className="w-full h-10 px-3 pr-10 rounded-md border border-slate-300 text-sm font-mono tabular-nums text-slate-900 focus:border-blue-700"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-500">
                m
              </span>
            </div>
            {error && (
              <p className="text-xs text-red-600 font-medium">{error}</p>
            )}
          </div>

          {previewPpm !== null && (
            <div className="text-xs text-slate-600 flex items-center justify-between pt-1">
              <span>Computed calibration ratio</span>
              <span className="font-mono font-semibold tabular-nums text-slate-900">
                {roundTo(previewPpm, 2)} px/m
              </span>
            </div>
          )}

          {entityCount > 0 && (
            <label className="flex items-start gap-2.5 text-xs text-slate-600 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={rescaleExisting}
                onChange={(e) => setRescaleExisting(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-blue-700"
              />
              <span>
                Re-measure existing shapes ({entityCount}) so traced geometry stays aligned to the map
              </span>
            </label>
          )}

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={cancelCalibration}
              className="h-9 px-3.5 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!isValid}
              className="h-9 px-4 rounded-md bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 text-white text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              Apply Scale
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
