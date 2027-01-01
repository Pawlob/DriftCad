import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBubblePolygonPoints,
  calculateCircleArea,
  calculatePixelsPerMeter,
  calculatePolygonArea,
  calculatePolygonCentroid,
  calculatePolygonPerimeter,
  computeAlignmentGuides,
  computeBubbleRadiusForArea,
  computeEntityMetrics,
  computeFitViewport,
  computeRectDimensionsForArea,
  fitLabelToBox,
  getBubbleContainedLabelBox,
  getEntityPerimeterPoint,
  getNearestPerimeterAnchor,
  getPolygonLabelAnchor,
  isPointInPolygon,
  reprojectConnectorAnchorsForEntityChange,
  rescaleEntitiesForCalibration,
  resolveEntityAnchorPoint,
  scaleBubblePolygonToArea,
  screenToWorldMeters,
  snapAngleOrtho,
  sortEntitiesForCanvas,
  sortEntitiesForSheet,
  syncAllConnectors,
  worldMetersToScreen,
} from './geometry';
import type {
  BubbleEntity,
  ConnectorEntity,
  LineEntity,
  ZoneEntity,
} from '../types/cad';

test('polygon area and perimeter compute accurately for a 20m x 10m rectangle', () => {
  const rect = [
    { x: 0, y: 0 },
    { x: 20, y: 0 },
    { x: 20, y: 10 },
    { x: 0, y: 10 },
  ];
  assert.equal(calculatePolygonArea(rect), 200);
  assert.equal(calculatePolygonPerimeter(rect), 60);
  assert.deepEqual(calculatePolygonCentroid(rect), { x: 10, y: 5 });
});

test('polygon area works identically for counter-clockwise winding', () => {
  const ccwTriangle = [
    { x: 0, y: 0 },
    { x: 0, y: 6 },
    { x: 8, y: 0 },
  ];
  assert.equal(calculatePolygonArea(ccwTriangle), 24);
  assert.equal(calculatePolygonPerimeter(ccwTriangle), 24);
});

test('circle area and bubble metrics compute accurate m²', () => {
  const radius = 5;
  assert.ok(Math.abs(calculateCircleArea(radius) - 78.5398) < 0.001);

  const bubble: BubbleEntity = {
    id: 'b1',
    type: 'bubble',
    layerId: 'bubble-diagram',
    levelId: 'level-0',
    label: 'Atrium',
    locked: false,
    x: 10,
    y: 12,
    radius: 4,
    style: { fill: '#dbeafe', stroke: '#1d4ed8', strokeWidth: 2, opacity: 0.7 },
    metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
  };
  const m = computeEntityMetrics(bubble);
  assert.equal(m.areaSqM, 50.27);
  assert.equal(m.lengthM, 25.13);
  assert.equal(m.widthM, 8);
  assert.equal(m.heightM, 8);
});

test('line metrics compute Euclidean length in meters', () => {
  const line: LineEntity = {
    id: 'l1',
    type: 'line',
    layerId: 'site-analysis',
    levelId: 'level-0',
    label: 'Setback',
    locked: false,
    points: [
      { x: 2, y: 3 },
      { x: 5, y: 7 },
    ],
    style: { fill: 'transparent', stroke: '#0369a1', strokeWidth: 2, opacity: 1 },
    metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
  };
  const m = computeEntityMetrics(line);
  assert.equal(m.lengthM, 5);
  assert.equal(m.widthM, 3);
  assert.equal(m.heightM, 4);
  assert.equal(m.areaSqM, 0);
});

test('screenToWorldMeters and worldMetersToScreen are exact inverses', () => {
  const viewport = { x: 140, y: 80, zoom: 1.5 };
  const world = { x: 23.4, y: 17.8 };
  const screen = worldMetersToScreen(world, viewport);
  const back = screenToWorldMeters(screen, viewport);
  assert.ok(Math.abs(back.x - world.x) < 1e-9);
  assert.ok(Math.abs(back.y - world.y) < 1e-9);
});

test('2-point calibration calculates pixelsPerMeter and rejects invalid distances', () => {
  assert.equal(calculatePixelsPerMeter(400, 20), 20);
  assert.throws(() => calculatePixelsPerMeter(0, 10));
  assert.throws(() => calculatePixelsPerMeter(100, 0));
  assert.throws(() => calculatePixelsPerMeter(100, -5));
});

test('rescaleEntitiesForCalibration keeps traced geometry aligned and updates m²', () => {
  const zone: ZoneEntity = {
    id: 'z1',
    type: 'zone',
    layerId: 'zoning',
    levelId: 'level-0',
    label: 'Footprint',
    locked: false,
    points: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ],
    style: { fill: '#dcfce7', stroke: '#15803d', strokeWidth: 2, opacity: 0.5 },
    metrics: { areaSqM: 100, lengthM: 40, widthM: 10, heightM: 10 },
  };
  const [rescaled] = rescaleEntitiesForCalibration(
    [zone],
    { x: 0, y: 0 },
    10,
    5
  );
  assert.equal(rescaled.type, 'zone');
  assert.equal(rescaled.metrics.areaSqM, 400);
  assert.equal(rescaled.metrics.widthM, 20);
});

test('computeFitViewport centers bounding box cleanly inside canvas', () => {
  const vp = computeFitViewport(
    1000,
    700,
    { minX: 0, minY: 0, maxX: 60, maxY: 40 },
    50
  );
  assert.ok(vp.zoom > 0);
  const centerScreen = worldMetersToScreen({ x: 30, y: 20 }, vp);
  assert.ok(Math.abs(centerScreen.x - 500) < 0.01);
  assert.ok(Math.abs(centerScreen.y - 350) < 0.01);
});

test('target area helpers resize circle and rounded-rect bubbles accurately', () => {
  const r = computeBubbleRadiusForArea(100);
  assert.ok(Math.abs(Math.PI * r * r - 100) < 0.001);

  const dims = computeRectDimensionsForArea(80, 2);
  assert.ok(Math.abs(dims.widthM * dims.heightM - 80) < 0.5);
  assert.ok(dims.widthM > dims.heightM);
});

test('snapAngleOrtho locks segment onto nearest 45 degree axis', () => {
  const snapped = snapAngleOrtho({ x: 0, y: 0 }, { x: 10, y: 0.8 }, 45);
  assert.equal(snapped.y, 0);
  assert.ok(Math.abs(snapped.x - 10.03) < 0.05);
});

test('syncAllConnectors attaches endpoints cleanly to bubble perimeters', () => {
  const b1: BubbleEntity = {
    id: 'b1',
    type: 'bubble',
    layerId: 'bubble-diagram',
    levelId: 'level-0',
    label: 'A',
    locked: false,
    x: 0,
    y: 0,
    radius: 2,
    style: { fill: '#dbeafe', stroke: '#1d4ed8', strokeWidth: 2, opacity: 0.7 },
    metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
  };
  const b2: BubbleEntity = {
    id: 'b2',
    type: 'bubble',
    layerId: 'bubble-diagram',
    levelId: 'level-0',
    label: 'B',
    locked: false,
    x: 10,
    y: 0,
    radius: 3,
    style: { fill: '#fef3c7', stroke: '#b45309', strokeWidth: 2, opacity: 0.7 },
    metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
  };
  const c: ConnectorEntity = {
    id: 'c1',
    type: 'connector',
    layerId: 'bubble-diagram',
    levelId: 'level-0',
    label: 'Link',
    locked: false,
    sourceId: 'b1',
    targetId: 'b2',
    anchorMode: 'perimeter',
    adjacencyStyle: 'direct-access',
    arrowMode: 'single',
    points: [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ],
    style: { fill: 'transparent', stroke: '#1e293b', strokeWidth: 3, opacity: 1 },
    metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
  };
  const synced = syncAllConnectors([b1, b2, c]);
  const updated = synced.find((e) => e.id === 'c1') as ConnectorEntity;
  assert.deepEqual(updated.points, [
    { x: 2, y: 0 },
    { x: 7, y: 0 },
  ]);
  assert.equal(updated.metrics.lengthM, 5);
});

test('rounded-rect perimeter intersection hits exact rectangle face', () => {
  const rectBubble: BubbleEntity = {
    id: 'br',
    type: 'bubble',
    layerId: 'bubble-diagram',
    levelId: 'level-0',
    label: 'Lobby',
    locked: false,
    shape: 'rounded-rect',
    x: 10,
    y: 10,
    radius: 3,
    widthM: 8,
    heightM: 4,
    style: { fill: '#dbeafe', stroke: '#1d4ed8', strokeWidth: 2, opacity: 0.7 },
    metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
  };
  const pt = getEntityPerimeterPoint(rectBubble, { x: 20, y: 10 });
  assert.deepEqual(pt, { x: 14, y: 10 });
});

test('computeAlignmentGuides snaps moving bubble center to neighboring bubble', () => {
  const fixed: BubbleEntity = {
    id: 'b1',
    type: 'bubble',
    layerId: 'bubble-diagram',
    levelId: 'level-0',
    label: 'Fixed',
    locked: false,
    x: 20,
    y: 15,
    radius: 4,
    style: { fill: '#dbeafe', stroke: '#1d4ed8', strokeWidth: 2, opacity: 0.7 },
    metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
  };
  const res = computeAlignmentGuides(
    'b2',
    { x: 20.25, y: 30 },
    3,
    3,
    [fixed],
    0.5
  );
  assert.equal(res.snappedCenter.x, 20);
  assert.equal(res.guides.length, 1);
  assert.equal(res.guides[0].axis, 'x');
  assert.equal(res.guides[0].kind, 'center');
});

test('sortEntitiesForCanvas and sortEntitiesForSheet respect explicit zIndex over layer/type order', () => {
  const zone: ZoneEntity = {
    id: 'z1',
    type: 'zone',
    layerId: 'site-analysis',
    levelId: 'level-0',
    label: 'Site Zone',
    locked: false,
    points: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ],
    style: { fill: '#dcfce7', stroke: '#15803d', strokeWidth: 2, opacity: 0.7 },
    metrics: { areaSqM: 50, lengthM: 34, widthM: 10, heightM: 10 },
  };
  const bubble: BubbleEntity = {
    id: 'b1',
    type: 'bubble',
    layerId: 'bubble-diagram',
    levelId: 'level-0',
    label: 'Lobby',
    locked: false,
    x: 5,
    y: 5,
    radius: 3,
    style: { fill: '#dbeafe', stroke: '#1d4ed8', strokeWidth: 2, opacity: 0.8 },
    metrics: { areaSqM: 28, lengthM: 19, widthM: 6, heightM: 6 },
  };

  // Without explicit zIndex, default layer/type order puts zone behind bubble
  assert.deepEqual(
    sortEntitiesForCanvas([bubble, zone]).map((e) => e.id),
    ['z1', 'b1']
  );
  assert.deepEqual(
    sortEntitiesForSheet([bubble, zone]).map((e) => e.id),
    ['z1', 'b1']
  );

  // With explicit zIndex bringing zone to foreground, both canvas and sheets honor it
  const zoneFront: ZoneEntity = { ...zone, zIndex: 2 };
  const bubbleBack: BubbleEntity = { ...bubble, zIndex: 1 };
  assert.deepEqual(
    sortEntitiesForCanvas([zoneFront, bubbleBack]).map((e) => e.id),
    ['b1', 'z1']
  );
  assert.deepEqual(
    sortEntitiesForSheet([zoneFront, bubbleBack]).map((e) => e.id),
    ['b1', 'z1']
  );
});

test('polygon bubble computes exact area, perimeter, ray intersection, and scaling', () => {
  const polyBubble: BubbleEntity = {
    id: 'bp1',
    type: 'bubble',
    layerId: 'bubble-diagram',
    levelId: 'level-0',
    label: 'Atrium',
    locked: false,
    shape: 'polygon',
    x: 5,
    y: 5,
    radius: 5,
    points: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 4 },
      { x: 4, y: 4 },
      { x: 4, y: 10 },
      { x: 0, y: 10 },
    ],
    style: { fill: '#dbeafe', stroke: '#1d4ed8', strokeWidth: 2, opacity: 0.7 },
    metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
  };

  // L-shape area: 10x4 + 4x6 = 40 + 24 = 64 m², perimeter: 10+4+6+6+4+10 = 40 m
  const metrics = computeEntityMetrics(polyBubble);
  assert.equal(metrics.areaSqM, 64);
  assert.equal(metrics.lengthM, 40);
  assert.equal(metrics.widthM, 10);
  assert.equal(metrics.heightM, 10);

  // Centroid of L-shape is near (3.875, 3.875) -> ray right toward (20, 3.875) hits x=10 edge
  const hit = getEntityPerimeterPoint(polyBubble, { x: 20, y: 3.875 });
  assert.equal(Math.round(hit.x * 100) / 100, 10);

  // Scaling area by 4x (64 -> 256 m²) doubles linear dimensions
  const scaled = scaleBubblePolygonToArea(polyBubble.points!, 256);
  assert.equal(Math.round(calculatePolygonArea(scaled.points)), 256);

  // Circle & rounded-rect convert cleanly into polygon vertices
  const rectBubble: BubbleEntity = {
    ...polyBubble,
    shape: 'rounded-rect',
    points: undefined,
    x: 10,
    y: 10,
    widthM: 8,
    heightM: 4,
  };
  assert.equal(buildBubblePolygonPoints(rectBubble, 4).length, 4);
  const circleBubble: BubbleEntity = {
    ...polyBubble,
    shape: 'circle',
    points: undefined,
    x: 0,
    y: 0,
    radius: 5,
  };
  assert.equal(buildBubblePolygonPoints(circleBubble, 8).length, 8);
});

test('interior label anchor stays inside concave U-shape and label fitter contains text', () => {
  // U-shape whose bbox center and centroid both lie in the empty courtyard gap
  const uShape = [
    { x: 0, y: 0 },
    { x: 20, y: 0 },
    { x: 20, y: 20 },
    { x: 15, y: 20 },
    { x: 15, y: 5 },
    { x: 5, y: 5 },
    { x: 5, y: 20 },
    { x: 0, y: 20 },
  ];
  const bboxCenter = { x: 10, y: 10 };
  assert.equal(isPointInPolygon(bboxCenter, uShape), false);

  const anchor = getPolygonLabelAnchor(uShape, 'center');
  assert.equal(isPointInPolygon(anchor.center, uShape), true);
  assert.ok(anchor.maxWidth > 2);
  assert.ok(anchor.maxHeight > 2);

  // Top anchor for site boundaries stays inside the polygon as well
  const topAnchor = getPolygonLabelAnchor(uShape, 'top');
  assert.equal(isPointInPolygon(topAnchor.center, uShape), true);

  // Small PDF-scale circle bubble keeps proportional mm bounds instead of inflating to 8
  const smallCircleBox = getBubbleContainedLabelBox('circle', 0, 0, 2);
  assert.ok(smallCircleBox.maxWidth < 3.1);
  assert.ok(smallCircleBox.maxHeight < 2.5);

  // Long multi-word label wraps and scales down to fit strictly inside the subject box
  const fit = fitLabelToBox(
    'Community Exhibition Atrium Lobby',
    '145 m²',
    64,
    38,
    13,
    {
      minFontSize: 5,
      measureWidth: (s, fs) => s.length * fs * 0.6,
    }
  );
  assert.ok(fit.titleLines.length >= 2);
  assert.ok(fit.fontSize <= 13);
  assert.ok(fit.totalHeight <= 38.5);
  for (const line of fit.titleLines) {
    assert.ok(line.length * fit.fontSize * 0.6 <= 64.5);
  }
});

test('irregular polygon bubbles snap and persist connectors at any chosen edge', () => {
  const lBubble: BubbleEntity = {
    id: 'poly-l',
    type: 'bubble',
    layerId: 'bubble-diagram',
    levelId: 'level-0',
    label: 'Atrium',
    locked: false,
    shape: 'polygon',
    x: 4,
    y: 4,
    radius: 3,
    points: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 4 },
      { x: 4, y: 4 },
      { x: 4, y: 10 },
      { x: 0, y: 10 },
    ],
    style: { fill: '#dbeafe', stroke: '#1e293b', strokeWidth: 2, opacity: 1 },
    metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
  };
  const target: BubbleEntity = {
    id: 'circle-b',
    type: 'bubble',
    layerId: 'bubble-diagram',
    levelId: 'level-0',
    label: 'Studio',
    locked: false,
    shape: 'circle',
    x: 16,
    y: 2,
    radius: 2,
    style: { fill: '#dcfce7', stroke: '#1e293b', strokeWidth: 2, opacity: 1 },
    metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
  };

  // Snap right onto the inner horizontal notch edge (edge 2: (10,4)->(4,4))
  const snap = getNearestPerimeterAnchor(lBubble, { x: 7, y: 4.1 });
  assert.equal(snap.anchor.edgeIndex, 2);
  assert.ok(Math.abs(snap.point.x - 7) < 0.01);
  assert.ok(Math.abs(snap.point.y - 4) < 0.01);

  const conn: ConnectorEntity = {
    id: 'conn-edge',
    type: 'connector',
    layerId: 'bubble-diagram',
    levelId: 'level-0',
    label: 'Link',
    locked: false,
    sourceId: lBubble.id,
    targetId: target.id,
    anchorMode: 'edge',
    sourceAnchor: snap.anchor,
    targetAnchor: getNearestPerimeterAnchor(target, { x: 16, y: 4 }).anchor,
    adjacencyStyle: 'direct-access',
    arrowMode: 'single',
    points: [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ],
    style: { fill: 'transparent', stroke: '#1e3a8a', strokeWidth: 2, opacity: 1 },
    metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
  };

  const synced = syncAllConnectors([lBubble, target, conn]);
  const updatedConn = synced[2] as ConnectorEntity;
  assert.ok(Math.abs(updatedConn.points[0].x - 7) < 0.01);
  assert.ok(Math.abs(updatedConn.points[0].y - 4) < 0.01);
  assert.ok(Math.abs(updatedConn.points[1].x - 16) < 0.01);
  assert.ok(Math.abs(updatedConn.points[1].y - 4) < 0.01);

  // Moving the irregular bubble preserves the exact chosen edge attachment point
  const movedPoly: BubbleEntity = {
    ...lBubble,
    points: lBubble.points!.map((p) => ({ x: p.x + 2, y: p.y + 3 })),
  };
  const resolvedMoved = resolveEntityAnchorPoint(movedPoly, snap.anchor, { x: 0, y: 0 });
  assert.ok(Math.abs(resolvedMoved.x - 9) < 0.01);
  assert.ok(Math.abs(resolvedMoved.y - 7) < 0.01);
});

test('creating new bubbles and editing existing bubbles never disrupt attached connectors', () => {
  const polyA: BubbleEntity = {
    id: 'poly-a',
    type: 'bubble',
    layerId: 'bubble-diagram',
    levelId: 'level-0',
    label: 'Gallery',
    locked: false,
    shape: 'polygon',
    x: 4,
    y: 4,
    radius: 4,
    points: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 4 },
      { x: 4, y: 4 },
      { x: 4, y: 10 },
      { x: 0, y: 10 },
    ],
    style: { fill: '#dbeafe', stroke: '#1e293b', strokeWidth: 2, opacity: 1 },
    metrics: { areaSqM: 64, lengthM: 40, widthM: 10, heightM: 10 },
  };
  const targetB: BubbleEntity = {
    id: 'circle-t',
    type: 'bubble',
    layerId: 'bubble-diagram',
    levelId: 'level-0',
    label: 'Cafe',
    locked: false,
    shape: 'circle',
    x: 18,
    y: 8,
    radius: 3,
    style: { fill: '#dcfce7', stroke: '#1e293b', strokeWidth: 2, opacity: 1 },
    metrics: { areaSqM: 28, lengthM: 19, widthM: 6, heightM: 6 },
  };

  // Pin connector to bottom notch edge (edge 2: (10,4)->(4,4)) at (7,4)
  const snapA = getNearestPerimeterAnchor(polyA, { x: 7, y: 4 });
  const snapB = getNearestPerimeterAnchor(targetB, { x: 15, y: 8 });
  const rawConn: ConnectorEntity = {
    id: 'conn-1',
    type: 'connector',
    layerId: 'bubble-diagram',
    levelId: 'level-0',
    label: 'Link',
    locked: false,
    sourceId: polyA.id,
    targetId: targetB.id,
    anchorMode: 'edge',
    sourceAnchor: snapA.anchor,
    targetAnchor: snapB.anchor,
    adjacencyStyle: 'direct-access',
    arrowMode: 'single',
    points: [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ],
    style: { fill: 'transparent', stroke: '#1e3a8a', strokeWidth: 2, opacity: 1 },
    metrics: { areaSqM: 0, lengthM: 0, widthM: 0, heightM: 0 },
  };

  const initial = syncAllConnectors([polyA, targetB, rawConn]);
  const conn0 = initial[2] as ConnectorEntity;
  assert.deepEqual(conn0.points[0], { x: 7, y: 4 });

  // 1) Adding an unrelated new bubble must leave existing connector untouched by reference
  const newBubble: BubbleEntity = {
    ...targetB,
    id: 'bubble-new',
    x: 30,
    y: 30,
  };
  const afterAdd = syncAllConnectors([...initial, newBubble], new Set([newBubble.id]));
  assert.equal(afterAdd[2], conn0);

  // 2) Inserting a midpoint vertex before the anchored edge keeps connector at (7, 4)
  const insertedPts = [...polyA.points!];
  insertedPts.splice(1, 0, { x: 5, y: 0 });
  const polyInserted: BubbleEntity = { ...polyA, points: insertedPts };
  const reprojectedInsert = reprojectConnectorAnchorsForEntityChange(
    [polyInserted, targetB, conn0],
    polyA,
    polyInserted
  );
  const syncedInsert = syncAllConnectors(reprojectedInsert, new Set([polyA.id]));
  const connInsert = syncedInsert[2] as ConnectorEntity;
  assert.ok(Math.abs(connInsert.points[0].x - 7) < 0.01);
  assert.ok(Math.abs(connInsert.points[0].y - 4) < 0.01);
  assert.equal(connInsert.sourceAnchor?.edgeIndex, 3);

  // 3) Deleting the inserted vertex restores edgeIndex back and keeps connector at (7, 4)
  const deletedPts = insertedPts.filter((_, i) => i !== 1);
  const polyDeleted: BubbleEntity = { ...polyInserted, points: deletedPts };
  const reprojectedDelete = reprojectConnectorAnchorsForEntityChange(
    [polyDeleted, targetB, connInsert],
    polyInserted,
    polyDeleted
  );
  const syncedDelete = syncAllConnectors(reprojectedDelete, new Set([polyA.id]));
  const connDelete = syncedDelete[2] as ConnectorEntity;
  assert.ok(Math.abs(connDelete.points[0].x - 7) < 0.01);
  assert.ok(Math.abs(connDelete.points[0].y - 4) < 0.01);

  // 4) Switching polygon -> circle keeps anchor direction pinned toward (7, 4) via angleRad
  const circleA: BubbleEntity = {
    ...polyDeleted,
    shape: 'circle',
    points: undefined,
    radius: computeBubbleRadiusForArea(64),
  };
  const reprojectedCircle = reprojectConnectorAnchorsForEntityChange(
    [circleA, targetB, connDelete],
    polyDeleted,
    circleA
  );
  const syncedCircle = syncAllConnectors(reprojectedCircle, new Set([polyA.id]));
  const connCircle = syncedCircle[2] as ConnectorEntity;
  assert.ok(connCircle.sourceAnchor?.angleRad !== undefined);
  assert.equal(connCircle.sourceAnchor?.edgeIndex, undefined);

  // 5) Switching circle -> polygon converts back to an edgeIndex anchor near the previous point
  const backToPoly: BubbleEntity = {
    ...circleA,
    shape: 'polygon',
    points: buildBubblePolygonPoints(circleA, 8),
  };
  const reprojectedBack = reprojectConnectorAnchorsForEntityChange(
    [backToPoly, targetB, connCircle],
    circleA,
    backToPoly
  );
  const syncedBack = syncAllConnectors(reprojectedBack, new Set([polyA.id]));
  const connBack = syncedBack[2] as ConnectorEntity;
  assert.ok(connBack.sourceAnchor?.edgeIndex !== undefined);
  assert.ok(Math.abs(connBack.points[0].x - connCircle.points[0].x) < 0.5);
  assert.ok(Math.abs(connBack.points[0].y - connCircle.points[0].y) < 0.5);

  // 6) Scaling a polygon bubble's area keeps connector anchored to the same relative edge t
  const scaled = scaleBubblePolygonToArea(polyA.points!, 256);
  const polyScaled: BubbleEntity = {
    ...polyA,
    x: scaled.center.x,
    y: scaled.center.y,
    points: scaled.points,
    radius: scaled.radius,
  };
  const syncedScaled = syncAllConnectors([polyScaled, targetB, conn0], new Set([polyA.id]));
  const connScaled = syncedScaled[2] as ConnectorEntity;
  assert.equal(connScaled.sourceAnchor?.edgeIndex, conn0.sourceAnchor?.edgeIndex);
  assert.equal(connScaled.sourceAnchor?.t, conn0.sourceAnchor?.t);
});




