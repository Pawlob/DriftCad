import Konva from 'konva';
import type { SeasonPreset, StampEntity, StampKind } from '../types/cad';
import { STAMP_BASE_RADIUS_M } from './geometry';
import { SKETCH_FONT_FAMILY, SKETCH_INK_LIGHT } from './sketchStyle';
import { getCachedStampImage } from './stampSymbols';

export type StampCategory = 'climate' | 'access' | 'nature';

export interface StampDefinition {
  kind: StampKind;
  category: StampCategory;
  label: string;
  shortLabel: string;
  defaultFill: string;
  defaultStroke: string;
  description: string;
}

export const STAMP_LIBRARY: StampDefinition[] = [
  {
    kind: 'north-arrow',
    category: 'climate',
    label: 'North Arrow',
    shortLabel: 'North',
    defaultFill: '#0f172a',
    defaultStroke: '#0f172a',
    description: 'Rotatable true north indicator',
  },
  {
    kind: 'sun-path',
    category: 'climate',
    label: 'Sun Path Arc',
    shortLabel: 'Sun Path',
    defaultFill: '#fef3c7',
    defaultStroke: '#d97706',
    description: 'Solar arc with sunrise and sunset markers',
  },
  {
    kind: 'wind-arrow',
    category: 'climate',
    label: 'Prevailing Wind',
    shortLabel: 'Wind',
    defaultFill: '#e0f2fe',
    defaultStroke: '#0369a1',
    description: 'Directional airflow streamlines',
  },
  {
    kind: 'noise-source',
    category: 'climate',
    label: 'Noise Source',
    shortLabel: 'Noise',
    defaultFill: '#fee2e2',
    defaultStroke: '#b91c1c',
    description: 'Radiating acoustic wave symbol',
  },
  {
    kind: 'view-good',
    category: 'climate',
    label: 'Good View',
    shortLabel: 'View +',
    defaultFill: '#dcfce7',
    defaultStroke: '#15803d',
    description: 'Desirable open sightline cone',
  },
  {
    kind: 'view-blocked',
    category: 'climate',
    label: 'Blocked View',
    shortLabel: 'View ×',
    defaultFill: '#f1f5f9',
    defaultStroke: '#64748b',
    description: 'Obstructed or undesirable sightline',
  },
  {
    kind: 'access-pedestrian',
    category: 'access',
    label: 'Pedestrian Entry',
    shortLabel: 'Foot',
    defaultFill: '#dbeafe',
    defaultStroke: '#1d4ed8',
    description: 'Walkable site access marker',
  },
  {
    kind: 'access-vehicular',
    category: 'access',
    label: 'Vehicular Access',
    shortLabel: 'Drive',
    defaultFill: '#fef3c7',
    defaultStroke: '#92400e',
    description: 'Service and vehicle entry arrow',
  },
  {
    kind: 'curb-cut',
    category: 'access',
    label: 'Curb Cut Entry',
    shortLabel: 'Curb Cut',
    defaultFill: '#cbd5e1',
    defaultStroke: '#334155',
    description: 'Flared vehicular curb cut & apron',
  },
  {
    kind: 'dropoff-loop',
    category: 'access',
    label: 'Drop-off Loop',
    shortLabel: 'Drop-off',
    defaultFill: '#e2e8f0',
    defaultStroke: '#475569',
    description: 'Turnaround vehicular drop-off island',
  },
  {
    kind: 'crosswalk',
    category: 'access',
    label: 'Pedestrian Crosswalk',
    shortLabel: 'Crosswalk',
    defaultFill: '#fef9c3',
    defaultStroke: '#334155',
    description: 'Zebra crossing & plaza connector',
  },
  {
    kind: 'water-pond',
    category: 'nature',
    label: 'Pond / Lake',
    shortLabel: 'Pond',
    defaultFill: '#bae6fd',
    defaultStroke: '#0284c7',
    description: 'Existing pond, lake, or retention basin',
  },
  {
    kind: 'water-stream',
    category: 'nature',
    label: 'Stream / Creek',
    shortLabel: 'Stream',
    defaultFill: '#bae6fd',
    defaultStroke: '#0284c7',
    description: 'Flowing water channel with current arrows',
  },
  {
    kind: 'wetland-marsh',
    category: 'nature',
    label: 'Wetland / Marsh',
    shortLabel: 'Wetland',
    defaultFill: '#ccfbf1',
    defaultStroke: '#0f766e',
    description: 'Existing wetland or marsh vegetation zone',
  },
  {
    kind: 'tree-existing',
    category: 'nature',
    label: 'Existing Tree',
    shortLabel: 'Tree',
    defaultFill: '#dcfce7',
    defaultStroke: '#15803d',
    description: 'Preserved mature tree canopy plan symbol',
  },
  {
    kind: 'tree-cluster',
    category: 'nature',
    label: 'Tree Grove / Woods',
    shortLabel: 'Grove',
    defaultFill: '#bbf7d0',
    defaultStroke: '#166534',
    description: 'Existing cluster of trees or wooded edge',
  },
  {
    kind: 'shrub-vegetation',
    category: 'nature',
    label: 'Shrubs / Native Bed',
    shortLabel: 'Shrubs',
    defaultFill: '#d9f99d',
    defaultStroke: '#4d7c0f',
    description: 'Low existing hedge, shrubs, or groundcover',
  },
  {
    kind: 'rock-outcrop',
    category: 'nature',
    label: 'Rock Outcrop',
    shortLabel: 'Rock',
    defaultFill: '#e2e8f0',
    defaultStroke: '#475569',
    description: 'Existing boulder formation or exposed ledge',
  },
  {
    kind: 'slope-contour',
    category: 'nature',
    label: 'Slope / Contour',
    shortLabel: 'Slope',
    defaultFill: '#fef3c7',
    defaultStroke: '#b45309',
    description: 'Terrain contour ridges with downhill arrow',
  },
];

const CUSTOM_IMAGE_STAMP_DEF: StampDefinition = {
  kind: 'custom-image',
  category: 'nature',
  label: 'Custom Image Stamp',
  shortLabel: 'PNG Stamp',
  defaultFill: '#f1f5f9',
  defaultStroke: '#334155',
  description: 'Imported PNG architectural symbol with custom label',
};

export function getStampDefinition(kind: StampKind): StampDefinition {
  if (kind === 'custom-image') return CUSTOM_IMAGE_STAMP_DEF;
  return STAMP_LIBRARY.find((s) => s.kind === kind) ?? STAMP_LIBRARY[0];
}

/**
 * Populate a Konva.Group (centered at local 0,0, already rotated & opacity-set)
 * with clean architectural vector geometry scaled in pixels (`r = STAMP_BASE_RADIUS_M * scale * pxPerM`).
 */
export function populateStampGroup(
  group: Konva.Group,
  entity: StampEntity,
  pxPerM: number,
  isSelected: boolean,
  isSketch = false
) {
  const r = Math.max(14, STAMP_BASE_RADIUS_M * Math.max(0.2, entity.scale) * pxPerM);
  const stroke = isSelected
    ? '#1d4ed8'
    : isSketch
      ? SKETCH_INK_LIGHT
      : entity.style.stroke;
  const fill = entity.style.fill;
  const sw = Math.max(isSketch ? 1.5 : 1.2, entity.style.strokeWidth);
  const sansFont = isSketch ? SKETCH_FONT_FAMILY : 'Plus Jakarta Sans, sans-serif';
  const monoFont = isSketch ? SKETCH_FONT_FAMILY : 'IBM Plex Mono, monospace';

  if (isSelected) {
    group.add(
      new Konva.Circle({
        radius: r * 1.12,
        stroke: '#1d4ed8',
        strokeWidth: 1,
        dash: [4, 3],
        listening: false,
      })
    );
  }

  switch (entity.stampKind) {
    case 'north-arrow': {
      group.add(
        new Konva.Circle({
          radius: r * 0.78,
          fill: 'rgba(255,255,255,0.88)',
          stroke,
          strokeWidth: sw * 0.85,
        })
      );
      group.add(
        new Konva.Line({
          points: [0, -r * 0.68, -r * 0.24, r * 0.34, 0, r * 0.14],
          closed: true,
          fill: stroke,
          stroke,
          strokeWidth: 1,
        })
      );
      group.add(
        new Konva.Line({
          points: [0, -r * 0.68, r * 0.24, r * 0.34, 0, r * 0.14],
          closed: true,
          fill: '#ffffff',
          stroke,
          strokeWidth: 1.1,
        })
      );
      group.add(
        new Konva.Text({
          x: -10,
          y: -r * 1.05,
          width: 20,
          align: 'center',
          text: 'N',
          fontSize: Math.max(10, r * 0.32),
          fontFamily: sansFont,
          fontStyle: '700',
          fill: stroke,
          listening: false,
        })
      );
      break;
    }

    case 'sun-path': {
      const season: SeasonPreset = entity.seasonPreset ?? 'summer';
      const spread =
        season === 'summer' ? 1.05 : season === 'winter' ? 0.62 : 0.84;
      const startDeg = 180 - 70 * spread;
      const endDeg = 180 + 70 * spread;
      const arcR = r * 0.92;

      // Subtle horizon baseline
      group.add(
        new Konva.Line({
          points: [-arcR, 0, arcR, 0],
          stroke,
          strokeWidth: 1,
          dash: [4, 4],
          opacity: 0.6,
        })
      );

      // Build solar arc curve
      const pts: number[] = [];
      const steps = 28;
      for (let i = 0; i <= steps; i++) {
        const deg = startDeg + ((endDeg - startDeg) * i) / steps;
        const rad = (deg * Math.PI) / 180;
        // Map arc downward-facing south curve for northern hemisphere site plan
        pts.push(Math.sin(rad) * arcR, -Math.cos(rad) * arcR * (season === 'winter' ? 0.62 : 0.85));
      }
      group.add(
        new Konva.Line({
          points: pts,
          stroke,
          strokeWidth: sw * 1.15,
          dash: season === 'winter' ? [6, 4] : undefined,
        })
      );

      // Sunrise & sunset discs + noon sun marker
      const srX = pts[0];
      const srY = pts[1];
      const ssX = pts[pts.length - 2];
      const ssY = pts[pts.length - 1];
      const midIdx = Math.floor(steps / 2) * 2;
      const noonX = pts[midIdx];
      const noonY = pts[midIdx + 1];

      for (const [cx, cy, rad] of [
        [srX, srY, r * 0.12],
        [ssX, ssY, r * 0.12],
        [noonX, noonY, r * 0.2],
      ]) {
        group.add(
          new Konva.Circle({
            x: cx,
            y: cy,
            radius: rad,
            fill,
            stroke,
            strokeWidth: sw * 0.9,
          })
        );
      }

      // Label
      group.add(
        new Konva.Text({
          x: -44,
          y: noonY + r * 0.28,
          width: 88,
          align: 'center',
          text:
            season === 'summer'
              ? 'SUMMER ARC'
              : season === 'winter'
                ? 'WINTER ARC'
                : 'EQUINOX',
          fontSize: Math.max(8, r * 0.2),
          fontFamily: monoFont,
          fontStyle: isSketch ? '700' : '600',
          fill: stroke,
          listening: false,
        })
      );
      break;
    }

    case 'wind-arrow': {
      // Three parallel streamlined airflow arrows pointing UP (rotation 0° = blowing North)
      for (const offset of [-0.42, 0, 0.42]) {
        const ox = offset * r;
        const h = offset === 0 ? 0.85 : 0.62;
        group.add(
          new Konva.Arrow({
            points: [ox, h * r, ox, -h * r],
            stroke,
            fill: stroke,
            strokeWidth: offset === 0 ? sw * 1.15 : sw * 0.8,
            pointerLength: r * 0.26,
            pointerWidth: r * 0.22,
          })
        );
      }
      group.add(
        new Konva.Circle({
          radius: r * 0.92,
          fill: 'rgba(224,242,254,0.18)',
          stroke: 'transparent',
        })
      );
      break;
    }

    case 'noise-source': {
      // Acoustic origin + three radiating concentric arcs
      group.add(
        new Konva.Circle({
          radius: r * 0.16,
          fill: stroke,
          stroke: '#ffffff',
          strokeWidth: 1.5,
        })
      );
      for (const mult of [0.42, 0.68, 0.94]) {
        group.add(
          new Konva.Arc({
            innerRadius: r * mult,
            outerRadius: r * mult,
            angle: 110,
            rotation: -145,
            stroke,
            strokeWidth: sw * (mult === 0.42 ? 1.15 : 0.85),
            opacity: mult === 0.94 ? 0.55 : mult === 0.68 ? 0.78 : 1,
          })
        );
      }
      group.add(
        new Konva.Circle({
          radius: r * 0.9,
          fill: 'rgba(254,226,226,0.08)',
          stroke: 'transparent',
        })
      );
      break;
    }

    case 'view-good': {
      // Open desirable sightline wedge pointing UP
      group.add(
        new Konva.Wedge({
          x: 0,
          y: r * 0.55,
          radius: r * 1.35,
          angle: 56,
          rotation: -118,
          fill,
          opacity: 0.45,
          stroke,
          strokeWidth: sw * 0.85,
          dash: [5, 4],
        })
      );
      group.add(
        new Konva.Circle({
          x: 0,
          y: r * 0.55,
          radius: r * 0.14,
          fill: stroke,
        })
      );
      break;
    }

    case 'view-blocked': {
      // Obstructed sightline wedge with cross bar
      group.add(
        new Konva.Wedge({
          x: 0,
          y: r * 0.55,
          radius: r * 1.1,
          angle: 52,
          rotation: -116,
          fill,
          opacity: 0.55,
          stroke,
          strokeWidth: sw * 0.85,
          dash: [3, 3],
        })
      );
      group.add(
        new Konva.Line({
          points: [-r * 0.55, -r * 0.35, r * 0.55, -r * 0.35],
          stroke,
          strokeWidth: sw * 1.6,
        })
      );
      group.add(
        new Konva.Line({
          points: [-r * 0.18, -r * 0.53, r * 0.18, -r * 0.17],
          stroke: '#b91c1c',
          strokeWidth: sw * 1.2,
        })
      );
      group.add(
        new Konva.Line({
          points: [r * 0.18, -r * 0.53, -r * 0.18, -r * 0.17],
          stroke: '#b91c1c',
          strokeWidth: sw * 1.2,
        })
      );
      break;
    }

    case 'access-pedestrian': {
      group.add(
        new Konva.Arrow({
          points: [0, r * 0.85, 0, -r * 0.75],
          stroke,
          fill: stroke,
          strokeWidth: sw * 1.1,
          dash: [5, 4],
          pointerLength: r * 0.32,
          pointerWidth: r * 0.28,
        })
      );
      group.add(
        new Konva.Circle({
          x: 0,
          y: r * 0.85,
          radius: r * 0.22,
          fill: '#ffffff',
          stroke,
          strokeWidth: sw * 0.9,
        })
      );
      group.add(
        new Konva.Text({
          x: -10,
          y: r * 0.72,
          width: 20,
          align: 'center',
          text: 'P',
          fontSize: Math.max(8, r * 0.24),
          fontFamily: sansFont,
          fontStyle: '700',
          fill: stroke,
          listening: false,
        })
      );
      break;
    }

    case 'access-vehicular': {
      group.add(
        new Konva.Arrow({
          points: [0, r * 0.9, 0, -r * 0.82],
          stroke,
          fill: stroke,
          strokeWidth: sw * 2.1,
          pointerLength: r * 0.42,
          pointerWidth: r * 0.42,
        })
      );
      group.add(
        new Konva.Rect({
          x: -r * 0.24,
          y: r * 0.36,
          width: r * 0.48,
          height: r * 0.32,
          cornerRadius: 2,
          fill: '#ffffff',
          stroke,
          strokeWidth: sw * 0.85,
        })
      );
      group.add(
        new Konva.Text({
          x: -12,
          y: r * 0.41,
          width: 24,
          align: 'center',
          text: 'V',
          fontSize: Math.max(8, r * 0.22),
          fontFamily: sansFont,
          fontStyle: '700',
          fill: stroke,
          listening: false,
        })
      );
      break;
    }

    case 'curb-cut': {
      // Flared driveway apron polygon
      group.add(
        new Konva.Line({
          points: [
            -r * 0.95, r * 0.45,
            -r * 0.52, -r * 0.35,
            r * 0.52, -r * 0.35,
            r * 0.95, r * 0.45,
          ],
          closed: true,
          fill,
          opacity: 0.72,
          stroke,
          strokeWidth: sw * 1.1,
        })
      );
      // Heavy curb shoulders
      group.add(
        new Konva.Line({
          points: [-r * 1.15, r * 0.45, -r * 0.95, r * 0.45, -r * 0.52, -r * 0.35],
          stroke,
          strokeWidth: sw * 2,
          listening: false,
        })
      );
      group.add(
        new Konva.Line({
          points: [r * 1.15, r * 0.45, r * 0.95, r * 0.45, r * 0.52, -r * 0.35],
          stroke,
          strokeWidth: sw * 2,
          listening: false,
        })
      );
      // Dual in/out arrows
      group.add(
        new Konva.Arrow({
          points: [-r * 0.22, r * 0.32, -r * 0.22, -r * 0.24],
          stroke: '#0f172a',
          fill: '#0f172a',
          strokeWidth: 1.4,
          pointerLength: r * 0.16,
          pointerWidth: r * 0.15,
          listening: false,
        })
      );
      group.add(
        new Konva.Arrow({
          points: [r * 0.22, -r * 0.24, r * 0.22, r * 0.32],
          stroke: '#0f172a',
          fill: '#0f172a',
          strokeWidth: 1.4,
          pointerLength: r * 0.16,
          pointerWidth: r * 0.15,
          listening: false,
        })
      );
      break;
    }

    case 'dropoff-loop': {
      // Outer paved loop
      group.add(
        new Konva.Rect({
          x: -r * 1.05,
          y: -r * 0.62,
          width: r * 2.1,
          height: r * 1.24,
          cornerRadius: r * 0.62,
          fill,
          opacity: 0.78,
          stroke,
          strokeWidth: sw * 1.2,
        })
      );
      // Planted center island
      group.add(
        new Konva.Rect({
          x: -r * 0.58,
          y: -r * 0.24,
          width: r * 1.16,
          height: r * 0.48,
          cornerRadius: r * 0.24,
          fill: '#dcfce7',
          stroke: '#15803d',
          strokeWidth: sw * 0.9,
          listening: false,
        })
      );
      // Directional circulation arrows
      group.add(
        new Konva.Arrow({
          points: [-r * 0.45, -r * 0.44, r * 0.45, -r * 0.44],
          stroke: '#0f172a',
          fill: '#0f172a',
          strokeWidth: 1.2,
          pointerLength: r * 0.16,
          pointerWidth: r * 0.14,
          listening: false,
        })
      );
      group.add(
        new Konva.Arrow({
          points: [r * 0.45, r * 0.44, -r * 0.45, r * 0.44],
          stroke: '#0f172a',
          fill: '#0f172a',
          strokeWidth: 1.2,
          pointerLength: r * 0.16,
          pointerWidth: r * 0.14,
          listening: false,
        })
      );
      break;
    }

    case 'crosswalk': {
      // Outer crossing frame
      group.add(
        new Konva.Rect({
          x: -r * 0.92,
          y: -r * 0.48,
          width: r * 1.84,
          height: r * 0.96,
          fill: '#334155',
          opacity: 0.22,
          stroke,
          strokeWidth: sw * 0.9,
          dash: [4, 3],
        })
      );
      // Crisp white zebra stripes
      const stripeCount = 6;
      const stripeW = (r * 1.62) / stripeCount;
      for (let i = 0; i < stripeCount; i++) {
        group.add(
          new Konva.Rect({
            x: -r * 0.81 + i * stripeW + stripeW * 0.16,
            y: -r * 0.4,
            width: stripeW * 0.68,
            height: r * 0.8,
            fill: '#ffffff',
            stroke,
            strokeWidth: 0.65,
            listening: false,
          })
        );
      }
      break;
    }

    case 'water-pond': {
      // Organic multi-lobed pond / lake contour
      const outerPts = [
        -r * 0.92, -r * 0.08,
        -r * 0.72, -r * 0.56,
        -r * 0.12, -r * 0.66,
        r * 0.52, -r * 0.48,
        r * 0.94, -r * 0.06,
        r * 0.78, r * 0.46,
        r * 0.18, r * 0.62,
        -r * 0.52, r * 0.54,
      ];
      group.add(
        new Konva.Line({
          points: outerPts,
          closed: true,
          tension: 0.42,
          fill: fill || '#bae6fd',
          stroke,
          strokeWidth: sw,
        })
      );
      // Inner bathymetry shoreline ring
      const innerPts = outerPts.map((v, i) => v * (i % 2 === 0 ? 0.68 : 0.64));
      group.add(
        new Konva.Line({
          points: innerPts,
          closed: true,
          tension: 0.42,
          stroke: '#0284c7',
          strokeWidth: Math.max(0.85, sw * 0.55),
          dash: isSketch ? undefined : [5, 3],
          opacity: 0.55,
          listening: false,
        })
      );
      // Subtle surface water ripples
      const ripples = [
        [-r * 0.42, -r * 0.16, r * 0.08, -r * 0.16],
        [-r * 0.18, r * 0.08, r * 0.36, r * 0.08],
        [-r * 0.34, r * 0.28, r * 0.02, r * 0.28],
      ];
      for (const [x1, y1, x2, y2] of ripples) {
        const mx = (x1 + x2) / 2;
        group.add(
          new Konva.Line({
            points: [x1, y1, mx - r * 0.06, y1 - r * 0.04, mx + r * 0.06, y1 + r * 0.04, x2, y2],
            tension: 0.5,
            stroke: '#0369a1',
            strokeWidth: Math.max(0.9, sw * 0.6),
            opacity: 0.65,
            lineCap: 'round',
            listening: false,
          })
        );
      }
      break;
    }

    case 'water-stream': {
      // Flowing sinuous creek ribbon (rotatable along flow direction)
      const topBank = [
        -r * 1.15, -r * 0.38,
        -r * 0.48, -r * 0.6,
        r * 0.15, -r * 0.14,
        r * 0.68, -r * 0.42,
        r * 1.15, -r * 0.26,
      ];
      const botBank = [
        r * 1.15, r * 0.14,
        r * 0.68, -r * 0.02,
        r * 0.15, r * 0.28,
        -r * 0.48, -r * 0.18,
        -r * 1.15, r * 0.04,
      ];
      group.add(
        new Konva.Line({
          points: [...topBank, ...botBank],
          closed: true,
          tension: 0.38,
          fill: fill || '#bae6fd',
          stroke,
          strokeWidth: sw,
        })
      );
      // Centerline flow streamlines
      group.add(
        new Konva.Line({
          points: [
            -r * 0.96, -r * 0.17,
            -r * 0.46, -r * 0.39,
            r * 0.15, r * 0.07,
            r * 0.68, -r * 0.22,
            r * 0.98, -r * 0.06,
          ],
          tension: 0.42,
          stroke: '#0284c7',
          strokeWidth: Math.max(1, sw * 0.7),
          dash: [6, 5],
          lineCap: 'round',
          listening: false,
        })
      );
      // Small flow chevron arrows
      for (const [ax, ay, rot] of [
        [-r * 0.46, -r * 0.39, -6],
        [r * 0.68, -r * 0.22, 8],
      ] as [number, number, number][]) {
        const rad = (rot * Math.PI) / 180;
        const dx = Math.cos(rad) * r * 0.14;
        const dy = Math.sin(rad) * r * 0.14;
        group.add(
          new Konva.Arrow({
            points: [ax - dx, ay - dy, ax + dx, ay + dy],
            stroke: '#0369a1',
            fill: '#0369a1',
            strokeWidth: Math.max(1, sw * 0.7),
            pointerLength: r * 0.11,
            pointerWidth: r * 0.1,
            listening: false,
          })
        );
      }
      break;
    }

    case 'wetland-marsh': {
      // Dashed organic marsh boundary
      const pts = [
        -r * 0.9, r * 0.05,
        -r * 0.62, -r * 0.5,
        0, -r * 0.6,
        r * 0.68, -r * 0.44,
        r * 0.92, r * 0.08,
        r * 0.56, r * 0.54,
        -r * 0.12, r * 0.6,
        -r * 0.7, r * 0.44,
      ];
      group.add(
        new Konva.Line({
          points: pts,
          closed: true,
          tension: 0.42,
          fill: fill || '#ccfbf1',
          stroke,
          strokeWidth: sw * 0.95,
          dash: [6, 4],
        })
      );
      // Classic architectural marsh grass / reed tufts
      const tufts = [
        [-r * 0.42, -r * 0.12],
        [r * 0.24, -r * 0.2],
        [-r * 0.08, r * 0.22],
        [r * 0.46, r * 0.2],
      ];
      for (const [tx, ty] of tufts) {
        group.add(
          new Konva.Line({
            points: [tx - r * 0.14, ty + r * 0.06, tx + r * 0.14, ty + r * 0.06],
            stroke: '#0f766e',
            strokeWidth: Math.max(0.9, sw * 0.6),
            lineCap: 'round',
            listening: false,
          })
        );
        for (const ox of [-r * 0.08, 0, r * 0.08]) {
          group.add(
            new Konva.Line({
              points: [tx + ox * 0.6, ty + r * 0.05, tx + ox * 1.15, ty - r * 0.14],
              stroke: '#0f766e',
              strokeWidth: Math.max(0.9, sw * 0.6),
              lineCap: 'round',
              listening: false,
            })
          );
        }
      }
      break;
    }

    case 'tree-existing': {
      // Soft offset ground shadow
      group.add(
        new Konva.Circle({
          x: r * 0.09,
          y: r * 0.1,
          radius: r * 0.72,
          fill: '#0f172a',
          opacity: 0.12,
          listening: false,
        })
      );
      // Scalloped architectural tree canopy
      const lobes = 14;
      const canopyPts: number[] = [];
      for (let i = 0; i < lobes; i++) {
        const angle = (i / lobes) * Math.PI * 2;
        const rad = r * (i % 2 === 0 ? 0.76 : 0.63);
        canopyPts.push(Math.cos(angle) * rad, Math.sin(angle) * rad);
      }
      group.add(
        new Konva.Line({
          points: canopyPts,
          closed: true,
          tension: 0.35,
          fill: fill || '#dcfce7',
          stroke,
          strokeWidth: sw,
        })
      );
      // Subtle interior crown ribs
      for (let i = 0; i < 6; i++) {
        const angle = (i / 6) * Math.PI * 2 + 0.25;
        group.add(
          new Konva.Line({
            points: [
              Math.cos(angle) * r * 0.1,
              Math.sin(angle) * r * 0.1,
              Math.cos(angle) * r * 0.48,
              Math.sin(angle) * r * 0.48,
            ],
            stroke: '#15803d',
            strokeWidth: Math.max(0.75, sw * 0.5),
            opacity: 0.45,
            lineCap: 'round',
            listening: false,
          })
        );
      }
      // Center trunk dot
      group.add(
        new Konva.Circle({
          radius: Math.max(2.2, r * 0.09),
          fill: '#14532d',
          listening: false,
        })
      );
      break;
    }

    case 'tree-cluster': {
      const trees: [number, number, number][] = [
        [-r * 0.38, -r * 0.16, r * 0.48],
        [r * 0.28, -r * 0.24, r * 0.46],
        [r * 0.36, r * 0.26, r * 0.4],
        [-r * 0.18, r * 0.32, r * 0.44],
        [r * 0.02, -r * 0.02, r * 0.42],
      ];
      // Soft shadows first
      for (const [cx, cy, cr] of trees) {
        group.add(
          new Konva.Circle({
            x: cx + r * 0.06,
            y: cy + r * 0.07,
            radius: cr,
            fill: '#0f172a',
            opacity: 0.1,
            listening: false,
          })
        );
      }
      // Canopy circles
      for (const [cx, cy, cr] of trees) {
        group.add(
          new Konva.Circle({
            x: cx,
            y: cy,
            radius: cr,
            fill: fill || '#bbf7d0',
            stroke,
            strokeWidth: sw * 0.85,
            opacity: 0.94,
          })
        );
      }
      // Trunk center dots
      for (const [cx, cy] of trees) {
        group.add(
          new Konva.Circle({
            x: cx,
            y: cy,
            radius: Math.max(1.8, r * 0.055),
            fill: '#166534',
            listening: false,
          })
        );
      }
      break;
    }

    case 'shrub-vegetation': {
      const shrubs: [number, number, number][] = [
        [-r * 0.56, r * 0.06, r * 0.32],
        [-r * 0.18, -r * 0.1, r * 0.36],
        [r * 0.24, -r * 0.06, r * 0.34],
        [r * 0.6, r * 0.08, r * 0.28],
        [-r * 0.04, r * 0.2, r * 0.28],
      ];
      for (const [sx, sy, sr] of shrubs) {
        group.add(
          new Konva.Circle({
            x: sx,
            y: sy,
            radius: sr,
            fill: fill || '#d9f99d',
            stroke,
            strokeWidth: sw * 0.8,
          })
        );
      }
      // Fine foliage stipple dots
      const dots = [
        [-r * 0.52, 0], [-r * 0.22, -r * 0.16], [-r * 0.08, r * 0.04],
        [r * 0.22, -r * 0.12], [r * 0.32, r * 0.08], [r * 0.58, r * 0.04],
      ];
      for (const [dx, dy] of dots) {
        group.add(
          new Konva.Circle({
            x: dx,
            y: dy,
            radius: Math.max(1.2, r * 0.04),
            fill: '#4d7c0f',
            opacity: 0.7,
            listening: false,
          })
        );
      }
      break;
    }

    case 'rock-outcrop': {
      // Faceted boulder outer polygon
      const rockPts = [
        -r * 0.82, r * 0.18,
        -r * 0.64, -r * 0.42,
        -r * 0.06, -r * 0.62,
        r * 0.58, -r * 0.38,
        r * 0.84, r * 0.14,
        r * 0.42, r * 0.54,
        -r * 0.34, r * 0.52,
      ];
      group.add(
        new Konva.Line({
          points: rockPts,
          closed: true,
          fill: fill || '#e2e8f0',
          stroke,
          strokeWidth: sw,
          lineJoin: 'round',
        })
      );
      // Angular topographic ridge lines
      const facets: number[][] = [
        [-r * 0.64, -r * 0.42, -r * 0.1, -r * 0.06, r * 0.58, -r * 0.38],
        [-r * 0.1, -r * 0.06, -r * 0.34, r * 0.52],
        [-r * 0.1, -r * 0.06, r * 0.42, r * 0.54],
      ];
      for (const f of facets) {
        group.add(
          new Konva.Line({
            points: f,
            stroke,
            strokeWidth: Math.max(0.85, sw * 0.6),
            opacity: 0.6,
            lineCap: 'round',
            listening: false,
          })
        );
      }
      break;
    }

    case 'slope-contour': {
      // Three stepped topographic contour arcs
      for (let i = 0; i < 3; i++) {
        const yOff = -r * 0.42 + i * r * 0.38;
        const span = r * (0.68 + i * 0.12);
        group.add(
          new Konva.Line({
            points: [
              -span, yOff + r * 0.1,
              -span * 0.35, yOff - r * 0.12,
              span * 0.35, yOff + r * 0.06,
              span, yOff - r * 0.1,
            ],
            tension: 0.45,
            stroke,
            strokeWidth: Math.max(1.1, sw * (0.85 - i * 0.12)),
            opacity: 0.9 - i * 0.12,
            lineCap: 'round',
          })
        );
      }
      // Downhill slope arrow
      group.add(
        new Konva.Arrow({
          points: [0, -r * 0.52, 0, r * 0.56],
          stroke: '#b45309',
          fill: '#b45309',
          strokeWidth: Math.max(1.6, sw),
          pointerLength: r * 0.22,
          pointerWidth: r * 0.18,
          listening: false,
        })
      );
      group.add(
        new Konva.Text({
          x: -r * 0.6,
          y: r * 0.6,
          width: r * 1.2,
          align: 'center',
          text: 'SLOPE',
          fontFamily: monoFont,
          fontSize: Math.max(9, r * 0.22),
          fontStyle: 'bold',
          fill: '#92400e',
          listening: false,
        })
      );
      break;
    }

    case 'custom-image': {
      const box = r * 1.85;
      const img = getCachedStampImage(entity.customImageSrc, () => {
        group.getLayer()?.batchDraw();
      });
      const aspect =
        entity.customImageAspect && entity.customImageAspect > 0.05
          ? entity.customImageAspect
          : img && img.naturalHeight > 0
            ? img.naturalWidth / img.naturalHeight
            : 1;
      const drawW = aspect >= 1 ? box : box * aspect;
      const drawH = aspect >= 1 ? box / aspect : box;

      if (img) {
        group.add(
          new Konva.Image({
            x: -drawW / 2,
            y: -drawH / 2,
            width: drawW,
            height: drawH,
            image: img,
          })
        );
      } else {
        group.add(
          new Konva.Rect({
            x: -r * 0.72,
            y: -r * 0.72,
            width: r * 1.44,
            height: r * 1.44,
            cornerRadius: 4,
            fill: '#f1f5f9',
            stroke,
            strokeWidth: Math.max(1, sw * 0.8),
            dash: [5, 4],
          })
        );
        group.add(
          new Konva.Text({
            x: -r * 0.7,
            y: -6,
            width: r * 1.4,
            align: 'center',
            text: 'PNG',
            fontFamily: monoFont,
            fontSize: Math.max(9, r * 0.24),
            fontStyle: '700',
            fill: '#64748b',
            listening: false,
          })
        );
      }

      if (entity.showLabel !== false && entity.label?.trim()) {
        const labelText = entity.label.trim();
        const fontSize = Math.max(9.5, Math.min(14, r * 0.25));
        const labelW = Math.max(90, labelText.length * fontSize * 0.68 + 16);
        group.add(
          new Konva.Text({
            x: -labelW / 2,
            y: drawH / 2 + 5,
            width: labelW,
            align: 'center',
            text: labelText,
            fontFamily: sansFont,
            fontSize,
            fontStyle: '600',
            fill: isSelected ? '#1d4ed8' : isSketch ? SKETCH_INK_LIGHT : '#0f172a',
            listening: false,
          })
        );
      }
      break;
    }
  }
}
