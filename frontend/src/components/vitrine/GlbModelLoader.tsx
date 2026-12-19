import React, { Suspense, useEffect } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";

interface GlbModelProps {
  url: string;
  xray: boolean;
  explode: boolean;
}

function LoadedGlb({ url, xray, explode }: GlbModelProps) {
  const { scene } = useGLTF(url);

  useEffect(() => {
    scene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mats.forEach((m) => {
          if (m && "wireframe" in m) {
            (m as THREE.MeshStandardMaterial).wireframe = xray;
            (m as THREE.MeshStandardMaterial).transparent = xray;
            (m as THREE.MeshStandardMaterial).opacity = xray ? 0.35 : 1;
          }
        });
      }
    });
  }, [scene, xray]);

  useEffect(() => {
    const scale = explode ? 1.12 : 1.0;
    scene.scale.setScalar(scale);
  }, [scene, explode]);

  return <primitive object={scene} />;
}

class GlbErrorBoundary extends React.Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { fallback: React.ReactNode; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

export function GlbModelLoader({
  url,
  xray,
  explode,
  fallback,
}: GlbModelProps & { fallback: React.ReactNode }) {
  return (
    <GlbErrorBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <LoadedGlb url={url} xray={xray} explode={explode} />
      </Suspense>
    </GlbErrorBoundary>
  );
}
