import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { INITIAL_ENTITIES, INITIAL_LAYERS, INITIAL_LEVELS } from '../data/seedProject';
import {
  buildProjectRecord,
  createBundleBackup,
  createEmptyDbIndex,
  makeProjectFileName,
  parseBundleBackup,
  parseDbIndex,
  removeDbIndexRecord,
  sanitizeProjectSlug,
  serializeDbIndex,
  upsertDbIndexRecord,
} from './localFolderDb';
import { serializeProjectFile } from './projectStorage';

describe('Local Folder Database helpers', () => {
  it('sanitizes project titles into safe .archflow filenames', () => {
    assert.equal(sanitizeProjectSlug('Studio Apartment Study!'), 'studio-apartment-study');
    assert.equal(sanitizeProjectSlug('   '), 'untitled-project');
    const name = makeProjectFileName('Villa Plot 20x30', 'villa-abc123');
    assert.equal(name, 'villa-plot-20x30-abc123.archflow');
  });

  it('upserts, sorts newest-first, removes, and round-trips index.json', () => {
    const baseSnap = serializeProjectFile({
      projectTitle: 'House A',
      pixelsPerMeter: 20,
      levels: INITIAL_LEVELS,
      activeLevelId: INITIAL_LEVELS[0].id,
      structuralGrid: {
        enabled: true,
        snapEnabled: true,
        spacingXM: 6,
        spacingYM: 6,
        originX: 0,
        originY: 0,
        cols: 6,
        rows: 4,
      },
      layers: INITIAL_LAYERS,
      baseMap: null,
      entities: INITIAL_ENTITIES,
    });

    const older = buildProjectRecord('a', 'house-a.archflow', {
      ...baseSnap,
      savedAt: '2026-01-01T10:00:00.000Z',
    });
    const newer = buildProjectRecord('b', 'house-b.archflow', {
      ...baseSnap,
      projectTitle: 'House B',
      savedAt: '2026-06-15T12:00:00.000Z',
    });

    let index = createEmptyDbIndex();
    index = upsertDbIndexRecord(index, older);
    index = upsertDbIndexRecord(index, newer);
    assert.equal(index.projects.length, 2);
    assert.equal(index.projects[0].id, 'b');

    const parsed = parseDbIndex(serializeDbIndex(index));
    assert.ok(parsed);
    assert.equal(parsed.projects.length, 2);
    assert.equal(parsed.projects[0].projectTitle, 'House B');

    const removed = removeDbIndexRecord(parsed, 'b');
    assert.equal(removed.projects.length, 1);
    assert.equal(removed.projects[0].id, 'a');
  });

  it('rejects corrupt index JSON cleanly', () => {
    assert.equal(parseDbIndex('not json'), null);
    assert.equal(parseDbIndex('{}'), null);
  });

  it('round-trips a full local database backup bundle', () => {
    const snap = serializeProjectFile({
      projectTitle: 'Corner Site',
      pixelsPerMeter: 18,
      levels: INITIAL_LEVELS,
      activeLevelId: INITIAL_LEVELS[0].id,
      structuralGrid: {
        enabled: false,
        snapEnabled: true,
        spacingXM: 6,
        spacingYM: 6,
        originX: 0,
        originY: 0,
        cols: 5,
        rows: 4,
      },
      layers: INITIAL_LAYERS,
      baseMap: null,
      entities: [],
    });
    const rec = buildProjectRecord('c1', 'corner-site-c1.archflow', snap);
    const backup = createBundleBackup([{ record: rec, snapshot: snap }]);
    const restored = parseBundleBackup(JSON.stringify(backup));
    assert.equal(restored.ok, true);
    if (!restored.ok) return;
    assert.equal(restored.entries.length, 1);
    assert.equal(restored.entries[0].record.projectTitle, 'Corner Site');
    assert.equal(restored.entries[0].snapshot.pixelsPerMeter, 18);
  });
});
