import { Check, Copy, Download, FileJson, Image, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useCadStore } from '../store/useCadStore';
import { buildExportDocument } from '../utils/geometry';

interface ExportModalProps {
  onDownloadPng: () => void;
}

export function ExportModal({ onDownloadPng }: ExportModalProps) {
  const isOpen = useCadStore((s) => s.exportModalOpen);
  const setOpen = useCadStore((s) => s.setExportModalOpen);
  const projectTitle = useCadStore((s) => s.projectTitle);
  const pixelsPerMeter = useCadStore((s) => s.pixelsPerMeter);
  const baseMap = useCadStore((s) => s.baseMap);
  const layers = useCadStore((s) => s.layers);
  const levels = useCadStore((s) => s.levels);
  const structuralGrid = useCadStore((s) => s.structuralGrid);
  const entities = useCadStore((s) => s.entities);
  const zoom = useCadStore((s) => s.viewport.zoom);

  const [copied, setCopied] = useState(false);

  const exportDoc = useMemo(
    () =>
      buildExportDocument({
        projectTitle,
        pixelsPerMeter,
        baseMap,
        layers,
        levels,
        structuralGrid,
        entities,
        zoom,
      }),
    [projectTitle, pixelsPerMeter, baseMap, layers, levels, structuralGrid, entities, zoom]
  );

  if (!isOpen) return null;

  const jsonString = JSON.stringify(exportDoc, null, 2);
  const safeSlug =
    projectTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'draftgrid-project';

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(jsonString);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleDownloadJson = () => {
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeSlug}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/35 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-dialog-title"
    >
      <div className="w-full max-w-2xl bg-white rounded-lg border border-slate-200 shadow-lg overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between shrink-0">
          <h2
            id="export-dialog-title"
            className="text-sm font-semibold text-slate-900"
          >
            Export Workspace
          </h2>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close export modal"
            className="w-7 h-7 rounded flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto studio-scroll">
          {/* Active formats */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleDownloadJson}
              className="flex items-start gap-3 p-3.5 rounded-md border border-slate-200 hover:border-blue-700 hover:bg-blue-50/40 text-left transition-colors cursor-pointer"
            >
              <FileJson className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-semibold text-slate-900">
                  Normalized JSON (.json)
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Real-world meter geometry, layers, and calibration metadata
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={onDownloadPng}
              className="flex items-start gap-3 p-3.5 rounded-md border border-slate-200 hover:border-blue-700 hover:bg-blue-50/40 text-left transition-colors cursor-pointer"
            >
              <Image className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-semibold text-slate-900">
                  Canvas Snapshot (.png)
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  High-resolution raster image of current viewport
                </p>
              </div>
            </button>
          </div>

          {/* Planned CAD exporters */}
          <div className="border-t border-slate-100 pt-4">
            <h3 className="text-xs font-semibold text-slate-700 mb-2.5">
              Future CAD Exporters
            </h3>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-500">
              <span>PDF Sheet · Planned</span>
              <span className="text-slate-300">·</span>
              <span>DXF / DWG Vector · Planned</span>
              <span className="text-slate-300">·</span>
              <span>SketchUp (.skp) · Planned</span>
            </div>
          </div>

          {/* Normalized JSON preview */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700">
                Scene Geometry Preview ({entities.length} objects · meters)
              </span>
              <button
                type="button"
                onClick={handleCopyJson}
                className="h-7 px-2.5 rounded border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 flex items-center gap-1.5 cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy JSON</span>
                  </>
                )}
              </button>
            </div>
            <pre className="h-52 overflow-auto studio-scroll rounded-md bg-slate-950 text-slate-200 p-3.5 text-[11px] font-mono leading-relaxed">
              {jsonString}
            </pre>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="h-8 px-3.5 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handleDownloadJson}
            className="h-8 px-3.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download JSON</span>
          </button>
        </div>
      </div>
    </div>
  );
}
