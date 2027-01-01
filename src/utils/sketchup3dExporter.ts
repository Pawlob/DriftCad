import type {
  CadEntity,
  LevelConfig,
  OpeningEntity,
  Point,
  WallEntity,
} from '../types/cad';
import { normalizePolygonPoints } from './exportTypes';
import { distanceBetween, isBuildableEnvelopeEntity, roundTo } from './geometry';
import {
  buildPathGeometry,
  computeParkingBay,
  triangulateSimplePolygonEarClip,
} from './step6Geometry';

export interface SketchUp3dOptions {
  entities: CadEntity[];
  levels: LevelConfig[];
  defaultFloorHeightM: number;
  wallExtrusionHeightM: number;
  includeSlabs?: boolean;
  includeZones?: boolean;
  includeWalls?: boolean;
  projectTitle?: string;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface MeshGroup {
  name: string;
  materialId: string;
  colorHex: string;
  opacity: number;
  vertices: Vec3[];
  /** 0-indexed triangle triples */
  triangles: [number, number, number][];
}

export interface Generated3dModel {
  groups: MeshGroup[];
  stats: {
    slabCount: number;
    zoneCount: number;
    wallSegmentCount: number;
    openingCutoutCount: number;
    totalTriangles: number;
  };
}

function sanitizeId(input: string): string {
  return (
    input
      .replace(/[^a-zA-Z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'Group'
  );
}

function hexToRgb01(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if ([r, g, b].every(Number.isFinite)) {
      return [roundTo(r / 255, 3), roundTo(g / 255, 3), roundTo(b / 255, 3)];
    }
  }
  return [0.78, 0.82, 0.88];
}

/** Ear-clipping triangulation for arbitrary simple polygons (convex, irregular, and concave L-shapes) */
function triangulatePolygon2D(pts: Point[]): [number, number, number][] {
  return triangulateSimplePolygonEarClip(pts);
}

/** Extrude a closed 2D polygon from zBottom to zTop (converting canvas Y-down to Z-up right-hand coords) */
function appendExtrudedPolygon(
  group: MeshGroup,
  rawPoints: Point[],
  zBottom: number,
  zTop: number
): void {
  const pts = normalizePolygonPoints(rawPoints);
  if (pts.length < 3 || zTop <= zBottom + 1e-4) return;

  const baseIdx = group.vertices.length;
  const n = pts.length;

  // Bottom ring (y = -p.y so North stays +Y in SketchUp Z-up coordinates)
  for (const p of pts) {
    group.vertices.push({
      x: roundTo(p.x, 4),
      y: roundTo(-p.y, 4),
      z: roundTo(zBottom, 4),
    });
  }
  // Top ring
  for (const p of pts) {
    group.vertices.push({
      x: roundTo(p.x, 4),
      y: roundTo(-p.y, 4),
      z: roundTo(zTop, 4),
    });
  }

  // Cap faces
  const capTris = triangulatePolygon2D(pts);
  for (const [a, b, c] of capTris) {
    // Top face (+Z)
    group.triangles.push([baseIdx + n + a, baseIdx + n + b, baseIdx + n + c]);
    // Bottom face (-Z)
    group.triangles.push([baseIdx + c, baseIdx + b, baseIdx + a]);
  }

  // Side quads
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    const b0 = baseIdx + i;
    const b1 = baseIdx + next;
    const t0 = baseIdx + n + i;
    const t1 = baseIdx + n + next;
    group.triangles.push([b0, b1, t1]);
    group.triangles.push([b0, t1, t0]);
  }
}

/** Add a rectangular wall solid box between two centerline points [pA..pB] from z0 to z1 */
function appendWallBox(
  group: MeshGroup,
  pA: Point,
  pB: Point,
  thicknessM: number,
  z0: number,
  z1: number
): void {
  const len = distanceBetween(pA, pB);
  if (len < 0.02 || z1 <= z0 + 1e-4) return;
  const ux = (pB.x - pA.x) / len;
  const uy = (pB.y - pA.y) / len;
  const nx = -uy;
  const ny = ux;
  const ht = Math.max(0.04, thicknessM / 2);

  const footprint: Point[] = [
    { x: pA.x + nx * ht, y: pA.y + ny * ht },
    { x: pB.x + nx * ht, y: pB.y + ny * ht },
    { x: pB.x - nx * ht, y: pB.y - ny * ht },
    { x: pA.x - nx * ht, y: pA.y - ny * ht },
  ];
  appendExtrudedPolygon(group, footprint, z0, z1);
}

/**
 * Build a complete 3D architectural massing model (Floor Slabs, Stacked Zones,
 * and Parametric Walls with real Door & Window cutouts) ready for SketchUp import.
 */
export function buildSketchUp3dModel(options: SketchUp3dOptions): Generated3dModel {
  const {
    entities,
    levels,
    defaultFloorHeightM,
    wallExtrusionHeightM,
    includeSlabs = true,
    includeZones = true,
    includeWalls = true,
  } = options;

  const groups: MeshGroup[] = [];
  let slabCount = 0;
  let zoneCount = 0;
  let wallSegmentCount = 0;
  let openingCutoutCount = 0;

  // Compute cumulative elevation per level using user-specified defaultFloorHeightM
  const floorStep = Math.max(2.0, defaultFloorHeightM);
  const wallH = Math.max(1.5, wallExtrusionHeightM);
  const levelElevMap = new Map<string, number>();
  levels.forEach((lvl, idx) => {
    levelElevMap.set(lvl.id, roundTo(idx * floorStep, 3));
  });

  // Group openings by parent wallId
  const openingsByWall = new Map<string, OpeningEntity[]>();
  for (const e of entities) {
    if (e.type === 'opening') {
      const list = openingsByWall.get(e.wallId) ?? [];
      list.push(e);
      openingsByWall.set(e.wallId, list);
    }
  }

  const isEnvelopeZone = (entity: CadEntity) => isBuildableEnvelopeEntity(entity);

  // 1. Floor Slabs per level (Buildable Envelope serves as the solid site floor pad beneath ground level)
  if (includeSlabs) {
    const groundLevelId =
      levels.find((l) => l.isGround)?.id ?? levels[0]?.id ?? 'level-0';
    const groundElev = levelElevMap.get(groundLevelId) ?? 0;
    const envelopeZones = entities.filter(
      (e) => e.type === 'zone' && isEnvelopeZone(e) && e.points.length >= 3
    );
    for (const env of envelopeZones) {
      if (env.type !== 'zone') continue;
      const fillHex =
        env.style.fill && env.style.fill.startsWith('#')
          ? env.style.fill
          : '#dcfce7';
      const siteFloorGroup: MeshGroup = {
        name: `Slab_Site_Floor_${sanitizeId(env.label)}_${sanitizeId(env.id.slice(-4))}`,
        materialId: `Mat_Site_Floor_${fillHex.slice(1).toUpperCase()}`,
        colorHex: fillHex,
        opacity: 1,
        vertices: [],
        triangles: [],
      };
      // Seated cleanly above horizon ground (-0.22), grid (-0.20), and base map (-0.19),
      // and strictly beneath ground building slabs (top 0.00), roads (+0.06), parking (+0.05), and greenery (+0.16).
      appendExtrudedPolygon(
        siteFloorGroup,
        env.points,
        groundElev - 0.18,
        groundElev - 0.06
      );
      if (siteFloorGroup.triangles.length > 0) {
        groups.push(siteFloorGroup);
        slabCount++;
      }
    }

    for (const lvl of levels) {
      const elev = levelElevMap.get(lvl.id) ?? 0;
      const slabThickness = 0.2;
      const lvlZones = entities.filter(
        (e) =>
          e.type === 'zone' &&
          !e.isSiteBoundary &&
          !isEnvelopeZone(e) &&
          e.levelId === lvl.id &&
          e.points.length >= 3
      );
      if (lvlZones.length === 0) continue;

      const slabGroup: MeshGroup = {
        name: `Slab_${sanitizeId(lvl.shortName)}`,
        materialId: 'Mat_Concrete_Slab',
        colorHex: '#cbd5e1',
        opacity: 1,
        vertices: [],
        triangles: [],
      };
      for (const z of lvlZones) {
        if (z.type === 'zone') {
          appendExtrudedPolygon(slabGroup, z.points, elev - slabThickness, elev);
          slabCount++;
        }
      }
      if (slabGroup.triangles.length > 0) {
        groups.push(slabGroup);
      }
    }
  }

  // 2. Extruded Zoning Blocks (skip site boundaries and buildable site floors)
  if (includeZones) {
    for (const e of entities) {
      if (e.type !== 'zone' || e.isSiteBoundary || isEnvelopeZone(e)) continue;
      const elev = levelElevMap.get(e.levelId) ?? 0;
      const matColor = e.style.fill.startsWith('#') ? e.style.fill : '#dbeafe';
      const cat = sanitizeId(e.zoneCategory ?? 'general');
      const grp: MeshGroup = {
        name: `Zone_${sanitizeId(e.label)}_${sanitizeId(e.id.slice(-4))}`,
        materialId: `Mat_Zone_${cat}_${matColor.slice(1).toUpperCase()}`,
        colorHex: matColor,
        opacity: 0.72,
        vertices: [],
        triangles: [],
      };
      appendExtrudedPolygon(grp, e.points, elev, elev + floorStep - 0.24);
      if (grp.triangles.length > 0) {
        groups.push(grp);
        zoneCount++;
      }
    }
  }

  // 3. Extruded Parametric Walls with Door/Window Cutouts
  if (includeWalls) {
    const walls = entities.filter((e): e is WallEntity => e.type === 'wall');
    for (const wall of walls) {
      const elev = levelElevMap.get(wall.levelId) ?? 0;
      const thisWallH = Math.max(1.5, wall.wallHeightM || wallH);
      const effectiveWallH = Math.min(wallH, thisWallH) > 1.5 ? wallH : thisWallH;
      const wallGroup: MeshGroup = {
        name: `Wall_${sanitizeId(wall.label)}_${sanitizeId(wall.id.slice(-4))}`,
        materialId: wall.thicknessM >= 0.2 ? 'Mat_Wall_Exterior' : 'Mat_Wall_Interior',
        colorHex: wall.thicknessM >= 0.2 ? '#94a3b8' : '#e2e8f0',
        opacity: 1,
        vertices: [],
        triangles: [],
      };

      const openings = openingsByWall.get(wall.id) ?? [];
      let traversed = 0;

      for (let i = 0; i < wall.points.length - 1; i++) {
        const a = wall.points[i];
        const b = wall.points[i + 1];
        const segLen = distanceBetween(a, b);
        if (segLen < 0.05) continue;
        const segStart = traversed;
        const segEnd = traversed + segLen;

        const lerpPt = (d: number): Point => {
          const t = Math.max(0, Math.min(1, d / segLen));
          return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        };

        // Find openings intersecting this wall segment
        const segOpenings = openings
          .map((op) => {
            const start = Math.max(segStart, op.offsetM - op.widthM / 2);
            const end = Math.min(segEnd, op.offsetM + op.widthM / 2);
            return { op, start: start - segStart, end: end - segStart };
          })
          .filter((item) => item.end - item.start > 0.15)
          .sort((x, y) => x.start - y.start);

        if (segOpenings.length === 0) {
          appendWallBox(wallGroup, a, b, wall.thicknessM, elev, elev + effectiveWallH);
          wallSegmentCount++;
        } else {
          let cursor = 0;
          for (const item of segOpenings) {
            if (item.start > cursor + 0.05) {
              appendWallBox(
                wallGroup,
                lerpPt(cursor),
                lerpPt(item.start),
                wall.thicknessM,
                elev,
                elev + effectiveWallH
              );
              wallSegmentCount++;
            }

            const opA = lerpPt(item.start);
            const opB = lerpPt(item.end);
            const headH = Math.min(effectiveWallH, 2.1);

            if (item.op.openingKind === 'window') {
              const sillH = Math.min(0.9, effectiveWallH * 0.35);
              // Sill below window
              appendWallBox(wallGroup, opA, opB, wall.thicknessM, elev, elev + sillH);
              // Header above window
              if (effectiveWallH > headH + 0.05) {
                appendWallBox(wallGroup, opA, opB, wall.thicknessM, elev + headH, elev + effectiveWallH);
              }
            } else {
              // Door header above opening
              if (effectiveWallH > headH + 0.05) {
                appendWallBox(wallGroup, opA, opB, wall.thicknessM, elev + headH, elev + effectiveWallH);
              }
            }
            openingCutoutCount++;
            cursor = Math.max(cursor, item.end);
          }

          if (cursor < segLen - 0.05) {
            appendWallBox(
              wallGroup,
              lerpPt(cursor),
              b,
              wall.thicknessM,
              elev,
              elev + effectiveWallH
            );
            wallSegmentCount++;
          }
        }

        traversed += segLen;
      }

      if (wallGroup.triangles.length > 0) {
        groups.push(wallGroup);
      }
    }
  }

  // 4. Parametric Vehicular & Pedestrian Paths (flat curb-height 3D surfaces)
  for (const e of entities) {
    if (e.type !== 'path') continue;
    const elev = levelElevMap.get(e.levelId) ?? 0;
    const geom = buildPathGeometry(
      e.points,
      e.widthM,
      Boolean(e.curved),
      e.filletRadiusM ?? 2.5
    );
    if (geom.polygon.length < 3) continue;
    const isVeh = e.pathKind === 'vehicular';
    const pathGrp: MeshGroup = {
      name: `Path_${isVeh ? 'Veh' : 'Ped'}_${sanitizeId(e.label)}_${sanitizeId(e.id.slice(-4))}`,
      materialId: isVeh ? 'Mat_Asphalt_Road' : 'Mat_Pedestrian_Paving',
      colorHex: isVeh ? '#475569' : '#d6d3d1',
      opacity: 1,
      vertices: [],
      triangles: [],
    };
    appendExtrudedPolygon(pathGrp, geom.polygon, elev - 0.14, elev + (isVeh ? 0.06 : 0.12));
    if (pathGrp.triangles.length > 0) {
      groups.push(pathGrp);
    }
  }

  // 5. Parking Bay Stalls, Drive Aisles & Landscape Greenery Islands
  for (const e of entities) {
    if (e.type !== 'parking') continue;
    const elev = levelElevMap.get(e.levelId) ?? 0;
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
    if (
      bay.stalls.length === 0 &&
      bay.aislePolygons.length === 0 &&
      bay.greeneryPolygons.length === 0
    ) {
      continue;
    }
    if (bay.greeneryPolygons.length > 0) {
      const gGrp: MeshGroup = {
        name: `Parking_Greenery_${sanitizeId(e.label)}_${sanitizeId(e.id.slice(-4))}`,
        materialId: 'Mat_Landscape_Green',
        colorHex: '#4ade80',
        opacity: 1,
        vertices: [],
        triangles: [],
      };
      for (const gPoly of bay.greeneryPolygons) {
        if (gPoly.length >= 3) {
          appendExtrudedPolygon(gGrp, gPoly, elev - 0.1, elev + 0.16);
        }
      }
      if (gGrp.triangles.length > 0) {
        groups.push(gGrp);
      }
    }
    if (bay.aislePolygons.length > 0) {
      const aGrp: MeshGroup = {
        name: `Parking_Aisle_${sanitizeId(e.label)}_${sanitizeId(e.id.slice(-4))}`,
        materialId: 'Mat_Road_Vehicular',
        colorHex: '#475569',
        opacity: 1,
        vertices: [],
        triangles: [],
      };
      for (const aPoly of bay.aislePolygons) {
        if (aPoly.length >= 3) {
          appendExtrudedPolygon(aGrp, aPoly, elev - 0.14, elev + 0.04);
        }
      }
      if (aGrp.triangles.length > 0) {
        groups.push(aGrp);
      }
    }
    if (bay.stalls.length > 0) {
      const pGrp: MeshGroup = {
        name: `Parking_${sanitizeId(e.label)}_${sanitizeId(e.id.slice(-4))}`,
        materialId: 'Mat_Parking_Bay',
        colorHex: '#64748b',
        opacity: 1,
        vertices: [],
        triangles: [],
      };
      for (const stall of bay.stalls) {
        appendExtrudedPolygon(pGrp, stall.corners, elev - 0.12, elev + 0.05);
      }
      if (pGrp.triangles.length > 0) {
        groups.push(pGrp);
      }
    }
  }

  // 6. Schematic Cores, Stairs, Elevators, Furniture & Landscape Trees
  for (const e of entities) {
    if (e.type !== 'core') continue;
    const elev = levelElevMap.get(e.levelId) ?? 0;
    const hw = Math.max(0.3, e.widthM / 2);
    const hd = Math.max(0.3, e.depthM / 2);
    const rad = (e.rotationDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const rot = (lx: number, ly: number): Point => ({
      x: e.x + lx * cos - ly * sin,
      y: e.y + lx * sin + ly * cos,
    });
    const rectPts = [rot(-hw, -hd), rot(hw, -hd), rot(hw, hd), rot(-hw, hd)];

    if (e.coreKind === 'tree') {
      const canopyR = Math.min(hw, hd);
      const canopyPts: Point[] = [];
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        canopyPts.push({ x: e.x + Math.cos(a) * canopyR, y: e.y + Math.sin(a) * canopyR });
      }
      const trunkR = Math.max(0.18, canopyR * 0.14);
      const trunkPts: Point[] = [
        { x: e.x - trunkR, y: e.y - trunkR },
        { x: e.x + trunkR, y: e.y - trunkR },
        { x: e.x + trunkR, y: e.y + trunkR },
        { x: e.x - trunkR, y: e.y + trunkR },
      ];
      const treeGrp: MeshGroup = {
        name: `Core_Tree_${sanitizeId(e.id.slice(-4))}`,
        materialId: 'Mat_Landscape_Tree',
        colorHex: '#22c55e',
        opacity: 0.92,
        vertices: [],
        triangles: [],
      };
      appendExtrudedPolygon(treeGrp, trunkPts, elev, elev + 1.8);
      appendExtrudedPolygon(treeGrp, canopyPts, elev + 1.7, elev + 4.4);
      if (treeGrp.triangles.length > 0) groups.push(treeGrp);
      continue;
    }

    const isStair = e.coreKind.startsWith('stair-');
    const isFullCore = e.coreKind === 'elevator' || e.coreKind === 'wet-core' || isStair;
    const heightM =
      e.coreKind === 'reception'
        ? 1.05
        : e.coreKind === 'seating'
          ? 0.78
          : isFullCore
            ? floorStep - 0.1
            : 1.2;
    const coreColor =
      e.coreKind === 'elevator'
        ? '#334155'
        : e.coreKind === 'wet-core'
          ? '#0284c7'
          : isStair
            ? '#64748b'
            : e.coreKind === 'reception'
              ? '#d97706'
              : '#94a3b8';

    const cGrp: MeshGroup = {
      name: `Core_${sanitizeId(e.coreKind)}_${sanitizeId(e.id.slice(-4))}`,
      materialId: `Mat_Core_${sanitizeId(e.coreKind)}`,
      colorHex: coreColor,
      opacity: isFullCore ? 0.95 : 0.9,
      vertices: [],
      triangles: [],
    };
    if (isStair) {
      // Render stepped flights for instant architectural clarity in 3D
      const steps = 6;
      for (let i = 0; i < steps; i++) {
        const y0 = -hd + (i / steps) * e.depthM;
        const y1 = -hd + ((i + 1) / steps) * e.depthM;
        const zTop = elev + ((i + 1) / steps) * (floorStep - 0.2);
        appendExtrudedPolygon(
          cGrp,
          [rot(-hw, y0), rot(hw, y0), rot(hw, y1), rot(-hw, y1)],
          elev,
          zTop
        );
      }
    } else {
      appendExtrudedPolygon(cGrp, rectPts, elev, elev + heightM);
    }
    if (cGrp.triangles.length > 0) {
      groups.push(cGrp);
    }
  }

  const totalTriangles = groups.reduce((acc, g) => acc + g.triangles.length, 0);

  return {
    groups,
    stats: {
      slabCount,
      zoneCount,
      wallSegmentCount,
      openingCutoutCount,
      totalTriangles,
    },
  };
}

/** Generate Wavefront .OBJ and companion .MTL strings (preserves groups & colors for SketchUp) */
export function generateObjAndMtl(
  model: Generated3dModel,
  mtlFileName = 'draftgrid-massing.mtl'
): { obj: string; mtl: string } {
  const uniqueMaterials = new Map<string, { colorHex: string; opacity: number }>();
  for (const g of model.groups) {
    if (!uniqueMaterials.has(g.materialId)) {
      uniqueMaterials.set(g.materialId, {
        colorHex: g.colorHex,
        opacity: g.opacity,
      });
    }
  }

  const mtlLines: string[] = ['# DraftGrid SketchUp 3D Material Library'];
  for (const [matId, meta] of uniqueMaterials) {
    const [r, g, b] = hexToRgb01(meta.colorHex);
    mtlLines.push(
      `newmtl ${matId}`,
      `Ka ${roundTo(r * 0.25, 3)} ${roundTo(g * 0.25, 3)} ${roundTo(b * 0.25, 3)}`,
      `Kd ${r} ${g} ${b}`,
      `Ks 0.08 0.08 0.08`,
      `d ${roundTo(meta.opacity, 2)}`,
      ''
    );
  }

  const objLines: string[] = [
    '# DraftGrid 3D Massing Export (1 unit = 1 meter, Z-up)',
    `mtllib ${mtlFileName}`,
    '',
  ];

  let vOffset = 1;
  for (const g of model.groups) {
    objLines.push(`o ${g.name}`, `g ${g.name}`, `usemtl ${g.materialId}`);
    for (const v of g.vertices) {
      objLines.push(`v ${v.x} ${v.y} ${v.z}`);
    }
    for (const [a, b, c] of g.triangles) {
      objLines.push(`f ${vOffset + a} ${vOffset + b} ${vOffset + c}`);
    }
    objLines.push('');
    vOffset += g.vertices.length;
  }

  return { obj: `${objLines.join('\n')}\n`, mtl: `${mtlLines.join('\n')}\n` };
}

/** Generate valid Collada 1.4.1 XML (.dae) with meter units & Z_UP for native SketchUp import */
export function generateColladaDae(model: Generated3dModel): string {
  const uniqueMaterials = new Map<string, { colorHex: string; opacity: number }>();
  for (const g of model.groups) {
    if (!uniqueMaterials.has(g.materialId)) {
      uniqueMaterials.set(g.materialId, {
        colorHex: g.colorHex,
        opacity: g.opacity,
      });
    }
  }

  const effectsXml: string[] = [];
  const materialsXml: string[] = [];
  for (const [matId, meta] of uniqueMaterials) {
    const [r, g, b] = hexToRgb01(meta.colorHex);
    const a = roundTo(meta.opacity, 2);
    effectsXml.push(
      `    <effect id="${matId}_effect">
      <profile_COMMON>
        <technique sid="common">
          <lambert>
            <diffuse><color>${r} ${g} ${b} ${a}</color></diffuse>
            <transparency><float>${a}</float></transparency>
          </lambert>
        </technique>
      </profile_COMMON>
    </effect>`
    );
    materialsXml.push(
      `    <material id="${matId}" name="${matId}">
      <instance_effect url="#${matId}_effect"/>
    </material>`
    );
  }

  const geometriesXml: string[] = [];
  const nodesXml: string[] = [];
  for (const g of model.groups) {
    const geoId = `${g.name}_geo`;
    const posId = `${geoId}_pos`;
    const floats: number[] = [];
    for (const v of g.vertices) {
      floats.push(v.x, v.y, v.z);
    }
    const indices: number[] = [];
    for (const [a, b, c] of g.triangles) {
      indices.push(a, b, c);
    }

    geometriesXml.push(
      `    <geometry id="${geoId}" name="${g.name}">
      <mesh>
        <source id="${posId}">
          <float_array id="${posId}_arr" count="${floats.length}">${floats.join(' ')}</float_array>
          <technique_common>
            <accessor source="#${posId}_arr" count="${g.vertices.length}" stride="3">
              <param name="X" type="float"/>
              <param name="Y" type="float"/>
              <param name="Z" type="float"/>
            </accessor>
          </technique_common>
        </source>
        <vertices id="${geoId}_verts">
          <input semantic="POSITION" source="#${posId}"/>
        </vertices>
        <triangles count="${g.triangles.length}" material="${g.materialId}">
          <input semantic="VERTEX" source="#${geoId}_verts" offset="0"/>
          <p>${indices.join(' ')}</p>
        </triangles>
      </mesh>
    </geometry>`
    );

    nodesXml.push(
      `      <node id="${g.name}" name="${g.name}" type="NODE">
        <instance_geometry url="#${geoId}">
          <bind_material>
            <technique_common>
              <instance_material symbol="${g.materialId}" target="#${g.materialId}"/>
            </technique_common>
          </bind_material>
        </instance_geometry>
      </node>`
    );
  }

  const timestamp = new Date().toISOString();
  return `<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
  <asset>
    <contributor>
      <authoring_tool>DraftGrid Architectural Pre-Design Workspace</authoring_tool>
    </contributor>
    <created>${timestamp}</created>
    <modified>${timestamp}</modified>
    <unit name="meter" meter="1"/>
    <up_axis>Z_UP</up_axis>
  </asset>
  <library_effects>
${effectsXml.join('\n')}
  </library_effects>
  <library_materials>
${materialsXml.join('\n')}
  </library_materials>
  <library_geometries>
${geometriesXml.join('\n')}
  </library_geometries>
  <library_visual_scenes>
    <visual_scene id="DraftGridScene" name="DraftGridScene">
${nodesXml.join('\n')}
    </visual_scene>
  </library_visual_scenes>
  <scene>
    <instance_visual_scene url="#DraftGridScene"/>
  </scene>
</COLLADA>
`;
}
