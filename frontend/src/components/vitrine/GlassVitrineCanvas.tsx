import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { ContactShadows, Environment, Lightformer, OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import { buildApiUrl } from "../../lib/api";
import type { LotCategory, SpatialAnnotation } from "../../lib/types";
import { normalizeRaycastPoint } from "../../lib/vitrineHelpers";
import { clearGlbModel, GlbModelLoader } from "./GlbModelLoader";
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
  bidPulseSignal?: number;
  authorMode?: boolean;
  draftPin?: [number, number, number] | null;
  onSurfacePick?: (position: [number, number, number]) => void;
  onModelLoad?: () => void;
  onModelError?: (error: Error) => void;
}

function defaultCamera(category: LotCategory): [number, number, number] {
  if (category === "cars") return [5.1, 1.8, 5.3];
  if (category === "art") return [0.5, 0.9, 5.0];
  if (category === "jewelry") return [2.9, 1.65, 4.0];
  return [2.7, 1.4, 4.35];
}

function stageMetrics(category: LotCategory): {
  plinthW: number;
  plinthD: number;
  plinthTopY: number;
  stageY: number;
  procScale: number;
} {
  if (category === "cars") {
    return { plinthW: 4.7, plinthD: 3.0, plinthTopY: -0.44, stageY: -0.37, procScale: 1 };
  }
  if (category === "watches") {
    return { plinthW: 2.7, plinthD: 2.7, plinthTopY: -0.76, stageY: 0.62, procScale: 0.76 };
  }
  if (category === "jewelry") {
    return { plinthW: 2.7, plinthD: 2.7, plinthTopY: -0.76, stageY: 0.14, procScale: 0.95 };
  }
  return { plinthW: 2.9, plinthD: 2.5, plinthTopY: -0.76, stageY: 0.25, procScale: 0.92 };
}

/**
 * Procedural Tadao Ando poured-concrete texture with subtle formwork seams and tie-rod cone holes.
 */
function createAndoConcreteTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#D2CCC2";
  ctx.fillRect(0, 0, 512, 512);

  let seed = 42;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let i = 0; i < 6500; i++) {
    const x = nextRand() * 512;
    const y = nextRand() * 512;
    const alpha = nextRand() * 0.04;
    ctx.fillStyle = nextRand() > 0.5 ? `rgba(255,252,246,${alpha})` : `rgba(22,21,19,${alpha})`;
    ctx.fillRect(x, y, 2, 2);
  }

  ctx.strokeStyle = "rgba(22,21,19,0.14)";
  ctx.lineWidth = 1.5;
  for (const y of [0, 256]) {
    ctx.beginPath();
    ctx.moveTo(0, y + 1);
    ctx.lineTo(512, y + 1);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(256, 0);
  ctx.lineTo(256, 512);
  ctx.stroke();

  const holes = [
    [64, 64],
    [192, 64],
    [64, 192],
    [192, 192],
    [320, 64],
    [448, 64],
    [320, 192],
    [448, 192],
    [64, 320],
    [192, 320],
    [64, 448],
    [192, 448],
    [320, 320],
    [448, 320],
    [320, 448],
    [448, 448],
  ];
  for (const [hx, hy] of holes) {
    ctx.beginPath();
    ctx.arc(hx, hy, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(72,67,60,0.26)";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(hx - 0.8, hy - 0.8, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,252,246,0.25)";
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Procedural pale honed travertine stone texture with subtle horizontal sedimentary striations.
 */
function createTravertineTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#E7E0D4";
  ctx.fillRect(0, 0, 512, 256);

  let seed = 109;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let i = 0; i < 420; i++) {
    const y = nextRand() * 256;
    const h = 1 + nextRand() * 2.5;
    const alpha = 0.028 + nextRand() * 0.045;
    ctx.fillStyle = nextRand() > 0.4 ? `rgba(156,123,79,${alpha})` : `rgba(255,253,249,${alpha})`;
    ctx.fillRect(0, y, 512, h);
  }
  for (let i = 0; i < 900; i++) {
    const x = nextRand() * 512;
    const y = nextRand() * 256;
    ctx.fillStyle = "rgba(107,101,92,0.05)";
    ctx.fillRect(x, y, 2 + nextRand() * 6, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Procedural soft volumetric diagonal skylight beam texture.
 */
function createSunbeamTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;

  const horiz = ctx.createLinearGradient(0, 0, 128, 0);
  horiz.addColorStop(0, "rgba(255, 251, 240, 0)");
  horiz.addColorStop(0.28, "rgba(255, 251, 240, 0.22)");
  horiz.addColorStop(0.5, "rgba(255, 251, 240, 0.34)");
  horiz.addColorStop(0.72, "rgba(255, 251, 240, 0.22)");
  horiz.addColorStop(1, "rgba(255, 251, 240, 0)");
  ctx.fillStyle = horiz;
  ctx.fillRect(0, 0, 128, 256);

  ctx.globalCompositeOperation = "destination-in";
  const vert = ctx.createLinearGradient(0, 0, 0, 256);
  vert.addColorStop(0, "rgba(255,255,255,0.95)");
  vert.addColorStop(0.55, "rgba(255,255,255,0.45)");
  vert.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = vert;
  ctx.fillRect(0, 0, 128, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function TadaoAndoGalleryRoom({ category }: { category: LotCategory }) {
  const concreteTex = useMemo(() => createAndoConcreteTexture(), []);
  const travertineTex = useMemo(() => createTravertineTexture(), []);
  const sunbeamTex = useMemo(() => createSunbeamTexture(), []);

  useEffect(() => {
    return () => {
      concreteTex.dispose();
      travertineTex.dispose();
      sunbeamTex.dispose();
    };
  }, [concreteTex, travertineTex, sunbeamTex]);

  const { plinthW, plinthD, plinthTopY } = stageMetrics(category);
  // Strict vertical separation (zero coplanar faces):
  // Floor at -1.96 -> 2cm brushed-bronze shadow reveal [-1.96 .. -1.936] -> monolithic plinth [-1.936 .. plinthTopY]
  const floorY = -1.96;
  const revealH = 0.024;
  const revealCenterY = floorY + revealH / 2;
  const plinthBottomY = floorY + revealH;
  const monolithH = Math.max(0.5, plinthTopY - plinthBottomY);
  const monolithCenterY = plinthBottomY + monolithH / 2;

  return (
    <group>
      {/* Rear Tadao Ando Poured-Concrete Wall */}
      <mesh position={[0, 3.6, -5.8]} receiveShadow>
        <planeGeometry args={[28, 13]} />
        <meshStandardMaterial map={concreteTex} roughness={0.86} metalness={0.03} />
      </mesh>

      {/* Side Poured-Concrete Walls */}
      <mesh position={[-9.2, 3.6, 0.5]} rotation={[0, Math.PI / 2, 0]} receiveShadow>
        <planeGeometry args={[18, 13]} />
        <meshStandardMaterial map={concreteTex} roughness={0.88} metalness={0.03} />
      </mesh>
      <mesh position={[9.2, 3.6, 0.5]} rotation={[0, -Math.PI / 2, 0]} receiveShadow>
        <planeGeometry args={[18, 13]} />
        <meshStandardMaterial map={concreteTex} roughness={0.88} metalness={0.03} />
      </mesh>

      {/* Warm Travertine Architectural Side Columns */}
      {[-4.4, 4.4].map((x) => (
        <mesh key={x} position={[x, 2.8, -4.15]} castShadow receiveShadow>
          <boxGeometry args={[0.92, 9.6, 1.3]} />
          <meshStandardMaterial color="#E7E0D4" map={travertineTex} roughness={0.78} metalness={0.04} />
        </mesh>
      ))}

      {/* Ceiling Soffit Framing the Skylight Recess */}
      <mesh position={[0, 6.9, -4.6]} receiveShadow>
        <boxGeometry args={[22, 0.5, 2.8]} />
        <meshStandardMaterial map={concreteTex} roughness={0.85} metalness={0.03} />
      </mesh>

      {/* Pale Honed Travertine Gallery Floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, floorY, 0]} receiveShadow>
        <circleGeometry args={[32, 72]} />
        <meshStandardMaterial color="#E7E0D4" map={travertineTex} roughness={0.72} metalness={0.04} />
      </mesh>

      {/* Single Clean Honed Travertine Monolithic Plinth with Recessed 2cm Brushed-Bronze Base Reveal */}
      <group>
        <mesh position={[0, revealCenterY, 0]} receiveShadow>
          <boxGeometry args={[plinthW - 0.16, revealH, plinthD - 0.16]} />
          <meshStandardMaterial color="#9C7B4F" metalness={0.85} roughness={0.28} />
        </mesh>

        <mesh position={[0, monolithCenterY, 0]} castShadow receiveShadow>
          <boxGeometry args={[plinthW, monolithH, plinthD]} />
          <meshStandardMaterial color="#E7E0D4" map={travertineTex} roughness={0.78} metalness={0.04} />
        </mesh>
      </group>

      {/* Diagonal Translucent Skylight Sunbeam Shaft */}
      <mesh position={[1.4, 2.6, -1.6]} rotation={[0.08, -0.22, 0.42]}>
        <planeGeometry args={[4.4, 10.5]} />
        <meshBasicMaterial
          map={sunbeamTex}
          transparent
          opacity={0.4}
          depthWrite={false}
          side={THREE.DoubleSide}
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
    spinOffsetRef.current = 0.55;
  }, [lotKey]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    progressRef.current = THREE.MathUtils.lerp(progressRef.current, 1, 1 - Math.exp(-5.4 * dt));
    spinOffsetRef.current = THREE.MathUtils.lerp(spinOffsetRef.current, 0, 1 - Math.exp(-4.2 * dt));
    if (stageRef.current) {
      const s = 0.88 + 0.12 * progressRef.current;
      stageRef.current.scale.setScalar(s);
      stageRef.current.rotation.y = spinOffsetRef.current;
      stageRef.current.position.y = (1 - progressRef.current) * 0.16;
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
  xray,
  explode,
  labels,
  autoRotate,
  resetSignal,
  bidPulseSignal = 0,
  authorMode = false,
  draftPin = null,
  activePinId,
  onSelectPin,
  onSurfacePick,
  onModelLoad,
  onModelError,
}: GlassVitrineCanvasProps & {
  activePinId: string | null;
  onSelectPin: (pinId: string | null) => void;
}) {
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const stageGroupRef = useRef<THREE.Group>(null);
  const camGoalRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const rimLightRef = useRef<THREE.PointLight>(null);
  const pulseRef = useRef(0);

  useEffect(() => {
    if (bidPulseSignal > 0) {
      pulseRef.current = 1.0;
    }
  }, [bidPulseSignal]);

  useEffect(() => {
    const [cx, cy, cz] = defaultCamera(category);
    camGoalRef.current = {
      pos: new THREE.Vector3(cx, cy, cz),
      target: new THREE.Vector3(0, category === "cars" ? 0.18 : 0.28, 0),
    };
  }, [lotKey, category, resetSignal]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);

    if (pulseRef.current > 0 && rimLightRef.current) {
      pulseRef.current = Math.max(0, pulseRef.current - dt / 0.85);
      const swell = Math.sin(pulseRef.current * Math.PI);
      rimLightRef.current.intensity = 8 + swell * 42;
    } else if (rimLightRef.current) {
      rimLightRef.current.intensity = 8;
    }

    if (!camGoalRef.current || !controlsRef.current) return;
    const k = 1 - Math.exp(-4.2 * dt);
    const cam = controlsRef.current.object;
    cam.position.lerp(camGoalRef.current.pos, k);
    controlsRef.current.target.lerp(camGoalRef.current.target, k);
    controlsRef.current.update();
    if (cam.position.distanceTo(camGoalRef.current.pos) < 0.025) {
      camGoalRef.current = null;
    }
  });

  const { plinthTopY, stageY, procScale } = stageMetrics(category);

  // The evening-sale preview can still request a procedural stage without a GLB.
  const procedural = category === "cars"
    ? <CollectorCarModel variant={variant} palette={palette} xray={xray} explode={explode} theme="light" />
    : category === "jewelry"
      ? <JewelryModel variant={variant} palette={palette} xray={xray} explode={explode} theme="light" />
      : category === "art"
        ? <FineArtModel variant={variant} palette={palette} xray={xray} explode={explode} theme="light" />
        : <WatchShowcaseModel variant={variant} palette={palette} xray={xray} explode={explode} theme="light" />;

  const modelNode = modelUrl ? (
    <GlbModelLoader
      url={buildApiUrl(modelUrl)}
      xray={xray}
      explode={explode}
      plinthLocalY={plinthTopY - stageY}
      onLoad={onModelLoad}
      onError={onModelError}
    />
  ) : <group scale={procScale}>{procedural}</group>;

  return (
    <>
      <color attach="background" args={["#ECE6DB"]} />
      <fog attach="fog" args={["#ECE6DB", 12, 30]} />

      <ambientLight intensity={0.78} color="#FFFDF8" />

      {/* Primary Diagonal Skylight Sun */}
      <directionalLight
        position={[5.8, 9.6, 4.4]}
        intensity={2.45}
        color="#FFF6E5"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-near={1}
        shadow-camera-far={24}
        shadow-camera-left={-6}
        shadow-camera-right={6}
        shadow-camera-top={6}
        shadow-camera-bottom={-6}
        shadow-bias={-0.0005}
      />

      {/* Focused Overhead Gallery Spot */}
      <spotLight
        position={[3.2, 8.2, 3.0]}
        angle={0.44}
        penumbra={0.82}
        intensity={36}
        color="#FFF5E0"
      />

      {/* Warm Stone Bounce Fill */}
      <pointLight position={[-4.8, 1.8, 2.2]} intensity={10} color="#F4EAE0" distance={15} />

      {/* WebSocket Live Bid Brushed-Bronze Rim Pulse Light */}
      <pointLight ref={rimLightRef} position={[-3.2, 1.6, -2.4]} intensity={8} color="#C99E5F" distance={12} />

      {/* Studio Softbox Environment (zero external HDR downloads) */}
      <Environment resolution={256} frames={1}>
        <Lightformer
          form="rect"
          intensity={3.2}
          color="#FFF8EB"
          position={[0, 7.6, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[12, 3.2, 1]}
        />
        <Lightformer
          form="rect"
          intensity={2.1}
          color="#F3F7FC"
          position={[-7, 2.5, 1]}
          rotation={[0, Math.PI / 2, 0]}
          scale={[9, 6, 1]}
        />
        <Lightformer
          form="rect"
          intensity={2.2}
          color="#F5F8FC"
          position={[7, 2.5, 1]}
          rotation={[0, -Math.PI / 2, 0]}
          scale={[9, 6, 1]}
        />
        <Lightformer
          form="rect"
          intensity={1.9}
          color="#D8BA85"
          position={[0, 3.2, -5.5]}
          scale={[10, 1.8, 1]}
        />
      </Environment>

      <TadaoAndoGalleryRoom category={category} />

      <group
        ref={stageGroupRef}
        position={[0, stageY, 0]}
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
            activePinId={activePinId}
            onSelectPin={onSelectPin}
          />
        </LotTransitionStage>
      </group>

      <ContactShadows
        position={[0, plinthTopY + 0.002, 0]}
        opacity={0.35}
        scale={category === "cars" ? 5.6 : 3.6}
        blur={2.4}
        far={4}
        color="#161513"
      />

      <OrbitControls
        ref={controlsRef}
        makeDefault
        enableDamping
        dampingFactor={0.055}
        autoRotate={autoRotate}
        autoRotateSpeed={0.75}
        enablePan={false}
        onStart={() => {
          camGoalRef.current = null;
        }}
        minDistance={category === "cars" ? 3.2 : 2.3}
        maxDistance={category === "cars" ? 10.5 : 8.5}
        minPolarAngle={0.22}
        maxPolarAngle={Math.PI * 0.505}
        target={[0, category === "cars" ? 0.18 : 0.28, 0]}
      />
    </>
  );
}

export function GlassVitrineCanvas(props: GlassVitrineCanvasProps) {
  const { onModelLoad: externalOnModelLoad, onModelError: externalOnModelError } = props;
  const [cx, cy, cz] = defaultCamera(props.category);
  const [activePinId, setActivePinId] = useState<string | null>(null);
  const [modelState, setModelState] = useState<"loading" | "loaded" | "error">(
    props.modelUrl ? "loading" : "loaded",
  );
  const [modelErrorMsg, setModelErrorMsg] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const onModelLoad = useCallback(() => {
    setModelErrorMsg(null);
    setModelState("loaded");
    externalOnModelLoad?.();
  }, [externalOnModelLoad]);
  const onModelError = useCallback(
    (error: Error) => {
      setModelErrorMsg(error?.message || "Failed to load .glb asset.");
      setModelState("error");
      externalOnModelError?.(error);
    },
    [externalOnModelError],
  );

  useEffect(() => {
    setActivePinId(null);
    setModelState(props.modelUrl ? "loading" : "loaded");
    setModelErrorMsg(null);
  }, [props.lotKey, props.modelUrl]);

  const retry = () => {
    if (props.modelUrl) clearGlbModel(buildApiUrl(props.modelUrl));
    setModelErrorMsg(null);
    setModelState("loading");
    setAttempt((n) => n + 1);
  };

  return (
    <div className="relative w-full h-full overflow-hidden">
      <Canvas
        key={attempt}
        shadows
        dpr={[1, 2]}
        camera={{ position: [cx, cy, cz], fov: 36, near: 0.1, far: 65 }}
        onPointerMissed={() => setActivePinId(null)}
        gl={{
          antialias: true,
          alpha: false,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.08,
        }}
      >
        <VitrineScene
          {...props}
          onModelLoad={onModelLoad}
          onModelError={onModelError}
          activePinId={activePinId}
          onSelectPin={setActivePinId}
        />
      </Canvas>
      {props.modelUrl && modelState === "loading" && (
        <div role="status" className="pointer-events-none absolute inset-x-0 top-16 text-center text-xs font-mono text-[#6B655C]">Loading 3D model…</div>
      )}
      {props.modelUrl && modelState === "error" && (
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#ECE6DB]/95 p-6 text-center">
          <div className="font-serif uppercase text-3xl text-[#161513]">3D model unavailable</div>
          <div className="text-xs font-mono text-[#6B655C]">Retry or select 3× Loupe to view the studio photo.</div>
          {modelErrorMsg && (
            <div className="max-w-md px-3 py-1.5 bg-[#F8F5EE] border border-[#D8D0C3] text-[10.5px] font-mono text-[#A82424] break-words">
              {modelErrorMsg}
            </div>
          )}
          <button
            type="button"
            onClick={retry}
            className="border border-[#9C7B4F] bg-[#F8F5EE] hover:bg-[#9C7B4F] hover:text-[#F8F5EE] px-4 py-2 text-xs font-mono uppercase transition-colors"
          >
            Retry 3D
          </button>
        </div>
      )}
    </div>
  );
}
