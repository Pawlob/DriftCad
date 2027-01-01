import type { BaseMapConfig, LayerConfig, LayerId, WorkspaceMode } from '../types/cad';

/**
 * Defines which CAD layers are visible by default when switching into each
 * architectural diagram mode so unrelated overlays never clutter the active diagram.
 * Users can still manually toggle any layer eye icon or click "Show All" anytime.
 */
export function getDefaultLayerVisibilityForMode(
  mode: WorkspaceMode
): Record<LayerId, boolean> {
  switch (mode) {
    case 'site-analysis':
      return {
        'base-map': true,
        'site-analysis': true,
        'bubble-diagram': false,
        zoning: false,
        schematic: false,
        annotations: true,
      };
    case 'bubble-diagram':
      return {
        'base-map': false,
        'site-analysis': false,
        'bubble-diagram': true,
        zoning: false,
        schematic: false,
        annotations: true,
      };
    case 'zoning':
      return {
        'base-map': true,
        'site-analysis': false,
        'bubble-diagram': false,
        zoning: true,
        schematic: false,
        annotations: true,
      };
    case 'schematic':
      return {
        'base-map': false,
        'site-analysis': false,
        'bubble-diagram': false,
        zoning: false,
        schematic: true,
        annotations: true,
      };
  }
}

export function applyModeLayerVisibility(
  layers: LayerConfig[],
  baseMap: BaseMapConfig | null,
  mode: WorkspaceMode
): { layers: LayerConfig[]; baseMap: BaseMapConfig | null } {
  const vis = getDefaultLayerVisibilityForMode(mode);
  const nextLayers = layers.map((layer) => ({
    ...layer,
    visible: vis[layer.id] ?? layer.visible,
  }));
  const nextBaseMap = baseMap
    ? { ...baseMap, visible: vis['base-map'] }
    : null;
  return { layers: nextLayers, baseMap: nextBaseMap };
}

export function shouldShowStructuralGrid(
  mode: WorkspaceMode,
  structuralGridEnabled: boolean
): boolean {
  return mode === 'schematic' && structuralGridEnabled;
}

export function shouldSnapToStructuralGrid(
  mode: WorkspaceMode,
  structuralGridEnabled: boolean,
  snapEnabled: boolean
): boolean {
  return mode === 'schematic' && structuralGridEnabled && snapEnabled;
}

export function shouldShowOnionSkinControl(mode: WorkspaceMode): boolean {
  return mode === 'zoning' || mode === 'schematic';
}

export function shouldShowSiteBoundaryReference(
  mode: WorkspaceMode,
  siteAnalysisLayerVisible: boolean
): boolean {
  return (
    !siteAnalysisLayerVisible &&
    (mode === 'zoning' || mode === 'schematic')
  );
}

export function shouldShowGroundGhosts(
  mode: WorkspaceMode,
  isUpperLevel: boolean,
  onionSkinEnabled: boolean
): boolean {
  return (
    isUpperLevel &&
    onionSkinEnabled &&
    (mode === 'zoning' || mode === 'schematic')
  );
}

export function shouldShowBaseMapPanel(
  mode: WorkspaceMode,
  baseMapLayerVisible: boolean
): boolean {
  return mode === 'site-analysis' || mode === 'zoning' || baseMapLayerVisible;
}
