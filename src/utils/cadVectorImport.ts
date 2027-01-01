import DxfParser, { type IDxf } from 'dxf-parser';
import type { DwgDatabase, DwgEntity } from '@mlightcad/libredwg-web';

export type CadSourceFormat = 'dxf' | 'dwg';

export interface ImportedCadBasemapResult {
  /** Safe SVG data URL ready for HTMLImageElement / Konva / PDF export */
  src: string;
  fileName: string;
  /** Explicit SVG raster dimensions in CSS pixels (preserves aspect ratio) */
  naturalWidth: number;
  naturalHeight: number;
  /** Real-world drawing span in meters */
  worldWidthM: number;
  worldHeightM: number;
  /** Computed pixels-per-meter so drawing opens at accurate real-world scale */
  pixelsPerMeter: number;
  /** True when $INSUNITS specified a recognized real-world unit */
  isCalibrated: boolean;
  /** Human-readable unit label (e.g. 'mm', 'cm', 'm', 'ft', 'in', 'unitless') */
  unitLabel: string;
  sourceFormat: CadSourceFormat;
  entityCount: number;
  layerCount: number;
  warnings: string[];
}

export const CAD_ACCEPT_ATTR =
  'image/png,image/jpeg,image/webp,image/svg+xml,.dxf,.dwg';

export function getCadFileExtension(fileName: string): CadSourceFormat | null {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith('.dxf')) return 'dxf';
  if (lower.endsWith('.dwg')) return 'dwg';
  return null;
}

export function isCadVectorFile(file: File | { name: string }): boolean {
  return getCadFileExtension(file.name) !== null;
}

// ---------------------------------------------------------------------------
// Units ($INSUNITS) → meters conversion
// ---------------------------------------------------------------------------

interface UnitInfo {
  metersPerUnit: number;
  label: string;
  known: boolean;
}

const INSUNITS_MAP: Record<number, UnitInfo> = {
  0: { metersPerUnit: 1, label: 'unitless', known: false },
  1: { metersPerUnit: 0.0254, label: 'in', known: true },
  2: { metersPerUnit: 0.3048, label: 'ft', known: true },
  3: { metersPerUnit: 1609.344, label: 'mi', known: true },
  4: { metersPerUnit: 0.001, label: 'mm', known: true },
  5: { metersPerUnit: 0.01, label: 'cm', known: true },
  6: { metersPerUnit: 1, label: 'm', known: true },
  7: { metersPerUnit: 1000, label: 'km', known: true },
  8: { metersPerUnit: 2.54e-8, label: 'microin', known: true },
  9: { metersPerUnit: 0.0000254, label: 'mil', known: true },
  10: { metersPerUnit: 0.9144, label: 'yd', known: true },
  11: { metersPerUnit: 1e-10, label: 'Å', known: true },
  12: { metersPerUnit: 1e-9, label: 'nm', known: true },
  13: { metersPerUnit: 1e-6, label: 'µm', known: true },
  14: { metersPerUnit: 0.1, label: 'dm', known: true },
  15: { metersPerUnit: 10, label: 'dam', known: true },
  16: { metersPerUnit: 100, label: 'hm', known: true },
  21: { metersPerUnit: 0.3048006096, label: 'US ft', known: true },
  22: { metersPerUnit: 0.0254000508, label: 'US in', known: true },
  23: { metersPerUnit: 0.9144018288, label: 'US yd', known: true },
  24: { metersPerUnit: 1609.3472187, label: 'US mi', known: true },
};

function resolveUnitInfo(insUnits?: number): UnitInfo {
  if (typeof insUnits === 'number' && Number.isFinite(insUnits)) {
    const found = INSUNITS_MAP[Math.round(insUnits)];
    if (found) return found;
  }
  return { metersPerUnit: 1, label: 'unitless', known: false };
}

// ---------------------------------------------------------------------------
// AutoCAD Color Index (ACI) → safe light-canvas drafting hex color
// ---------------------------------------------------------------------------

const ACI_BASE_COLORS: Record<number, string> = {
  1: '#dc2626', // red
  2: '#ca8a04', // yellow (darkened for light background legibility)
  3: '#16a34a', // green
  4: '#0891b2', // cyan
  5: '#2563eb', // blue
  6: '#c026d3', // magenta
  7: '#1e293b', // white/black foreground → drafting charcoal on light canvas
  8: '#64748b', // dark gray
  9: '#94a3b8', // light gray
};

function intRgbToHex(rgb: number): string {
  const clamped = Math.max(0, Math.min(0xffffff, Math.round(rgb)));
  return `#${clamped.toString(16).padStart(6, '0')}`;
}

function adaptColorForLightCanvas(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#1e293b';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return '#1e293b';
  }
  // Relative luminance (0..255). Pure white/near-white CAD lines become charcoal
  // so they stay crisp on DraftGrid's light canvas.
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (lum > 228) return '#1e293b';
  return `#${clean.toLowerCase()}`;
}

function aciToHex(aci: number): string {
  const idx = Math.abs(Math.round(aci));
  if (ACI_BASE_COLORS[idx]) return ACI_BASE_COLORS[idx];
  if (idx >= 250 && idx <= 255) {
    const shades = ['#334155', '#475569', '#64748b', '#7f8ea3', '#94a3b8', '#1e293b'];
    return shades[idx - 250] ?? '#475569';
  }
  if (idx >= 10 && idx <= 249) {
    // Approximate standard AutoCAD hue ramp (10..249) with readable saturation
    const hueIndex = Math.floor((idx - 10) / 10); // 0..23
    const row = idx % 10; // 0..9 (even = brighter, odd = darker)
    const hue = (hueIndex / 24) * 360;
    const lightnessMap = [42, 34, 48, 38, 44, 34, 38, 30, 32, 24];
    const lightness = lightnessMap[row] ?? 38;
    const sat = row >= 6 ? 42 : 72;
    return hslToHex(hue, sat, lightness);
  }
  return '#1e293b';
}

function hslToHex(h: number, s: number, l: number): string {
  const sn = s / 100;
  const ln = l / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = ln - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

// ---------------------------------------------------------------------------
// Geometry & transform helpers
// ---------------------------------------------------------------------------

interface Pt2 {
  x: number;
  y: number;
}

interface Transform2D {
  /** Affine 2D matrix: [a, b, c, d, tx, ty] → x' = a*x + c*y + tx, y' = b*x + d*y + ty */
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

const IDENTITY_TRANSFORM: Transform2D = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };

function applyTransform(t: Transform2D, p: Pt2): Pt2 {
  return {
    x: t.a * p.x + t.c * p.y + t.tx,
    y: t.b * p.x + t.d * p.y + t.ty,
  };
}

function multiplyTransforms(parent: Transform2D, child: Transform2D): Transform2D {
  return {
    a: parent.a * child.a + parent.c * child.b,
    b: parent.b * child.a + parent.d * child.b,
    c: parent.a * child.c + parent.c * child.d,
    d: parent.b * child.c + parent.d * child.d,
    tx: parent.a * child.tx + parent.c * child.ty + parent.tx,
    ty: parent.b * child.tx + parent.d * child.ty + parent.ty,
  };
}

function makeInsertTransform(
  pos: Pt2,
  scaleX: number,
  scaleY: number,
  rotationRad: number,
  basePoint: Pt2
): Transform2D {
  const cos = Math.cos(rotationRad);
  const sin = Math.sin(rotationRad);
  const a = cos * scaleX;
  const b = sin * scaleX;
  const c = -sin * scaleY;
  const d = cos * scaleY;
  return {
    a,
    b,
    c,
    d,
    tx: pos.x - (a * basePoint.x + c * basePoint.y),
    ty: pos.y - (b * basePoint.x + d * basePoint.y),
  };
}

function isFinitePt(p: Pt2): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanCadText(raw: string): string {
  return raw
    .replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, hex: string) =>
      String.fromCharCode(parseInt(hex, 16))
    )
    .replace(/\\P/gi, '\n')
    .replace(/\\[LOlo]/g, '')
    .replace(/\\[Ff][^;\\]*?(?:\|[^;\\]*)*;/g, '')
    .replace(/\\[KkCcHhWwTtAa][^;\\]*;/g, '')
    .replace(/\\S([^;^#]*)[/^#]([^;]*);/g, '$1/$2')
    .replace(/\\[a-zA-Z]+;/g, '')
    .replace(/%%[dD]/g, '°')
    .replace(/%%[pP]/g, '±')
    .replace(/%%[cC]/g, 'Ø')
    .replace(/%%[uUoO]/g, '')
    .replace(/\\\\/g, '\\')
    .replace(/[{}]/g, '')
    .trim();
}

function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const rounded = Math.round(n * 1000) / 1000;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

/**
 * Tessellates a polyline segment with an AutoCAD bulge factor into world points.
 * bulge = tan(includedAngle / 4), positive = CCW, negative = CW.
 */
function tessellateBulgeSegment(p1: Pt2, p2: Pt2, bulge: number): Pt2[] {
  if (!Number.isFinite(bulge) || Math.abs(bulge) < 1e-6) {
    return [p2];
  }
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-9) return [p2];

  const theta = 4 * Math.atan(bulge); // signed included angle
  const sinHalf = Math.sin(theta / 2);
  if (Math.abs(sinHalf) < 1e-9) return [p2];
  const radius = Math.abs(chord / (2 * sinHalf));

  // Distance from chord midpoint to arc center (signed along left normal)
  const h = (chord / 2) * ((1 - bulge * bulge) / (2 * bulge));
  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;
  const nx = -dy / chord;
  const ny = dx / chord;
  const cx = mx + nx * h;
  const cy = my + ny * h;

  const startAngle = Math.atan2(p1.y - cy, p1.x - cx);
  const steps = Math.max(4, Math.min(32, Math.ceil((Math.abs(theta) / Math.PI) * 16)));
  const out: Pt2[] = [];
  for (let i = 1; i <= steps; i++) {
    const a = startAngle + (theta * i) / steps;
    out.push({ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius });
  }
  return out;
}

function sampleArc(
  center: Pt2,
  radius: number,
  startRad: number,
  endRad: number,
  maxSteps = 48
): Pt2[] {
  if (!Number.isFinite(radius) || radius <= 0) return [];
  let sweep = endRad - startRad;
  while (sweep <= 0) sweep += Math.PI * 2;
  if (sweep > Math.PI * 2) sweep = Math.PI * 2;
  const steps = Math.max(6, Math.min(maxSteps, Math.ceil((sweep / (Math.PI * 2)) * maxSteps)));
  const pts: Pt2[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = startRad + (sweep * i) / steps;
    pts.push({ x: center.x + Math.cos(a) * radius, y: center.y + Math.sin(a) * radius });
  }
  return pts;
}

function sampleEllipse(
  center: Pt2,
  majorAxis: Pt2,
  axisRatio: number,
  startParam: number,
  endParam: number,
  maxSteps = 64
): Pt2[] {
  const rx = Math.hypot(majorAxis.x, majorAxis.y);
  if (!Number.isFinite(rx) || rx <= 0 || !Number.isFinite(axisRatio) || axisRatio <= 0) {
    return [];
  }
  const ry = rx * axisRatio;
  const rot = Math.atan2(majorAxis.y, majorAxis.x);
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);

  let sweep = endParam - startParam;
  if (Math.abs(sweep) < 1e-6) sweep = Math.PI * 2;
  while (sweep < 0) sweep += Math.PI * 2;
  if (sweep > Math.PI * 2 + 1e-6) sweep = Math.PI * 2;

  const steps = Math.max(12, Math.min(maxSteps, Math.ceil((sweep / (Math.PI * 2)) * maxSteps)));
  const pts: Pt2[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = startParam + (sweep * i) / steps;
    const lx = Math.cos(t) * rx;
    const ly = Math.sin(t) * ry;
    pts.push({
      x: center.x + lx * cosR - ly * sinR,
      y: center.y + lx * sinR + ly * cosR,
    });
  }
  return pts;
}

function deBoor(
  t: number,
  degree: number,
  ctrlPts: Pt2[],
  knots: number[],
  weights?: number[]
): Pt2 | null {
  const n = ctrlPts.length - 1;
  if (n < degree || knots.length < n + degree + 2) return null;

  let k = degree;
  for (let i = degree; i <= n; i++) {
    if (t >= knots[i] && t < knots[i + 1]) {
      k = i;
      break;
    }
    if (i === n) k = n;
  }

  const d: Array<{ x: number; y: number; w: number }> = [];
  for (let j = 0; j <= degree; j++) {
    const idx = k - degree + j;
    const p = ctrlPts[idx];
    if (!p) return null;
    const w = weights?.[idx] ?? 1;
    d.push({ x: p.x * w, y: p.y * w, w });
  }

  for (let r = 1; r <= degree; r++) {
    for (let j = degree; j >= r; j--) {
      const denom = knots[j + 1 + k - r] - knots[j + k - degree];
      const alpha = Math.abs(denom) > 1e-12 ? (t - knots[j + k - degree]) / denom : 0;
      d[j] = {
        x: (1 - alpha) * d[j - 1].x + alpha * d[j].x,
        y: (1 - alpha) * d[j - 1].y + alpha * d[j].y,
        w: (1 - alpha) * d[j - 1].w + alpha * d[j].w,
      };
    }
  }

  const out = d[degree];
  if (!out || Math.abs(out.w) < 1e-12) return null;
  return { x: out.x / out.w, y: out.y / out.w };
}

function sampleSpline(
  controlPoints: Pt2[],
  fitPoints: Pt2[],
  degree: number,
  knots: number[],
  weights?: number[]
): Pt2[] {
  if (controlPoints.length >= degree + 1 && knots.length >= controlPoints.length + degree + 1) {
    const tMin = knots[degree];
    const tMax = knots[controlPoints.length];
    if (Number.isFinite(tMin) && Number.isFinite(tMax) && tMax > tMin) {
      const steps = Math.max(16, Math.min(120, controlPoints.length * 8));
      const pts: Pt2[] = [];
      for (let i = 0; i <= steps; i++) {
        const t = tMin + ((tMax - tMin) * i) / steps;
        const p = deBoor(t, degree, controlPoints, knots, weights);
        if (p && isFinitePt(p)) pts.push(p);
      }
      if (pts.length >= 2) return pts;
    }
  }
  if (fitPoints.length >= 2) return fitPoints.filter(isFinitePt);
  return controlPoints.filter(isFinitePt);
}

// ---------------------------------------------------------------------------
// Normalized Vector IR → Crisp SVG
// ---------------------------------------------------------------------------

type CadPrimitive =
  | { kind: 'polyline'; points: Pt2[]; closed: boolean; color: string; layer: string }
  | { kind: 'solid'; points: Pt2[]; color: string; layer: string }
  | {
      kind: 'text';
      pos: Pt2;
      text: string;
      height: number;
      rotationRad: number;
      anchor: 'start' | 'middle' | 'end';
      color: string;
      layer: string;
    };

interface NormalizedDrawing {
  primitives: CadPrimitive[];
  layers: Set<string>;
  insUnits?: number;
  entityCount: number;
  warnings: string[];
}

const MAX_PRIMITIVES = 45000;
const MAX_BLOCK_DEPTH = 6;

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function createBounds(): Bounds {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}

function expandBounds(b: Bounds, p: Pt2): void {
  if (!isFinitePt(p)) return;
  if (p.x < b.minX) b.minX = p.x;
  if (p.y < b.minY) b.minY = p.y;
  if (p.x > b.maxX) b.maxX = p.x;
  if (p.y > b.maxY) b.maxY = p.y;
}

function computeDrawingBounds(primitives: CadPrimitive[]): Bounds {
  const b = createBounds();
  for (const prim of primitives) {
    if (prim.kind === 'polyline' || prim.kind === 'solid') {
      for (const p of prim.points) expandBounds(b, p);
    } else if (prim.kind === 'text') {
      expandBounds(b, prim.pos);
    }
  }
  return b;
}

function buildSvgFromNormalized(
  drawing: NormalizedDrawing,
  fileName: string,
  sourceFormat: CadSourceFormat
): ImportedCadBasemapResult {
  const bounds = computeDrawingBounds(drawing.primitives);
  if (
    !Number.isFinite(bounds.minX) ||
    !Number.isFinite(bounds.minY) ||
    !Number.isFinite(bounds.maxX) ||
    !Number.isFinite(bounds.maxY)
  ) {
    throw new Error('No 2D vector geometry was found in this CAD file.');
  }

  let rawW = bounds.maxX - bounds.minX;
  let rawH = bounds.maxY - bounds.minY;
  if (rawW <= 1e-6 && rawH <= 1e-6) {
    rawW = 10;
    rawH = 10;
  } else if (rawW <= 1e-6) {
    rawW = rawH * 0.25;
  } else if (rawH <= 1e-6) {
    rawH = rawW * 0.25;
  }

  // Add subtle 2.5% drafting margin so edge lines aren't clipped
  const pad = Math.max(rawW, rawH) * 0.025;
  const vbMinX = bounds.minX - pad;
  const vbMinY = bounds.minY - pad;
  const vbW = rawW + pad * 2;
  const vbH = rawH + pad * 2;

  // Explicit pixel dimensions keep HTMLImageElement naturalWidth/naturalHeight reliable
  const MAX_PX = 2400;
  const MIN_PX = 256;
  const aspect = vbW / vbH;
  let naturalWidth: number;
  let naturalHeight: number;
  if (aspect >= 1) {
    naturalWidth = MAX_PX;
    naturalHeight = Math.max(MIN_PX, Math.round(MAX_PX / aspect));
  } else {
    naturalHeight = MAX_PX;
    naturalWidth = Math.max(MIN_PX, Math.round(MAX_PX * aspect));
  }

  // Flip CAD +Y (up) to SVG +Y (down): svgY = maxY - worldY
  const toSvgY = (wy: number) => bounds.maxY + pad - wy;
  const toSvgX = (wx: number) => wx - vbMinX;

  // Compute crisp stroke width proportional to the drawing span
  const strokeWidth = Math.max(vbW, vbH) / 1400;

  // Group strokes by color so the SVG stays compact and fast to decode
  const pathByColor = new Map<string, string[]>();
  const solidParts: string[] = [];
  const textParts: string[] = [];

  for (const prim of drawing.primitives) {
    if (prim.kind === 'polyline') {
      if (prim.points.length < 2) continue;
      const parts: string[] = [
        `M${fmtNum(toSvgX(prim.points[0].x))} ${fmtNum(toSvgY(prim.points[0].y))}`,
      ];
      for (let i = 1; i < prim.points.length; i++) {
        parts.push(`L${fmtNum(toSvgX(prim.points[i].x))} ${fmtNum(toSvgY(prim.points[i].y))}`);
      }
      if (prim.closed) parts.push('Z');
      let arr = pathByColor.get(prim.color);
      if (!arr) {
        arr = [];
        pathByColor.set(prim.color, arr);
      }
      arr.push(parts.join(''));
    } else if (prim.kind === 'solid') {
      if (prim.points.length < 3) continue;
      const pts = prim.points
        .map((p) => `${fmtNum(toSvgX(p.x))},${fmtNum(toSvgY(p.y))}`)
        .join(' ');
      solidParts.push(
        `<polygon points="${pts}" fill="${escapeXml(prim.color)}" fill-opacity="0.22" stroke="${escapeXml(prim.color)}" stroke-width="${fmtNum(strokeWidth * 0.6)}"/>`
      );
    } else if (prim.kind === 'text') {
      const cleaned = cleanCadText(prim.text);
      if (!cleaned) continue;
      const sx = toSvgX(prim.pos.x);
      const sy = toSvgY(prim.pos.y);
      const fontSize = Math.max(vbW * 0.002, prim.height > 0 ? prim.height : vbW * 0.01);
      const rotDeg = (-prim.rotationRad * 180) / Math.PI;
      const transformAttr =
        Math.abs(rotDeg) > 0.05
          ? ` transform="rotate(${fmtNum(rotDeg)} ${fmtNum(sx)} ${fmtNum(sy)})"`
          : '';
      const lines = cleaned.split('\n').slice(0, 6);
      if (lines.length === 1) {
        textParts.push(
          `<text x="${fmtNum(sx)}" y="${fmtNum(sy)}" font-family="sans-serif" font-size="${fmtNum(fontSize)}" fill="${escapeXml(prim.color)}" text-anchor="${prim.anchor}" dominant-baseline="alphabetic"${transformAttr}>${escapeXml(lines[0])}</text>`
        );
      } else {
        const tspans = lines
          .map(
            (line, idx) =>
              `<tspan x="${fmtNum(sx)}" dy="${idx === 0 ? '0' : fmtNum(fontSize * 1.2)}">${escapeXml(line)}</tspan>`
          )
          .join('');
        textParts.push(
          `<text x="${fmtNum(sx)}" y="${fmtNum(sy)}" font-family="sans-serif" font-size="${fmtNum(fontSize)}" fill="${escapeXml(prim.color)}" text-anchor="${prim.anchor}"${transformAttr}>${tspans}</text>`
        );
      }
    }
  }

  const pathElements: string[] = [];
  for (const [color, dList] of pathByColor) {
    pathElements.push(
      `<path d="${dList.join('')}" stroke="${escapeXml(color)}" />`
    );
  }

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${naturalWidth}" height="${naturalHeight}" viewBox="0 0 ${fmtNum(vbW)} ${fmtNum(vbH)}">`,
    `<g fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="${fmtNum(strokeWidth)}">`,
    ...solidParts,
    ...pathElements,
    `</g>`,
    textParts.length > 0 ? `<g>${textParts.join('')}</g>` : '',
    `</svg>`,
  ].join('');

  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  // Convert raw CAD span into real-world meters using $INSUNITS
  const unitInfo = resolveUnitInfo(drawing.insUnits);
  let worldWidthM = vbW * unitInfo.metersPerUnit;
  let worldHeightM = vbH * unitInfo.metersPerUnit;
  let isCalibrated = unitInfo.known;

  // Guard against absurdly huge or tiny unitless drawings so canvas stays navigable
  if (!unitInfo.known || !Number.isFinite(worldWidthM) || worldWidthM <= 0) {
    const targetSpanM = 60;
    const scale = targetSpanM / Math.max(vbW, vbH);
    worldWidthM = vbW * scale;
    worldHeightM = vbH * scale;
    isCalibrated = false;
  } else if (Math.max(worldWidthM, worldHeightM) > 100000 || Math.max(worldWidthM, worldHeightM) < 0.01) {
    // Keep the drawing usable while warning the user to verify scale
    drawing.warnings.push(
      `Detected span (${worldWidthM.toFixed(2)} m × ${worldHeightM.toFixed(2)} m) is outside typical architectural range; calibrate scale if needed.`
    );
  }

  const pixelsPerMeter = Math.max(0.01, Math.round((naturalWidth / worldWidthM) * 1000) / 1000);

  return {
    src,
    fileName,
    naturalWidth,
    naturalHeight,
    worldWidthM: Math.round(worldWidthM * 100) / 100,
    worldHeightM: Math.round(worldHeightM * 100) / 100,
    pixelsPerMeter,
    isCalibrated,
    unitLabel: unitInfo.label,
    sourceFormat,
    entityCount: drawing.entityCount,
    layerCount: drawing.layers.size,
    warnings: drawing.warnings,
  };
}

// ---------------------------------------------------------------------------
// 1. ASCII DXF Parser (via dxf-parser)
// ---------------------------------------------------------------------------

function normalizeDxf(dxf: IDxf): NormalizedDrawing {
  const primitives: CadPrimitive[] = [];
  const usedLayers = new Set<string>();
  const warnings: string[] = [];
  let entityCount = 0;

  const layerTable = dxf.tables?.layer?.layers ?? {};

  const isLayerHidden = (layerName: string): boolean => {
    const l = layerTable[layerName];
    if (!l) return false;
    return l.visible === false || l.frozen === true;
  };

  const resolveDxfColor = (
    ent: Record<string, unknown>,
    layerName: string,
    parentColor: string
  ): string => {
    const ci = typeof ent.colorIndex === 'number' ? ent.colorIndex : undefined;
    const rawColor = typeof ent.color === 'number' ? ent.color : undefined;
    if (ci === 0) return parentColor; // ByBlock
    if (typeof ci === 'number' && ci > 0 && ci < 256) {
      return aciToHex(ci);
    }
    if (typeof rawColor === 'number' && rawColor >= 0 && ci !== 256) {
      return adaptColorForLightCanvas(intRgbToHex(rawColor));
    }
    const layer = layerTable[layerName];
    if (layer) {
      if (typeof layer.colorIndex === 'number' && layer.colorIndex > 0 && layer.colorIndex < 256) {
        return aciToHex(layer.colorIndex);
      }
      if (typeof layer.color === 'number' && layer.color >= 0) {
        return adaptColorForLightCanvas(intRgbToHex(layer.color));
      }
    }
    return parentColor || '#1e293b';
  };

  const pushPoly = (pts: Pt2[], closed: boolean, color: string, layer: string, t: Transform2D) => {
    if (primitives.length >= MAX_PRIMITIVES) return;
    const transformed = pts.map((p) => applyTransform(t, p)).filter(isFinitePt);
    if (transformed.length < 2) return;
    primitives.push({ kind: 'polyline', points: transformed, closed, color, layer });
  };

  const visitEntity = (
    rawEnt: Record<string, unknown>,
    transform: Transform2D,
    parentLayer: string,
    parentColor: string,
    depth: number
  ) => {
    if (primitives.length >= MAX_PRIMITIVES) return;
    const type = String(rawEnt.type ?? '').toUpperCase();
    if (rawEnt.inPaperSpace === true) return;

    const entLayer =
      typeof rawEnt.layer === 'string' && rawEnt.layer.length > 0
        ? rawEnt.layer === '0'
          ? parentLayer
          : rawEnt.layer
        : parentLayer;

    if (depth === 0 && isLayerHidden(entLayer)) return;
    const color = resolveDxfColor(rawEnt, entLayer, parentColor);
    usedLayers.add(entLayer);
    entityCount++;

    switch (type) {
      case 'LINE': {
        const verts = rawEnt.vertices as Array<Pt2> | undefined;
        if (Array.isArray(verts) && verts.length >= 2) {
          pushPoly(verts.slice(0, 2), false, color, entLayer, transform);
        }
        break;
      }

      case 'LWPOLYLINE':
      case 'POLYLINE': {
        const verts = rawEnt.vertices as Array<Pt2 & { bulge?: number }> | undefined;
        if (!Array.isArray(verts) || verts.length < 2) break;
        const closed = Boolean(rawEnt.shape);
        const pts: Pt2[] = [{ x: verts[0].x, y: verts[0].y }];
        for (let i = 0; i < verts.length - 1; i++) {
          const seg = tessellateBulgeSegment(verts[i], verts[i + 1], verts[i].bulge ?? 0);
          pts.push(...seg);
        }
        if (closed) {
          const last = verts[verts.length - 1];
          const seg = tessellateBulgeSegment(last, verts[0], last.bulge ?? 0);
          // Skip duplicating the start point since closed draws Z
          if (seg.length > 1) pts.push(...seg.slice(0, -1));
        }
        pushPoly(pts, closed, color, entLayer, transform);
        break;
      }

      case 'CIRCLE': {
        const center = rawEnt.center as Pt2 | undefined;
        const radius = Number(rawEnt.radius);
        if (center && Number.isFinite(radius) && radius > 0) {
          const pts = sampleArc(center, radius, 0, Math.PI * 2, 48);
          pushPoly(pts, true, color, entLayer, transform);
        }
        break;
      }

      case 'ARC': {
        const center = rawEnt.center as Pt2 | undefined;
        const radius = Number(rawEnt.radius);
        const startAngle = Number(rawEnt.startAngle);
        const endAngle = Number(rawEnt.endAngle);
        if (center && Number.isFinite(radius) && radius > 0) {
          const pts = sampleArc(center, radius, startAngle, endAngle, 48);
          pushPoly(pts, false, color, entLayer, transform);
        }
        break;
      }

      case 'ELLIPSE': {
        const center = rawEnt.center as Pt2 | undefined;
        const major = rawEnt.majorAxisEndPoint as Pt2 | undefined;
        const ratio = Number(rawEnt.axisRatio);
        const startAngle = Number(rawEnt.startAngle ?? 0);
        const endAngle = Number(rawEnt.endAngle ?? Math.PI * 2);
        if (center && major && Number.isFinite(ratio) && ratio > 0) {
          const pts = sampleEllipse(center, major, ratio, startAngle, endAngle, 64);
          pushPoly(pts, Math.abs(endAngle - startAngle) >= Math.PI * 2 - 1e-4, color, entLayer, transform);
        }
        break;
      }

      case 'SPLINE': {
        const ctrl = Array.isArray(rawEnt.controlPoints) ? (rawEnt.controlPoints as Pt2[]) : [];
        const fit = Array.isArray(rawEnt.fitPoints) ? (rawEnt.fitPoints as Pt2[]) : [];
        const degree = Number(rawEnt.degreeOfSplineCurve ?? 3);
        const knots = Array.isArray(rawEnt.knotValues) ? (rawEnt.knotValues as number[]) : [];
        const pts = sampleSpline(ctrl, fit, degree, knots);
        pushPoly(pts, Boolean(rawEnt.closed), color, entLayer, transform);
        break;
      }

      case 'SOLID':
      case '3DFACE': {
        const pts = rawEnt.points as Pt2[] | undefined;
        if (Array.isArray(pts) && pts.length >= 3) {
          // AutoCAD SOLID order is (0, 1, 3, 2) for a bowtie-free quad
          const ordered =
            type === 'SOLID' && pts.length === 4 ? [pts[0], pts[1], pts[3], pts[2]] : pts;
          const transformed = ordered.map((p) => applyTransform(transform, p)).filter(isFinitePt);
          if (transformed.length >= 3) {
            primitives.push({ kind: 'solid', points: transformed, color, layer: entLayer });
          }
        }
        break;
      }

      case 'TEXT':
      case 'MTEXT': {
        const text = typeof rawEnt.text === 'string' ? rawEnt.text : '';
        const pos =
          (type === 'MTEXT' ? rawEnt.position : rawEnt.startPoint) as Pt2 | undefined;
        const height = Number(type === 'MTEXT' ? rawEnt.height : rawEnt.textHeight);
        if (text && pos && isFinitePt(pos)) {
          const wp = applyTransform(transform, pos);
          const scale = Math.hypot(transform.a, transform.b) || 1;
          // In dxf-parser, TEXT.rotation is degrees; MTEXT.rotation is radians
          const rotRad =
            type === 'TEXT'
              ? ((Number(rawEnt.rotation ?? 0) * Math.PI) / 180)
              : Number(rawEnt.rotation ?? 0);
          const halign = Number(rawEnt.halign ?? 0);
          const anchor: 'start' | 'middle' | 'end' =
            halign === 1 || halign === 4 ? 'middle' : halign === 2 ? 'end' : 'start';
          primitives.push({
            kind: 'text',
            pos: wp,
            text,
            height: Number.isFinite(height) && height > 0 ? height * scale : 0,
            rotationRad: rotRad + Math.atan2(transform.b, transform.a),
            anchor,
            color,
            layer: entLayer,
          });
        }
        break;
      }

      case 'INSERT': {
        if (depth >= MAX_BLOCK_DEPTH) return;
        const blockName = String(rawEnt.name ?? '');
        const block = dxf.blocks?.[blockName];
        if (!block || !Array.isArray(block.entities)) return;
        const pos = (rawEnt.position as Pt2 | undefined) ?? { x: 0, y: 0 };
        const xScale = Number.isFinite(Number(rawEnt.xScale)) ? Number(rawEnt.xScale) : 1;
        const yScale = Number.isFinite(Number(rawEnt.yScale)) ? Number(rawEnt.yScale) : 1;
        // dxf-parser stores INSERT.rotation in degrees
        const rotRad = ((Number(rawEnt.rotation ?? 0) * Math.PI) / 180);
        const basePoint: Pt2 = block.position ?? { x: 0, y: 0 };
        const cols = Math.max(1, Math.min(50, Number(rawEnt.columnCount ?? 1)));
        const rows = Math.max(1, Math.min(50, Number(rawEnt.rowCount ?? 1)));
        const colSpacing = Number(rawEnt.columnSpacing ?? 0);
        const rowSpacing = Number(rawEnt.rowSpacing ?? 0);

        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const offsetX = c * colSpacing;
            const offsetY = r * rowSpacing;
            const cos = Math.cos(rotRad);
            const sin = Math.sin(rotRad);
            const instPos = {
              x: pos.x + offsetX * cos - offsetY * sin,
              y: pos.y + offsetX * sin + offsetY * cos,
            };
            const localT = makeInsertTransform(instPos, xScale, yScale, rotRad, basePoint);
            const nextT = multiplyTransforms(transform, localT);
            for (const child of block.entities) {
              visitEntity(
                child as unknown as Record<string, unknown>,
                nextT,
                entLayer,
                color,
                depth + 1
              );
            }
          }
        }
        break;
      }

      default:
        break;
    }
  };

  for (const ent of dxf.entities ?? []) {
    visitEntity(ent as unknown as Record<string, unknown>, IDENTITY_TRANSFORM, '0', '#1e293b', 0);
  }

  if (primitives.length >= MAX_PRIMITIVES) {
    warnings.push(`Drawing was capped at ${MAX_PRIMITIVES.toLocaleString()} vector primitives for smooth performance.`);
  }

  const rawInsUnits = dxf.header?.['$INSUNITS'];
  const insUnits = typeof rawInsUnits === 'number' ? rawInsUnits : undefined;

  return {
    primitives,
    layers: usedLayers,
    insUnits,
    entityCount,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// 2. Binary DWG (and Binary DXF fallback) Parser via @mlightcad/libredwg-web
// ---------------------------------------------------------------------------

let libreDwgPromise: Promise<import('@mlightcad/libredwg-web').LibreDwgEx> | null = null;

async function getLibreDwg() {
  if (!libreDwgPromise) {
    libreDwgPromise = (async () => {
      const mod = await import('@mlightcad/libredwg-web');
      return mod.LibreDwg.create('/wasm');
    })().catch((err) => {
      libreDwgPromise = null;
      throw err;
    });
  }
  return libreDwgPromise;
}

function normalizeDwgDatabase(db: DwgDatabase): NormalizedDrawing {
  const primitives: CadPrimitive[] = [];
  const usedLayers = new Set<string>();
  const warnings: string[] = [];
  let entityCount = 0;

  const layerMap = new Map<
    string,
    { colorIndex?: number; color?: number; frozen?: boolean; off?: boolean }
  >();
  for (const entry of db.tables?.LAYER?.entries ?? []) {
    layerMap.set(entry.name, {
      colorIndex: entry.colorIndex,
      color: entry.color,
      frozen: entry.frozen,
      off: entry.off,
    });
  }

  const blockMap = new Map<string, { basePoint: Pt2; entities: DwgEntity[] }>();
  for (const br of db.tables?.BLOCK_RECORD?.entries ?? []) {
    if (br?.name && Array.isArray(br.entities)) {
      blockMap.set(br.name, {
        basePoint: { x: br.basePoint?.x ?? 0, y: br.basePoint?.y ?? 0 },
        entities: br.entities,
      });
    }
  }

  const isLayerHidden = (layerName: string): boolean => {
    const l = layerMap.get(layerName);
    if (!l) return false;
    return Boolean(l.off || l.frozen);
  };

  const resolveDwgColor = (
    ent: DwgEntity,
    layerName: string,
    parentColor: string
  ): string => {
    if (ent.colorIndex === 0) return parentColor; // ByBlock
    if (typeof ent.colorIndex === 'number' && ent.colorIndex > 0 && ent.colorIndex < 256) {
      return aciToHex(ent.colorIndex);
    }
    if (typeof ent.color === 'number' && ent.color > 0 && ent.colorIndex !== 256) {
      return adaptColorForLightCanvas(intRgbToHex(ent.color));
    }
    const layer = layerMap.get(layerName);
    if (layer) {
      if (typeof layer.colorIndex === 'number' && layer.colorIndex > 0 && layer.colorIndex < 256) {
        return aciToHex(layer.colorIndex);
      }
      if (typeof layer.color === 'number' && layer.color > 0) {
        return adaptColorForLightCanvas(intRgbToHex(layer.color));
      }
    }
    return parentColor || '#1e293b';
  };

  const pushPoly = (pts: Pt2[], closed: boolean, color: string, layer: string, t: Transform2D) => {
    if (primitives.length >= MAX_PRIMITIVES) return;
    const transformed = pts.map((p) => applyTransform(t, p)).filter(isFinitePt);
    if (transformed.length < 2) return;
    primitives.push({ kind: 'polyline', points: transformed, closed, color, layer });
  };

  const visitEntity = (
    ent: DwgEntity,
    transform: Transform2D,
    parentLayer: string,
    parentColor: string,
    depth: number
  ) => {
    if (!ent || primitives.length >= MAX_PRIMITIVES) return;
    if (ent.isInPaperSpace) return;
    if (ent.isVisible === false) return;

    const entLayer = ent.layer && ent.layer !== '0' ? ent.layer : parentLayer;
    if (depth === 0 && isLayerHidden(entLayer)) return;
    const color = resolveDwgColor(ent, entLayer, parentColor);
    usedLayers.add(entLayer);
    entityCount++;

    const e = ent as unknown as Record<string, unknown>;
    const type = String(ent.type ?? '').toUpperCase();

    switch (type) {
      case 'LINE': {
        const s = e.startPoint as Pt2 | undefined;
        const end = e.endPoint as Pt2 | undefined;
        if (s && end) pushPoly([s, end], false, color, entLayer, transform);
        break;
      }

      case 'LWPOLYLINE': {
        const verts = e.vertices as Array<Pt2 & { bulge?: number }> | undefined;
        if (!Array.isArray(verts) || verts.length < 2) break;
        const flag = Number(e.flag ?? 0);
        // LibreDWG uses 0x200 for closed LWPOLYLINE, DXF uses 0x1
        const closed = Boolean((flag & 0x200) || (flag & 0x1));
        const pts: Pt2[] = [{ x: verts[0].x, y: verts[0].y }];
        for (let i = 0; i < verts.length - 1; i++) {
          pts.push(...tessellateBulgeSegment(verts[i], verts[i + 1], verts[i].bulge ?? 0));
        }
        if (closed) {
          const last = verts[verts.length - 1];
          const seg = tessellateBulgeSegment(last, verts[0], last.bulge ?? 0);
          if (seg.length > 1) pts.push(...seg.slice(0, -1));
        }
        pushPoly(pts, closed, color, entLayer, transform);
        break;
      }

      case 'POLYLINE2D':
      case 'POLYLINE3D':
      case 'POLYLINE': {
        const verts = e.vertices as Array<Pt2 & { bulge?: number }> | undefined;
        if (!Array.isArray(verts) || verts.length < 2) break;
        const flag = Number(e.flag ?? 0);
        const closed = Boolean(flag & 0x1);
        const pts: Pt2[] = [{ x: verts[0].x, y: verts[0].y }];
        for (let i = 0; i < verts.length - 1; i++) {
          pts.push(...tessellateBulgeSegment(verts[i], verts[i + 1], verts[i].bulge ?? 0));
        }
        if (closed) {
          const last = verts[verts.length - 1];
          const seg = tessellateBulgeSegment(last, verts[0], last.bulge ?? 0);
          if (seg.length > 1) pts.push(...seg.slice(0, -1));
        }
        pushPoly(pts, closed, color, entLayer, transform);
        break;
      }

      case 'CIRCLE': {
        const center = e.center as Pt2 | undefined;
        const radius = Number(e.radius);
        if (center && Number.isFinite(radius) && radius > 0) {
          pushPoly(sampleArc(center, radius, 0, Math.PI * 2, 48), true, color, entLayer, transform);
        }
        break;
      }

      case 'ARC': {
        const center = e.center as Pt2 | undefined;
        const radius = Number(e.radius);
        const startAngle = Number(e.startAngle);
        const endAngle = Number(e.endAngle);
        if (center && Number.isFinite(radius) && radius > 0) {
          pushPoly(
            sampleArc(center, radius, startAngle, endAngle, 48),
            false,
            color,
            entLayer,
            transform
          );
        }
        break;
      }

      case 'ELLIPSE': {
        const center = e.center as Pt2 | undefined;
        const major = e.majorAxisEndPoint as Pt2 | undefined;
        const ratio = Number(e.axisRatio);
        const startAngle = Number(e.startAngle ?? 0);
        const endAngle = Number(e.endAngle ?? Math.PI * 2);
        if (center && major && Number.isFinite(ratio) && ratio > 0) {
          const pts = sampleEllipse(center, major, ratio, startAngle, endAngle, 64);
          pushPoly(
            pts,
            Math.abs(endAngle - startAngle) >= Math.PI * 2 - 1e-4,
            color,
            entLayer,
            transform
          );
        }
        break;
      }

      case 'SPLINE': {
        const ctrl = Array.isArray(e.controlPoints) ? (e.controlPoints as Pt2[]) : [];
        const fit = Array.isArray(e.fitPoints) ? (e.fitPoints as Pt2[]) : [];
        const degree = Number(e.degree ?? 3);
        const knots = Array.isArray(e.knots) ? (e.knots as number[]) : [];
        const weights = Array.isArray(e.weights) ? (e.weights as number[]) : undefined;
        const flag = Number(e.flag ?? 0);
        const pts = sampleSpline(ctrl, fit, degree, knots, weights);
        pushPoly(pts, Boolean(flag & 0x1), color, entLayer, transform);
        break;
      }

      case 'SOLID': {
        const c1 = e.corner1 as Pt2 | undefined;
        const c2 = e.corner2 as Pt2 | undefined;
        const c3 = e.corner3 as Pt2 | undefined;
        const c4 = e.corner4 as Pt2 | undefined;
        if (c1 && c2 && c3) {
          const raw = c4 ? [c1, c2, c4, c3] : [c1, c2, c3];
          const transformed = raw.map((p) => applyTransform(transform, p)).filter(isFinitePt);
          if (transformed.length >= 3) {
            primitives.push({ kind: 'solid', points: transformed, color, layer: entLayer });
          }
        }
        break;
      }

      case '3DFACE': {
        const c1 = e.corner1 as Pt2 | undefined;
        const c2 = e.corner2 as Pt2 | undefined;
        const c3 = e.corner3 as Pt2 | undefined;
        const c4 = e.corner4 as Pt2 | undefined;
        if (c1 && c2 && c3) {
          const raw = c4 ? [c1, c2, c3, c4] : [c1, c2, c3];
          const transformed = raw.map((p) => applyTransform(transform, p)).filter(isFinitePt);
          if (transformed.length >= 3) {
            primitives.push({ kind: 'solid', points: transformed, color, layer: entLayer });
          }
        }
        break;
      }

      case 'TEXT': {
        const text = typeof e.text === 'string' ? e.text : '';
        const halign = Number(e.halign ?? 0);
        const pos = (halign > 0 && e.endPoint ? e.endPoint : e.startPoint) as Pt2 | undefined;
        const height = Number(e.textHeight);
        if (text && pos && isFinitePt(pos)) {
          const wp = applyTransform(transform, pos);
          const scale = Math.hypot(transform.a, transform.b) || 1;
          const rotRad = Number(e.rotation ?? 0);
          const anchor: 'start' | 'middle' | 'end' =
            halign === 1 || halign === 4 ? 'middle' : halign === 2 ? 'end' : 'start';
          primitives.push({
            kind: 'text',
            pos: wp,
            text,
            height: Number.isFinite(height) && height > 0 ? height * scale : 0,
            rotationRad: rotRad + Math.atan2(transform.b, transform.a),
            anchor,
            color,
            layer: entLayer,
          });
        }
        break;
      }

      case 'MTEXT': {
        const text = typeof e.text === 'string' ? e.text : '';
        const pos = e.insertionPoint as Pt2 | undefined;
        const height = Number(e.textHeight);
        if (text && pos && isFinitePt(pos)) {
          const wp = applyTransform(transform, pos);
          const scale = Math.hypot(transform.a, transform.b) || 1;
          const dir = e.direction as Pt2 | undefined;
          const rotRad =
            dir && (Math.abs(dir.x) > 1e-6 || Math.abs(dir.y) > 1e-6)
              ? Math.atan2(dir.y, dir.x)
              : Number(e.rotation ?? 0);
          const ap = Number(e.attachmentPoint ?? 1);
          const anchor: 'start' | 'middle' | 'end' =
            ap === 2 || ap === 5 || ap === 8
              ? 'middle'
              : ap === 3 || ap === 6 || ap === 9
                ? 'end'
                : 'start';
          primitives.push({
            kind: 'text',
            pos: wp,
            text,
            height: Number.isFinite(height) && height > 0 ? height * scale : 0,
            rotationRad: rotRad + Math.atan2(transform.b, transform.a),
            anchor,
            color,
            layer: entLayer,
          });
        }
        break;
      }

      case 'INSERT': {
        if (depth >= MAX_BLOCK_DEPTH) return;
        const blockName = String(e.name ?? '');
        const block = blockMap.get(blockName);
        if (!block) return;
        const pos = (e.insertionPoint as Pt2 | undefined) ?? { x: 0, y: 0 };
        const xScale = Number.isFinite(Number(e.xScale)) ? Number(e.xScale) : 1;
        const yScale = Number.isFinite(Number(e.yScale)) ? Number(e.yScale) : 1;
        const rotRad = Number(e.rotation ?? 0);
        const cols = Math.max(1, Math.min(50, Number(e.columnCount ?? 1)));
        const rows = Math.max(1, Math.min(50, Number(e.rowCount ?? 1)));
        const colSpacing = Number(e.columnSpacing ?? 0);
        const rowSpacing = Number(e.rowSpacing ?? 0);

        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const offsetX = c * colSpacing;
            const offsetY = r * rowSpacing;
            const cos = Math.cos(rotRad);
            const sin = Math.sin(rotRad);
            const instPos = {
              x: pos.x + offsetX * cos - offsetY * sin,
              y: pos.y + offsetX * sin + offsetY * cos,
            };
            const localT = makeInsertTransform(instPos, xScale, yScale, rotRad, block.basePoint);
            const nextT = multiplyTransforms(transform, localT);
            for (const child of block.entities) {
              visitEntity(child, nextT, entLayer, color, depth + 1);
            }
          }
        }
        break;
      }

      default:
        break;
    }
  };

  for (const ent of db.entities ?? []) {
    visitEntity(ent, IDENTITY_TRANSFORM, '0', '#1e293b', 0);
  }

  if (primitives.length >= MAX_PRIMITIVES) {
    warnings.push(`Drawing was capped at ${MAX_PRIMITIVES.toLocaleString()} vector primitives for smooth performance.`);
  }

  const insUnits =
    typeof db.header?.INSUNITS === 'number' ? db.header.INSUNITS : undefined;

  return {
    primitives,
    layers: usedLayers,
    insUnits,
    entityCount,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// Public entry points
// ---------------------------------------------------------------------------

/**
 * Pure ASCII DXF string → ImportedCadBasemapResult (works in both browser and Node tests).
 */
export function parseDxfTextToBasemap(
  dxfText: string,
  fileName: string
): ImportedCadBasemapResult {
  const parser = new DxfParser();
  const parsed = parser.parseSync(dxfText);
  if (!parsed) {
    throw new Error('Could not parse DXF contents. Ensure the file is a valid AutoCAD DXF.');
  }
  const normalized = normalizeDxf(parsed);
  return buildSvgFromNormalized(normalized, fileName, 'dxf');
}

function isBinaryDxf(buffer: ArrayBuffer): boolean {
  const head = new Uint8Array(buffer, 0, Math.min(24, buffer.byteLength));
  const ascii = String.fromCharCode(...head);
  return ascii.startsWith('AutoCAD Binary DXF');
}

/**
 * Imports a user-selected `.dxf` or `.dwg` file directly in the browser as a
 * crisp, scale-aware SVG vector basemap.
 */
export async function importCadVectorFile(
  file: File
): Promise<ImportedCadBasemapResult> {
  const ext = getCadFileExtension(file.name);
  if (!ext) {
    throw new Error(`Unsupported CAD file format: ${file.name}. Use .dxf or .dwg.`);
  }

  const buffer = await file.arrayBuffer();

  if (ext === 'dxf' && !isBinaryDxf(buffer)) {
    const text = new TextDecoder('utf-8').decode(buffer);
    try {
      return parseDxfTextToBasemap(text, file.name);
    } catch (firstErr) {
      // Fallback to LibreDWG WASM for DXF dialects dxf-parser couldn't handle
      try {
        return await parseWithLibreDwg(buffer, file.name, 'dxf');
      } catch {
        throw firstErr;
      }
    }
  }

  // Binary DWG or binary DXF → LibreDWG WASM
  return parseWithLibreDwg(buffer, file.name, ext);
}

async function parseWithLibreDwg(
  buffer: ArrayBuffer,
  fileName: string,
  format: CadSourceFormat
): Promise<ImportedCadBasemapResult> {
  const mod = await import('@mlightcad/libredwg-web');
  const libredwg = await getLibreDwg();
  const fileType = format === 'dwg' ? mod.Dwg_File_Type.DWG : mod.Dwg_File_Type.DXF;

  let dwgPtr: number | undefined;
  try {
    dwgPtr = libredwg.dwg_read_data(buffer, fileType);
    if (!dwgPtr) {
      throw new Error(
        `Could not read ${format.toUpperCase()} file "${fileName}". Try saving as AutoCAD 2013/2018 DWG or ASCII DXF.`
      );
    }
    const db = libredwg.convert(dwgPtr);
    const normalized = normalizeDwgDatabase(db);
    return buildSvgFromNormalized(normalized, fileName, format);
  } finally {
    if (dwgPtr) {
      libredwg.dwg_free(dwgPtr);
    }
  }
}
