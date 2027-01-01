import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { LevelConfig, WallEntity, ZoneEntity } from '../types/cad';
import {
  sortEntitiesForCanvas,
  sortEntitiesForSheet,
  withFreshMetrics,
} from './geometry';
import { buildSketchUp3dModel } from './sketchup3dExporter';
import {
  buildWallOutlinePolygon,
  calculateFeasibilitySummary,
  computeSetbackPolygon,
  findNearestWallSnap,
  snapPointToStructuralGrid,
  syncAllOpenings,
} from './metrics';

const LEVELS: LevelConfig[] = [
  { id: 'level-0', name: 'Ground', shortName: 'Ground', elevationM: 0, floorHeightM: 4, isGround: true },
  { id: 'level-1', name: 'Level 01', shortName: 'L01', elevationM: 4, floorHeightM: 3.6 },
];

describe('Step 3 Architectural Metrics & Geometry', () => {
  it('computes site coverage, footprint, GFA, FAR, and program variance', () => {
    const site: ZoneEntity = withFreshMetrics({
      id: 'site-1',
      type: 'zone',
      layerId: 'site-analysis',
      levelId: 'level-0',
      label: 'Site Boundary',
      locked: false,
      isSiteBoundary: true,
      points: [
        { x: 0, y: 0 },
        { x: 40, y: 0 },
        { x: 40, y: 25 },
        { x: 0, y: 25 },
      ],
      style: { fill: 'transparent', stroke: '#0f172a', strokeWidth: 2, opacity: 1 },
      metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
    });

    const groundZone: ZoneEntity = withFreshMetrics({
      id: 'z-g',
      type: 'zone',
      layerId: 'zoning',
      levelId: 'level-0',
      label: 'Retail',
      locked: false,
      zoneCategory: 'public',
      targetAreaSqM: 400,
      points: [
        { x: 0, y: 0 },
        { x: 25, y: 0 },
        { x: 25, y: 20 },
        { x: 0, y: 20 },
      ],
      style: { fill: '#dbeafe', stroke: '#1d4ed8', strokeWidth: 2, opacity: 0.5 },
      metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
    });

    const l1Zone: ZoneEntity = withFreshMetrics({
      id: 'z-1',
      type: 'zone',
      layerId: 'zoning',
      levelId: 'level-1',
      label: 'Offices',
      locked: false,
      zoneCategory: 'private',
      targetAreaSqM: 300,
      points: [
        { x: 0, y: 0 },
        { x: 30, y: 0 },
        { x: 30, y: 10 },
        { x: 0, y: 10 },
      ],
      style: { fill: '#ede9fe', stroke: '#6d28d9', strokeWidth: 2, opacity: 0.5 },
      metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
    });

    const greenZone: ZoneEntity = withFreshMetrics({
      id: 'z-green',
      type: 'zone',
      layerId: 'zoning',
      levelId: 'level-0',
      label: 'Plaza',
      locked: false,
      zoneCategory: 'green',
      points: [
        { x: 25, y: 0 },
        { x: 35, y: 0 },
        { x: 35, y: 10 },
        { x: 25, y: 10 },
      ],
      style: { fill: '#dcfce7', stroke: '#15803d', strokeWidth: 2, opacity: 0.5 },
      metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
    });

    const buildableFloor: ZoneEntity = withFreshMetrics({
      id: 'zone-buildable',
      type: 'zone',
      layerId: 'zoning',
      levelId: 'level-0',
      label: 'Buildable Envelope',
      locked: false,
      isSiteBoundary: false,
      isBuildableEnvelope: true,
      zoneCategory: 'public',
      points: [
        { x: 2, y: 2 },
        { x: 38, y: 2 },
        { x: 38, y: 23 },
        { x: 2, y: 23 },
      ],
      style: { fill: '#e7f0e8', stroke: '#15803d', strokeWidth: 2, opacity: 0.45, dashed: true },
      metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
    });

    const summary = calculateFeasibilitySummary(
      [site, buildableFloor, groundZone, l1Zone, greenZone],
      LEVELS
    );

    assert.equal(summary.siteAreaSqM, 1000);
    assert.equal(summary.buildableAreaSqM, 756);
    assert.equal(summary.buildingFootprintSqM, 500); // excludes green space and buildable site floor
    assert.equal(summary.siteCoveragePct, 50);
    assert.equal(summary.totalGfaSqM, 800);
    assert.equal(summary.far, 0.8);
    assert.equal(summary.scheduleRows.length, 3);
    assert.equal(summary.scheduleRows[0].variancePct, 25);
    assert.equal(summary.scheduleRows[1].variancePct, 0);

    // Stacking keeps site boundary at bottom, buildable site floor directly above it, and building zones on top
    assert.deepEqual(
      sortEntitiesForCanvas([groundZone, buildableFloor, site]).map((e) => e.id),
      ['site-1', 'zone-buildable', 'z-g']
    );
    assert.deepEqual(
      sortEntitiesForSheet([groundZone, buildableFloor, site]).map((e) => e.id),
      ['site-1', 'zone-buildable', 'z-g']
    );

    // 3D model exports the buildable envelope as an opaque site floor slab underneath ground slabs/zones
    const model = buildSketchUp3dModel({
      entities: [site, buildableFloor, groundZone],
      levels: LEVELS,
      defaultFloorHeightM: 3.6,
      wallExtrusionHeightM: 3.2,
    });
    const siteFloorGroup = model.groups.find((g) =>
      g.name.startsWith('Slab_Site_Floor_')
    );
    assert.ok(siteFloorGroup);
    assert.equal(siteFloorGroup.colorHex, buildableFloor.style.fill);
    assert.equal(
      model.groups.some((g) => /Zone_Buildable/i.test(g.name)),
      false
    );
  });

  it('insets rectangular site boundary accurately with front/rear/left/right setbacks', () => {
    const boundary = [
      { x: 10, y: 6 },
      { x: 50, y: 6 },
      { x: 50, y: 31 },
      { x: 10, y: 31 },
    ];
    const res = computeSetbackPolygon(boundary, {
      front: 4,
      rear: 3,
      left: 3,
      right: 5,
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      // Width = 40 - 3 - 5 = 32, Depth = 25 - 4 - 3 = 18 -> 576 m²
      assert.equal(res.areaSqM, 576);
      assert.deepEqual(res.points[0], { x: 13, y: 9 });
      assert.deepEqual(res.points[2], { x: 45, y: 27 });
    }
  });

  it('snaps points to the structural column grid when enabled and snap is on', () => {
    const grid = {
      enabled: true,
      snapEnabled: true,
      spacingXM: 6,
      spacingYM: 6,
      originX: 12,
      originY: 9,
      cols: 6,
      rows: 4,
    };
    const snapped = snapPointToStructuralGrid({ x: 19.4, y: 14.2 }, grid);
    assert.deepEqual(snapped, { x: 18, y: 15 });

    const unsnapped = snapPointToStructuralGrid(
      { x: 19.4, y: 14.2 },
      { ...grid, snapEnabled: false }
    );
    assert.deepEqual(unsnapped, { x: 19.4, y: 14.2 });
  });

  it('builds a closed mitered double-line wall polygon with double vertex count', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 6 },
    ];
    const outline = buildWallOutlinePolygon(pts, 0.2);
    assert.equal(outline.length, 6);
    // Start left normal offset should be +0.1 on Y
    assert.ok(Math.abs(outline[0].y - 0.1) < 1e-6);
    // Start right normal offset (reversed tail) should be -0.1 on Y
    assert.ok(Math.abs(outline[outline.length - 1].y + 0.1) < 1e-6);
  });

  it('snaps and syncs door/window openings onto parent wall centerlines', () => {
    const wall: WallEntity = withFreshMetrics({
      id: 'w1',
      type: 'wall',
      layerId: 'schematic',
      levelId: 'level-1',
      label: 'North Wall',
      locked: false,
      thicknessM: 0.2,
      wallHeightM: 3.6,
      points: [
        { x: 10, y: 10 },
        { x: 20, y: 10 },
      ],
      style: { fill: '#cbd5e1', stroke: '#1e293b', strokeWidth: 1.5, opacity: 1 },
      metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
    });

    const snap = findNearestWallSnap({ x: 14.5, y: 10.6 }, [wall], 1.5);
    assert.ok(snap !== null);
    assert.equal(snap.wall.id, 'w1');
    assert.equal(snap.x, 14.5);
    assert.equal(snap.y, 10);
    assert.equal(snap.offsetM, 4.5);
    assert.equal(snap.rotationDeg, 0);

    const movedWall: WallEntity = {
      ...wall,
      points: [
        { x: 10, y: 14 },
        { x: 20, y: 14 },
      ],
    };
    const synced = syncAllOpenings([
      movedWall,
      {
        id: 'o1',
        type: 'opening',
        layerId: 'schematic',
        levelId: 'level-1',
        label: 'Door',
        locked: false,
        openingKind: 'swing-door',
        wallId: 'w1',
        offsetM: 4.5,
        widthM: 1.0,
        x: 14.5,
        y: 10,
        rotationDeg: 0,
        style: { fill: '#fff', stroke: '#0f172a', strokeWidth: 1.5, opacity: 1 },
        metrics: { areaSqM: 0, lengthM: 1, widthM: 1, heightM: 0 },
      },
    ]);
    const opening = synced[1];
    assert.equal(opening.type, 'opening');
    if (opening.type === 'opening') {
      assert.equal(opening.y, 14);
      assert.equal(opening.x, 14.5);
    }
  });
});
