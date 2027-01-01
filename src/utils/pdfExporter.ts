import { jsPDF } from 'jspdf';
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
  sanitizeSlug,
  shouldIncludeEntityOnSheet,
  type PaperSizeId,
  type SheetLayerFlags,
  type SheetOrientation,
  type TitleBlockMeta,
} from './exportTypes';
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
import { buildPathGeometry, computeParkingBay } from './step6Geometry';
import { renderStampSymbolToDataUrl } from './stampSymbols';

export interface PdfExportOptions {
  paperSize: PaperSizeId;
  orientation: SheetOrientation;
  layerFlags: SheetLayerFlags;
  titleBlock: TitleBlockMeta;
  projectTitle: string;
  entities: CadEntity[];
  levels: LevelConfig[];
  structuralGrid: StructuralGridConfig;
  baseMap: BaseMapConfig | null;
  pixelsPerMeter: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if ([r, g, b].every(Number.isFinite)) return [r, g, b];
  }
  return [226, 232, 240];
}

function drawPdfPage(
  doc: jsPDF,
  opts: PdfExportOptions,
  pageTitle: string,
  sheetCode: string,
  levelScope: string | 'all',
  pageFlags: SheetLayerFlags
) {
  const { widthMm, heightMm } = getOrientedPaperMm(opts.paperSize, opts.orientation);
  const margin = 8;
  const isLandscape = opts.orientation === 'landscape';
  const tbW = isLandscape ? Math.min(68, widthMm * 0.2) : widthMm - margin * 2;
  const tbH = isLandscape ? heightMm - margin * 2 : 32;
  const drawX = margin;
  const drawY = margin;
  const drawW = isLandscape ? widthMm - margin * 2 - tbW - 3 : widthMm - margin * 2;
  const drawH = isLandscape ? heightMm - margin * 2 : heightMm - margin * 2 - tbH - 3;

  // Frame borders
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.4);
  doc.rect(margin, margin, widthMm - margin * 2, heightMm - margin * 2);
  doc.setDrawColor(71, 85, 105);
  doc.setLineWidth(0.2);
  doc.rect(drawX, drawY, drawW, drawH);

  const visibleEntities = opts.entities.filter((e) =>
    shouldIncludeEntityOnSheet(e, pageFlags, levelScope)
  );
  const baseMapBounds =
    pageFlags.baseMap && opts.baseMap
      ? {
          x: opts.baseMap.x,
          y: opts.baseMap.y,
          widthM: opts.baseMap.naturalWidth / opts.pixelsPerMeter,
          heightM: opts.baseMap.naturalHeight / opts.pixelsPerMeter,
        }
      : null;

  const bounds = computeSceneBoundsMeters(visibleEntities, baseMapBounds);
  const autoDenom = computeSheetScaleDenominator(
    bounds.widthM,
    bounds.heightM,
    drawW - 8,
    drawH - 16,
    0.92
  );
  const scaleDenom = opts.titleBlock.autoScale
    ? autoDenom
    : Math.max(10, opts.titleBlock.scaleDenominator || autoDenom);
  const mmPerM = 1000 / scaleDenom;
  const cxW = (bounds.minX + bounds.maxX) / 2;
  const cyW = (bounds.minY + bounds.maxY) / 2;
  const cxMm = drawX + drawW / 2;
  const cyMm = drawY + (drawH - 9) / 2;

  const mapPt = (p: Point): [number, number] => [
    cxMm + (p.x - cxW) * mmPerM,
    cyMm + (p.y - cyW) * mmPerM,
  ];

  // Structural Grid
  if (pageFlags.structuralGrid && opts.structuralGrid.enabled) {
    const g = opts.structuralGrid;
    const sx = Math.max(0.5, g.spacingXM);
    const sy = Math.max(0.5, g.spacingYM);
    const maxX = g.originX + g.cols * sx;
    const maxY = g.originY + g.rows * sy;
    doc.setDrawColor(147, 197, 253);
    doc.setLineWidth(0.15);
    doc.setFontSize(6.5);
    doc.setTextColor(30, 58, 138);
    for (let c = 0; c <= g.cols; c++) {
      const wx = g.originX + c * sx;
      const [x0, y0] = mapPt({ x: wx, y: g.originY - 1.5 });
      const [x1, y1] = mapPt({ x: wx, y: maxY + 1 });
      doc.line(x0, y0, x1, y1);
      doc.circle(x0, y0 - 2.4, 2.2);
      doc.text(String(c + 1), x0, y0 - 1.6, { align: 'center' });
    }
    for (let r = 0; r <= g.rows; r++) {
      const wy = g.originY + r * sy;
      const [x0, y0] = mapPt({ x: g.originX - 1.5, y: wy });
      const [x1, y1] = mapPt({ x: maxX + 1, y: wy });
      doc.line(x0, y0, x1, y1);
      doc.circle(x0 - 2.4, y0, 2.2);
      doc.text(String.fromCharCode(65 + (r % 26)), x0 - 2.4, y0 + 0.8, {
        align: 'center',
      });
    }
  }

  const wallMap = new Map<string, WallEntity>();
  for (const e of visibleEntities) {
    if (e.type === 'wall') wallMap.set(e.id, e);
  }

  const sorted = sortEntitiesForSheet(visibleEntities);

  for (const e of sorted) {
    if (e.type === 'zone' && e.points.length >= 3) {
      const pts = e.points.map(mapPt);
      const [sr, sg, sb] = hexToRgb(e.style.stroke || '#0f172a');
      doc.setDrawColor(sr, sg, sb);
      doc.setLineWidth(e.isSiteBoundary ? 0.45 : 0.25);
      const segments: number[][] = [];
      for (let i = 1; i < pts.length; i++) {
        segments.push([pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]);
      }
      if (!e.isSiteBoundary && e.style.fill.startsWith('#')) {
        const [fr, fg, fb] = hexToRgb(e.style.fill);
        doc.setFillColor(fr, fg, fb);
        doc.lines(segments, pts[0][0], pts[0][1], [1, 1], 'FD', true);
      } else {
        doc.lines(segments, pts[0][0], pts[0][1], [1, 1], 'S', true);
      }
      const isFloorZone = isBuildableEnvelopeEntity(e);
      const zoneAnchor = getPolygonLabelAnchor(
        e.points,
        e.isSiteBoundary || isFloorZone ? 'top' : 'center'
      );
      const [lx, ly] = mapPt(zoneAnchor.center);
      const zoneMaxW = Math.max(4, zoneAnchor.maxWidth * mmPerM - 1);
      const zoneMaxH = Math.max(3, zoneAnchor.maxHeight * mmPerM - 0.8);
      const measurePdfText = (s: string, fs: number) => {
        const prev = doc.getFontSize();
        doc.setFontSize(fs);
        const w = doc.getTextWidth(s);
        doc.setFontSize(prev);
        return w;
      };
      const zoneFit = fitLabelToBox(
        e.label,
        `${e.metrics.areaSqM.toFixed(0)} m2`,
        zoneMaxW,
        e.isSiteBoundary || isFloorZone ? Math.min(zoneMaxH, 7) : zoneMaxH,
        6.5,
        {
          minFontSize: 2.8,
          subtitleScale: 0.82,
          lineHeight: 1.2,
          maxTitleLines: e.isSiteBoundary || isFloorZone ? 2 : 3,
          measureWidth: measurePdfText,
        }
      );
      const zTitleMm = zoneFit.fontSize * 0.3528 * zoneFit.lineHeight;
      const zSubMm = zoneFit.subtitleLine
        ? zoneFit.subtitleFontSize * 0.3528 * zoneFit.lineHeight
        : 0;
      let zY =
        ly -
        (zoneFit.titleLines.length * zTitleMm + zSubMm) / 2 +
        zTitleMm * 0.72;
      doc.setTextColor(sr, sg, sb);
      doc.setFontSize(zoneFit.fontSize);
      for (const line of zoneFit.titleLines) {
        doc.text(line, lx, zY, { align: 'center' });
        zY += zTitleMm;
      }
      if (zoneFit.subtitleLine) {
        doc.setFontSize(zoneFit.subtitleFontSize);
        doc.text(zoneFit.subtitleLine, lx, zY, { align: 'center' });
      }
    } else if (e.type === 'bubble') {
      const [cx, cy] = mapPt({ x: e.x, y: e.y });
      const [fr, fg, fb] = hexToRgb(e.style.fill);
      const [sr, sg, sb] = hexToRgb(e.style.stroke);
      doc.setFillColor(fr, fg, fb);
      doc.setDrawColor(sr, sg, sb);
      doc.setLineWidth(0.28);
      let labelX = cx;
      let labelY = cy;
      let bwMm = 0;
      let bhMm = 0;
      let brMm = 0;
      let polyAnchorMm:
        | { center: Point; maxWidth: number; maxHeight: number; innerRadius: number }
        | undefined;
      if (e.shape === 'polygon' && e.points && e.points.length >= 3) {
        const pts = e.points.map(mapPt);
        const segs: number[][] = [];
        for (let i = 1; i < pts.length; i++) {
          segs.push([pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]);
        }
        doc.lines(segs, pts[0][0], pts[0][1], [1, 1], 'FD', true);
        const polyAnchorWorld = getPolygonLabelAnchor(e.points, 'center');
        [labelX, labelY] = mapPt(polyAnchorWorld.center);
        polyAnchorMm = {
          center: { x: labelX, y: labelY },
          maxWidth: polyAnchorWorld.maxWidth * mmPerM,
          maxHeight: polyAnchorWorld.maxHeight * mmPerM,
          innerRadius: polyAnchorWorld.innerRadius * mmPerM,
        };
      } else if (e.shape === 'rounded-rect') {
        const w = (e.widthM ?? e.radius * 2.2) * mmPerM;
        const h = (e.heightM ?? e.radius * 1.6) * mmPerM;
        bwMm = w;
        bhMm = h;
        doc.rect(cx - w / 2, cy - h / 2, w, h, 'FD');
      } else {
        brMm = Math.max(1.5, e.radius * mmPerM);
        doc.circle(cx, cy, brMm, 'FD');
      }
      const bubbleBox = getBubbleContainedLabelBox(
        e.shape,
        bwMm,
        bhMm,
        brMm,
        polyAnchorMm
      );
      const measurePdfText = (s: string, fs: number) => {
        const prev = doc.getFontSize();
        doc.setFontSize(fs);
        const w = doc.getTextWidth(s);
        doc.setFontSize(prev);
        return w;
      };
      const bubbleFit = fitLabelToBox(
        e.label,
        `${e.metrics.areaSqM.toFixed(0)} m2`,
        bubbleBox.maxWidth,
        bubbleBox.maxHeight,
        6.5,
        {
          minFontSize: 2.6,
          subtitleScale: 0.84,
          lineHeight: 1.2,
          maxTitleLines: 3,
          measureWidth: measurePdfText,
        }
      );
      const bTitleMm = bubbleFit.fontSize * 0.3528 * bubbleFit.lineHeight;
      const bSubMm = bubbleFit.subtitleLine
        ? bubbleFit.subtitleFontSize * 0.3528 * bubbleFit.lineHeight
        : 0;
      let bY =
        labelY -
        (bubbleFit.titleLines.length * bTitleMm + bSubMm) / 2 +
        bTitleMm * 0.72;
      doc.setTextColor(15, 23, 42);
      doc.setFontSize(bubbleFit.fontSize);
      for (const line of bubbleFit.titleLines) {
        doc.text(line, labelX, bY, { align: 'center' });
        bY += bTitleMm;
      }
      if (bubbleFit.subtitleLine) {
        doc.setFontSize(bubbleFit.subtitleFontSize);
        doc.text(bubbleFit.subtitleLine, labelX, bY, { align: 'center' });
      }
    } else if (e.type === 'connector' || e.type === 'line') {
      const [x0, y0] = mapPt(e.points[0]);
      const [x1, y1] = mapPt(e.points[1]);
      const [sr, sg, sb] = hexToRgb(e.style.stroke);
      doc.setDrawColor(sr, sg, sb);
      doc.setLineWidth(e.type === 'connector' ? 0.38 : 0.25);
      doc.line(x0, y0, x1, y1);
    } else if (e.type === 'wall') {
      const outline = buildWallOutlinePolygon(e.points, e.thicknessM).map(mapPt);
      if (outline.length >= 4) {
        const segs: number[][] = [];
        for (let i = 1; i < outline.length; i++) {
          segs.push([outline[i][0] - outline[i - 1][0], outline[i][1] - outline[i - 1][1]]);
        }
        doc.setFillColor(203, 213, 225);
        doc.setDrawColor(15, 23, 42);
        doc.setLineWidth(0.22);
        doc.lines(segs, outline[0][0], outline[0][1], [1, 1], 'FD', true);
      }
    } else if (e.type === 'opening') {
      const [ox, oy] = mapPt({ x: e.x, y: e.y });
      const parent = wallMap.get(e.wallId);
      const r = Math.max(0.8, (e.widthM * mmPerM) / 2);
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(e.openingKind === 'window' ? 3 : 15, e.openingKind === 'window' ? 105 : 23, e.openingKind === 'window' ? 161 : 42);
      doc.setLineWidth(0.2);
      const tMm = Math.max(0.8, (parent?.thicknessM ?? 0.2) * mmPerM);
      doc.rect(ox - r, oy - tMm / 2, r * 2, tMm, 'FD');
    } else if (e.type === 'path' && e.points.length >= 2) {
      const geom = buildPathGeometry(
        e.points,
        e.widthM,
        Boolean(e.curved),
        e.filletRadiusM ?? 2.5
      );
      if (geom.polygon.length >= 3) {
        const pts = geom.polygon.map(mapPt);
        const segs: number[][] = [];
        for (let i = 1; i < pts.length; i++) {
          segs.push([pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]);
        }
        const [fr, fg, fb] = hexToRgb(
          e.pathKind === 'vehicular' ? '#64748b' : '#e7e0d2'
        );
        const [sr, sg, sb] = hexToRgb(
          e.pathKind === 'vehicular' ? '#1e293b' : '#78716c'
        );
        doc.setFillColor(fr, fg, fb);
        doc.setDrawColor(sr, sg, sb);
        doc.setLineWidth(0.2);
        doc.lines(segs, pts[0][0], pts[0][1], [1, 1], 'FD', true);
      }
      if (e.pathKind === 'vehicular' && e.showCenterline !== false && geom.centerline.length >= 2) {
        doc.setDrawColor(253, 224, 71);
        doc.setLineWidth(0.2);
        doc.setLineDashPattern([1.2, 1.0], 0);
        for (let i = 0; i < geom.centerline.length - 1; i++) {
          const [x0, y0] = mapPt(geom.centerline[i]);
          const [x1, y1] = mapPt(geom.centerline[i + 1]);
          doc.line(x0, y0, x1, y1);
        }
        doc.setLineDashPattern([], 0);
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
      if (bay.greeneryPolygons.length > 0) {
        doc.setFillColor(187, 247, 208);
        doc.setDrawColor(21, 128, 61);
        doc.setLineWidth(0.14);
        for (const gPoly of bay.greeneryPolygons) {
          if (gPoly.length < 3) continue;
          const gPts = gPoly.map(mapPt);
          const gSegs: number[][] = [];
          for (let i = 1; i < gPts.length; i++) {
            gSegs.push([gPts[i][0] - gPts[i - 1][0], gPts[i][1] - gPts[i - 1][1]]);
          }
          doc.lines(gSegs, gPts[0][0], gPts[0][1], [1, 1], 'FD', true);
        }
      }
      if (bay.aislePolygons.length > 0) {
        doc.setFillColor(203, 213, 225);
        doc.setDrawColor(100, 116, 139);
        doc.setLineWidth(0.14);
        for (const aPoly of bay.aislePolygons) {
          if (aPoly.length < 3) continue;
          const aPts = aPoly.map(mapPt);
          const aSegs: number[][] = [];
          for (let i = 1; i < aPts.length; i++) {
            aSegs.push([aPts[i][0] - aPts[i - 1][0], aPts[i][1] - aPts[i - 1][1]]);
          }
          doc.lines(aSegs, aPts[0][0], aPts[0][1], [1, 1], 'FD', true);
        }
        doc.setDrawColor(255, 255, 255);
        doc.setLineWidth(0.16);
        doc.setLineDashPattern([1.2, 1.0], 0);
        for (const cl of bay.aisleCenterlines) {
          const [cx0, cy0] = mapPt(cl[0]);
          const [cx1, cy1] = mapPt(cl[1]);
          doc.line(cx0, cy0, cx1, cy1);
        }
        doc.setLineDashPattern([], 0);
      }
      doc.setFillColor(226, 232, 240);
      doc.setDrawColor(30, 58, 138);
      doc.setLineWidth(0.16);
      for (const stall of bay.stalls) {
        const pts = stall.corners.map(mapPt);
        const segs: number[][] = [];
        for (let i = 1; i < pts.length; i++) {
          segs.push([pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]);
        }
        doc.lines(segs, pts[0][0], pts[0][1], [1, 1], 'FD', true);
      }
    } else if (e.type === 'core') {
      const [cx, cy] = mapPt({ x: e.x, y: e.y });
      const wMm = Math.max(1.5, e.widthM * mmPerM);
      const dMm = Math.max(1.5, e.depthM * mmPerM);
      const [fr, fg, fb] = hexToRgb(e.style.fill || '#e2e8f0');
      const [sr, sg, sb] = hexToRgb(e.style.stroke || '#0f172a');
      doc.setFillColor(fr, fg, fb);
      doc.setDrawColor(sr, sg, sb);
      doc.setLineWidth(0.2);
      if (e.coreKind === 'tree') {
        doc.circle(cx, cy, Math.max(1.2, Math.min(wMm, dMm) / 2), 'FD');
      } else {
        doc.rect(cx - wMm / 2, cy - dMm / 2, wMm, dMm, 'FD');
        if (e.coreKind === 'elevator') {
          doc.line(cx - wMm / 2, cy - dMm / 2, cx + wMm / 2, cy + dMm / 2);
          doc.line(cx + wMm / 2, cy - dMm / 2, cx - wMm / 2, cy + dMm / 2);
        }
      }
    } else if (e.type === 'room-tag') {
      const [rx, ry] = mapPt({ x: e.x, y: e.y });
      if (e.showOutline) {
        const wMm = e.widthM * mmPerM;
        const dMm = e.depthM * mmPerM;
        doc.setDrawColor(100, 116, 139);
        doc.setLineWidth(0.14);
        doc.setLineDashPattern([0.9, 0.7], 0);
        doc.rect(rx - wMm / 2, ry - dMm / 2, wMm, dMm, 'S');
        doc.setLineDashPattern([], 0);
      }
      doc.setFontSize(5.5);
      doc.setTextColor(15, 23, 42);
      doc.text(e.roomName, rx, ry - 0.5, { align: 'center' });
      doc.setFontSize(4.8);
      doc.setTextColor(71, 85, 105);
      doc.text(`${(e.widthM * e.depthM).toFixed(0)} m2`, rx, ry + 1.8, { align: 'center' });
    } else if (e.type === 'stamp' && e.stampKind !== 'north-arrow') {
      const [sx, sy] = mapPt({ x: e.x, y: e.y });
      const sizeMm = Math.max(4.5, 5.2 * Math.max(0.45, e.scale));
      const dataUrl = renderStampSymbolToDataUrl(e.stampKind, {
        sizePx: 144,
        fill: e.style.fill,
        stroke: e.style.stroke,
        seasonPreset: e.seasonPreset,
        isSketch: true,
        compact: false,
        customImageSrc: e.customImageSrc,
        customImageAspect: e.customImageAspect,
      });
      if (dataUrl) {
        try {
          const aspect =
            e.stampKind === 'custom-image' &&
            e.customImageAspect &&
            e.customImageAspect > 0.05
              ? e.customImageAspect
              : 1;
          const imgW = aspect >= 1 ? sizeMm : sizeMm * aspect;
          const imgH = aspect >= 1 ? sizeMm / aspect : sizeMm;
          doc.addImage(
            dataUrl,
            'PNG',
            sx - imgW / 2,
            sy - imgH / 2,
            imgW,
            imgH,
            undefined,
            'FAST',
            -e.rotationDeg
          );
          if (e.stampKind === 'custom-image' && e.showLabel !== false && e.label?.trim()) {
            doc.setFontSize(5.2);
            doc.setTextColor(15, 23, 42);
            doc.text(e.label.trim(), sx, sy + imgH / 2 + 2.2, { align: 'center' });
          }
        } catch {
          doc.setDrawColor(...hexToRgb(e.style.stroke));
          doc.circle(sx, sy, sizeMm / 3, 'S');
        }
      }
    } else if (e.type === 'label') {
      const [lx, ly] = mapPt({ x: e.x, y: e.y });
      doc.setFontSize(6.5);
      doc.setTextColor(15, 23, 42);
      doc.text(e.text.replace(/\n/g, ' '), lx, ly + 2);
    }
  }

  // Drawing View Caption & Graphic Scale Bar
  const footY = drawY + drawH - 5.5;
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(pageTitle, drawX + 4, footY);

  const barM = pickScaleBarMeters(scaleDenom, 40);
  const barMm = barM * mmPerM;
  const barX = drawX + drawW - barMm - 6;
  const barY = footY - 2.6;
  for (let i = 0; i < 4; i++) {
    const seg = barMm / 4;
    if (i % 2 === 0) doc.setFillColor(15, 23, 42);
    else doc.setFillColor(255, 255, 255);
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.18);
    doc.rect(barX + i * seg, barY, seg, 2.2, 'FD');
  }
  doc.setFontSize(5.5);
  doc.setTextColor(51, 65, 85);
  doc.text('0', barX, barY - 0.8, { align: 'center' });
  doc.text(`${barM / 2}m`, barX + barMm / 2, barY - 0.8, { align: 'center' });
  doc.text(`${barM}m`, barX + barMm, barY - 0.8, { align: 'center' });

  // North Arrow Indicator
  const northDeg = getNorthArrowRotationDeg(opts.entities);
  const naX = drawX + drawW - 10;
  const naY = drawY + 11;
  doc.setDrawColor(15, 23, 42);
  doc.setFillColor(255, 255, 255);
  doc.circle(naX, naY, 5, 'FD');
  const rad = ((northDeg - 90) * Math.PI) / 180;
  doc.line(naX, naY, naX + Math.cos(rad) * 4.2, naY + Math.sin(rad) * 4.2);
  doc.setFontSize(6);
  doc.setTextColor(15, 23, 42);
  doc.text('N', naX, naY - 6, { align: 'center' });

  // Title Block
  const tbX = isLandscape ? drawX + drawW + 3 : margin;
  const tbY = isLandscape ? margin : drawY + drawH + 3;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.3);
  doc.rect(tbX, tbY, tbW, tbH, 'FD');

  const summary = calculateFeasibilitySummary(opts.entities, opts.levels);
  const isSiteAnalysisPage =
    pageFlags.siteAnalysis && !pageFlags.bubbleDiagram && !pageFlags.schematic;
  const legend = buildSheetLegend(visibleEntities, {
    hideSiteQuantities: isSiteAnalysisPage,
  });

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9.5);
  doc.text('DRAFTGRID', tbX + 4, tbY + 7);
  doc.setFontSize(6);
  doc.setTextColor(100, 116, 139);
  doc.text(`${opts.paperSize} ${opts.orientation.toUpperCase()}`, tbX + 4, tbY + 11);

  if (isLandscape) {
    const by = tbY + tbH - 54;
    const programItems = legend.filter((it) => it.section === 'program');
    const siteItems = legend.filter((it) => it.section === 'site');
    const pdfSafeValue = (v: string) =>
      v.replace(/²/g, '2').replace(/×/g, 'x');

    let ly = tbY + 19;
    const availH = Math.max(20, by - ly - 3);
    const totalRows =
      programItems.length +
      siteItems.length +
      (programItems.length > 0 ? 1 : 0) +
      (siteItems.length > 0 ? 1 : 0);
    const rowStep = Math.min(4.4, Math.max(3.1, availH / Math.max(1, totalRows)));

    const drawPdfLegendRow = (item: (typeof legend)[number], y: number) => {
      const [fr, fg, fb] = hexToRgb(item.color);
      doc.setFillColor(fr, fg, fb);
      doc.setDrawColor(71, 85, 105);
      doc.setLineWidth(0.15);
      if (item.kind === 'stamp' && item.stampKind) {
        const iconUrl = renderStampSymbolToDataUrl(item.stampKind, {
          sizePx: 72,
          fill: item.color,
          stroke: item.stroke,
          seasonPreset: item.seasonPreset,
          isSketch: true,
          compact: true,
          customImageSrc: item.customImageSrc,
          customImageAspect: item.customImageAspect,
        });
        if (iconUrl) {
          try {
            const box = 3.0;
            const aspect =
              item.stampKind === 'custom-image' &&
              item.customImageAspect &&
              item.customImageAspect > 0.05
                ? item.customImageAspect
                : 1;
            const iw = aspect >= 1 ? box : box * aspect;
            const ih = aspect >= 1 ? box / aspect : box;
            doc.addImage(
              iconUrl,
              'PNG',
              tbX + 5.4 - iw / 2,
              y - 1.1 - ih / 2,
              iw,
              ih
            );
          } catch {
            doc.circle(tbX + 5.4, y - 1.1, 1.3, 'FD');
          }
        } else {
          doc.circle(tbX + 5.4, y - 1.1, 1.3, 'FD');
        }
      } else if (item.kind === 'bubble' || item.kind === 'stamp') {
        doc.circle(tbX + 5.4, y - 1.1, 1.3, 'FD');
      } else if (item.kind === 'contour') {
        doc.setDrawColor(...hexToRgb(item.stroke));
        doc.line(tbX + 4, y - 1.1, tbX + 6.8, y - 1.1);
      } else {
        doc.rect(tbX + 4, y - 2.4, 2.8, item.kind === 'path' ? 1.8 : 2.6, 'FD');
      }
      doc.setTextColor(15, 23, 42);
      doc.setFontSize(rowStep < 3.6 ? 5.2 : 5.8);
      doc.text(
        item.valueText ? item.label.slice(0, 19) : item.label.slice(0, 26),
        tbX + 8.5,
        y
      );
      if (item.valueText) {
        doc.text(pdfSafeValue(item.valueText), tbX + tbW - 4, y, { align: 'right' });
      }
    };

    if (programItems.length > 0) {
      doc.setFontSize(6.2);
      doc.setTextColor(51, 65, 85);
      doc.text('PROGRAM & LEGEND', tbX + 4, ly);
      ly += rowStep;
      for (const item of programItems) {
        if (ly > by - 2.5) break;
        drawPdfLegendRow(item, ly);
        ly += rowStep;
      }
      ly += 1.2;
    }

    if (siteItems.length > 0 && ly + rowStep * 2 <= by) {
      doc.setFontSize(6.0);
      doc.setTextColor(51, 65, 85);
      doc.text(programItems.length > 0 ? 'SITE ELEMENTS' : 'SITE & LEGEND', tbX + 4, ly);
      ly += rowStep;
      for (const item of siteItems) {
        if (ly > by - 2.5) break;
        drawPdfLegendRow(item, ly);
        ly += rowStep;
      }
    }

    doc.setDrawColor(203, 213, 225);
    doc.line(tbX, by, tbX + tbW, by);
    const meta = (lbl: string, val: string, y: number) => {
      doc.setFontSize(5.2);
      doc.setTextColor(100, 116, 139);
      doc.text(lbl, tbX + 4, y);
      doc.setFontSize(7.2);
      doc.setTextColor(15, 23, 42);
      doc.text(val.slice(0, 30), tbX + 4, y + 3.4);
    };
    meta(
      'METRICS',
      `${summary.siteAreaSqM.toFixed(0)} m2 | Cov ${summary.siteCoveragePct?.toFixed(1) ?? '-'}% | FAR ${summary.far?.toFixed(2) ?? '-'}`,
      by + 4
    );
    meta('PROJECT', opts.projectTitle || 'Untitled Project', by + 13);
    meta('CLIENT', opts.titleBlock.clientName || '-', by + 22);
    meta('DESIGNER', opts.titleBlock.designerName || '-', by + 31);
    meta('DATE / SCALE', `${opts.titleBlock.date}  ·  1:${scaleDenom}`, by + 40);

    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(sheetCode, tbX + tbW - 4, by + 49, { align: 'right' });
  } else {
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text(opts.projectTitle || 'Untitled Project', tbX + 4, tbY + 17);
    doc.setFontSize(6.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Client: ${opts.titleBlock.clientName || '-'}  ·  Designer: ${opts.titleBlock.designerName || '-'}  ·  Scale 1:${scaleDenom}`,
      tbX + 4,
      tbY + 23
    );
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(sheetCode, tbX + tbW - 4, tbY + 10, { align: 'right' });
  }
}

function drawProgramSchedulePage(doc: jsPDF, opts: PdfExportOptions, sheetCode: string) {
  const { widthMm, heightMm } = getOrientedPaperMm(opts.paperSize, opts.orientation);
  const margin = 12;
  const summary = calculateFeasibilitySummary(opts.entities, opts.levels);

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.4);
  doc.rect(8, 8, widthMm - 16, heightMm - 16);

  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(`${opts.projectTitle} — Program & Feasibility Schedule`, margin + 4, 22);
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(`${sheetCode}  ·  ${opts.titleBlock.date}`, widthMm - margin - 4, 22, {
    align: 'right',
  });

  // KPI summary row
  const kpis = [
    ['Total Site Area', `${summary.siteAreaSqM.toFixed(1)} m2`],
    ['Building Footprint', `${summary.buildingFootprintSqM.toFixed(1)} m2`],
    ['Site Coverage', summary.siteCoveragePct !== null ? `${summary.siteCoveragePct.toFixed(1)}%` : '-'],
    ['Total GFA', `${summary.totalGfaSqM.toFixed(1)} m2`],
    ['FAR', summary.far !== null ? summary.far.toFixed(2) : '-'],
  ];
  const cardW = (widthMm - margin * 2 - 8) / kpis.length;
  kpis.forEach(([label, value], i) => {
    const x = margin + 4 + i * cardW;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.rect(x, 28, cardW - 3, 16, 'FD');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(label.toUpperCase(), x + 3, 33);
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(value, x + 3, 40);
  });

  // Table header
  let y = 55;
  const colX = [margin + 4, margin + 68, margin + 96, margin + 128, margin + 158, margin + 188];
  doc.setFillColor(241, 245, 249);
  doc.rect(margin + 4, y - 4, widthMm - margin * 2 - 8, 7, 'F');
  doc.setFontSize(7.5);
  doc.setTextColor(51, 65, 85);
  doc.text('PROGRAM / ZONE', colX[0] + 2, y + 0.5);
  doc.text('LEVEL', colX[1], y + 0.5);
  doc.text('CATEGORY', colX[2], y + 0.5);
  doc.text('TARGET (m2)', colX[3], y + 0.5);
  doc.text('DRAWN (m2)', colX[4], y + 0.5);
  doc.text('VARIANCE', colX[5], y + 0.5);
  y += 8;

  for (const row of summary.scheduleRows) {
    if (y > heightMm - 20) break;
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.15);
    doc.line(margin + 4, y + 2, widthMm - margin - 4, y + 2);
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text(row.label, colX[0] + 2, y);
    doc.text(row.levelName, colX[1], y);
    doc.text(row.category, colX[2], y);
    doc.text(row.targetAreaSqM !== null ? row.targetAreaSqM.toFixed(1) : '-', colX[3], y);
    doc.text(row.actualAreaSqM.toFixed(1), colX[4], y);
    doc.text(
      row.variancePct !== null
        ? `${row.variancePct > 0 ? '+' : ''}${row.variancePct.toFixed(1)}%`
        : '-',
      colX[5],
      y
    );
    y += 7;
  }
}

/** Generate and download the complete multi-page architectural PDF presentation package */
export function exportMultiPagePdf(opts: PdfExportOptions): void {
  const { widthMm, heightMm } = getOrientedPaperMm(opts.paperSize, opts.orientation);
  const doc = new jsPDF({
    orientation: opts.orientation,
    unit: 'mm',
    format: [widthMm, heightMm],
  });

  const groundId =
    opts.levels.find((l) => l.isGround)?.id ?? opts.levels[0]?.id ?? 'level-0';

  // Page 1: Site Analysis
  drawPdfPage(
    doc,
    opts,
    'Site Analysis & Context Plan',
    'A-001',
    groundId,
    { ...opts.layerFlags, bubbleDiagram: false, schematic: false }
  );

  // Page 2: Bubble Diagram & Zoning (exclude sun path, wind, surroundings)
  doc.addPage([widthMm, heightMm], opts.orientation);
  drawPdfPage(
    doc,
    opts,
    'Bubble Diagram & Zoning Plan',
    'A-002',
    groundId,
    { ...opts.layerFlags, siteAnalysis: false, schematic: false }
  );

  // Page 3+: Schematic Floor Plans for every created Level (exclude site analysis overlays)
  let sheetIdx = 101;
  for (const lvl of opts.levels) {
    doc.addPage([widthMm, heightMm], opts.orientation);
    drawPdfPage(
      doc,
      opts,
      `${lvl.name} — Schematic Layout`,
      `A-${sheetIdx}`,
      lvl.id,
      { ...opts.layerFlags, siteAnalysis: false, bubbleDiagram: false }
    );
    sheetIdx++;
  }

  // Final Page: Program Schedule & Feasibility Summary
  doc.addPage([widthMm, heightMm], opts.orientation);
  drawProgramSchedulePage(doc, opts, `A-${sheetIdx}`);

  doc.save(`${sanitizeSlug(opts.projectTitle)}-presentation.pdf`);
}
