import {
  ArrowLeft,
  ArrowRight,
  Check,
  Compass,
  Lightbulb,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  TOUR_STEPS,
  computeTourCardPosition,
  type RectLike,
} from '../utils/tourState';

interface WorkspaceTourProps {
  open: boolean;
  stepIndex: number;
  onStepChange: (nextIndex: number) => void;
  onComplete: () => void;
  onSkip: () => void;
}

const DEFAULT_CARD_WIDTH = 368;
const DEFAULT_CARD_HEIGHT = 250;

function readTargetRect(selector: string | undefined): RectLike | null {
  if (!selector || typeof document === 'undefined') return null;
  const el = document.querySelector(selector);
  if (!(el instanceof HTMLElement)) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return null;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return null;
  return {
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height,
  };
}

export function WorkspaceTour({
  open,
  stepIndex,
  onStepChange,
  onComplete,
  onSkip,
}: WorkspaceTourProps) {
  const safeIndex = Math.max(0, Math.min(stepIndex, TOUR_STEPS.length - 1));
  const step = TOUR_STEPS[safeIndex];
  const isFirst = safeIndex === 0;
  const isLast = safeIndex === TOUR_STEPS.length - 1;

  const cardRef = useRef<HTMLDivElement>(null);
  const [targetRect, setTargetRect] = useState<RectLike | null>(null);
  const [viewport, setViewport] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));
  const [cardSize, setCardSize] = useState<{ width: number; height: number }>({
    width: DEFAULT_CARD_WIDTH,
    height: DEFAULT_CARD_HEIGHT,
  });

  const measure = useCallback(() => {
    setViewport({ width: window.innerWidth, height: window.innerHeight });
    setTargetRect(readTargetRect(step.selector));
    if (cardRef.current) {
      const r = cardRef.current.getBoundingClientRect();
      if (r.width > 40 && r.height > 40) {
        setCardSize({ width: r.width, height: r.height });
      }
    }
  }, [step.selector]);

  // Measure target rect immediately on step change and whenever viewport resizes/scrolls
  useLayoutEffect(() => {
    if (!open) return;
    measure();
    const raf = window.requestAnimationFrame(measure);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, measure]);

  // Keyboard navigation: ArrowRight/Enter -> Next, ArrowLeft -> Back, Escape -> Skip
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onSkip();
      } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        // Don't hijack Enter if focus is explicitly on the Skip or Back button
        const active = document.activeElement as HTMLElement | null;
        if (e.key === 'Enter' && active?.tagName === 'BUTTON') return;
        e.preventDefault();
        if (isLast) onComplete();
        else onStepChange(safeIndex + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (!isFirst) onStepChange(safeIndex - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, safeIndex, isFirst, isLast, onStepChange, onComplete, onSkip]);

  if (!open) return null;

  const pad = step.padding ?? 6;
  const hasSpotlight =
    Boolean(targetRect) &&
    step.placement !== 'center' &&
    Boolean(step.selector);

  const spotLeft = hasSpotlight && targetRect ? Math.max(0, targetRect.left - pad) : 0;
  const spotTop = hasSpotlight && targetRect ? Math.max(0, targetRect.top - pad) : 0;
  const spotWidth =
    hasSpotlight && targetRect
      ? Math.min(viewport.width - spotLeft, targetRect.width + pad * 2)
      : 0;
  const spotHeight =
    hasSpotlight && targetRect
      ? Math.min(viewport.height - spotTop, targetRect.height + pad * 2)
      : 0;

  // For the canvas step we still want a subtle highlight frame around the canvas,
  // while keeping the card cleanly centered over it.
  const showCanvasFrame = step.id === 'canvas' && Boolean(targetRect);

  const cardPos = computeTourCardPosition(
    targetRect,
    viewport,
    step.placement,
    cardSize
  );

  const progressPct = ((safeIndex + 1) / TOUR_STEPS.length) * 100;

  return (
    <div
      className="fixed inset-0 z-50 pointer-events-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="workspace-tour-title"
      data-testid="workspace-tour-overlay"
      data-step={step.id}
    >
      {/* SVG Spotlight Mask Backdrop */}
      <svg
        className="fixed inset-0 w-full h-full pointer-events-auto"
        width={viewport.width}
        height={viewport.height}
        aria-hidden="true"
        onClick={onSkip}
      >
        <defs>
          <mask id="draftgrid-tour-mask">
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {hasSpotlight && (
              <rect
                x={spotLeft}
                y={spotTop}
                width={spotWidth}
                height={spotHeight}
                rx="8"
                ry="8"
                fill="black"
              />
            )}
            {showCanvasFrame && targetRect && (
              <rect
                x={Math.max(0, targetRect.left + 6)}
                y={Math.max(0, targetRect.top + 6)}
                width={Math.max(0, targetRect.width - 12)}
                height={Math.max(0, targetRect.height - 12)}
                rx="8"
                ry="8"
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill="rgba(15, 23, 42, 0.56)"
          mask="url(#draftgrid-tour-mask)"
        />
      </svg>

      {/* Highlight Frame Ring */}
      {hasSpotlight && (
        <div
          className="fixed rounded-lg border-2 border-blue-500 shadow-[0_0_0_4px_rgba(59,130,246,0.22)] pointer-events-none transition-all duration-200"
          style={{
            left: spotLeft,
            top: spotTop,
            width: spotWidth,
            height: spotHeight,
          }}
        />
      )}

      {showCanvasFrame && targetRect && (
        <div
          className="fixed rounded-lg border-2 border-dashed border-blue-400/90 pointer-events-none transition-all duration-200"
          style={{
            left: targetRect.left + 6,
            top: targetRect.top + 6,
            width: Math.max(0, targetRect.width - 12),
            height: Math.max(0, targetRect.height - 12),
          }}
        />
      )}

      {/* Floating Tour Card */}
      <div
        ref={cardRef}
        data-testid="workspace-tour-card"
        style={{
          left: cardPos.left,
          top: cardPos.top,
          width: Math.min(DEFAULT_CARD_WIDTH, Math.max(260, viewport.width - 32)),
        }}
        className="fixed z-10 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden transition-all duration-200"
      >
        {/* Top architectural progress bar */}
        <div className="h-1 w-full bg-slate-100 dark:bg-slate-800">
          <div
            className="h-full bg-blue-600 dark:bg-blue-500 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="p-4">
          {/* Header Row */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-blue-50 dark:bg-blue-950/70 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 shrink-0">
                <Compass className="w-3.5 h-3.5" />
              </span>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-300">
                {step.badge}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                {safeIndex + 1} / {TOUR_STEPS.length}
              </span>
              <button
                type="button"
                onClick={onSkip}
                data-testid="tour-close-btn"
                aria-label="Close product tour"
                className="w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Content */}
          <h2
            id="workspace-tour-title"
            className="mt-2.5 text-[15px] font-bold tracking-tight text-slate-900 dark:text-slate-100"
          >
            {step.title}
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            {step.description}
          </p>

          {step.tip && (
            <div className="mt-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 px-2.5 py-2 flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-300">
              <Lightbulb className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
              <span>{step.tip}</span>
            </div>
          )}

          {/* Step Dots */}
          <div className="mt-3.5 flex items-center gap-1" aria-label="Tour progress">
            {TOUR_STEPS.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                aria-label={`Go to step ${idx + 1}: ${s.title}`}
                onClick={() => onStepChange(idx)}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  idx === safeIndex
                    ? 'w-5 bg-blue-600 dark:bg-blue-500'
                    : idx < safeIndex
                      ? 'w-1.5 bg-blue-300 dark:bg-blue-800 hover:bg-blue-400'
                      : 'w-1.5 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600'
                }`}
              />
            ))}
          </div>

          {/* Footer Actions */}
          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            <button
              type="button"
              data-testid="tour-skip-btn"
              onClick={onSkip}
              className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 px-1.5 py-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Skip tour
            </button>

            <div className="flex items-center gap-1.5">
              {!isFirst && (
                <button
                  type="button"
                  data-testid="tour-prev-btn"
                  onClick={() => onStepChange(safeIndex - 1)}
                  className="h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back
                </button>
              )}
              <button
                type="button"
                data-testid="tour-next-btn"
                onClick={() => {
                  if (isLast) onComplete();
                  else onStepChange(safeIndex + 1);
                }}
                className="h-8 px-3 rounded-md bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                {isLast ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Start Drafting
                  </>
                ) : (
                  <>
                    Next
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
