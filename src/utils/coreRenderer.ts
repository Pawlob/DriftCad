import Konva from 'konva';
import type { CoreEntity, CoreKind } from '../types/cad';
import {
  SKETCH_FONT_FAMILY,
  SKETCH_INK_LIGHT,
  formatDraftingText,
} from './sketchStyle';

export interface CoreDefinition {
  kind: CoreKind;
  label: string;
  shortLabel: string;
  defaultWidthM: number;
  defaultDepthM: number;
  defaultFill: string;
  defaultStroke: string;
  defaultRiserCount?: number;
  description: string;
}

export const CORE_LIBRARY: CoreDefinition[] = [
  {
    kind: 'stair-uturn',
    label: 'U-Turn Stair Core',
    shortLabel: 'U-Stair',
    defaultWidthM: 3.0,
    defaultDepthM: 5.4,
    defaultFill: '#f1f5f9',
    defaultStroke: '#334155',
    defaultRiserCount: 20,
    description: 'Two-flight return egress stair with mid-landing',
  },
  {
    kind: 'stair-straight',
    label: 'Straight Stair Flight',
    shortLabel: 'Stair',
    defaultWidthM: 1.4,
    defaultDepthM: 4.8,
    defaultFill: '#f1f5f9',
    defaultStroke: '#334155',
    defaultRiserCount: 16,
    description: 'Single-run circulation stair with direction arrow',
  },
  {
    kind: 'stair-lshape',
    label: 'L-Shape Stair Core',
    shortLabel: 'L-Stair',
    defaultWidthM: 3.4,
    defaultDepthM: 3.4,
    defaultFill: '#f1f5f9',
    defaultStroke: '#334155',
    defaultRiserCount: 18,
    description: 'Quarter-turn corner stair with square landing',
  },
  {
    kind: 'elevator',
    label: 'Elevator Shaft',
    shortLabel: 'Elevator',
    defaultWidthM: 2.2,
    defaultDepthM: 2.4,
    defaultFill: '#e2e8f0',
    defaultStroke: '#1e293b',
    description: 'Passenger lift shaft with X-symbol and door notch',
  },
  {
    kind: 'wet-core',
    label: 'Wet Core / Restrooms',
    shortLabel: 'WC Core',
    defaultWidthM: 4.8,
    defaultDepthM: 3.2,
    defaultFill: '#e0f2fe',
    defaultStroke: '#0369a1',
    description: 'Restroom block with WC stalls and vanity fixtures',
  },
  {
    kind: 'reception',
    label: 'Reception Desk',
    shortLabel: 'Reception',
    defaultWidthM: 3.8,
    defaultDepthM: 1.5,
    defaultFill: '#fef3c7',
    defaultStroke: '#b45309',
    description: 'Lobby welcome counter with curved front edge',
  },
  {
    kind: 'seating',
    label: 'Seating Cluster',
    shortLabel: 'Seating',
    defaultWidthM: 3.2,
    defaultDepthM: 2.6,
    defaultFill: '#f8fafc',
    defaultStroke: '#475569',
    description: 'Meeting table or lounge sofa cluster',
  },
  {
    kind: 'tree',
    label: 'Landscape Tree',
    shortLabel: 'Tree',
    defaultWidthM: 4.2,
    defaultDepthM: 4.2,
    defaultFill: '#dcfce7',
    defaultStroke: '#15803d',
    description: 'Architectural canopy plan symbol and planter',
  },
];

export function getCoreDefinition(kind: CoreKind): CoreDefinition {
  return CORE_LIBRARY.find((c) => c.kind === kind) ?? CORE_LIBRARY[0];
}

/**
 * Populate a Konva.Group (centered at local 0,0, already rotated & opacity-set)
 * with architectural CAD linework for stairs, elevators, wet cores, furniture, and trees.
 */
export function populateCoreGroup(
  group: Konva.Group,
  entity: CoreEntity,
  pxPerM: number,
  isSelected: boolean,
  isSketch = false
) {
  const w = Math.max(14, entity.widthM * pxPerM);
  const d = Math.max(14, entity.depthM * pxPerM);
  const hw = w / 2;
  const hd = d / 2;
  const stroke = isSelected
    ? '#1d4ed8'
    : isSketch
      ? SKETCH_INK_LIGHT
      : entity.style.stroke;
  const fill = entity.style.fill;
  const sw = Math.max(isSketch ? 1.4 : 1.1, entity.style.strokeWidth);
  const risers = Math.max(6, Math.min(40, entity.riserCount ?? 18));
  const dirLabel = entity.direction ?? 'UP';
  const labelFont = isSketch ? SKETCH_FONT_FAMILY : 'IBM Plex Mono, monospace';

  if (isSelected) {
    group.add(
      new Konva.Rect({
        x: -hw - 4,
        y: -hd - 4,
        width: w + 8,
        height: d + 8,
        stroke: '#1d4ed8',
        strokeWidth: 1.2,
        dash: [4, 3],
        cornerRadius: 2,
        listening: false,
      })
    );
  }

  switch (entity.coreKind) {
    case 'stair-straight': {
      group.add(
        new Konva.Rect({
          x: -hw,
          y: -hd,
          width: w,
          height: d,
          fill,
          stroke,
          strokeWidth: sw * 1.2,
        })
      );
      const count = Math.max(4, Math.min(28, risers));
      const stepY = d / count;
      for (let i = 1; i < count; i++) {
        group.add(
          new Konva.Line({
            points: [-hw, -hd + i * stepY, hw, -hd + i * stepY],
            stroke,
            strokeWidth: 0.9,
            opacity: 0.78,
            listening: false,
          })
        );
      }
      // Center walk arrow
      group.add(
        new Konva.Arrow({
          points: [0, hd - stepY * 1.2, 0, -hd + stepY * 1.2],
          stroke,
          fill: stroke,
          strokeWidth: Math.max(1, sw * 0.9),
          pointerLength: Math.min(9, w * 0.28),
          pointerWidth: Math.min(8, w * 0.25),
          listening: false,
        })
      );
      group.add(
        new Konva.Text({
          x: -hw,
          y: hd - 14,
          width: w,
          align: 'center',
          text: dirLabel,
          fontSize: Math.max(7.5, Math.min(10, w * 0.22)),
          fontFamily: labelFont,
          fontStyle: '700',
          fill: stroke,
          listening: false,
        })
      );
      break;
    }

    case 'stair-uturn': {
      group.add(
        new Konva.Rect({
          x: -hw,
          y: -hd,
          width: w,
          height: d,
          fill,
          stroke,
          strokeWidth: sw * 1.25,
        })
      );
      const landingDepth = Math.max(d * 0.26, Math.min(w * 0.45, d * 0.36));
      const flightLen = d - landingDepth;
      const midGap = Math.max(2, w * 0.08);
      const flightW = (w - midGap) / 2;
      const treadsPerFlight = Math.max(4, Math.round(risers / 2));
      const stepY = flightLen / treadsPerFlight;

      // Landing divider
      group.add(
        new Konva.Line({
          points: [-hw, -hd + landingDepth, hw, -hd + landingDepth],
          stroke,
          strokeWidth: sw,
          listening: false,
        })
      );
      // Central stairwell gap walls
      group.add(
        new Konva.Rect({
          x: -midGap / 2,
          y: -hd + landingDepth,
          width: midGap,
          height: flightLen,
          fill: '#ffffff',
          stroke,
          strokeWidth: sw * 0.85,
          listening: false,
        })
      );

      // Left & right treads
      for (let i = 1; i < treadsPerFlight; i++) {
        const y = -hd + landingDepth + i * stepY;
        group.add(
          new Konva.Line({
            points: [-hw, y, -midGap / 2, y],
            stroke,
            strokeWidth: 0.85,
            opacity: 0.78,
            listening: false,
          })
        );
        group.add(
          new Konva.Line({
            points: [midGap / 2, y, hw, y],
            stroke,
            strokeWidth: 0.85,
            opacity: 0.78,
            listening: false,
          })
        );
      }

      // Return path arrow
      const cxL = -hw + flightW / 2;
      const cxR = hw - flightW / 2;
      group.add(
        new Konva.Arrow({
          points: [
            cxL,
            hd - 6,
            cxL,
            -hd + landingDepth * 0.5,
            cxR,
            -hd + landingDepth * 0.5,
            cxR,
            hd - 8,
          ],
          stroke,
          fill: stroke,
          strokeWidth: 1.05,
          pointerLength: 6,
          pointerWidth: 5,
          listening: false,
        })
      );
      group.add(
        new Konva.Text({
          x: -hw,
          y: -hd + 3,
          width: w,
          align: 'center',
          text: `${dirLabel} · ${risers}R`,
          fontSize: Math.max(7.5, Math.min(9.5, w * 0.14)),
          fontFamily: labelFont,
          fontStyle: isSketch ? '700' : '600',
          fill: stroke,
          listening: false,
        })
      );
      break;
    }

    case 'stair-lshape': {
      group.add(
        new Konva.Rect({
          x: -hw,
          y: -hd,
          width: w,
          height: d,
          fill,
          stroke,
          strokeWidth: sw * 1.25,
        })
      );
      const landW = w * 0.42;
      const landH = d * 0.42;
      // Corner landing square top-left
      group.add(
        new Konva.Rect({
          x: -hw,
          y: -hd,
          width: landW,
          height: landH,
          fill: '#e2e8f0',
          stroke,
          strokeWidth: sw * 0.9,
          listening: false,
        })
      );
      const perLeg = Math.max(4, Math.round(risers / 2));
      // Vertical leg (below landing)
      const dy = (d - landH) / perLeg;
      for (let i = 1; i < perLeg; i++) {
        group.add(
          new Konva.Line({
            points: [-hw, -hd + landH + i * dy, -hw + landW, -hd + landH + i * dy],
            stroke,
            strokeWidth: 0.85,
            listening: false,
          })
        );
      }
      // Horizontal leg (right of landing)
      const dx = (w - landW) / perLeg;
      for (let i = 1; i < perLeg; i++) {
        group.add(
          new Konva.Line({
            points: [-hw + landW + i * dx, -hd, -hw + landW + i * dx, -hd + landH],
            stroke,
            strokeWidth: 0.85,
            listening: false,
          })
        );
      }
      // Inner void block bottom-right
      group.add(
        new Konva.Rect({
          x: -hw + landW,
          y: -hd + landH,
          width: w - landW,
          height: d - landH,
          fill: '#ffffff',
          stroke,
          strokeWidth: sw * 0.75,
          dash: [3, 2],
          listening: false,
        })
      );
      // L-shaped arrow
      group.add(
        new Konva.Arrow({
          points: [
            -hw + landW / 2,
            hd - 5,
            -hw + landW / 2,
            -hd + landH / 2,
            hw - 5,
            -hd + landH / 2,
          ],
          stroke,
          fill: stroke,
          strokeWidth: 1.05,
          pointerLength: 6,
          pointerWidth: 5,
          listening: false,
        })
      );
      group.add(
        new Konva.Text({
          x: -hw + landW + 2,
          y: -hd + landH + 4,
          width: w - landW - 4,
          align: 'center',
          text: `${dirLabel}\n${risers}R`,
          fontSize: Math.max(7.5, Math.min(9.5, w * 0.14)),
          fontFamily: labelFont,
          fontStyle: isSketch ? '700' : '600',
          fill: stroke,
          listening: false,
        })
      );
      break;
    }

    case 'elevator': {
      // Heavy shaft enclosure
      group.add(
        new Konva.Rect({
          x: -hw,
          y: -hd,
          width: w,
          height: d,
          fill,
          stroke,
          strokeWidth: sw * 1.6,
        })
      );
      // Inner cab clearance
      const pad = Math.min(w, d) * 0.12;
      group.add(
        new Konva.Rect({
          x: -hw + pad,
          y: -hd + pad,
          width: w - pad * 2,
          height: d - pad * 2,
          stroke,
          strokeWidth: 0.9,
          opacity: 0.7,
          listening: false,
        })
      );
      // Diagonal X shaft symbol
      group.add(
        new Konva.Line({
          points: [-hw + pad, -hd + pad, hw - pad, hd - pad],
          stroke,
          strokeWidth: 1.1,
          listening: false,
        })
      );
      group.add(
        new Konva.Line({
          points: [hw - pad, -hd + pad, -hw + pad, hd - pad],
          stroke,
          strokeWidth: 1.1,
          listening: false,
        })
      );
      // Door notch on bottom edge
      const doorW = Math.min(w * 0.55, w - pad * 2);
      group.add(
        new Konva.Line({
          points: [-doorW / 2, hd, doorW / 2, hd],
          stroke: '#ffffff',
          strokeWidth: sw * 2.2,
          listening: false,
        })
      );
      group.add(
        new Konva.Line({
          points: [-doorW / 2, hd - 2, -doorW / 6, hd - 2],
          stroke,
          strokeWidth: 1.6,
          listening: false,
        })
      );
      group.add(
        new Konva.Line({
          points: [doorW / 6, hd - 2, doorW / 2, hd - 2],
          stroke,
          strokeWidth: 1.6,
          listening: false,
        })
      );
      group.add(
        new Konva.Text({
          x: -hw,
          y: -6,
          width: w,
          align: 'center',
          text: 'LIFT',
          fontSize: Math.max(7.5, Math.min(10, w * 0.2)),
          fontFamily: labelFont,
          fontStyle: '700',
          fill: stroke,
          listening: false,
        })
      );
      break;
    }

    case 'wet-core': {
      group.add(
        new Konva.Rect({
          x: -hw,
          y: -hd,
          width: w,
          height: d,
          fill,
          stroke,
          strokeWidth: sw * 1.4,
        })
      );
      // Chase pipe wall band along top
      const chaseH = Math.max(5, d * 0.14);
      group.add(
        new Konva.Rect({
          x: -hw,
          y: -hd,
          width: w,
          height: chaseH,
          fill: '#bae6fd',
          stroke,
          strokeWidth: 0.9,
          listening: false,
        })
      );
      // Partition stalls
      const stalls = Math.max(2, Math.min(5, Math.round(entity.widthM / 1.4)));
      const stallW = w / stalls;
      for (let i = 1; i < stalls; i++) {
        group.add(
          new Konva.Line({
            points: [-hw + i * stallW, -hd + chaseH, -hw + i * stallW, hd * 0.28],
            stroke,
            strokeWidth: 0.9,
            listening: false,
          })
        );
      }
      // Toilet bowl ovals inside each stall
      for (let i = 0; i < stalls; i++) {
        const cx = -hw + i * stallW + stallW / 2;
        const cy = -hd + chaseH + Math.min(14, d * 0.22);
        group.add(
          new Konva.Ellipse({
            x: cx,
            y: cy,
            radiusX: Math.max(2.5, stallW * 0.18),
            radiusY: Math.max(3.5, Math.min(8, d * 0.13)),
            fill: '#ffffff',
            stroke,
            strokeWidth: 0.8,
            listening: false,
          })
        );
      }
      // Vanity sinks along bottom
      const sinkCount = Math.max(2, stalls - 1);
      const vanityH = Math.max(6, d * 0.2);
      group.add(
        new Konva.Rect({
          x: -hw + 2,
          y: hd - vanityH - 2,
          width: w - 4,
          height: vanityH,
          fill: '#ffffff',
          stroke,
          strokeWidth: 0.8,
          listening: false,
        })
      );
      for (let i = 0; i < sinkCount; i++) {
        const cx = -hw + ((i + 0.5) / sinkCount) * w;
        group.add(
          new Konva.Circle({
            x: cx,
            y: hd - vanityH / 2 - 2,
            radius: Math.max(2, Math.min(5, vanityH * 0.32)),
            stroke,
            strokeWidth: 0.8,
            listening: false,
          })
        );
      }
      group.add(
        new Konva.Text({
          x: -hw,
          y: hd * 0.26,
          width: w,
          align: 'center',
          text: formatDraftingText(entity.label || 'WC', isSketch),
          fontSize: Math.max(7.5, Math.min(9.5, w * 0.14)),
          fontFamily: labelFont,
          fontStyle: isSketch ? '700' : '600',
          fill: stroke,
          listening: false,
        })
      );
      break;
    }

    case 'reception': {
      // Softly curved front desk counter
      group.add(
        new Konva.Rect({
          x: -hw,
          y: -hd,
          width: w,
          height: d,
          fill,
          stroke,
          strokeWidth: sw * 1.25,
          cornerRadius: [Math.min(w, d) * 0.45, Math.min(w, d) * 0.45, 2, 2],
        })
      );
      group.add(
        new Konva.Rect({
          x: -hw + 6,
          y: -hd + d * 0.38,
          width: Math.max(6, w - 12),
          height: Math.max(4, d * 0.52),
          fill: '#ffffff',
          stroke,
          strokeWidth: 0.8,
          opacity: 0.75,
          listening: false,
        })
      );
      group.add(
        new Konva.Text({
          x: -hw,
          y: -hd + 3,
          width: w,
          align: 'center',
          text: 'RECEPTION',
          fontSize: Math.max(7, Math.min(9, d * 0.32)),
          fontFamily: labelFont,
          fontStyle: '700',
          fill: stroke,
          listening: false,
        })
      );
      break;
    }

    case 'seating': {
      // Central conference/lounge table
      const tw = w * 0.62;
      const th = d * 0.52;
      group.add(
        new Konva.Rect({
          x: -tw / 2,
          y: -th / 2,
          width: tw,
          height: th,
          fill,
          stroke,
          strokeWidth: sw * 1.1,
          cornerRadius: 4,
        })
      );
      // Chairs around top & bottom
      const chairCols = Math.max(2, Math.min(5, Math.round(entity.widthM / 1.1)));
      const cw = Math.max(5, Math.min(10, (tw / chairCols) * 0.65));
      const ch = Math.max(4, Math.min(8, (d - th) * 0.34));
      for (let i = 0; i < chairCols; i++) {
        const cx = -tw / 2 + ((i + 0.5) / chairCols) * tw;
        group.add(
          new Konva.Rect({
            x: cx - cw / 2,
            y: -th / 2 - ch - 3,
            width: cw,
            height: ch,
            cornerRadius: 2,
            fill: '#e2e8f0',
            stroke,
            strokeWidth: 0.8,
            listening: false,
          })
        );
        group.add(
          new Konva.Rect({
            x: cx - cw / 2,
            y: th / 2 + 3,
            width: cw,
            height: ch,
            cornerRadius: 2,
            fill: '#e2e8f0',
            stroke,
            strokeWidth: 0.8,
            listening: false,
          })
        );
      }
      // End chairs
      group.add(
        new Konva.Rect({
          x: -tw / 2 - ch - 3,
          y: -cw / 2,
          width: ch,
          height: cw,
          cornerRadius: 2,
          fill: '#e2e8f0',
          stroke,
          strokeWidth: 0.8,
          listening: false,
        })
      );
      group.add(
        new Konva.Rect({
          x: tw / 2 + 3,
          y: -cw / 2,
          width: ch,
          height: cw,
          cornerRadius: 2,
          fill: '#e2e8f0',
          stroke,
          strokeWidth: 0.8,
          listening: false,
        })
      );
      break;
    }

    case 'tree': {
      const r = Math.min(hw, hd);
      // Organic scalloped architectural canopy ring
      const lobes = 10;
      const pts: number[] = [];
      for (let i = 0; i < lobes * 2; i++) {
        const angle = (i / (lobes * 2)) * Math.PI * 2;
        const rad = i % 2 === 0 ? r * 0.98 : r * 0.84;
        pts.push(Math.cos(angle) * rad, Math.sin(angle) * rad);
      }
      group.add(
        new Konva.Line({
          points: pts,
          closed: true,
          tension: 0.45,
          fill,
          stroke,
          strokeWidth: sw,
        })
      );
      // Subtle radial branch lines
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.25;
        group.add(
          new Konva.Line({
            points: [0, 0, Math.cos(a) * r * 0.52, Math.sin(a) * r * 0.52],
            stroke,
            strokeWidth: 0.8,
            opacity: 0.5,
            listening: false,
          })
        );
      }
      // Trunk dot
      group.add(
        new Konva.Circle({
          radius: Math.max(2.2, r * 0.12),
          fill: '#78350f',
          stroke: '#ffffff',
          strokeWidth: 0.8,
          listening: false,
        })
      );
      break;
    }
  }
}
