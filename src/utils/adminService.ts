/**
 * Platform administration service: analytics event log, site settings,
 * feature toggles, and custom promoted starter templates.
 */
import type { ProjectSnapshotData } from './projectStorage';
import {
  PROJECT_TEMPLATES,
  type ProjectTemplateId,
} from '../data/projectTemplates';
import {
  buildThumbnailGeometry,
  computeProjectSiteAreaSqM,
  type ThumbnailGeometry,
} from './recentProjects';

export const ADMIN_EVENTS_KEY = 'draftgrid.admin.events.v1';
export const ADMIN_SETTINGS_KEY = 'draftgrid.admin.settings.v1';
export const ADMIN_CUSTOM_TEMPLATES_KEY = 'draftgrid.admin.customTemplates.v1';

const MAX_ACTIVITY_EVENTS = 200;

export type ExportFormatCode = 'PNG' | 'PDF' | 'DXF' | 'DAE' | 'OBJ' | 'MTL' | 'JSON';

export type ActivityEventType =
  | 'signup'
  | 'login'
  | 'project_created'
  | 'project_deleted'
  | 'export'
  | 'template_promoted'
  | 'user_updated'
  | 'settings_updated';

export interface ActivityEvent {
  id: string;
  type: ActivityEventType;
  actorName: string;
  actorEmail?: string;
  summary: string;
  detail?: string;
  exportFormat?: ExportFormatCode;
  timestamp: string;
}

export interface TemplateDisplayConfig {
  id: string;
  source: 'builtin' | 'custom';
  enabled: boolean;
  order: number;
}

export interface CustomStarterTemplate {
  id: string;
  name: string;
  subtitle: string;
  dimensionsLabel: string;
  description: string;
  promotedFromProjectId?: string;
  promotedBy: string;
  createdAt: string;
  siteAreaSqM: number;
  levelCount: number;
  thumbnail: ThumbnailGeometry;
  snapshot: ProjectSnapshotData;
}

export interface PlatformSettings {
  announcementEnabled: boolean;
  announcementText: string;
  allowGuestMode: boolean;
  defaultUnitSystem: 'metric' | 'imperial';
  maxUploadSizeMb: number;
  templateConfigs: TemplateDisplayConfig[];
}

export const BUILTIN_HOME_LABELS: Partial<
  Record<ProjectTemplateId, { displayTitle: string; tagLine: string }>
> = {
  'irregular-masterplan': {
    displayTitle: 'Irregular Corner Urban Plot',
    tagLine: 'Site Analysis, Setbacks & 60° Parking',
  },
  'commercial-corner': {
    displayTitle: 'Mixed-Use Building',
    tagLine: 'Bubble Diagram, Zoning & Tower Massing',
  },
  'residential-20x30': {
    displayTitle: 'Residential Villa Schematic',
    tagLine: 'Walls, Stairs, Openings & 3D Massing',
  },
  'riverfront-demo': {
    displayTitle: 'Riverfront Multi-Level Survey',
    tagLine: 'Calibrated Map, Site Stamps & Levels',
  },
};

function makeDefaultTemplateConfigs(): TemplateDisplayConfig[] {
  const preferredOrder: ProjectTemplateId[] = [
    'irregular-masterplan',
    'commercial-corner',
    'residential-20x30',
    'riverfront-demo',
    'bubble-program',
    'studio-apartment-sketch',
    'blank-canvas',
  ];
  const allIds = PROJECT_TEMPLATES.map((t) => t.id);
  const ordered = [
    ...preferredOrder.filter((id) => allIds.includes(id)),
    ...allIds.filter((id) => !preferredOrder.includes(id)),
  ];
  return ordered.map((id, idx) => ({
    id,
    source: 'builtin' as const,
    enabled: true,
    order: idx,
  }));
}

export function getDefaultPlatformSettings(): PlatformSettings {
  return {
    announcementEnabled: false,
    announcementText:
      'New: Irregular Site Polygons, Edge-Anchored Bubbles & 3D SketchUp Export now live!',
    allowGuestMode: true,
    defaultUnitSystem: 'metric',
    maxUploadSizeMb: 15,
    templateConfigs: makeDefaultTemplateConfigs(),
  };
}

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function seedActivityEvents(): ActivityEvent[] {
  const now = Date.now();
  const seeded: ActivityEvent[] = [
    {
      id: 'evt-seed-1',
      type: 'export',
      actorName: 'Elena Vance',
      actorEmail: 'admin@archstudio.com',
      summary: 'Exported 3D Collada (.dae) model',
      detail: 'Mixed-Use Corner Building',
      exportFormat: 'DAE',
      timestamp: new Date(now - 35 * 60_000).toISOString(),
    },
    {
      id: 'evt-seed-2',
      type: 'project_created',
      actorName: 'Maya Lin',
      actorEmail: 'maya.lin@eth-studio.edu',
      summary: 'Created project "Studio Apartment Study"',
      detail: 'Bubble diagram & schematic walls',
      timestamp: new Date(now - 3 * 3_600_000).toISOString(),
    },
    {
      id: 'evt-seed-3',
      type: 'export',
      actorName: 'Daniel Kalu',
      actorEmail: 'd.kalu@kaluurban.com',
      summary: 'Exported scaled presentation PDF',
      detail: 'Irregular Corner Urban Plot',
      exportFormat: 'PDF',
      timestamp: new Date(now - 8 * 3_600_000).toISOString(),
    },
    {
      id: 'evt-seed-4',
      type: 'export',
      actorName: 'Sora Takahashi',
      actorEmail: 'sora@atelier-north.jp',
      summary: 'Exported layered AutoCAD DXF',
      detail: 'Residential Villa Schematic',
      exportFormat: 'DXF',
      timestamp: new Date(now - 22 * 3_600_000).toISOString(),
    },
    {
      id: 'evt-seed-5',
      type: 'signup',
      actorName: 'Sora Takahashi',
      actorEmail: 'sora@atelier-north.jp',
      summary: 'New Architect account registered',
      detail: 'Atelier North Architects',
      timestamp: new Date(now - 8 * 86_400_000).toISOString(),
    },
    {
      id: 'evt-seed-6',
      type: 'export',
      actorName: 'Maya Lin',
      actorEmail: 'maya.lin@eth-studio.edu',
      summary: 'Exported high-DPI PNG sheet',
      detail: 'Cultural Center Bubble Study',
      exportFormat: 'PNG',
      timestamp: new Date(now - 30 * 3_600_000).toISOString(),
    },
  ];
  writeJson(ADMIN_EVENTS_KEY, seeded);
  return seeded;
}

export function listActivityEvents(): ActivityEvent[] {
  const existing = readJson<ActivityEvent[]>(ADMIN_EVENTS_KEY);
  if (!existing || !Array.isArray(existing) || existing.length === 0) {
    return seedActivityEvents();
  }
  return [...existing].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export function recordActivityEvent(
  event: Omit<ActivityEvent, 'id' | 'timestamp'>
): ActivityEvent[] {
  const current = listActivityEvents();
  const created: ActivityEvent = {
    ...event,
    id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
  };
  const next = [created, ...current].slice(0, MAX_ACTIVITY_EVENTS);
  writeJson(ADMIN_EVENTS_KEY, next);
  return next;
}

export function listCustomStarterTemplates(): CustomStarterTemplate[] {
  const stored = readJson<CustomStarterTemplate[]>(ADMIN_CUSTOM_TEMPLATES_KEY);
  if (!stored || !Array.isArray(stored)) return [];
  return stored.filter((t) => Boolean(t && typeof t.id === 'string' && t.snapshot));
}

function saveCustomStarterTemplates(list: CustomStarterTemplate[]): void {
  writeJson(ADMIN_CUSTOM_TEMPLATES_KEY, list);
}

/** Syncs templateConfigs so newly added built-in or custom templates always appear in order. */
function normalizeTemplateConfigs(
  rawConfigs: TemplateDisplayConfig[] | undefined,
  customTemplates: CustomStarterTemplate[]
): TemplateDisplayConfig[] {
  const defaults = makeDefaultTemplateConfigs();
  const existing = Array.isArray(rawConfigs) ? rawConfigs : [];
  const seen = new Set<string>();
  const validBuiltinIds = new Set<string>(PROJECT_TEMPLATES.map((t) => t.id));
  const validCustomIds = new Set<string>(customTemplates.map((t) => t.id));

  const merged: TemplateDisplayConfig[] = [];
  for (const cfg of existing) {
    if (!cfg || typeof cfg.id !== 'string' || seen.has(cfg.id)) continue;
    if (cfg.source === 'builtin' && validBuiltinIds.has(cfg.id)) {
      merged.push({ ...cfg, enabled: Boolean(cfg.enabled) });
      seen.add(cfg.id);
    } else if (cfg.source === 'custom' && validCustomIds.has(cfg.id)) {
      merged.push({ ...cfg, enabled: Boolean(cfg.enabled) });
      seen.add(cfg.id);
    }
  }

  for (const def of defaults) {
    if (!seen.has(def.id)) {
      merged.push(def);
      seen.add(def.id);
    }
  }

  for (const ct of customTemplates) {
    if (!seen.has(ct.id)) {
      merged.push({ id: ct.id, source: 'custom', enabled: true, order: merged.length });
      seen.add(ct.id);
    }
  }

  return merged.map((item, idx) => ({ ...item, order: idx }));
}

export function getPlatformSettings(): PlatformSettings {
  const defaults = getDefaultPlatformSettings();
  const stored = readJson<Partial<PlatformSettings>>(ADMIN_SETTINGS_KEY);
  const customTemplates = listCustomStarterTemplates();
  const maxUpload =
    typeof stored?.maxUploadSizeMb === 'number' && Number.isFinite(stored.maxUploadSizeMb)
      ? Math.max(1, Math.min(100, Math.round(stored.maxUploadSizeMb)))
      : defaults.maxUploadSizeMb;

  return {
    announcementEnabled: Boolean(stored?.announcementEnabled ?? defaults.announcementEnabled),
    announcementText:
      typeof stored?.announcementText === 'string'
        ? stored.announcementText.slice(0, 220)
        : defaults.announcementText,
    allowGuestMode:
      typeof stored?.allowGuestMode === 'boolean'
        ? stored.allowGuestMode
        : defaults.allowGuestMode,
    defaultUnitSystem:
      stored?.defaultUnitSystem === 'imperial' ? 'imperial' : 'metric',
    maxUploadSizeMb: maxUpload,
    templateConfigs: normalizeTemplateConfigs(stored?.templateConfigs, customTemplates),
  };
}

export function updatePlatformSettings(
  patch: Partial<PlatformSettings>
): PlatformSettings {
  const current = getPlatformSettings();
  const customTemplates = listCustomStarterTemplates();
  const next: PlatformSettings = {
    ...current,
    ...patch,
    announcementText:
      patch.announcementText !== undefined
        ? patch.announcementText.slice(0, 220)
        : current.announcementText,
    maxUploadSizeMb:
      patch.maxUploadSizeMb !== undefined
        ? Math.max(1, Math.min(100, Math.round(patch.maxUploadSizeMb)))
        : current.maxUploadSizeMb,
    templateConfigs: normalizeTemplateConfigs(
      patch.templateConfigs ?? current.templateConfigs,
      customTemplates
    ),
  };
  writeJson(ADMIN_SETTINGS_KEY, next);
  return next;
}

/** Promotes any user project snapshot into the public Home Page Starter Templates Gallery. */
export function promoteProjectToTemplate(params: {
  sourceProjectId: string;
  title: string;
  ownerName: string;
  promotedBy: string;
  snapshot: ProjectSnapshotData;
}): {
  template: CustomStarterTemplate;
  settings: PlatformSettings;
} {
  const { sourceProjectId, title, ownerName, promotedBy, snapshot } = params;
  const id = `custom-tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const siteAreaSqM = computeProjectSiteAreaSqM(snapshot.entities);
  const levelCount = Math.max(1, snapshot.levels.length);
  const cleanTitle = title.trim() || 'Promoted Studio Template';

  const template: CustomStarterTemplate = {
    id,
    name: cleanTitle,
    subtitle: `Curated from ${ownerName}`,
    dimensionsLabel:
      siteAreaSqM > 0
        ? `${siteAreaSqM.toLocaleString()} m² · ${levelCount}L`
        : `${levelCount} ${levelCount === 1 ? 'Level' : 'Levels'}`,
    description: `Community-featured architectural project promoted to the starter template gallery.`,
    promotedFromProjectId: sourceProjectId,
    promotedBy,
    createdAt: new Date().toISOString(),
    siteAreaSqM,
    levelCount,
    thumbnail: buildThumbnailGeometry(snapshot.entities),
    snapshot: {
      ...structuredClone(snapshot),
      projectTitle: cleanTitle,
    },
  };

  const existing = listCustomStarterTemplates();
  saveCustomStarterTemplates([template, ...existing]);

  const settings = getPlatformSettings();
  const nextConfigs: TemplateDisplayConfig[] = [
    { id: template.id, source: 'custom', enabled: true, order: 0 },
    ...settings.templateConfigs
      .filter((c) => c.id !== template.id)
      .map((c, idx) => ({ ...c, order: idx + 1 })),
  ];
  const updatedSettings = updatePlatformSettings({ templateConfigs: nextConfigs });

  recordActivityEvent({
    type: 'template_promoted',
    actorName: promotedBy,
    summary: `Promoted "${cleanTitle}" to Starter Templates`,
    detail: `Originally created by ${ownerName}`,
  });

  return { template, settings: updatedSettings };
}

export function deleteCustomStarterTemplate(id: string): PlatformSettings {
  const nextCustom = listCustomStarterTemplates().filter((t) => t.id !== id);
  saveCustomStarterTemplates(nextCustom);
  const current = getPlatformSettings();
  return updatePlatformSettings({
    templateConfigs: current.templateConfigs.filter((c) => c.id !== id),
  });
}

export function moveTemplateConfig(
  id: string,
  direction: 'up' | 'down'
): PlatformSettings {
  const settings = getPlatformSettings();
  const list = [...settings.templateConfigs];
  const idx = list.findIndex((c) => c.id === id);
  if (idx === -1) return settings;
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= list.length) return settings;
  [list[idx], list[swapIdx]] = [list[swapIdx], list[idx]];
  return updatePlatformSettings({
    templateConfigs: list.map((c, i) => ({ ...c, order: i })),
  });
}

export function toggleTemplateConfig(id: string, enabled: boolean): PlatformSettings {
  const settings = getPlatformSettings();
  return updatePlatformSettings({
    templateConfigs: settings.templateConfigs.map((c) =>
      c.id === id ? { ...c, enabled } : c
    ),
  });
}

/** Formats area according to the platform default unit system (metric m² or imperial ft²). */
export function formatSiteArea(
  areaSqM: number,
  unitSystem: 'metric' | 'imperial'
): string {
  if (areaSqM <= 0) return 'No site boundary';
  if (unitSystem === 'imperial') {
    const sqFt = Math.round(areaSqM * 10.7639);
    return `${sqFt.toLocaleString()} ft²`;
  }
  return `${Math.round(areaSqM).toLocaleString()} m²`;
}

/** Computes approximate real browser localStorage consumption by category. */
export function estimateStorageUsageBytes(): {
  totalBytes: number;
  quotaEstimateBytes: number;
  breakdown: Array<{ label: string; bytes: number }>;
} {
  let projectsBytes = 0;
  let usersBytes = 0;
  let templatesBytes = 0;
  let eventsBytes = 0;
  let otherBytes = 0;

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      const val = localStorage.getItem(key) ?? '';
      const size = (key.length + val.length) * 2;
      if (key.includes('recentProjects') || key.includes('autosave')) {
        projectsBytes += size;
      } else if (key.includes('auth')) {
        usersBytes += size;
      } else if (key.includes('customTemplates')) {
        templatesBytes += size;
      } else if (key.includes('events')) {
        eventsBytes += size;
      } else {
        otherBytes += size;
      }
    }
  } catch {
    // Ignore storage inspection failures
  }

  const totalBytes =
    projectsBytes + usersBytes + templatesBytes + eventsBytes + otherBytes;
  return {
    totalBytes,
    quotaEstimateBytes: 5 * 1024 * 1024,
    breakdown: [
      { label: 'Projects & Autosave', bytes: projectsBytes },
      { label: 'Templates', bytes: templatesBytes },
      { label: 'Users & Sessions', bytes: usersBytes },
      { label: 'Event Log', bytes: eventsBytes },
      { label: 'Preferences', bytes: otherBytes },
    ],
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
