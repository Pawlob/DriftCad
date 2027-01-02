/**
 * Workspace Interactive Walkthrough / Product Tour state and geometry helpers.
 * Persists completion status in localStorage so first-time users see the tour once
 * and can replay it anytime from the status bar.
 */

export const TOUR_STORAGE_KEY = 'draftgrid.workspace.tour.v1';

export type TourPlacement = 'top' | 'bottom' | 'left' | 'right' | 'center';

export interface TourStepDef {
  id: string;
  /** CSS selector for the spotlighted DOM element (omit for centered card). */
  selector?: string;
  badge: string;
  title: string;
  description: string;
  tip?: string;
  placement: TourPlacement;
  /** Optional padding around the spotlight rectangle in px. */
  padding?: number;
}

export const TOUR_STEPS: TourStepDef[] = [
  {
    id: 'welcome',
    badge: 'Welcome',
    title: 'Welcome to the Driftcad Workspace',
    description:
      'Take a quick 60-second tour to learn how to move from a raw site map to bubble diagrams, multi-level zoning, schematic walls, real-time 3D massing, and CAD/PDF exports.',
    tip: 'You can replay this tour anytime using the Tour button in the bottom-right bar.',
    placement: 'center',
  },
  {
    id: 'modes-levels',
    selector: '[data-tour="mode-levels"]',
    badge: 'Workflow & Levels',
    title: 'Switch Stages & Stack Floor Levels',
    description:
      'Move smoothly through Site Analysis, Bubble Diagram, Zoning, and Schematic modes. Each stage filters the canvas and reveals the exact tools you need. Use the level tabs beside it to stack multiple floors.',
    tip: 'Try enabling Onion Skin in Zoning or Schematic to align floors vertically.',
    placement: 'bottom',
    padding: 4,
  },
  {
    id: 'tool-dock',
    selector: '[data-tour="tool-dock"]',
    badge: 'Drafting Tools',
    title: 'Context-Aware Architectural Tool Dock',
    description:
      'The left dock automatically adapts to your active stage—site boundaries, contours, roads, sun/wind stamps, circular or irregular polygon bubbles, smart adjacency connectors, parking bays, double-line walls, and doors.',
    tip: 'Hover any tool to see its single-key shortcut (e.g., B, C, A, W, D, M).',
    placement: 'right',
    padding: 4,
  },
  {
    id: 'canvas',
    selector: '[data-tour="canvas-area"]',
    badge: 'Drafting Canvas',
    title: 'Scale-Accurate Infinite Canvas',
    description:
      'Every meter on screen matches real-world dimensions. Drag with Pan (H) or hold Space + Drag to move around, scroll to zoom toward your cursor, and hold Shift while drawing for crisp 45°/90° angle locks.',
    tip: 'Use Calibrate Scale whenever you import a screenshot map to lock exact meters.',
    placement: 'center',
    padding: 0,
  },
  {
    id: 'inspector',
    selector: '[data-tour="inspector"]',
    badge: 'Inspector & Layers',
    title: 'Properties & Layers Tabs',
    description:
      'Select any shape to edit exact areas, wall lengths, parking angles, setbacks, or colors inside Properties. Switch to the Layers tab to control visibility, lock elements, or reorder your drawing stack.',
    tip: 'Each tab scrolls independently so your controls stay fast to reach.',
    placement: 'left',
    padding: 4,
  },
  {
    id: 'views',
    selector: '[data-tour="view-switcher"]',
    badge: '2D · 3D · Sheet',
    title: 'Instant 2D, 3D Massing & Sheet Views',
    description:
      'Jump between the 2D drafting canvas, real-time 3D massing preview (with site floors, textured asphalt roads, parking stalls, and extruded walls), and the Presentation Sheet composer.',
    tip: 'Orbit freely in 3D Preview to inspect setbacks and vertical stacking.',
    placement: 'bottom',
    padding: 5,
  },
  {
    id: 'style',
    selector: '[data-tour="style-toggle"]',
    badge: 'Visual Style',
    title: 'Sketch Presentation vs. Technical CAD',
    description:
      'Toggle between a warm hand-drawn architectural marker sketch style and crisp technical CAD linework at any time without redrawing a single element. All edits auto-save automatically.',
    tip: 'Switch to dark CAD drafting mode anytime using the moon icon beside it.',
    placement: 'bottom',
    padding: 5,
  },
  {
    id: 'export',
    selector: '[data-tour="export-btn"]',
    badge: 'Export & Finish',
    title: 'Export PNG, PDF, DXF/CAD & SketchUp 3D',
    description:
      'Open the Export Center to download high-DPI PNG graphics, multi-page scaled PDF booklets with title blocks, layered DXF drawings, and true-scale 3D models (.dae / .obj / .mtl) for SketchUp or Blender.',
    tip: 'Press ? anywhere in the workspace to open the keyboard shortcuts cheat sheet.',
    placement: 'bottom',
    padding: 5,
  },
];

export interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface ComputedCardPos {
  left: number;
  top: number;
  placementUsed: TourPlacement;
}

/**
 * Computes a viewport-clamped position for the floating tour card relative to
 * an optional spotlight rectangle. Falls back gracefully to centered positioning
 * if placement is 'center', rect is missing, or the element is offscreen/hidden.
 */
export function computeTourCardPosition(
  targetRect: RectLike | null,
  viewport: { width: number; height: number },
  preferred: TourPlacement,
  cardSize: { width: number; height: number },
  gap = 14,
  margin = 16
): ComputedCardPos {
  const safeW = Math.min(cardSize.width, Math.max(240, viewport.width - margin * 2));
  const safeH = Math.min(cardSize.height, Math.max(160, viewport.height - margin * 2));

  const clampX = (x: number) =>
    Math.max(margin, Math.min(x, viewport.width - safeW - margin));
  const clampY = (y: number) =>
    Math.max(margin, Math.min(y, viewport.height - safeH - margin));

  if (
    !targetRect ||
    preferred === 'center' ||
    targetRect.width < 2 ||
    targetRect.height < 2
  ) {
    return {
      left: clampX((viewport.width - safeW) / 2),
      top: clampY((viewport.height - safeH) / 2),
      placementUsed: 'center',
    };
  }

  let placementUsed: TourPlacement = preferred;

  // Flip automatically if preferred side has too little room
  if (
    preferred === 'right' &&
    targetRect.right + gap + safeW + margin > viewport.width
  ) {
    placementUsed = targetRect.left - gap - safeW >= margin ? 'left' : 'bottom';
  } else if (preferred === 'left' && targetRect.left - gap - safeW < margin) {
    placementUsed =
      targetRect.right + gap + safeW + margin <= viewport.width ? 'right' : 'bottom';
  } else if (
    preferred === 'bottom' &&
    targetRect.bottom + gap + safeH + margin > viewport.height
  ) {
    placementUsed = targetRect.top - gap - safeH >= margin ? 'top' : 'center';
  } else if (preferred === 'top' && targetRect.top - gap - safeH < margin) {
    placementUsed =
      targetRect.bottom + gap + safeH + margin <= viewport.height ? 'bottom' : 'center';
  }

  const centerX = targetRect.left + targetRect.width / 2 - safeW / 2;
  const centerY = targetRect.top + targetRect.height / 2 - safeH / 2;

  switch (placementUsed) {
    case 'right':
      return {
        left: clampX(targetRect.right + gap),
        top: clampY(centerY),
        placementUsed,
      };
    case 'left':
      return {
        left: clampX(targetRect.left - gap - safeW),
        top: clampY(centerY),
        placementUsed,
      };
    case 'bottom':
      return {
        left: clampX(centerX),
        top: clampY(targetRect.bottom + gap),
        placementUsed,
      };
    case 'top':
      return {
        left: clampX(centerX),
        top: clampY(targetRect.top - gap - safeH),
        placementUsed,
      };
    default:
      return {
        left: clampX((viewport.width - safeW) / 2),
        top: clampY((viewport.height - safeH) / 2),
        placementUsed: 'center',
      };
  }
}

export function hasSeenWorkspaceTour(): boolean {
  try {
    const raw = localStorage.getItem(TOUR_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { seen?: boolean };
    return Boolean(parsed?.seen);
  } catch {
    return false;
  }
}

export function markWorkspaceTourSeen(outcome: 'completed' | 'skipped'): void {
  try {
    localStorage.setItem(
      TOUR_STORAGE_KEY,
      JSON.stringify({
        seen: true,
        outcome,
        updatedAt: new Date().toISOString(),
      })
    );
  } catch {
    // Ignore storage write errors (e.g., private browsing quota)
  }
}

export function resetWorkspaceTour(): void {
  try {
    localStorage.removeItem(TOUR_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
