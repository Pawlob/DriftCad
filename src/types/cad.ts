export interface Point {
  x: number;
  y: number;
}

export type WorkspaceMode =
  | 'site-analysis'
  | 'bubble-diagram'
  | 'zoning'
  | 'schematic';

export type ToolType =
  | 'select'
  | 'pan'
  | 'line'
  | 'bubble'
  | 'bubble-rect'
  | 'bubble-poly'
  | 'zone'
  | 'zone-rect'
  | 'site-boundary'
  | 'contour'
  | 'path-vehicular'
  | 'path-pedestrian'
  | 'wall'
  | 'opening'
  | 'core'
  | 'parking'
  | 'room-tag'
  | 'stamp'
  | 'connector'
  | 'label'
  | 'measure'
  | 'calibrate';

export type LayerId =
  | 'base-map'
  | 'site-analysis'
  | 'bubble-diagram'
  | 'zoning'
  | 'schematic'
  | 'annotations';

export type EntityType =
  | 'line'
  | 'bubble'
  | 'zone'
  | 'label'
  | 'stamp'
  | 'connector'
  | 'wall'
  | 'opening'
  | 'path'
  | 'core'
  | 'parking'
  | 'room-tag'
  | 'contour';

export type ZoneCategory =
  | 'public'
  | 'private'
  | 'semi-private'
  | 'service'
  | 'circulation'
  | 'green';

export type OpeningKind = 'swing-door' | 'sliding-door' | 'window';

export interface LevelConfig {
  id: string;
  name: string;
  shortName: string;
  elevationM: number;
  floorHeightM: number;
  isGround?: boolean;
}

export interface StructuralGridConfig {
  enabled: boolean;
  snapEnabled: boolean;
  spacingXM: number;
  spacingYM: number;
  originX: number;
  originY: number;
  cols: number;
  rows: number;
}

export type StampKind =
  | 'north-arrow'
  | 'sun-path'
  | 'wind-arrow'
  | 'noise-source'
  | 'view-good'
  | 'view-blocked'
  | 'access-pedestrian'
  | 'access-vehicular'
  | 'curb-cut'
  | 'dropoff-loop'
  | 'crosswalk'
  | 'water-pond'
  | 'water-stream'
  | 'wetland-marsh'
  | 'tree-existing'
  | 'tree-cluster'
  | 'shrub-vegetation'
  | 'rock-outcrop'
  | 'slope-contour'
  | 'custom-image';

export interface CustomStampAsset {
  id: string;
  label: string;
  src: string;
  fileName?: string;
  aspect: number;
  createdAt: string;
}

export type CoreKind =
  | 'stair-straight'
  | 'stair-uturn'
  | 'stair-lshape'
  | 'elevator'
  | 'wet-core'
  | 'reception'
  | 'seating'
  | 'tree';

export type PathKind = 'vehicular' | 'pedestrian';

export type ParkingAngle = 90 | 60 | 45;

export type SeasonPreset = 'summer' | 'winter' | 'equinox';

export type ConnectorStyle =
  | 'direct-access'
  | 'visual-indirect'
  | 'acoustic-privacy'
  | 'directional-flow';

export interface LayerConfig {
  id: LayerId;
  name: string;
  visible: boolean;
  locked: boolean;
  color: string;
  /** Non-base layers accept drawn vector entities */
  isBaseMap?: boolean;
}

export interface EntityStyle {
  fill: string;
  stroke: string;
  strokeWidth: number;
  opacity: number;
  dashed?: boolean;
  arrowEnd?: boolean;
  fontSize?: number;
}

export interface BaseCadEntity {
  id: string;
  type: EntityType;
  layerId: Exclude<LayerId, 'base-map'>;
  /** Floor / Level identifier (defaults to ground floor) */
  levelId: string;
  label: string;
  locked: boolean;
  /** Explicit foreground/background stacking order (higher renders in front) */
  zIndex?: number;
  style: EntityStyle;
  /** Derived real-world metrics recalculated on every geometry mutation */
  metrics: {
    areaSqM: number;
    lengthM: number;
    widthM: number;
    heightM: number;
  };
}

export interface LineEntity extends BaseCadEntity {
  type: 'line';
  points: [Point, Point];
}

export interface BubbleEntity extends BaseCadEntity {
  type: 'bubble';
  x: number;
  y: number;
  shape?: 'circle' | 'rounded-rect' | 'polygon';
  radius: number;
  widthM?: number;
  heightM?: number;
  points?: Point[];
  targetAreaSqM?: number;
  zoneCategory?: ZoneCategory;
}

export interface ZoneEntity extends BaseCadEntity {
  type: 'zone';
  points: Point[];
  isSiteBoundary?: boolean;
  isBuildableEnvelope?: boolean;
  zoneCategory?: ZoneCategory;
  targetAreaSqM?: number;
  hatchPattern?: 'none' | 'diagonal' | 'cross' | 'dots';
}

export interface LabelEntity extends BaseCadEntity {
  type: 'label';
  x: number;
  y: number;
  text: string;
}

export interface StampEntity extends BaseCadEntity {
  type: 'stamp';
  stampKind: StampKind;
  x: number;
  y: number;
  rotationDeg: number;
  scale: number;
  seasonPreset?: SeasonPreset;
  customStampId?: string;
  customImageSrc?: string;
  customImageAspect?: number;
  showLabel?: boolean;
}

export interface ConnectorEdgeAnchor {
  /** Polygon edge index (i -> i+1) when attached to an irregular bubble */
  edgeIndex?: number;
  /** Normalized parameter [0..1] along the polygon edge */
  t?: number;
  /** Ray angle in radians from entity center (used for circular/rect bubbles and stamps) */
  angleRad?: number;
}

export interface ConnectorEntity extends BaseCadEntity {
  type: 'connector';
  sourceId: string;
  targetId: string;
  anchorMode: 'perimeter' | 'center' | 'edge';
  sourceAnchor?: ConnectorEdgeAnchor;
  targetAnchor?: ConnectorEdgeAnchor;
  adjacencyStyle: ConnectorStyle;
  arrowMode: 'none' | 'single' | 'double';
  acousticVariant?: 'wavy' | 'double-bar';
  points: [Point, Point];
}

export interface WallEntity extends BaseCadEntity {
  type: 'wall';
  /** Centerline polyline vertices in real-world meters */
  points: Point[];
  /** Wall thickness in real-world meters (e.g. 0.20 exterior, 0.15 interior) */
  thicknessM: number;
  /** Wall extrusion height in meters (for future 3D SKP export) */
  wallHeightM: number;
}

export interface OpeningEntity extends BaseCadEntity {
  type: 'opening';
  openingKind: OpeningKind;
  wallId: string;
  /** Distance from start of parent wall centerline in meters */
  offsetM: number;
  /** Clear width in meters (e.g., 0.9m door, 1.8m window) */
  widthM: number;
  flip?: boolean;
  /** Resolved world center and rotation in degrees for CAD export */
  x: number;
  y: number;
  rotationDeg: number;
}

export interface PathEntity extends BaseCadEntity {
  type: 'path';
  pathKind: PathKind;
  points: Point[];
  widthM: number;
  curved?: boolean;
  filletRadiusM?: number;
  oneWay?: boolean;
  showCenterline?: boolean;
  showArrows?: boolean;
}

export interface CoreEntity extends BaseCadEntity {
  type: 'core';
  coreKind: CoreKind;
  x: number;
  y: number;
  widthM: number;
  depthM: number;
  rotationDeg: number;
  riserCount?: number;
  direction?: 'UP' | 'DN';
}

export interface ParkingEntity extends BaseCadEntity {
  type: 'parking';
  points: Point[];
  stallWidthM: number;
  stallLengthM: number;
  angleDeg: ParkingAngle;
  side?: 'left' | 'right';
  includeAisle?: boolean;
  aisleWidthM?: number;
  doubleLoaded?: boolean;
  fillGreenery?: boolean;
  stallCount: number;
}

export interface RoomTagEntity extends BaseCadEntity {
  type: 'room-tag';
  x: number;
  y: number;
  roomName: string;
  widthM: number;
  depthM: number;
  showOutline?: boolean;
}

export interface ContourEntity extends BaseCadEntity {
  type: 'contour';
  points: Point[];
  elevationM: number;
  isMajor?: boolean;
  showLabel?: boolean;
  showSlopeArrow?: boolean;
}

export type CadEntity =
  | LineEntity
  | BubbleEntity
  | ZoneEntity
  | LabelEntity
  | StampEntity
  | ConnectorEntity
  | WallEntity
  | OpeningEntity
  | PathEntity
  | CoreEntity
  | ParkingEntity
  | RoomTagEntity
  | ContourEntity;

export interface ZoneCategoryPreset {
  id: ZoneCategory;
  label: string;
  fill: string;
  stroke: string;
  hatchPattern: 'none' | 'diagonal' | 'cross' | 'dots';
}

export const ZONE_CATEGORY_PRESETS: ZoneCategoryPreset[] = [
  { id: 'public', label: 'Public', fill: '#dbeafe', stroke: '#1d4ed8', hatchPattern: 'none' },
  { id: 'private', label: 'Private', fill: '#ede9fe', stroke: '#6d28d9', hatchPattern: 'none' },
  { id: 'semi-private', label: 'Semi-Private', fill: '#fef3c7', stroke: '#b45309', hatchPattern: 'none' },
  { id: 'service', label: 'Service / Core', fill: '#e2e8f0', stroke: '#334155', hatchPattern: 'diagonal' },
  { id: 'circulation', label: 'Circulation', fill: '#ffedd5', stroke: '#c2410c', hatchPattern: 'cross' },
  { id: 'green', label: 'Green / Open', fill: '#dcfce7', stroke: '#15803d', hatchPattern: 'dots' },
];

export interface BaseMapConfig {
  /** Data URL of the imported PNG/JPG/SVG or converted DXF/DWG vector basemap */
  src: string;
  fileName: string;
  naturalWidth: number;
  naturalHeight: number;
  /** World anchor (top-left) in meters */
  x: number;
  y: number;
  opacity: number;
  visible: boolean;
  locked: boolean;
  isCalibrated: boolean;
  /** Optional metadata for imported CAD vector basemaps */
  sourceFormat?: 'image' | 'dxf' | 'dwg';
  unitLabel?: string;
  entityCount?: number;
  layerCount?: number;
}

export interface CalibrationDraft {
  pointA: Point | null; // Stored in world meters at capture time
  pointB: Point | null; // Stored in world meters at capture time
  pixelDistance: number;
  modalOpen: boolean;
}

export interface ViewportState {
  /** Stage screen offset in CSS pixels */
  x: number;
  y: number;
  /** Screen zoom multiplier relative to the base rendering scale */
  zoom: number;
}

export interface ExportCadDocument {
  schemaVersion: string;
  application: string;
  projectTitle: string;
  exportedAt: string;
  units: 'meters';
  calibration: {
    pixelsPerMeter: number;
    isCalibrated: boolean;
    referenceScaleRatio: string;
  };
  baseMap: Omit<BaseMapConfig, 'src'> & {
    hasImage: boolean;
    worldWidthM: number;
    worldHeightM: number;
  } | null;
  layers: LayerConfig[];
  levels?: LevelConfig[];
  structuralGrid?: StructuralGridConfig;
  entities: CadEntity[];
}

export interface ModeDefinition {
  id: WorkspaceMode;
  label: string;
  defaultLayerId: Exclude<LayerId, 'base-map'>;
  defaultFill: string;
  defaultStroke: string;
  description: string;
}

export const WORKSPACE_MODES: ModeDefinition[] = [
  {
    id: 'site-analysis',
    label: 'Site Analysis',
    defaultLayerId: 'site-analysis',
    defaultFill: '#e0f2fe',
    defaultStroke: '#0369a1',
    description: 'Property lines, sun paths, access vectors, and context notes',
  },
  {
    id: 'bubble-diagram',
    label: 'Bubble Diagram',
    defaultLayerId: 'bubble-diagram',
    defaultFill: '#dbeafe',
    defaultStroke: '#1d4ed8',
    description: 'Programmatic adjacency bubbles and circulation links',
  },
  {
    id: 'zoning',
    label: 'Zoning',
    defaultLayerId: 'zoning',
    defaultFill: '#dcfce7',
    defaultStroke: '#15803d',
    description: 'Setbacks, buildable envelopes, public/private areas',
  },
  {
    id: 'schematic',
    label: 'Schematic',
    defaultLayerId: 'schematic',
    defaultFill: '#f1f5f9',
    defaultStroke: '#334155',
    description: 'Architectural massing footprints and schematic bays',
  },
];
