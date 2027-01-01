import type { CadEntity, Point, SeasonPreset } from '../types/cad';
import { calculatePolygonArea, distanceBetween, roundTo } from './geometry';

export interface SunVectorResult {
  /** Sun position in Three.js Y-up coordinates relative to scene center */
  position: [number, number, number];
  /** Compass azimuth in degrees (0 = North, 90 = East, 180 = South, 270 = West) */
  azimuthDeg: number;
  /** Solar altitude angle above horizon in degrees */
  elevationDeg: number;
  season: SeasonPreset;
  northRotationDeg: number;
  hourOfDay: number;
}

/**
 * Compute a realistic architectural solar vector linked directly to the Site Analysis
 * North Arrow rotation and Sun Path stamp season preset.
 */
export function computeSunVectorFromSiteStamps(
  entities: CadEntity[],
  hourOfDay = 14.0,
  radiusM = 85
): SunVectorResult {
  const northStamp = entities.find(
    (e) => e.type === 'stamp' && e.stampKind === 'north-arrow'
  );
  const sunStamp = entities.find(
    (e) => e.type === 'stamp' && e.stampKind === 'sun-path'
  );

  const northRotationDeg =
    northStamp && northStamp.type === 'stamp' ? northStamp.rotationDeg : 0;
  const season: SeasonPreset =
    sunStamp && sunStamp.type === 'stamp' && sunStamp.seasonPreset
      ? sunStamp.seasonPreset
      : 'summer';
  const sunOffsetDeg =
    sunStamp && sunStamp.type === 'stamp' ? sunStamp.rotationDeg : 0;

  // Approximate mid-latitude (40°N) solar elevation peak by season
  const maxElevDeg = season === 'summer' ? 72 : season === 'equinox' ? 50 : 28;
  const sunriseH = season === 'summer' ? 5.5 : season === 'equinox' ? 6.0 : 7.2;
  const sunsetH = season === 'summer' ? 20.0 : season === 'equinox' ? 18.0 : 16.8;

  const clampedH = Math.max(sunriseH + 0.15, Math.min(sunsetH - 0.15, hourOfDay));
  const dayT = (clampedH - sunriseH) / (sunsetH - sunriseH); // 0 = sunrise, 0.5 = solar noon, 1 = sunset

  const elevationDeg = Math.max(6, Math.sin(dayT * Math.PI) * maxElevDeg);

  // Local solar azimuth sweeps from East (~90°) through South (180°) to West (~270°)
  const halfSwing = season === 'summer' ? 112 : season === 'equinox' ? 90 : 68;
  const rawAzimuthDeg = 180 - halfSwing + dayT * halfSwing * 2;
  const azimuthDeg = (rawAzimuthDeg + northRotationDeg + sunOffsetDeg + 360) % 360;

  const azRad = (azimuthDeg * Math.PI) / 180;
  const elRad = (elevationDeg * Math.PI) / 180;

  // In Three.js Y-up where North is -Z, East is +X, South is +Z, West is -X:
  const horiz = radiusM * Math.cos(elRad);
  const x = roundTo(horiz * Math.sin(azRad), 2);
  const y = roundTo(radiusM * Math.sin(elRad), 2);
  const z = roundTo(-horiz * Math.cos(azRad), 2);

  return {
    position: [x, y, z],
    azimuthDeg: roundTo(azimuthDeg, 1),
    elevationDeg: roundTo(elevationDeg, 1),
    season,
    northRotationDeg,
    hourOfDay: clampedH,
  };
}

export function formatHourLabel(hour: number): string {
  const whole = Math.floor(hour);
  const mins = Math.round((hour - whole) * 60);
  const hStr = String(whole).padStart(2, '0');
  const mStr = String(mins === 60 ? 0 : mins).padStart(2, '0');
  return `${hStr}:${mStr}`;
}

export function measurePathMetrics(points: Point[]): {
  segmentLengthsM: number[];
  totalLengthM: number;
  closedAreaSqM: number | null;
} {
  const segmentLengthsM: number[] = [];
  let totalLengthM = 0;
  for (let i = 1; i < points.length; i++) {
    const d = distanceBetween(points[i - 1], points[i]);
    segmentLengthsM.push(roundTo(d, 2));
    totalLengthM += d;
  }
  const closedAreaSqM =
    points.length >= 3 ? roundTo(calculatePolygonArea(points), 2) : null;
  return {
    segmentLengthsM,
    totalLengthM: roundTo(totalLengthM, 2),
    closedAreaSqM,
  };
}
