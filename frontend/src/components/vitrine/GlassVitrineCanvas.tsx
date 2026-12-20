import { useEffect, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { ContactShadows, Environment, Lightformer, OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import { buildApiUrl } from "../../lib/api";
import type { LotCategory, SpatialAnnotation } from "../../lib/types";
import { normalizeRaycastPoint } from "../../lib/vitrineHelpers";
import { GlbModelLoader } from "./GlbModelLoader";
import { SpatialCallouts } from "./SpatialCallouts";
import { WatchShowcaseModel } from "./models/WatchModel";
import { CollectorCarModel } from "./models/CollectorCarModel";
import { JewelryModel } from "./models/JewelryModel";
import { FineArtModel } from "./models/FineArtModel";

interface GlassVitrineCanvasProps {
  lotKey: string;
  category: LotCategory;
  variant: string;
  palette: Record<string, string>;
  modelUrl?: string | null;
  annotations: SpatialAnnotation[];
  theme: "dark" | "light";
  xray: boolean;
  explode: boolean;
  labels: boolean;
  autoRotate: boolean;
  resetSignal: number;
  authorMode?: boolean;
  draftPin?: [number, number, number] | null;
  onSurfacePick?: (position: [number, number, number]) => void;
}

function defaultCamera(category: LotCategory): [number, number, number] {
  if (category === "cars") return [5.2, 2.1, 5.4];
  if (category === "art") return [0.55, 1.05, 5.25];
  if (category === "jewelry") return [2.95, 1.95, 4.15];
  return [2.75, 1.45, 4.45];
}

function vitrineDimensions(category: LotCategory): { w: number; h: number; d: number; y: number } {
  if (category === "cars") return { w: 4.9, h: 2.35, d: 3.1, y: 0.72 };
  if (category === "art") return { w: 3.1, h: 3.1, d: 2.0, y: 0.64 };
  return { w: 2.95, h: 3.05, d: 2.95, y: 0.6 };
}

/**
 * Visible Concept 6 Museum Glass Vitrine Enclosure:
 * beveled clear glass walls, brushed champagne-gold mitered corner stanchions,
 * upper/lower trim frames, and subtle Fresnel-like rim reflections.
 */
function GlassVitrineCase({
  category,
  theme,
  explode,
}: {
  category: LotCategory;
  theme: "dark" | "light";
  explode: boolean;
}) {
  const { w, h, d, y } = vitrineDimensions(category);
  const groupRef = useRef<THREE.Group>(null);
  const scaleRef = useRef(1);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const targetScale = explode ? 1.18 : 1.0;
    scaleRef.current = THREE.MathUtils.lerp(scaleRef.current, targetScale, 1 - Math.exp(-4.2 * dt));
    if (groupRef.current) {
      groupRef.current.scale.set(scaleRef.current, scaleRef.current, scaleRef.current);
    }
  });

  const frameColor = theme === "dark" ? "#C6A76E" : "#9B7F4E";
  const glassTint = theme === "dark" ? "#eef3fa" : "#ffffff";
  const edgeOpacity = theme === "dark" ? 0.58 : 0.48;
  const barThickness = 0.022;
  const corners: [number, number][] = [
    [-w / 2, -d / 2],
    [w / 2, -d / 2],
    [-w / 2, d / 2],
    [w / 2, d / 2],
  ];

  return (
    <group ref={groupRef} position={[0, y, 0]}>
      {corners.map(([cx, cz], i) => (
        <mesh key={i} position={[cx, 0, cz]}>
          <boxGeometry args={[barThickness, h, barThickness]} />
          <meshStandardMaterial color={frameColor} metalness={0.96} roughness={0.22} />
        </mesh>
      ))}

      {[-h / 2, h / 2].map((ry, idx) => (
        <group key={idx} position={[0, ry, 0]}>
          {[-d / 2, d / 2].map((rz) => (
            <mesh key={rz} position={[0, 0, rz]}>
              <boxGeometry args={[w + barThickness, barThickness * 1.15, barThickness * 1.15]} />
              <meshStandardMaterial color={frameColor} metalness={0.96} roughness={0.22} />
            </mesh>
          ))}
          {[-w / 2, w / 2].map((rx) => (
            <mesh key={rx} position={[rx, 0, 0]}>
              <boxGeometry args={[barThickness * 1.15, barThickness * 1.15, d]} />
              <meshStandardMaterial color={frameColor} metalness={0.96} roughness={0.22} />
            </mesh>
          ))}
        </group>
      ))}

      <mesh position={[0, h / 2, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[w, d]} />
        <meshPhysicalMaterial
          color={glassTint}
          transparent
          opacity={theme === "dark" ? 0.08 : 0.14}
          roughness={0.04}
          metalness={0.08}
          reflectivity={1}
          clearcoat={1}
          clearcoatRoughness={0.02}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>

      <mesh position={[0, 0, d / 2]}>
        <planeGeometry args={[w, h]} />
        <meshPhysicalMaterial
          color={glassTint}
          transparent
          opacity={theme === "dark" ? 0.035 : 0.075}
          roughness={0.03}
          metalness={0.12}
          clearcoat={1}
          reflectivity={1}
          depthWrite={false}
        />
      </mesh>
      <mesh position={[0, 0, -d / 2]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[w, h]} />
        <meshPhysicalMaterial
          color={glassTint}
          transparent
          opacity={theme === "dark" ? 0.045 : 0.085}
          roughness={0.03}
          metalness={0.12}
          clearcoat={1}
          reflectivity={1}
          depthWrite={false}
        />
      </mesh>
      {[-w / 2, w / 2].map((rx, idx) => (
        <mesh key={rx} position={[rx, 0, 0]} rotation={[0, idx === 0 ? -Math.PI / 2 : Math.PI / 2, 0]}>
          <planeGeometry args={[d, h]} />
          <meshPhysicalMaterial
            color={glassTint}
            transparent
            opacity={theme === "dark" ? 0.04 : 0.08}
            roughness={0.03}
            metalness={0.12}
            clearcoat={1}
            reflectivity={1}
            depthWrite={false}
          />
        </mesh>
      ))}

      {corners.map(([cx, cz], i) => (
        <mesh key={`seam-${i}`} position={[cx * 0.992, 0, cz * 0.992]}>
          <boxGeometry args={[0.006, h * 0.94, 0.006]} />
          <meshBasicMaterial color={theme === "dark" ? "#dfcfa6" : "#ffffff"} transparent opacity={edgeOpacity} />
        </mesh>
      ))}
    </group>
  );
}

function VitrinePlinth({ theme, category }: { theme: "dark" | "light"; category: LotCategory }) {
  const { w, d, h, y } = vitrineDimensions(category);
  const plinthTopY = y - h / 2;
  const plinthColor = theme === "dark" ? "#171316" : "#eae2d5";
  const ringColor = theme === "dark" ? "#C6A76E" : "#9B7F4E";
  const turnRadius = category === "cars" ? 1.55 : 1.18;

  return (
    <group>
      <mesh receiveShadow position={[0, plinthTopY - 0.55, 0]}>
        <boxGeometry args={[w + 0.14, 1.1, d + 0.14]} />
        <meshStandardMaterial
          color={theme === "dark" ? "#121013" : "#ded6c8"}
          roughness={0.42}
          metalness={0.28}
        />
      </mesh>
      <mesh receiveShadow position={[0, plinthTopY + 0.005, 0]}>
        <boxGeometry args={[w - 0.04, 0.04, d - 0.04]} />
        <meshStandardMaterial color={plinthColor} roughness={0.86} metalness={0.05} />
      </mesh>
      <mesh position={[0, plinthTopY + 0.032, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[turnRadius, 0.018, 16, 96]} />
        <meshStandardMaterial color={ringColor} metalness={0.96} roughness={0.2} />
      </mesh>
      <mesh position={[0, plinthTopY + 0.025, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[turnRadius * 0.72, 0.007, 10, 80]} />
        <meshStandardMaterial color={ringColor} metalness={0.92} roughness={0.25} />
      </mesh>
      <mesh position={[0, plinthTopY - 0.18, 0]}>
        <boxGeometry args={[w + 0.18, 0.05, d + 0.18]} />
        <meshStandardMaterial color={theme === "dark" ? "#4A0E1C" : "#9B7F4E"} metalness={0.55} roughness={0.35} />
      </mesh>

      {/* Reflective Studio Floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, plinthTopY - 1.1, 0]} receiveShadow>
        <circleGeometry args={[28, 72]} />
        <meshStandardMaterial
          color={theme === "dark" ? "#0d0d10" : "#e5ddd0"}
          roughness={theme === "dark" ? 0.22 : 0.45}
          metalness={theme === "dark" ? 0.62 : 0.12}
        />
      </mesh>
    </group>
  );
}

function LotTransitionStage({
  lotKey,
  children,
}: {
  lotKey: string;
  children: React.ReactNode;
}) {
  const stageRef = useRef<THREE.Group>(null);
  const progressRef = useRef(0);
  const spinOffsetRef = useRef(0);

  useEffect(() => {
    progressRef.current = 0;
    spinOffsetRef.current = 0.65;
  }, [lotKey]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    progressRef.current = THREE.MathUtils.lerp(progressRef.current, 1, 1 - Math.exp(-5.2 * dt));
    spinOffsetRef.current = THREE.MathUtils.lerp(spinOffsetRef.current, 0, 1 - Math.exp(-4.0 * dt));
    if (stageRef.current) {
      const s = 0.84 + 0.16 * progressRef.current;
      stageRef.current.scale.setScalar(s);
      stageRef.current.rotation.y = spinOffsetRef.current;
      stageRef.current.position.y = (1 - progressRef.current) * 0.22;
    }
  });

  return <group ref={stageRef}>{children}</group>;
}

function VitrineScene({
  lotKey,
  category,
  variant,
  palette,
  modelUrl,
  annotations,
  theme,
  xray,
  explode,
  labels,
  autoRotate,
  resetSignal,
  authorMode = false,
  draftPin = null,
  onSurfacePick,
}: GlassVitrineCanvasProps) {
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const stageGroupRef = useRef<THREE.Group>(null);
  const camGoalRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);

  useEffect(() => {
    const [cx, cy, cz] = defaultCamera(category);
    camGoalRef.current = {
      pos: new THREE.Vector3(cx, cy, cz),
      target: new THREE.Vector3(0, category === "cars" ? 0.35 : 0.45, 0),
    };
  }, [lotKey, category, resetSignal]);

  useFrame((_, delta) => {
    if (!camGoalRef.current || !controlsRef.current) return;
    const dt = Math.min(delta, 0.05);
    const k = 1 - Math.exp(-4.2 * dt);
    const cam = controlsRef.current.object;
    cam.position.lerp(camGoalRef.current.pos, k);
    controlsRef.current.target.lerp(camGoalRef.current.target, k);
    controlsRef.current.update();
    if (cam.position.distanceTo(camGoalRef.current.pos) < 0.025) {
      camGoalRef.current = null;
    }
  });

  const procedural = (() => {
    if (category === "cars") {
      return <CollectorCarModel variant={variant} palette={palette} xray={xray} explode={explode} theme={theme} />;
    }
    if (category === "jewelry") {
      return <JewelryModel variant={variant} palette={palette} xray={xray} explode={explode} theme={theme} />;
    }
    if (category === "art") {
      return <FineArtModel variant={variant} palette={palette} xray={xray} explode={explode} theme={theme} />;
    }
    return <WatchShowcaseModel variant={variant} palette={palette} xray={xray} explode={explode} theme={theme} />;
  })();

  const modelNode = modelUrl ? (
    <GlbModelLoader url={buildApiUrl(modelUrl)} category={category} xray={xray} explode={explode} fallback={procedural} />
  ) : (
    procedural
  );

  const dims = vitrineDimensions(category);
  const plinthTopY = dims.y - dims.h / 2;

  return (
    <>
      <fog attach="fog" args={[theme === "dark" ? "#0d0c0f" : "#ebe4d8", 12, 32]} />

      <ambientLight intensity={theme === "dark" ? 0.34 : 0.62} color={theme === "dark" ? "#f5efe6" : "#ffffff"} />
      <spotLight
        position={[3.8, 7.2, 4.4]}
        angle={0.46}
        penumbra={0.8}
        intensity={theme === "dark" ? 56 : 38}
        color="#fff6e6"
        castShadow
        shadow-mapSize={[1024, 1024]}
      />
      <pointLight
        position={[-4.5, 2.6, -3.5]}
        intensity={theme === "dark" ? 26 : 8}
        color={theme === "dark" ? "#911f39" : "#d8c4a0"}
        distance={16}
      />
      <pointLight
        position={[4.2, 1.8, -2.6]}
        intensity={theme === "dark" ? 16 : 10}
        color="#C6A76E"
        distance={14}
      />
      <pointLight
        position={[0, dims.y + dims.h / 2 - 0.18, 0]}
        intensity={theme === "dark" ? 6.5 : 4.5}
        color="#fff4df"
        distance={7}
      />

      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={3.2} color="#fff7ea" position={[0, 6, 2]} rotation={[Math.PI / 2, 0, 0]} scale={[12, 4, 1]} />
        <Lightformer form="rect" intensity={2.2} color="#C6A76E" position={[6, 2.5, 0]} rotation={[0, -Math.PI / 2, 0]} scale={[7, 7, 1]} />
        <Lightformer form="rect" intensity={1.8} color={theme === "dark" ? "#6B1629" : "#ede6d8"} position={[-6, 1.5, -2]} rotation={[0, Math.PI / 2, 0]} scale={[8, 6, 1]} />
        <Lightformer form="ring" intensity={1.4} color="#ffffff" position={[0, 3.2, 6]} scale={5} />
      </Environment>

      <GlassVitrineCase category={category} theme={theme} explode={explode} />
      <group
        ref={stageGroupRef}
        position={[0, 0.25, 0]}
        onClick={(e) => {
          if (!authorMode || !onSurfacePick || !stageGroupRef.current) return;
          e.stopPropagation();
          const local = stageGroupRef.current.worldToLocal(e.point.clone());
          onSurfacePick(normalizeRaycastPoint([local.x, local.y, local.z]));
        }}
      >
        <LotTransitionStage lotKey={lotKey}>
          {modelNode}
          <SpatialCallouts
            annotations={annotations}
            visible={labels}
            explode={explode}
            draftPin={draftPin}
          />
        </LotTransitionStage>
      </group>

      <VitrinePlinth theme={theme} category={category} />

      <ContactShadows
        position={[0, plinthTopY + 0.03, 0]}
        opacity={theme === "dark" ? 0.68 : 0.36}
        scale={category === "cars" ? 6 : 4}
        blur={2.2}
        far={4}
        color={theme === "dark" ? "#050507" : "#2e2822"}
      />

      <OrbitControls
        ref={controlsRef}
        makeDefault
        enableDamping
        dampingFactor={0.055}
        autoRotate={autoRotate}
        autoRotateSpeed={0.85}
        enablePan={false}
        onStart={() => {
          camGoalRef.current = null;
        }}
        minDistance={category === "cars" ? 3.2 : 2.3}
        maxDistance={category === "cars" ? 11.5 : 9.0}
        minPolarAngle={0.22}
        maxPolarAngle={Math.PI * 0.515}
        target={[0, category === "cars" ? 0.35 : 0.45, 0]}
      />
    </>
  );
}

export function GlassVitrineCanvas(props: GlassVitrineCanvasProps) {
  const [cx, cy, cz] = defaultCamera(props.category);

  return (
    <div className="relative w-full h-full studio-backdrop overflow-hidden">
      <div
        className="pointer-events-none absolute inset-0 z-10"
        style={{
          background:
            props.theme === "dark"
              ? "radial-gradient(circle at 50% 48%, transparent 34%, rgba(7,7,9,0.72) 100%)"
              : "radial-gradient(circle at 50% 48%, transparent 45%, rgba(212,202,186,0.48) 100%)",
        }}
      />
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [cx, cy, cz], fov: 36, near: 0.1, far: 65 }}
        gl={{
          antialias: true,
          alpha: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: props.theme === "dark" ? 1.15 : 1.05,
        }}
      >
        <VitrineScene {...props} />
      </Canvas>
    </div>
  );
}
