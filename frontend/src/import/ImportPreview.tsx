import { useMemo } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { TwinFloor } from '@contracts';
import { useTwinStore } from '@/stores/useTwinStore';
import type { ImportCoordinateSystem, ImportDoor, ImportShape } from './types';

const WORLD_WIDTH = 10;

function floorDepth(system: ImportCoordinateSystem): number {
  return WORLD_WIDTH * (system.height / Math.max(1, system.width));
}

function shapeGeometry(shape: ImportShape, system: ImportCoordinateSystem): THREE.ExtrudeGeometry {
  const depth = floorDepth(system);
  const outline = new THREE.Shape();
  shape.points.forEach(([u, v], index) => {
    const x = (u - 0.5) * WORLD_WIDTH;
    const y = -(v - 0.5) * depth;
    if (index === 0) outline.moveTo(x, y);
    else outline.lineTo(x, y);
  });
  outline.closePath();
  const geometry = new THREE.ExtrudeGeometry(outline, {
    depth: 0.1,
    bevelEnabled: false,
    curveSegments: 1
  });
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

function PreviewScene({
  shapes,
  doors,
  selectedId,
  coordinateSystem,
  twinFloor
}: {
  shapes: ImportShape[];
  doors: ImportDoor[];
  selectedId: string | null;
  coordinateSystem: ImportCoordinateSystem;
  twinFloor?: TwinFloor | null;
}) {
  const theme = useTwinStore((state) => state.theme);
  const dark = theme === 'dark';
  const gridColors: [string, string] = dark ? ['#384257', '#263047'] : ['#cfd6e2', '#e2e6ee'];
  const palette = dark
    ? { passage: '#40506f', hall: '#53678f', selected: '#A8B2FF', door: '#D0D6FF', doorSelected: '#FF9FB4', slab: '#222c43', wall: '#7387b4', shaft: '#6b7fb3', stair: '#59698c' }
    : { passage: '#8f9fc4', hall: '#c8d5f6', selected: '#4B55BF', door: '#4B55BF', doorSelected: '#A63252', slab: '#d8dfeb', wall: '#b7c5df', shaft: '#9cb0de', stair: '#b6c2d7' };

  const depth = floorDepth(coordinateSystem);
  const pieces = useMemo(() => shapes.map((shape) => ({
    shape,
    geometry: shapeGeometry(shape, coordinateSystem)
  })), [coordinateSystem, shapes]);
  const wallHeight = useMemo(() => {
    const metric = twinFloor?.coordinateSystem.metric;
    const width = metric?.widthMeters ?? 39.6;
    return Math.min(0.75, Math.max(0.3, ((metric?.wallHeightMeters ?? 3) / Math.max(1, width)) * WORLD_WIDTH));
  }, [twinFloor]);
  const walls = useMemo(() => {
    if (!twinFloor) return [];
    const out: Array<{ key: string; center: [number, number, number]; geometry: THREE.BoxGeometry; rotation: number }> = [];
    twinFloor.walls.forEach((wall) => {
      for (let index = 0; index < wall.points.length - 1; index += 1) {
        const a = wall.points[index];
        const b = wall.points[index + 1];
        const ax = (a.u - 0.5) * WORLD_WIDTH;
        const az = (a.v - 0.5) * depth;
        const bx = (b.u - 0.5) * WORLD_WIDTH;
        const bz = (b.v - 0.5) * depth;
        const length = Math.hypot(bx - ax, bz - az);
        if (length < 0.01) continue;
        out.push({
          key: `${wall.id}-${index}`,
          center: [(ax + bx) / 2, wallHeight / 2, (az + bz) / 2],
          geometry: new THREE.BoxGeometry(length, wallHeight, 0.055),
          rotation: -Math.atan2(bz - az, bx - ax)
        });
      }
    });
    return out;
  }, [depth, twinFloor, wallHeight]);
  const shafts = useMemo(() => {
    if (!twinFloor) return [];
    const metric = twinFloor.coordinateSystem.metric;
    const height = Math.min(0.8, Math.max(0.35, ((metric.shaftHeightMeters ?? 3.2) / Math.max(1, metric.widthMeters ?? 39.6)) * WORLD_WIDTH));
    return twinFloor.shafts.map((shaft) => {
      const us = shaft.polygon.map((point) => point.u);
      const vs = shaft.polygon.map((point) => point.v);
      const width = (Math.max(...us) - Math.min(...us)) * WORLD_WIDTH;
      const shaftDepth = (Math.max(...vs) - Math.min(...vs)) * depth;
      const center: [number, number, number] = [
        ((Math.min(...us) + Math.max(...us)) / 2 - 0.5) * WORLD_WIDTH,
        height / 2,
        ((Math.min(...vs) + Math.max(...vs)) / 2 - 0.5) * depth
      ];
      return { shaft, center, geometry: new THREE.BoxGeometry(width, height, shaftDepth) };
    });
  }, [depth, twinFloor]);
  const stairs = useMemo(() => {
    if (!twinFloor) return [];
    return twinFloor.staircases.map((stair) => {
      const us = stair.polygon.map((point) => point.u);
      const vs = stair.polygon.map((point) => point.v);
      const width = (Math.max(...us) - Math.min(...us)) * WORLD_WIDTH;
      const stairDepth = (Math.max(...vs) - Math.min(...vs)) * depth;
      const center: [number, number, number] = [
        ((Math.min(...us) + Math.max(...us)) / 2 - 0.5) * WORLD_WIDTH,
        0.14,
        ((Math.min(...vs) + Math.max(...vs)) / 2 - 0.5) * depth
      ];
      return { stair, center, geometry: new THREE.BoxGeometry(width, 0.26, stairDepth) };
    });
  }, [depth, twinFloor]);
  const wallMaterial = useMemo(() => new THREE.MeshStandardMaterial({ color: palette.wall, roughness: 0.86 }), [palette.wall]);
  const shaftMaterial = useMemo(() => new THREE.MeshStandardMaterial({
    color: palette.shaft, roughness: 0.4, transparent: true, opacity: 0.36, depthWrite: false
  }), [palette.shaft]);
  const stairMaterial = useMemo(() => new THREE.MeshStandardMaterial({ color: palette.stair, roughness: 0.9 }), [palette.stair]);
  return (
    <>
      <ambientLight intensity={1.2} />
      <directionalLight position={[8, 14, 6]} intensity={2.1} castShadow />
      <directionalLight position={[-8, 7, -6]} intensity={0.35} color={dark ? '#9FB0D5' : '#dce5ff'} />
      <gridHelper args={[18, 18, gridColors[0], gridColors[1]]} position={[0, -0.02, 0]} />
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.08, 0]} receiveShadow>
        <planeGeometry args={[16, 10]} />
        <shadowMaterial transparent opacity={dark ? 0.35 : 0.15} />
      </mesh>
      {pieces.map(({ shape, geometry }) => {
        const selected = selectedId === shape.id;
        const color = selected ? palette.selected : shape.kind === 'hall' ? palette.hall : palette.passage;
        return (
          <mesh
            key={shape.id}
            geometry={geometry}
            position={[0, shape.kind === 'hall' ? 0.06 : 0.02, 0]}
            castShadow
            receiveShadow
            onClick={(event) => event.stopPropagation()}
          >
            <meshStandardMaterial color={color} roughness={0.72} metalness={0.02} />
          </mesh>
        );
      })}
      {walls.map((wall) => (
        <mesh
          key={wall.key}
          geometry={wall.geometry}
          material={wallMaterial}
          position={wall.center}
          rotation={[0, wall.rotation, 0]}
          castShadow
          receiveShadow
        />
      ))}
      {shafts.map(({ shaft, center, geometry }) => (
        <mesh key={shaft.id} geometry={geometry} material={shaftMaterial} position={center} />
      ))}
      {stairs.map(({ stair, center, geometry }) => (
        <mesh key={stair.id} geometry={geometry} material={stairMaterial} position={center} castShadow receiveShadow />
      ))}
      {doors.map((door) => {
        const selected = selectedId === door.id;
        const x = (door.u - 0.5) * WORLD_WIDTH;
        const z = (door.v - 0.5) * depth;
        return (
          <group key={door.id} position={[x, 0, z]}>
            <mesh position={[0, 0.08, 0]} rotation-x={-Math.PI / 2}>
              <circleGeometry args={[0.24, 24]} />
              <meshBasicMaterial color={selected ? palette.doorSelected : palette.door} transparent opacity={0.3} side={THREE.DoubleSide} />
            </mesh>
            <mesh position={[0, 0.48, 0]}>
              <cylinderGeometry args={[0.045, 0.045, 0.74, 10]} />
              <meshStandardMaterial color={selected ? palette.doorSelected : palette.door} roughness={0.4} />
            </mesh>
            <mesh position={[0, 0.92, 0]}>
              <sphereGeometry args={[0.16, 16, 16]} />
              <meshStandardMaterial color={selected ? palette.doorSelected : palette.door} roughness={0.35} />
            </mesh>
          </group>
        );
      })}
      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.1}
        enablePan={false}
        minDistance={5}
        maxDistance={24}
        minPolarAngle={0.25}
        maxPolarAngle={Math.PI * 0.48}
      />
    </>
  );
}

export function ImportPreview({
  shapes,
  doors,
  selectedId,
  coordinateSystem,
  twinFloor
}: {
  shapes: ImportShape[];
  doors: ImportDoor[];
  selectedId: string | null;
  coordinateSystem: ImportCoordinateSystem;
  twinFloor?: TwinFloor | null;
}) {
  return (
    <div className="import-preview-canvas">
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [7.4, 6.4, 7.8], fov: 38, near: 0.1, far: 200 }}
        gl={{ alpha: true, antialias: true }}
        onCreated={({ gl, scene }) => {
          scene.background = null;
          gl.setClearColor(0x000000, 0);
        }}
      >
        <PreviewScene
          shapes={shapes}
          doors={doors}
          selectedId={selectedId}
          coordinateSystem={coordinateSystem}
          twinFloor={twinFloor}
        />
      </Canvas>
    </div>
  );
}
