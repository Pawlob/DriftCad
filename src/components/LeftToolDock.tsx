import {
  ArrowUpDown,
  Bath,
  BrickWall,
  Car,
  Circle,
  Compass,
  CornerUpLeft,
  DoorOpen,
  Droplets,
  Eye,
  EyeOff,
  Footprints,
  GitBranch,
  Hand,
  ImagePlus,
  LayoutGrid,
  MousePointer2,
  Mountain,
  MoveUpRight,
  ParkingSquare,
  Pentagon,
  RectangleHorizontal,
  Repeat,
  Route,
  Ruler,
  Scan,
  Shrub,
  Sofa,
  Sprout,
  Square,
  SquareDashed,
  Sun,
  Tag,
  Trash2,
  TreePine,
  Trees,
  TrendingDown,
  TrendingUp,
  Type,
  Volume2,
  Waves,
  Wind,
  Workflow,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { useCadStore } from '../store/useCadStore';
import {
  ZONE_CATEGORY_PRESETS,
  type CoreKind,
  type OpeningKind,
  type StampKind,
  type ToolType,
} from '../types/cad';
import { CORE_LIBRARY } from '../utils/coreRenderer';
import { STAMP_LIBRARY } from '../utils/stampRenderer';

interface ToolItem {
  id: ToolType;
  label: string;
  shortcut: string;
  icon: typeof MousePointer2;
}

const STAMP_ICONS: Record<StampKind, typeof Compass> = {
  'north-arrow': Compass,
  'sun-path': Sun,
  'wind-arrow': Wind,
  'noise-source': Volume2,
  'view-good': Eye,
  'view-blocked': EyeOff,
  'access-pedestrian': Footprints,
  'access-vehicular': Car,
  'curb-cut': CornerUpLeft,
  'dropoff-loop': Repeat,
  'crosswalk': Workflow,
  'water-pond': Droplets,
  'water-stream': Waves,
  'wetland-marsh': Sprout,
  'tree-existing': TreePine,
  'tree-cluster': Trees,
  'shrub-vegetation': Shrub,
  'rock-outcrop': Mountain,
  'slope-contour': TrendingDown,
  'custom-image': ImagePlus,
};

const CORE_ICONS: Record<CoreKind, typeof Compass> = {
  'stair-uturn': ArrowUpDown,
  'stair-straight': ArrowUpDown,
  'stair-lshape': ArrowUpDown,
  elevator: LayoutGrid,
  'wet-core': Bath,
  reception: RectangleHorizontal,
  seating: Sofa,
  tree: TreePine,
};

const OPENING_OPTIONS: { id: OpeningKind; label: string; width: string }[] = [
  { id: 'swing-door', label: 'Swing Door', width: '0.9m' },
  { id: 'sliding-door', label: 'Sliding Door', width: '1.8m' },
  { id: 'window', label: 'Window', width: '2.0m' },
];

const COMMON_NAV_TOOLS: ToolItem[] = [
  { id: 'select', label: 'Select & Move', shortcut: 'V', icon: MousePointer2 },
  { id: 'pan', label: 'Pan Canvas', shortcut: 'H', icon: Hand },
];

const SITE_ANALYSIS_TOOLS: ToolItem[] = [
  { id: 'site-boundary', label: 'Site Boundary', shortcut: 'B', icon: Scan },
  { id: 'contour', label: 'Contour Line (Slope)', shortcut: 'E', icon: TrendingUp },
  { id: 'path-vehicular', label: 'Vehicular Road / Driveway', shortcut: 'U', icon: Route },
  { id: 'path-pedestrian', label: 'Pedestrian Walkway', shortcut: 'I', icon: Footprints },
  { id: 'stamp', label: 'Architectural Stamps', shortcut: 'S', icon: Compass },
  { id: 'line', label: 'Reference Vector', shortcut: 'L', icon: MoveUpRight },
];

const BUBBLE_DIAGRAM_TOOLS: ToolItem[] = [
  { id: 'bubble', label: 'Circle Bubble', shortcut: 'C', icon: Circle },
  { id: 'bubble-rect', label: 'Rounded Rect Bubble', shortcut: 'R', icon: Square },
  { id: 'bubble-poly', label: 'Irregular Bubble (Polygon)', shortcut: 'P', icon: Pentagon },
  { id: 'connector', label: 'Adjacency Connector', shortcut: 'A', icon: GitBranch },
];

const ZONING_TOOLS: ToolItem[] = [
  { id: 'zone-rect', label: 'Zoning Block', shortcut: 'Z', icon: RectangleHorizontal },
  { id: 'zone', label: 'Polygon / Zone', shortcut: 'P', icon: Pentagon },
  { id: 'site-boundary', label: 'Site Boundary', shortcut: 'B', icon: Scan },
  { id: 'path-vehicular', label: 'Vehicular Road / Driveway', shortcut: 'U', icon: Route },
  { id: 'path-pedestrian', label: 'Pedestrian Walkway', shortcut: 'I', icon: Footprints },
  { id: 'parking', label: 'Parking Bay Generator', shortcut: 'J', icon: ParkingSquare },
];

const SCHEMATIC_TOOLS: ToolItem[] = [
  { id: 'wall', label: 'Parametric Wall', shortcut: 'W', icon: BrickWall },
  { id: 'opening', label: 'Door / Window', shortcut: 'D', icon: DoorOpen },
  { id: 'core', label: 'Cores & Components', shortcut: 'O', icon: ArrowUpDown },
  { id: 'parking', label: 'Parking Bay Generator', shortcut: 'J', icon: ParkingSquare },
  { id: 'room-tag', label: 'Room Tag / Space Label', shortcut: 'N', icon: Tag },
  { id: 'zone-rect', label: 'Massing Block', shortcut: 'Z', icon: RectangleHorizontal },
];

interface LeftToolDockProps {
  onImportImageFile: (file: File) => void;
}

export function LeftToolDock({ onImportImageFile }: LeftToolDockProps) {
  const activeMode = useCadStore((s) => s.activeMode);
  const activeTool = useCadStore((s) => s.activeTool);
  const setActiveTool = useCadStore((s) => s.setActiveTool);
  const activeStampKind = useCadStore((s) => s.activeStampKind);
  const setActiveStampKind = useCadStore((s) => s.setActiveStampKind);
  const activeCustomStampId = useCadStore((s) => s.activeCustomStampId);
  const customStamps = useCadStore((s) => s.customStamps);
  const addCustomStamp = useCadStore((s) => s.addCustomStamp);
  const removeCustomStamp = useCadStore((s) => s.removeCustomStamp);
  const setActiveCustomStampId = useCadStore((s) => s.setActiveCustomStampId);
  const stampPaletteOpen = useCadStore((s) => s.stampPaletteOpen);
  const setStampPaletteOpen = useCadStore((s) => s.setStampPaletteOpen);
  const activeZoneCategory = useCadStore((s) => s.activeZoneCategory);
  const setActiveZoneCategory = useCadStore((s) => s.setActiveZoneCategory);
  const activeOpeningKind = useCadStore((s) => s.activeOpeningKind);
  const setActiveOpeningKind = useCadStore((s) => s.setActiveOpeningKind);
  const activeCoreKind = useCadStore((s) => s.activeCoreKind);
  const setActiveCoreKind = useCadStore((s) => s.setActiveCoreKind);
  const corePaletteOpen = useCadStore((s) => s.corePaletteOpen);
  const setCorePaletteOpen = useCadStore((s) => s.setCorePaletteOpen);
  const setSetbackModalOpen = useCadStore((s) => s.setSetbackModalOpen);
  const activeContourElevationM = useCadStore((s) => s.activeContourElevationM);
  const setActiveContourElevationM = useCadStore((s) => s.setActiveContourElevationM);
  const activeContourIntervalM = useCadStore((s) => s.activeContourIntervalM);
  const setActiveContourIntervalM = useCadStore((s) => s.setActiveContourIntervalM);

  const [zonePopoverOpen, setZonePopoverOpen] = useState(false);
  const [openingPopoverOpen, setOpeningPopoverOpen] = useState(false);
  const [contourPopoverOpen, setContourPopoverOpen] = useState(false);
  const [customStampLabel, setCustomStampLabel] = useState('');
  const [customStampError, setCustomStampError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stampPngInputRef = useRef<HTMLInputElement>(null);

  const handleImportCustomStampFile = (file: File) => {
    setCustomStampError(null);
    if (!file.type.startsWith('image/')) {
      setCustomStampError('Please select a PNG, SVG, WebP, or JPG image file.');
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => {
      setCustomStampError('Could not read the selected image file.');
    };
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        setCustomStampError('Could not load the selected image.');
        return;
      }
      const fallbackLabel = file.name
        .replace(/\.[^.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim();
      const label = customStampLabel.trim() || fallbackLabel || 'Custom Stamp';

      const img = new Image();
      img.onload = () => {
        const natW = Math.max(1, img.naturalWidth);
        const natH = Math.max(1, img.naturalHeight);
        const aspect = natW / natH;
        const maxSide = 768;
        let finalSrc = dataUrl;
        if (natW > maxSide || natH > maxSide) {
          const scale = maxSide / Math.max(natW, natH);
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(natW * scale));
          canvas.height = Math.max(1, Math.round(natH * scale));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            try {
              finalSrc = canvas.toDataURL('image/png');
            } catch {
              finalSrc = dataUrl;
            }
          }
        }
        addCustomStamp({
          label,
          src: finalSrc,
          fileName: file.name,
          aspect,
        });
        setCustomStampLabel('');
        setStampPaletteOpen(false);
      };
      img.onerror = () => {
        setCustomStampError('Selected file could not be decoded as an image.');
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const modeTools =
    activeMode === 'site-analysis'
      ? SITE_ANALYSIS_TOOLS
      : activeMode === 'bubble-diagram'
        ? BUBBLE_DIAGRAM_TOOLS
        : activeMode === 'zoning'
          ? ZONING_TOOLS
          : SCHEMATIC_TOOLS;

  const renderTool = (tool: ToolItem) => {
    const Icon = tool.icon;
    const isActive = activeTool === tool.id;
    const isStamp = tool.id === 'stamp';
    const isZoneRect = tool.id === 'zone-rect';
    const isOpening = tool.id === 'opening';
    const isCore = tool.id === 'core';
    const isContour = tool.id === 'contour';
    const isCalibrate = tool.id === 'calibrate';
    const isConnector = tool.id === 'connector';

    return (
      <button
        key={tool.id}
        type="button"
        onClick={() => {
          if (isStamp) {
            setZonePopoverOpen(false);
            setOpeningPopoverOpen(false);
            setCorePaletteOpen(false);
            setContourPopoverOpen(false);
            if (activeTool === 'stamp') {
              setStampPaletteOpen(!stampPaletteOpen);
            } else {
              setActiveTool('stamp');
              setStampPaletteOpen(true);
            }
          } else if (isContour) {
            setStampPaletteOpen(false);
            setZonePopoverOpen(false);
            setOpeningPopoverOpen(false);
            setCorePaletteOpen(false);
            if (activeTool === 'contour') {
              setContourPopoverOpen((v) => !v);
            } else {
              setActiveTool('contour');
              setContourPopoverOpen(true);
            }
          } else if (isCore) {
            setStampPaletteOpen(false);
            setZonePopoverOpen(false);
            setOpeningPopoverOpen(false);
            setContourPopoverOpen(false);
            if (activeTool === 'core') {
              setCorePaletteOpen(!corePaletteOpen);
            } else {
              setActiveTool('core');
              setCorePaletteOpen(true);
            }
          } else if (isZoneRect) {
            setStampPaletteOpen(false);
            setOpeningPopoverOpen(false);
            setCorePaletteOpen(false);
            setContourPopoverOpen(false);
            if (activeTool === 'zone-rect') {
              setZonePopoverOpen((v) => !v);
            } else {
              setActiveTool('zone-rect');
              setZonePopoverOpen(true);
            }
          } else if (isOpening) {
            setStampPaletteOpen(false);
            setZonePopoverOpen(false);
            setCorePaletteOpen(false);
            setContourPopoverOpen(false);
            if (activeTool === 'opening') {
              setOpeningPopoverOpen((v) => !v);
            } else {
              setActiveTool('opening');
              setOpeningPopoverOpen(true);
            }
          } else {
            setZonePopoverOpen(false);
            setOpeningPopoverOpen(false);
            setCorePaletteOpen(false);
            setContourPopoverOpen(false);
            setActiveTool(tool.id);
          }
        }}
        aria-label={`${tool.label} (${tool.shortcut})`}
        aria-pressed={isActive}
        aria-expanded={
          isStamp
            ? stampPaletteOpen
            : isCore
              ? corePaletteOpen
              : isZoneRect
                ? zonePopoverOpen
                : isOpening
                  ? openingPopoverOpen
                  : undefined
        }
        title={`${tool.label} (${tool.shortcut})`}
        className={`relative w-10 h-10 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
          isActive
            ? isCalibrate
              ? 'bg-amber-600 text-white'
              : isConnector
                ? 'bg-indigo-700 text-white'
                : tool.id === 'measure'
                  ? 'bg-cyan-700 text-white'
                  : 'bg-blue-700 dark:bg-blue-600 text-white'
            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
        }`}
      >
        <Icon className="w-[18px] h-[18px]" strokeWidth={1.8} />
        <span className="sr-only">{tool.label}</span>
      </button>
    );
  };

  return (
    <aside
      aria-label="Drafting tools"
      data-tour="tool-dock"
      className="relative w-13 shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-700/80 flex flex-col items-center py-2.5 gap-1.5 select-none z-20 transition-colors"
    >
      {/* Common Navigation Tools */}
      <div className="flex flex-col items-center gap-1">
        {COMMON_NAV_TOOLS.map(renderTool)}
      </div>

      <div className="w-7 h-px bg-slate-200 dark:bg-slate-700 my-1" role="separator" />

      {/* Context-Aware Mode Tools */}
      <div className="flex flex-col items-center gap-1">
        {modeTools.map(renderTool)}
        {activeMode === 'zoning' && (
          <button
            type="button"
            onClick={() => {
              setZonePopoverOpen(false);
              setSetbackModalOpen(true);
            }}
            aria-label="Setback Envelope Helper"
            title="Generate Buildable Envelope from Site Boundary Setbacks"
            className="w-10 h-10 rounded-md flex items-center justify-center text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 transition-colors cursor-pointer"
          >
            <SquareDashed className="w-[18px] h-[18px]" strokeWidth={1.8} />
            <span className="sr-only">Setback Envelope</span>
          </button>
        )}
      </div>

      <div className="w-7 h-px bg-slate-200 dark:bg-slate-700 my-1" role="separator" />

      {/* Always-available Text Annotation, Measure Ruler, Scale Calibration & Base Map */}
      <div className="flex flex-col items-center gap-1">
        {renderTool({ id: 'label', label: 'Text / Label', shortcut: 'T', icon: Type })}
        {renderTool({ id: 'measure', label: 'Measure Ruler', shortcut: 'M', icon: Ruler })}
        {renderTool({ id: 'calibrate', label: 'Calibrate Scale', shortcut: 'K', icon: Scan })}
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          aria-label="Import Base Map (Image, DXF, or DWG)"
          title="Import Base Map (PNG / JPG / SVG / DXF / DWG)"
          className="w-10 h-10 rounded-md flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
        >
          <ImagePlus className="w-[18px] h-[18px]" strokeWidth={1.8} />
        </button>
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
      </div>

      {/* Architectural Stamp Library Popover */}
      {stampPaletteOpen && activeMode === 'site-analysis' && (
        <div
          role="dialog"
          aria-label="Architectural stamp library"
          className="absolute left-[58px] top-[98px] w-72 max-h-[72vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg p-3 z-40"
        >
          <div className="flex items-center justify-between mb-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Site Analysis Stamps
            </h3>
            <button
              type="button"
              onClick={() => setStampPaletteOpen(false)}
              className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
            >
              Done
            </button>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2.5">
            Select a symbol, then click on the canvas to place it.
          </p>
          <div className="space-y-3">
            {(
              [
                { id: 'nature', title: 'Water & Natural Existing' },
                { id: 'climate', title: 'Climate & Context' },
                { id: 'access', title: 'Access & Street' },
              ] as const
            ).map((group) => {
              const items = STAMP_LIBRARY.filter((s) => s.category === group.id);
              return (
                <div key={group.id}>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-1.5">
                    {group.title}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {items.map((item) => {
                      const Icon = STAMP_ICONS[item.kind];
                      const isSelected =
                        activeStampKind === item.kind && activeTool === 'stamp';
                      return (
                        <button
                          key={item.kind}
                          type="button"
                          data-testid={`stamp-btn-${item.kind}`}
                          onClick={() => {
                            setActiveStampKind(item.kind);
                            setStampPaletteOpen(false);
                          }}
                          title={item.description}
                          className={`flex items-center gap-2 px-2 py-1.5 rounded border text-left text-xs transition-colors cursor-pointer ${
                            isSelected
                              ? 'border-blue-700 bg-blue-50 dark:bg-blue-950/60 text-blue-900 dark:text-blue-200 font-medium'
                              : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <Icon
                            className="w-4 h-4 shrink-0"
                            style={{ color: item.defaultStroke }}
                            strokeWidth={1.8}
                          />
                          <span className="truncate">{item.shortLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {/* Custom PNG Stamp Import & Library */}
            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Custom PNG Stamps
                </span>
                <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                  {customStamps.length}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  data-testid="custom-stamp-label-input"
                  value={customStampLabel}
                  onChange={(e) => setCustomStampLabel(e.target.value)}
                  placeholder="Label (e.g. Fountain)"
                  className="flex-1 min-w-0 h-7 px-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800 text-[11px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                />
                <button
                  type="button"
                  data-testid="btn-import-png-stamp"
                  onClick={() => stampPngInputRef.current?.click()}
                  className="h-7 px-2.5 rounded border border-blue-700 bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-medium flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>PNG</span>
                </button>
                <input
                  ref={stampPngInputRef}
                  type="file"
                  accept="image/png,image/webp,image/jpeg,image/svg+xml"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      handleImportCustomStampFile(file);
                    }
                    e.target.value = '';
                  }}
                />
              </div>

              {customStampError && (
                <p className="text-[10px] text-red-600 dark:text-red-400">
                  {customStampError}
                </p>
              )}

              {customStamps.length > 0 ? (
                <div className="grid grid-cols-2 gap-1.5">
                  {customStamps.map((item) => {
                    const isSelected =
                      activeTool === 'stamp' &&
                      activeStampKind === 'custom-image' &&
                      activeCustomStampId === item.id;
                    return (
                      <div
                        key={item.id}
                        className={`group relative flex items-center gap-1.5 px-1.5 py-1.5 rounded border transition-colors ${
                          isSelected
                            ? 'border-blue-700 bg-blue-50 dark:bg-blue-950/60 text-blue-900 dark:text-blue-200'
                            : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <button
                          type="button"
                          data-testid={`custom-stamp-btn-${item.id}`}
                          onClick={() => {
                            setActiveCustomStampId(item.id);
                            setStampPaletteOpen(false);
                          }}
                          title={`Place ${item.label}`}
                          className="flex items-center gap-1.5 min-w-0 flex-1 text-left text-[11px] font-medium cursor-pointer"
                        >
                          <img
                            src={item.src}
                            alt={item.label}
                            className="w-5 h-5 object-contain rounded-xs shrink-0 bg-white border border-slate-200/70"
                          />
                          <span className="truncate">{item.label}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => removeCustomStamp(item.id)}
                          aria-label={`Delete ${item.label}`}
                          title="Remove stamp"
                          className="w-4 h-4 rounded flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[10px] italic text-slate-400 dark:text-slate-500">
                  Import a transparent PNG symbol to reuse it across site plans and sheets.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Contour Line Elevation Popover */}
      {contourPopoverOpen &&
        activeMode === 'site-analysis' &&
        activeTool === 'contour' && (
          <div
            role="dialog"
            aria-label="Contour line settings"
            className="absolute left-[58px] top-[102px] w-60 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg p-3 z-40 space-y-2.5"
          >
            <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Contour Line (Slope)
              </h3>
              <button
                type="button"
                onClick={() => setContourPopoverOpen(false)}
                className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
              >
                Done
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Click points along a ridge line. Double-click or press Enter to finish — elevation auto-steps down.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-[10px] font-medium text-slate-600 dark:text-slate-400">
                  Elevation (m)
                </span>
                <input
                  type="number"
                  step="0.5"
                  value={activeContourElevationM}
                  onChange={(e) =>
                    setActiveContourElevationM(Number(e.target.value))
                  }
                  className="w-full h-7 px-2 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[10px] font-medium text-slate-600 dark:text-slate-400">
                  Step Interval
                </span>
                <select
                  value={activeContourIntervalM}
                  onChange={(e) =>
                    setActiveContourIntervalM(Number(e.target.value))
                  }
                  className="w-full h-7 px-1.5 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                >
                  <option value={0.5}>0.5 m</option>
                  <option value={1}>1.0 m</option>
                  <option value={2}>2.0 m</option>
                  <option value={5}>5.0 m</option>
                </select>
              </label>
            </div>
          </div>
        )}

      {/* Zoning Category Popover */}
      {zonePopoverOpen &&
        (activeMode === 'zoning' || activeMode === 'schematic') &&
        activeTool === 'zone-rect' && (
          <div
            role="dialog"
            aria-label="Zone category presets"
            className="absolute left-[58px] top-[104px] w-56 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg p-3 z-40"
          >
            <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Zone Category
              </h3>
              <button
                type="button"
                onClick={() => setZonePopoverOpen(false)}
                className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
              >
                Done
              </button>
            </div>
            <div className="space-y-1">
              {ZONE_CATEGORY_PRESETS.map((preset) => {
                const selected = activeZoneCategory === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setActiveZoneCategory(preset.id);
                      setZonePopoverOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded border text-xs transition-colors cursor-pointer ${
                      selected
                        ? 'border-blue-700 bg-blue-50 dark:bg-blue-950/60 text-blue-900 dark:text-blue-200 font-medium'
                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span
                        className="w-3 h-3 rounded-xs border"
                        style={{
                          backgroundColor: preset.fill,
                          borderColor: preset.stroke,
                        }}
                      />
                      <span>{preset.label}</span>
                    </span>
                    {preset.hatchPattern !== 'none' && (
                      <span className="text-[10px] capitalize text-slate-400 dark:text-slate-500">
                        {preset.hatchPattern}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

      {/* Door / Window Opening Picker Popover */}
      {openingPopoverOpen &&
        activeMode === 'schematic' &&
        activeTool === 'opening' && (
          <div
            role="dialog"
            aria-label="Door and window symbols"
            className="absolute left-[58px] top-[146px] w-52 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg p-3 z-40"
          >
            <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Door &amp; Window
              </h3>
              <button
                type="button"
                onClick={() => setOpeningPopoverOpen(false)}
                className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
              >
                Done
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2">
              Click on any wall segment to snap an opening.
            </p>
            <div className="space-y-1">
              {OPENING_OPTIONS.map((opt) => {
                const selected = activeOpeningKind === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setActiveOpeningKind(opt.id);
                      setOpeningPopoverOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded border text-xs transition-colors cursor-pointer ${
                      selected
                        ? 'border-blue-700 bg-blue-50 dark:bg-blue-950/60 text-blue-900 dark:text-blue-200 font-medium'
                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                      {opt.width}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

      {/* Schematic Cores & Components Library Popover */}
      {corePaletteOpen && activeMode === 'schematic' && activeTool === 'core' && (
        <div
          role="dialog"
          aria-label="Schematic components library"
          className="absolute left-[58px] top-[168px] w-64 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg p-3 z-40"
        >
          <div className="flex items-center justify-between mb-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Cores &amp; Components
            </h3>
            <button
              type="button"
              onClick={() => setCorePaletteOpen(false)}
              className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
            >
              Done
            </button>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2.5">
            Pick a drafting component, then click canvas to place.
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {CORE_LIBRARY.map((item) => {
              const Icon = CORE_ICONS[item.kind];
              const isSelected = activeCoreKind === item.kind && activeTool === 'core';
              return (
                <button
                  key={item.kind}
                  type="button"
                  onClick={() => {
                    setActiveCoreKind(item.kind);
                    setCorePaletteOpen(false);
                  }}
                  title={item.description}
                  className={`flex items-center gap-2 px-2 py-2 rounded border text-left text-xs transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-blue-700 bg-blue-50 dark:bg-blue-950/60 text-blue-900 dark:text-blue-200 font-medium'
                      : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <Icon
                    className="w-4 h-4 shrink-0"
                    style={{ color: item.defaultStroke }}
                    strokeWidth={1.8}
                  />
                  <span className="truncate">{item.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </aside>
  );
}
