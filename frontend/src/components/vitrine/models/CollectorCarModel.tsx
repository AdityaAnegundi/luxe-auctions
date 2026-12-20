import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { VitrineModelProps } from "./WatchModel";

function buildCarSilhouette(hasDucktail: boolean): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(-1.85, 0.2);
  s.lineTo(-1.82, 0.56);
  if (hasDucktail) {
    s.lineTo(-1.72, 0.86);
    s.lineTo(-1.55, 0.72);
  } else {
    s.quadraticCurveTo(-1.75, 0.72, -1.35, 0.78);
  }
  s.quadraticCurveTo(-0.75, 1.15, -0.1, 1.18);
  s.quadraticCurveTo(0.4, 1.18, 0.72, 0.78);
  s.lineTo(1.58, 0.64);
  s.quadraticCurveTo(1.9, 0.58, 1.92, 0.3);
  s.lineTo(1.88, 0.16);
  s.lineTo(-1.85, 0.16);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 1.24,
    curveSegments: 32,
    bevelEnabled: true,
    bevelThickness: 0.16,
    bevelSize: 0.08,
    bevelSegments: 8,
  });
  geo.translate(0, 0, -0.62);
  return geo;
}

export function CollectorCarModel({ variant, palette, xray, explode }: VitrineModelProps) {
  const isRS = variant === "coupe_rs";
  const bodyColor = palette.body || "#5C6066";
  const interiorColor = palette.interior || "#4A0E1C";
  const accentColor = palette.accent || "#C6A76E";
  const rimColor = palette.rim || "#D4D7DC";

  const bodyRef = useRef<THREE.Group>(null);
  const cabinRef = useRef<THREE.Group>(null);
  const engineRef = useRef<THREE.Group>(null);
  const wheelsRef = useRef<THREE.Group>(null);
  const glassRef = useRef<THREE.Group>(null);
  const eRef = useRef(0);

  const shellGeo = useMemo(() => buildCarSilhouette(isRS), [isRS]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    eRef.current = THREE.MathUtils.lerp(eRef.current, explode ? 1 : 0, 1 - Math.exp(-5 * dt));
    const e = eRef.current;

    if (bodyRef.current) bodyRef.current.position.y = e * 0.78;
    if (glassRef.current) glassRef.current.position.y = e * 1.48;
    if (cabinRef.current) cabinRef.current.position.y = e * 0.25;
    if (engineRef.current) {
      engineRef.current.position.x = e * (isRS ? -0.58 : 0.58);
      engineRef.current.position.y = e * 0.32;
    }
    if (wheelsRef.current) {
      wheelsRef.current.children.forEach((child, idx) => {
        const side = idx < 2 ? 1 : -1;
        child.position.z = side * (0.78 + e * 0.45);
      });
    }
  });

  const shellOpacity = xray ? 0.14 : 1;

  return (
    <group position={[0, -0.05, 0]} rotation={[0, -0.55, 0]} scale={0.92}>
      {/* Tubular Steel Chassis Frame */}
      <group>
        <mesh position={[0, 0.14, 0]} castShadow>
          <boxGeometry args={[3.5, 0.09, 1.24]} />
          <meshStandardMaterial color="#1f2024" metalness={0.75} roughness={0.42} />
        </mesh>
        {[-0.46, 0.46].map((z) => (
          <mesh key={z} position={[0, 0.2, z]}>
            <boxGeometry args={[3.4, 0.06, 0.08]} />
            <meshStandardMaterial color="#3a3d42" metalness={0.85} roughness={0.35} />
          </mesh>
        ))}
        {/* Twin exhaust pipes */}
        {[-0.3, 0.3].map((z) => (
          <mesh key={z} position={[-1.78, 0.12, z]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.04, 0.04, 0.42, 16]} />
            <meshStandardMaterial color={accentColor} metalness={0.94} roughness={0.2} />
          </mesh>
        ))}
      </group>

      {/* V12 / Flat-Six Engine Block (front for GT, rear for RS!) */}
      <group ref={engineRef} position={[isRS ? -1.1 : 1.05, 0.36, 0]}>
        <mesh castShadow>
          <boxGeometry args={[0.88, 0.34, 0.56]} />
          <meshStandardMaterial
            color="#a7adb6"
            metalness={0.92}
            roughness={0.28}
            emissive={xray ? "#C6A76E" : "#000000"}
            emissiveIntensity={xray ? 0.3 : 0}
          />
        </mesh>
        {/* Valve covers & velocity stacks */}
        {[-0.2, 0.2].map((z) => (
          <mesh key={z} position={[0, 0.2, z]}>
            <boxGeometry args={[0.82, 0.1, 0.18]} />
            <meshStandardMaterial
              color={isRS ? accentColor : "#7d1c30"}
              metalness={0.68}
              roughness={0.28}
              emissive={xray ? accentColor : "#000000"}
              emissiveIntensity={xray ? 0.55 : 0}
            />
          </mesh>
        ))}
        {[-0.28, 0, 0.28].map((x) => (
          <mesh key={x} position={[x, 0.3, 0]}>
            <cylinderGeometry args={[0.055, 0.042, 0.12, 16]} />
            <meshStandardMaterial color={accentColor} metalness={0.95} roughness={0.18} />
          </mesh>
        ))}
      </group>

      {/* Bordeaux / Leather Cabin */}
      <group ref={cabinRef} position={[-0.2, 0.34, 0]}>
        {[-0.3, 0.3].map((z) => (
          <group key={z} position={[-0.1, 0.12, z]}>
            <mesh>
              <boxGeometry args={[0.56, 0.14, 0.42]} />
              <meshStandardMaterial color={interiorColor} roughness={0.68} metalness={0.08} />
            </mesh>
            <mesh position={[-0.24, 0.28, 0]} rotation={[0, 0, 0.2]}>
              <boxGeometry args={[0.14, 0.52, 0.4]} />
              <meshStandardMaterial color={interiorColor} roughness={0.68} metalness={0.08} />
            </mesh>
          </group>
        ))}
        {/* Steering wheel */}
        <mesh position={[0.42, 0.38, 0.28]} rotation={[0, Math.PI / 2, 0.35]}>
          <torusGeometry args={[0.14, 0.02, 12, 24]} />
          <meshStandardMaterial color="#8c5a32" roughness={0.4} metalness={0.3} />
        </mesh>
      </group>

      {/* Sculptural Coachwork Shell */}
      <group ref={bodyRef}>
        <mesh geometry={shellGeo} castShadow receiveShadow>
          <meshPhysicalMaterial
            color={bodyColor}
            metalness={0.78}
            roughness={0.18}
            clearcoat={1}
            clearcoatRoughness={0.08}
            flatShading={false}
            transparent={xray}
            opacity={shellOpacity}
            wireframe={xray}
          />
        </mesh>
        {/* Champagne accent side stripe */}
        <mesh position={[0, 0.38, 0.785]}>
          <boxGeometry args={[2.5, 0.055, 0.02]} />
          <meshStandardMaterial color={accentColor} metalness={0.9} roughness={0.22} />
        </mesh>
        <mesh position={[0, 0.38, -0.785]}>
          <boxGeometry args={[2.5, 0.055, 0.02]} />
          <meshStandardMaterial color={accentColor} metalness={0.9} roughness={0.22} />
        </mesh>
        {/* Headlights */}
        {[-0.46, 0.46].map((z) => (
          <mesh key={z} position={[1.92, 0.46, z]} rotation={[0, Math.PI / 2, 0]}>
            <cylinderGeometry args={[0.11, 0.11, 0.08, 24]} />
            <meshStandardMaterial color="#fff8e8" emissive="#f5e6c4" emissiveIntensity={0.65} roughness={0.1} />
          </mesh>
        ))}
        {/* Oval Chrome Grille */}
        <mesh position={[1.94, 0.3, 0]} rotation={[0, Math.PI / 2, 0]} scale={[1.5, 0.65, 1]}>
          <torusGeometry args={[0.18, 0.025, 12, 24]} />
          <meshStandardMaterial color="#e5e7eb" metalness={0.95} roughness={0.12} />
        </mesh>
      </group>

      {/* Glass Canopy */}
      <group ref={glassRef} position={[-0.1, 0.92, 0]}>
        <mesh scale={[1.15, 0.48, 0.88]}>
          <boxGeometry args={[1.1, 0.62, 1.38]} />
          <meshPhysicalMaterial
            color="#c4d6ec"
            transparent
            opacity={xray ? 0.14 : 0.36}
            roughness={0.04}
            metalness={0.1}
            clearcoat={1}
          />
        </mesh>
      </group>

      {/* 4 Detailed Spoked Wheels */}
      <group ref={wheelsRef}>
        {[
          [1.16, 0.34, 0.78],
          [-1.12, 0.34, 0.78],
          [1.16, 0.34, -0.78],
          [-1.12, 0.34, -0.78],
        ].map(([x, y, z], idx) => (
          <group key={idx} position={[x, y, z]}>
            <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.36, 0.36, 0.22, 32]} />
              <meshStandardMaterial
                color="#141416"
                roughness={0.86}
                metalness={0.08}
                transparent={xray}
                opacity={xray ? 0.32 : 1}
              />
            </mesh>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.24, 0.24, 0.24, 24]} />
              <meshStandardMaterial color={rimColor} metalness={0.94} roughness={0.18} />
            </mesh>
            {/* Perforated brake disc + Bordeaux caliper visible in X-Ray / Explode */}
            <mesh position={[0, 0, idx < 2 ? -0.06 : 0.06]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.18, 0.18, 0.03, 24]} />
              <meshStandardMaterial color="#8e949d" metalness={0.92} roughness={0.35} emissive={xray ? accentColor : "#000000"} emissiveIntensity={xray ? 0.35 : 0} />
            </mesh>
            <mesh position={[0.12, 0.06, idx < 2 ? -0.05 : 0.05]}>
              <boxGeometry args={[0.08, 0.14, 0.06]} />
              <meshStandardMaterial color="#7e1a2e" metalness={0.65} roughness={0.28} emissive={xray ? "#b82542" : "#000000"} emissiveIntensity={xray ? 0.7 : 0} />
            </mesh>
            {/* Multi-spoke wheel geometry */}
            {[0, 1, 2, 3, 4].map((sp) => (
              <mesh key={sp} rotation={[0, 0, (sp / 5) * Math.PI * 2]} position={[0, 0, idx < 2 ? 0.12 : -0.12]}>
                <boxGeometry args={[0.035, 0.42, 0.025]} />
                <meshStandardMaterial color={rimColor} metalness={0.96} roughness={0.15} />
              </mesh>
            ))}
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.075, 0.05, 0.28, 12]} />
              <meshStandardMaterial color={accentColor} metalness={0.95} roughness={0.16} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}
