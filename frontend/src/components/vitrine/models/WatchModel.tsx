import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

export interface VitrineModelProps {
  variant: string;
  palette: Record<string, string>;
  xray: boolean;
  explode: boolean;
  theme: "dark" | "light";
}

function buildGearGeometry(outerRadius: number, innerRadius: number, teeth: number, thickness: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.22;
    const a2 = a0 + step * 0.36;
    const a3 = a0 + step * 0.64;
    const a4 = a0 + step * 0.78;
    const r0 = innerRadius;
    const r1 = outerRadius;
    if (i === 0) {
      shape.moveTo(Math.cos(a0) * r0, Math.sin(a0) * r0);
    } else {
      shape.lineTo(Math.cos(a0) * r0, Math.sin(a0) * r0);
    }
    shape.lineTo(Math.cos(a1) * r0, Math.sin(a1) * r0);
    shape.lineTo(Math.cos(a2) * r1, Math.sin(a2) * r1);
    shape.lineTo(Math.cos(a3) * r1, Math.sin(a3) * r1);
    shape.lineTo(Math.cos(a4) * r0, Math.sin(a4) * r0);
  }
  shape.closePath();

  const hole = new THREE.Path();
  hole.absarc(0, 0, innerRadius * 0.34, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.12,
    bevelSize: thickness * 0.08,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

interface InnerProps {
  isOctagonal: boolean;
  metalColor: string;
  dialColor: string;
  accentColor: string;
  strapColor: string;
  xray: boolean;
  explode: boolean;
  gears: { main: THREE.ExtrudeGeometry; secondary: THREE.ExtrudeGeometry; escape: THREE.ExtrudeGeometry };
  refs: Record<string, React.RefObject<THREE.Group | THREE.Mesh>>;
}

function WatchModelInner({
  isOctagonal,
  metalColor,
  dialColor,
  accentColor,
  strapColor,
  xray,
  explode,
  gears,
  refs,
}: InnerProps) {
  const explodeProgress = useRef(0);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const goal = explode ? 1 : 0;
    explodeProgress.current = THREE.MathUtils.lerp(explodeProgress.current, goal, 1 - Math.exp(-5.2 * dt));
    const e = explodeProgress.current;

    if (refs.gear1Ref.current) refs.gear1Ref.current.rotation.z = t * 0.55;
    if (refs.gear2Ref.current) refs.gear2Ref.current.rotation.z = -t * 0.85;
    if (refs.balanceRef.current) refs.balanceRef.current.rotation.z = Math.sin(t * 10.5) * 1.1;
    if (refs.secondHandRef.current) refs.secondHandRef.current.rotation.z = -t * 0.55;

    if (refs.strapRef.current) refs.strapRef.current.position.z = -e * 0.45;
    if (refs.casebackRef.current) refs.casebackRef.current.position.z = -e * 0.92;
    if (refs.movementRef.current) refs.movementRef.current.position.z = -e * 0.25;
    if (refs.dialRef.current) refs.dialRef.current.position.z = e * 0.26;
    if (refs.bezelRef.current) refs.bezelRef.current.position.z = e * 0.72;
    if (refs.crystalRef.current) refs.crystalRef.current.position.z = e * 1.16;
  });

  const shellOpacity = xray ? 0.16 : 1;
  const shellTransparent = xray;
  const bezelSides = isOctagonal ? 8 : 64;

  return (
    <group position={[0, 0.35, 0]} rotation={[-0.22, 0.25, 0]}>
      {/* Strap / Integrated Bracelet */}
      <group ref={refs.strapRef as React.RefObject<THREE.Group>}>
        {[-1, 1].map((dir) => (
          <group key={dir}>
            {[0, 1, 2, 3].map((seg) => (
              <mesh
                key={seg}
                position={[0, dir * (1.28 + seg * 0.28), -0.14 - seg * seg * 0.055]}
                rotation={[dir * (0.28 + seg * 0.24), 0, 0]}
                castShadow
              >
                <boxGeometry args={[0.78 - seg * 0.03, 0.26, 0.095]} />
                <meshStandardMaterial
                  color={isOctagonal ? metalColor : strapColor}
                  metalness={isOctagonal ? 0.88 : 0.12}
                  roughness={isOctagonal ? 0.28 : 0.62}
                  transparent={shellTransparent}
                  opacity={shellOpacity}
                  wireframe={xray}
                />
              </mesh>
            ))}
            {/* Lugs */}
            {[-0.44, 0.44].map((x) => (
              <mesh key={x} position={[x, dir * 1.05, -0.04]} rotation={[dir * 0.2, 0, 0]} castShadow>
                <boxGeometry args={[0.16, 0.38, 0.2]} />
                <meshStandardMaterial
                  color={metalColor}
                  metalness={0.94}
                  roughness={0.18}
                  transparent={shellTransparent}
                  opacity={shellOpacity}
                  wireframe={xray}
                />
              </mesh>
            ))}
          </group>
        ))}
      </group>

      {/* Midcase + Crown + Chrono Pushers */}
      <group>
        <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[1.05, 1.02, 0.34, bezelSides]} />
          <meshStandardMaterial
            color={metalColor}
            metalness={0.95}
            roughness={0.16}
            transparent={shellTransparent}
            opacity={shellOpacity}
            wireframe={xray}
          />
        </mesh>
        {/* Crown with fluted grip ring */}
        <mesh position={[1.14, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.115, 0.115, 0.2, 24]} />
          <meshStandardMaterial
            color={accentColor}
            metalness={0.95}
            roughness={0.2}
            transparent={shellTransparent}
            opacity={xray ? 0.45 : 1}
          />
        </mesh>
        <mesh position={[1.22, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
          <torusGeometry args={[0.1, 0.015, 10, 24]} />
          <meshStandardMaterial color={metalColor} metalness={0.96} roughness={0.16} />
        </mesh>
        {/* Chronograph pushers */}
        {!isOctagonal && (
          <>
            <mesh position={[1.02, 0.5, 0]} rotation={[0, 0, Math.PI / 2 - 0.45]}>
              <cylinderGeometry args={[0.065, 0.065, 0.22, 16]} />
              <meshStandardMaterial color={metalColor} metalness={0.95} roughness={0.18} transparent={shellTransparent} opacity={shellOpacity} />
            </mesh>
            <mesh position={[1.02, -0.5, 0]} rotation={[0, 0, Math.PI / 2 + 0.45]}>
              <cylinderGeometry args={[0.065, 0.065, 0.22, 16]} />
              <meshStandardMaterial color={metalColor} metalness={0.95} roughness={0.18} transparent={shellTransparent} opacity={shellOpacity} />
            </mesh>
          </>
        )}
      </group>

      {/* Exhibition Caseback */}
      <group ref={refs.casebackRef as React.RefObject<THREE.Group>} position={[0, 0, -0.2]}>
        <mesh>
          <torusGeometry args={[0.92, 0.1, 16, bezelSides]} />
          <meshStandardMaterial
            color={metalColor}
            metalness={0.95}
            roughness={0.18}
            transparent={shellTransparent}
            opacity={xray ? 0.35 : 1}
            wireframe={xray}
          />
        </mesh>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.85, 0.85, 0.04, 48]} />
          <meshPhysicalMaterial
            color="#e7eef8"
            transparent
            opacity={0.32}
            roughness={0.04}
            metalness={0.05}
            transmission={0.75}
            ior={1.77}
          />
        </mesh>
      </group>

      {/* Internal Tourbillon Movement (shines vividly in X-Ray & Explode!) */}
      <group ref={refs.movementRef as React.RefObject<THREE.Group>} position={[0, 0, -0.02]}>
        {/* Mainplate */}
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.86, 0.86, 0.08, 48]} />
          <meshStandardMaterial
            color={xray ? "#3a2d1b" : "#9c9ea4"}
            metalness={0.9}
            roughness={0.32}
            emissive={xray ? "#C6A76E" : "#000000"}
            emissiveIntensity={xray ? 0.18 : 0}
          />
        </mesh>
        {/* Main brass gear */}
        <mesh
          ref={refs.gear1Ref as React.RefObject<THREE.Mesh>}
          geometry={gears.main}
          position={[-0.22, 0.18, 0.08]}
        >
          <meshStandardMaterial
            color={accentColor}
            metalness={0.95}
            roughness={0.2}
            emissive={xray ? accentColor : "#000000"}
            emissiveIntensity={xray ? 0.45 : 0}
          />
        </mesh>
        {/* Secondary counter-rotating gear */}
        <mesh
          ref={refs.gear2Ref as React.RefObject<THREE.Mesh>}
          geometry={gears.secondary}
          position={[0.34, 0.12, 0.1]}
        >
          <meshStandardMaterial
            color="#d8b97e"
            metalness={0.96}
            roughness={0.18}
            emissive={xray ? "#d8b97e" : "#000000"}
            emissiveIntensity={xray ? 0.5 : 0}
          />
        </mesh>
        {/* Oscillating Tourbillon Balance Wheel */}
        <group ref={refs.balanceRef as React.RefObject<THREE.Group>} position={[0.0, -0.34, 0.11]}>
          <mesh>
            <torusGeometry args={[0.22, 0.025, 12, 32]} />
            <meshStandardMaterial
              color="#e6c47e"
              metalness={0.95}
              roughness={0.16}
              emissive={xray ? "#f0cf88" : "#000000"}
              emissiveIntensity={xray ? 0.65 : 0}
            />
          </mesh>
          <mesh>
            <boxGeometry args={[0.42, 0.025, 0.02]} />
            <meshStandardMaterial color="#e6c47e" metalness={0.92} roughness={0.2} />
          </mesh>
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <boxGeometry args={[0.42, 0.025, 0.02]} />
            <meshStandardMaterial color="#e6c47e" metalness={0.92} roughness={0.2} />
          </mesh>
          {/* Curved Tourbillon Bridge Arch */}
          <mesh position={[0, 0, 0.05]} rotation={[0, Math.PI / 2, 0]}>
            <torusGeometry args={[0.24, 0.018, 10, 24, Math.PI]} />
            <meshStandardMaterial color="#e6c47e" metalness={0.96} roughness={0.16} emissive={xray ? "#f0cf88" : "#000000"} emissiveIntensity={xray ? 0.55 : 0} />
          </mesh>
        </group>
        {/* Ruby Jewel Bearings */}
        {[
          [-0.22, 0.18],
          [0.34, 0.12],
          [0.0, -0.34],
          [0.24, -0.18],
          [-0.36, -0.22],
        ].map(([x, y], idx) => (
          <mesh key={idx} position={[x, y, 0.145]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.038, 0.038, 0.03, 16]} />
            <meshStandardMaterial
              color="#b01638"
              emissive="#c41e44"
              emissiveIntensity={xray ? 1.15 : 0.3}
              roughness={0.12}
              metalness={0.2}
            />
          </mesh>
        ))}
      </group>

      {/* Dial, Applied Baton Indices & Hands */}
      <group ref={refs.dialRef as React.RefObject<THREE.Group>} position={[0, 0, 0.16]}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.91, 0.91, 0.04, 64]} />
          <meshStandardMaterial
            color={dialColor}
            metalness={0.42}
            roughness={0.34}
            transparent={xray}
            opacity={xray ? 0.14 : 1}
          />
        </mesh>
        {/* Openworked Tourbillon window accent */}
        <mesh position={[0, -0.34, 0.028]}>
          <torusGeometry args={[0.18, 0.014, 12, 32]} />
          <meshStandardMaterial color={accentColor} metalness={0.94} roughness={0.16} />
        </mesh>
        {/* 12 Applied Champagne Gold Indices */}
        {Array.from({ length: 12 }).map((_, i) => {
          const angle = (i / 12) * Math.PI * 2;
          const isQuarter = i % 3 === 0;
          return (
            <mesh
              key={i}
              position={[Math.sin(angle) * 0.74, Math.cos(angle) * 0.74, 0.03]}
              rotation={[0, 0, -angle]}
            >
              <boxGeometry args={[isQuarter ? 0.042 : 0.024, isQuarter ? 0.14 : 0.1, 0.02]} />
              <meshStandardMaterial color={accentColor} metalness={0.95} roughness={0.18} />
            </mesh>
          );
        })}
        {/* Hour & Minute hands */}
        <mesh position={[-0.14, 0.17, 0.05]} rotation={[0, 0, 0.72]}>
          <boxGeometry args={[0.042, 0.48, 0.018]} />
          <meshStandardMaterial color="#f5f2eb" metalness={0.9} roughness={0.15} />
        </mesh>
        <mesh position={[0.24, 0.2, 0.068]} rotation={[0, 0, -0.9]}>
          <boxGeometry args={[0.03, 0.68, 0.015]} />
          <meshStandardMaterial color="#f5f2eb" metalness={0.9} roughness={0.15} />
        </mesh>
        {/* Sweeping Seconds hand */}
        <mesh ref={refs.secondHandRef as React.RefObject<THREE.Mesh>} position={[0, 0, 0.082]}>
          <boxGeometry args={[0.012, 0.78, 0.01]} />
          <meshStandardMaterial color={accentColor} metalness={0.92} roughness={0.18} />
        </mesh>
      </group>

      {/* Bezel */}
      <group ref={refs.bezelRef as React.RefObject<THREE.Group>} position={[0, 0, 0.2]}>
        <mesh>
          <torusGeometry args={[0.96, 0.11, 20, bezelSides]} />
          <meshStandardMaterial
            color={metalColor}
            metalness={0.96}
            roughness={0.14}
            transparent={shellTransparent}
            opacity={xray ? 0.28 : 1}
            wireframe={xray}
          />
        </mesh>
        {isOctagonal &&
          Array.from({ length: 8 }).map((_, i) => {
            const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
            return (
              <mesh key={i} position={[Math.cos(a) * 0.96, Math.sin(a) * 0.96, 0.095]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.04, 0.04, 0.04, 6]} />
                <meshStandardMaterial color={accentColor} metalness={0.94} roughness={0.22} />
              </mesh>
            );
          })}
      </group>

      {/* Box Sapphire Crystal */}
      <group ref={refs.crystalRef as React.RefObject<THREE.Group>} position={[0, 0, 0.26]}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.88, 0.91, 0.055, 64]} />
          <meshPhysicalMaterial
            color="#f0f5ff"
            transparent
            opacity={xray ? 0.22 : 0.28}
            roughness={0.03}
            metalness={0.04}
            reflectivity={0.9}
            clearcoat={1}
            clearcoatRoughness={0.02}
            ior={1.77}
          />
        </mesh>
      </group>
    </group>
  );
}

/** Public WatchModel component properly wiring the explode prop. */
export function WatchShowcaseModel({ variant, palette, xray, explode, theme }: VitrineModelProps) {
  const isOctagonal = variant === "octagonal_gold";
  const metalColor = palette.metal || "#D6D8DC";
  const dialColor = palette.dial || "#C98B6B";
  const accentColor = palette.accent || "#C6A76E";
  const strapColor = palette.strap || "#26181A";

  const rootRef = useRef<THREE.Group>(null);
  const casebackRef = useRef<THREE.Group>(null);
  const movementRef = useRef<THREE.Group>(null);
  const dialRef = useRef<THREE.Group>(null);
  const bezelRef = useRef<THREE.Group>(null);
  const crystalRef = useRef<THREE.Group>(null);
  const strapRef = useRef<THREE.Group>(null);
  const gear1Ref = useRef<THREE.Mesh>(null);
  const gear2Ref = useRef<THREE.Mesh>(null);
  const balanceRef = useRef<THREE.Group>(null);
  const secondHandRef = useRef<THREE.Mesh>(null);

  const gears = useMemo(
    () => ({
      main: buildGearGeometry(0.42, 0.36, 22, 0.045),
      secondary: buildGearGeometry(0.28, 0.23, 16, 0.045),
      escape: buildGearGeometry(0.2, 0.15, 12, 0.035),
    }),
    [],
  );

  void theme;
  return (
    <WatchModelInner
      isOctagonal={isOctagonal}
      metalColor={metalColor}
      dialColor={dialColor}
      accentColor={accentColor}
      strapColor={strapColor}
      xray={xray}
      explode={explode}
      gears={gears}
      refs={{
        rootRef,
        casebackRef,
        movementRef,
        dialRef,
        bezelRef,
        crystalRef,
        strapRef,
        gear1Ref,
        gear2Ref,
        balanceRef,
        secondHandRef,
      }}
    />
  );
}
