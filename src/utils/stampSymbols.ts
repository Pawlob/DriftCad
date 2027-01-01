import type { SeasonPreset, StampKind } from '../types/cad';
import { SKETCH_FONT_FAMILY, SKETCH_INK_LIGHT } from './sketchStyle';

export interface StampDrawOptions {
  radius: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  seasonPreset?: SeasonPreset;
  isSketch?: boolean;
  compact?: boolean;
  customImage?: HTMLImageElement | null;
  customImageAspect?: number;
  showLabelText?: boolean;
}

const imageCache = new Map<string, HTMLImageElement>();
const loadingCallbacks = new Map<string, Set<() => void>>();

/**
 * Retrieve a cached HTMLImageElement for a data URL / image src.
 * Calls `onLoad` once when the image finishes decoding so canvas/sheet previews can redraw.
 */
export function getCachedStampImage(
  src: string | undefined,
  onLoad?: () => void
): HTMLImageElement | null {
  if (!src || typeof Image === 'undefined') return null;
  const cached = imageCache.get(src);
  if (cached) {
    if (cached.complete && cached.naturalWidth > 0) {
      return cached;
    }
    if (onLoad) {
      let set = loadingCallbacks.get(src);
      if (!set) {
        set = new Set();
        loadingCallbacks.set(src, set);
      }
      set.add(onLoad);
    }
    return null;
  }

  const img = new Image();
  img.crossOrigin = 'anonymous';
  if (onLoad) {
    loadingCallbacks.set(src, new Set([onLoad]));
  }
  img.onload = () => {
    const cbs = loadingCallbacks.get(src);
    loadingCallbacks.delete(src);
    cbs?.forEach((cb) => cb());
  };
  img.onerror = () => {
    loadingCallbacks.delete(src);
  };
  imageCache.set(src, img);
  img.src = src;
  return img.complete && img.naturalWidth > 0 ? img : null;
}

/**
 * Draw a Catmull-Rom-like closed smooth curve matching Konva tension ≈ 0.4.
 */
function traceClosedSmooth(
  ctx: CanvasRenderingContext2D,
  pts: [number, number][],
  tension = 0.35
) {
  if (pts.length < 3) return;
  const n = pts.length;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const cp1x = p1[0] + (p2[0] - p0[0]) * (tension / 2);
    const cp1y = p1[1] + (p2[1] - p0[1]) * (tension / 2);
    const cp2x = p2[0] - (p3[0] - p1[0]) * (tension / 2);
    const cp2y = p2[1] - (p3[1] - p1[1]) * (tension / 2);
    ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2[0], p2[1]);
  }
  ctx.closePath();
}

function traceOpenSmooth(
  ctx: CanvasRenderingContext2D,
  pts: [number, number][],
  tension = 0.38
) {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1[0] + (p2[0] - p0[0]) * (tension / 2);
    const cp1y = p1[1] + (p2[1] - p0[1]) * (tension / 2);
    const cp2x = p2[0] - (p3[0] - p1[0]) * (tension / 2);
    const cp2y = p2[1] - (p3[1] - p1[1]) * (tension / 2);
    ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2[0], p2[1]);
  }
}

function drawArrow2D(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  headLen: number,
  headW: number,
  color: string,
  lineWidth: number,
  dash?: number[]
) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const bx = x2 - Math.cos(angle) * headLen * 0.72;
  const by = y2 - Math.sin(angle) * headLen * 0.72;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  if (dash && dash.length > 0) ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(bx, by);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(
    x2 - headLen * Math.cos(angle) + (headW / 2) * Math.sin(angle),
    y2 - headLen * Math.sin(angle) - (headW / 2) * Math.cos(angle)
  );
  ctx.lineTo(
    x2 - headLen * Math.cos(angle) - (headW / 2) * Math.sin(angle),
    y2 - headLen * Math.sin(angle) + (headW / 2) * Math.cos(angle)
  );
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Shared Canvas2D architectural sketch symbol renderer centered at local (0, 0).
 * Used by Sheet Composer, Sheet Legend swatches, and PDF exports so every symbol matches the canvas sketch art.
 */
export function drawStampSymbol2D(
  ctx: CanvasRenderingContext2D,
  kind: StampKind,
  opts: StampDrawOptions
): void {
  const r = Math.max(2, opts.radius);
  const isSketch = opts.isSketch ?? true;
  const compact = Boolean(opts.compact);
  const stroke = isSketch && !compact ? SKETCH_INK_LIGHT : opts.stroke ?? '#0f172a';
  const accentStroke = opts.stroke ?? '#0f172a';
  const fill = opts.fill ?? '#e2e8f0';
  const sw = Math.max(compact ? 0.65 : 0.7, opts.strokeWidth ?? r * (compact ? 0.14 : 0.065));
  const sansFont = isSketch ? SKETCH_FONT_FAMILY : '"Plus Jakarta Sans", sans-serif';
  const monoFont = isSketch ? SKETCH_FONT_FAMILY : '"IBM Plex Mono", monospace';
  const showText = opts.showLabelText ?? !compact;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (kind) {
    case 'north-arrow': {
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = sw * 0.9;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, -r * 0.68);
      ctx.lineTo(-r * 0.24, r * 0.34);
      ctx.lineTo(0, r * 0.14);
      ctx.closePath();
      ctx.fillStyle = stroke;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, -r * 0.68);
      ctx.lineTo(r * 0.24, r * 0.34);
      ctx.lineTo(0, r * 0.14);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = Math.max(0.6, sw * 0.8);
      ctx.stroke();

      if (showText) {
        ctx.fillStyle = stroke;
        ctx.font = `700 ${Math.max(5, r * 0.32)}px ${sansFont}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText('N', 0, -r * 0.82);
      }
      break;
    }

    case 'sun-path': {
      const season: SeasonPreset = opts.seasonPreset ?? 'summer';
      const spread =
        season === 'summer' ? 1.05 : season === 'winter' ? 0.62 : 0.84;
      const startDeg = 180 - 70 * spread;
      const endDeg = 180 + 70 * spread;
      const arcR = r * 0.92;
      const yScale = season === 'winter' ? 0.62 : 0.85;

      // Horizon baseline
      ctx.save();
      ctx.strokeStyle = accentStroke;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = Math.max(0.5, sw * 0.65);
      ctx.setLineDash([r * 0.14, r * 0.12]);
      ctx.beginPath();
      ctx.moveTo(-arcR, compact ? -r * 0.28 : 0);
      ctx.lineTo(arcR, compact ? -r * 0.28 : 0);
      ctx.stroke();
      ctx.restore();

      // Solar arc
      const pts: [number, number][] = [];
      const steps = 24;
      const baseShift = compact ? -r * 0.28 : 0;
      for (let i = 0; i <= steps; i++) {
        const deg = startDeg + ((endDeg - startDeg) * i) / steps;
        const rad = (deg * Math.PI) / 180;
        pts.push([
          Math.sin(rad) * arcR,
          -Math.cos(rad) * arcR * yScale + baseShift,
        ]);
      }
      ctx.save();
      ctx.strokeStyle = accentStroke;
      ctx.lineWidth = sw * 1.15;
      if (season === 'winter') ctx.setLineDash([r * 0.2, r * 0.12]);
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.stroke();
      ctx.restore();

      const mid = pts[Math.floor(steps / 2)];
      const markers: [number, number, number][] = [
        [pts[0][0], pts[0][1], r * (compact ? 0.14 : 0.12)],
        [pts[pts.length - 1][0], pts[pts.length - 1][1], r * (compact ? 0.14 : 0.12)],
        [mid[0], mid[1], r * (compact ? 0.24 : 0.2)],
      ];
      for (const [cx, cy, cr] of markers) {
        ctx.beginPath();
        ctx.arc(cx, cy, cr, 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = accentStroke;
        ctx.lineWidth = Math.max(0.55, sw * 0.85);
        ctx.stroke();
      }

      if (showText) {
        ctx.fillStyle = accentStroke;
        ctx.font = `700 ${Math.max(4.5, r * 0.21)}px ${monoFont}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(
          season === 'summer'
            ? 'SUMMER ARC'
            : season === 'winter'
              ? 'WINTER ARC'
              : 'EQUINOX',
          0,
          mid[1] + r * 0.26
        );
      }
      break;
    }

    case 'wind-arrow': {
      for (const offset of [-0.44, 0, 0.44]) {
        const ox = offset * r;
        const h = offset === 0 ? 0.86 : 0.62;
        drawArrow2D(
          ctx,
          ox,
          h * r,
          ox,
          -h * r,
          r * (compact ? 0.34 : 0.26),
          r * (compact ? 0.28 : 0.22),
          accentStroke,
          offset === 0 ? sw * 1.15 : sw * 0.82
        );
      }
      break;
    }

    case 'noise-source': {
      ctx.beginPath();
      ctx.arc(0, compact ? r * 0.3 : 0, r * (compact ? 0.2 : 0.16), 0, Math.PI * 2);
      ctx.fillStyle = accentStroke;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(0.5, sw * 0.5);
      ctx.stroke();

      const oy = compact ? r * 0.3 : 0;
      const start = (-145 * Math.PI) / 180;
      const end = (-35 * Math.PI) / 180;
      for (const [mult, alpha] of [
        [0.44, 1],
        [0.72, 0.78],
        [1.0, 0.55],
      ]) {
        ctx.save();
        ctx.strokeStyle = accentStroke;
        ctx.globalAlpha = alpha;
        ctx.lineWidth = sw * (mult === 0.44 ? 1.15 : 0.85);
        ctx.beginPath();
        ctx.arc(0, oy, r * mult, start, end);
        ctx.stroke();
        ctx.restore();
      }
      break;
    }

    case 'view-good': {
      const oy = r * 0.55;
      const start = (-118 * Math.PI) / 180;
      const end = (-62 * Math.PI) / 180;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, oy);
      ctx.arc(0, oy, r * 1.32, start, end);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.globalAlpha = 0.65;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = accentStroke;
      ctx.lineWidth = sw * 0.9;
      ctx.setLineDash([r * 0.16, r * 0.12]);
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(0, oy, r * 0.15, 0, Math.PI * 2);
      ctx.fillStyle = accentStroke;
      ctx.fill();
      break;
    }

    case 'view-blocked': {
      const oy = r * 0.55;
      const start = (-116 * Math.PI) / 180;
      const end = (-64 * Math.PI) / 180;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, oy);
      ctx.arc(0, oy, r * 1.1, start, end);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.globalAlpha = 0.72;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = accentStroke;
      ctx.lineWidth = sw * 0.85;
      ctx.setLineDash([r * 0.12, r * 0.1]);
      ctx.stroke();
      ctx.restore();

      ctx.strokeStyle = stroke;
      ctx.lineWidth = sw * 1.5;
      ctx.beginPath();
      ctx.moveTo(-r * 0.56, -r * 0.34);
      ctx.lineTo(r * 0.56, -r * 0.34);
      ctx.stroke();

      ctx.strokeStyle = '#b91c1c';
      ctx.lineWidth = sw * 1.25;
      ctx.beginPath();
      ctx.moveTo(-r * 0.2, -r * 0.54);
      ctx.lineTo(r * 0.2, -r * 0.14);
      ctx.moveTo(r * 0.2, -r * 0.54);
      ctx.lineTo(-r * 0.2, -r * 0.14);
      ctx.stroke();
      break;
    }

    case 'access-pedestrian': {
      drawArrow2D(
        ctx,
        0,
        r * 0.72,
        0,
        -r * 0.76,
        r * 0.34,
        r * 0.3,
        accentStroke,
        sw * 1.05,
        [r * 0.16, r * 0.12]
      );
      ctx.beginPath();
      ctx.arc(0, r * 0.72, r * (compact ? 0.28 : 0.24), 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = accentStroke;
      ctx.lineWidth = Math.max(0.55, sw * 0.9);
      ctx.stroke();

      if (!compact) {
        ctx.fillStyle = accentStroke;
        ctx.font = `700 ${Math.max(4.5, r * 0.24)}px ${sansFont}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('P', 0, r * 0.73);
      }
      break;
    }

    case 'access-vehicular': {
      drawArrow2D(
        ctx,
        0,
        r * 0.85,
        0,
        -r * 0.82,
        r * 0.42,
        r * 0.42,
        accentStroke,
        sw * 1.85
      );
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = accentStroke;
      ctx.lineWidth = Math.max(0.55, sw * 0.85);
      ctx.fillRect(-r * 0.26, r * 0.34, r * 0.52, r * 0.34);
      ctx.strokeRect(-r * 0.26, r * 0.34, r * 0.52, r * 0.34);
      if (!compact) {
        ctx.fillStyle = accentStroke;
        ctx.font = `700 ${Math.max(4.5, r * 0.22)}px ${sansFont}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('V', 0, r * 0.52);
      }
      break;
    }

    case 'curb-cut': {
      ctx.beginPath();
      ctx.moveTo(-r * 0.95, r * 0.46);
      ctx.lineTo(-r * 0.52, -r * 0.36);
      ctx.lineTo(r * 0.52, -r * 0.36);
      ctx.lineTo(r * 0.95, r * 0.46);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.globalAlpha = 0.78;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = sw * 1.05;
      ctx.stroke();

      ctx.strokeStyle = stroke;
      ctx.lineWidth = sw * 1.7;
      ctx.beginPath();
      ctx.moveTo(-r * 1.08, r * 0.46);
      ctx.lineTo(-r * 0.95, r * 0.46);
      ctx.lineTo(-r * 0.52, -r * 0.36);
      ctx.moveTo(r * 1.08, r * 0.46);
      ctx.lineTo(r * 0.95, r * 0.46);
      ctx.lineTo(r * 0.52, -r * 0.36);
      ctx.stroke();

      drawArrow2D(ctx, -r * 0.22, r * 0.3, -r * 0.22, -r * 0.24, r * 0.18, r * 0.16, '#0f172a', sw * 0.85);
      drawArrow2D(ctx, r * 0.22, -r * 0.24, r * 0.22, r * 0.3, r * 0.18, r * 0.16, '#0f172a', sw * 0.85);
      break;
    }

    case 'dropoff-loop': {
      const ow = r * 2.04;
      const oh = r * 1.24;
      const rad = oh / 2;
      ctx.beginPath();
      ctx.roundRect(-ow / 2, -oh / 2, ow, oh, rad);
      ctx.fillStyle = fill;
      ctx.globalAlpha = 0.85;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = sw * 1.1;
      ctx.stroke();

      const iw = r * 1.12;
      const ih = r * 0.46;
      ctx.beginPath();
      ctx.roundRect(-iw / 2, -ih / 2, iw, ih, ih / 2);
      ctx.fillStyle = '#dcfce7';
      ctx.fill();
      ctx.strokeStyle = '#15803d';
      ctx.lineWidth = Math.max(0.55, sw * 0.85);
      ctx.stroke();

      if (!compact) {
        drawArrow2D(ctx, -r * 0.42, -r * 0.44, r * 0.42, -r * 0.44, r * 0.16, r * 0.14, '#0f172a', sw * 0.75);
        drawArrow2D(ctx, r * 0.42, r * 0.44, -r * 0.42, r * 0.44, r * 0.16, r * 0.14, '#0f172a', sw * 0.75);
      }
      break;
    }

    case 'crosswalk': {
      ctx.save();
      ctx.fillStyle = 'rgba(51,65,85,0.22)';
      ctx.fillRect(-r * 0.92, -r * 0.5, r * 1.84, r * 1.0);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = Math.max(0.55, sw * 0.85);
      ctx.setLineDash([r * 0.16, r * 0.12]);
      ctx.strokeRect(-r * 0.92, -r * 0.5, r * 1.84, r * 1.0);
      ctx.restore();

      const stripeCount = compact ? 4 : 6;
      const stripeW = (r * 1.62) / stripeCount;
      for (let i = 0; i < stripeCount; i++) {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = stroke;
        ctx.lineWidth = Math.max(0.4, sw * 0.45);
        ctx.fillRect(-r * 0.81 + i * stripeW + stripeW * 0.15, -r * 0.4, stripeW * 0.7, r * 0.8);
        ctx.strokeRect(-r * 0.81 + i * stripeW + stripeW * 0.15, -r * 0.4, stripeW * 0.7, r * 0.8);
      }
      break;
    }

    case 'water-pond': {
      const outerPts: [number, number][] = [
        [-r * 0.92, -r * 0.08],
        [-r * 0.72, -r * 0.56],
        [-r * 0.12, -r * 0.66],
        [r * 0.52, -r * 0.48],
        [r * 0.94, -r * 0.06],
        [r * 0.78, r * 0.46],
        [r * 0.18, r * 0.62],
        [-r * 0.52, r * 0.54],
      ];
      traceClosedSmooth(ctx, outerPts, 0.42);
      ctx.fillStyle = fill || '#bae6fd';
      ctx.fill();
      ctx.strokeStyle = accentStroke;
      ctx.lineWidth = sw;
      ctx.stroke();

      const innerPts: [number, number][] = outerPts.map(([x, y]) => [x * 0.66, y * 0.62]);
      ctx.save();
      traceClosedSmooth(ctx, innerPts, 0.42);
      ctx.strokeStyle = '#0284c7';
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = Math.max(0.45, sw * 0.55);
      if (!isSketch) ctx.setLineDash([r * 0.16, r * 0.1]);
      ctx.stroke();
      ctx.restore();

      const ripples: [number, number, number][] = [
        [-r * 0.42, -r * 0.14, r * 0.1],
        [-r * 0.18, r * 0.12, r * 0.36],
      ];
      ctx.strokeStyle = '#0369a1';
      ctx.lineWidth = Math.max(0.5, sw * 0.58);
      ctx.globalAlpha = 0.68;
      for (const [x1, y1, x2] of ripples) {
        const mx = (x1 + x2) / 2;
        traceOpenSmooth(ctx, [
          [x1, y1],
          [mx - r * 0.06, y1 - r * 0.05],
          [mx + r * 0.06, y1 + r * 0.05],
          [x2, y1],
        ], 0.5);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      break;
    }

    case 'water-stream': {
      const bankPts: [number, number][] = [
        [-r * 1.12, -r * 0.38],
        [-r * 0.48, -r * 0.6],
        [r * 0.15, -r * 0.14],
        [r * 0.68, -r * 0.42],
        [r * 1.12, -r * 0.24],
        [r * 1.12, r * 0.14],
        [r * 0.68, -r * 0.02],
        [r * 0.15, r * 0.28],
        [-r * 0.48, -r * 0.18],
        [-r * 1.12, r * 0.04],
      ];
      traceClosedSmooth(ctx, bankPts, 0.38);
      ctx.fillStyle = fill || '#bae6fd';
      ctx.fill();
      ctx.strokeStyle = accentStroke;
      ctx.lineWidth = sw;
      ctx.stroke();

      ctx.save();
      traceOpenSmooth(ctx, [
        [-r * 0.94, -r * 0.17],
        [-r * 0.46, -r * 0.39],
        [r * 0.15, r * 0.07],
        [r * 0.68, -r * 0.22],
        [r * 0.96, -r * 0.06],
      ], 0.42);
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = Math.max(0.55, sw * 0.68);
      ctx.setLineDash([r * 0.18, r * 0.14]);
      ctx.stroke();
      ctx.restore();
      break;
    }

    case 'wetland-marsh': {
      const pts: [number, number][] = [
        [-r * 0.9, r * 0.05],
        [-r * 0.62, -r * 0.5],
        [0, -r * 0.6],
        [r * 0.68, -r * 0.44],
        [r * 0.92, r * 0.08],
        [r * 0.56, r * 0.54],
        [-r * 0.12, r * 0.6],
        [-r * 0.7, r * 0.44],
      ];
      ctx.save();
      traceClosedSmooth(ctx, pts, 0.42);
      ctx.fillStyle = fill || '#ccfbf1';
      ctx.fill();
      ctx.strokeStyle = accentStroke;
      ctx.lineWidth = sw * 0.95;
      ctx.setLineDash([r * 0.2, r * 0.14]);
      ctx.stroke();
      ctx.restore();

      const tufts: [number, number][] = compact
        ? [[-r * 0.28, r * 0.08], [r * 0.28, 0]]
        : [[-r * 0.42, -r * 0.1], [r * 0.26, -r * 0.18], [-r * 0.06, r * 0.24], [r * 0.44, r * 0.22]];
      ctx.strokeStyle = '#0f766e';
      ctx.lineWidth = Math.max(0.5, sw * 0.6);
      for (const [tx, ty] of tufts) {
        ctx.beginPath();
        ctx.moveTo(tx - r * 0.16, ty + r * 0.08);
        ctx.lineTo(tx + r * 0.16, ty + r * 0.08);
        for (const ox of [-r * 0.09, 0, r * 0.09]) {
          ctx.moveTo(tx + ox * 0.6, ty + r * 0.07);
          ctx.lineTo(tx + ox * 1.15, ty - r * 0.16);
        }
        ctx.stroke();
      }
      break;
    }

    case 'tree-existing': {
      if (!compact) {
        ctx.beginPath();
        ctx.arc(r * 0.09, r * 0.1, r * 0.72, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(15,23,42,0.12)';
        ctx.fill();
      }
      const lobes = 14;
      const canopyPts: [number, number][] = [];
      for (let i = 0; i < lobes; i++) {
        const angle = (i / lobes) * Math.PI * 2;
        const rad = r * (i % 2 === 0 ? 0.8 : 0.65);
        canopyPts.push([Math.cos(angle) * rad, Math.sin(angle) * rad]);
      }
      traceClosedSmooth(ctx, canopyPts, 0.35);
      ctx.fillStyle = fill || '#dcfce7';
      ctx.fill();
      ctx.strokeStyle = accentStroke;
      ctx.lineWidth = sw;
      ctx.stroke();

      ctx.strokeStyle = '#15803d';
      ctx.globalAlpha = 0.48;
      ctx.lineWidth = Math.max(0.45, sw * 0.52);
      const ribCount = compact ? 4 : 6;
      for (let i = 0; i < ribCount; i++) {
        const angle = (i / ribCount) * Math.PI * 2 + 0.25;
        ctx.beginPath();
        ctx.moveTo(Math.cos(angle) * r * 0.12, Math.sin(angle) * r * 0.12);
        ctx.lineTo(Math.cos(angle) * r * 0.5, Math.sin(angle) * r * 0.5);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      ctx.beginPath();
      ctx.arc(0, 0, Math.max(1.1, r * 0.11), 0, Math.PI * 2);
      ctx.fillStyle = '#14532d';
      ctx.fill();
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
      if (!compact) {
        for (const [cx, cy, cr] of trees) {
          ctx.beginPath();
          ctx.arc(cx + r * 0.06, cy + r * 0.07, cr, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(15,23,42,0.1)';
          ctx.fill();
        }
      }
      for (const [cx, cy, cr] of trees) {
        ctx.beginPath();
        ctx.arc(cx, cy, cr, 0, Math.PI * 2);
        ctx.fillStyle = fill || '#bbf7d0';
        ctx.fill();
        ctx.strokeStyle = accentStroke;
        ctx.lineWidth = sw * 0.85;
        ctx.stroke();
      }
      for (const [cx, cy] of trees) {
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(0.85, r * 0.06), 0, Math.PI * 2);
        ctx.fillStyle = '#166534';
        ctx.fill();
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
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fillStyle = fill || '#d9f99d';
        ctx.fill();
        ctx.strokeStyle = accentStroke;
        ctx.lineWidth = sw * 0.8;
        ctx.stroke();
      }
      if (!compact) {
        ctx.fillStyle = '#4d7c0f';
        ctx.globalAlpha = 0.7;
        for (const [dx, dy] of [
          [-r * 0.52, 0],
          [-r * 0.22, -r * 0.16],
          [-r * 0.08, r * 0.04],
          [r * 0.22, -r * 0.12],
          [r * 0.32, r * 0.08],
          [r * 0.58, r * 0.04],
        ]) {
          ctx.beginPath();
          ctx.arc(dx, dy, Math.max(0.7, r * 0.045), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
      break;
    }

    case 'rock-outcrop': {
      const rockPts: [number, number][] = [
        [-r * 0.82, r * 0.18],
        [-r * 0.64, -r * 0.42],
        [-r * 0.06, -r * 0.62],
        [r * 0.58, -r * 0.38],
        [r * 0.84, r * 0.14],
        [r * 0.42, r * 0.54],
        [-r * 0.34, r * 0.52],
      ];
      ctx.beginPath();
      ctx.moveTo(rockPts[0][0], rockPts[0][1]);
      for (let i = 1; i < rockPts.length; i++) ctx.lineTo(rockPts[i][0], rockPts[i][1]);
      ctx.closePath();
      ctx.fillStyle = fill || '#e2e8f0';
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = sw;
      ctx.stroke();

      ctx.strokeStyle = stroke;
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = Math.max(0.5, sw * 0.6);
      ctx.beginPath();
      ctx.moveTo(-r * 0.64, -r * 0.42);
      ctx.lineTo(-r * 0.1, -r * 0.06);
      ctx.lineTo(r * 0.58, -r * 0.38);
      ctx.moveTo(-r * 0.1, -r * 0.06);
      ctx.lineTo(-r * 0.34, r * 0.52);
      ctx.moveTo(-r * 0.1, -r * 0.06);
      ctx.lineTo(r * 0.42, r * 0.54);
      ctx.stroke();
      ctx.globalAlpha = 1;
      break;
    }

    case 'slope-contour': {
      for (let i = 0; i < 3; i++) {
        const yOff = -r * 0.42 + i * r * 0.38;
        const span = r * (0.68 + i * 0.12);
        ctx.strokeStyle = accentStroke;
        ctx.globalAlpha = 0.92 - i * 0.12;
        ctx.lineWidth = Math.max(0.55, sw * (0.85 - i * 0.1));
        traceOpenSmooth(
          ctx,
          [
            [-span, yOff + r * 0.1],
            [-span * 0.35, yOff - r * 0.12],
            [span * 0.35, yOff + r * 0.06],
            [span, yOff - r * 0.1],
          ],
          0.45
        );
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      drawArrow2D(ctx, 0, -r * 0.52, 0, r * 0.58, r * 0.28, r * 0.24, '#b45309', Math.max(0.75, sw));
      if (showText) {
        ctx.fillStyle = '#92400e';
        ctx.font = `700 ${Math.max(4.5, r * 0.22)}px ${monoFont}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText('SLOPE', 0, r * 0.62);
      }
      break;
    }

    case 'custom-image': {
      const box = r * 1.8;
      const img = opts.customImage;
      if (img && img.complete && img.naturalWidth > 0) {
        const aspect =
          opts.customImageAspect && opts.customImageAspect > 0.05
            ? opts.customImageAspect
            : img.naturalWidth / Math.max(1, img.naturalHeight);
        const w = aspect >= 1 ? box : box * aspect;
        const h = aspect >= 1 ? box / aspect : box;
        ctx.drawImage(img, -w / 2, -h / 2, w, h);
      } else {
        // Crisp dashed placeholder frame if image is still loading or unavailable
        ctx.save();
        ctx.fillStyle = '#f1f5f9';
        ctx.strokeStyle = stroke;
        ctx.lineWidth = Math.max(0.55, sw * 0.75);
        ctx.setLineDash([r * 0.18, r * 0.12]);
        ctx.fillRect(-r * 0.75, -r * 0.75, r * 1.5, r * 1.5);
        ctx.strokeRect(-r * 0.75, -r * 0.75, r * 1.5, r * 1.5);
        ctx.restore();
      }
      break;
    }
  }

  ctx.restore();
}

/**
 * Rasterize any built-in sketch stamp symbol to a crisp transparent PNG data URL
 * so vector PDF exporters (jsPDF) display the exact same sketch graphics as the canvas and Sheet Composer.
 */
export function renderStampSymbolToDataUrl(
  kind: StampKind,
  opts: {
    sizePx?: number;
    fill?: string;
    stroke?: string;
    seasonPreset?: SeasonPreset;
    isSketch?: boolean;
    compact?: boolean;
    customImageSrc?: string;
    customImageAspect?: number;
  }
): string | null {
  if (typeof document === 'undefined') return null;

  // Custom PNG images can be embedded directly when already a valid image data URL
  if (kind === 'custom-image' && opts.customImageSrc?.startsWith('data:image/')) {
    return opts.customImageSrc;
  }

  const size = Math.max(48, opts.sizePx ?? 128);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.translate(size / 2, size / 2);
  drawStampSymbol2D(ctx, kind, {
    radius: size * 0.38,
    fill: opts.fill,
    stroke: opts.stroke,
    strokeWidth: Math.max(2, size * 0.025),
    seasonPreset: opts.seasonPreset,
    isSketch: opts.isSketch ?? true,
    compact: opts.compact ?? false,
    showLabelText: !(opts.compact ?? false),
  });

  try {
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}
