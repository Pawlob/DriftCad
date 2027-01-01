import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { PROJECT_TEMPLATES } from '../data/projectTemplates';
import { serializeProjectFile } from './projectStorage';
import {
  buildThumbnailGeometry,
  computeProjectSiteAreaSqM,
  deleteRecentProject,
  duplicateRecentProject,
  formatRelativeTime,
  getRecentProjectSnapshot,
  listRecentProjects,
  renameRecentProject,
  saveRecentProject,
} from './recentProjects';

const memoryStorage = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => memoryStorage.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memoryStorage.set(k, v);
    },
    removeItem: (k: string) => {
      memoryStorage.delete(k);
    },
    clear: () => memoryStorage.clear(),
  },
});

describe('Recent Projects Hub (localStorage)', () => {
  beforeEach(() => {
    memoryStorage.clear();
  });

  it('computes site area and builds declarative thumbnail geometry for starter templates', () => {
    const irregular = PROJECT_TEMPLATES.find((t) => t.id === 'irregular-masterplan');
    assert.ok(irregular);
    const built = irregular.build();
    const area = computeProjectSiteAreaSqM(built.entities);
    assert.ok(area > 1000 && area < 2000, `Expected irregular site area ~1456 m², got ${area}`);

    const thumb = buildThumbnailGeometry(built.entities);
    assert.equal(thumb.entityCount, built.entities.length);
    assert.ok(thumb.shapes.length > 5, 'Expected multiple vector shapes in template thumbnail');
  });

  it('saves, renames, duplicates, retrieves, and deletes recent projects in localStorage', () => {
    const tpl = PROJECT_TEMPLATES.find((t) => t.id === 'commercial-corner');
    assert.ok(tpl);
    const built = tpl.build();
    const snap = serializeProjectFile({
      projectTitle: built.projectTitle,
      pixelsPerMeter: built.pixelsPerMeter,
      levels: built.levels,
      activeLevelId: built.levels[0].id,
      structuralGrid: built.structuralGrid,
      layers: built.layers,
      baseMap: built.baseMap,
      entities: built.entities,
    });

    const saved = saveRecentProject('proj-1', snap);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].projectTitle, built.projectTitle);
    assert.equal(saved[0].levelCount, built.levels.length);

    const renamed = renameRecentProject('proj-1', 'Harbor Mixed-Use Study');
    assert.equal(renamed[0].projectTitle, 'Harbor Mixed-Use Study');
    assert.equal(getRecentProjectSnapshot('proj-1')?.projectTitle, 'Harbor Mixed-Use Study');

    const dup = duplicateRecentProject('proj-1');
    assert.ok(dup.created);
    assert.equal(dup.list.length, 2);
    assert.equal(dup.created.projectTitle, 'Harbor Mixed-Use Study (Copy)');

    const afterDelete = deleteRecentProject('proj-1');
    assert.equal(afterDelete.length, 1);
    assert.equal(listRecentProjects()[0].id, dup.created.id);
  });

  it('formats relative timestamps concisely', () => {
    const now = Date.parse('2027-01-01T12:00:00Z');
    assert.equal(formatRelativeTime('2027-01-01T11:59:40Z', now), 'Just now');
    assert.equal(formatRelativeTime('2027-01-01T11:52:00Z', now), '8m ago');
    assert.equal(formatRelativeTime('2027-01-01T09:00:00Z', now), '3h ago');
    assert.equal(formatRelativeTime('2026-12-29T12:00:00Z', now), '3d ago');
  });
});
