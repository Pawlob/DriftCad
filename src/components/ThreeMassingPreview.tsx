import { Environment, Lightformer, OrbitControls } from '@react-three/drei';
import { Canvas, useThree } from '@react-three/fiber';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Sun,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { useCadStore } from '../store/useCadStore';
import {
  computeSceneBoundsMeters,
  getSiteBoundaryEntity,
  sanitizeSlug,
} from '../utils/exportTypes';
import {
  buildSketchUp3dModel,
  type MeshGroup,
} from '../utils/sketchup3dExporter';
import {
  computeSunVectorFromSiteStamps,
  formatHourLabel,
} from '../utils/sunMath';

type RenderStyleMode = 'colored' | 'clay';

const IS_SOFTWARE_GL = (() => {
  if (typeof document === 'undefined') return false;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
})();

/** Convert a SketchUp Z-up MeshGroup into a centered Three.js Y-up flat-shaded BufferGeometry */
function buildThreeGeometryFromMeshGroup(
  group: MeshGroup,
  centerX: number,
  centerZ: number
): { geometry: THREE.BufferGeometry; edges: THREE.EdgesGeometry } {
  const indexed = new THREE.BufferGeometry();
  const positions = new Float32Array(group.vertices.length * 3);
  for (let i = 0; i < group.vertices.length; i++) {
    const v = group.vertices[i];
    // SketchUp Z-up (x, y=-canvasY, z=elev) -> Three.js Y-up (x, z, -y = canvasY)
    positions[i * 3] = v.x - centerX;
    positions[i * 3 + 1] = v.z;
    positions[i * 3 + 2] = -v.y - centerZ;
  }
  const indices: number[] = [];
  for (const [a, b, c] of group.triangles) {
    indices.push(a, b, c);
  }
  indexed.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  indexed.setIndex(indices);

  // Convert to non-indexed so every triangle gets crisp flat architectural face normals
  const geometry = indexed.toNonIndexed();
  indexed.dispose();
  geometry.computeVertexNormals();
  const edges = new THREE.EdgesGeometry(geometry, 22);
  return { geometry, edges };
}

/** Slightly deepen very pastel CAD fill colors so 3D massing reads clearly under daylight */
function tuneArchitecturalMassingColor(hex: string): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  if (hsl.l > 0.72) {
    c.setHSL(hsl.h, Math.min(0.68, hsl.s * 1.15), Math.max(0.56, hsl.l - 0.18));
  }
  return `#${c.getHexString()}`;
}

interface MassingSceneProps {
  centerX: number;
  centerZ: number;
  sceneSpanM: number;
  renderStyle: RenderStyleMode;
  sunHour: number;
  floorHeightM: number;
  wallHeightM: number;
  includeSlabs: boolean;
  includeZones: boolean;
  includeWalls: boolean;
  theme: 'light' | 'dark';
  controlsRef: React.MutableRefObject<OrbitControlsImpl | null>;
  captureTriggerRef: React.MutableRefObject<(() => void) | null>;
}

function MassingSceneContent({
  centerX,
  centerZ,
  sceneSpanM,
  renderStyle,
  sunHour,
  floorHeightM,
  wallHeightM,
  includeSlabs,
  includeZones,
  includeWalls,
  theme,
  controlsRef,
  captureTriggerRef,
}: MassingSceneProps) {
  const entities = useCadStore((s) => s.entities);
  const levels = useCadStore((s) => s.levels);
  const baseMap = useCadStore((s) => s.baseMap);
  const pixelsPerMeter = useCadStore((s) => s.pixelsPerMeter);
  const projectTitle = useCadStore((s) => s.projectTitle);

  const { gl, scene, camera, invalidate } = useThree();

  const model = useMemo(
    () =>
      buildSketchUp3dModel({
        entities,
        levels,
        defaultFloorHeightM: floorHeightM,
        wallExtrusionHeightM: wallHeightM,
        includeSlabs,
        includeZones,
        includeWalls,
        projectTitle,
      }),
    [
      entities,
      levels,
      floorHeightM,
      wallHeightM,
      includeSlabs,
      includeZones,
      includeWalls,
      projectTitle,
    ]
  );

  // Build flat-shaded Three.js BufferGeometries + crease edge lines and dispose cleanly when updated
  const builtMeshes = useMemo(
    () =>
      model.groups.map((grp) => {
        const { geometry, edges } = buildThreeGeometryFromMeshGroup(
          grp,
          centerX,
          centerZ
        );
        return {
          group: grp,
          geometry,
          edges,
        };
      }),
    [model.groups, centerX, centerZ]
  );

  useEffect(() => {
    return () => {
      for (const item of builtMeshes) {
        item.geometry.dispose();
        item.edges.dispose();
      }
    };
  }, [builtMeshes]);

  // Calibrated Base Map texture ground plane
  const [baseMapTex, setBaseMapTex] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    if (!baseMap?.src) {
      setBaseMapTex(null);
      return;
    }
    let cancelled = false;
    const loader = new THREE.TextureLoader();
    loader.load(baseMap.src, (tex) => {
      if (cancelled) {
        tex.dispose();
        return;
      }
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
      setBaseMapTex(tex);
      invalidate();
    });
    return () => {
      cancelled = true;
    };
  }, [baseMap?.src, gl, invalidate]);

  useEffect(() => {
    return () => {
      baseMapTex?.dispose();
    };
  }, [baseMapTex]);

  // Site Boundary outline in Three.js Y-up (memoized & disposed cleanly)
  const siteBoundaryLine = useMemo(() => {
    const boundary = getSiteBoundaryEntity(entities);
    if (!boundary || boundary.points.length < 3) return null;
    const pts = boundary.points.map(
      (p) => new THREE.Vector3(p.x - centerX, 0.08, p.y - centerZ)
    );
    pts.push(pts[0].clone());
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({
      color: theme === 'dark' ? '#38bdf8' : renderStyle === 'clay' ? '#475569' : '#0f172a',
    });
    return new THREE.Line(geo, mat);
  }, [entities, centerX, centerZ, theme, renderStyle]);

  useEffect(() => {
    return () => {
      if (siteBoundaryLine) {
        siteBoundaryLine.geometry.dispose();
        (siteBoundaryLine.material as THREE.Material).dispose();
      }
    };
  }, [siteBoundaryLine]);

  // Re-render whenever controls/props change (demand frameloop)
  useEffect(() => {
    invalidate();
  }, [
    builtMeshes,
    baseMapTex,
    siteBoundaryLine,
    renderStyle,
    sunHour,
    theme,
    invalidate,
  ]);

  // Expose crisp synchronous PNG capture
  useEffect(() => {
    captureTriggerRef.current = () => {
      gl.render(scene, camera);
      const url = gl.domElement.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `${sanitizeSlug(projectTitle)}-3d-${renderStyle}.png`;
      a.click();
    };
    return () => {
      captureTriggerRef.current = null;
    };
  }, [gl, scene, camera, captureTriggerRef, projectTitle, renderStyle]);

  const sun = useMemo(
    () =>
      computeSunVectorFromSiteStamps(
        entities,
        sunHour,
        Math.max(55, sceneSpanM * 1.4)
      ),
    [entities, sunHour, sceneSpanM]
  );

  const isDark = theme === 'dark';
  const isClay = renderStyle === 'clay';
  const bgHex = isDark ? '#0f172a' : isClay ? '#e5eaf0' : '#dce5f0';
  const groundHex = isDark ? '#1e293b' : isClay ? '#dde3ea' : '#e2e8f0';
  const shadowExtent = Math.max(36, sceneSpanM * 0.9);

  const bmWidthM = baseMap ? baseMap.naturalWidth / pixelsPerMeter : 0;
  const bmHeightM = baseMap ? baseMap.naturalHeight / pixelsPerMeter : 0;
  const bmCenterX = baseMap ? baseMap.x + bmWidthM / 2 - centerX : 0;
  const bmCenterZ = baseMap ? baseMap.y + bmHeightM / 2 - centerZ : 0;

  return (
    <>
      <color attach="background" args={[bgHex]} />
      <fog attach="fog" args={[bgHex, Math.max(95, sceneSpanM * 2.4), Math.max(250, sceneSpanM * 5.2)]} />

      {/* Zero-dependency subtle procedural studio reflections */}
      <Environment resolution={128} frames={1} environmentIntensity={isDark ? 0.34 : 0.32}>
        <Lightformer
          form="rect"
          intensity={isDark ? 1.0 : 1.25}
          position={[0, 12, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[30, 30, 1]}
          color="#f8fafc"
        />
        <Lightformer
          form="circle"
          intensity={1.1}
          position={[18, 10, 14]}
          scale={12}
          color="#fff7ed"
        />
        <Lightformer
          form="rect"
          intensity={0.65}
          position={[-18, 6, -12]}
          rotation={[0, Math.PI / 2, 0]}
          scale={[24, 14, 1]}
          color="#93c5fd"
        />
      </Environment>

      {/* Balanced architectural daylight rig for crisp face-to-face tonal contrast */}
      <hemisphereLight
        args={[
          isDark ? '#93c5fd' : '#e0f2fe',
          isDark ? '#0f172a' : '#94a3b8',
          isDark ? 0.55 : 0.62,
        ]}
      />
      <directionalLight
        position={sun.position}
        intensity={isDark ? 1.55 : 1.8}
        color={sun.elevationDeg < 22 ? '#fed7aa' : '#fffbeb'}
        castShadow={!IS_SOFTWARE_GL}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-shadowExtent}
        shadow-camera-right={shadowExtent}
        shadow-camera-top={shadowExtent}
        shadow-camera-bottom={-shadowExtent}
        shadow-camera-near={5}
        shadow-camera-far={Math.max(180, sceneSpanM * 4)}
        shadow-bias={-0.0005}
        shadow-normalBias={0.04}
      />
      <directionalLight
        position={[-sun.position[0] * 0.6, 18, -sun.position[2] * 0.6]}
        intensity={0.34}
        color="#bfdbfe"
      />

      {/* Horizon studio ground plane */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.22, 0]}
        receiveShadow
      >
        <planeGeometry args={[520, 520]} />
        <meshStandardMaterial
          color={groundHex}
          roughness={0.96}
          metalness={0.02}
        />
      </mesh>

      {/* Architectural scale drafting grid */}
      <gridHelper
        args={[
          160,
          32,
          isDark ? '#334155' : '#94a3b8',
          isDark ? '#1e293b' : '#cbd5e1',
        ]}
        position={[0, -0.2, 0]}
      />

      {/* Calibrated Base Map Ground Texture Plane */}
      {baseMap && baseMapTex && !isClay && (
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[bmCenterX, -0.19, bmCenterZ]}
          receiveShadow
        >
          <planeGeometry args={[bmWidthM, bmHeightM]} />
          <meshStandardMaterial
            map={baseMapTex}
            roughness={0.92}
            metalness={0}
            transparent
            opacity={isDark ? 0.45 : 0.86}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
      )}

      {/* Site Boundary Crisp Ground Outline */}
      {siteBoundaryLine && <primitive object={siteBoundaryLine} />}

      {/* Extruded 3D Massing (Exact Step 4 SketchUp Geometry + Architectural Edge Lines) */}
      <group name="DraftGridMassing">
        {builtMeshes.map(({ group, geometry, edges }) => {
          const isSiteFloor = group.name.startsWith('Slab_Site_Floor');
          const isSlab = group.name.startsWith('Slab_');
          const isZone = group.name.startsWith('Zone_');
          const isWall = group.name.startsWith('Wall_');
          const isPath = group.name.startsWith('Path_');
          const isParking = group.name.startsWith('Parking_');
          const isCore = group.name.startsWith('Core_');

          const color = isClay
            ? isSiteFloor
              ? '#d4d8dd'
              : isSlab
                ? '#cbd5e1'
                : isPath
                  ? '#94a3b8'
                  : isParking
                    ? '#a1a1aa'
                    : isCore
                      ? '#e2e8f0'
                      : isZone
                        ? '#e2e8f0'
                        : '#f8fafc'
            : isWall
              ? '#f4f2ec'
              : isSiteFloor
                ? group.colorHex
                : isSlab
                  ? '#cbd5e1'
                  : isPath || isParking || isCore
                    ? group.colorHex
                    : tuneArchitecturalMassingColor(group.colorHex);

          const isEnvelope = isZone && /envelope|setback/i.test(group.name);

          const opacity = isEnvelope
            ? isClay
              ? 0.42
              : 0.34
            : isClay
              ? 1
              : isZone
                ? 0.86
                : isCore
                  ? group.opacity
                  : 1;

          const edgeColor = isDark
            ? isWall
              ? '#94a3b8'
              : '#475569'
            : isClay
              ? '#475569'
              : '#334155';

          return (
            <group key={group.name} name={group.name}>
              <mesh
                geometry={geometry}
                castShadow={!IS_SOFTWARE_GL && !isPath && !isParking && !isEnvelope}
                receiveShadow={!IS_SOFTWARE_GL}
              >
                <meshStandardMaterial
                  color={color}
                  roughness={isWall ? 0.78 : isSlab || isPath || isParking ? 0.9 : 0.64}
                  metalness={0.02}
                  flatShading
                  transparent={opacity < 1}
                  opacity={opacity}
                  depthWrite={!isEnvelope}
                  side={THREE.DoubleSide}
                />
              </mesh>
              <lineSegments geometry={edges}>
                <lineBasicMaterial
                  color={edgeColor}
                  transparent
                  opacity={isSlab ? 0.55 : isEnvelope ? 0.5 : isPath || isParking ? 0.38 : isZone ? 0.6 : 0.72}
                />
              </lineSegments>
            </group>
          );
        })}
      </group>

      <OrbitControls
        ref={controlsRef}
        makeDefault
        enableDamping={!IS_SOFTWARE_GL}
        dampingFactor={0.08}
        maxPolarAngle={Math.PI / 2 - 0.03}
        minDistance={8}
        maxDistance={Math.max(180, sceneSpanM * 3.5)}
        onChange={() => invalidate()}
      />
    </>
  );
}

export function ThreeMassingPreview() {
  const entities = useCadStore((s) => s.entities);
  const baseMap = useCadStore((s) => s.baseMap);
  const pixelsPerMeter = useCadStore((s) => s.pixelsPerMeter);
  const levels = useCadStore((s) => s.levels);
  const theme = useCadStore((s) => s.theme);

  const [renderStyle, setRenderStyle] = useState<RenderStyleMode>('colored');
  const [sunHour, setSunHour] = useState(14.5);
  const [floorHeightM, setFloorHeightM] = useState(3.2);
  const [wallHeightM, setWallHeightM] = useState(3.0);
  const [includeSlabs, setIncludeSlabs] = useState(true);
  const [includeZones, setIncludeZones] = useState(true);
  const [includeWalls, setIncludeWalls] = useState(true);
  const [hudExpanded, setHudExpanded] = useState(true);

  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const captureTriggerRef = useRef<(() => void) | null>(null);

  const bounds = useMemo(() => {
    const bmBounds = baseMap
      ? {
          x: baseMap.x,
          y: baseMap.y,
          widthM: baseMap.naturalWidth / pixelsPerMeter,
          heightM: baseMap.naturalHeight / pixelsPerMeter,
        }
      : null;
    return computeSceneBoundsMeters(entities, bmBounds);
  }, [entities, baseMap, pixelsPerMeter]);

  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerZ = (bounds.minY + bounds.maxY) / 2;
  const sceneSpanM = Math.max(bounds.widthM, bounds.heightM, 24);

  const sunInfo = useMemo(
    () => computeSunVectorFromSiteStamps(entities, sunHour, 85),
    [entities, sunHour]
  );

  const massingStats = useMemo(
    () =>
      buildSketchUp3dModel({
        entities,
        levels,
        defaultFloorHeightM: floorHeightM,
        wallExtrusionHeightM: wallHeightM,
        includeSlabs,
        includeZones,
        includeWalls,
      }).stats,
    [
      entities,
      levels,
      floorHeightM,
      wallHeightM,
      includeSlabs,
      includeZones,
      includeWalls,
    ]
  );

  const handleResetCamera = () => {
    const ctrl = controlsRef.current;
    if (!ctrl) return;
    ctrl.target.set(0, 2.5, 0);
    ctrl.object.position.set(
      sceneSpanM * 0.65,
      sceneSpanM * 0.55,
      sceneSpanM * 0.72
    );
    ctrl.update();
  };

  return (
    <div
      data-testid="three-preview-container"
      className="relative flex-1 min-w-0 min-h-0 overflow-hidden bg-slate-200 dark:bg-slate-900 select-none"
    >
      {/* Dedicated WebGL Mount */}
      <Canvas
        frameloop="demand"
        shadows={!IS_SOFTWARE_GL}
        dpr={IS_SOFTWARE_GL ? 1 : [1, 2]}
        gl={{
          antialias: !IS_SOFTWARE_GL,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 0.96,
          preserveDrawingBuffer: false,
        }}
        camera={{
          position: [sceneSpanM * 0.65, sceneSpanM * 0.55, sceneSpanM * 0.72],
          fov: 40,
          near: 0.5,
          far: 600,
        }}
      >
        <MassingSceneContent
          centerX={centerX}
          centerZ={centerZ}
          sceneSpanM={sceneSpanM}
          renderStyle={renderStyle}
          sunHour={sunHour}
          floorHeightM={floorHeightM}
          wallHeightM={wallHeightM}
          includeSlabs={includeSlabs}
          includeZones={includeZones}
          includeWalls={includeWalls}
          theme={theme}
          controlsRef={controlsRef}
          captureTriggerRef={captureTriggerRef}
        />
      </Canvas>

      {/* Minimal Top-Left Corner Title Badge (static, no pulsating dots, no backdrop-blur) */}
      <div className="pointer-events-none absolute top-3 left-3 px-3 py-1.5 rounded-md bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 shadow-sm">
        <div className="text-[11px] font-semibold text-slate-900 dark:text-slate-100">
          3D Massing Preview ·{' '}
          <span className="font-normal text-slate-600 dark:text-slate-400">
            {renderStyle === 'clay' ? 'White Clay Study' : 'Colored Massing'}
          </span>
        </div>
        <div className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
          {levels.length} lvl · {massingStats.zoneCount} zones ·{' '}
          {massingStats.wallSegmentCount} walls · Sun{' '}
          {formatHourLabel(sunInfo.hourOfDay)} ({sunInfo.elevationDeg.toFixed(0)}° alt)
        </div>
      </div>

      {/* Collapsible Unified Bottom Control Dock (no side panels, no backdrop-filter over WebGL) */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 max-w-[96vw] flex flex-col items-center z-20">
        <button
          type="button"
          onClick={() => setHudExpanded((v) => !v)}
          data-testid="toggle-3d-dock"
          className="mb-1 h-6 px-2.5 rounded-t-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-medium text-slate-600 dark:text-slate-300 flex items-center gap-1 shadow-xs hover:text-slate-900 dark:hover:text-white cursor-pointer"
        >
          {hudExpanded ? (
            <>
              <ChevronDown className="w-3 h-3" />
              <span>Hide Controls</span>
            </>
          ) : (
            <>
              <ChevronUp className="w-3 h-3" />
              <span>Show Controls</span>
            </>
          )}
        </button>

        {hudExpanded && (
          <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 shadow-lg text-xs whitespace-nowrap overflow-x-auto max-w-[95vw]">
            {/* Render Style Mode */}
            <div className="flex items-center gap-0.5 p-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                data-testid="mode-colored-massing"
                onClick={() => setRenderStyle('colored')}
                className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                  renderStyle === 'colored'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Colored Massing
              </button>
              <button
                type="button"
                data-testid="mode-clay-model"
                onClick={() => setRenderStyle('clay')}
                className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                  renderStyle === 'clay'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                White Clay
              </button>
            </div>

            {/* Sun Time of Day Slider */}
            <label className="flex items-center gap-1.5 text-[11px] text-slate-700 dark:text-slate-300">
              <Sun className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <input
                type="range"
                min={6}
                max={19}
                step={0.25}
                value={sunHour}
                onChange={(e) => setSunHour(Number(e.target.value))}
                aria-label="Sun time of day"
                data-testid="sun-hour-slider"
                className="w-24 accent-amber-600"
              />
              <span className="font-mono text-[10px] w-10 tabular-nums">
                {formatHourLabel(sunInfo.hourOfDay)}
              </span>
            </label>

            {/* Layer Toggles */}
            <div className="flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300">
              <label className="flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSlabs}
                  onChange={(e) => setIncludeSlabs(e.target.checked)}
                />
                <span>Slabs</span>
              </label>
              <label className="flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeZones}
                  onChange={(e) => setIncludeZones(e.target.checked)}
                />
                <span>Zones</span>
              </label>
              <label className="flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeWalls}
                  onChange={(e) => setIncludeWalls(e.target.checked)}
                />
                <span>Walls</span>
              </label>
            </div>

            {/* Floor-to-floor height */}
            <label className="flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-400">
              <span>Flr</span>
              <input
                type="number"
                step="0.2"
                min="2.4"
                max="6.0"
                value={floorHeightM}
                onChange={(e) => {
                  const val = Math.max(2.4, Math.min(6, Number(e.target.value) || 3.2));
                  setFloorHeightM(val);
                  setWallHeightM(Math.max(2.2, val - 0.2));
                }}
                aria-label="Floor to floor height in meters"
                className="w-12 h-6 px-1 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 font-mono text-[10px] text-slate-900 dark:text-slate-100"
              />
              <span>m</span>
            </label>

            {/* Actions */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleResetCamera}
                title="Reset 3D camera"
                className="h-7 px-2 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
              <button
                type="button"
                onClick={() => captureTriggerRef.current?.()}
                title="Save 3D critique PNG screenshot"
                className="h-7 px-2 rounded bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white text-[11px] flex items-center gap-1 cursor-pointer"
              >
                <Camera className="w-3 h-3" />
                <span>Shot</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
