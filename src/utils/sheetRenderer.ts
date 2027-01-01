import type {
  BaseMapConfig,
  CadEntity,
  LevelConfig,
  Point,
  StructuralGridConfig,
  WallEntity,
} from '../types/cad';
import {
  buildSheetLegend,
  computeSceneBoundsMeters,
  computeSheetScaleDenominator,
  getNorthArrowRotationDeg,
  getOrientedPaperMm,
  pickScaleBarMeters,
  shouldIncludeEntityOnSheet,
  type PaperSizeId,
  type SheetLayerFlags,
  type SheetOrientation,
  type SheetViewPreset,
  type TitleBlockMeta,
} from './exportTypes';
import {
  buildSmoothContourPoints,
  computeContourMidpointAndTangent,
  formatElevationLabel,
} from './contourMath';
import {
  fitLabelToBox,
  getBubbleContainedLabelBox,
  getPolygonLabelAnchor,
  isBuildableEnvelopeEntity,
  sortEntitiesForSheet,
} from './geometry';
import {
  buildWallOutlinePolygon,
  calculateFeasibilitySummary,
} from './metrics';
import {
  SKETCH_FONT_FAMILY,
  SKETCH_INK_LIGHT,
  buildAdjacencyTickSegments,
  buildSketchBlobFlatPoints,
  buildSketchRoundedRectFlatPoints,
  buildSketchSegmentPoints,
  formatDraftingText,
  type DrawingStyleMode,
} from './sketchStyle';
import { buildPathGeometry, computeParkingBay } from './step6Geometry';
import { drawStampSymbol2D, getCachedStampImage } from './stampSymbols';

export interface SheetRenderParams {
  paperSize: PaperSizeId;
  orientation: SheetOrientation;
  viewPreset: SheetViewPreset;
  layerFlags: SheetLayerFlags;
  titleBlock: TitleBlockMeta;
  projectTitle: string;
  entities: CadEntity[];
  levels: LevelConfig[];
  structuralGrid: StructuralGridConfig;
  baseMap: BaseMapConfig | null;
  baseMapImage: HTMLImageElement | null;
  pixelsPerMeter: number;
  transparentBg?: boolean;
  drawingStyle?: DrawingStyleMode;
  onAsyncImageLoad?: () => void;
}

/** Resolve which entities, level filter, sheet label, and layer overrides correspond to a SheetViewPreset */
export function resolveSheetViewPreset(
  preset: SheetViewPreset,
  levels: LevelConfig[],
  baseFlags: SheetLayerFlags
): {
  title: string;
  levelScope: string | 'all';
  effectiveFlags: SheetLayerFlags;
} {
  if (preset === 'site-analysis') {
    return {
      title: 'Site Analysis & Context Plan',
      levelScope: levels.find((l) => l.isGround)?.id ?? levels[0]?.id ?? 'level-0',
      effectiveFlags: {
        ...baseFlags,
        bubbleDiagram: false,
        schematic: false,
      },
    };
  }
  if (preset === 'bubble-zoning') {
    return {
      title: 'Bubble Diagram & Zoning Plan',
      levelScope: levels.find((l) => l.isGround)?.id ?? levels[0]?.id ?? 'level-0',
      effectiveFlags: {
        ...baseFlags,
        siteAnalysis: false,
        schematic: false,
      },
    };
  }
  const levelId = preset.replace(/^level:/, '');
  const lvl = levels.find((l) => l.id === levelId) ?? levels[0];
  return {
    title: `${lvl?.name ?? 'Floor Plan'} — Schematic Layout`,
    levelScope: lvl?.id ?? 'level-0',
    effectiveFlags: {
      ...baseFlags,
      siteAnalysis: false,
      bubbleDiagram: false,
    },
  };
}

/** Render a composed architectural sheet (frame, plan, grid, title block, north arrow, scale bar, legend) onto a 2D canvas */
export function renderPresentationSheetToCanvas(
  canvas: HTMLCanvasElement,
  params: SheetRenderParams,
  pxPerMm: number
): { scaleDenominator: number } {
  const { widthMm, heightMm } = getOrientedPaperMm(params.paperSize, params.orientation);
  const wPx = Math.round(widthMm * pxPerMm);
  const hPx = Math.round(heightMm * pxPerMm);

  canvas.width = wPx;
  canvas.height = hPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { scaleDenominator: 200 };

  ctx.clearRect(0, 0, wPx, hPx);
  if (!params.transparentBg) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, wPx, hPx);
  }

  const isSketch = (params.drawingStyle ?? 'sketch') === 'sketch';
  const headingFont = isSketch ? SKETCH_FONT_FAMILY : '"Plus Jakarta Sans", sans-serif';
  const uiScale = Math.max(1, Math.min(2.05, Math.min(widthMm, heightMm) / 297));
  const mm = (val: number) => val * pxPerMm;
  const smm = (val: number) => val * uiScale * pxPerMm;
  const marginMm = 8 * uiScale;
  const isLandscape = params.orientation === 'landscape';
  const titleBlockRight = isLandscape;
  const tbWidthMm = titleBlockRight
    ? Math.min(82 * uiScale, Math.max(72 * uiScale, widthMm * 0.21))
    : widthMm - marginMm * 2;
  const tbHeightMm = titleBlockRight ? heightMm - marginMm * 2 : 38 * uiScale;

  const drawX = marginMm;
  const drawY = marginMm;
  const drawW = titleBlockRight ? widthMm - marginMm * 2 - tbWidthMm - 3 * uiScale : widthMm - marginMm * 2;
  const drawH = titleBlockRight ? heightMm - marginMm * 2 : heightMm - marginMm * 2 - tbHeightMm - 3 * uiScale;

  // Sheet outer border
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = Math.max(1, mm(0.45));
  ctx.strokeRect(mm(marginMm), mm(marginMm), mm(widthMm - marginMm * 2), mm(heightMm - marginMm * 2));

  // Inner drawing area divider
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = Math.max(0.75, mm(0.25));
  ctx.strokeRect(mm(drawX), mm(drawY), mm(drawW), mm(drawH));

  const resolved = resolveSheetViewPreset(
    params.viewPreset,
    params.levels,
    params.layerFlags
  );

  const visibleEntities = params.entities.filter((e) =>
    shouldIncludeEntityOnSheet(e, resolved.effectiveFlags, resolved.levelScope)
  );

  const baseMapBounds =
    resolved.effectiveFlags.baseMap && params.baseMap
      ? {
          x: params.baseMap.x,
          y: params.baseMap.y,
          widthM: params.baseMap.naturalWidth / params.pixelsPerMeter,
          heightM: params.baseMap.naturalHeight / params.pixelsPerMeter,
        }
      : null;

  const bounds = computeSceneBoundsMeters(visibleEntities, baseMapBounds);
  const autoDenom = computeSheetScaleDenominator(
    bounds.widthM,
    bounds.heightM,
    drawW - 8,
    drawH - 18,
    0.92
  );
  const scaleDenom = params.titleBlock.autoScale
    ? autoDenom
    : Math.max(10, params.titleBlock.scaleDenominator || autoDenom);

  // At 1:N, 1 meter in world = (1000 / N) mm on paper
  const mmPerMeter = 1000 / scaleDenom;
  const cxWorld = (bounds.minX + bounds.maxX) / 2;
  const cyWorld = (bounds.minY + bounds.maxY) / 2;
  const cxMm = drawX + drawW / 2;
  const cyMm = drawY + (drawH - 10) / 2;

  const w2c = (p: Point): Point => ({
    x: mm(cxMm + (p.x - cxWorld) * mmPerMeter),
    y: mm(cyMm + (p.y - cyWorld) * mmPerMeter),
  });

  // Clip to drawing viewport
  ctx.save();
  ctx.beginPath();
  ctx.rect(mm(drawX + 0.5), mm(drawY + 0.5), mm(drawW - 1), mm(drawH - 1));
  ctx.clip();

  // Base Map screenshot
  if (resolved.effectiveFlags.baseMap && params.baseMap && params.baseMapImage) {
    const tl = w2c({ x: params.baseMap.x, y: params.baseMap.y });
    const bmW = mm((params.baseMap.naturalWidth / params.pixelsPerMeter) * mmPerMeter);
    const bmH = mm((params.baseMap.naturalHeight / params.pixelsPerMeter) * mmPerMeter);
    ctx.globalAlpha = Math.min(0.85, params.baseMap.opacity);
    ctx.drawImage(params.baseMapImage, tl.x, tl.y, bmW, bmH);
    ctx.globalAlpha = 1;
  }

  // Structural Grid
  if (resolved.effectiveFlags.structuralGrid && params.structuralGrid.enabled) {
    const g = params.structuralGrid;
    const sx = Math.max(0.5, g.spacingXM);
    const sy = Math.max(0.5, g.spacingYM);
    const maxX = g.originX + g.cols * sx;
    const maxY = g.originY + g.rows * sy;
    const bubbleR = Math.max(4, mm(2.2));
    const bubbleOff = Math.max(7, mm(4.2));

    ctx.strokeStyle = '#1d4ed8';
    ctx.lineWidth = Math.max(0.5, mm(0.14));
    ctx.setLineDash([mm(1.8), mm(1), mm(0.4), mm(1)]);
    ctx.globalAlpha = 0.55;

    for (let c = 0; c <= g.cols; c++) {
      const wx = g.originX + c * sx;
      const p0 = w2c({ x: wx, y: g.originY });
      const p1 = w2c({ x: wx, y: maxY });
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y - bubbleOff + bubbleR);
      ctx.lineTo(p1.x, p1.y + mm(1.5));
      ctx.stroke();
    }
    for (let r = 0; r <= g.rows; r++) {
      const wy = g.originY + r * sy;
      const p0 = w2c({ x: g.originX, y: wy });
      const p1 = w2c({ x: maxX, y: wy });
      ctx.beginPath();
      ctx.moveTo(p0.x - bubbleOff + bubbleR, p0.y);
      ctx.lineTo(p1.x + mm(1.5), p1.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    // Axis bubbles
    ctx.font = `600 ${Math.max(6, mm(2.1))}px "IBM Plex Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let c = 0; c <= g.cols; c++) {
      const p0 = w2c({ x: g.originX + c * sx, y: g.originY });
      ctx.fillStyle = '#eff6ff';
      ctx.strokeStyle = '#1d4ed8';
      ctx.lineWidth = Math.max(0.6, mm(0.18));
      ctx.beginPath();
      ctx.arc(p0.x, p0.y - bubbleOff, bubbleR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1e3a8a';
      ctx.fillText(String(c + 1), p0.x, p0.y - bubbleOff);
    }
    for (let r = 0; r <= g.rows; r++) {
      const p0 = w2c({ x: g.originX, y: g.originY + r * sy });
      ctx.fillStyle = '#eff6ff';
      ctx.strokeStyle = '#1d4ed8';
      ctx.lineWidth = Math.max(0.6, mm(0.18));
      ctx.beginPath();
      ctx.arc(p0.x - bubbleOff, p0.y, bubbleR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1e3a8a';
      ctx.fillText(String.fromCharCode(65 + (r % 26)), p0.x - bubbleOff, p0.y);
    }
  }

  // Draw order: zones -> connectors -> bubbles -> walls -> openings -> lines/stamps -> labels
  const wallMap = new Map<string, WallEntity>();
  for (const e of visibleEntities) {
    if (e.type === 'wall') wallMap.set(e.id, e);
  }

  const sorted = sortEntitiesForSheet(visibleEntities);

  for (const e of sorted) {
    if (e.type === 'zone' && e.points.length >= 3) {
      const useSketchZone = isSketch && !e.isSiteBoundary && !e.style.dashed;
      ctx.save();
      ctx.beginPath();
      const p0 = w2c(e.points[0]);
      ctx.moveTo(p0.x, p0.y);
      for (let i = 1; i < e.points.length; i++) {
        const pt = w2c(e.points[i]);
        ctx.lineTo(pt.x, pt.y);
      }
      ctx.closePath();
      if (!e.isSiteBoundary && e.style.fill !== 'transparent') {
        ctx.fillStyle = e.style.fill;
        ctx.globalAlpha = useSketchZone ? Math.max(0.86, e.style.opacity) : Math.min(0.6, e.style.opacity);
        ctx.fill();
      }
      if (useSketchZone) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = SKETCH_INK_LIGHT;
        ctx.lineWidth = Math.max(1.6, mm(0.55));
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let i = 0; i < e.points.length; i++) {
          const a = w2c(e.points[i]);
          const b = w2c(e.points[(i + 1) % e.points.length]);
          const seg = buildSketchSegmentPoints(
            a,
            b,
            `${e.id}-seg-${i}`,
            mm(0.85),
            mm(0.18)
          );
          ctx.beginPath();
          ctx.moveTo(seg[0], seg[1]);
          for (let j = 2; j < seg.length; j += 2) {
            ctx.lineTo(seg[j], seg[j + 1]);
          }
          ctx.stroke();
        }
      } else {
        ctx.globalAlpha = 0.92;
        ctx.strokeStyle = isSketch ? SKETCH_INK_LIGHT : e.style.stroke || '#0f172a';
        ctx.lineWidth = e.isSiteBoundary ? Math.max(1.2, mm(0.4)) : Math.max(0.8, mm(0.25));
        if (e.isSiteBoundary) ctx.setLineDash([mm(2.8), mm(1.2), mm(0.6), mm(1.2)]);
        else if (e.style.dashed) ctx.setLineDash([mm(1.8), mm(1.2)]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();

      const isFloorZone = isBuildableEnvelopeEntity(e);
      const zoneAnchor = getPolygonLabelAnchor(
        e.points,
        e.isSiteBoundary || isFloorZone ? 'top' : 'center'
      );
      const cp = w2c(zoneAnchor.center);
      const zoneMaxW = Math.max(10, mm(zoneAnchor.maxWidth * mmPerMeter) - mm(1));
      const zoneMaxH = Math.max(8, mm(zoneAnchor.maxHeight * mmPerMeter) - mm(0.8));
      const zoneTitleText = formatDraftingText(e.label, isSketch);
      const zoneAreaText = `${e.metrics.areaSqM.toFixed(0)} m²`;
      const baseZoneFs = useSketchZone
        ? Math.max(6.5, mm(2.55))
        : Math.max(6, mm(2.2));
      const zoneFontFam = useSketchZone ? SKETCH_FONT_FAMILY : headingFont;
      const zoneWeight = useSketchZone ? '700' : '600';
      ctx.save();
      const zoneFit = fitLabelToBox(
        zoneTitleText,
        zoneAreaText,
        zoneMaxW,
        e.isSiteBoundary || isFloorZone ? Math.min(zoneMaxH, Math.max(12, mm(7))) : zoneMaxH,
        baseZoneFs,
        {
          minFontSize: Math.max(3.6, mm(1.1)),
          subtitleScale: 0.72,
          lineHeight: 1.18,
          maxTitleLines: e.isSiteBoundary || isFloorZone ? 2 : 3,
          measureWidth: (s, fs) => {
            ctx.font = `${zoneWeight} ${fs}px ${zoneFontFam}`;
            return ctx.measureText(s).width;
          },
        }
      );
      ctx.fillStyle = isSketch
        ? SKETCH_INK_LIGHT
        : e.isSiteBoundary
          ? '#0f172a'
          : e.style.stroke;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const titleLineH = zoneFit.fontSize * zoneFit.lineHeight;
      const subLineH = zoneFit.subtitleLine ? zoneFit.subtitleFontSize * zoneFit.lineHeight : 0;
      let curY = cp.y - (zoneFit.titleLines.length * titleLineH + subLineH) / 2 + titleLineH / 2;
      ctx.font = `${zoneWeight} ${zoneFit.fontSize}px ${zoneFontFam}`;
      for (const line of zoneFit.titleLines) {
        ctx.fillText(line, cp.x, curY);
        curY += titleLineH;
      }
      if (zoneFit.subtitleLine) {
        ctx.font = `600 ${zoneFit.subtitleFontSize}px "IBM Plex Mono", monospace`;
        ctx.fillText(zoneFit.subtitleLine, cp.x, curY - titleLineH / 2 + subLineH / 2);
      }
      ctx.restore();
    } else if (e.type === 'connector') {
      const s0 = w2c(e.points[0]);
      const s1 = w2c(e.points[1]);
      ctx.save();
      ctx.strokeStyle = isSketch ? SKETCH_INK_LIGHT : e.style.stroke;
      ctx.lineCap = 'round';
      if (isSketch && e.adjacencyStyle === 'direct-access') {
        const ticks = buildAdjacencyTickSegments(
          s0,
          s1,
          Math.max(2.6, mm(1.05)),
          Math.max(2.8, mm(1.2)),
          e.id
        );
        ctx.lineWidth = Math.max(0.85, mm(0.28));
        for (const [x0, y0, x1, y1] of ticks) {
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();
        }
        if (e.arrowMode !== 'none') {
          ctx.lineWidth = Math.max(1.1, mm(0.36));
          ctx.beginPath();
          ctx.moveTo(s0.x, s0.y);
          ctx.lineTo(s1.x, s1.y);
          ctx.stroke();
        }
      } else {
        ctx.lineWidth =
          e.adjacencyStyle === 'direct-access' ? Math.max(1.2, mm(0.45)) : Math.max(0.8, mm(0.25));
        if (e.adjacencyStyle === 'visual-indirect') ctx.setLineDash([mm(1.6), mm(1.2)]);
        ctx.beginPath();
        ctx.moveTo(s0.x, s0.y);
        ctx.lineTo(s1.x, s1.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    } else if (e.type === 'bubble') {
      const c = w2c({ x: e.x, y: e.y });
      ctx.save();
      ctx.fillStyle = e.style.fill;
      ctx.strokeStyle = isSketch ? SKETCH_INK_LIGHT : e.style.stroke;
      ctx.lineWidth = isSketch ? Math.max(1.5, mm(0.5)) : Math.max(0.8, mm(0.28));
      const drawClosedSmooth = (pts: number[]) => {
        if (pts.length < 6) return;
        const n = pts.length / 2;
        const midX = (i: number) => (pts[(i % n) * 2] + pts[((i + 1) % n) * 2]) / 2;
        const midY = (i: number) => (pts[(i % n) * 2 + 1] + pts[((i + 1) % n) * 2 + 1]) / 2;
        ctx.beginPath();
        ctx.moveTo(c.x + midX(n - 1), c.y + midY(n - 1));
        for (let i = 0; i < n; i++) {
          ctx.quadraticCurveTo(
            c.x + pts[i * 2],
            c.y + pts[i * 2 + 1],
            c.x + midX(i),
            c.y + midY(i)
          );
        }
        ctx.closePath();
      };
      let labelCenter = c;
      let bubbleWpx = 0;
      let bubbleHpx = 0;
      let bubbleRpx = 0;
      let polyAnchorPx:
        | { center: Point; maxWidth: number; maxHeight: number; innerRadius: number }
        | undefined;
      if (e.shape === 'polygon' && e.points && e.points.length >= 3) {
        const mapped = e.points.map((p) => w2c(p));
        const polyAnchorWorld = getPolygonLabelAnchor(e.points, 'center');
        labelCenter = w2c(polyAnchorWorld.center);
        polyAnchorPx = {
          center: labelCenter,
          maxWidth: mm(polyAnchorWorld.maxWidth * mmPerMeter),
          maxHeight: mm(polyAnchorWorld.maxHeight * mmPerMeter),
          innerRadius: mm(polyAnchorWorld.innerRadius * mmPerMeter),
        };
        if (isSketch) {
          const flat: number[] = [];
          for (const pt of mapped) {
            flat.push(pt.x - c.x, pt.y - c.y);
          }
          drawClosedSmooth(flat);
          ctx.globalAlpha = Math.max(0.9, e.style.opacity);
        } else {
          ctx.beginPath();
          ctx.moveTo(mapped[0].x, mapped[0].y);
          for (let i = 1; i < mapped.length; i++) {
            ctx.lineTo(mapped[i].x, mapped[i].y);
          }
          ctx.closePath();
          ctx.globalAlpha = 0.72;
        }
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.stroke();
      } else if (e.shape === 'rounded-rect') {
        const w = mm((e.widthM ?? e.radius * 2.2) * mmPerMeter);
        const h = mm((e.heightM ?? e.radius * 1.6) * mmPerMeter);
        bubbleWpx = w;
        bubbleHpx = h;
        if (isSketch) {
          drawClosedSmooth(buildSketchRoundedRectFlatPoints(w, h, e.id, mm(0.32)));
          ctx.globalAlpha = Math.max(0.9, e.style.opacity);
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.stroke();
        } else {
          ctx.globalAlpha = 0.72;
          ctx.fillRect(c.x - w / 2, c.y - h / 2, w, h);
          ctx.globalAlpha = 1;
          ctx.strokeRect(c.x - w / 2, c.y - h / 2, w, h);
        }
      } else {
        const r = Math.max(3, mm(e.radius * mmPerMeter));
        bubbleRpx = r;
        if (isSketch) {
          drawClosedSmooth(buildSketchBlobFlatPoints(r * 1.08, r * 0.96, e.id, 0.068, 24));
          ctx.globalAlpha = Math.max(0.92, e.style.opacity);
        } else {
          ctx.beginPath();
          ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
          ctx.globalAlpha = 0.72;
        }
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.stroke();
      }
      const bubbleBox = getBubbleContainedLabelBox(
        e.shape,
        bubbleWpx,
        bubbleHpx,
        bubbleRpx,
        polyAnchorPx
      );
      const bubbleTitle = formatDraftingText(e.label, isSketch);
      const bubbleArea = `${e.metrics.areaSqM.toFixed(0)} m²`;
      const bubbleWeight = isSketch ? '700' : '600';
      const baseBubbleFs = Math.max(6, mm(isSketch ? 2.65 : 2.3));
      const bubbleFit = fitLabelToBox(
        bubbleTitle,
        bubbleArea,
        bubbleBox.maxWidth,
        bubbleBox.maxHeight,
        baseBubbleFs,
        {
          minFontSize: Math.max(3.6, mm(1.05)),
          subtitleScale: isSketch ? 0.68 : 0.82,
          lineHeight: 1.18,
          maxTitleLines: 3,
          measureWidth: (s, fs) => {
            ctx.font = `${bubbleWeight} ${fs}px ${headingFont}`;
            return ctx.measureText(s).width;
          },
        }
      );
      ctx.fillStyle = isSketch ? SKETCH_INK_LIGHT : '#0f172a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const bTitleH = bubbleFit.fontSize * bubbleFit.lineHeight;
      const bSubH = bubbleFit.subtitleLine ? bubbleFit.subtitleFontSize * bubbleFit.lineHeight : 0;
      let bY =
        labelCenter.y -
        (bubbleFit.titleLines.length * bTitleH + bSubH) / 2 +
        bTitleH / 2;
      ctx.font = `${bubbleWeight} ${bubbleFit.fontSize}px ${headingFont}`;
      for (const line of bubbleFit.titleLines) {
        ctx.fillText(line, labelCenter.x, bY);
        bY += bTitleH;
      }
      if (bubbleFit.subtitleLine) {
        ctx.font = `500 ${bubbleFit.subtitleFontSize}px "IBM Plex Mono", monospace`;
        ctx.fillText(bubbleFit.subtitleLine, labelCenter.x, bY - bTitleH / 2 + bSubH / 2);
      }
      ctx.restore();
    } else if (e.type === 'wall') {
      const poly = buildWallOutlinePolygon(e.points, e.thicknessM);
      if (poly.length >= 4) {
        ctx.beginPath();
        const p0 = w2c(poly[0]);
        ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i < poly.length; i++) {
          const pt = w2c(poly[i]);
          ctx.lineTo(pt.x, pt.y);
        }
        ctx.closePath();
        ctx.fillStyle = isSketch ? '#ffffff' : '#cbd5e1';
        ctx.fill();
        ctx.strokeStyle = isSketch ? SKETCH_INK_LIGHT : '#0f172a';
        ctx.lineWidth = isSketch ? Math.max(1.0, mm(0.32)) : Math.max(0.75, mm(0.24));
        ctx.stroke();
      }
    } else if (e.type === 'opening') {
      const parent = wallMap.get(e.wallId);
      const pos = w2c({ x: e.x, y: e.y });
      const wPx = Math.max(4, mm(e.widthM * mmPerMeter));
      const tPx = Math.max(2, mm((parent?.thicknessM ?? 0.2) * mmPerMeter) + 1.5);
      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.rotate((e.rotationDeg * Math.PI) / 180);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-wPx / 2, -tPx / 2, wPx, tPx);
      if (e.openingKind === 'window') {
        ctx.fillStyle = '#bae6fd';
        ctx.strokeStyle = isSketch ? SKETCH_INK_LIGHT : '#0369a1';
        ctx.lineWidth = Math.max(0.5, mm(0.18));
        ctx.fillRect(-wPx / 2, -tPx / 2, wPx, tPx);
        ctx.strokeRect(-wPx / 2, -tPx / 2, wPx, tPx);
      } else {
        const flip = e.flip ? -1 : 1;
        ctx.strokeStyle = isSketch ? SKETCH_INK_LIGHT : '#0f172a';
        ctx.lineWidth = Math.max(0.65, mm(0.24));
        ctx.beginPath();
        ctx.moveTo(-wPx / 2, 0);
        ctx.lineTo(-wPx / 2, wPx * flip);
        ctx.stroke();
        if (!isSketch) ctx.setLineDash([mm(0.8), mm(0.6)]);
        ctx.beginPath();
        ctx.arc(-wPx / 2, 0, wPx, flip > 0 ? 0 : -Math.PI / 2, flip > 0 ? Math.PI / 2 : 0);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    } else if (e.type === 'line') {
      const s0 = w2c(e.points[0]);
      const s1 = w2c(e.points[1]);
      const lineStroke =
        e.layerId === 'annotations' && e.style.arrowEnd
          ? e.style.stroke
          : isSketch
            ? SKETCH_INK_LIGHT
            : e.style.stroke;
      ctx.save();
      ctx.strokeStyle = lineStroke;
      ctx.fillStyle = lineStroke;
      ctx.lineWidth = isSketch ? Math.max(1.2, mm(0.42)) : Math.max(0.7, mm(0.28));
      ctx.lineCap = 'round';
      if (e.style.dashed) ctx.setLineDash([mm(1.6), mm(1.1)]);
      ctx.beginPath();
      ctx.moveTo(s0.x, s0.y);
      ctx.lineTo(s1.x, s1.y);
      ctx.stroke();
      ctx.setLineDash([]);
      if (e.style.arrowEnd) {
        const ang = Math.atan2(s1.y - s0.y, s1.x - s0.x);
        const headLen = Math.max(4, mm(2.0));
        ctx.beginPath();
        ctx.moveTo(s1.x, s1.y);
        ctx.lineTo(
          s1.x - headLen * Math.cos(ang - Math.PI / 6),
          s1.y - headLen * Math.sin(ang - Math.PI / 6)
        );
        ctx.lineTo(
          s1.x - headLen * Math.cos(ang + Math.PI / 6),
          s1.y - headLen * Math.sin(ang + Math.PI / 6)
        );
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    } else if (e.type === 'label') {
      const pos = w2c({ x: e.x, y: e.y });
      ctx.font = `${isSketch ? '700' : '500'} ${Math.max(5.5, mm(isSketch ? 2.6 : 2.2))}px ${headingFont}`;
      ctx.fillStyle = isSketch ? SKETCH_INK_LIGHT : '#0f172a';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      formatDraftingText(e.text, isSketch)
        .split('\n')
        .forEach((line, idx) => {
          ctx.fillText(line, pos.x, pos.y + idx * mm(3.1));
        });
    } else if (e.type === 'stamp' && e.stampKind !== 'north-arrow') {
      const pos = w2c({ x: e.x, y: e.y });
      const r = Math.max(mm(2.2), mm(2.6 * Math.max(0.45, e.scale)));
      const customImg =
        e.stampKind === 'custom-image'
          ? getCachedStampImage(e.customImageSrc, params.onAsyncImageLoad)
          : null;
      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.rotate((e.rotationDeg * Math.PI) / 180);
      ctx.globalAlpha = Math.max(0.15, Math.min(1, e.style.opacity ?? 0.94));
      drawStampSymbol2D(ctx, e.stampKind, {
        radius: r,
        fill: e.style.fill,
        stroke: e.style.stroke,
        strokeWidth: Math.max(0.55, mm(0.24)),
        seasonPreset: e.seasonPreset,
        isSketch,
        compact: false,
        customImage: customImg,
        customImageAspect: e.customImageAspect,
        showLabelText: true,
      });
      if (e.stampKind === 'custom-image' && e.showLabel !== false && e.label?.trim()) {
        const aspect =
          e.customImageAspect && e.customImageAspect > 0.05
            ? e.customImageAspect
            : customImg && customImg.naturalHeight > 0
              ? customImg.naturalWidth / customImg.naturalHeight
              : 1;
        const box = r * 1.8;
        const drawH = aspect >= 1 ? box / aspect : box;
        ctx.fillStyle = isSketch ? SKETCH_INK_LIGHT : '#0f172a';
        ctx.font = `600 ${Math.max(5.5, mm(1.9))}px ${headingFont}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(e.label.trim(), 0, drawH / 2 + mm(0.8));
      }
      ctx.restore();
    } else if (e.type === 'path') {
      const geom = buildPathGeometry(
        e.points,
        e.widthM,
        Boolean(e.curved),
        e.filletRadiusM ?? 2.5
      );
      if (geom.polygon.length >= 3) {
        ctx.save();
        ctx.beginPath();
        const p0 = w2c(geom.polygon[0]);
        ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i < geom.polygon.length; i++) {
          const pt = w2c(geom.polygon[i]);
          ctx.lineTo(pt.x, pt.y);
        }
        ctx.closePath();
        ctx.fillStyle = e.style.fill;
        ctx.globalAlpha = 0.85;
        ctx.fill();
        ctx.strokeStyle = e.style.stroke;
        ctx.lineWidth = Math.max(0.6, mm(0.22));
        ctx.stroke();
        if (e.pathKind === 'vehicular' && (e.showCenterline ?? true) && geom.centerline.length >= 2) {
          ctx.beginPath();
          const c0 = w2c(geom.centerline[0]);
          ctx.moveTo(c0.x, c0.y);
          for (let i = 1; i < geom.centerline.length; i++) {
            const ct = w2c(geom.centerline[i]);
            ctx.lineTo(ct.x, ct.y);
          }
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = Math.max(0.5, mm(0.18));
          ctx.setLineDash([mm(2), mm(1.6)]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
      }
    } else if (e.type === 'parking') {
      const bay = computeParkingBay(
        e.points,
        e.stallWidthM,
        e.stallLengthM,
        e.angleDeg,
        e.side ?? 'left',
        {
          includeAisle: e.includeAisle,
          aisleWidthM: e.aisleWidthM,
          doubleLoaded: e.doubleLoaded,
          fillGreenery: e.fillGreenery,
        }
      );
      ctx.save();
      for (const gPoly of bay.greeneryPolygons) {
        if (gPoly.length < 3) continue;
        ctx.beginPath();
        const g0 = w2c(gPoly[0]);
        let gx = g0.x;
        let gy = g0.y;
        ctx.moveTo(g0.x, g0.y);
        for (let i = 1; i < gPoly.length; i++) {
          const gt = w2c(gPoly[i]);
          ctx.lineTo(gt.x, gt.y);
          gx += gt.x;
          gy += gt.y;
        }
        ctx.closePath();
        ctx.fillStyle = '#bbf7d0';
        ctx.globalAlpha = 0.92;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = '#15803d';
        ctx.lineWidth = Math.max(0.45, mm(0.14));
        ctx.setLineDash([mm(1.2), mm(0.7)]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(gx / gPoly.length, gy / gPoly.length, Math.max(0.9, mm(0.55)), 0, Math.PI * 2);
        ctx.fillStyle = '#4ade80';
        ctx.fill();
      }
      for (const aPoly of bay.aislePolygons) {
        if (aPoly.length < 3) continue;
        ctx.beginPath();
        const a0 = w2c(aPoly[0]);
        ctx.moveTo(a0.x, a0.y);
        for (let i = 1; i < aPoly.length; i++) {
          const at = w2c(aPoly[i]);
          ctx.lineTo(at.x, at.y);
        }
        ctx.closePath();
        ctx.fillStyle = '#cbd5e1';
        ctx.globalAlpha = 0.55;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = Math.max(0.45, mm(0.14));
        ctx.stroke();
      }
      for (const cl of bay.aisleCenterlines) {
        const c0 = w2c(cl[0]);
        const c1 = w2c(cl[1]);
        ctx.beginPath();
        ctx.moveTo(c0.x, c0.y);
        ctx.lineTo(c1.x, c1.y);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(0.45, mm(0.16));
        ctx.setLineDash([mm(1.8), mm(1.4)]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.fillStyle = e.style.fill;
      ctx.strokeStyle = e.style.stroke;
      ctx.lineWidth = Math.max(0.5, mm(0.16));
      for (const stall of bay.stalls) {
        ctx.beginPath();
        const s0 = w2c(stall.corners[0]);
        ctx.moveTo(s0.x, s0.y);
        for (let i = 1; i < stall.corners.length; i++) {
          const st = w2c(stall.corners[i]);
          ctx.lineTo(st.x, st.y);
        }
        ctx.closePath();
        ctx.globalAlpha = 0.65;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.stroke();
      }
      ctx.restore();
    } else if (e.type === 'contour' && e.points.length >= 2) {
      const smooth = buildSmoothContourPoints(e.points, 6);
      ctx.save();
      ctx.beginPath();
      smooth.forEach((pt, idx) => {
        const sp = w2c(pt);
        if (idx === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      });
      ctx.strokeStyle = e.style.stroke || (e.isMajor ? '#78350f' : '#b45309');
      ctx.lineWidth = Math.max(0.55, mm(e.isMajor ? 0.35 : 0.2));
      if (e.style.dashed) ctx.setLineDash([mm(1.8), mm(1.0)]);
      ctx.globalAlpha = e.style.opacity;
      ctx.stroke();
      ctx.setLineDash([]);
      if (e.showLabel !== false) {
        const mid = computeContourMidpointAndTangent(e.points);
        const sp = w2c(mid.point);
        const txt = formatElevationLabel(e.elevationM);
        ctx.translate(sp.x, sp.y);
        ctx.rotate((mid.angleDeg * Math.PI) / 180);
        ctx.font = `${e.isMajor ? '700' : '500'} ${Math.max(4.5, mm(1.9))}px "IBM Plex Mono", monospace`;
        const tw = ctx.measureText(txt).width + mm(1.4);
        const th = Math.max(5.5, mm(2.6));
        ctx.fillStyle = '#fffbeb';
        ctx.globalAlpha = 0.96;
        ctx.fillRect(-tw / 2, -th / 2, tw, th);
        ctx.fillStyle = e.style.stroke || '#78350f';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, 0, 0);
      }
      ctx.restore();
    } else if (e.type === 'core') {
      const pos = w2c({ x: e.x, y: e.y });
      const wPx = Math.max(4, mm(e.widthM * mmPerMeter));
      const dPx = Math.max(4, mm(e.depthM * mmPerMeter));
      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.rotate((e.rotationDeg * Math.PI) / 180);
      if (e.coreKind === 'tree') {
        ctx.beginPath();
        ctx.arc(0, 0, Math.min(wPx, dPx) / 2, 0, Math.PI * 2);
        ctx.fillStyle = e.style.fill;
        ctx.fill();
        ctx.strokeStyle = e.style.stroke;
        ctx.lineWidth = Math.max(0.6, mm(0.2));
        ctx.stroke();
      } else {
        ctx.fillStyle = e.style.fill;
        ctx.strokeStyle = e.style.stroke;
        ctx.lineWidth = Math.max(0.6, mm(0.22));
        ctx.fillRect(-wPx / 2, -dPx / 2, wPx, dPx);
        ctx.strokeRect(-wPx / 2, -dPx / 2, wPx, dPx);
        if (e.coreKind === 'elevator') {
          ctx.beginPath();
          ctx.moveTo(-wPx / 2, -dPx / 2);
          ctx.lineTo(wPx / 2, dPx / 2);
          ctx.moveTo(wPx / 2, -dPx / 2);
          ctx.lineTo(-wPx / 2, dPx / 2);
          ctx.stroke();
        } else if (e.coreKind.startsWith('stair-')) {
          const steps = 6;
          for (let i = 1; i < steps; i++) {
            const ly = -dPx / 2 + (i / steps) * dPx;
            ctx.beginPath();
            ctx.moveTo(-wPx / 2, ly);
            ctx.lineTo(wPx / 2, ly);
            ctx.stroke();
          }
        }
      }
      ctx.restore();
    } else if (e.type === 'room-tag') {
      const pos = w2c({ x: e.x, y: e.y });
      ctx.save();
      if (!isSketch && (e.showOutline ?? true)) {
        const wPx = mm(e.widthM * mmPerMeter);
        const dPx = mm(e.depthM * mmPerMeter);
        ctx.strokeStyle = e.style.stroke;
        ctx.lineWidth = Math.max(0.5, mm(0.16));
        ctx.setLineDash([mm(1.2), mm(1)]);
        ctx.strokeRect(pos.x - wPx / 2, pos.y - dPx / 2, wPx, dPx);
        ctx.setLineDash([]);
      }
      ctx.fillStyle = isSketch ? SKETCH_INK_LIGHT : e.style.stroke;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (isSketch) {
        ctx.font = `700 ${Math.max(5.5, mm(2.15))}px ${SKETCH_FONT_FAMILY}`;
        ctx.fillText(formatDraftingText(e.roomName, true), pos.x, pos.y - mm(1.1));
        ctx.font = `500 ${Math.max(4.5, mm(1.5))}px "IBM Plex Mono", monospace`;
        ctx.fillText(`${(e.widthM * e.depthM).toFixed(0)} m²`, pos.x, pos.y + mm(1.4));
      } else {
        ctx.font = `600 ${Math.max(5.5, mm(1.9))}px "IBM Plex Mono", monospace`;
        ctx.fillText(
          `${e.roomName} · ${(e.widthM * e.depthM).toFixed(0)}m²`,
          pos.x,
          pos.y
        );
      }
      ctx.restore();
    }
  }

  ctx.restore();

  // Drawing View Caption + Graphic Scale Bar inside bottom strip of draw area
  const footerY = drawY + drawH - 7 * uiScale;
  ctx.fillStyle = isSketch ? SKETCH_INK_LIGHT : '#0f172a';
  ctx.font = `700 ${Math.max(8, smm(isSketch ? 3.25 : 3.0))}px ${headingFont}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(formatDraftingText(resolved.title, isSketch), mm(drawX + 4 * uiScale), mm(footerY));

  // Calibrated Graphic Scale Bar (strictly true-to-scale, never clamped)
  const targetBarMm = Math.min(48 * uiScale, drawW * 0.35);
  const barMeters = pickScaleBarMeters(scaleDenom, targetBarMm);
  const barMm = barMeters * mmPerMeter;
  const barX = drawX + drawW - barMm - 6 * uiScale;
  const barY = footerY - 1.5 * uiScale;
  const segments = 4;
  const segMm = barMm / segments;
  for (let i = 0; i < segments; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#0f172a' : '#ffffff';
    ctx.fillRect(mm(barX + i * segMm), mm(barY), mm(segMm), smm(2.6));
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = Math.max(0.6, smm(0.18));
    ctx.strokeRect(mm(barX + i * segMm), mm(barY), mm(segMm), smm(2.6));
  }
  ctx.fillStyle = '#334155';
  ctx.font = `600 ${Math.max(6.5, smm(2.2))}px "IBM Plex Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText('0', mm(barX), mm(barY - 0.8 * uiScale));
  ctx.fillText(
    `${(barMeters / 2).toFixed(barMeters < 2 ? 1 : 0)}m`,
    mm(barX + barMm / 2),
    mm(barY - 0.8 * uiScale)
  );
  ctx.fillText(`${barMeters}m`, mm(barX + barMm), mm(barY - 0.8 * uiScale));

  // Synchronized North Arrow (top-right inside drawing area)
  const northDeg = getNorthArrowRotationDeg(params.entities);
  const naX = drawX + drawW - 12 * uiScale;
  const naY = drawY + 13 * uiScale;
  const naR = 6.6 * uiScale;
  ctx.save();
  ctx.translate(mm(naX), mm(naY));
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = Math.max(0.7, smm(0.22));
  ctx.beginPath();
  ctx.arc(0, 0, mm(naR), 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.rotate((northDeg * Math.PI) / 180);
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.moveTo(0, mm(-naR + 1.1 * uiScale));
  ctx.lineTo(smm(2.4), smm(2.4));
  ctx.lineTo(0, smm(0.7));
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#475569';
  ctx.beginPath();
  ctx.moveTo(0, mm(-naR + 1.1 * uiScale));
  ctx.lineTo(smm(-2.4), smm(2.4));
  ctx.lineTo(0, smm(0.7));
  ctx.closePath();
  ctx.fill();
  ctx.rotate((-northDeg * Math.PI) / 180);
  ctx.fillStyle = isSketch ? SKETCH_INK_LIGHT : '#0f172a';
  ctx.font = `700 ${Math.max(7, smm(2.5))}px ${headingFont}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText('N', 0, mm(-naR - 0.9 * uiScale));
  ctx.restore();

  // Title Block
  const summary = calculateFeasibilitySummary(params.entities, params.levels);
  const legendItems = buildSheetLegend(visibleEntities, {
    hideSiteQuantities: params.viewPreset === 'site-analysis',
  });
  const tbX = titleBlockRight ? drawX + drawW + 3 * uiScale : marginMm;
  const tbY = titleBlockRight ? marginMm : drawY + drawH + 3 * uiScale;

  if (!params.transparentBg) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(mm(tbX), mm(tbY), mm(tbWidthMm), mm(tbHeightMm));
  }
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = Math.max(0.9, smm(0.32));
  ctx.strokeRect(mm(tbX), mm(tbY), mm(tbWidthMm), mm(tbHeightMm));

  if (titleBlockRight) {
    const padX = 4.5 * uiScale;
    let curY = tbY + 5 * uiScale;
    // Brand Header
    ctx.fillStyle = '#0f172a';
    ctx.font = `700 ${Math.max(8, smm(3.8))}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('DRAFTGRID', mm(tbX + padX), mm(curY));
    ctx.fillStyle = '#64748b';
    ctx.font = `600 ${Math.max(6, smm(2.15))}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(
      `${params.paperSize} · ${params.orientation.toUpperCase()}`,
      mm(tbX + padX),
      mm(curY + 5.2 * uiScale)
    );
    curY += 12 * uiScale;

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = Math.max(0.5, smm(0.2));
    ctx.beginPath();
    ctx.moveTo(mm(tbX), mm(curY));
    ctx.lineTo(mm(tbX + tbWidthMm), mm(curY));
    ctx.stroke();
    curY += 4.5 * uiScale;

    // Program & Legend Box (dynamically fits Program + Site Elements above summary block)
    const bottomBlockY = tbY + tbHeightMm - 80 * uiScale;
    const programItems = legendItems.filter((it) => it.section === 'program');
    const siteItems = legendItems.filter((it) => it.section === 'site');

    const drawLegendRow = (item: (typeof legendItems)[number], y: number, rowH: number) => {
      const sw = smm(Math.min(3.2, rowH * 0.65 / uiScale));
      const sx = mm(tbX + padX);
      const sy = mm(y);
      ctx.fillStyle = item.color;
      ctx.strokeStyle = item.stroke;
      ctx.lineWidth = Math.max(0.45, smm(0.16));

      if (item.kind === 'stamp' && item.stampKind) {
        const customImg =
          item.stampKind === 'custom-image'
            ? getCachedStampImage(item.customImageSrc, params.onAsyncImageLoad)
            : null;
        ctx.save();
        ctx.translate(sx + sw / 2, sy + sw / 2);
        drawStampSymbol2D(ctx, item.stampKind, {
          radius: sw * 0.56,
          fill: item.color,
          stroke: item.stroke,
          strokeWidth: Math.max(0.55, smm(0.16)),
          seasonPreset: item.seasonPreset,
          isSketch,
          compact: true,
          customImage: customImg,
          customImageAspect: item.customImageAspect,
          showLabelText: false,
        });
        ctx.restore();
      } else if (item.kind === 'bubble' || item.kind === 'stamp') {
        ctx.beginPath();
        ctx.arc(sx + sw / 2, sy + sw / 2, sw / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (item.kind === 'contour') {
        ctx.save();
        ctx.setLineDash([smm(1.1), smm(0.6)]);
        ctx.beginPath();
        ctx.moveTo(sx, sy + sw / 2);
        ctx.lineTo(sx + sw, sy + sw / 2);
        ctx.stroke();
        ctx.restore();
      } else if (item.kind === 'path') {
        const bh = sw * 0.68;
        const by = sy + (sw - bh) / 2;
        ctx.fillRect(sx, by, sw, bh);
        ctx.strokeRect(sx, by, sw, bh);
      } else {
        ctx.fillRect(sx, sy, sw, sw);
        ctx.strokeRect(sx, sy, sw, sw);
      }

      const fontSizeMm = Math.min(2.2, Math.max(1.55, (rowH / uiScale) * 0.43));
      ctx.fillStyle = '#1e293b';
      ctx.font = `500 ${Math.max(5.5, smm(fontSizeMm))}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillText(
        item.valueText ? item.label.slice(0, 19) : item.label.slice(0, 26),
        mm(tbX + padX + 4.8 * uiScale),
        mm(y + 0.25 * uiScale)
      );
      if (item.valueText) {
        ctx.font = `600 ${Math.max(5.5, smm(fontSizeMm * 0.94))}px "IBM Plex Mono", monospace`;
        ctx.textAlign = 'right';
        ctx.fillText(item.valueText, mm(tbX + tbWidthMm - padX), mm(y + 0.25 * uiScale));
      }
      ctx.textAlign = 'left';
    };

    const availableMm = Math.max(20 * uiScale, bottomBlockY - curY - 4 * uiScale);
    const totalRows =
      programItems.length +
      siteItems.length +
      (programItems.length > 0 ? 1 : 0) +
      (siteItems.length > 0 ? 1 : 0);
    const rowStep = Math.min(
      5.2 * uiScale,
      Math.max(3.5 * uiScale, availableMm / Math.max(1, totalRows))
    );
    const headerStep = Math.min(4.8 * uiScale, rowStep * 0.95);

    if (programItems.length > 0) {
      ctx.fillStyle = '#334155';
      ctx.font = `700 ${Math.max(6, smm(2.2))}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText('PROGRAM & LEGEND', mm(tbX + padX), mm(curY));
      curY += headerStep;
      for (const item of programItems) {
        if (curY + rowStep > bottomBlockY - 1.5 * uiScale) break;
        drawLegendRow(item, curY, rowStep);
        curY += rowStep;
      }
      curY += 1.5 * uiScale;
    }

    if (siteItems.length > 0 && curY + headerStep + rowStep <= bottomBlockY) {
      ctx.fillStyle = '#334155';
      ctx.font = `700 ${Math.max(6, smm(2.1))}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(
        programItems.length > 0 ? 'SITE ELEMENTS' : 'SITE & LEGEND',
        mm(tbX + padX),
        mm(curY)
      );
      curY += headerStep;
      for (const item of siteItems) {
        if (curY + rowStep > bottomBlockY - 1.5 * uiScale) break;
        drawLegendRow(item, curY, rowStep);
        curY += rowStep;
      }
    }

    // Feasibility Summary Block near bottom (generous spacing, zero truncation)
    ctx.strokeStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(mm(tbX), mm(bottomBlockY));
    ctx.lineTo(mm(tbX + tbWidthMm), mm(bottomBlockY));
    ctx.stroke();

    const metaRow = (label: string, value: string, y: number, mono = false) => {
      ctx.fillStyle = '#64748b';
      ctx.font = `600 ${Math.max(5.5, smm(1.85))}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(label.toUpperCase(), mm(tbX + padX), mm(y));
      ctx.fillStyle = '#0f172a';
      ctx.font = mono
        ? `600 ${Math.max(6.5, smm(2.35))}px "IBM Plex Mono", monospace`
        : `600 ${Math.max(6.5, smm(2.55))}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(value.slice(0, 32), mm(tbX + padX), mm(y + 3.1 * uiScale));
    };

    metaRow(
      'Site Area & Coverage',
      `${summary.siteAreaSqM.toFixed(0)} m²  ·  Cov ${summary.siteCoveragePct?.toFixed(1) ?? '—'}%`,
      bottomBlockY + 4 * uiScale,
      true
    );
    metaRow(
      'Total GFA & FAR',
      `${summary.totalGfaSqM.toFixed(0)} m²  ·  FAR ${summary.far?.toFixed(2) ?? '—'}`,
      bottomBlockY + 14.5 * uiScale,
      true
    );
    metaRow('Project', params.projectTitle || 'Untitled Project', bottomBlockY + 26 * uiScale);
    metaRow('Client', params.titleBlock.clientName || '—', bottomBlockY + 36.5 * uiScale);
    metaRow('Designer', params.titleBlock.designerName || '—', bottomBlockY + 47 * uiScale);
    metaRow('Date', params.titleBlock.date, bottomBlockY + 57.5 * uiScale, true);
    metaRow('Scale', `1:${scaleDenom}`, bottomBlockY + 67.5 * uiScale, true);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#0f172a';
    ctx.font = `700 ${Math.max(8, smm(4.2))}px "IBM Plex Mono", monospace`;
    ctx.fillText(
      params.titleBlock.sheetNumber || 'A-101',
      mm(tbX + tbWidthMm - padX),
      mm(bottomBlockY + 67.5 * uiScale)
    );
  } else {
    // Portrait bottom title strip with left metadata, center legend, right sheet code
    const padX = 5 * uiScale;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#0f172a';
    ctx.font = `700 ${Math.max(8, smm(3.8))}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(params.projectTitle || 'Untitled Project', mm(tbX + padX), mm(tbY + 5 * uiScale));
    ctx.fillStyle = '#475569';
    ctx.font = `500 ${Math.max(6.5, smm(2.4))}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(
      `Client: ${params.titleBlock.clientName || '—'}  ·  Designer: ${params.titleBlock.designerName || '—'}`,
      mm(tbX + padX),
      mm(tbY + 13 * uiScale)
    );
    ctx.fillStyle = '#334155';
    ctx.font = `600 ${Math.max(6.5, smm(2.3))}px "IBM Plex Mono", monospace`;
    ctx.fillText(
      `Site: ${summary.siteAreaSqM.toFixed(0)} m²  |  Cov: ${summary.siteCoveragePct?.toFixed(1) ?? '—'}%  |  GFA: ${summary.totalGfaSqM.toFixed(0)} m²  |  FAR: ${summary.far?.toFixed(2) ?? '—'}`,
      mm(tbX + padX),
      mm(tbY + 22 * uiScale)
    );

    // Compact legend swatches in middle column if wide enough
    if (legendItems.length > 0) {
      const lx = tbX + tbWidthMm * 0.56;
      ctx.strokeStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(mm(lx - 3 * uiScale), mm(tbY));
      ctx.lineTo(mm(lx - 3 * uiScale), mm(tbY + tbHeightMm));
      ctx.stroke();

      ctx.fillStyle = '#64748b';
      ctx.font = `700 ${Math.max(5.5, smm(1.9))}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText('LEGEND', mm(lx), mm(tbY + 4.5 * uiScale));
      legendItems.slice(0, 6).forEach((item, idx) => {
        const col = Math.floor(idx / 3);
        const row = idx % 3;
        const ix = lx + col * 38 * uiScale;
        const iy = tbY + 10.5 * uiScale + row * 6.2 * uiScale;
        ctx.fillStyle = item.color;
        ctx.strokeStyle = item.stroke;
        if (item.kind === 'stamp' && item.stampKind) {
          const customImg =
            item.stampKind === 'custom-image'
              ? getCachedStampImage(item.customImageSrc, params.onAsyncImageLoad)
              : null;
          ctx.save();
          ctx.translate(mm(ix) + smm(1.45), mm(iy) + smm(1.45));
          drawStampSymbol2D(ctx, item.stampKind, {
            radius: smm(1.55),
            fill: item.color,
            stroke: item.stroke,
            strokeWidth: Math.max(0.5, smm(0.15)),
            seasonPreset: item.seasonPreset,
            isSketch,
            compact: true,
            customImage: customImg,
            customImageAspect: item.customImageAspect,
            showLabelText: false,
          });
          ctx.restore();
        } else if (item.kind === 'bubble' || item.kind === 'stamp') {
          ctx.beginPath();
          ctx.arc(mm(ix) + smm(1.4), mm(iy) + smm(1.4), smm(1.4), 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (item.kind === 'contour') {
          ctx.save();
          ctx.setLineDash([smm(1), smm(0.5)]);
          ctx.beginPath();
          ctx.moveTo(mm(ix), mm(iy) + smm(1.4));
          ctx.lineTo(mm(ix) + smm(2.8), mm(iy) + smm(1.4));
          ctx.stroke();
          ctx.restore();
        } else {
          ctx.fillRect(mm(ix), mm(iy), smm(2.8), smm(2.8));
          ctx.strokeRect(mm(ix), mm(iy), smm(2.8), smm(2.8));
        }
        ctx.fillStyle = '#1e293b';
        ctx.font = `500 ${Math.max(5.2, smm(1.85))}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillText(
          item.valueText
            ? `${item.label.slice(0, 13)} (${item.valueText})`
            : item.label.slice(0, 18),
          mm(ix + 3.8 * uiScale),
          mm(iy + 0.2 * uiScale)
        );
      });
    }

    ctx.textAlign = 'right';
    ctx.fillStyle = '#0f172a';
    ctx.font = `700 ${Math.max(9, smm(4.8))}px "IBM Plex Mono", monospace`;
    ctx.fillText(
      params.titleBlock.sheetNumber || 'A-101',
      mm(tbX + tbWidthMm - padX),
      mm(tbY + 5 * uiScale)
    );
    ctx.font = `600 ${Math.max(6.5, smm(2.5))}px "IBM Plex Mono", monospace`;
    ctx.fillStyle = '#334155';
    ctx.fillText(
      `Scale 1:${scaleDenom}  ·  ${params.titleBlock.date}`,
      mm(tbX + tbWidthMm - padX),
      mm(tbY + 22 * uiScale)
    );
  }

  return { scaleDenominator: scaleDenom };
}

/** Export raw canvas viewport or composed sheet to high-resolution PNG (`1x` / `2x` / `4x`) */
export function downloadCanvasPng(canvas: HTMLCanvasElement, fileName: string): void {
  const dataUrl = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = fileName;
  a.click();
}
