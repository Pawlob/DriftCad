import {
  Box,
  Check,
  Copy,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Info,
  Layers,
  LayoutTemplate,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useCadStore } from '../store/useCadStore';
import { generateDxfString } from '../utils/dxfExporter';
import {
  CAD_LAYER_META,
  DEFAULT_SHEET_LAYER_FLAGS,
  PAPER_SIZE_LIST,
  STANDARD_SCALE_DENOMINATORS,
  getLevelDisplayName,
  sanitizeSlug,
  triggerTextDownload,
  type PaperSizeId,
  type SheetLayerFlags,
  type SheetOrientation,
  type SheetViewPreset,
  type TitleBlockMeta,
} from '../utils/exportTypes';
import { exportMultiPagePdf } from '../utils/pdfExporter';
import {
  downloadCanvasPng,
  renderPresentationSheetToCanvas,
} from '../utils/sheetRenderer';
import {
  buildSketchUp3dModel,
  generateColladaDae,
  generateObjAndMtl,
} from '../utils/sketchup3dExporter';
import {
  recordActivityEvent,
  type ExportFormatCode,
} from '../utils/adminService';
import { getCurrentUser } from '../utils/authService';
import type { ExportPngOptions } from './CanvasWorkspace';

interface PresentationModalProps {
  onExportViewportPng: (options?: ExportPngOptions) => void;
}

const SHEET_LAYER_ITEMS: { key: keyof SheetLayerFlags; label: string }[] = [
  { key: 'baseMap', label: 'Base Map Screenshot' },
  { key: 'siteAnalysis', label: 'Site Analysis Symbols' },
  { key: 'bubbleDiagram', label: 'Bubble Diagram' },
  { key: 'zoning', label: 'Zoning Blocks' },
  { key: 'structuralGrid', label: 'Structural Grid' },
  { key: 'schematic', label: 'Schematic Walls & Openings' },
  { key: 'annotations', label: 'Annotations & Labels' },
];

export function PresentationModal({
  onExportViewportPng,
}: PresentationModalProps) {
  const open = useCadStore((s) => s.exportModalOpen);
  const setOpen = useCadStore((s) => s.setExportModalOpen);
  const activeTab = useCadStore((s) => s.presentationTab);
  const setActiveTab = useCadStore((s) => s.setPresentationTab);

  const projectTitle = useCadStore((s) => s.projectTitle);
  const setProjectTitle = useCadStore((s) => s.setProjectTitle);
  const entities = useCadStore((s) => s.entities);
  const levels = useCadStore((s) => s.levels);
  const activeLevelId = useCadStore((s) => s.activeLevelId);
  const structuralGrid = useCadStore((s) => s.structuralGrid);
  const baseMap = useCadStore((s) => s.baseMap);
  const pixelsPerMeter = useCadStore((s) => s.pixelsPerMeter);
  const drawingStyle = useCadStore((s) => s.drawingStyle);

  const [paperSize, setPaperSize] = useState<PaperSizeId>('A3');
  const [orientation, setOrientation] = useState<SheetOrientation>('landscape');
  const [viewPreset, setViewPreset] = useState<SheetViewPreset>('bubble-zoning');
  const [layerFlags, setLayerFlags] = useState<SheetLayerFlags>(
    DEFAULT_SHEET_LAYER_FLAGS
  );
  const [titleBlock, setTitleBlock] = useState<TitleBlockMeta>(() => ({
    clientName: 'Civic Development Group',
    designerName: 'Driftcad Studio',
    date: new Date().toISOString().slice(0, 10),
    sheetNumber: 'A-101',
    autoScale: true,
    scaleDenominator: 200,
  }));
  const [computedScale, setComputedScale] = useState(200);

  // Export center settings
  const [pngScale, setPngScale] = useState<1 | 2 | 4>(2);
  const [pngTransparent, setPngTransparent] = useState(false);
  const [dxfScope, setDxfScope] = useState<'active' | 'all'>('all');
  const [dxfIncludeGrid, setDxfIncludeGrid] = useState(true);
  const [dxfIncludeText, setDxfIncludeText] = useState(true);
  const [floorHeightM, setFloorHeightM] = useState(3.2);
  const [wallHeightM, setWallHeightM] = useState(3.0);
  const [includeSlabs, setIncludeSlabs] = useState(true);
  const [includeZones3d, setIncludeZones3d] = useState(true);
  const [includeWalls3d, setIncludeWalls3d] = useState(true);
  const [showJsonPreview, setShowJsonPreview] = useState(false);

  const [copiedJson, setCopiedJson] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const baseMapImgRef = useRef<HTMLImageElement | null>(null);
  const [imgTick, setImgTick] = useState(0);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2600);
  };

  useEffect(() => {
    if (!baseMap?.src) {
      baseMapImgRef.current = null;
      setImgTick((t) => t + 1);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      baseMapImgRef.current = img;
      setImgTick((t) => t + 1);
    };
    img.src = baseMap.src;
  }, [baseMap?.src]);

  useEffect(() => {
    if (!open || activeTab !== 'composer' || !previewCanvasRef.current) return;
    const canvas = previewCanvasRef.current;
    // Render crisp preview at ~2.6 px/mm (A3 landscape => ~1092x772 px)
    const { scaleDenominator } = renderPresentationSheetToCanvas(
      canvas,
      {
        paperSize,
        orientation,
        viewPreset,
        layerFlags,
        titleBlock,
        projectTitle,
        entities,
        levels,
        structuralGrid,
        baseMap,
        baseMapImage: baseMapImgRef.current,
        pixelsPerMeter,
        transparentBg: false,
        drawingStyle,
        onAsyncImageLoad: () => setImgTick((t) => t + 1),
      },
      paperSize === 'A1' || paperSize === 'Arch D' ? 1.6 : 2.6
    );
    setComputedScale(scaleDenominator);
  }, [
    open,
    activeTab,
    paperSize,
    orientation,
    viewPreset,
    layerFlags,
    titleBlock,
    projectTitle,
    entities,
    levels,
    structuralGrid,
    baseMap,
    pixelsPerMeter,
    drawingStyle,
    imgTick,
  ]);

  // Escape to close
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  const model3d = useMemo(
    () =>
      buildSketchUp3dModel({
        entities,
        levels,
        defaultFloorHeightM: floorHeightM,
        wallExtrusionHeightM: wallHeightM,
        includeSlabs,
        includeZones: includeZones3d,
        includeWalls: includeWalls3d,
        projectTitle,
      }),
    [
      entities,
      levels,
      floorHeightM,
      wallHeightM,
      includeSlabs,
      includeZones3d,
      includeWalls3d,
      projectTitle,
    ]
  );

  const jsonPayload = useMemo(() => {
    if (!open || activeTab !== 'export' || !showJsonPreview) return '';
    return JSON.stringify(
      {
        schemaVersion: '1.0',
        units: 'meters',
        projectTitle,
        pixelsPerMeter,
        levels,
        structuralGrid,
        entities,
      },
      null,
      2
    );
  }, [
    open,
    activeTab,
    showJsonPreview,
    projectTitle,
    pixelsPerMeter,
    levels,
    structuralGrid,
    entities,
  ]);

  if (!open) return null;

  const slug = sanitizeSlug(projectTitle);

  const logExport = (format: ExportFormatCode, summary: string) => {
    const user = getCurrentUser();
    recordActivityEvent({
      type: 'export',
      actorName: user?.fullName ?? 'Guest User',
      actorEmail: user?.email,
      summary,
      detail: projectTitle,
      exportFormat: format,
    });
  };

  const handleExportSheetPng = (scale: 1 | 2 | 4, transparentBg: boolean) => {
    const offscreen = document.createElement('canvas');
    // Cap max pixel density on huge Arch D / A1 sheets so browsers never crash
    const basePxPerMm =
      paperSize === 'A1' || paperSize === 'Arch D' ? 1.8 : 2.5;
    renderPresentationSheetToCanvas(
      offscreen,
      {
        paperSize,
        orientation,
        viewPreset,
        layerFlags,
        titleBlock,
        projectTitle,
        entities,
        levels,
        structuralGrid,
        baseMap,
        baseMapImage: baseMapImgRef.current,
        pixelsPerMeter,
        transparentBg,
        drawingStyle,
      },
      basePxPerMm * scale
    );
    downloadCanvasPng(offscreen, `${slug}-${paperSize.toLowerCase().replace(/\s+/g, '')}-${scale}x.png`);
    logExport('PNG', `Exported ${paperSize} PNG sheet (${scale}x)`);
    showToast(`Exported ${paperSize} sheet PNG (${scale}x)`);
  };

  const handleExportPdf = () => {
    exportMultiPagePdf({
      paperSize,
      orientation,
      layerFlags,
      titleBlock,
      projectTitle,
      entities,
      levels,
      structuralGrid,
      baseMap,
      pixelsPerMeter,
    });
    logExport('PDF', `Exported ${levels.length + 3}-page presentation PDF`);
    showToast(`Exported ${levels.length + 3}-page presentation PDF`);
  };

  const handleExportDxf = () => {
    const dxf = generateDxfString({
      entities,
      structuralGrid,
      levelId: dxfScope === 'active' ? activeLevelId : 'all',
      includeGrid: dxfIncludeGrid,
      includeText: dxfIncludeText,
      projectTitle,
    });
    const scopeSuffix =
      dxfScope === 'active'
        ? sanitizeSlug(getLevelDisplayName(levels, activeLevelId))
        : 'all-levels';
    triggerTextDownload(dxf, `${slug}-${scopeSuffix}.dxf`, 'application/dxf');
    logExport('DXF', `Exported layered DXF (${scopeSuffix})`);
    showToast(`Exported AutoCAD-compatible .dxf (${scopeSuffix})`);
  };

  const handleExportDae = () => {
    const dae = generateColladaDae(model3d);
    triggerTextDownload(dae, `${slug}-massing.dae`, 'model/vnd.collada+xml');
    logExport('DAE', 'Exported SketchUp 3D Collada (.dae)');
    showToast('Exported SketchUp 3D Collada (.dae)');
  };

  const handleExportObj = () => {
    const mtlName = `${slug}-massing.mtl`;
    const { obj } = generateObjAndMtl(model3d, mtlName);
    triggerTextDownload(obj, `${slug}-massing.obj`, 'text/plain;charset=utf-8');
    logExport('OBJ', 'Exported Wavefront 3D mesh (.obj)');
    showToast('Exported Wavefront 3D mesh (.obj)');
  };

  const handleExportMtl = () => {
    const mtlName = `${slug}-massing.mtl`;
    const { mtl } = generateObjAndMtl(model3d, mtlName);
    triggerTextDownload(mtl, mtlName, 'text/plain;charset=utf-8');
    logExport('MTL', 'Exported 3D material library (.mtl)');
    showToast('Exported material library (.mtl)');
  };

  const buildFullJsonString = () =>
    JSON.stringify(
      {
        schemaVersion: '1.0',
        units: 'meters',
        projectTitle,
        pixelsPerMeter,
        levels,
        structuralGrid,
        baseMap: baseMap
          ? {
              fileName: baseMap.fileName,
              naturalWidth: baseMap.naturalWidth,
              naturalHeight: baseMap.naturalHeight,
              x: baseMap.x,
              y: baseMap.y,
              isCalibrated: baseMap.isCalibrated,
            }
          : null,
        entities,
      },
      null,
      2
    );

  const handleDownloadJson = () => {
    triggerTextDownload(
      buildFullJsonString(),
      `${slug}.json`,
      'application/json'
    );
    logExport('JSON', 'Exported normalized JSON geometry');
    showToast('Exported normalized JSON geometry');
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(buildFullJsonString());
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      showToast('Clipboard copy unavailable');
    }
  };

  const toggleLayerFlag = (key: keyof SheetLayerFlags) => {
    setLayerFlags((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const activeScaleText = titleBlock.autoScale
    ? `1:${computedScale} (auto)`
    : `1:${titleBlock.scaleDenominator}`;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="presentation-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div className="bg-white border border-slate-200 rounded-lg shadow-2xl w-full max-w-[1260px] h-[92vh] flex flex-col overflow-hidden">
        {/* Top Modal Header */}
        <div className="h-12 shrink-0 px-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <div className="flex items-center gap-4 min-w-0">
            <h2
              id="presentation-modal-title"
              className="text-sm font-semibold text-slate-900 whitespace-nowrap"
            >
              Presentation &amp; Export
            </h2>

            <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-md">
              <button
                type="button"
                data-testid="tab-sheet-composer"
                onClick={() => setActiveTab('composer')}
                className={`px-3 py-1 rounded text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'composer'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LayoutTemplate className="w-3.5 h-3.5" />
                <span>Sheet Composer</span>
              </button>
              <button
                type="button"
                data-testid="tab-export-center"
                onClick={() => setActiveTab('export')}
                className={`px-3 py-1 rounded text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'export'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Center</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {toastMsg && (
              <span
                data-testid="export-toast"
                className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-2.5 py-1 whitespace-nowrap"
              >
                {toastMsg}
              </span>
            )}
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close Presentation & Export dialog"
              className="w-7 h-7 rounded hover:bg-slate-200/70 text-slate-600 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {activeTab === 'composer' ? (
          <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
            {/* Sheet Preview Area */}
            <div className="flex-1 min-h-0 bg-slate-200/70 p-4 sm:p-6 flex flex-col items-center justify-center overflow-auto">
              <div className="bg-white shadow-xl border border-slate-300 max-w-full max-h-full flex items-center justify-center overflow-hidden">
                <canvas
                  ref={previewCanvasRef}
                  data-testid="sheet-preview-canvas"
                  className="block max-w-full max-h-[70vh] w-auto h-auto"
                />
              </div>
              <div className="mt-2.5 flex items-center gap-4 text-[11px] font-mono tabular-nums text-slate-600">
                <span>
                  {paperSize} · {orientation.toUpperCase()}
                </span>
                <span>Scale {activeScaleText}</span>
                <span>Sheet {titleBlock.sheetNumber || 'A-101'}</span>
              </div>
            </div>

            {/* Composer Controls Sidebar */}
            <aside className="w-full lg:w-[320px] shrink-0 border-t lg:border-t-0 lg:border-l border-slate-200 bg-white flex flex-col min-h-0">
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {/* Paper & Orientation */}
                <section className="space-y-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Sheet Setup
                  </h3>
                  <div className="space-y-2">
                    <label className="block text-xs text-slate-600">
                      Paper Size
                      <select
                        data-testid="paper-size-select"
                        value={paperSize}
                        onChange={(e) => setPaperSize(e.target.value as PaperSizeId)}
                        className="mt-1 w-full h-8 px-2 rounded border border-slate-300 bg-white text-xs text-slate-800"
                      >
                        {PAPER_SIZE_LIST.map((spec) => (
                          <option key={spec.id} value={spec.id}>
                            {spec.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="grid grid-cols-2 gap-1.5">
                      {(['landscape', 'portrait'] as SheetOrientation[]).map((o) => (
                        <button
                          key={o}
                          type="button"
                          data-testid={`orientation-${o}`}
                          onClick={() => setOrientation(o)}
                          className={`h-8 rounded border text-xs font-medium capitalize transition-colors cursor-pointer ${
                            orientation === o
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {o}
                        </button>
                      ))}
                    </div>

                    <label className="block text-xs text-slate-600">
                      View Preset
                      <select
                        data-testid="view-preset-select"
                        value={viewPreset}
                        onChange={(e) =>
                          setViewPreset(e.target.value as SheetViewPreset)
                        }
                        className="mt-1 w-full h-8 px-2 rounded border border-slate-300 bg-white text-xs text-slate-800"
                      >
                        <option value="site-analysis">Site Analysis</option>
                        <option value="bubble-zoning">Bubble &amp; Zoning</option>
                        {levels.map((lvl) => (
                          <option key={lvl.id} value={`level:${lvl.id}`}>
                            {lvl.name} — Schematic
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={titleBlock.autoScale}
                          onChange={(e) =>
                            setTitleBlock((prev) => ({
                              ...prev,
                              autoScale: e.target.checked,
                            }))
                          }
                          className="rounded border-slate-300"
                        />
                        <span>Auto Scale</span>
                      </label>
                      <select
                        disabled={titleBlock.autoScale}
                        value={
                          titleBlock.autoScale
                            ? computedScale
                            : titleBlock.scaleDenominator
                        }
                        onChange={(e) =>
                          setTitleBlock((prev) => ({
                            ...prev,
                            scaleDenominator: Number(e.target.value),
                          }))
                        }
                        className="h-7 px-2 rounded border border-slate-300 bg-white font-mono text-xs text-slate-800 disabled:bg-slate-100 disabled:text-slate-400"
                      >
                        {STANDARD_SCALE_DENOMINATORS.map((d) => (
                          <option key={d} value={d}>
                            1:{d}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </section>

                {/* Title Block Fields */}
                <section className="space-y-2 pt-3 border-t border-slate-200">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Title Block
                  </h3>
                  <div className="space-y-2">
                    <label className="block text-xs text-slate-600">
                      Project Name
                      <input
                        type="text"
                        value={projectTitle}
                        onChange={(e) => setProjectTitle(e.target.value)}
                        className="mt-1 w-full h-8 px-2 rounded border border-slate-300 text-xs text-slate-900"
                      />
                    </label>
                    <label className="block text-xs text-slate-600">
                      Client
                      <input
                        type="text"
                        value={titleBlock.clientName}
                        onChange={(e) =>
                          setTitleBlock((prev) => ({
                            ...prev,
                            clientName: e.target.value,
                          }))
                        }
                        className="mt-1 w-full h-8 px-2 rounded border border-slate-300 text-xs text-slate-900"
                      />
                    </label>
                    <label className="block text-xs text-slate-600">
                      Designer / Architect
                      <input
                        type="text"
                        value={titleBlock.designerName}
                        onChange={(e) =>
                          setTitleBlock((prev) => ({
                            ...prev,
                            designerName: e.target.value,
                          }))
                        }
                        className="mt-1 w-full h-8 px-2 rounded border border-slate-300 text-xs text-slate-900"
                      />
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block text-xs text-slate-600">
                        Date
                        <input
                          type="date"
                          value={titleBlock.date}
                          onChange={(e) =>
                            setTitleBlock((prev) => ({
                              ...prev,
                              date: e.target.value,
                            }))
                          }
                          className="mt-1 w-full h-8 px-1.5 rounded border border-slate-300 font-mono text-[11px] text-slate-900"
                        />
                      </label>
                      <label className="block text-xs text-slate-600">
                        Sheet No.
                        <input
                          type="text"
                          value={titleBlock.sheetNumber}
                          onChange={(e) =>
                            setTitleBlock((prev) => ({
                              ...prev,
                              sheetNumber: e.target.value,
                            }))
                          }
                          className="mt-1 w-full h-8 px-2 rounded border border-slate-300 font-mono text-xs text-slate-900"
                        />
                      </label>
                    </div>
                  </div>
                </section>

                {/* Sheet Layer Visibility */}
                <section className="space-y-2 pt-3 border-t border-slate-200">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5" />
                    <span>Included Layers</span>
                  </h3>
                  <div className="space-y-1.5">
                    {SHEET_LAYER_ITEMS.map((item) => (
                      <label
                        key={item.key}
                        className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer py-0.5"
                      >
                        <input
                          type="checkbox"
                          checked={layerFlags[item.key]}
                          onChange={() => toggleLayerFlag(item.key)}
                          data-testid={`sheet-layer-${item.key}`}
                          className="rounded border-slate-300"
                        />
                        <span>{item.label}</span>
                      </label>
                    ))}
                  </div>
                </section>
              </div>

              {/* Sticky Composer Export Actions */}
              <div className="p-3.5 border-t border-slate-200 bg-slate-50 space-y-2">
                <button
                  type="button"
                  onClick={() => handleExportSheetPng(2, false)}
                  className="w-full h-9 rounded bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Export Sheet PNG (2x)</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportPdf}
                  className="w-full h-9 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Export Multi-Page PDF ({levels.length + 3} pp)</span>
                </button>
              </div>
            </aside>
          </div>
        ) : (
          /* Export Center Tab */
          <div className="flex-1 min-h-0 overflow-y-auto p-5 bg-[#f4f5f7]">
            <div className="max-w-5xl mx-auto space-y-4">
              {/* Required universal format notice */}
              <div
                data-testid="cad-sketchup-note"
                className="flex items-start gap-2.5 p-3 rounded-md border border-blue-200 bg-blue-50 text-blue-900 text-xs leading-relaxed"
              >
                <Info className="w-4 h-4 shrink-0 mt-0.5 text-blue-700" />
                <p>
                  Exports universal CAD <code className="font-mono font-semibold">.dxf</code>{' '}
                  (opens directly in AutoCAD to save as <code className="font-mono font-semibold">.dwg</code>) and
                  3D <code className="font-mono font-semibold">.dae</code>/
                  <code className="font-mono font-semibold">.obj</code> (imports directly into
                  SketchUp with 3D extruded walls, zones, and tags).
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* 1. High-Res PNG Export */}
                <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded bg-slate-100 text-slate-800 flex items-center justify-center">
                        <ImageIcon className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          High-Resolution PNG
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          Print-ready raster image of sheet or active viewport
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-1">
                      <span className="text-xs text-slate-600">Resolution</span>
                      <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded border border-slate-200">
                        {([1, 2, 4] as const).map((s) => (
                          <button
                            key={s}
                            type="button"
                            data-testid={`png-scale-${s}x`}
                            onClick={() => setPngScale(s)}
                            className={`px-2.5 py-1 rounded text-xs font-mono font-medium cursor-pointer transition-colors ${
                              pngScale === s
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {s}x
                          </button>
                        ))}
                      </div>
                    </div>

                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pngTransparent}
                        onChange={(e) => setPngTransparent(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      <span>Transparent background</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => handleExportSheetPng(pngScale, pngTransparent)}
                      className="h-9 rounded bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium cursor-pointer"
                    >
                      Sheet PNG ({pngScale}x)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onExportViewportPng({
                          scale: pngScale,
                          transparentBg: pngTransparent,
                        });
                        showToast(`Exported viewport PNG (${pngScale}x)`);
                      }}
                      className="h-9 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium cursor-pointer"
                    >
                      Viewport PNG ({pngScale}x)
                    </button>
                  </div>
                </div>

                {/* 2. Multi-Page Vector PDF Package */}
                <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded bg-slate-100 text-slate-800 flex items-center justify-center">
                        <FileText className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          Multi-Page Vector PDF Package
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          {paperSize} {orientation} · Title blocks, north arrows &amp; scale bars
                        </p>
                      </div>
                    </div>

                    <ul className="space-y-1 text-xs text-slate-600 font-mono bg-slate-50 border border-slate-200 rounded p-2.5">
                      <li className="flex justify-between">
                        <span>A-001 · Site Analysis &amp; Context</span>
                        <span className="text-slate-400">p.1</span>
                      </li>
                      <li className="flex justify-between">
                        <span>A-002 · Bubble Diagram &amp; Zoning</span>
                        <span className="text-slate-400">p.2</span>
                      </li>
                      {levels.map((lvl, idx) => (
                        <li key={lvl.id} className="flex justify-between">
                          <span>
                            A-{101 + idx} · {lvl.name} Schematic
                          </span>
                          <span className="text-slate-400">p.{3 + idx}</span>
                        </li>
                      ))}
                      <li className="flex justify-between border-t border-slate-200 pt-1 mt-1 text-slate-800">
                        <span>A-{101 + levels.length} · Program &amp; Feasibility Schedule</span>
                        <span className="text-slate-400">p.{3 + levels.length}</span>
                      </li>
                    </ul>
                  </div>

                  <button
                    type="button"
                    data-testid="export-pdf-btn"
                    onClick={handleExportPdf}
                    className="h-9 w-full rounded bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download PDF Package ({levels.length + 3} Pages)</span>
                  </button>
                </div>

                {/* 3. AutoCAD / DWG-Compatible DXF */}
                <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded bg-slate-100 text-slate-800 flex items-center justify-center">
                        <FileSpreadsheet className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          AutoCAD / DWG-Compatible (.dxf)
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          ASCII AC1015 · 1 unit = 1 meter · Y-up CAD coordinates
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700">
                      <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded border border-slate-200">
                        {(['all', 'active'] as const).map((scope) => (
                          <button
                            key={scope}
                            type="button"
                            onClick={() => setDxfScope(scope)}
                            className={`px-2 py-1 rounded text-xs font-medium cursor-pointer ${
                              dxfScope === scope
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600'
                            }`}
                          >
                            {scope === 'all' ? 'All Levels' : 'Active Level'}
                          </button>
                        ))}
                      </div>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={dxfIncludeGrid}
                          onChange={(e) => setDxfIncludeGrid(e.target.checked)}
                          className="rounded border-slate-300"
                        />
                        <span>Grid</span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={dxfIncludeText}
                          onChange={(e) => setDxfIncludeText(e.target.checked)}
                          className="rounded border-slate-300"
                        />
                        <span>Text &amp; Areas</span>
                      </label>
                    </div>

                    <div className="max-h-60 overflow-y-auto border border-slate-200 rounded">
                      <table className="w-full text-[11px]">
                        <thead className="bg-slate-50 text-slate-500 sticky top-0">
                          <tr>
                            <th className="text-left font-medium px-2 py-1.5">Layer</th>
                            <th className="text-left font-medium px-2 py-1.5">Contents</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {CAD_LAYER_META.map((layer) => (
                            <tr key={layer.name}>
                              <td className="px-2 py-1 font-mono text-slate-800 whitespace-nowrap">
                                {layer.name}
                              </td>
                              <td className="px-2 py-1 text-slate-500">{layer.desc}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <button
                    type="button"
                    data-testid="export-dxf-btn"
                    onClick={handleExportDxf}
                    className="h-9 w-full rounded bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download CAD (.dxf)</span>
                  </button>
                </div>

                {/* 4. SketchUp 3D Massing */}
                <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded bg-slate-100 text-slate-800 flex items-center justify-center">
                        <Box className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          SketchUp 3D Massing (.dae / .obj)
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          Extruded slabs, stacked zones &amp; walls with door/window cutouts
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="block text-xs text-slate-600">
                        Default Floor-to-Floor Height (m)
                        <input
                          type="number"
                          step="0.1"
                          min="2.0"
                          max="12.0"
                          data-testid="input-floor-height"
                          value={floorHeightM}
                          onChange={(e) =>
                            setFloorHeightM(Math.max(2, Number(e.target.value) || 3.2))
                          }
                          className="mt-1 w-full h-8 px-2 rounded border border-slate-300 font-mono text-xs text-slate-900"
                        />
                      </label>
                      <label className="block text-xs text-slate-600">
                        Wall Extrusion Height (m)
                        <input
                          type="number"
                          step="0.1"
                          min="1.5"
                          max="10.0"
                          data-testid="input-wall-height"
                          value={wallHeightM}
                          onChange={(e) =>
                            setWallHeightM(Math.max(1.5, Number(e.target.value) || 3.0))
                          }
                          className="mt-1 w-full h-8 px-2 rounded border border-slate-300 font-mono text-xs text-slate-900"
                        />
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeSlabs}
                          onChange={(e) => setIncludeSlabs(e.target.checked)}
                          className="rounded border-slate-300"
                        />
                        <span>Floor Slabs</span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeZones3d}
                          onChange={(e) => setIncludeZones3d(e.target.checked)}
                          className="rounded border-slate-300"
                        />
                        <span>Zoning Blocks</span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeWalls3d}
                          onChange={(e) => setIncludeWalls3d(e.target.checked)}
                          className="rounded border-slate-300"
                        />
                        <span>Parametric Walls</span>
                      </label>
                    </div>

                    <div
                      data-testid="sketchup-3d-stats"
                      className="grid grid-cols-5 gap-1.5 text-center bg-slate-50 border border-slate-200 rounded p-2"
                    >
                      {[
                        ['Slabs', model3d.stats.slabCount],
                        ['Zones', model3d.stats.zoneCount],
                        ['Walls', model3d.stats.wallSegmentCount],
                        ['Cutouts', model3d.stats.openingCutoutCount],
                        ['Tris', model3d.stats.totalTriangles],
                      ].map(([lbl, val]) => (
                        <div key={String(lbl)}>
                          <div className="text-[10px] text-slate-500 uppercase">
                            {lbl}
                          </div>
                          <div className="text-xs font-mono font-semibold tabular-nums text-slate-900">
                            {val}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      data-testid="export-dae-btn"
                      onClick={handleExportDae}
                      className="h-9 rounded bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium cursor-pointer"
                    >
                      .DAE (Collada)
                    </button>
                    <button
                      type="button"
                      data-testid="export-obj-btn"
                      onClick={handleExportObj}
                      className="h-9 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium cursor-pointer"
                    >
                      .OBJ Mesh
                    </button>
                    <button
                      type="button"
                      data-testid="export-mtl-btn"
                      onClick={handleExportMtl}
                      className="h-9 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium cursor-pointer"
                    >
                      .MTL Mats
                    </button>
                  </div>
                </div>
              </div>

              {/* 5. Normalized JSON Geometry */}
              <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded bg-slate-100 text-slate-800 flex items-center justify-center">
                      <FileCode2 className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        Normalized Scene Geometry (.json)
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Structured meter coordinates, layers, levels, and structural grid ({entities.length} objects)
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowJsonPreview((v) => !v)}
                      className="h-8 px-3 rounded border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                    >
                      {showJsonPreview ? 'Hide Preview' : 'Preview JSON'}
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyJson}
                      className="h-8 px-3 rounded border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedJson ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedJson ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadJson}
                      className="h-8 px-3 rounded bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download .json</span>
                    </button>
                  </div>
                </div>
                {showJsonPreview && (
                  <pre className="max-h-56 overflow-auto rounded bg-slate-900 text-slate-100 p-3 text-[11px] font-mono leading-relaxed">
                    {jsonPayload}
                  </pre>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
