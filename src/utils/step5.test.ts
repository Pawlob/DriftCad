import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PROJECT_TEMPLATES } from '../data/projectTemplates';
import { INITIAL_ENTITIES, INITIAL_LAYERS, INITIAL_LEVELS } from '../data/seedProject';
import { parseProjectFile, serializeProjectFile } from './projectStorage';
import {
  computeSunVectorFromSiteStamps,
  formatHourLabel,
  measurePathMetrics,
} from './sunMath';

describe('Step 5: Project Persistence (.archflow)', () => {
  it('round-trips a multi-level project snapshot cleanly', () => {
    const snap = serializeProjectFile({
      projectTitle: 'Civic Pavilion Test',
      pixelsPerMeter: 18.5,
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

    const parsed = parseProjectFile(JSON.stringify(snap));
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.data.format, 'draftgrid-archflow');
    assert.equal(parsed.data.projectTitle, 'Civic Pavilion Test');
    assert.equal(parsed.data.pixelsPerMeter, 18.5);
    assert.equal(parsed.data.levels.length, INITIAL_LEVELS.length);
    assert.equal(parsed.data.entities.length, INITIAL_ENTITIES.length);
  });

  it('rejects invalid JSON or malformed project payloads gracefully', () => {
    assert.equal(parseProjectFile('{bad json').ok, false);
    assert.equal(parseProjectFile(JSON.stringify({ hello: 'world' })).ok, false);
    assert.equal(
      parseProjectFile(
        JSON.stringify({ entities: [], levels: [{ id: 'l0' }], pixelsPerMeter: -5 })
      ).ok,
      false
    );
  });

  it('falls back to first valid level when activeLevelId is missing', () => {
    const snap = serializeProjectFile({
      projectTitle: 'Fallback Test',
      pixelsPerMeter: 20,
      levels: INITIAL_LEVELS,
      activeLevelId: 'missing-level',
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
    const parsed = parseProjectFile(JSON.stringify(snap));
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.data.activeLevelId, INITIAL_LEVELS[0].id);
    }
  });
});

describe('Step 5: Quick-Start Project Templates', () => {
  it('provides 7 valid starter templates that serialize and parse cleanly', () => {
    assert.equal(PROJECT_TEMPLATES.length, 7);
    for (const tpl of PROJECT_TEMPLATES) {
      const built = tpl.build();
      assert.ok(built.projectTitle.length > 0, `${tpl.id} title missing`);
      assert.ok(built.pixelsPerMeter > 0, `${tpl.id} invalid ppm`);
      assert.ok(built.levels.length >= 1, `${tpl.id} needs >= 1 level`);
      assert.ok(built.layers.length >= 1, `${tpl.id} needs layers`);

      const snap = serializeProjectFile({
        ...built,
        activeLevelId: built.levels[0].id,
      });
      const parsed = parseProjectFile(JSON.stringify(snap));
      assert.equal(parsed.ok, true, `${tpl.id} failed round-trip parse`);
    }
  });
});

describe('Step 5: Sun Path Math & Quick Measure Ruler', () => {
  it('shifts solar azimuth with North Arrow rotation and peak elevation by season', () => {
    const summer = computeSunVectorFromSiteStamps(
      [
        {
          id: 'n1',
          type: 'stamp',
          layerId: 'site-analysis',
          levelId: 'level-0',
          label: 'North',
          locked: false,
          stampKind: 'north-arrow',
          x: 0,
          y: 0,
          rotationDeg: 0,
          scale: 1,
          style: { fill: '#111', stroke: '#111', strokeWidth: 1, opacity: 1 },
          metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
        },
        {
          id: 's1',
          type: 'stamp',
          layerId: 'site-analysis',
          levelId: 'level-0',
          label: 'Sun',
          locked: false,
          stampKind: 'sun-path',
          seasonPreset: 'summer',
          x: 0,
          y: 0,
          rotationDeg: 0,
          scale: 1,
          style: { fill: '#f59e0b', stroke: '#b45309', strokeWidth: 1, opacity: 1 },
          metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
        },
      ],
      12.75
    );

    const winterRotated = computeSunVectorFromSiteStamps(
      [
        {
          id: 'n2',
          type: 'stamp',
          layerId: 'site-analysis',
          levelId: 'level-0',
          label: 'North',
          locked: false,
          stampKind: 'north-arrow',
          x: 0,
          y: 0,
          rotationDeg: 45,
          scale: 1,
          style: { fill: '#111', stroke: '#111', strokeWidth: 1, opacity: 1 },
          metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
        },
        {
          id: 's2',
          type: 'stamp',
          layerId: 'site-analysis',
          levelId: 'level-0',
          label: 'Sun',
          locked: false,
          stampKind: 'sun-path',
          seasonPreset: 'winter',
          x: 0,
          y: 0,
          rotationDeg: 0,
          scale: 1,
          style: { fill: '#f59e0b', stroke: '#b45309', strokeWidth: 1, opacity: 1 },
          metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
        },
      ],
      12.0
    );

    assert.ok(summer.elevationDeg > winterRotated.elevationDeg + 20);
    assert.ok(summer.position[1] > winterRotated.position[1]);
    assert.equal(winterRotated.northRotationDeg, 45);
    assert.equal(winterRotated.season, 'winter');
  });

  it('formats hours cleanly and measures polyline distance and closed area', () => {
    assert.equal(formatHourLabel(14.5), '14:30');
    assert.equal(formatHourLabel(9), '09:00');

    const lineOnly = measurePathMetrics([
      { x: 0, y: 0 },
      { x: 3, y: 4 },
    ]);
    assert.equal(lineOnly.totalLengthM, 5);
    assert.deepEqual(lineOnly.segmentLengthsM, [5]);
    assert.equal(lineOnly.closedAreaSqM, null);

    const rect = measurePathMetrics([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 6 },
      { x: 0, y: 6 },
    ]);
    assert.equal(rect.totalLengthM, 26);
    assert.equal(rect.closedAreaSqM, 60);
  });
});
