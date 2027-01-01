import {
  parseProjectFile,
  type ProjectSnapshotData,
} from './projectStorage';

export const LOCAL_DB_NAME = 'draftgrid.localdb.v1';
export const LOCAL_DB_VERSION = 1;
export const LOCAL_DB_FORMAT = 'draftgrid-local-db';
export const LOCAL_DB_SCHEMA_VERSION = '1.0';
export const PROJECTS_SUBDIR = 'projects';
export const DB_INDEX_FILENAME = 'index.json';
export const ACTIVE_PROJECT_ID_KEY = 'draftgrid.activeProjectId.v1';

export type LocalFolderBackend = 'filesystem' | 'browser';
export type LocalFolderPermissionState =
  | 'granted'
  | 'prompt'
  | 'denied'
  | 'unsupported';

export interface LocalProjectRecord {
  id: string;
  fileName: string;
  projectTitle: string;
  savedAt: string;
  levelCount: number;
  entityCount: number;
  hasBaseMap: boolean;
}

export interface LocalDbIndex {
  format: typeof LOCAL_DB_FORMAT;
  version: string;
  updatedAt: string;
  projects: LocalProjectRecord[];
}

export interface LocalDbBundleBackup {
  format: 'draftgrid-local-db-backup';
  version: string;
  exportedAt: string;
  projects: Array<{
    record: LocalProjectRecord;
    snapshot: ProjectSnapshotData;
  }>;
}

// Minimal structural typings for the File System Access API so tsc works cleanly everywhere
export interface FsDirectoryHandleLike {
  readonly kind: 'directory';
  readonly name: string;
  getDirectoryHandle(
    name: string,
    options?: { create?: boolean }
  ): Promise<FsDirectoryHandleLike>;
  getFileHandle(
    name: string,
    options?: { create?: boolean }
  ): Promise<FsFileHandleLike>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
  values(): AsyncIterable<FsFileHandleLike | FsDirectoryHandleLike>;
  queryPermission?: (descriptor?: {
    mode?: 'read' | 'readwrite';
  }) => Promise<'granted' | 'prompt' | 'denied'>;
  requestPermission?: (descriptor?: {
    mode?: 'read' | 'readwrite';
  }) => Promise<'granted' | 'prompt' | 'denied'>;
}

export interface FsFileHandleLike {
  readonly kind: 'file';
  readonly name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{
    write(data: string): Promise<void>;
    close(): Promise<void>;
  }>;
}

// ---------- Pure, deterministic helpers (unit tested) ----------

export function sanitizeProjectSlug(title: string): string {
  const cleaned = title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'untitled-project';
}

export function generateProjectId(title = 'project'): string {
  const slug = sanitizeProjectSlug(title).slice(0, 18);
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${slug}-${rand}`;
}

export function makeProjectFileName(title: string, id: string): string {
  const slug = sanitizeProjectSlug(title);
  const shortId = sanitizeProjectSlug(id).slice(-6) || 'proj';
  return `${slug}-${shortId}.archflow`;
}

export function createEmptyDbIndex(): LocalDbIndex {
  return {
    format: LOCAL_DB_FORMAT,
    version: LOCAL_DB_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    projects: [],
  };
}

export function buildProjectRecord(
  id: string,
  fileName: string,
  snapshot: ProjectSnapshotData
): LocalProjectRecord {
  return {
    id,
    fileName,
    projectTitle: snapshot.projectTitle.trim() || 'Untitled Project',
    savedAt: snapshot.savedAt || new Date().toISOString(),
    levelCount: snapshot.levels.length,
    entityCount: snapshot.entities.length,
    hasBaseMap: Boolean(snapshot.baseMap?.src),
  };
}

export function sortRecordsNewestFirst(
  records: LocalProjectRecord[]
): LocalProjectRecord[] {
  return [...records].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export function upsertDbIndexRecord(
  index: LocalDbIndex,
  record: LocalProjectRecord
): LocalDbIndex {
  const filtered = index.projects.filter((p) => p.id !== record.id);
  return {
    format: LOCAL_DB_FORMAT,
    version: LOCAL_DB_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    projects: sortRecordsNewestFirst([record, ...filtered]),
  };
}

export function removeDbIndexRecord(
  index: LocalDbIndex,
  id: string
): LocalDbIndex {
  return {
    format: LOCAL_DB_FORMAT,
    version: LOCAL_DB_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    projects: index.projects.filter((p) => p.id !== id),
  };
}

export function serializeDbIndex(index: LocalDbIndex): string {
  return JSON.stringify(index, null, 2);
}

export function parseDbIndex(rawText: string): LocalDbIndex | null {
  try {
    const obj = JSON.parse(rawText) as Record<string, unknown>;
    if (!obj || typeof obj !== 'object' || !Array.isArray(obj.projects)) {
      return null;
    }
    const projects: LocalProjectRecord[] = [];
    for (const item of obj.projects) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      if (typeof r.id !== 'string' || typeof r.fileName !== 'string') continue;
      projects.push({
        id: r.id,
        fileName: r.fileName,
        projectTitle:
          typeof r.projectTitle === 'string' && r.projectTitle.trim()
            ? r.projectTitle
            : 'Untitled Project',
        savedAt:
          typeof r.savedAt === 'string' ? r.savedAt : new Date().toISOString(),
        levelCount: Number.isFinite(Number(r.levelCount))
          ? Math.max(1, Number(r.levelCount))
          : 1,
        entityCount: Number.isFinite(Number(r.entityCount))
          ? Math.max(0, Number(r.entityCount))
          : 0,
        hasBaseMap: Boolean(r.hasBaseMap),
      });
    }
    return {
      format: LOCAL_DB_FORMAT,
      version:
        typeof obj.version === 'string' ? obj.version : LOCAL_DB_SCHEMA_VERSION,
      updatedAt:
        typeof obj.updatedAt === 'string'
          ? obj.updatedAt
          : new Date().toISOString(),
      projects: sortRecordsNewestFirst(projects),
    };
  } catch {
    return null;
  }
}

export function createBundleBackup(
  entries: Array<{
    record: LocalProjectRecord;
    snapshot: ProjectSnapshotData;
  }>
): LocalDbBundleBackup {
  return {
    format: 'draftgrid-local-db-backup',
    version: LOCAL_DB_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    projects: entries,
  };
}

export function parseBundleBackup(
  rawText: string
):
  | {
      ok: true;
      entries: Array<{
        record: LocalProjectRecord;
        snapshot: ProjectSnapshotData;
      }>;
    }
  | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (
      !parsed ||
      parsed.format !== 'draftgrid-local-db-backup' ||
      !Array.isArray(parsed.projects)
    ) {
      return { ok: false, error: 'Not a valid DraftGrid database backup file.' };
    }
    const entries: Array<{
      record: LocalProjectRecord;
      snapshot: ProjectSnapshotData;
    }> = [];
    for (const item of parsed.projects) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const snapCheck = parseProjectFile(JSON.stringify(obj.snapshot));
      if (!snapCheck.ok) continue;
      const recObj = (obj.record as Record<string, unknown>) ?? {};
      const id =
        typeof recObj.id === 'string' && recObj.id.trim()
          ? recObj.id
          : generateProjectId(snapCheck.data.projectTitle);
      const fileName =
        typeof recObj.fileName === 'string' && recObj.fileName.trim()
          ? recObj.fileName
          : makeProjectFileName(snapCheck.data.projectTitle, id);
      entries.push({
        record: buildProjectRecord(id, fileName, snapCheck.data),
        snapshot: snapCheck.data,
      });
    }
    return { ok: true, entries };
  } catch {
    return { ok: false, error: 'Backup file is not valid JSON.' };
  }
}

export function loadActiveProjectId(): string {
  try {
    const id = localStorage.getItem(ACTIVE_PROJECT_ID_KEY);
    return id && id.trim() ? id : 'project-main01';
  } catch {
    return 'project-main01';
  }
}

export function persistActiveProjectId(id: string): void {
  try {
    localStorage.setItem(ACTIVE_PROJECT_ID_KEY, id);
  } catch {
    // Ignore storage errors
  }
}

// ---------- IndexedDB Adapter (stores directory handle + browser fallback projects) ----------

function openLocalDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(LOCAL_DB_NAME, LOCAL_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta');
        }
        if (!db.objectStoreNames.contains('projects')) {
          db.createObjectStore('projects', { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadSavedDirHandle(): Promise<FsDirectoryHandleLike | null> {
  const db = await openLocalDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction('meta', 'readonly');
      const req = tx.objectStore('meta').get('dirHandle');
      req.onsuccess = () => {
        const handle = req.result as FsDirectoryHandleLike | undefined;
        resolve(handle && handle.kind === 'directory' ? handle : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveDirHandle(
  handle: FsDirectoryHandleLike | null
): Promise<void> {
  const db = await openLocalDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction('meta', 'readwrite');
      const store = tx.objectStore('meta');
      if (handle) store.put(handle, 'dirHandle');
      else store.delete('dirHandle');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export interface StoredBrowserProject {
  id: string;
  record: LocalProjectRecord;
  snapshot: ProjectSnapshotData;
}

export async function idbListProjects(): Promise<LocalProjectRecord[]> {
  const db = await openLocalDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction('projects', 'readonly');
      const req = tx.objectStore('projects').getAll();
      req.onsuccess = () => {
        const rows = (req.result as StoredBrowserProject[]) ?? [];
        resolve(sortRecordsNewestFirst(rows.map((r) => r.record)));
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function idbGetProject(
  id: string
): Promise<StoredBrowserProject | null> {
  const db = await openLocalDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction('projects', 'readonly');
      const req = tx.objectStore('projects').get(id);
      req.onsuccess = () =>
        resolve((req.result as StoredBrowserProject) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function idbGetAllProjects(): Promise<StoredBrowserProject[]> {
  const db = await openLocalDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction('projects', 'readonly');
      const req = tx.objectStore('projects').getAll();
      req.onsuccess = () =>
        resolve((req.result as StoredBrowserProject[]) ?? []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function idbPutProject(
  record: LocalProjectRecord,
  snapshot: ProjectSnapshotData
): Promise<boolean> {
  const db = await openLocalDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction('projects', 'readwrite');
      const item: StoredBrowserProject = { id: record.id, record, snapshot };
      tx.objectStore('projects').put(item);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function idbDeleteProject(id: string): Promise<boolean> {
  const db = await openLocalDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction('projects', 'readwrite');
      tx.objectStore('projects').delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

// ---------- File System Access API Adapter (real folder on user's machine) ----------

export function isFileSystemAccessSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown })
      .showDirectoryPicker === 'function'
  );
}

export async function pickLocalFolder(): Promise<
  | { ok: true; handle: FsDirectoryHandleLike }
  | { ok: false; cancelled?: boolean; reason: string }
> {
  if (!isFileSystemAccessSupported()) {
    return {
      ok: false,
      reason:
        'This browser does not support direct local folder access. Use Import Folder or Browser Local Storage instead.',
    };
  }
  try {
    const picker = (
      window as unknown as {
        showDirectoryPicker: (opts?: {
          id?: string;
          mode?: 'read' | 'readwrite';
        }) => Promise<FsDirectoryHandleLike>;
      }
    ).showDirectoryPicker;
    const handle = await picker({ id: 'draftgrid-db', mode: 'readwrite' });
    return { ok: true, handle };
  } catch (err) {
    const domErr = err as { name?: string; message?: string };
    if (domErr?.name === 'AbortError') {
      return { ok: false, cancelled: true, reason: 'Cancelled' };
    }
    if (domErr?.name === 'SecurityError') {
      return {
        ok: false,
        reason:
          'Direct folder picking is blocked inside embedded previews. Open this app in its own tab to link a live folder, or use Import Folder / Browser Local Storage right here.',
      };
    }
    return {
      ok: false,
      reason: domErr?.message || 'Could not access the selected folder.',
    };
  }
}

export async function queryFolderPermission(
  handle: FsDirectoryHandleLike
): Promise<LocalFolderPermissionState> {
  if (!handle.queryPermission) return 'granted';
  try {
    return await handle.queryPermission({ mode: 'readwrite' });
  } catch {
    return 'denied';
  }
}

export async function requestFolderPermission(
  handle: FsDirectoryHandleLike
): Promise<LocalFolderPermissionState> {
  if (!handle.requestPermission) return 'granted';
  try {
    return await handle.requestPermission({ mode: 'readwrite' });
  } catch {
    return 'denied';
  }
}

async function writeTextFile(
  dir: FsDirectoryHandleLike,
  fileName: string,
  content: string
): Promise<void> {
  const fileHandle = await dir.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(content);
  await writable.close();
}

export async function readFolderCatalog(
  root: FsDirectoryHandleLike
): Promise<{ index: LocalDbIndex; records: LocalProjectRecord[] }> {
  let index = createEmptyDbIndex();
  try {
    const indexHandle = await root.getFileHandle(DB_INDEX_FILENAME);
    const indexFile = await indexHandle.getFile();
    const parsed = parseDbIndex(await indexFile.text());
    if (parsed) index = parsed;
  } catch {
    // No index.json yet — we'll discover any existing .archflow files below
  }

  const byFileName = new Map<string, LocalProjectRecord>();
  for (const rec of index.projects) byFileName.set(rec.fileName, rec);

  let projectsDir: FsDirectoryHandleLike | null = null;
  try {
    projectsDir = await root.getDirectoryHandle(PROJECTS_SUBDIR);
  } catch {
    projectsDir = null;
  }

  const discovered: LocalProjectRecord[] = [];
  if (projectsDir) {
    for await (const entry of projectsDir.values()) {
      if (entry.kind !== 'file') continue;
      if (!entry.name.endsWith('.archflow') && !entry.name.endsWith('.json')) {
        continue;
      }
      const existing = byFileName.get(entry.name);
      if (existing) {
        discovered.push(existing);
        continue;
      }
      try {
        const file = await entry.getFile();
        const parsed = parseProjectFile(await file.text());
        if (parsed.ok) {
          const id = generateProjectId(parsed.data.projectTitle);
          discovered.push(buildProjectRecord(id, entry.name, parsed.data));
        }
      } catch {
        // Skip unreadable file
      }
    }
  } else {
    // Also tolerate .archflow files stored directly in the chosen folder root
    for await (const entry of root.values()) {
      if (entry.kind !== 'file') continue;
      if (!entry.name.endsWith('.archflow')) continue;
      const existing = byFileName.get(entry.name);
      if (existing) {
        discovered.push(existing);
        continue;
      }
      try {
        const file = await entry.getFile();
        const parsed = parseProjectFile(await file.text());
        if (parsed.ok) {
          const id = generateProjectId(parsed.data.projectTitle);
          discovered.push(buildProjectRecord(id, entry.name, parsed.data));
        }
      } catch {
        // Skip unreadable file
      }
    }
  }

  const sorted = sortRecordsNewestFirst(discovered);
  const syncedIndex: LocalDbIndex = {
    ...index,
    updatedAt: new Date().toISOString(),
    projects: sorted,
  };
  return { index: syncedIndex, records: sorted };
}

export async function writeProjectToFolder(
  root: FsDirectoryHandleLike,
  record: LocalProjectRecord,
  snapshot: ProjectSnapshotData,
  currentIndex: LocalDbIndex
): Promise<LocalDbIndex> {
  const projectsDir = await root.getDirectoryHandle(PROJECTS_SUBDIR, {
    create: true,
  });
  await writeTextFile(
    projectsDir,
    record.fileName,
    JSON.stringify(snapshot, null, 2)
  );
  const nextIndex = upsertDbIndexRecord(currentIndex, record);
  await writeTextFile(root, DB_INDEX_FILENAME, serializeDbIndex(nextIndex));
  return nextIndex;
}

export async function readProjectFromFolder(
  root: FsDirectoryHandleLike,
  fileName: string
): Promise<
  | { ok: true; snapshot: ProjectSnapshotData }
  | { ok: false; error: string }
> {
  try {
    let fileHandle: FsFileHandleLike | null = null;
    try {
      const projectsDir = await root.getDirectoryHandle(PROJECTS_SUBDIR);
      fileHandle = await projectsDir.getFileHandle(fileName);
    } catch {
      fileHandle = await root.getFileHandle(fileName);
    }
    const file = await fileHandle.getFile();
    const parsed = parseProjectFile(await file.text());
    if (!parsed.ok) return { ok: false, error: parsed.error };
    return { ok: true, snapshot: parsed.data };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error ? err.message : `Could not read ${fileName}.`,
    };
  }
}

export async function deleteProjectFromFolder(
  root: FsDirectoryHandleLike,
  record: LocalProjectRecord,
  currentIndex: LocalDbIndex
): Promise<LocalDbIndex> {
  try {
    const projectsDir = await root.getDirectoryHandle(PROJECTS_SUBDIR);
    await projectsDir.removeEntry(record.fileName);
  } catch {
    try {
      await root.removeEntry(record.fileName);
    } catch {
      // File may already be deleted outside the app
    }
  }
  const nextIndex = removeDbIndexRecord(currentIndex, record.id);
  await writeTextFile(root, DB_INDEX_FILENAME, serializeDbIndex(nextIndex));
  return nextIndex;
}
