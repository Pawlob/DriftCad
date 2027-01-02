import {
  Box,
  Check,
  Download,
  FilePlus2,
  FolderOpen,
  FolderSync,
  LayoutTemplate,
  LogOut,
  Maximize2,
  Moon,
  PenTool,
  Redo2,
  Ruler,
  Save,
  ShieldCheck,
  Square,
  Sun,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { useCadStore } from '../store/useCadStore';
import type { PublicUser } from '../utils/authService';
import { DriftcadLogo } from './DriftcadLogo';

interface TopToolbarProps {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitToScreen: () => void;
  onSaveProjectFile: () => void;
  onOpenProjectFile: (file: File) => void;
  onGoHome?: () => void;
  currentUser?: PublicUser | null;
  onOpenAuth?: () => void;
  onLogout?: () => void;
  onOpenAdminPanel?: () => void;
  localFolderName?: string | null;
  localFolderConnected?: boolean;
}

export function TopToolbar({
  onZoomIn,
  onZoomOut,
  onFitToScreen,
  onSaveProjectFile,
  onOpenProjectFile,
  onGoHome,
  currentUser,
  onOpenAuth,
  onLogout,
  onOpenAdminPanel,
  localFolderName,
  localFolderConnected,
}: TopToolbarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const isAdmin = currentUser?.systemRole === 'admin';

  const projectTitle = useCadStore((s) => s.projectTitle);
  const setProjectTitle = useCadStore((s) => s.setProjectTitle);
  const workspaceView = useCadStore((s) => s.workspaceView);
  const setWorkspaceView = useCadStore((s) => s.setWorkspaceView);
  const theme = useCadStore((s) => s.theme);
  const toggleTheme = useCadStore((s) => s.toggleTheme);
  const drawingStyle = useCadStore((s) => s.drawingStyle);
  const setDrawingStyle = useCadStore((s) => s.setDrawingStyle);
  const saveStatus = useCadStore((s) => s.saveStatus);
  const zoom = useCadStore((s) => s.viewport.zoom);
  const canUndo = useCadStore((s) => s.past.length > 0);
  const canRedo = useCadStore((s) => s.future.length > 0);
  const undo = useCadStore((s) => s.undo);
  const redo = useCadStore((s) => s.redo);
  const setExportModalOpen = useCadStore((s) => s.setExportModalOpen);
  const setPresentationTab = useCadStore((s) => s.setPresentationTab);
  const setNewProjectModalOpen = useCadStore((s) => s.setNewProjectModalOpen);
  const setLocalDbModalOpen = useCadStore((s) => s.setLocalDbModalOpen);

  return (
    <header className="h-12 shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700/80 px-3 flex items-center justify-between gap-2 select-none z-20 transition-colors">
      {/* Left: Brand mark, project title & subtle Saved indicator */}
      <div className="flex items-center gap-2 min-w-0 shrink">
        <button
          type="button"
          data-testid="btn-go-home"
          onClick={onGoHome}
          title="Back to Home & Projects (auto-saves current work)"
          aria-label="Home and Projects"
          className="flex items-center gap-2 pr-1.5 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
        >
          <DriftcadLogo size={28} />
          <span className="text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 hidden sm:inline">
            Driftcad
          </span>
        </button>
        <span className="text-slate-300 dark:text-slate-600 hidden sm:inline" aria-hidden="true">
          /
        </span>
        <input
          type="text"
          value={projectTitle}
          onChange={(e) => setProjectTitle(e.target.value)}
          aria-label="Project title"
          className="text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800 focus:bg-white dark:focus:bg-slate-800 rounded px-1.5 py-1 border border-transparent focus:border-slate-300 dark:focus:border-slate-600 min-w-[90px] w-[125px] lg:w-[160px] xl:w-[205px] truncate transition-colors"
        />
        <span
          data-testid="autosave-indicator"
          title={
            localFolderConnected && localFolderName
              ? `Auto-saving to local folder: ${localFolderName}`
              : 'Auto-saving to local browser database'
          }
          className={`hidden md:inline-flex items-center gap-1 text-[10px] font-medium whitespace-nowrap shrink-0 px-1.5 py-0.5 rounded ${
            saveStatus === 'error'
              ? 'text-red-600 dark:text-red-400'
              : saveStatus === 'saving'
                ? 'text-slate-500 dark:text-slate-400'
                : 'text-emerald-700 dark:text-emerald-400'
          }`}
        >
          {saveStatus === 'saved' && <Check className="w-3 h-3" />}
          <span>
            {saveStatus === 'saving'
              ? 'Saving…'
              : saveStatus === 'error'
                ? 'Save failed'
                : 'Saved'}
          </span>
        </span>
      </div>

      {/* Center: 2D Canvas | 3D Preview | Presentation Sheet Toggle */}
      <nav
        aria-label="Workspace view"
        data-tour="view-switcher"
        className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md border border-slate-200/80 dark:border-slate-700 shrink-0"
      >
        <button
          type="button"
          data-testid="view-tab-2d"
          aria-pressed={workspaceView === '2d'}
          onClick={() => setWorkspaceView('2d')}
          className={`px-2.5 py-1 text-xs font-medium rounded flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            workspaceView === '2d'
              ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Square className="w-3.5 h-3.5" />
          <span>2D Canvas</span>
        </button>
        <button
          type="button"
          data-testid="view-tab-3d"
          aria-pressed={workspaceView === '3d'}
          onClick={() => setWorkspaceView('3d')}
          className={`px-2.5 py-1 text-xs font-medium rounded flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            workspaceView === '3d'
              ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Box className="w-3.5 h-3.5" />
          <span>3D Preview</span>
        </button>
        <button
          type="button"
          data-testid="view-tab-sheet"
          onClick={() => {
            setPresentationTab('composer');
            setExportModalOpen(true);
          }}
          className="px-2.5 py-1 text-xs font-medium rounded flex items-center gap-1.5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <LayoutTemplate className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Sheet</span>
        </button>
      </nav>

      {/* Right: File Actions, Undo/Redo, Zoom, Theme, Export */}
      <div className="flex items-center gap-1 shrink-0">
        {/* New / Open / Save Project File */}
        <div className="flex items-center gap-0.5 pr-1.5 border-r border-slate-200 dark:border-slate-700">
          <button
            type="button"
            data-testid="btn-new-project"
            onClick={() => setNewProjectModalOpen(true)}
            title="New Project / Templates"
            aria-label="New project from template"
            className="h-8 px-2 rounded flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">New</span>
          </button>
          <button
            type="button"
            data-testid="btn-open-project"
            onClick={() => fileInputRef.current?.click()}
            title="Open Project File (.archflow / .json)"
            aria-label="Open project file"
            className="h-8 px-2 rounded flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Open</span>
          </button>
          <button
            type="button"
            data-testid="btn-save-project"
            onClick={onSaveProjectFile}
            title="Save Project File (.archflow)"
            aria-label="Save project file"
            className="h-8 px-2 rounded flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Save</span>
          </button>
          <button
            type="button"
            data-testid="btn-local-db"
            onClick={() => setLocalDbModalOpen(true)}
            title={
              localFolderConnected && localFolderName
                ? `Local Folder Database: ${localFolderName}`
                : 'Local Folder Database'
            }
            aria-label="Local folder database"
            className="relative h-8 px-2 rounded flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <FolderSync className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">DB</span>
            {localFolderConnected && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                aria-hidden="true"
              />
            )}
          </button>
          <input
            ref={fileInputRef}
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
        </div>

        {/* Undo / Redo */}
        <div className="hidden sm:flex items-center gap-0.5 pr-1.5 border-r border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onClick={undo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            className="w-7 h-7 rounded flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:text-slate-300 dark:disabled:text-slate-600 transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={!canRedo}
            title="Redo (Ctrl+Y / Ctrl+Shift+Z)"
            aria-label="Redo"
            className="w-7 h-7 rounded flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:text-slate-300 dark:disabled:text-slate-600 transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Zoom Controls (2D view) */}
        {workspaceView === '2d' && (
          <div className="hidden lg:flex items-center gap-0.5 pr-1.5 border-r border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={onZoomOut}
              title="Zoom Out (-)"
              aria-label="Zoom out"
              className="w-7 h-7 rounded flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span
              data-testid="zoom-readout-top"
              className="w-10 text-center font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300"
            >
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={onZoomIn}
              title="Zoom In (+)"
              aria-label="Zoom in"
              className="w-7 h-7 rounded flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onFitToScreen}
              title="Fit to Screen (F)"
              aria-label="Fit to screen"
              className="w-7 h-7 rounded flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Sketch vs Technical CAD vector & typography toggle */}
        <div
          role="group"
          aria-label="Drawing style"
          data-tour="style-toggle"
          className="hidden md:flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md border border-slate-200/80 dark:border-slate-700 mr-1"
        >
          <button
            type="button"
            data-testid="style-toggle-sketch"
            aria-pressed={drawingStyle === 'sketch'}
            onClick={() => setDrawingStyle('sketch')}
            title="Hand-Drawn Sketch Style & Architectural Lettering"
            className={`h-6 px-2 rounded text-[11px] font-medium flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
              drawingStyle === 'sketch'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <PenTool className="w-3 h-3" />
            <span>Sketch</span>
          </button>
          <button
            type="button"
            data-testid="style-toggle-technical"
            aria-pressed={drawingStyle === 'technical'}
            onClick={() => setDrawingStyle('technical')}
            title="Clean Technical CAD Lines & Typography"
            className={`h-6 px-2 rounded text-[11px] font-medium flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
              drawingStyle === 'technical'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Ruler className="w-3 h-3" />
            <span>CAD</span>
          </button>
        </div>

        {/* Light / Dark CAD Theme Toggle */}
        <button
          type="button"
          data-testid="toggle-theme-btn"
          onClick={toggleTheme}
          title={
            theme === 'dark'
              ? 'Switch to Light Paper Mode'
              : 'Switch to Dark CAD Drafting Mode'
          }
          aria-label={
            theme === 'dark'
              ? 'Switch to light paper theme'
              : 'Switch to dark CAD drafting theme'
          }
          className="w-8 h-8 rounded flex items-center justify-center text-slate-700 dark:text-amber-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4" />
          ) : (
            <Moon className="w-4 h-4" />
          )}
        </button>

        {/* Admin Panel Quick Link (Admins Only) */}
        {isAdmin && onOpenAdminPanel && (
          <button
            type="button"
            data-testid="toolbar-admin-panel-btn"
            onClick={onOpenAdminPanel}
            title="Open Admin Dashboard"
            className="hidden sm:inline-flex h-8 px-2 rounded border border-indigo-200 dark:border-indigo-700/80 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-800 dark:text-indigo-200 text-[11px] font-semibold items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Admin</span>
          </button>
        )}

        {/* User Avatar Menu */}
        {currentUser ? (
          <div className="relative">
            <button
              type="button"
              data-testid="toolbar-user-menu-btn"
              onClick={() => setUserMenuOpen((v) => !v)}
              title={currentUser.fullName}
              className="w-7 h-7 rounded-full bg-slate-900 dark:bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0 cursor-pointer"
            >
              {currentUser.fullName.slice(0, 2).toUpperCase()}
            </button>
            {userMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setUserMenuOpen(false)}
                />
                <div className="absolute right-0 mt-2 w-52 z-50 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1.5">
                  <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {currentUser.fullName}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {currentUser.email}
                    </div>
                  </div>
                  {isAdmin && onOpenAdminPanel && (
                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        onOpenAdminPanel();
                      }}
                      className="w-full px-3 py-2 text-left text-xs font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 flex items-center gap-2 cursor-pointer"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Admin Panel</span>
                    </button>
                  )}
                  {onLogout && (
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
                  )}
                </div>
              </>
            )}
          </div>
        ) : (
          onOpenAuth && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="hidden sm:inline-flex h-8 px-2 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 items-center whitespace-nowrap cursor-pointer"
            >
              Sign In
            </button>
          )
        )}

        {/* Export Center Button */}
        <button
          type="button"
          onClick={() => {
            setPresentationTab('export');
            setExportModalOpen(true);
          }}
          data-testid="open-presentation-btn"
          data-tour="export-btn"
          className="h-8 px-2.5 rounded bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>Export</span>
        </button>
      </div>
    </header>
  );
}
