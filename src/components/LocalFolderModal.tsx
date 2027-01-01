import {
  Copy,
  Download,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  RefreshCw,
  Save,
  Trash2,
  Unlink,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useCadStore } from '../store/useCadStore';
import type {
  LocalFolderBackend,
  LocalFolderPermissionState,
  LocalProjectRecord,
} from '../utils/localFolderDb';

interface LocalFolderModalProps {
  backend: LocalFolderBackend;
  folderName: string | null;
  permission: LocalFolderPermissionState;
  fsSupported: boolean;
  records: LocalProjectRecord[];
  busy: boolean;
  notice: { kind: 'info' | 'error'; text: string } | null;
  onChooseFolder: () => void;
  onReconnectFolder: () => void;
  onSyncFolder: () => void;
  onUnlinkFolder: () => void;
  onSaveCurrent: () => void;
  onSaveAsNew: () => void;
  onOpenRecord: (record: LocalProjectRecord) => void;
  onDuplicateRecord: (record: LocalProjectRecord) => void;
  onDeleteRecord: (record: LocalProjectRecord) => void;
  onDownloadRecord: (record: LocalProjectRecord) => void;
  onImportFolderFiles: (files: FileList) => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
}

function formatSavedTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const diffSec = Math.round((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return date.toLocaleDateString();
}

export function LocalFolderModal({
  backend,
  folderName,
  permission,
  fsSupported,
  records,
  busy,
  notice,
  onChooseFolder,
  onReconnectFolder,
  onSyncFolder,
  onUnlinkFolder,
  onSaveCurrent,
  onSaveAsNew,
  onOpenRecord,
  onDuplicateRecord,
  onDeleteRecord,
  onDownloadRecord,
  onImportFolderFiles,
  onExportBackup,
  onImportBackup,
}: LocalFolderModalProps) {
  const open = useCadStore((s) => s.localDbModalOpen);
  const setOpen = useCadStore((s) => s.setLocalDbModalOpen);
  const projectTitle = useCadStore((s) => s.projectTitle);
  const activeProjectId = useCadStore((s) => s.activeProjectId);

  const importDirInputRef = useRef<HTMLInputElement>(null);
  const importBackupInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  if (!open) return null;

  const isLinkedFolder = backend === 'filesystem' && Boolean(folderName);
  const needsPermission = isLinkedFolder && permission !== 'granted';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="local-db-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div className="w-full max-w-2xl max-h-[88vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="h-12 shrink-0 px-4 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-slate-700 dark:text-slate-200" />
            <h2
              id="local-db-modal-title"
              className="text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Local Folder Database
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close Local Folder Database dialog"
            className="w-7 h-7 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto studio-scroll p-4 space-y-4">
          {/* Active Folder Location */}
          <section className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-3.5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <div
                  className={`w-9 h-9 rounded-md flex items-center justify-center shrink-0 ${
                    isLinkedFolder && !needsPermission
                      ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <Folder className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {isLinkedFolder
                        ? `Folder: ${folderName}`
                        : 'Browser Local Storage'}
                    </span>
                    <span
                      data-testid="local-db-mode-badge"
                      className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${
                        isLinkedFolder && !needsPermission
                          ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                          : needsPermission
                            ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                            : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {isLinkedFolder && !needsPermission
                        ? 'Synced to disk'
                        : needsPermission
                          ? 'Access paused'
                          : 'Offline IndexedDB'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                    {isLinkedFolder
                      ? `Writes index.json and projects/*.archflow directly inside "${folderName}".`
                      : 'Stores projects locally on this device. Link a real folder on disk to read and write .archflow files directly.'}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {needsPermission && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onReconnectFolder}
                  className="h-8 px-3 rounded bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Grant Folder Access</span>
                </button>
              )}

              <button
                type="button"
                data-testid="btn-choose-local-folder"
                disabled={busy}
                onClick={onChooseFolder}
                className="h-8 px-3 rounded bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>
                  {isLinkedFolder ? 'Change Folder' : 'Choose Local Folder'}
                </span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => importDirInputRef.current?.click()}
                className="h-8 px-2.5 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>Import Folder</span>
              </button>

              {isLinkedFolder && (
                <>
                  <button
                    type="button"
                    disabled={busy || needsPermission}
                    onClick={onSyncFolder}
                    className="h-8 px-2.5 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Sync</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onUnlinkFolder}
                    className="h-8 px-2.5 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:bg-red-50 dark:hover:bg-red-950/60 hover:text-red-700 dark:hover:text-red-400 text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    <span>Unlink</span>
                  </button>
                </>
              )}

              <input
                ref={importDirInputRef}
                type="file"
                multiple
                webkitdirectory=""
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    onImportFolderFiles(e.target.files);
                    e.target.value = '';
                  }
                }}
              />
            </div>

            {!fsSupported && (
              <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/80 rounded px-2.5 py-1.5">
                Direct folder read/write requires Chrome or Edge. Import Folder and Export Backup work in every browser.
              </p>
            )}

            {notice && (
              <p
                data-testid="local-db-notice"
                className={`text-[11px] rounded px-2.5 py-1.5 border ${
                  notice.kind === 'error'
                    ? 'text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800/80'
                    : 'text-emerald-900 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800/80'
                }`}
              >
                {notice.text}
              </p>
            )}
          </section>

          {/* Current Project Save Bar */}
          <section className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 dark:border-slate-700 px-3 py-2.5">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider font-medium text-slate-500 dark:text-slate-400">
                Active Project
              </div>
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                {projectTitle || 'Untitled Project'}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="btn-db-save-current"
                disabled={busy}
                onClick={onSaveCurrent}
                className="h-8 px-3 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
              <button
                type="button"
                data-testid="btn-db-save-new"
                disabled={busy}
                onClick={onSaveAsNew}
                className="h-8 px-3 rounded bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Save Copy</span>
              </button>
            </div>
          </section>

          {/* Saved Projects List */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Projects in Database
              </h3>
              <span className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                {records.length} {records.length === 1 ? 'file' : 'files'}
              </span>
            </div>

            {records.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-300 dark:border-slate-700 py-8 px-4 text-center space-y-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No projects saved in this database yet.
                </p>
                <button
                  type="button"
                  onClick={onSaveCurrent}
                  className="h-8 px-3 rounded bg-slate-900 dark:bg-blue-600 text-white text-xs font-medium hover:bg-slate-800 dark:hover:bg-blue-500 cursor-pointer"
                >
                  Save Current Project
                </button>
              </div>
            ) : (
              <ul
                data-testid="local-db-project-list"
                className="divide-y divide-slate-200 dark:divide-slate-700/80 border border-slate-200 dark:border-slate-700 rounded-md overflow-hidden"
              >
                {records.map((rec) => {
                  const isActive = rec.id === activeProjectId;
                  return (
                    <li
                      key={rec.id}
                      data-testid={`local-db-item-${rec.id}`}
                      className={`px-3 py-2.5 flex items-center justify-between gap-3 ${
                        isActive
                          ? 'bg-blue-50/70 dark:bg-blue-950/35'
                          : 'bg-white dark:bg-slate-900'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onOpenRecord(rec)}
                        className="min-w-0 flex-1 text-left cursor-pointer group"
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-700 dark:group-hover:text-blue-400 truncate">
                            {rec.projectTitle}
                          </span>
                          {isActive && (
                            <span className="text-[9px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-900/70 text-blue-800 dark:text-blue-200 shrink-0">
                              Open
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-0.5 text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                          <span className="truncate">{rec.fileName}</span>
                          <span>·</span>
                          <span className="shrink-0">
                            {rec.levelCount}L · {rec.entityCount} obj
                          </span>
                          <span>·</span>
                          <span className="shrink-0">
                            {formatSavedTime(rec.savedAt)}
                          </span>
                        </div>
                      </button>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onOpenRecord(rec)}
                          title="Open project"
                          className="h-7 px-2 rounded text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-100/70 dark:hover:bg-blue-950/60 cursor-pointer"
                        >
                          Open
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicateRecord(rec)}
                          title="Duplicate project"
                          aria-label={`Duplicate ${rec.projectTitle}`}
                          className="w-7 h-7 rounded flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDownloadRecord(rec)}
                          title="Download .archflow file"
                          aria-label={`Download ${rec.projectTitle}`}
                          className="w-7 h-7 rounded flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteRecord(rec)}
                          title="Delete from database"
                          aria-label={`Delete ${rec.projectTitle}`}
                          className="w-7 h-7 rounded flex items-center justify-center text-slate-500 hover:text-red-700 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 shrink-0 border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={busy || records.length === 0}
              onClick={onExportBackup}
              className="h-7 px-2.5 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-700 dark:text-slate-200 font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3 h-3" />
              <span>Export Backup</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => importBackupInputRef.current?.click()}
              className="h-7 px-2.5 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-700 dark:text-slate-200 font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3 h-3" />
              <span>Restore Backup</span>
            </button>
            <input
              ref={importBackupInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  onImportBackup(file);
                  e.target.value = '';
                }
              }}
            />
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="h-7 px-3 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
