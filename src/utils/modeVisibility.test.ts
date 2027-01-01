import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyModeLayerVisibility,
  getDefaultLayerVisibilityForMode,
  shouldShowBaseMapPanel,
  shouldShowGroundGhosts,
  shouldShowOnionSkinControl,
  shouldShowSiteBoundaryReference,
  shouldShowStructuralGrid,
  shouldSnapToStructuralGrid,
} from './modeVisibility.ts';
import type { BaseMapConfig, LayerConfig } from '../types/cad.ts';

const SAMPLE_LAYERS: LayerConfig[] = [
  { id: 'base-map', name: 'Base Map', visible: true, locked: true, color: '#64748b', isBaseMap: true },
  { id: 'site-analysis', name: 'Site Analysis', visible: true, locked: false, color: '#0369a1' },
  { id: 'bubble-diagram', name: 'Bubble Diagram', visible: true, locked: false, color: '#1d4ed8' },
  { id: 'zoning', name: 'Zoning', visible: true, locked: false, color: '#15803d' },
  { id: 'schematic', name: 'Schematic', visible: true, locked: false, color: '#334155' },
  { id: 'annotations', name: 'Annotations', visible: true, locked: false, color: '#475569' },
];

const SAMPLE_MAP: BaseMapConfig = {
  src: 'data:image/png;base64,abc',
  fileName: 'site.png',
  naturalWidth: 1000,
  naturalHeight: 800,
  x: 0,
  y: 0,
  opacity: 0.9,
  visible: true,
  locked: true,
  isCalibrated: true,
};

test('getDefaultLayerVisibilityForMode isolates each architectural diagram', () => {
  assert.deepEqual(getDefaultLayerVisibilityForMode('site-analysis'), {
    'base-map': true,
    'site-analysis': true,
    'bubble-diagram': false,
    zoning: false,
    schematic: false,
    annotations: true,
  });

  assert.deepEqual(getDefaultLayerVisibilityForMode('bubble-diagram'), {
    'base-map': false,
    'site-analysis': false,
    'bubble-diagram': true,
    zoning: false,
    schematic: false,
    annotations: true,
  });

  assert.deepEqual(getDefaultLayerVisibilityForMode('zoning'), {
    'base-map': true,
    'site-analysis': false,
    'bubble-diagram': false,
    zoning: true,
    schematic: false,
    annotations: true,
  });

  assert.deepEqual(getDefaultLayerVisibilityForMode('schematic'), {
    'base-map': false,
    'site-analysis': false,
    'bubble-diagram': false,
    zoning: false,
    schematic: true,
    annotations: true,
  });
});

test('applyModeLayerVisibility syncs baseMap.visible with base-map layer', () => {
  const bubble = applyModeLayerVisibility(SAMPLE_LAYERS, SAMPLE_MAP, 'bubble-diagram');
  assert.equal(bubble.baseMap?.visible, false);
  assert.equal(bubble.layers.find((l) => l.id === 'bubble-diagram')?.visible, true);
  assert.equal(bubble.layers.find((l) => l.id === 'schematic')?.visible, false);

  const site = applyModeLayerVisibility(bubble.layers, bubble.baseMap, 'site-analysis');
  assert.equal(site.baseMap?.visible, true);
  assert.equal(site.layers.find((l) => l.id === 'site-analysis')?.visible, true);
  assert.equal(site.layers.find((l) => l.id === 'bubble-diagram')?.visible, false);
});

test('structural grid render and snap are restricted strictly to schematic mode', () => {
  assert.equal(shouldShowStructuralGrid('site-analysis', true), false);
  assert.equal(shouldShowStructuralGrid('bubble-diagram', true), false);
  assert.equal(shouldShowStructuralGrid('zoning', true), false);
  assert.equal(shouldShowStructuralGrid('schematic', true), true);
  assert.equal(shouldShowStructuralGrid('schematic', false), false);

  assert.equal(shouldSnapToStructuralGrid('zoning', true, true), false);
  assert.equal(shouldSnapToStructuralGrid('schematic', true, true), true);
  assert.equal(shouldSnapToStructuralGrid('schematic', true, false), false);
});

test('onion skin, site boundary ref, and base map panel respect active mode', () => {
  assert.equal(shouldShowOnionSkinControl('site-analysis'), false);
  assert.equal(shouldShowOnionSkinControl('bubble-diagram'), false);
  assert.equal(shouldShowOnionSkinControl('zoning'), true);
  assert.equal(shouldShowOnionSkinControl('schematic'), true);

  assert.equal(shouldShowSiteBoundaryReference('bubble-diagram', false), false);
  assert.equal(shouldShowSiteBoundaryReference('site-analysis', true), false);
  assert.equal(shouldShowSiteBoundaryReference('zoning', false), true);
  assert.equal(shouldShowSiteBoundaryReference('zoning', true), false);
  assert.equal(shouldShowSiteBoundaryReference('schematic', false), true);

  assert.equal(shouldShowGroundGhosts('bubble-diagram', true, true), false);
  assert.equal(shouldShowGroundGhosts('site-analysis', true, true), false);
  assert.equal(shouldShowGroundGhosts('zoning', true, true), true);
  assert.equal(shouldShowGroundGhosts('schematic', true, true), true);
  assert.equal(shouldShowGroundGhosts('schematic', false, true), false);
  assert.equal(shouldShowGroundGhosts('schematic', true, false), false);

  assert.equal(shouldShowBaseMapPanel('site-analysis', false), true);
  assert.equal(shouldShowBaseMapPanel('zoning', false), true);
  assert.equal(shouldShowBaseMapPanel('bubble-diagram', false), false);
  assert.equal(shouldShowBaseMapPanel('bubble-diagram', true), true);
  assert.equal(shouldShowBaseMapPanel('schematic', false), false);
});
