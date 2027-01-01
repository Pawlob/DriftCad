import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ContourEntity } from '../types/cad';
import {
  buildSmoothContourPoints,
  calculatePixelsPerMeterForTargetArea,
  computeContourMidpointAndTangent,
  computeSlopeVectorsBetweenContours,
  formatElevationLabel,
} from './contourMath';

function makeContour(
  id: string,
  y: number,
  elevationM: number,
  showSlopeArrow = true
): ContourEntity {
  return {
    id,
    type: 'contour',
    layerId: 'site-analysis',
    levelId: 'level-ground',
    label: `Contour ${elevationM}m`,
    locked: false,
    elevationM,
    isMajor: elevationM % 5 === 0,
    showLabel: true,
    showSlopeArrow,
    points: [
      { x: 0, y },
      { x: 10, y },
      { x: 20, y },
    ],
    style: {
      fill: 'transparent',
      stroke: '#78350f',
      strokeWidth: 2,
      opacity: 0.9,
    },
    metrics: { areaSqM: 0, lengthM: 20, widthM: 20, heightM: 0 },
  };
}

describe('Contour Lines & Base Map Exact Area Scaling', () => {
  it('computes exact pixelsPerMeter to match a target real-world area', () => {
    // 1000 m² -> 250 m² (area /4 => linear /2 => ppm *2)
    assert.equal(calculatePixelsPerMeterForTargetArea(20, 1000, 250), 40);
    // 1000 m² -> 4000 m² (area *4 => linear *2 => ppm /2)
    assert.equal(calculatePixelsPerMeterForTargetArea(20, 1000, 4000), 10);
    // Rejects invalid inputs cleanly
    assert.equal(calculatePixelsPerMeterForTargetArea(20, 0, 500), null);
    assert.equal(calculatePixelsPerMeterForTargetArea(20, 1000, -10), null);
  });

  it('samples smooth contour points preserving endpoints', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 10, y: 4 },
      { x: 20, y: 0 },
    ];
    const smooth = buildSmoothContourPoints(pts, 6);
    assert.ok(smooth.length > pts.length);
    assert.deepEqual(smooth[0], pts[0]);
    assert.deepEqual(smooth[smooth.length - 1], pts[2]);
  });

  it('keeps midpoint tangent angle upright between -90 and 90 degrees', () => {
    const rightToLeft = [
      { x: 20, y: 10 },
      { x: 0, y: 10 },
    ];
    const res = computeContourMidpointAndTangent(rightToLeft);
    assert.equal(Math.round(res.point.x), 10);
    assert.equal(Math.round(res.point.y), 10);
    assert.ok(res.angleDeg >= -90 && res.angleDeg <= 90);
  });

  it('computes downhill slope percentage and ratio between adjacent contours', () => {
    const upper = makeContour('c1', 0, 102);
    const lower = makeContour('c2', 10, 100);
    const slopes = computeSlopeVectorsBetweenContours([upper, lower]);
    assert.equal(slopes.length, 1);
    assert.equal(slopes[0].riseM, 2);
    assert.equal(slopes[0].runM, 10);
    assert.equal(slopes[0].slopePercent, 20);
    assert.equal(slopes[0].ratioText, '1:5.0');
  });

  it('formats elevation labels cleanly', () => {
    assert.equal(formatElevationLabel(100), '+100.0m');
    assert.equal(formatElevationLabel(98.5), '+98.50m');
    assert.equal(formatElevationLabel(-2), '-2.0m');
  });
});
