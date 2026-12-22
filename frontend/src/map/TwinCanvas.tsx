import { useRef } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { useTwinData } from '@/data/DataProvider';
import { useTwinStore } from '@/stores/useTwinStore';
import { CameraDirector, type OrbitControlsHandle } from './CameraDirector';
import { FloorVisual } from './FloorMeshes';
import { MapLabelProjector } from './MapLabels';
import { SceneMotionProvider } from './SceneMotionContext';
import { RescueRoute } from './RescueRoute';

function SceneContent({ controlsRef }: { controlsRef: React.RefObject<OrbitControlsHandle | null> }) {
  const mode = useTwinStore((state) => state.mode);
  const floorId = useTwinStore((state) => state.floorId);
  const floorView = useTwinStore((state) => state.floorView);
  const theme = useTwinStore((state) => state.theme);
  const data = useTwinData();
  const dark = theme === 'dark';

  const initialElevation = mode === 'plan' ? 0.015 : 1;

  return (
    <SceneMotionProvider initial={initialElevation}>
      <hemisphereLight args={dark ? ['#dce5ff', '#1a2233', 0.9] : ['#ffffff', '#b7bdca', 1.25]} />
      <directionalLight
        position={[15, 25, 18]}
        intensity={dark ? 1.15 : 1.65}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-32}
        shadow-camera-right={32}
        shadow-camera-top={28}
        shadow-camera-bottom={-28}
        shadow-camera-near={1}
        shadow-camera-far={90}
        shadow-bias={-0.0003}
        shadow-normalBias={0.02}
      />
      <directionalLight position={[-18, 12, -12]} intensity={dark ? 0.36 : 0.28} color={dark ? '#9fb0d5' : '#dce5ff'} />
      <mesh rotation-x={-Math.PI / 2} position-y={-0.22} receiveShadow>
        <planeGeometry args={[140, 110]} />
        <shadowMaterial transparent opacity={dark ? 0.32 : 0.18} color={dark ? '#020612' : '#39445c'} />
      </mesh>
      {data.floors
        .filter((floor) => floorView === 'all' || floor.id === floorId)
        .map((floor) => (
          <FloorVisual key={floor.id} floor={floor} show />
        ))}
      <OrbitControls
        ref={controlsRef as never}
        makeDefault
        enableDamping
        dampingFactor={0.09}
        enablePan
        screenSpacePanning={false}
        minDistance={5}
        maxDistance={160}
        minPolarAngle={0.16}
        maxPolarAngle={Math.PI * 0.495}
        rotateSpeed={0.72}
        zoomSpeed={0.82}
        panSpeed={0.8}
      />
      <CameraDirector controlsRef={controlsRef} />
      <MapLabelProjector />
      <RescueRoute />
    </SceneMotionProvider>
  );
}

export function TwinCanvas() {
  const controlsRef = useRef<OrbitControlsHandle | null>(null);
  return (
    <div className="twin-canvas">
      <Canvas
        shadows
        dpr={[1, 2]}
        gl={{ alpha: true, antialias: true, powerPreference: 'high-performance' }}
        camera={{ fov: 38, near: 0.1, far: 700, position: [18, 20, 22] }}
        onCreated={({ gl, scene }) => {
          scene.background = null;
          gl.setClearColor(0x000000, 0);
        }}
      >
        <SceneContent controlsRef={controlsRef} />
      </Canvas>
    </div>
  );
}
