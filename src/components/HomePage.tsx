import {
  ArrowRight,
  Box,
  Check,
  Copy,
  Download,
  FileJson,
  FolderOpen,
  ImagePlus,
  Layers,
  LogOut,
  Megaphone,
  Moon,
  Pencil,
  Plus,
  Sparkles,
  Sun,
  Table2,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import {
  PROJECT_TEMPLATES,
  type ProjectTemplateId,
} from '../data/projectTemplates';
import {
  BUILTIN_HOME_LABELS,
  formatSiteArea,
  type CustomStarterTemplate,
  type PlatformSettings,
} from '../utils/adminService';
import type { PublicUser } from '../utils/authService';
import {
  buildThumbnailGeometry,
  computeProjectSiteAreaSqM,
  formatRelativeTime,
  type RecentProjectEntry,
} from '../utils/recentProjects';
import heroMassingImage from '../assets/images/studio_massing_preview_1798802611730.jpg';
import { DriftcadLogo } from './DriftcadLogo';
import { ProjectThumbnail } from './ProjectThumbnail';

const WORKFLOW_STEPS = [
  {
    num: '01.',
    title: 'Calibrate Map & Site Analysis',
    detail:
      'Import a site screenshot or DXF/DWG plan, set true meter scale with two clicks, trace irregular parcel boundaries, setbacks, contours, sun, and wind.',
  },
  {
    num: '02.',
    title: 'Bubble & Circulation Flow',
    detail:
      'Sketch circular, rounded, or irregular polygon program bubbles scaled to target m² with live adjacency connectors and contained room labels.',
  },
  {
    num: '03.',
    title: 'Multi-Level Zoning & Schematic',
    detail:
      'Stack floor levels with buildable site floors, double-line walls, doors, windows, stairs, curved roads, and angled parking bays with greenery islands.',
  },
  {
    num: '04.',
    title: 'Export CAD, SketchUp & PDF',
    detail:
      'Compose presentation sheets and export crisp PNGs, scaled vector PDFs, layered DXF/DWG files, and true-scale 3D massing for SketchUp or Blender.',
  },
];

const EXPORT_FORMATS = [
  {
    code: 'PNG',
    name: 'Presentation Graphics',
    detail: 'High-DPI transparent or paper-sheet diagrams and 3D viewport captures.',
  },
  {
    code: 'PDF',
    name: 'Scaled Vector Sheets',
    detail: 'Multi-page A3/A1 architectural booklets with title blocks and area schedules.',
  },
  {
    code: 'DXF / DWG',
    name: 'CAD Linework',
    detail: 'Clean metric layers for boundaries, walls, openings, paths, and annotations.',
  },
  {
    code: 'SKP / DAE / OBJ',
    name: '3D Massing Models',
    detail: 'Grouped floor plates, extruded walls, site floors, roads, and parking bays.',
  },
];

interface HomePageProps {
  recentProjects: RecentProjectEntry[];
  activeProjectTitle: string;
  activeEntityCount: number;
  theme: 'light' | 'dark';
  currentUser: PublicUser | null;
  platformSettings: PlatformSettings;
  customTemplates: CustomStarterTemplate[];
  onToggleTheme: () => void;
  onOpenAuth: (mode?: 'login' | 'signup') => void;
  onLogout: () => void;
  onResumeWorkspace: () => void;
  onStartFromSiteMap: (file: File) => void;
  onStartBlank: () => void;
  onOpenProjectFile: (file: File) => void;
  onOpenRecentProject: (entry: RecentProjectEntry) => void;
  onRenameRecentProject: (id: string, title: string) => void;
  onDuplicateRecentProject: (id: string) => void;
  onExportRecentProject: (entry: RecentProjectEntry) => void;
  onDeleteRecentProject: (id: string) => void;
  onOpenTemplate: (templateId: ProjectTemplateId) => void;
  onOpenCustomTemplate: (template: CustomStarterTemplate) => void;
  onOpenAllTemplates: () => void;
  onOpenLocalFolderDb: () => void;
  localFolderName?: string | null;
}

export function HomePage({
  recentProjects,
  activeProjectTitle,
  activeEntityCount,
  theme,
  currentUser,
  platformSettings,
  customTemplates,
  onToggleTheme,
  onOpenAuth,
  onLogout,
  onResumeWorkspace,
  onStartFromSiteMap,
  onStartBlank,
  onOpenProjectFile,
  onOpenRecentProject,
  onRenameRecentProject,
  onDuplicateRecentProject,
  onExportRecentProject,
  onDeleteRecentProject,
  onOpenTemplate,
  onOpenCustomTemplate,
  onOpenAllTemplates,
  onOpenLocalFolderDb,
  localFolderName,
}: HomePageProps) {
  const siteMapInputRef = useRef<HTMLInputElement>(null);
  const projectFileInputRef = useRef<HTMLInputElement>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  const visibleTemplates = useMemo(() => {
    const items: Array<
      | {
          kind: 'builtin';
          id: ProjectTemplateId;
          displayTitle: string;
          tagLine: string;
          dimensionsLabel: string;
          siteAreaSqM: number;
          levelCount: number;
          thumbnail: ReturnType<typeof buildThumbnailGeometry>;
        }
      | {
          kind: 'custom';
          id: string;
          custom: CustomStarterTemplate;
          displayTitle: string;
          tagLine: string;
          dimensionsLabel: string;
          siteAreaSqM: number;
          levelCount: number;
          thumbnail: ReturnType<typeof buildThumbnailGeometry>;
        }
    > = [];

    for (const cfg of platformSettings.templateConfigs) {
      if (!cfg.enabled) continue;
      if (cfg.source === 'custom') {
        const ct = customTemplates.find((t) => t.id === cfg.id);
        if (!ct) continue;
        items.push({
          kind: 'custom',
          id: ct.id,
          custom: ct,
          displayTitle: ct.name,
          tagLine: ct.subtitle,
          dimensionsLabel: ct.dimensionsLabel,
          siteAreaSqM: ct.siteAreaSqM,
          levelCount: ct.levelCount,
          thumbnail: ct.thumbnail,
        });
      } else {
        const tpl = PROJECT_TEMPLATES.find((t) => t.id === (cfg.id as ProjectTemplateId));
        if (!tpl) continue;
        const built = tpl.build();
        const meta = BUILTIN_HOME_LABELS[tpl.id];
        items.push({
          kind: 'builtin',
          id: tpl.id,
          displayTitle: meta?.displayTitle ?? tpl.name,
          tagLine: meta?.tagLine ?? tpl.subtitle,
          dimensionsLabel: tpl.dimensionsLabel,
          siteAreaSqM: computeProjectSiteAreaSqM(built.entities),
          levelCount: built.levels.length,
          thumbnail: buildThumbnailGeometry(built.entities),
        });
      }
    }
    return items.slice(0, 8);
  }, [platformSettings.templateConfigs, customTemplates]);

  // Build crisp mini-stage thumbnails directly from real studio templates
  const stagePreviews = useMemo(() => {
    const bubbleTpl = PROJECT_TEMPLATES.find((t) => t.id === 'bubble-program')?.build();
    const zoningTpl = PROJECT_TEMPLATES.find((t) => t.id === 'irregular-masterplan')?.build();
    const villaTpl = PROJECT_TEMPLATES.find((t) => t.id === 'residential-20x30')?.build();
    return {
      site: zoningTpl ? buildThumbnailGeometry(zoningTpl.entities, 200, 120) : null,
      bubble: bubbleTpl ? buildThumbnailGeometry(bubbleTpl.entities, 200, 120) : null,
      zoning: villaTpl ? buildThumbnailGeometry(villaTpl.entities, 200, 120) : null,
    };
  }, []);

  const startRename = (entry: RecentProjectEntry) => {
    setEditingId(entry.id);
    setDraftTitle(entry.projectTitle);
    setConfirmDeleteId(null);
  };

  const commitRename = () => {
    if (!editingId) return;
    const trimmed = draftTitle.trim();
    if (trimmed) {
      onRenameRecentProject(editingId, trimmed);
    }
    setEditingId(null);
    setDraftTitle('');
  };

  const handleDeleteClick = (id: string) => {
    if (confirmDeleteId === id) {
      onDeleteRecentProject(id);
      setConfirmDeleteId(null);
    } else {
      setConfirmDeleteId(id);
    }
  };

  return (
    <div
      data-testid="home-page"
      className="h-screen w-screen overflow-y-auto studio-scroll bg-[#f7f8fa] dark:bg-[#0b1220] text-slate-900 dark:text-slate-100 transition-colors"
    >
      {/* Hidden File Inputs */}
      <input
        ref={siteMapInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml,.dxf,.dwg"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            onStartFromSiteMap(file);
            e.target.value = '';
          }
        }}
      />
      <input
        ref={projectFileInputRef}
        type="file"
        accept=".archflow,.json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            onOpenProjectFile(file);
            e.target.value = '';
          }
        }}
      />

      {/* Admin-Controlled Platform Announcement Banner */}
      {platformSettings.announcementEnabled && platformSettings.announcementText.trim() && (
        <div
          data-testid="platform-announcement-banner"
          className="bg-blue-700 dark:bg-indigo-700 text-white px-4 py-2 text-xs font-medium flex items-center justify-center gap-2 text-center"
        >
          <Megaphone className="w-3.5 h-3.5 shrink-0" />
          <span>{platformSettings.announcementText}</span>
        </div>
      )}

      {/* Top Bar */}
      <header className="sticky top-0 z-30 h-16 bg-white/92 dark:bg-[#0b1220]/92 backdrop-blur-sm border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="max-w-[1280px] h-full mx-auto px-6 flex items-center justify-between gap-4 sm:gap-8">
          <a
            href="#top"
            className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            <DriftcadLogo size={28} />
            <span>Driftcad</span>
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300"
          >
            <a
              href="#projects"
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Projects
            </a>
            <a
              href="#templates"
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Templates
            </a>
            <a
              href="#workflow"
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Workflow
            </a>
            <a
              href="#exports"
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Exports
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {currentUser ? (
              <div className="relative">
                <button
                  type="button"
                  data-testid="home-user-menu-btn"
                  onClick={() => setUserMenuOpen((v) => !v)}
                  className="h-9 pl-1.5 pr-2.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <span className="w-6 h-6 rounded-full bg-slate-900 dark:bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                    {currentUser.fullName.slice(0, 2).toUpperCase()}
                  </span>
                  <span className="hidden sm:inline text-xs font-medium text-slate-800 dark:text-slate-100 max-w-[110px] truncate">
                    {currentUser.fullName.split(' ')[0]}
                  </span>
                </button>
                {userMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setUserMenuOpen(false)}
                    />
                    <div className="absolute right-0 mt-2 w-56 z-50 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1.5">
                      <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {currentUser.fullName}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {currentUser.email}
                        </div>
                        <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium text-slate-600 dark:text-slate-300">
                          {currentUser.role}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          onLogout();
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Sign Out</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <button
                type="button"
                data-testid="home-signin-btn"
                onClick={() => onOpenAuth('login')}
                className="h-9 px-3 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <UserIcon className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </button>
            )}

            <button
              type="button"
              data-testid="home-open-workspace-btn"
              onClick={onResumeWorkspace}
              className="h-9 px-4 rounded-md bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white text-xs sm:text-sm font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Open Workspace</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Drafting-Grid Hero Section */}
      <section
        id="top"
        className="relative border-b border-slate-200/80 dark:border-slate-800/80"
        style={{
          backgroundImage:
            theme === 'dark'
              ? 'linear-gradient(to right, rgba(148,163,184,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.06) 1px, transparent 1px)'
              : 'linear-gradient(to right, rgba(15,23,42,0.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(15,23,42,0.045) 1px, transparent 1px)',
          backgroundSize: '32px 32px',
        }}
      >
        <div className="max-w-[1280px] mx-auto px-6 py-12 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            {/* Left Copy Column */}
            <div className="lg:col-span-5 flex flex-col justify-center">
              <p className="text-xs font-medium tracking-wide text-blue-700 dark:text-blue-400 mb-4">
                Architectural Concept &amp; Feasibility Studio
              </p>

              <h1
                className="font-bold tracking-tight text-slate-900 dark:text-slate-50 leading-[1.08] mb-5"
                style={{
                  fontSize: 'clamp(2.25rem, 4vw, 3.45rem)',
                  textWrap: 'balance',
                }}
              >
                Draft from site map to 3D massing in one sheet.
              </h1>

              <p className="text-base leading-relaxed text-slate-600 dark:text-slate-300 max-w-[46ch] mb-7">
                From Site Map to Bubble Diagram, Zoning, Schematic &amp; 3D
                Massing — Export to CAD, SketchUp &amp; PDF.
              </p>

              <div className="flex flex-wrap items-center gap-3 mb-7">
                <button
                  type="button"
                  data-testid="hero-start-sitemap-btn"
                  onClick={() => siteMapInputRef.current?.click()}
                  className="px-5 py-2.5 rounded-md bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ImagePlus className="w-4 h-4" />
                  <span>Start from Site Map Screenshot</span>
                </button>
                <button
                  type="button"
                  onClick={onStartBlank}
                  className="px-4 py-2.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Blank Workspace
                </button>
              </div>

              <div
                data-testid="hero-program-table-benefit"
                className="mb-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/80 px-3.5 py-2.5 flex items-start gap-3 max-w-[46ch]"
              >
                <span className="mt-0.5 w-7 h-7 rounded-md bg-blue-50 dark:bg-blue-950/70 border border-blue-200/80 dark:border-blue-800/70 text-blue-700 dark:text-blue-300 flex items-center justify-center shrink-0">
                  <Table2 className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Automatic Program Table
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                    Instantly compiles room areas, floor totals, GFA, coverage, FAR, and parking counts as you draw — included in exported PDF sheets.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                <span>Metric scale calibration</span>
                <span aria-hidden="true">·</span>
                <span>Auto program table</span>
                <span aria-hidden="true">·</span>
                <span>Multi-level areas</span>
                <span aria-hidden="true">·</span>
                <span>Local browser autosave</span>
                {activeEntityCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={onResumeWorkspace}
                      className="text-blue-700 dark:text-blue-400 hover:underline font-medium cursor-pointer"
                    >
                      Resume &ldquo;{activeProjectTitle}&rdquo;
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Right 4-Stage Studio Preview Graphic */}
            <div className="lg:col-span-7 flex flex-col justify-between rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
              {/* Primary 3D Massing Stage Visual */}
              <div className="relative flex-1 min-h-[250px] sm:min-h-[300px] bg-slate-100 dark:bg-slate-950 overflow-hidden">
                {!heroImgFailed ? (
                  <img
                    src={heroMassingImage}
                    alt="Architectural 3D mixed-use massing model on a contoured white site board with striped asphalt parking"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-400 p-6">
                    <Box className="w-10 h-10 opacity-50" />
                    <span className="text-sm font-medium">3D Massing &amp; Site Model Preview</span>
                  </div>
                )}
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-slate-950/70 via-slate-950/25 to-transparent" />
                <div className="absolute bottom-3 left-4 right-4 flex items-end justify-between gap-4 text-white">
                  <div>
                    <div className="text-xs font-medium text-white/85">
                      04. Live 3D Massing &amp; Exports
                    </div>
                    <div className="text-sm font-semibold">
                      Solar study, buildable site floor, asphalt roads &amp; SketchUp export
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenTemplate('irregular-masterplan')}
                    className="px-3 py-1.5 rounded bg-white/95 hover:bg-white text-slate-900 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                  >
                    Inspect Sample
                  </button>
                </div>
              </div>

              {/* Lower 3-Stage Vector Preview Strip */}
              <div className="grid grid-cols-3 divide-x divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => onOpenTemplate('irregular-masterplan')}
                  className="text-left group hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                >
                  {stagePreviews.site && (
                    <ProjectThumbnail
                      geometry={stagePreviews.site}
                      alt="Stage 01 Site Analysis and Setbacks preview"
                      className="h-20 sm:h-24 border-b-0"
                    />
                  )}
                  <div className="px-3 py-2">
                    <div className="text-[11px] font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-700 dark:group-hover:text-blue-400 truncate">
                      01. Site &amp; Setbacks
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      Scaled parcel &amp; offsets
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onOpenTemplate('bubble-program')}
                  className="text-left group hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                >
                  {stagePreviews.bubble && (
                    <ProjectThumbnail
                      geometry={stagePreviews.bubble}
                      alt="Stage 02 Bubble Diagram and Circulation preview"
                      className="h-20 sm:h-24 border-b-0"
                    />
                  )}
                  <div className="px-3 py-2">
                    <div className="text-[11px] font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-700 dark:group-hover:text-blue-400 truncate">
                      02. Bubble Flow
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      Target m² &amp; links
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onOpenTemplate('residential-20x30')}
                  className="text-left group hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                >
                  {stagePreviews.zoning && (
                    <ProjectThumbnail
                      geometry={stagePreviews.zoning}
                      alt="Stage 03 Zoning and Schematic layout preview"
                      className="h-20 sm:h-24 border-b-0"
                    />
                  )}
                  <div className="px-3 py-2">
                    <div className="text-[11px] font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-700 dark:group-hover:text-blue-400 truncate">
                      03. Zoning &amp; Walls
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      Multi-level schematic
                    </div>
                  </div>
                </button>
              </div>
            </div>
          </div>

          {/* 3 Primary Quick-Start Action Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-10">
            <button
              type="button"
              data-testid="quick-start-sitemap"
              onClick={() => siteMapInputRef.current?.click()}
              className="group text-left p-5 rounded-lg border border-blue-200 dark:border-blue-800/80 bg-white dark:bg-slate-900 hover:border-blue-600 dark:hover:border-blue-500 transition-colors flex flex-col justify-between gap-4 cursor-pointer"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="w-9 h-9 rounded-md bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <ImagePlus className="w-4 h-4" />
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-blue-700 dark:group-hover:text-blue-400 group-hover:translate-x-0.5 transition-all" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
                  Start from Site Map Screenshot
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Upload a PNG, JPG, SVG, or DXF site map and jump straight into
                  two-click scale calibration.
                </p>
              </div>
            </button>

            <button
              type="button"
              data-testid="quick-start-blank"
              onClick={onStartBlank}
              className="group text-left p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-400 dark:hover:border-slate-600 transition-colors flex flex-col justify-between gap-4 cursor-pointer"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="w-9 h-9 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 flex items-center justify-center shrink-0">
                  <Plus className="w-4 h-4" />
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-slate-900 dark:group-hover:text-white group-hover:translate-x-0.5 transition-all" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
                  Blank Architectural Workspace
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Open an empty metric canvas ready for bubble diagramming,
                  setback studies, or freeform drafting.
                </p>
              </div>
            </button>

            <button
              type="button"
              data-testid="quick-start-open-file"
              onClick={() => projectFileInputRef.current?.click()}
              className="group text-left p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-400 dark:hover:border-slate-600 transition-colors flex flex-col justify-between gap-4 cursor-pointer"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="w-9 h-9 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 flex items-center justify-center shrink-0">
                  <FolderOpen className="w-4 h-4" />
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-slate-900 dark:group-hover:text-white group-hover:translate-x-0.5 transition-all" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
                  Open Saved Project (.json / .archflow)
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Load a previously exported project file from your computer
                  with all levels, layers, and entities intact.
                </p>
              </div>
            </button>
          </div>
        </div>
      </section>

      {/* Main Content Sections */}
      <main className="max-w-[1280px] mx-auto px-6 py-14 space-y-20">
        {/* Recent Projects Hub */}
        <section id="projects" className="scroll-mt-20">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-6 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Recent Projects
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                Saved automatically in your browser local storage
                {recentProjects.length > 0 && (
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {' '}
                    · {recentProjects.length}{' '}
                    {recentProjects.length === 1 ? 'project' : 'projects'}
                  </span>
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenLocalFolderDb}
              className="px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>
                {localFolderName ? `Folder: ${localFolderName}` : 'Local Folder Library'}
              </span>
            </button>
          </div>

          {recentProjects.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white/70 dark:bg-slate-900/50 py-14 px-6 text-center">
              <FileJson className="w-8 h-8 text-slate-400 dark:text-slate-600 mx-auto mb-3" />
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                No recent projects yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                Upload a site map screenshot, start from a blank workspace, or
                pick one of the studio templates below to save your first project.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {recentProjects.map((entry) => {
                const isEditing = editingId === entry.id;
                const isConfirmingDelete = confirmDeleteId === entry.id;
                return (
                  <article
                    key={entry.id}
                    data-testid={`recent-project-card-${entry.id}`}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col transition-colors hover:border-slate-300 dark:hover:border-slate-700"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenRecentProject(entry)}
                      className="block w-full text-left cursor-pointer focus-visible:outline-offset-[-2px]"
                      aria-label={`Open ${entry.projectTitle} in workspace`}
                    >
                      <ProjectThumbnail
                        geometry={entry.thumbnail}
                        alt={`Plan preview of ${entry.projectTitle}`}
                        className="h-40"
                      />
                    </button>

                    <div className="p-4 flex-1 flex flex-col gap-3">
                      {/* Inline Editable Title */}
                      <div className="min-w-0">
                        {isEditing ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              autoFocus
                              value={draftTitle}
                              onChange={(e) => setDraftTitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitRename();
                                if (e.key === 'Escape') {
                                  setEditingId(null);
                                  setDraftTitle('');
                                }
                              }}
                              onBlur={commitRename}
                              aria-label="Edit project title"
                              className="flex-1 min-w-0 h-8 px-2 text-sm font-semibold rounded border border-blue-500 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                            />
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={commitRename}
                              aria-label="Save project title"
                              className="h-8 w-8 rounded bg-blue-700 text-white flex items-center justify-center shrink-0 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2">
                            <h3
                              onDoubleClick={() => startRename(entry)}
                              title="Double-click to rename"
                              className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate cursor-text"
                            >
                              {entry.projectTitle}
                            </h3>
                            <button
                              type="button"
                              onClick={() => startRename(entry)}
                              title="Rename project"
                              aria-label={`Rename ${entry.projectTitle}`}
                              className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}

                        {/* Unboxed quiet metadata line */}
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          <span>
                            {formatSiteArea(entry.siteAreaSqM, platformSettings.defaultUnitSystem)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {entry.levelCount}{' '}
                            {entry.levelCount === 1 ? 'level' : 'levels'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatRelativeTime(entry.savedAt)}</span>
                        </div>
                      </div>

                      {/* Card Quick Actions */}
                      <div className="mt-auto pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenRecentProject(entry)}
                          className="px-3 py-1.5 rounded bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                        >
                          Open in Workspace
                        </button>
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => onDuplicateRecentProject(entry.id)}
                            title="Duplicate project"
                            aria-label={`Duplicate ${entry.projectTitle}`}
                            className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onExportRecentProject(entry)}
                            title="Export .json project file"
                            aria-label={`Export ${entry.projectTitle} as JSON`}
                            className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteClick(entry.id)}
                            onBlur={() => {
                              if (isConfirmingDelete) setConfirmDeleteId(null);
                            }}
                            title={isConfirmingDelete ? 'Click again to delete' : 'Delete project'}
                            aria-label={
                              isConfirmingDelete
                                ? `Confirm delete ${entry.projectTitle}`
                                : `Delete ${entry.projectTitle}`
                            }
                            className={`px-1.5 py-1 rounded text-xs font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                              isConfirmingDelete
                                ? 'bg-red-600 text-white'
                                : 'text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40'
                            }`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            {isConfirmingDelete && <span>Delete?</span>}
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Starter Templates Gallery */}
        <section id="templates" className="scroll-mt-20">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-6 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Start from a Studio Template
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                Pre-calibrated sample projects ready to inspect in 2D, 3D massing, and sheets
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenAllTemplates}
              className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Browse all {PROJECT_TEMPLATES.length} templates
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {visibleTemplates.map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`home-template-${item.id}`}
                onClick={() =>
                  item.kind === 'custom'
                    ? onOpenCustomTemplate(item.custom)
                    : onOpenTemplate(item.id)
                }
                className="group text-left rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden hover:border-blue-600 dark:hover:border-blue-500 transition-colors flex flex-col cursor-pointer"
              >
                <ProjectThumbnail
                  geometry={item.thumbnail}
                  alt={`Plan preview of ${item.displayTitle}`}
                  className="h-36"
                />
                <div className="p-4 flex-1 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    <span className="truncate">
                      {item.siteAreaSqM > 0
                        ? formatSiteArea(item.siteAreaSqM, platformSettings.defaultUnitSystem)
                        : item.dimensionsLabel}
                      <span aria-hidden="true"> · </span>
                      {item.levelCount} {item.levelCount === 1 ? 'level' : 'levels'}
                    </span>
                    {item.kind === 'custom' && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 text-[9px] font-sans font-semibold shrink-0">
                        <Sparkles className="w-2.5 h-2.5" />
                        Featured
                      </span>
                    )}
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-700 dark:group-hover:text-blue-400 transition-colors">
                    {item.displayTitle}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {item.tagLine}
                  </p>
                  <div className="mt-auto pt-3 flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400">
                    <span>Launch template</span>
                    <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Workflow Overview Strip */}
        <section id="workflow" className="scroll-mt-20">
          <div className="mb-6 pb-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Four-Stage Studio Workflow
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Keep site constraints, spatial programming, technical layout, and 3D massing linked on one coordinate system
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 overflow-hidden">
            {WORKFLOW_STEPS.map((step) => (
              <div key={step.num} className="p-6 flex flex-col gap-2">
                <span className="font-mono text-xs font-medium text-blue-700 dark:text-blue-400">
                  {step.num}
                </span>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {step.title}
                </h3>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {step.detail}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Supported Export Format Showcase */}
        <section id="exports" className="scroll-mt-20">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8">
            <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
              <div>
                <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  Export Formats Ready for Studio Review &amp; CAD Handoff
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                  Deliver presentation sheets and true-scale geometry straight to industry tools
                </p>
              </div>
              <button
                type="button"
                onClick={onResumeWorkspace}
                className="px-4 py-2 rounded-md bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                Open Workspace
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {EXPORT_FORMATS.map((fmt) => (
                <div
                  key={fmt.code}
                  className="pt-4 border-t border-slate-200 dark:border-slate-800"
                >
                  <div className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {fmt.code}
                  </div>
                  <div className="text-xs font-medium text-blue-700 dark:text-blue-400 mt-0.5">
                    {fmt.name}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mt-1.5">
                    {fmt.detail}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* Deskland-inspired Editorial Footer */}
      <footer className="pt-16 pb-0 overflow-hidden bg-white dark:bg-[#0f1113] border-t border-slate-200/80 dark:border-slate-800/80 text-slate-500 dark:text-slate-400 text-[15px]">
        <div className="max-w-[1280px] mx-auto px-6">
          <div className="flex flex-wrap items-center gap-x-8 gap-y-3.5 pb-7 border-b border-slate-900/12 dark:border-slate-800">
            <a
              href="#top"
              className="inline-flex items-center gap-2.5 text-[18px] leading-none font-bold tracking-[-0.01em] text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
            >
              <DriftcadLogo size={28} />
              <span>Driftcad</span>
            </a>

            <span className="text-[15px] text-slate-500 dark:text-slate-400">
              Architectural site analysis &amp; concept design.
            </span>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 sm:ms-auto text-[15px]">
              <a
                href="#projects"
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
              >
                Projects
              </a>
              <a
                href="#templates"
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
              >
                Templates
              </a>
              <a
                href="#workflow"
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
              >
                Workflow
              </a>
              <a
                href="#exports"
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
              >
                Exports
              </a>
              <button
                type="button"
                onClick={onToggleTheme}
                className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="w-4 h-4" />
                    <span>Light</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-4 h-4" />
                    <span>Dark</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 pt-[18px] text-[13.5px] text-slate-400 dark:text-slate-500">
            <p>© {new Date().getFullYear()} Driftcad. All projects stay stored locally in your browser.</p>
            <a
              href="https://drift-cad.vercel.app/"
              className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors sm:ms-auto"
            >
              drift-cad.vercel.app
            </a>
          </div>
        </div>

        <span
          aria-hidden="true"
          className="block mt-2.5 -mb-[0.2em] font-extrabold text-[clamp(76px,21vw,330px)] leading-[0.9] tracking-[-0.06em] text-[#efedea] dark:text-white/[0.05] text-center select-none whitespace-nowrap"
        >
          Driftcad
        </span>
      </footer>
    </div>
  );
}
