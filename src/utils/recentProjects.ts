import type { CadEntity, Point } from '../types/cad';
import {
  buildBubblePolygonPoints,
  calculatePolygonArea,
  isBuildableEnvelopeEntity,
} from './geometry';
import {
  AUTOSAVE_STORAGE_KEY,
  parseProjectFile,
  type ProjectSnapshotData,
} from './projectStorage';
import { buildPathGeometry, computeParkingBay } from './step6Geometry';

export const RECENT_PROJECTS_STORAGE_KEY = 'draftgrid.recentProjects.v1';
const MAX_RECENT_PROJECTS = 48;
const MAX_INLINE_BASEMAP_CHARS = 320_000;

export interface ThumbnailShape {
  kind: 'polygon' | 'polyline' | 'circle' | 'rect';
  points?: number[]; // Flat [x1, y1, x2, y2, ...] in normalized 0..100 coordinates
  cx?: number;
  cy?: number;
  r?: number;
  fill: string;
  stroke: string;
  strokeWidth: number;
  opacity: number;
  dashed?: boolean;
  z: number;
}

export interface ThumbnailGeometry {
  viewBox: string;
  shapes: ThumbnailShape[];
  entityCount: number;
}

export interface RecentProjectEntry {
  id: string;
  projectTitle: string;
  savedAt: string;
  siteAreaSqM: number;
  levelCount: number;
  entityCount: number;
  hasBaseMap: boolean;
  thumbnail: ThumbnailGeometry;
  snapshot?: ProjectSnapshotData;
  ownerId?: string;
  ownerName?: string;
  ownerEmail?: string;
  isDemoSeed?: boolean;
}

interface StoredRecentCatalog {
  version: 1;
  projects: RecentProjectEntry[];
}

/** Computes the site parcel area in square meters from the project's site boundary entity */
export function computeProjectSiteAreaSqM(entities: CadEntity[]): number {
  const siteBoundary = entities.find(
    (e) => e.type === 'zone' && Boolean(e.isSiteBoundary) && e.points.length >= 3
  );
  if (siteBoundary && siteBoundary.type === 'zone') {
    return Math.round(calculatePolygonArea(siteBoundary.points));
  }
  const fallbackArea = entities.reduce((sum, e) => {
    if (e.type === 'zone' && !isBuildableEnvelopeEntity(e)) {
      return sum + (e.metrics?.areaSqM ?? 0);
    }
    return sum;
  }, 0);
  if (fallbackArea > 0) return Math.round(fallbackArea);
  return 0;
}

/** Extracts lightweight, aspect-fitted vector geometry from entities for declarative SVG thumbnails */
export function buildThumbnailGeometry(
  entities: CadEntity[],
  width = 240,
  height = 148
): ThumbnailGeometry {
  if (!entities.length) {
    return { viewBox: `0 0 ${width} ${height}`, shapes: [], entityCount: 0 };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const includePt = (p: Point) => {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  };

  for (const e of entities) {
    if (e.type === 'bubble') {
      if (e.shape === 'polygon') {
        for (const p of buildBubblePolygonPoints(e)) includePt(p);
      } else if (e.shape === 'rounded-rect') {
        const hw = (e.widthM ?? e.radius * 2) / 2;
        const hh = (e.heightM ?? e.radius * 1.4) / 2;
        includePt({ x: e.x - hw, y: e.y - hh });
        includePt({ x: e.x + hw, y: e.y + hh });
      } else {
        includePt({ x: e.x - e.radius, y: e.y - e.radius });
        includePt({ x: e.x + e.radius, y: e.y + e.radius });
      }
    } else if (e.type === 'zone' || e.type === 'wall' || e.type === 'path' || e.type === 'parking' || e.type === 'contour' || e.type === 'connector') {
      for (const p of e.points) includePt(p);
    } else if (e.type === 'core') {
      const hw = Math.max(0.4, e.widthM / 2);
      const hh = Math.max(0.4, e.depthM / 2);
      includePt({ x: e.x - hw, y: e.y - hh });
      includePt({ x: e.x + hw, y: e.y + hh });
    } else if (e.type === 'stamp') {
      includePt({ x: e.x - 1.5, y: e.y - 1.5 });
      includePt({ x: e.x + 1.5, y: e.y + 1.5 });
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return { viewBox: `0 0 ${width} ${height}`, shapes: [], entityCount: entities.length };
  }

  const spanX = Math.max(4, maxX - minX);
  const spanY = Math.max(4, maxY - minY);
  const pad = 14;
  const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanY);
  const offsetX = (width - spanX * scale) / 2 - minX * scale;
  const offsetY = (height - spanY * scale) / 2 - minY * scale;

  const tx = (x: number) => Math.round((x * scale + offsetX) * 10) / 10;
  const ty = (y: number) => Math.round((y * scale + offsetY) * 10) / 10;
  const flatPts = (pts: Point[]) => {
    const out: number[] = [];
    for (const p of pts) {
      out.push(tx(p.x), ty(p.y));
    }
    return out;
  };

  const shapes: ThumbnailShape[] = [];

  for (const e of entities) {
    if (shapes.length > 260) break;

    if (e.type === 'contour' && e.points.length >= 2) {
      shapes.push({
        kind: 'polyline',
        points: flatPts(e.points),
        fill: 'none',
        stroke: e.isMajor ? '#94a3b8' : '#cbd5e1',
        strokeWidth: e.isMajor ? 1.1 : 0.7,
        opacity: 0.75,
        z: 1,
      });
    } else if (e.type === 'zone' && e.points.length >= 3) {
      const isSite = Boolean(e.isSiteBoundary);
      const isEnv = isBuildableEnvelopeEntity(e);
      shapes.push({
        kind: 'polygon',
        points: flatPts(e.points),
        fill: isSite ? 'none' : e.style.fill || '#dbeafe',
        stroke: isSite ? '#0f172a' : isEnv ? '#2563eb' : e.style.stroke || '#334155',
        strokeWidth: isSite ? 1.8 : isEnv ? 1.1 : 1.0,
        opacity: isSite ? 0.95 : isEnv ? 0.45 : Math.min(0.9, e.style.opacity || 0.75),
        dashed: isSite || isEnv,
        z: isSite ? 2 : isEnv ? 3 : 5,
      });
    } else if (e.type === 'path' && e.points.length >= 2) {
      const geom = buildPathGeometry(e.points, e.widthM, Boolean(e.curved), e.filletRadiusM ?? 2.5);
      if (geom.polygon.length >= 3) {
        shapes.push({
          kind: 'polygon',
          points: flatPts(geom.polygon),
          fill: e.pathKind === 'vehicular' ? '#334155' : '#cbd5e1',
          stroke: e.pathKind === 'vehicular' ? '#1e293b' : '#94a3b8',
          strokeWidth: 0.6,
          opacity: 0.9,
          z: 4,
        });
      }
    } else if (e.type === 'parking' && e.points.length >= 2) {
      const bay = computeParkingBay(e.points, e.stallWidthM, e.stallLengthM, e.angleDeg, e.side ?? 'left', {
        includeAisle: e.includeAisle,
        aisleWidthM: e.aisleWidthM,
        doubleLoaded: e.doubleLoaded,
        fillGreenery: e.fillGreenery,
      });
      for (const g of bay.greeneryPolygons) {
        if (g.length >= 3) {
          shapes.push({
            kind: 'polygon',
            points: flatPts(g),
            fill: '#4ade80',
            stroke: '#166534',
            strokeWidth: 0.5,
            opacity: 0.85,
            z: 4.2,
          });
        }
      }
      for (const a of bay.aislePolygons) {
        if (a.length >= 3) {
          shapes.push({
            kind: 'polygon',
            points: flatPts(a),
            fill: '#3f4752',
            stroke: '#1e293b',
            strokeWidth: 0.4,
            opacity: 0.88,
            z: 4.0,
          });
        }
      }
      for (const st of bay.stalls.slice(0, 36)) {
        shapes.push({
          kind: 'polygon',
          points: flatPts(st.corners),
          fill: '#475569',
          stroke: '#e2e8f0',
          strokeWidth: 0.45,
          opacity: 0.92,
          z: 4.1,
        });
      }
    } else if (e.type === 'bubble') {
      if (e.shape === 'polygon') {
        const pts = buildBubblePolygonPoints(e);
        if (pts.length >= 3) {
          shapes.push({
            kind: 'polygon',
            points: flatPts(pts),
            fill: e.style.fill || '#93c5fd',
            stroke: e.style.stroke || '#1e293b',
            strokeWidth: 1.2,
            opacity: 0.88,
            z: 6,
          });
        }
      } else if (e.shape === 'rounded-rect') {
        const hw = (e.widthM ?? e.radius * 2) / 2;
        const hh = (e.heightM ?? e.radius * 1.4) / 2;
        shapes.push({
          kind: 'polygon',
          points: flatPts([
            { x: e.x - hw, y: e.y - hh },
            { x: e.x + hw, y: e.y - hh },
            { x: e.x + hw, y: e.y + hh },
            { x: e.x - hw, y: e.y + hh },
          ]),
          fill: e.style.fill || '#93c5fd',
          stroke: e.style.stroke || '#1e293b',
          strokeWidth: 1.2,
          opacity: 0.88,
          z: 6,
        });
      } else {
        shapes.push({
          kind: 'circle',
          cx: tx(e.x),
          cy: ty(e.y),
          r: Math.max(2.5, Math.round(e.radius * scale * 10) / 10),
          fill: e.style.fill || '#93c5fd',
          stroke: e.style.stroke || '#1e293b',
          strokeWidth: 1.2,
          opacity: 0.88,
          z: 6,
        });
      }
    } else if (e.type === 'connector' && e.points.length >= 2) {
      shapes.push({
        kind: 'polyline',
        points: flatPts(e.points),
        fill: 'none',
        stroke: '#1e293b',
        strokeWidth: 1.0,
        opacity: 0.72,
        dashed:
          e.adjacencyStyle === 'visual-indirect' ||
          e.adjacencyStyle === 'acoustic-privacy',
        z: 7,
      });
    } else if (e.type === 'wall' && e.points.length >= 2) {
      shapes.push({
        kind: 'polyline',
        points: flatPts(e.points),
        fill: 'none',
        stroke: '#0f172a',
        strokeWidth: Math.max(1.2, Math.min(2.6, (e.thicknessM || 0.2) * scale)),
        opacity: 0.95,
        z: 8,
      });
    } else if (e.type === 'core') {
      const hw = Math.max(0.35, e.widthM / 2);
      const hh = Math.max(0.35, e.depthM / 2);
      shapes.push({
        kind: 'polygon',
        points: flatPts([
          { x: e.x - hw, y: e.y - hh },
          { x: e.x + hw, y: e.y - hh },
          { x: e.x + hw, y: e.y + hh },
          { x: e.x - hw, y: e.y + hh },
        ]),
        fill: e.coreKind === 'tree' ? '#22c55e' : '#e2e8f0',
        stroke: e.coreKind === 'tree' ? '#166534' : '#334155',
        strokeWidth: 0.8,
        opacity: 0.92,
        z: 9,
      });
    } else if (
      e.type === 'stamp' &&
      (e.stampKind === 'tree-existing' ||
        e.stampKind === 'tree-cluster' ||
        e.stampKind === 'shrub-vegetation')
    ) {
      shapes.push({
        kind: 'circle',
        cx: tx(e.x),
        cy: ty(e.y),
        r:
          e.stampKind === 'shrub-vegetation'
            ? Math.max(1.8, 0.8 * scale)
            : Math.max(2.5, 1.3 * scale),
        fill: '#86efac',
        stroke: '#166534',
        strokeWidth: 0.7,
        opacity: 0.8,
        z: 8.5,
      });
    }
  }

  shapes.sort((a, b) => a.z - b.z);
  return { viewBox: `0 0 ${width} ${height}`, shapes, entityCount: entities.length };
}

function readCatalog(): StoredRecentCatalog {
  try {
    const raw = localStorage.getItem(RECENT_PROJECTS_STORAGE_KEY);
    if (!raw) return { version: 1, projects: [] };
    const parsed = JSON.parse(raw) as Partial<StoredRecentCatalog>;
    if (!parsed || !Array.isArray(parsed.projects)) {
      return { version: 1, projects: [] };
    }
    return {
      version: 1,
      projects: parsed.projects.filter(
        (p): p is RecentProjectEntry =>
          Boolean(p && typeof p.id === 'string' && typeof p.projectTitle === 'string')
      ),
    };
  } catch {
    return { version: 1, projects: [] };
  }
}

function writeCatalog(catalog: StoredRecentCatalog): boolean {
  const trimmed: StoredRecentCatalog = {
    version: 1,
    projects: [...catalog.projects]
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
      .slice(0, MAX_RECENT_PROJECTS),
  };

  try {
    localStorage.setItem(RECENT_PROJECTS_STORAGE_KEY, JSON.stringify(trimmed));
    return true;
  } catch {
    // Retry after stripping large embedded basemap data URLs from stored snapshots
    const slim: StoredRecentCatalog = {
      version: 1,
      projects: trimmed.projects.map((p) => {
        if (p.snapshot?.baseMap?.src && p.snapshot.baseMap.src.length > MAX_INLINE_BASEMAP_CHARS) {
          return { ...p, snapshot: { ...p.snapshot, baseMap: null } };
        }
        return p;
      }),
    };
    try {
      localStorage.setItem(RECENT_PROJECTS_STORAGE_KEY, JSON.stringify(slim));
      return true;
    } catch {
      // Last resort: drop oldest snapshots while preserving metadata + vector thumbnails
      const metaOnly: StoredRecentCatalog = {
        version: 1,
        projects: slim.projects.map((p, idx) =>
          idx === 0 ? p : { ...p, snapshot: undefined }
        ),
      };
      try {
        localStorage.setItem(RECENT_PROJECTS_STORAGE_KEY, JSON.stringify(metaOnly));
        return true;
      } catch {
        return false;
      }
    }
  }
}

function toEntry(
  id: string,
  snapshot: ProjectSnapshotData,
  owner?: { id: string; fullName: string; email: string },
  isDemoSeed?: boolean
): RecentProjectEntry {
  const safeSnapshot: ProjectSnapshotData =
    snapshot.baseMap?.src && snapshot.baseMap.src.length > MAX_INLINE_BASEMAP_CHARS
      ? { ...snapshot, baseMap: null }
      : snapshot;
  return {
    id,
    projectTitle: snapshot.projectTitle.trim() || 'Untitled Project',
    savedAt: snapshot.savedAt || new Date().toISOString(),
    siteAreaSqM: computeProjectSiteAreaSqM(snapshot.entities),
    levelCount: Math.max(1, snapshot.levels.length),
    entityCount: snapshot.entities.length,
    hasBaseMap: Boolean(snapshot.baseMap?.src),
    thumbnail: buildThumbnailGeometry(snapshot.entities),
    snapshot: safeSnapshot,
    ...(owner
      ? {
          ownerId: owner.id,
          ownerName: owner.fullName,
          ownerEmail: owner.email,
        }
      : {}),
    ...(isDemoSeed ? { isDemoSeed: true } : {}),
  };
}

/** Lists recent projects from localStorage, newest first. Auto-imports autosave if empty. */
export function listRecentProjects(): RecentProjectEntry[] {
  const catalog = readCatalog();
  if (catalog.projects.length > 0) {
    return [...catalog.projects].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  }

  // If no recent catalog yet, seed it from existing autosave snapshot if present
  try {
    const rawAuto = localStorage.getItem(AUTOSAVE_STORAGE_KEY);
    if (rawAuto) {
      const parsed = parseProjectFile(rawAuto);
      if (parsed.ok && (parsed.data.entities.length > 0 || parsed.data.baseMap)) {
        const entry = toEntry('autosave-current', parsed.data);
        writeCatalog({ version: 1, projects: [entry] });
        return [entry];
      }
    }
  } catch {
    // Ignore storage read errors
  }

  return [];
}

/** Inserts or updates a project in the localStorage recent projects list */
export function saveRecentProject(
  id: string,
  snapshot: ProjectSnapshotData,
  owner?: { id: string; fullName: string; email: string }
): RecentProjectEntry[] {
  const catalog = readCatalog();
  const existing = catalog.projects.find((p) => p.id === id);
  const resolvedOwner =
    owner ??
    (existing?.ownerId && existing.ownerName && existing.ownerEmail
      ? {
          id: existing.ownerId,
          fullName: existing.ownerName,
          email: existing.ownerEmail,
        }
      : undefined);
  const entry = toEntry(id, snapshot, resolvedOwner);
  const next = [entry, ...catalog.projects.filter((p) => p.id !== id)];
  writeCatalog({ version: 1, projects: next });
  return listRecentProjects();
}

/** Seeds sample multi-user projects once so the platform and Admin Projects Inspector are immediately populated. */
export function seedDemoProjectsIfMissing(
  seeds: Array<{
    id: string;
    owner: { id: string; fullName: string; email: string };
    savedAt: string;
    snapshot: ProjectSnapshotData;
  }>
): RecentProjectEntry[] {
  const catalog = readCatalog();
  const existingIds = new Set(catalog.projects.map((p) => p.id));
  const additions: RecentProjectEntry[] = [];
  for (const s of seeds) {
    if (existingIds.has(s.id)) continue;
    additions.push(
      toEntry(s.id, { ...s.snapshot, savedAt: s.savedAt }, s.owner, true)
    );
  }
  if (additions.length === 0) return listRecentProjects();
  writeCatalog({ version: 1, projects: [...catalog.projects, ...additions] });
  return listRecentProjects();
}

/** Deletes or detaches projects belonging to a deleted user account. */
export function applyUserDeletionToProjects(
  userId: string,
  deleteProjects: boolean
): RecentProjectEntry[] {
  const catalog = readCatalog();
  const projects = deleteProjects
    ? catalog.projects.filter((p) => p.ownerId !== userId)
    : catalog.projects.map((p) =>
        p.ownerId === userId
          ? {
              ...p,
              ownerId: undefined,
              ownerName: 'Former User',
              ownerEmail: 'unassigned',
            }
          : p
      );
  writeCatalog({ version: 1, projects });
  return listRecentProjects();
}

/** Renames a recent project in localStorage */
export function renameRecentProject(id: string, newTitle: string): RecentProjectEntry[] {
  const cleaned = newTitle.trim() || 'Untitled Project';
  const catalog = readCatalog();
  const projects = catalog.projects.map((p) => {
    if (p.id !== id) return p;
    return {
      ...p,
      projectTitle: cleaned,
      savedAt: new Date().toISOString(),
      snapshot: p.snapshot ? { ...p.snapshot, projectTitle: cleaned } : undefined,
    };
  });
  writeCatalog({ version: 1, projects });
  return listRecentProjects();
}

/** Duplicates a recent project in localStorage and returns the updated list + new entry */
export function duplicateRecentProject(
  id: string,
  newOwner?: { id: string; fullName: string; email: string }
): {
  list: RecentProjectEntry[];
  created: RecentProjectEntry | null;
} {
  const catalog = readCatalog();
  const source = catalog.projects.find((p) => p.id === id);
  if (!source) return { list: listRecentProjects(), created: null };
  const newId = `${id.slice(0, 18)}-${Math.random().toString(36).slice(2, 8)}`;
  const copyTitle = `${source.projectTitle} (Copy)`;
  const now = new Date().toISOString();
  const created: RecentProjectEntry = {
    ...structuredClone(source),
    id: newId,
    projectTitle: copyTitle,
    savedAt: now,
    isDemoSeed: false,
    ...(newOwner
      ? {
          ownerId: newOwner.id,
          ownerName: newOwner.fullName,
          ownerEmail: newOwner.email,
        }
      : {}),
    snapshot: source.snapshot
      ? { ...structuredClone(source.snapshot), projectTitle: copyTitle, savedAt: now }
      : undefined,
  };
  writeCatalog({ version: 1, projects: [created, ...catalog.projects] });
  return { list: listRecentProjects(), created };
}

/** Deletes a recent project from localStorage */
export function deleteRecentProject(id: string): RecentProjectEntry[] {
  const catalog = readCatalog();
  const projects = catalog.projects.filter((p) => p.id !== id);
  writeCatalog({ version: 1, projects });
  return listRecentProjects();
}

/** Retrieves the stored snapshot for a recent project if available */
export function getRecentProjectSnapshot(id: string): ProjectSnapshotData | null {
  const catalog = readCatalog();
  const found = catalog.projects.find((p) => p.id === id);
  return found?.snapshot ?? null;
}

/** Formats an ISO timestamp into concise studio-friendly relative time */
export function formatRelativeTime(iso: string, nowMs = Date.now()): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Recently';
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604_800) return `${Math.floor(diffSec / 86_400)}d ago`;
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
