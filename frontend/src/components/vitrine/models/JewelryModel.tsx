import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { VitrineModelProps } from "./WatchModel";

export function JewelryModel({ variant, palette, xray, explode }: VitrineModelProps) {
  const gemColor = palette.gem || "#F2F7FF";
  const metalColor = palette.metal || "#DCE0E6";
  const accentColor = palette.accent || "#C6A76E";
  const secondaryColor = palette.secondary || "#B9D1F2";
  const isPendant = variant === "ruby_pendant";
  const isBrooch = variant === "sapphire_brooch";

  const bandRef = useRef<THREE.Group>(null);
  const settingRef = useRef<THREE.Group>(null);
  const gemRef = useRef<THREE.Group>(null);
  const haloRef = useRef<THREE.Group>(null);
  const eRef = useRef(0);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    eRef.current = THREE.MathUtils.lerp(eRef.current, explode ? 1 : 0, 1 - Math.exp(-5 * dt));
    const e = eRef.current;

    if (bandRef.current) bandRef.current.position.y = -e * 0.48;
    if (settingRef.current) settingRef.current.position.y = 0.72 + e * 0.14;
    if (haloRef.current) haloRef.current.position.y = 0.85 + e * 0.45;
    if (gemRef.current) {
      gemRef.current.position.y = 1.02 + e * 0.96;
      gemRef.current.rotation.y = state.clock.elapsedTime * 0.28;
    }
  });

  const gemScale: [number, number, number] = isBrooch
    ? [0.68, 0.52, 0.48]
    : isPendant
      ? [0.54, 0.68, 0.44]
      : [0.52, 0.48, 0.42];

  return (
    <group position={[0, -0.05, 0]}>
      {/* Platinum / Gold Shank or Articulated Base Collar */}
      <group ref={bandRef}>
        {isBrooch ? (
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <torusGeometry args={[0.92, 0.1, 16, 48]} />
            <meshStandardMaterial
              color={metalColor}
              metalness={0.96}
              roughness={0.14}
              transparent={xray}
              opacity={xray ? 0.3 : 1}
              wireframe={xray}
            />
          </mesh>
        ) : (
          <mesh position={[0, 0.06, 0]} castShadow>
            <torusGeometry args={[0.78, 0.115, 24, 64]} />
            <meshStandardMaterial
              color={metalColor}
              metalness={0.96}
              roughness={0.12}
              transparent={xray}
              opacity={xray ? 0.24 : 1}
              wireframe={xray}
            />
          </mesh>
        )}
        {/* Tapered baguette side shoulders */}
        {!isBrooch &&
          [-0.48, 0.48].map((x) => (
            <mesh key={x} position={[x, 0.68, 0]} rotation={[0, 0, x > 0 ? -0.55 : 0.55]}>
              <boxGeometry args={[0.26, 0.1, 0.16]} />
              <meshPhysicalMaterial
                color="#f5f9ff"
                transmission={0.9}
                roughness={0.05}
                ior={2.41}
                thickness={0.3}
              />
            </mesh>
          ))}
      </group>

      {/* Hand-Pierced Gallery Basket & 4 Claw Prongs */}
      <group ref={settingRef} position={[0, 0.72, 0]}>
        <mesh>
          <cylinderGeometry args={[0.48, 0.3, 0.28, 8, 1, true]} />
          <meshStandardMaterial
            color={metalColor}
            metalness={0.96}
            roughness={0.14}
            wireframe={xray}
            side={THREE.DoubleSide}
          />
        </mesh>
        <mesh position={[0, -0.08, 0]}>
          <torusGeometry args={[0.3, 0.035, 12, 32]} />
          <meshStandardMaterial color={accentColor} metalness={0.94} roughness={0.16} />
        </mesh>
        {[
          [0.34, 0.34],
          [-0.34, 0.34],
          [0.34, -0.34],
          [-0.34, -0.34],
        ].map(([x, z], i) => (
          <group key={i} position={[x, 0.16, z]} rotation={[z > 0 ? -0.18 : 0.18, 0, x > 0 ? 0.18 : -0.18]}>
            <mesh>
              <cylinderGeometry args={[0.032, 0.048, 0.62, 12]} />
              <meshStandardMaterial color={metalColor} metalness={0.96} roughness={0.12} />
            </mesh>
            <mesh position={[0, 0.31, 0]}>
              <sphereGeometry args={[0.042, 12, 12]} />
              <meshStandardMaterial color={accentColor} metalness={0.96} roughness={0.12} />
            </mesh>
          </group>
        ))}
      </group>

      {/* Halo Ring of Old-Mine Accent Stones */}
      <group ref={haloRef} position={[0, 0.85, 0]}>
        {Array.from({ length: 12 }).map((_, i) => {
          const a = (i / 12) * Math.PI * 2;
          return (
            <mesh key={i} position={[Math.cos(a) * 0.6, 0, Math.sin(a) * 0.6]}>
              <octahedronGeometry args={[0.075, 0]} />
              <meshPhysicalMaterial
                color={secondaryColor}
                transmission={0.85}
                roughness={0.05}
                ior={2.4}
                thickness={0.2}
                emissive={xray ? secondaryColor : "#000000"}
                emissiveIntensity={xray ? 0.45 : 0}
              />
            </mesh>
          );
        })}
      </group>

      {/* Primary Center Gemstone (Emerald / Cushion / Sapphire Cut) */}
      <group ref={gemRef} position={[0, 1.02, 0]}>
        <mesh scale={gemScale} castShadow>
          <octahedronGeometry args={[1, 0]} />
          <meshPhysicalMaterial
            color={gemColor}
            metalness={0.05}
            roughness={0.03}
            transmission={xray ? 0.6 : 0.94}
            thickness={1.4}
            ior={2.417}
            reflectivity={1}
            clearcoat={1}
            clearcoatRoughness={0.01}
            attenuationColor={gemColor}
            attenuationDistance={0.9}
            wireframe={xray}
          />
        </mesh>
        {/* Internal optical facet core revealed strongly in X-Ray mode */}
        <mesh scale={[gemScale[0] * 0.56, gemScale[1] * 0.56, gemScale[2] * 0.56]} rotation={[0, Math.PI / 4, 0]}>
          <octahedronGeometry args={[1, 0]} />
          <meshStandardMaterial
            color={accentColor}
            emissive={gemColor}
            emissiveIntensity={xray ? 1.1 : 0.2}
            roughness={0.08}
            metalness={0.85}
            wireframe
          />
        </mesh>
      </group>
    </group>
  );
}
