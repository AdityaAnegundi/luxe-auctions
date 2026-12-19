import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { VitrineModelProps } from "./WatchModel";

function createCanvasPaintingTexture(cA: string, cB: string, cC: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 640;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    // Rich museum abstraction mimicking oil glaze & gold strata
    const grad = ctx.createLinearGradient(0, 0, 512, 640);
    grad.addColorStop(0, cC);
    grad.addColorStop(0.42, cA);
    grad.addColorStop(0.76, cB);
    grad.addColorStop(1, cC);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 640);

    // Layered impasto bands
    for (let i = 0; i < 42; i++) {
      const y = (i / 42) * 640;
      const h = 18 + Math.sin(i * 1.9) * 20;
      ctx.fillStyle = i % 3 === 0 ? cA : i % 3 === 1 ? cB : cC;
      ctx.globalAlpha = 0.22 + (i % 5) * 0.08;
      ctx.fillRect(18 + (i % 4) * 8, y, 476 - (i % 3) * 20, h);
    }
    // Delicate gold-leaf horizon stroke
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = "#C6A76E";
    ctx.fillRect(46, 312, 420, 14);
    ctx.globalAlpha = 0.28;
    ctx.fillRect(72, 294, 368, 6);
    ctx.globalAlpha = 1;
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function FineArtModel({ variant, palette, xray, explode }: VitrineModelProps) {
  const isSculpture = variant === "bronze_sculpture";
  const frameColor = palette.frame || "#C6A76E";
  const cA = palette.canvasA || "#4A0E1C";
  const cB = palette.canvasB || "#A8743F";
  const cC = palette.canvasC || "#191518";

  const backingRef = useRef<THREE.Group>(null);
  const canvasRef = useRef<THREE.Group>(null);
  const frameRef = useRef<THREE.Group>(null);
  const glassRef = useRef<THREE.Group>(null);
  const sculptureRef = useRef<THREE.Group>(null);
  const eRef = useRef(0);

  const paintingTex = useMemo(() => createCanvasPaintingTexture(cA, cB, cC), [cA, cB, cC]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    eRef.current = THREE.MathUtils.lerp(eRef.current, explode ? 1 : 0, 1 - Math.exp(-5 * dt));
    const e = eRef.current;

    if (isSculpture) {
      if (sculptureRef.current) {
        sculptureRef.current.position.y = 0.78 + e * 0.56;
        sculptureRef.current.rotation.y = state.clock.elapsedTime * 0.22;
      }
      return;
    }

    if (backingRef.current) backingRef.current.position.z = -0.14 - e * 0.78;
    if (canvasRef.current) canvasRef.current.position.z = e * 0.05;
    if (frameRef.current) frameRef.current.position.z = e * 0.48;
    if (glassRef.current) glassRef.current.position.z = 0.14 + e * 0.96;
  });

  if (isSculpture) {
    return (
      <group position={[0, -0.1, 0]}>
        {/* Nero Marquina marble pedestal */}
        <mesh position={[0, 0.02, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.1, 0.24, 1.1]} />
          <meshStandardMaterial color="#161618" metalness={0.35} roughness={0.22} transparent={xray} opacity={xray ? 0.3 : 1} />
        </mesh>
        {/* Internal bronze armature revealed in X-Ray */}
        <mesh position={[0, 0.8, 0]}>
          <cylinderGeometry args={[0.04, 0.06, 1.35, 16]} />
          <meshStandardMaterial color={frameColor} metalness={0.95} roughness={0.2} emissive={xray ? frameColor : "#000000"} emissiveIntensity={xray ? 0.75 : 0} />
        </mesh>
        {/* Sweeping lost-wax bronze equilibrium arc */}
        <group ref={sculptureRef} position={[0, 0.78, 0]}>
          <mesh castShadow>
            <torusKnotGeometry args={[0.62, 0.11, 140, 24, 2, 3]} />
            <meshStandardMaterial
              color="#6f5333"
              metalness={0.88}
              roughness={0.28}
              transparent={xray}
              opacity={xray ? 0.42 : 1}
              wireframe={xray}
            />
          </mesh>
        </group>
      </group>
    );
  }

  return (
    <group position={[0, 0.52, 0]}>
      {/* Wooden Stretcher Bars, Cross-Brace & Verso Estate Wax Seal */}
      <group ref={backingRef} position={[0, 0, -0.14]}>
        <mesh>
          <boxGeometry args={[1.76, 2.2, 0.06]} />
          <meshStandardMaterial color="#5c422c" roughness={0.78} metalness={0.05} wireframe={xray} />
        </mesh>
        <mesh position={[0, 0, -0.04]}>
          <boxGeometry args={[1.68, 0.08, 0.04]} />
          <meshStandardMaterial color="#825f3c" roughness={0.72} metalness={0.08} />
        </mesh>
        <mesh position={[0, 0, -0.04]}>
          <boxGeometry args={[0.08, 2.1, 0.04]} />
          <meshStandardMaterial color="#825f3c" roughness={0.72} metalness={0.08} />
        </mesh>
        {/* Red estate wax authenticity seal */}
        <mesh position={[-0.48, -0.72, -0.05]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.14, 0.15, 0.04, 24]} />
          <meshStandardMaterial color="#6B1629" roughness={0.42} metalness={0.12} emissive={xray ? "#8A1E36" : "#000000"} emissiveIntensity={xray ? 0.8 : 0} />
        </mesh>
      </group>

      {/* Belgian Linen Oil Canvas */}
      <group ref={canvasRef}>
        <mesh castShadow receiveShadow>
          <boxGeometry args={[1.82, 2.26, 0.07]} />
          <meshStandardMaterial
            map={paintingTex}
            roughness={0.58}
            metalness={0.08}
            transparent={xray}
            opacity={xray ? 0.35 : 1}
            wireframe={xray}
          />
        </mesh>
      </group>

      {/* 22k Hand-Gilded Museum Float Frame */}
      <group ref={frameRef}>
        {[
          [0, 1.24, 0, 2.14, 0.14],
          [0, -1.24, 0, 2.14, 0.14],
          [-1.0, 0, 0, 0.14, 2.34],
          [1.0, 0, 0, 0.14, 2.34],
        ].map(([x, y, z, w, h], idx) => (
          <mesh key={idx} position={[x, y, z]} castShadow>
            <boxGeometry args={[w, h, 0.18]} />
            <meshStandardMaterial
              color={frameColor}
              metalness={0.92}
              roughness={0.22}
              transparent={xray}
              opacity={xray ? 0.32 : 1}
              wireframe={xray}
            />
          </mesh>
        ))}
      </group>

      {/* UV Anti-Reflective Museum Glass */}
      <group ref={glassRef} position={[0, 0, 0.14]}>
        <mesh>
          <planeGeometry args={[1.88, 2.32]} />
          <meshPhysicalMaterial
            color="#eef4ff"
            transparent
            opacity={xray ? 0.16 : 0.18}
            roughness={0.03}
            metalness={0.05}
            reflectivity={0.95}
            clearcoat={1}
          />
        </mesh>
      </group>
    </group>
  );
}
