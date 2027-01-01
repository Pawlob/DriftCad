import type {
  BaseMapConfig,
  CadEntity,
  LayerConfig,
  LevelConfig,
  StructuralGridConfig,
} from '../types/cad';
import { syncAllConnectors, withFreshMetrics } from './geometry';
import { syncAllOpenings } from './metrics';

export const AUTOSAVE_STORAGE_KEY = 'draftgrid.autosave.v1';
export const THEME_STORAGE_KEY = 'draftgrid.theme.v1';
export const ARCHFLOW_FORMAT = 'draftgrid-archflow';
export const ARCHFLOW_SCHEMA_VERSION = '1.0';

export interface ProjectSnapshotData {
  format: typeof ARCHFLOW_FORMAT;
  schemaVersion: string;
  savedAt: string;
  projectTitle: string;
  pixelsPerMeter: number;
  levels: LevelConfig[];
  activeLevelId: string;
  structuralGrid: StructuralGridConfig;
  layers: LayerConfig[];
  baseMap: BaseMapConfig | null;
  entities: CadEntity[];
}

export function serializeProjectFile(input: {
  projectTitle: string;
  pixelsPerMeter: number;
  levels: LevelConfig[];
  activeLevelId: string;
  structuralGrid: StructuralGridConfig;
  layers: LayerConfig[];
  baseMap: BaseMapConfig | null;
  entities: CadEntity[];
}): ProjectSnapshotData {
  return {
    format: ARCHFLOW_FORMAT,
    schemaVersion: ARCHFLOW_SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    projectTitle: input.projectTitle.trim() || 'Untitled Project',
    pixelsPerMeter:
      Number.isFinite(input.pixelsPerMeter) && input.pixelsPerMeter > 0
        ? input.pixelsPerMeter
        : 20,
    levels: structuredClone(input.levels),
    activeLevelId: input.activeLevelId,
    structuralGrid: structuredClone(input.structuralGrid),
    layers: structuredClone(input.layers),
    baseMap: input.baseMap ? structuredClone(input.baseMap) : null,
    entities: structuredClone(input.entities),
  };
}

export function parseProjectFile(
  rawText: string
):
  | { ok: true; data: ProjectSnapshotData }
  | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'File is not valid JSON.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Invalid project file structure.' };
  }

  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.entities) || !Array.isArray(obj.levels) || obj.levels.length === 0) {
    return {
      ok: false,
      error: 'Missing required project arrays (levels and entities).',
    };
  }

  const ppm = Number(obj.pixelsPerMeter);
  if (!Number.isFinite(ppm) || ppm <= 0) {
    return { ok: false, error: 'Invalid calibration pixelsPerMeter ratio.' };
  }

  const levels = obj.levels as LevelConfig[];
  const activeLevelId =
    typeof obj.activeLevelId === 'string' &&
    levels.some((l) => l.id === obj.activeLevelId)
      ? obj.activeLevelId
      : levels[0].id;

  const normalizedEntities = syncAllOpenings(
    syncAllConnectors(
      (obj.entities as CadEntity[]).map((entity) =>
        withFreshMetrics({
          ...entity,
          levelId: entity.levelId || levels[0].id,
        })
      )
    )
  );

  return {
    ok: true,
    data: {
      format: ARCHFLOW_FORMAT,
      schemaVersion:
        typeof obj.schemaVersion === 'string'
          ? obj.schemaVersion
          : ARCHFLOW_SCHEMA_VERSION,
      savedAt:
        typeof obj.savedAt === 'string' ? obj.savedAt : new Date().toISOString(),
      projectTitle:
        typeof obj.projectTitle === 'string' && obj.projectTitle.trim()
          ? obj.projectTitle
          : 'Imported Project',
      pixelsPerMeter: ppm,
      levels,
      activeLevelId,
      structuralGrid: (obj.structuralGrid as StructuralGridConfig) ?? {
        enabled: false,
        snapEnabled: true,
        spacingXM: 6,
        spacingYM: 6,
        originX: 0,
        originY: 0,
        cols: 6,
        rows: 4,
      },
      layers: Array.isArray(obj.layers) ? (obj.layers as LayerConfig[]) : [],
      baseMap:
        obj.baseMap && typeof obj.baseMap === 'object'
          ? (obj.baseMap as BaseMapConfig)
          : null,
      entities: normalizedEntities,
    },
  };
}

export function saveProjectToLocalStorage(
  data: ProjectSnapshotData
): { ok: true } | { ok: false; error: string } {
  try {
    const serialized = JSON.stringify(data);
    localStorage.setItem(AUTOSAVE_STORAGE_KEY, serialized);
    return { ok: true };
  } catch (err) {
    // Graceful fallback if embedded image exceeds browser localStorage quota
    try {
      const stripped: ProjectSnapshotData = {
        ...data,
        baseMap: null,
      };
      localStorage.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify(stripped));
      return { ok: true };
    } catch {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Storage quota exceeded.',
      };
    }
  }
}

export function loadProjectFromLocalStorage(): ProjectSnapshotData | null {
  try {
    const raw = localStorage.getItem(AUTOSAVE_STORAGE_KEY);
    if (!raw) return null;
    const res = parseProjectFile(raw);
    return res.ok ? res.data : null;
  } catch {
    return null;
  }
}

export function loadSavedTheme(): 'light' | 'dark' {
  try {
    const val = localStorage.getItem(THEME_STORAGE_KEY);
    return val === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function persistTheme(theme: 'light' | 'dark'): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors
  }
}

export const DRAWING_STYLE_STORAGE_KEY = 'draftgrid.drawingStyle.v1';

export function loadSavedDrawingStyle(): 'sketch' | 'technical' {
  try {
    const val = localStorage.getItem(DRAWING_STYLE_STORAGE_KEY);
    return val === 'technical' ? 'technical' : 'sketch';
  } catch {
    return 'sketch';
  }
}

export function persistDrawingStyle(style: 'sketch' | 'technical'): void {
  try {
    localStorage.setItem(DRAWING_STYLE_STORAGE_KEY, style);
  } catch {
    // Ignore storage errors
  }
}
