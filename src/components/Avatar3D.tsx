import { useGLTF } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Component, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';

export interface AvatarProps {
  speaking: boolean;
  listening: boolean;
  /** Nivel de apertura de boca 0..1 (lip-sync desde audio/boundary). */
  mouthOpen: number;
  /** Se activa al detectar confusión o pausa: cejas arriba. */
  thinking?: boolean;
  /** Sonrisa 0..1. */
  smile?: number;
  className?: string;
}

interface MorphMesh extends THREE.Mesh {
  morphTargetDictionary?: Record<string, number>;
  morphTargetInfluences?: number[];
}

function setMorph(mesh: MorphMesh | null, name: string, value: number) {
  if (!mesh?.morphTargetDictionary || !mesh.morphTargetInfluences) return;
  const idx = mesh.morphTargetDictionary[name];
  if (idx !== undefined) mesh.morphTargetInfluences[idx] = value;
}

function AvatarModel({
  speaking,
  listening,
  mouthOpen,
  thinking,
  smile,
  onReady,
}: AvatarProps & { onReady?: () => void }) {
  const group = useRef<THREE.Group>(null);
  const headRef = useRef<MorphMesh>(null);
  const eyeLRef = useRef<THREE.Mesh>(null);
  const eyeRRef = useRef<THREE.Mesh>(null);
  const pupilLRef = useRef<THREE.Mesh>(null);
  const pupilRRef = useRef<THREE.Mesh>(null);
  const browLRef = useRef<THREE.Mesh>(null);
  const browRRef = useRef<THREE.Mesh>(null);
  const glowLRef = useRef<THREE.Mesh>(null);
  const glowRRef = useRef<THREE.Mesh>(null);
  const { scene } = useGLTF('/models/avatar.glb');
  const { camera } = useThree();
  const state = useRef({
    blink: 0,
    nextBlink: 1.5,
    jaw: 0,
    nod: 0,
    smile: 0,
    brow: 0,
    lipPhase: 0,
  });

  const parts = useMemo(() => {
    const map: Record<string, THREE.Object3D> = {};
    scene.traverse((obj) => {
      if (obj.name) map[obj.name] = obj;
    });
    return map;
  }, [scene]);

  useEffect(() => {
    camera.position.set(0, 0.12, 3.15);
    camera.lookAt(0, 0.05, 0);
    (camera as THREE.PerspectiveCamera).fov = 32;
    camera.updateProjectionMatrix();
    onReady?.();
  }, [camera, onReady]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const s = state.current;

    // Parpadeo aleatorio.
    s.nextBlink -= dt;
    if (s.nextBlink <= 0) {
      s.blink = 1;
      s.nextBlink = 2.4 + Math.random() * 3.4;
    }
    s.blink = Math.max(0, s.blink - dt * 7.5);
    const blinkScale = 1 - Math.sin(Math.min(1, s.blink) * Math.PI) * 0.9;

    // Boca: objetivo según habla.
    let jawTarget = 0;
    if (speaking) {
      s.lipPhase += dt * 13;
      const wave = 0.5 + 0.5 * Math.sin(s.lipPhase) * Math.sin(s.lipPhase * 0.37 + 0.8);
      jawTarget = Math.max(0.12, Math.min(0.95, mouthOpen > 0.02 ? mouthOpen : wave * 0.75));
    }
    s.jaw += (jawTarget - s.jaw) * Math.min(1, dt * 16);

    // Asentimiento al escuchar.
    const nodTarget = listening ? Math.sin(performance.now() / 520) * 0.085 + 0.045 : 0;
    s.nod += (nodTarget - s.nod) * Math.min(1, dt * 6);

    // Sonrisa: automática al hablar o cuando se indica.
    const smileTarget = speaking ? 0.35 + (smile ?? 0) * 0.65 : (smile ?? 0.15);
    s.smile += (smileTarget - s.smile) * Math.min(1, dt * 5);

    // Cejas al pensar.
    const browTarget = thinking ? 1 : 0;
    s.brow += (browTarget - s.brow) * Math.min(1, dt * 6);

    if (group.current) {
      // Respiración sutil + asentimiento.
      group.current.position.y = Math.sin(performance.now() / 1900) * 0.012;
      group.current.rotation.x = s.nod;
      group.current.rotation.y = Math.sin(performance.now() / 3400) * 0.03 + (listening ? 0.02 : 0);
    }

    const head = headRef.current ?? (parts.Head as MorphMesh | undefined);
    if (head) {
      setMorph(head, 'jawOpen', s.jaw);
      setMorph(head, 'smile', s.smile * 0.85);
      setMorph(head, 'mouthWide', speaking ? 0.25 + 0.4 * Math.sin(s.lipPhase * 0.7) * s.jaw : s.smile * 0.2);
      setMorph(head, 'mouthRound', speaking ? Math.max(0, Math.sin(s.lipPhase * 0.5)) * 0.5 * s.jaw : 0);
      setMorph(head, 'browUp', s.brow * 0.8 + (listening ? 0.15 : 0));
      setMorph(head, 'browDown', thinking ? 0.3 : 0);
    }

    const eyeL = eyeLRef.current ?? parts.EyeL;
    const eyeR = eyeRRef.current ?? parts.EyeR;
    const pupilL = pupilLRef.current ?? parts.PupilL;
    const pupilR = pupilRRef.current ?? parts.PupilR;
    if (eyeL) eyeL.scale.y = blinkScale;
    if (eyeR) eyeR.scale.y = blinkScale;
    if (pupilL) pupilL.scale.y = blinkScale;
    if (pupilR) pupilR.scale.y = blinkScale;

    const browL = browLRef.current ?? parts.BrowL;
    const browR = browRRef.current ?? parts.BrowR;
    if (browL) browL.position.y = 0.22 + s.brow * 0.12 - s.smile * 0.02;
    if (browR) browR.position.y = 0.22 + s.brow * 0.12 - s.smile * 0.02;

    const glowL = glowLRef.current ?? (parts.GlowL as THREE.Mesh | undefined);
    const glowR = glowRRef.current ?? (parts.GlowR as THREE.Mesh | undefined);
    const pulse = 0.55 + 0.45 * Math.sin(performance.now() / 380);
    const glowIntensity = speaking ? 1 : listening ? 0.8 + pulse * 0.2 : 0.35 + pulse * 0.25;
    if (glowL?.material) (glowL.material as THREE.MeshStandardMaterial).emissiveIntensity = glowIntensity;
    if (glowR?.material) (glowR.material as THREE.MeshStandardMaterial).emissiveIntensity = glowIntensity;
  });

  return (
    <group ref={group} position={[0, -0.05, 0]} scale={1.18}>
      <primitive object={scene} />
    </group>
  );
}

/** Respaldo visual en SVG/CSS: rostro expresivo con parpadeo y boca animada. */
export function AvatarFallback({ speaking, listening, thinking, smile = 0 }: AvatarProps) {
  const [blink, setBlink] = useState(false);
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    const loop = () => {
      setBlink(true);
      setTimeout(() => setBlink(false), 140);
      timeout = setTimeout(loop, 2200 + Math.random() * 3200);
    };
    timeout = setTimeout(loop, 1800);
    return () => clearTimeout(timeout);
  }, []);

  const mouthScale = speaking ? 0.6 + 0.4 * Math.abs(Math.sin(performance.now() / 120)) : 0.25;
  return (
    <div className="flex h-full w-full items-center justify-center">
      <svg
        viewBox="0 0 200 240"
        className="h-full max-h-[320px] w-auto drop-shadow-xl"
        role="img"
        aria-label="Avatar de Kora"
      >
        <defs>
          <radialGradient id="skin" cx="50%" cy="40%" r="70%">
            <stop offset="0%" stopColor="#f3cdb4" />
            <stop offset="70%" stopColor="#dba889" />
            <stop offset="100%" stopColor="#b9805f" />
          </radialGradient>
          <linearGradient id="metal" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#9fb2cc" />
            <stop offset="100%" stopColor="#5f7190" />
          </linearGradient>
        </defs>
        {/* cuello */}
        <rect x="84" y="178" width="32" height="44" rx="10" fill="url(#metal)" />
        <rect x="70" y="196" width="60" height="16" rx="8" fill="#71839f" />
        {/* auriculares */}
        <rect x="20" y="96" width="22" height="52" rx="11" fill="url(#metal)" />
        <rect x="158" y="96" width="22" height="52" rx="11" fill="url(#metal)" />
        <circle cx="31" cy="122" r="6" fill={speaking || listening ? '#7fd0ff' : '#3f83c9'}>
          <animate
            attributeName="opacity"
            values="0.4;1;0.4"
            dur={speaking ? '0.6s' : '1.8s'}
            repeatCount="indefinite"
          />
        </circle>
        <circle cx="169" cy="122" r="6" fill={speaking || listening ? '#7fd0ff' : '#3f83c9'}>
          <animate
            attributeName="opacity"
            values="0.4;1;0.4"
            dur={speaking ? '0.6s' : '1.8s'}
            repeatCount="indefinite"
          />
        </circle>
        {/* antena */}
        <rect x="97" y="8" width="6" height="18" rx="3" fill="url(#metal)" />
        <circle cx="100" cy="8" r="6" fill="#69b9ff">
          <animate attributeName="opacity" values="0.5;1;0.5" dur="1.6s" repeatCount="indefinite" />
        </circle>
        {/* cabeza */}
        <ellipse cx="100" cy="104" rx="70" ry="82" fill="url(#skin)" />
        {/* cejas */}
        <rect
          x="56"
          y={thinking ? 66 : 74}
          width="34"
          height="6"
          rx="3"
          fill="#3b2a20"
          transform={thinking ? 'rotate(-10 73 69)' : ''}
        />
        <rect
          x="110"
          y={thinking ? 66 : 74}
          width="34"
          height="6"
          rx="3"
          fill="#3b2a20"
          transform={thinking ? 'rotate(10 127 69)' : ''}
        />
        {/* ojos */}
        <g
          style={{
            transform: `scaleY(${blink ? 0.1 : 1})`,
            transformOrigin: '100px 96px',
            transition: 'transform 80ms',
          }}
        >
          <ellipse cx="74" cy="96" rx="15" ry="12" fill="#fbfdff" />
          <ellipse cx="126" cy="96" rx="15" ry="12" fill="#fbfdff" />
          <circle cx="74" cy="97" r="7" fill="#14405f" />
          <circle cx="126" cy="97" r="7" fill="#14405f" />
          <circle cx="72" cy="94" r="2.2" fill="#ffffff" />
          <circle cx="124" cy="94" r="2.2" fill="#ffffff" />
        </g>
        {/* nariz */}
        <path
          d="M100 100 q-6 18 3 22 q4 1 6 -2"
          fill="none"
          stroke="#b9805f"
          strokeWidth="3"
          strokeLinecap="round"
        />
        {/* boca */}
        <g
          style={{
            transform: `translateY(${listening && !speaking ? (Math.sin(Date.now() / 520) > 0 ? 2 : 0) : 0}px)`,
          }}
        >
          <ellipse
            cx="100"
            cy="148"
            rx={speaking ? 22 : 20 + smile * 4}
            ry={speaking ? 12 * mouthScale + 3 : 5 + smile * 3}
            fill="#7b2f27"
            style={{ transition: 'ry 80ms' }}
          />
          <path
            d="M78 146 q22 8 44 0"
            fill="none"
            stroke="#f2c4b1"
            strokeWidth="3"
            strokeLinecap="round"
            opacity={speaking ? 0 : 1}
          />
        </g>
      </svg>
    </div>
  );
}

function supportsWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

class WebGLErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.setState({ failed: true });
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/**
 * Avatar 3D con carga diferida del GLB y respaldo visual seguro.
 * Si WebGL es limitado o falla la carga, muestra el avatar SVG animado.
 */
export function Avatar3D(props: AvatarProps) {
  const [webglOk, setWebglOk] = useState<boolean | null>(null);
  const [modelFailed, setModelFailed] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const ok = supportsWebGL();
    setWebglOk(ok);
  }, []);

  // Precarga para reducir el tiempo de aparición.
  useEffect(() => {
    if (webglOk) {
      try {
        useGLTF.preload('/models/avatar.glb');
      } catch {
        // noop
      }
    }
  }, [webglOk]);

  const fallback = <AvatarFallback {...props} />;

  if (webglOk !== true || modelFailed) {
    return (
      <div ref={containerRef} className={props.className ?? 'h-full w-full'}>
        {fallback}
      </div>
    );
  }

  return (
    <div ref={containerRef} className={props.className ?? 'h-full w-full'}>
      <WebGLErrorBoundary fallback={fallback}>
        <Canvas
          dpr={[1, 1.75]}
          gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
          onCreated={({ gl }) => {
            gl.toneMapping = THREE.ACESFilmicToneMapping;
            gl.toneMappingExposure = 1.05;
          }}
          onError={() => setModelFailed(true)}
          style={{ background: 'transparent' }}
        >
          <ambientLight intensity={0.85} />
          <directionalLight position={[2.5, 3, 4]} intensity={2.1} color="#fff4e6" />
          <directionalLight position={[-3, 1, -2]} intensity={0.6} color="#9dc4ff" />
          <pointLight position={[0, 0.2, 3]} intensity={0.5} color="#7fb6ff" />
          <AvatarModel {...props} />
        </Canvas>
      </WebGLErrorBoundary>
    </div>
  );
}
