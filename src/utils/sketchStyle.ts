import type { Point } from '../types/cad';

export type DrawingStyleMode = 'sketch' | 'technical';

export const SKETCH_FONT_FAMILY = '"Architects Daughter", "Caveat", cursive';
export const SKETCH_INK_LIGHT = '#141414';
export const SKETCH_INK_DARK = '#f1f5f9';

export const ARCHITECTURAL_MARKER_PALETTE = [
  { name: 'Coral', fill: '#f06449', stroke: '#141414' },
  { name: 'Teal', fill: '#6cc5c8', stroke: '#141414' },
  { name: 'Mustard', fill: '#f4be41', stroke: '#141414' },
  { name: 'Tangerine', fill: '#f09d46', stroke: '#141414' },
  { name: 'Lavender', fill: '#9b7bd8', stroke: '#141414' },
  { name: 'Peach', fill: '#fed8a6', stroke: '#141414' },
  { name: 'Rose', fill: '#f497b6', stroke: '#141414' },
  { name: 'Sage', fill: '#95d5a7', stroke: '#141414' },
] as const;

/** Deterministic FNV-1a string hash so hand-sketched wobble never jitters across redraws */
export function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic PRNG returning values in [0, 1) */
export function createSeededRandom(seedInput: string | number): () => number {
  let s = typeof seedInput === 'number' ? seedInput >>> 0 : hashSeed(seedInput);
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Return crisp ALL-CAPS hand lettering in sketch mode */
export function formatDraftingText(text: string, isSketch: boolean): string {
  return isSketch ? text.toUpperCase() : text;
}

/**
 * Generate a flat array of coordinates forming an organic, hand-drawn oval/bubble contour.
 * Pass directly into `Konva.Line({ points, closed: true, tension: 0.42 })` or Canvas 2D bezier loop.
 */
export function buildSketchBlobFlatPoints(
  rx: number,
  ry: number,
  seed: string,
  wobbleRatio = 0.065,
  segments = 24
): number[] {
  const rand = createSeededRandom(seed);
  const p1 = rand() * Math.PI * 2;
  const p2 = rand() * Math.PI * 2;
  const p3 = rand() * Math.PI * 2;
  const asymX = (rand() - 0.5) * 0.06;
  const asymY = (rand() - 0.5) * 0.06;
  const flat: number[] = [];

  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const wave =
      Math.sin(a * 2 + p1) * wobbleRatio * 0.65 +
      Math.cos(a * 3 + p2) * wobbleRatio * 0.45 +
      Math.sin(a * 5 + p3) * wobbleRatio * 0.18;
    const scale = 1 + wave;
    const x = Math.cos(a) * rx * scale + Math.sin(a) * rx * asymX;
    const y = Math.sin(a) * ry * scale + Math.cos(a) * ry * asymY;
    flat.push(x, y);
  }
  return flat;
}

/**
 * Build a hand-drawn straight segment with subtle mid-span bow and slight corner overshoot,
 * matching architectural marker single-line diagrams.
 */
export function buildSketchSegmentPoints(
  a: Point,
  b: Point,
  seed: string,
  overshootPx = 4.5,
  wobblePx = 1.2
): number[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return [a.x, a.y, b.x, b.y];
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const rand = createSeededRandom(seed);

  const osStart = overshootPx * (0.65 + rand() * 0.7);
  const osEnd = overshootPx * (0.65 + rand() * 0.7);
  const midJitter = (rand() - 0.5) * 2 * wobblePx;
  const q1Jitter = (rand() - 0.5) * 1.4 * wobblePx;
  const q3Jitter = (rand() - 0.5) * 1.4 * wobblePx;

  const p0x = a.x - ux * osStart;
  const p0y = a.y - uy * osStart;
  const p1x = a.x + dx * 0.28 + nx * q1Jitter;
  const p1y = a.y + dy * 0.28 + ny * q1Jitter;
  const p2x = a.x + dx * 0.55 + nx * midJitter;
  const p2y = a.y + dy * 0.55 + ny * midJitter;
  const p3x = a.x + dx * 0.8 + nx * q3Jitter;
  const p3y = a.y + dy * 0.8 + ny * q3Jitter;
  const p4x = b.x + ux * osEnd;
  const p4y = b.y + uy * osEnd;

  return [p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y, p4x, p4y];
}

/**
 * Generate iconic hand-drawn parallel ladder hatch ticks (`|||||`) between two bubble perimeters,
 * exactly matching architectural adjacency bubble diagrams.
 */
export function buildAdjacencyTickSegments(
  p0: Point,
  p1: Point,
  spacingPx = 5.5,
  halfWidthPx = 6.5,
  seed = 'ticks'
): [number, number, number, number][] {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const len = Math.hypot(dx, dy);
  if (len < 6) return [];

  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const rand = createSeededRandom(seed);

  const count = Math.max(2, Math.min(24, Math.floor((len - 4) / spacingPx)));
  const startPad = (len - (count - 1) * spacingPx) / 2;
  const ticks: [number, number, number, number][] = [];

  for (let i = 0; i < count; i++) {
    const dist = startPad + i * spacingPx;
    const cx = p0.x + ux * dist;
    const cy = p0.y + uy * dist;
    const slant = (rand() - 0.5) * 1.4;
    const w = halfWidthPx * (0.88 + rand() * 0.24);
    ticks.push([
      cx - nx * w - ux * slant,
      cy - ny * w - uy * slant,
      cx + nx * w + ux * slant,
      cy + ny * w + uy * slant,
    ]);
  }
  return ticks;
}

/** Build a smooth closed rounded rectangle with slight organic hand-drawn character */
export function buildSketchRoundedRectFlatPoints(
  w: number,
  h: number,
  seed: string,
  wobblePx = 1.6
): number[] {
  const hw = w / 2;
  const hh = h / 2;
  const rand = createSeededRandom(seed);
  const j = () => (rand() - 0.5) * 2 * wobblePx;
  const r = Math.min(w, h) * 0.14;

  return [
    -hw + r, -hh + j(),
    0, -hh + j(),
    hw - r, -hh + j(),
    hw + j(), -hh + r,
    hw + j(), 0,
    hw + j(), hh - r,
    hw - r, hh + j(),
    0, hh + j(),
    -hw + r, hh + j(),
    -hw + j(), hh - r,
    -hw + j(), 0,
    -hw + j(), -hh + r,
  ];
}
