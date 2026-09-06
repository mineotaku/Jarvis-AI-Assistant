import React, { useRef, useMemo } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Sphere, Torus, Stars, Points, PointMaterial } from '@react-three/drei';
import { EffectComposer, Bloom } from '@react-three/postprocessing';
import * as THREE from 'three';

interface HoloGlobeProps {
  status: "idle" | "listening" | "thinking" | "speaking";
  audioVolume: number;
}

// Color map based on JARVIS state
const getGlowColor = (status: string) => {
  switch (status) {
    case "listening": return new THREE.Color("#fbbf24"); // Amber-400
    case "thinking": return new THREE.Color("#d97706");  // Amber-600
    case "speaking": return new THREE.Color("#f59e0b");  // Amber-500
    default: return new THREE.Color("#fcd34d");          // Amber-300
  }
};

const HoloStructure = ({ status, audioVolume }: HoloGlobeProps) => {
  const coreRef = useRef<THREE.Mesh>(null!);
  const outerCoreRef = useRef<THREE.Mesh>(null!);
  const ring1Ref = useRef<THREE.Mesh>(null!);
  const ring2Ref = useRef<THREE.Mesh>(null!);
  const ring3Ref = useRef<THREE.Mesh>(null!);
  const ring4Ref = useRef<THREE.Mesh>(null!);
  const ring5Ref = useRef<THREE.Mesh>(null!);
  const ring6Ref = useRef<THREE.Mesh>(null!);
  const shellRef = useRef<THREE.Mesh>(null!);
  const particlesRef = useRef<THREE.Points>(null!);

  const targetColor = getGlowColor(status);
  const colorRef = useRef(new THREE.Color("#f59e0b"));

  // Generate random particles within a sphere
  const particlesCount = 2000;
  const positions = useMemo(() => {
    const p = new Float32Array(particlesCount * 3);
    for (let i = 0; i < particlesCount; i++) {
      const r = 2.5 * Math.cbrt(Math.random());
      const theta = Math.random() * 2 * Math.PI;
      const phi = Math.acos(2 * Math.random() - 1);
      p[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      p[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      p[i * 3 + 2] = r * Math.cos(phi);
    }
    return p;
  }, []);

  useFrame((state, delta) => {
    // Lerp colors smoothly
    colorRef.current.lerp(targetColor, delta * 3);

    // Speed modifiers based on state and audio
    const baseSpeed = status === 'thinking' ? 1.5 : status === 'listening' ? 1.2 : 0.5;
    const audioScale = 1 + (audioVolume / 300); // Scale up subtly with volume
    const audioSpeed = 1 + (audioVolume / 100);

    // Rotate core
    if (coreRef.current) {
      coreRef.current.rotation.y += delta * 0.2 * baseSpeed * audioSpeed;
      coreRef.current.rotation.x += delta * 0.1 * baseSpeed * audioSpeed;
      const coreScale = THREE.MathUtils.lerp(coreRef.current.scale.x, audioScale, delta * 5);
      coreRef.current.scale.set(coreScale, coreScale, coreScale);
      (coreRef.current.material as THREE.MeshBasicMaterial).color = colorRef.current;
    }
    
    if (outerCoreRef.current) {
      outerCoreRef.current.rotation.y -= delta * 0.15 * baseSpeed * audioSpeed;
      outerCoreRef.current.rotation.z += delta * 0.1 * baseSpeed * audioSpeed;
      const outerScale = THREE.MathUtils.lerp(outerCoreRef.current.scale.x, audioScale * 1.1, delta * 4);
      outerCoreRef.current.scale.set(outerScale, outerScale, outerScale);
      (outerCoreRef.current.material as THREE.MeshBasicMaterial).color = colorRef.current;
    }

    // Rotate intersecting rings
    if (ring1Ref.current) {
      ring1Ref.current.rotation.x += delta * 0.3 * baseSpeed;
      ring1Ref.current.rotation.y += delta * 0.4 * baseSpeed;
      (ring1Ref.current.material as THREE.MeshBasicMaterial).color = colorRef.current;
    }
    if (ring2Ref.current) {
      ring2Ref.current.rotation.x -= delta * 0.2 * baseSpeed;
      ring2Ref.current.rotation.z += delta * 0.5 * baseSpeed;
      (ring2Ref.current.material as THREE.MeshBasicMaterial).color = colorRef.current;
    }
    if (ring3Ref.current) {
      ring3Ref.current.rotation.y -= delta * 0.6 * baseSpeed;
      ring3Ref.current.rotation.z -= delta * 0.1 * baseSpeed;
      (ring3Ref.current.material as THREE.MeshBasicMaterial).color = colorRef.current;
    }
    if (ring4Ref.current) {
      ring4Ref.current.rotation.x += delta * 0.7 * baseSpeed;
      ring4Ref.current.rotation.y -= delta * 0.3 * baseSpeed;
      (ring4Ref.current.material as THREE.MeshBasicMaterial).color = colorRef.current;
    }
    if (ring5Ref.current) {
      ring5Ref.current.rotation.y += delta * 0.5 * baseSpeed;
      ring5Ref.current.rotation.z += delta * 0.4 * baseSpeed;
      (ring5Ref.current.material as THREE.MeshBasicMaterial).color = colorRef.current;
    }
    if (ring6Ref.current) {
      ring6Ref.current.rotation.x -= delta * 0.4 * baseSpeed;
      ring6Ref.current.rotation.z -= delta * 0.6 * baseSpeed;
      (ring6Ref.current.material as THREE.MeshBasicMaterial).color = colorRef.current;
    }

    if (shellRef.current) {
      shellRef.current.rotation.y += delta * 0.05 * baseSpeed;
      shellRef.current.rotation.x -= delta * 0.02 * baseSpeed;
    }

    // Rotate particle cloud slowly
    if (particlesRef.current) {
      particlesRef.current.rotation.y += delta * 0.05 * baseSpeed;
      (particlesRef.current.material as THREE.PointsMaterial).color = colorRef.current;
    }
  });

  return (
    <group>
      {/* Central Core (Icosahedron for complex geometry look) */}
      <mesh ref={coreRef}>
        <icosahedronGeometry args={[0.7, 2]} />
        <meshBasicMaterial wireframe transparent opacity={0.8} color="#f59e0b" />
      </mesh>
      
      <mesh ref={outerCoreRef}>
        <icosahedronGeometry args={[1.2, 1]} />
        <meshBasicMaterial wireframe transparent opacity={0.3} color="#f59e0b" blending={THREE.AdditiveBlending} />
      </mesh>

      {/* Orbiting Gyroscopic Rings */}
      <Torus ref={ring1Ref} args={[1.6, 0.015, 16, 100]}>
        <meshBasicMaterial color="#f59e0b" transparent opacity={0.8} />
      </Torus>
      
      <Torus ref={ring2Ref} args={[1.8, 0.01, 16, 100]} rotation={[Math.PI / 4, 0, 0]}>
        <meshBasicMaterial color="#fcd34d" transparent opacity={0.6} />
      </Torus>

      <Torus ref={ring3Ref} args={[2.0, 0.02, 16, 100]} rotation={[0, Math.PI / 3, 0]}>
        <meshBasicMaterial color="#d97706" transparent opacity={0.5} />
      </Torus>

      <Torus ref={ring4Ref} args={[2.2, 0.01, 16, 120]} rotation={[0, 0, Math.PI / 6]}>
        <meshBasicMaterial color="#fbbf24" transparent opacity={0.4} />
      </Torus>

      <Torus ref={ring5Ref} args={[2.5, 0.03, 16, 150]} rotation={[Math.PI / 2, Math.PI / 4, 0]}>
        <meshBasicMaterial color="#f59e0b" transparent opacity={0.3} blending={THREE.AdditiveBlending} />
      </Torus>

      <Torus ref={ring6Ref} args={[2.8, 0.005, 16, 200]} rotation={[0, Math.PI / 2, Math.PI / 8]}>
        <meshBasicMaterial color="#fef3c7" transparent opacity={0.5} />
      </Torus>

      {/* Faint Outer Hologram Shell */}
      <mesh ref={shellRef}>
        <sphereGeometry args={[3.0, 32, 32]} />
        <meshBasicMaterial wireframe transparent opacity={0.03} color="#fcd34d" blending={THREE.AdditiveBlending} />
      </mesh>

      {/* Floating Data Particles */}
      <Points ref={particlesRef} positions={positions} stride={3} frustumCulled={false}>
        <PointMaterial transparent color="#fcd34d" size={0.02} sizeAttenuation={true} depthWrite={false} blending={THREE.AdditiveBlending} />
      </Points>

      {/* Background stars / ambient dust */}
      <Stars radius={10} depth={50} count={1000} factor={4} saturation={1} fade speed={0.5} />
    </group>
  );
};

export const HoloGlobe: React.FC<HoloGlobeProps> = ({ status, audioVolume }) => {
  return (
    <div className="absolute inset-0 z-0 pointer-events-none">
      <Canvas camera={{ position: [0, 0, 4.5], fov: 60 }} gl={{ alpha: true, antialias: true }}>
        {/* Lights */}
        <ambientLight intensity={0.5} />
        <pointLight position={[10, 10, 10]} intensity={1} color="#fcd34d" />
        
        {/* The 3D Structure */}
        <HoloStructure status={status} audioVolume={audioVolume} />
        
        {/* Cinematic Post-Processing (Bloom for the hologram glow) */}
        <EffectComposer enableNormalPass={false}>
          <Bloom luminanceThreshold={0} luminanceSmoothing={0.9} height={300} intensity={1.5} />
        </EffectComposer>
      </Canvas>
    </div>
  );
};
