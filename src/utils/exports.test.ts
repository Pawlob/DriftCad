import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { INITIAL_ENTITIES, INITIAL_LEVELS, INITIAL_STRUCTURAL_GRID } from '../data/seedProject';
import { generateDxfString } from './dxfExporter';
import {
  CAD_LAYERS,
  buildSheetLegend,
  computeSceneBoundsMeters,
  computeSheetScaleDenominator,
  getNorthArrowRotationDeg,
  getOrientedPaperMm,
  pickScaleBarMeters,
  shouldIncludeEntityOnSheet,
  DEFAULT_SHEET_LAYER_FLAGS,
} from './exportTypes';
import {
  buildSketchUp3dModel,
  generateColladaDae,
  generateObjAndMtl,
} from './sketchup3dExporter';

describe('exportTypes helpers', () => {
  it('returns landscape and portrait dimensions properly', () => {
    const land = getOrientedPaperMm('A3', 'landscape');
    const port = getOrientedPaperMm('A3', 'portrait');
    assert.equal(land.widthMm, 420);
    assert.equal(land.heightMm, 297);
    assert.equal(port.widthMm, 297);
    assert.equal(port.heightMm, 420);
  });

  it('picks a standard architectural scale that fits scene bounds', () => {
    // 60m x 40m on ~330mm x 270mm drawing area => needs >= 60000 / (330*0.9) = 202 -> 1:250
    const denom = computeSheetScaleDenominator(60, 40, 330, 270, 0.9);
    assert.equal(denom, 250);
  });

  it('picks clean graphic scale bar meters', () => {
    assert.equal(pickScaleBarMeters(100, 50), 5);
    assert.equal(pickScaleBarMeters(200, 50), 10);
    assert.equal(pickScaleBarMeters(500, 50), 25);
  });

  it('reads north arrow rotation from placed site analysis stamp', () => {
    const rot = getNorthArrowRotationDeg(INITIAL_ENTITIES);
    const stamp = INITIAL_ENTITIES.find(
      (e) => e.type === 'stamp' && e.stampKind === 'north-arrow'
    );
    assert.equal(rot, stamp && stamp.type === 'stamp' ? stamp.rotationDeg : 0);
  });

  it('filters entities by layer flags and keeps site boundary visible on upper levels', () => {
    const boundary = INITIAL_ENTITIES.find(
      (e) => e.type === 'zone' && e.isSiteBoundary
    );
    assert.ok(boundary, 'Seed project should include site boundary');
    assert.equal(
      shouldIncludeEntityOnSheet(
        boundary,
        { ...DEFAULT_SHEET_LAYER_FLAGS, siteAnalysis: false },
        'level-1'
      ),
      true
    );

    const bubble = INITIAL_ENTITIES.find((e) => e.type === 'bubble');
    assert.ok(bubble, 'Seed project should include bubbles');
    assert.equal(
      shouldIncludeEntityOnSheet(
        bubble,
        { ...DEFAULT_SHEET_LAYER_FLAGS, bubbleDiagram: false },
        bubble.levelId
      ),
      false
    );
  });

  it('builds legend excluding site boundary', () => {
    const legend = buildSheetLegend(INITIAL_ENTITIES);
    assert.ok(legend.length > 0);
    assert.equal(
      legend.some((item) => item.label === 'Site Boundary'),
      false
    );
  });

  it('includes grouped site elements in legend with formatted units', () => {
    const base = {
      levelId: 'level-ground',
      layerId: 'site-analysis' as const,
      locked: false,
      rotationDeg: 0,
      style: { fill: '#bbf7d0', stroke: '#15803d', opacity: 1, strokeWidth: 1 },
      metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
    };
    const entities = [
      ...INITIAL_ENTITIES,
      {
        ...base,
        id: 't1',
        type: 'stamp' as const,
        stampKind: 'tree-existing' as const,
        label: 'Tree',
        x: 5,
        y: 5,
        scale: 1,
      },
      {
        ...base,
        id: 't2',
        type: 'stamp' as const,
        stampKind: 'tree-existing' as const,
        label: 'Tree',
        x: 9,
        y: 5,
        scale: 1,
      },
      {
        ...base,
        id: 'na',
        type: 'stamp' as const,
        stampKind: 'north-arrow' as const,
        label: 'North',
        x: 2,
        y: 2,
        scale: 1,
      },
      {
        ...base,
        id: 'p1',
        type: 'path' as const,
        pathKind: 'vehicular' as const,
        label: 'Driveway',
        points: [
          { x: 0, y: 0 },
          { x: 15, y: 0 },
        ],
        widthM: 6,
        metrics: { areaSqM: 90, lengthM: 15, widthM: 6, heightM: 0 },
      },
      {
        ...base,
        id: 'pk1',
        type: 'parking' as const,
        label: 'Parking',
        points: [
          { x: 0, y: 0 },
          { x: 20, y: 0 },
        ] as [{ x: number; y: number }, { x: number; y: number }],
        stallWidthM: 2.5,
        stallLengthM: 5,
        angleDeg: 90 as const,
        side: 'left' as const,
        stallCount: 8,
        metrics: { areaSqM: 100, lengthM: 20, widthM: 5, heightM: 0 },
      },
      {
        ...base,
        id: 'c1',
        type: 'contour' as const,
        label: '102m',
        elevationM: 102,
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 2 },
        ],
        smoothed: true,
        isIndex: true,
      },
    ];
    const legend = buildSheetLegend(entities);
    const treeItem = legend.find((i) => i.label === 'Existing Tree');
    assert.ok(treeItem);
    assert.equal(treeItem.section, 'site');
    assert.equal(treeItem.valueText, '×2');
    assert.equal(
      legend.some((i) => i.label === 'North Arrow'),
      false
    );
    assert.equal(legend.find((i) => i.label === 'Vehicular Road')?.valueText, '15 m');
    assert.equal(legend.find((i) => i.label === 'Parking Bays')?.valueText, '8 stalls');
    assert.equal(legend.find((i) => i.label === 'Contour Lines')?.valueText, '1 line');

    // On Site Analysis legend, omit counts, lengths, and areas for site elements
    const siteOnlyLegend = buildSheetLegend(entities, { hideSiteQuantities: true });
    for (const item of siteOnlyLegend.filter((i) => i.section === 'site')) {
      assert.equal(item.valueText, '', `Expected empty valueText for ${item.label}`);
    }
    // Site analysis stamps excluded when siteAnalysis flag is false (e.g. Bubble/Zoning & Schematic)
    const treeStamp = entities.find((e) => e.id === 't1')!;
    assert.equal(
      shouldIncludeEntityOnSheet(
        treeStamp,
        { ...DEFAULT_SHEET_LAYER_FLAGS, siteAnalysis: false },
        treeStamp.levelId
      ),
      false
    );

    // Parking bays on schematic or zoning layers show on both Bubble & Zoning and Schematic sheets, and stay hidden on Site Analysis sheets
    const baseParking = entities.find((e) => e.type === 'parking')!;
    for (const layerId of ['zoning', 'schematic'] as const) {
      const parkingBay = { ...baseParking, layerId };
      assert.equal(
        shouldIncludeEntityOnSheet(
          parkingBay,
          { ...DEFAULT_SHEET_LAYER_FLAGS, siteAnalysis: false, schematic: false, zoning: true, bubbleDiagram: true },
          parkingBay.levelId
        ),
        true
      );
      assert.equal(
        shouldIncludeEntityOnSheet(
          parkingBay,
          { ...DEFAULT_SHEET_LAYER_FLAGS, siteAnalysis: false, bubbleDiagram: false, zoning: true, schematic: true },
          parkingBay.levelId
        ),
        true
      );
      assert.equal(
        shouldIncludeEntityOnSheet(
          parkingBay,
          { ...DEFAULT_SHEET_LAYER_FLAGS, siteAnalysis: true, bubbleDiagram: false, schematic: false, zoning: true },
          parkingBay.levelId
        ),
        false
      );
    }
  });

  it('preserves sketch stamp metadata and groups custom PNG stamps by label in legends', () => {
    const base = {
      layerId: 'site-analysis' as const,
      levelId: 'level-0',
      locked: false,
      style: { fill: '#f1f5f9', stroke: '#334155', strokeWidth: 1.5, opacity: 0.9 },
      metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
    };
    const legend = buildSheetLegend([
      {
        ...base,
        id: 'sun-1',
        type: 'stamp',
        label: 'Summer Sun',
        stampKind: 'sun-path',
        seasonPreset: 'winter',
        x: 5,
        y: 5,
        rotationDeg: 0,
        scale: 1,
      },
      {
        ...base,
        id: 'cs-1',
        type: 'stamp',
        label: 'Fountain',
        stampKind: 'custom-image',
        customStampId: 'cstamp-fountain',
        customImageSrc: 'data:image/png;base64,AAA',
        customImageAspect: 1.5,
        x: 10,
        y: 10,
        rotationDeg: 0,
        scale: 1.2,
      },
      {
        ...base,
        id: 'cs-2',
        type: 'stamp',
        label: 'Fountain',
        stampKind: 'custom-image',
        customStampId: 'cstamp-fountain',
        customImageSrc: 'data:image/png;base64,AAA',
        customImageAspect: 1.5,
        x: 14,
        y: 10,
        rotationDeg: 0,
        scale: 1.2,
      },
      {
        ...base,
        id: 'cs-3',
        type: 'stamp',
        label: 'Sculpture',
        stampKind: 'custom-image',
        customStampId: 'cstamp-sculpture',
        customImageSrc: 'data:image/png;base64,BBB',
        customImageAspect: 0.8,
        x: 20,
        y: 10,
        rotationDeg: 0,
        scale: 1,
      },
    ]);

    const sunItem = legend.find((i) => i.stampKind === 'sun-path');
    assert.ok(sunItem);
    assert.equal(sunItem.seasonPreset, 'winter');

    const fountainItem = legend.find((i) => i.label === 'Fountain');
    assert.ok(fountainItem);
    assert.equal(fountainItem.stampKind, 'custom-image');
    assert.equal(fountainItem.count, 2);
    assert.equal(fountainItem.valueText, '×2');
    assert.equal(fountainItem.customImageSrc, 'data:image/png;base64,AAA');
    assert.equal(fountainItem.customImageAspect, 1.5);

    const sculptureItem = legend.find((i) => i.label === 'Sculpture');
    assert.ok(sculptureItem);
    assert.equal(sculptureItem.count, 1);
    assert.equal(sculptureItem.customImageSrc, 'data:image/png;base64,BBB');
  });

  it('computes non-empty scene bounds in meters', () => {
    const bounds = computeSceneBoundsMeters(INITIAL_ENTITIES, null);
    assert.ok(bounds.widthM > 10);
    assert.ok(bounds.heightM > 10);
  });
});

describe('dxfExporter', () => {
  it('generates valid ASCII AC1015 DXF with metric meters ($INSUNITS 6) and all CAD layers', () => {
    const dxf = generateDxfString({
      entities: INITIAL_ENTITIES,
      structuralGrid: INITIAL_STRUCTURAL_GRID,
      levelId: 'all',
      includeGrid: true,
      includeText: true,
      projectTitle: 'Harbor Pavilion',
    });

    assert.ok(dxf.includes('$ACADVER\n1\nAC1015'));
    assert.ok(dxf.includes('$INSUNITS\n70\n6'));
    for (const layerName of Object.values(CAD_LAYERS)) {
      assert.ok(dxf.includes(`LAYER\n2\n${layerName}`), `Missing DXF layer ${layerName}`);
    }
    assert.ok(dxf.includes('LWPOLYLINE'));
    assert.ok(dxf.includes('CIRCLE'));
    assert.ok(dxf.includes('TEXT'));
    assert.ok(dxf.trim().endsWith('EOF'));
  });

  it('converts Y-down canvas coordinates to CAD Y-up coordinates', () => {
    const dxf = generateDxfString({
      entities: [
        {
          id: 't-zone',
          type: 'zone',
          layerId: 'zoning',
          levelId: 'level-0',
          label: 'Test Zone',
          locked: false,
          isSiteBoundary: false,
          points: [
            { x: 0, y: 10 },
            { x: 10, y: 10 },
            { x: 10, y: 20 },
            { x: 0, y: 20 },
          ],
          style: { fill: '#dbeafe', stroke: '#1d4ed8', strokeWidth: 2, opacity: 0.5 },
          metrics: { areaSqM: 100, lengthM: 40, widthM: 10, heightM: 10 },
        },
      ],
      structuralGrid: { ...INITIAL_STRUCTURAL_GRID, enabled: false },
      levelId: 'all',
    });

    assert.ok(dxf.includes('10\n0\n20\n-10'));
    assert.ok(dxf.includes('10\n10\n20\n-20'));
  });
});

describe('sketchup3dExporter', () => {
  it('builds extruded slabs, stacked zones, and walls with door/window cutouts', () => {
    const model = buildSketchUp3dModel({
      entities: INITIAL_ENTITIES,
      levels: INITIAL_LEVELS,
      defaultFloorHeightM: 3.2,
      wallExtrusionHeightM: 3.0,
      includeSlabs: true,
      includeZones: true,
      includeWalls: true,
    });

    assert.ok(model.stats.slabCount > 0, 'Expected extruded slabs');
    assert.ok(model.stats.zoneCount > 0, 'Expected extruded zones');
    assert.ok(model.stats.wallSegmentCount > 0, 'Expected wall segments');
    assert.ok(model.stats.openingCutoutCount > 0, 'Expected door/window cutouts');
    assert.ok(model.stats.totalTriangles > 0, 'Expected triangle geometry');
  });

  it('stacks upper level zones at cumulative defaultFloorHeightM elevation', () => {
    const model = buildSketchUp3dModel({
      entities: [
        {
          id: 'z-g',
          type: 'zone',
          layerId: 'zoning',
          levelId: INITIAL_LEVELS[0].id,
          label: 'Ground',
          locked: false,
          isSiteBoundary: false,
          points: [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 10, y: 10 },
            { x: 0, y: 10 },
          ],
          style: { fill: '#dbeafe', stroke: '#1d4ed8', strokeWidth: 2, opacity: 0.5 },
          metrics: { areaSqM: 100, lengthM: 40, widthM: 10, heightM: 10 },
        },
        {
          id: 'z-1',
          type: 'zone',
          layerId: 'zoning',
          levelId: INITIAL_LEVELS[1].id,
          label: 'Upper',
          locked: false,
          isSiteBoundary: false,
          points: [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 10, y: 10 },
            { x: 0, y: 10 },
          ],
          style: { fill: '#dcfce7', stroke: '#15803d', strokeWidth: 2, opacity: 0.5 },
          metrics: { areaSqM: 100, lengthM: 40, widthM: 10, heightM: 10 },
        },
      ],
      levels: INITIAL_LEVELS,
      defaultFloorHeightM: 4.0,
      wallExtrusionHeightM: 3.0,
      includeSlabs: false,
      includeWalls: false,
    });

    const groundGrp = model.groups.find((g) => g.name.startsWith('Zone_Ground'));
    const upperGrp = model.groups.find((g) => g.name.startsWith('Zone_Upper'));
    assert.ok(groundGrp && upperGrp);
    const groundMinZ = Math.min(...groundGrp.vertices.map((v) => v.z));
    const upperMinZ = Math.min(...upperGrp.vertices.map((v) => v.z));
    assert.equal(groundMinZ, 0);
    assert.equal(upperMinZ, 4);
  });

  it('produces valid Collada 1.4.1 XML (.dae) with Z_UP and meter units', () => {
    const model = buildSketchUp3dModel({
      entities: INITIAL_ENTITIES,
      levels: INITIAL_LEVELS,
      defaultFloorHeightM: 3.2,
      wallExtrusionHeightM: 3.0,
    });
    const dae = generateColladaDae(model);
    assert.ok(dae.startsWith('<?xml version="1.0" encoding="utf-8"?>'));
    assert.ok(dae.includes('<COLLADA '));
    assert.ok(dae.includes('<unit name="meter" meter="1"/>'));
    assert.ok(dae.includes('<up_axis>Z_UP</up_axis>'));
    assert.ok(dae.includes('<library_geometries>'));
    assert.ok(dae.includes('<library_materials>'));
    assert.ok(dae.trim().endsWith('</COLLADA>'));
  });

  it('produces Wavefront .obj with companion .mtl materials and named groups', () => {
    const model = buildSketchUp3dModel({
      entities: INITIAL_ENTITIES,
      levels: INITIAL_LEVELS,
      defaultFloorHeightM: 3.2,
      wallExtrusionHeightM: 3.0,
    });
    const { obj, mtl } = generateObjAndMtl(model, 'test-massing.mtl');
    assert.ok(obj.includes('mtllib test-massing.mtl'));
    assert.ok(obj.includes('\ng '));
    assert.ok(obj.includes('\nusemtl '));
    assert.ok(obj.includes('\nf '));
    assert.ok(mtl.includes('newmtl '));
    assert.ok(mtl.includes('Kd '));
  });
});
