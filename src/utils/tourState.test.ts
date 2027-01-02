import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TOUR_STEPS,
  TOUR_STORAGE_KEY,
  computeTourCardPosition,
  hasSeenWorkspaceTour,
  markWorkspaceTourSeen,
  resetWorkspaceTour,
} from './tourState';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockStorage,
    configurable: true,
    writable: true,
  });
}

test('tourState persists seen/skipped/completed status and resets cleanly', () => {
  installMemoryLocalStorage();
  assert.equal(hasSeenWorkspaceTour(), false);

  markWorkspaceTourSeen('skipped');
  assert.equal(hasSeenWorkspaceTour(), true);
  assert.ok((localStorage.getItem(TOUR_STORAGE_KEY) ?? '').includes('skipped'));

  resetWorkspaceTour();
  assert.equal(hasSeenWorkspaceTour(), false);

  markWorkspaceTourSeen('completed');
  assert.equal(hasSeenWorkspaceTour(), true);
  assert.ok((localStorage.getItem(TOUR_STORAGE_KEY) ?? '').includes('completed'));
});

test('TOUR_STEPS covers core workspace workflow with unique IDs', () => {
  assert.ok(TOUR_STEPS.length >= 6);
  const ids = new Set(TOUR_STEPS.map((s) => s.id));
  assert.equal(ids.size, TOUR_STEPS.length);
  for (const step of TOUR_STEPS) {
    assert.ok(step.title.trim().length > 0);
    assert.ok(step.description.trim().length > 0);
  }
});

test('computeTourCardPosition clamps inside viewport and flips when crowded', () => {
  const vp = { width: 1280, height: 720 };
  const card = { width: 368, height: 240 };

  // Center fallback when targetRect is null
  const centered = computeTourCardPosition(null, vp, 'center', card);
  assert.equal(centered.placementUsed, 'center');
  assert.ok(centered.left >= 16 && centered.left + card.width <= vp.width - 16);
  assert.ok(centered.top >= 16 && centered.top + card.height <= vp.height - 16);

  // Left dock target -> card opens to the right
  const leftDock = { left: 0, top: 84, right: 52, bottom: 690, width: 52, height: 606 };
  const rightPos = computeTourCardPosition(leftDock, vp, 'right', card);
  assert.equal(rightPos.placementUsed, 'right');
  assert.ok(rightPos.left >= leftDock.right + 10);

  // Right inspector target -> card opens to the left
  const inspector = { left: 992, top: 84, right: 1280, bottom: 690, width: 288, height: 606 };
  const leftPos = computeTourCardPosition(inspector, vp, 'left', card);
  assert.equal(leftPos.placementUsed, 'left');
  assert.ok(leftPos.left + card.width <= inspector.left - 10);

  // Near bottom edge preferring bottom -> flips to top
  const nearBottom = { left: 400, top: 660, right: 600, bottom: 710, width: 200, height: 50 };
  const flippedTop = computeTourCardPosition(nearBottom, vp, 'bottom', card);
  assert.equal(flippedTop.placementUsed, 'top');
  assert.ok(flippedTop.top + card.height <= nearBottom.top);

  // Narrow mobile viewport clamps safely inside margins
  const mobileVp = { width: 360, height: 640 };
  const mobilePos = computeTourCardPosition(inspector, mobileVp, 'left', card);
  assert.ok(mobilePos.left >= 16);
  assert.ok(mobilePos.top >= 16);
});
