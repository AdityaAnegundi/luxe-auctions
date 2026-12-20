import React, { Suspense, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";

interface GlbModelProps {
  url: string;
  xray: boolean;
  explode: boolean;
  plinthLocalY?: number;
  onLoad?: () => void;
  onError?: (error: Error) => void;
}

function LoadedGlb({
  url,
  xray,
  explode,
  plinthLocalY = -0.72,
  onLoad,
}: GlbModelProps) {
  // Use the bundled decoder for Draco-compressed uploads, including offline development.
  const { scene } = useGLTF(url, `${import.meta.env.BASE_URL}draco/`);
  const groupRef = useRef<THREE.Group>(null);

  const { clonedScene, normScale, offset } = useMemo(() => {
    const cloned = scene.clone(true);
    cloned.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map((m) => m.clone());
        } else if (mesh.material) {
          mesh.material = mesh.material.clone();
        }
      }
    });

    cloned.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(cloned);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const scale = 2.2 / maxDim;

    // Cache original local coordinates and outward vectors in each mesh's parent local space
    cloned.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.userData.origPos = mesh.position.clone();
        const meshBox = new THREE.Box3().setFromObject(mesh);
        const meshCenter = new THREE.Vector3();
        meshBox.getCenter(meshCenter);
        const rootDir = meshCenter.clone().sub(center);
        if (rootDir.lengthSq() < 0.0001) {
          rootDir.set(0, 1, 0);
        } else {
          rootDir.normalize();
        }
        const parent = mesh.parent;
        if (parent) {
          const p0 = parent.worldToLocal(center.clone());
          const p1 = parent.worldToLocal(center.clone().add(rootDir));
          mesh.userData.explodeDir = p1.sub(p0);
        } else {
          mesh.userData.explodeDir = rootDir;
        }
      }
    });

    return {
      clonedScene: cloned,
      normScale: scale,
      offset: [-center.x * scale, -box.min.y * scale + plinthLocalY, -center.z * scale] as [
        number,
        number,
        number,
      ],
    };
  }, [scene, plinthLocalY]);

  useEffect(() => {
    onLoad?.();
  }, [scene, onLoad]);

  useEffect(() => {
    clonedScene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mats.forEach((m) => {
          if (m && "wireframe" in m) {
            const std = m as THREE.MeshStandardMaterial;
            if (std.userData.origTransparent === undefined) {
              std.userData.origTransparent = std.transparent;
              std.userData.origOpacity = std.opacity;
            }
            std.wireframe = xray;
            std.transparent = xray ? true : Boolean(std.userData.origTransparent);
            std.opacity = xray ? 0.36 : Number(std.userData.origOpacity ?? 1.0);
            std.needsUpdate = true;
          }
        });
      }
    });
  }, [clonedScene, xray]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const k = 1 - Math.exp(-5 * dt);
    const dist = explode ? 0.38 / Math.max(normScale, 0.05) : 0;

    clonedScene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh && child.userData.origPos && child.userData.explodeDir) {
        const orig = child.userData.origPos as THREE.Vector3;
        const dir = child.userData.explodeDir as THREE.Vector3;
        const target = orig.clone().addScaledVector(dir, dist);
        child.position.lerp(target, k);
      }
    });

    if (groupRef.current) {
      const targetGroupScale = explode ? normScale * 1.06 : normScale;
      const cur = groupRef.current.scale.x;
      const next = THREE.MathUtils.lerp(cur, targetGroupScale, k);
      groupRef.current.scale.setScalar(next);
    }
  });

  return (
    <group ref={groupRef} position={offset} scale={normScale}>
      <primitive object={clonedScene} />
    </group>
  );
}

class GlbErrorBoundary extends React.Component<
  { onError?: (error: Error) => void; children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { onError?: (error: Error) => void; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("GLB model failed to load", error, info);
    this.props.onError?.(error);
  }

  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

export function GlbModelLoader({
  url,
  xray,
  explode,
  plinthLocalY,
  onLoad,
  onError,
}: GlbModelProps) {
  return (
    <GlbErrorBoundary key={url} onError={onError}>
      <Suspense fallback={null}>
        <LoadedGlb
          url={url}
          xray={xray}
          explode={explode}
          plinthLocalY={plinthLocalY}
          onLoad={onLoad}
        />
      </Suspense>
    </GlbErrorBoundary>
  );
}

export function clearGlbModel(url: string) {
  useGLTF.clear(url);
}
