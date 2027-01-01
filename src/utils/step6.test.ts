import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PROJECT_TEMPLATES } from '../data/projectTemplates';
import type { Point } from '../types/cad';
import { generateDxfString } from './dxfExporter';
import { calculatePolygonArea } from './geometry';
import { calculateFeasibilitySummary, computeSetbackPolygon } from './metrics';
import { buildSketchUp3dModel } from './sketchup3dExporter';
import {
  buildPathGeometry,
  computeParkingBay,
  computeParkingStalls,
  computePolygonEdgesAndAngles,
  computePolylineSegmentsAndAngles,
  extendPolyline,
  hasSelfIntersection,
  offsetPolygonInward,
  setPolygonEdgeBearing,
  setPolygonEdgeLength,
  setPolylineSegmentBearing,
  setPolylineSegmentLength,
  triangulateSimplePolygonEarClip,
} from './step6Geometry';

describe('Step 6: Irregular Land Shape & Edge/Angle Editing', () => {
  it('computes accurate edge lengths, bearings, and interior angles for an L-shape', () => {
    const lShape: Point[] = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 10 },
      { x: 10, y: 10 },
      { x: 10, y: 20 },
      { x: 0, y: 20 },
    ];
    const edges = computePolygonEdgesAndAngles(lShape);
    assert.equal(edges.length, 6);
    assert.equal(edges[0].lengthM, 20);
    assert.equal(edges[0].bearingDeg, 90);
    assert.equal(edges[0].interiorAngleAtStartDeg, 90);
    // Concave re-entrant corner at (10,10) should be 270 degrees
    assert.equal(edges[3].interiorAngleAtStartDeg, 270);
    assert.equal(edges[4].lengthM, 10);
    assert.equal(edges[5].lengthM, 20);
    assert.equal(edges[5].bearingDeg, 0);
  });

  it('adjusts a single edge length and bearing precisely', () => {
    const poly: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ];
    const resized = setPolygonEdgeLength(poly, 0, 15.5);
    assert.equal(resized[1].x, 15.5);
    assert.equal(resized[1].y, 0);

    // Rotate edge 0 to 180° (South/+Y) preserving 15.5 m length
    const rotated = setPolygonEdgeBearing(resized, 0, 180);
    assert.ok(Math.abs(rotated[1].x - 0) < 0.01);
    assert.ok(Math.abs(rotated[1].y - 15.5) < 0.01);
  });
});

describe('Step 6: True 2D Inward Polygon Setback Offset', () => {
  it('offsets an angled convex trapezoid inward without self-intersection', () => {
    const trap: Point[] = [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 38, y: 20 },
      { x: 0, y: 20 },
    ];
    const res = offsetPolygonInward(trap, 2.5);
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(hasSelfIntersection(res.points), false);
    assert.ok(res.areaSqM < calculatePolygonArea(trap));
    assert.ok(res.areaSqM > 200);
  });

  it('offsets a concave L-shaped parcel inward preserving concavity', () => {
    const lShape: Point[] = [
      { x: 0, y: 0 },
      { x: 34, y: 0 },
      { x: 50, y: 14 },
      { x: 48, y: 38 },
      { x: 28, y: 38 },
      { x: 28, y: 26 },
      { x: 0, y: 28 },
    ];
    const res = computeSetbackPolygon(lShape, { front: 2.5, rear: 2.5, left: 2.5, right: 2.5 });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(hasSelfIntersection(res.points), false);
    assert.ok(res.points.length >= 6);
    const origArea = calculatePolygonArea(lShape);
    assert.ok(res.areaSqM > origArea * 0.5 && res.areaSqM < origArea * 0.9);
  });

  it('returns an explicit error when setbacks collapse a small polygon', () => {
    const small: Point[] = [
      { x: 0, y: 0 },
      { x: 6, y: 0 },
      { x: 6, y: 6 },
      { x: 0, y: 6 },
    ];
    const res = computeSetbackPolygon(small, { front: 4, rear: 4, left: 4, right: 4 });
    assert.equal(res.ok, false);
  });
});

describe('Step 6: Ear-Clipping Triangulation for Concave Polygons', () => {
  it('triangulates a concave L-shape so summed triangle area equals exact polygon area', () => {
    const lShape: Point[] = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 10 },
      { x: 10, y: 10 },
      { x: 10, y: 20 },
      { x: 0, y: 20 },
    ];
    const tris = triangulateSimplePolygonEarClip(lShape);
    assert.equal(tris.length, lShape.length - 2);
    let sumArea = 0;
    for (const [i0, i1, i2] of tris) {
      const a = lShape[i0];
      const b = lShape[i1];
      const c = lShape[i2];
      sumArea += Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;
    }
    const exactArea = calculatePolygonArea(lShape); // 300 m²
    assert.equal(exactArea, 300);
    assert.ok(Math.abs(sumArea - exactArea) < 0.01);
  });
});

describe('Step 6: Parametric Paths & Parking Bay Generator', () => {
  it('builds straight and curved filleted road ribbons with valid length and area', () => {
    const straight = buildPathGeometry(
      [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
      ],
      6.0,
      false
    );
    assert.equal(straight.lengthM, 20);
    assert.equal(straight.areaSqM, 120);
    assert.equal(straight.polygon.length, 4);

    const curved = buildPathGeometry(
      [
        { x: 0, y: 0 },
        { x: 15, y: 0 },
        { x: 15, y: 15 },
      ],
      6.0,
      true,
      3.5
    );
    assert.ok(curved.centerline.length > 3);
    assert.ok(curved.lengthM < 30 && curved.lengthM > 25);
    assert.ok(curved.areaSqM > 140);
  });

  it('generates 90°, 60°, and 45° parking stalls with expected stall counts', () => {
    const pA = { x: 0, y: 0 };
    const pB = { x: 20, y: 0 };
    const p90 = computeParkingStalls(pA, pB, 2.5, 5.0, 90, 'left');
    const p60 = computeParkingStalls(pA, pB, 2.5, 5.0, 60, 'left');
    const p45 = computeParkingStalls(pA, pB, 2.5, 5.0, 45, 'left');

    assert.equal(p90.stallCount, 8);
    assert.ok(p60.stallCount >= 6 && p60.stallCount < 8);
    assert.ok(p45.stallCount >= 4 && p45.stallCount <= 6);
    // Left side with eastbound baseline projects to +Y
    assert.ok(p90.stalls[0].center.y > 0);
  });
});

describe('Step 6: Hardscape KPIs, Template & DXF/3D Exporters', () => {
  it('computes vehicular, pedestrian, parking, and green % KPIs for Irregular Angled Masterplan', () => {
    const tpl = PROJECT_TEMPLATES.find((t) => t.id === 'irregular-masterplan');
    assert.ok(tpl, 'irregular-masterplan template must exist');
    const built = tpl.build();

    const summary = calculateFeasibilitySummary(built.entities, built.levels);
    assert.ok(summary.siteAreaSqM > 1400 && summary.siteAreaSqM < 1500);
    assert.ok(summary.vehicularAreaSqM > 100, 'vehicular driveway area missing');
    assert.ok(summary.pedestrianAreaSqM > 40, 'pedestrian path area missing');
    assert.ok(summary.parkingStallCount >= 5, 'expected angled parking stalls');
    assert.ok(
      summary.greenOpenSpacePct !== null &&
        summary.greenOpenSpacePct > 0 &&
        summary.greenOpenSpacePct < 100
    );
  });

  it('exports Step 6 layers into DXF and 3D masses into SketchUp model', () => {
    const tpl = PROJECT_TEMPLATES.find((t) => t.id === 'irregular-masterplan')!;
    const built = tpl.build();

    const dxf = generateDxfString({
      projectTitle: built.projectTitle,
      entities: built.entities,
      structuralGrid: built.structuralGrid,
      levelId: 'all',
      includeGrid: true,
      includeText: true,
    });
    assert.ok(dxf.includes('A-ROAD-VEHICULAR'));
    assert.ok(dxf.includes('A-PATH-PEDESTRIAN'));
    assert.ok(dxf.includes('A-PARKING'));
    assert.ok(dxf.includes('A-CORE-STAIRS'));

    const model3d = buildSketchUp3dModel({
      entities: built.entities,
      levels: built.levels,
      defaultFloorHeightM: 3.2,
      wallExtrusionHeightM: 3.0,
      includeSlabs: true,
      includeZones: true,
      includeWalls: true,
    });
    const names = model3d.groups.map((g) => g.name);
    assert.ok(names.some((n) => n.startsWith('Path_Veh_')), 'missing 3D vehicular road');
    assert.ok(names.some((n) => n.startsWith('Path_Ped_')), 'missing 3D pedestrian path');
    assert.ok(names.some((n) => n.startsWith('Parking_')), 'missing 3D parking stalls');
    assert.ok(names.some((n) => n.startsWith('Core_')), 'missing 3D core/stair/tree mass');
  });

  it('computes and updates pedestrian/vehicular path segments, bearings, angles, and extensions', () => {
    const pts: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 8 },
    ];
    const segs = computePolylineSegmentsAndAngles(pts);
    assert.equal(segs.length, 2);
    assert.equal(segs[0].lengthM, 10);
    assert.equal(segs[0].bearingDeg, 90);
    assert.equal(segs[0].cornerAngleAtStartDeg, null);
    assert.equal(segs[1].lengthM, 8);
    assert.equal(segs[1].bearingDeg, 180);
    assert.equal(segs[1].cornerAngleAtStartDeg, 90);

    // Extending S1 from 10m -> 14m shifts downstream vertices rigidly
    const lengthened = setPolylineSegmentLength(pts, 0, 14);
    assert.deepEqual(lengthened[1], { x: 14, y: 0 });
    assert.deepEqual(lengthened[2], { x: 14, y: 8 });

    // Rotating S1 bearing from 90° (East) to 180° (South) keeps length 10m and shifts downstream
    const rotated = setPolylineSegmentBearing(pts, 0, 180);
    assert.ok(Math.abs(rotated[1].x - 0) < 1e-2);
    assert.ok(Math.abs(rotated[1].y - 10) < 1e-2);
    assert.ok(Math.abs(rotated[2].x - 0) < 1e-2);
    assert.ok(Math.abs(rotated[2].y - 18) < 1e-2);

    // Extend appends 6m along last segment direction (+Y)
    const extended = extendPolyline(pts, 6);
    assert.equal(extended.length, 4);
    assert.deepEqual(extended[3], { x: 10, y: 14 });
  });

  it('supports stall lengths up to 20m and clamps values above 20m', () => {
    const pA = { x: 0, y: 0 };
    const pB = { x: 20, y: 0 };
    const bay20 = computeParkingStalls(pA, pB, 3.0, 20.0, 90, 'left');
    const bay25 = computeParkingStalls(pA, pB, 3.0, 25.0, 90, 'left');
    const bayTiny = computeParkingStalls(pA, pB, 3.0, 1.5, 90, 'left');

    assert.equal(bay20.stallCount, 6);
    assert.equal(bay20.totalAreaSqM, 6 * 3.0 * 20.0);
    assert.equal(bay20.stalls[0].corners[2].y, 20);
    assert.equal(bay25.totalAreaSqM, bay20.totalAreaSqM);
    assert.equal(bay25.stalls[0].corners[2].y, 20);
    assert.equal(bayTiny.stalls[0].corners[2].y, 3.5);
  });

  it('builds a drive aisle between opposing angled stall rows for 90°, 60°, and 45°', () => {
    const pA = { x: 0, y: 0 };
    const pB = { x: 30, y: 0 };
    const cases: Array<{ angle: 90 | 60 | 45; expectedAisleW: number }> = [
      { angle: 90, expectedAisleW: 6.0 },
      { angle: 60, expectedAisleW: 5.0 },
      { angle: 45, expectedAisleW: 4.0 },
    ];

    for (const { angle, expectedAisleW } of cases) {
      const single = computeParkingStalls(pA, pB, 2.5, 5.0, angle, 'left');
      const doubleBay = computeParkingStalls(pA, pB, 2.5, 5.0, angle, 'left', {
        includeAisle: true,
        doubleLoaded: true,
      });

      assert.equal(doubleBay.aisleWidthM, expectedAisleW);
      assert.equal(doubleBay.stallCount, single.stallCount * 2);
      assert.ok(doubleBay.aislePolygon && doubleBay.aislePolygon.length === 4);
      assert.ok(doubleBay.aisleCenterline && doubleBay.aisleCenterline.length === 2);

      // Centerline sits halfway across the aisle opposite Row 1 stalls
      assert.equal(doubleBay.aisleCenterline[0].y, -expectedAisleW / 2);
      assert.equal(doubleBay.aisleCenterline[1].y, -expectedAisleW / 2);

      // Row 1 stalls sit on +Y side; Row 2 opposing stalls sit past -expectedAisleW on -Y side
      const row1Sample = doubleBay.stalls[0];
      const row2Sample = doubleBay.stalls[single.stallCount];
      assert.ok(row1Sample.center.y > 0);
      assert.ok(row2Sample.center.y < -expectedAisleW);

      const expectedArea =
        Math.round((doubleBay.stallCount * 2.5 * 5.0 + 30 * expectedAisleW) * 100) / 100;
      assert.equal(doubleBay.totalAreaSqM, expectedArea);
    }

    // Single-loaded aisle keeps single stall count while adding aisle area
    const singleWithAisle = computeParkingStalls(pA, pB, 2.5, 5.0, 60, 'left', {
      includeAisle: true,
      aisleWidthM: 6.5,
      doubleLoaded: false,
    });
    const singleNoAisle = computeParkingStalls(pA, pB, 2.5, 5.0, 60, 'left');
    assert.equal(singleWithAisle.stallCount, singleNoAisle.stallCount);
    assert.equal(singleWithAisle.aisleWidthM, 6.5);
    assert.ok(singleWithAisle.aislePolygon !== null);
    assert.equal(
      singleWithAisle.totalAreaSqM,
      Math.round((singleNoAisle.totalAreaSqM + 30 * 6.5) * 100) / 100
    );
  });

  it('fills unused angled parking wedges and irregular bend pockets with valid greenery islands', () => {
    // 1. Single angled segment produces start/end greenery wedges; fillGreenery: false disables them
    const angledWithGreen = computeParkingStalls(
      { x: 0, y: 0 },
      { x: 24, y: 0 },
      2.5,
      5.0,
      45,
      'left',
      { includeAisle: true, doubleLoaded: true, fillGreenery: true }
    );
    const angledNoGreen = computeParkingStalls(
      { x: 0, y: 0 },
      { x: 24, y: 0 },
      2.5,
      5.0,
      45,
      'left',
      { includeAisle: true, doubleLoaded: true, fillGreenery: false }
    );
    assert.ok(angledWithGreen.greeneryPolygons.length >= 2);
    assert.ok(angledWithGreen.greeneryAreaSqM > 8);
    assert.equal(angledNoGreen.greeneryPolygons.length, 0);
    assert.equal(angledNoGreen.greeneryAreaSqM, 0);
    for (const poly of angledWithGreen.greeneryPolygons) {
      assert.ok(poly.length >= 3);
      assert.equal(hasSelfIntersection(poly), false);
    }

    // 2. Multi-segment irregular boundary parking creates continuous stalls, aisle bridges, and bend greenery
    const irregularPts: Point[] = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 34, y: 12 },
    ];
    const irregularBay = computeParkingBay(irregularPts, 2.5, 5.0, 60, 'left', {
      includeAisle: true,
      doubleLoaded: true,
      fillGreenery: true,
    });
    assert.ok(irregularBay.stallCount >= 14, 'expected stalls across both angled segments');
    assert.ok(irregularBay.aislePolygons.length >= 3, 'expected segment aisles plus bend bridge');
    assert.ok(irregularBay.aisleCenterlines.length >= 3);
    assert.ok(irregularBay.greeneryPolygons.length >= 3, 'expected angled wedges & bend greenery');
    assert.ok(irregularBay.greeneryAreaSqM > 15);
    // Stall indices remain contiguous
    assert.equal(irregularBay.stalls[irregularBay.stalls.length - 1].index, irregularBay.stallCount - 1);
    for (const poly of irregularBay.greeneryPolygons) {
      assert.ok(poly.length >= 3);
      assert.equal(hasSelfIntersection(poly), false);
    }

    // 3. DXF and 3D exporters emit greenery islands for the irregular bay
    const tpl = PROJECT_TEMPLATES.find((t) => t.id === 'irregular-masterplan')!;
    const built = tpl.build();
    const dxf = generateDxfString({
      projectTitle: built.projectTitle,
      entities: built.entities,
      structuralGrid: built.structuralGrid,
      levelId: 'all',
      includeGrid: true,
      includeText: true,
    });
    assert.ok(dxf.includes('A-LANDSCAPE-GREEN'), 'missing greenery layer in DXF export');

    const model3d = buildSketchUp3dModel({
      entities: built.entities,
      levels: built.levels,
      defaultFloorHeightM: 3.2,
      wallExtrusionHeightM: 3.0,
      includeSlabs: true,
      includeZones: true,
      includeWalls: true,
    });
    assert.ok(
      model3d.groups.some((g) => g.name.startsWith('Parking_Greenery_')),
      'missing 3D parking greenery group'
    );
  });
});
